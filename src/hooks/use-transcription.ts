import { useCallback, useEffect, useRef, useState } from 'react'
import {
  decodeErrorMessage,
  decodeFileTo16k,
  MicRecorder,
  micErrorMessage,
} from '../lib/audio.ts'
import { analyzeTranscript, hasAnalysisKey } from '../lib/analysis.ts'
import { ensureThirdPartyConsent } from '../lib/consent.ts'
import { blobToBase64, iosFileUrl, notifyTranscriptReady, vaakIos } from '../lib/native-ios.ts'
import { isIosApp } from '../lib/platform.ts'
import { transcriptFromSpeech } from '../lib/speech-transcript.ts'
import type { AnalysisPhase } from '../components/analysis-panel.tsx'
import { friendlyModelError } from '../lib/errors.ts'
import { transcribeWithAssembly } from '../lib/assembly.ts'
import { resolveSpeakers } from '../lib/diarize.ts'
import { transcribeWithDeepgram } from '../lib/deepgram.ts'
import { transcribeWithGemini } from '../lib/gemini.ts'
import { transcribeWithGroq } from '../lib/groq.ts'
import { transcribeWithOpenAI } from '../lib/openai.ts'
import { WHISPER_WINDOW_SECONDS } from '../lib/parts.ts'
import { loadSettings, saveSettings } from '../lib/storage.ts'
import { vocabularyHint } from '../lib/vocab.ts'
import {
  audioProblem,
  fileAcceptError,
  isSilent,
  MAX_AUDIO_SECONDS,
  MAX_RECORD_SECONDS,
  MAX_UPLOAD_BYTES,
  MIN_AUDIO_SECONDS,
  SAMPLE_RATE,
} from '../lib/text.ts'
import type { EngineId, LanguageChoice, Settings, Transcript, WorkerResponse } from '../lib/types.ts'

export type Phase =
  | { type: 'idle' }
  | { type: 'recording' }
  | { type: 'working'; label: string; progress: number | null }

export type AudioMeta = {
  url: string
  urls: string[]
  fileName: string
  durationSec: number
  blob: Blob
  parts: Blob[]
}

export type RunResult = {
  transcript: Transcript
  fileName: string
  engineLabel: string
  elapsedMs: number
}

type Capture = {
  fileName: string
  durationSec: number
  pcm: Float32Array | null
  parts: Blob[]
  completeParts: boolean
  heard: boolean
}

function engineLabel(settings: Settings): string {
  if (isIosApp() && settings.engine === 'browser') return 'On iPhone · Speech'
  if (settings.engine === 'groq') {
    return settings.groqWhisper === 'whisper-large-v3-turbo' ? 'Groq · Whisper Turbo' : 'Groq · Whisper Large v3'
  }
  if (settings.engine === 'openai') return 'OpenAI · whisper-1'
  if (settings.engine === 'gemini') return 'Gemini · 2.5 Flash'
  if (settings.engine === 'assemblyai') return 'AssemblyAI · speakers'
  if (settings.engine === 'deepgram') return 'Deepgram · speakers'
  const names = { tiny: 'Tiny', base: 'Base', small: 'Small' } as const
  return `In browser · Whisper ${names[settings.browserModel]}`
}

function isAbort(error: unknown): boolean {
  return (error instanceof DOMException || error instanceof Error) && error.name === 'AbortError'
}

export function useTranscription() {
  const [settings, setSettings] = useState<Settings>(() => loadSettings())
  const [language, setLanguage] = useState<LanguageChoice>('auto')
  const [phase, setPhase] = useState<Phase>({ type: 'idle' })
  const [error, setError] = useState<string | null>(null)
  const [audio, setAudio] = useState<AudioMeta | null>(null)
  const [result, setResult] = useState<RunResult | null>(null)
  const [analysis, setAnalysis] = useState<AnalysisPhase>({ status: 'hidden' })
  const [sampleMode, setSampleMode] = useState(false)
  const [recordedSeconds, setRecordedSeconds] = useState(0)
  const [level, setLevel] = useState(0)

  const recorderRef = useRef<MicRecorder | null>(null)
  const workerRef = useRef<Worker | null>(null)
  const requestRef = useRef(0)
  const abortRef = useRef<AbortController | null>(null)
  const analysisAbortRef = useRef<AbortController | null>(null)
  const audioUrlsRef = useRef<string[]>([])
  const settingsRef = useRef(settings)
  const languageRef = useRef(language)
  const recordedRef = useRef(0)
  const stopRef = useRef<() => Promise<void>>(async () => {})
  const liveAbortRef = useRef<AbortController | null>(null)
  const nativeRef = useRef(false)
  const iosPathRef = useRef<string | null>(null)
  const levelListenerRef = useRef<{ remove: () => Promise<void> } | null>(null)
  const liveBusyRef = useRef(false)
  const liveSliceRef = useRef<() => Promise<void>>(async () => undefined)
  const bookmarksRef = useRef<Array<{ id: string; timeSec: number; label: string }>>([])
  const onCompleteRef = useRef<
    | ((payload: {
        transcript: Transcript
        fileName: string
        engineLabel: string
        parts: Blob[]
        bookmarks: Array<{ id: string; timeSec: number; label: string }>
        speakerIds?: string[]
        speakerSource?: 'provider' | 'approximate'
      }) => void)
    | null
  >(null)
  const [liveLines, setLiveLines] = useState<Array<{ start: number; text: string }>>([])
  const [bookmarks, setBookmarks] = useState<Array<{ id: string; timeSec: number; label: string }>>([])

  useEffect(() => {
    settingsRef.current = settings
    languageRef.current = language
  }, [settings, language])

  useEffect(() => {
    return () => {
      recorderRef.current?.cancel()
      workerRef.current?.terminate()
      abortRef.current?.abort()
      analysisAbortRef.current?.abort()
      for (const url of audioUrlsRef.current) URL.revokeObjectURL(url)
    }
  }, [])

  useEffect(() => {
    if (phase.type !== 'recording') return
    const started = Date.now()
    const timer = window.setInterval(() => {
      const seconds = (Date.now() - started) / 1000
      recordedRef.current = seconds
      setRecordedSeconds(seconds)
      if (seconds >= MAX_RECORD_SECONDS) void stopRef.current()
    }, 200)
    return () => window.clearInterval(timer)
  }, [phase.type])

  function updateSettings(next: Settings) {
    settingsRef.current = next
    setSettings(next)
    saveSettings(next)
  }

  function rememberAudio(parts: Blob[], fileName: string, durationSec: number) {
    for (const url of audioUrlsRef.current) URL.revokeObjectURL(url)
    const urls = parts.map((part) => URL.createObjectURL(part))
    audioUrlsRef.current = urls
    const blob = parts.length === 1 ? parts[0]! : new Blob(parts, { type: parts[0]?.type || 'audio/webm' })
    setAudio({ url: urls[0] ?? '', urls, fileName, durationSec, blob, parts })
  }

  function cancel() {
    requestRef.current += 1
    abortRef.current?.abort()
    analysisAbortRef.current?.abort()
    workerRef.current?.terminate()
    workerRef.current = null
    setPhase({ type: 'idle' })
  }

  async function runAnalysis(text: string, id: number) {
    const current = settingsRef.current
    if (!text.trim()) {
      setAnalysis({ status: 'hidden' })
      return
    }
    if (!hasAnalysisKey(current)) {
      setAnalysis({ status: 'needs-key' })
      return
    }
    if (!(await ensureThirdPartyConsent())) {
      setAnalysis({ status: 'error', message: 'The briefing stays on this device until you agree to send the transcript.' })
      return
    }
    analysisAbortRef.current?.abort()
    const controller = new AbortController()
    analysisAbortRef.current = controller
    setAnalysis({ status: 'loading', label: 'Reading the transcript…' })
    try {
      const report = await analyzeTranscript({
        englishText: text,
        settings: current,
        meetingDate: new Date(),
        signal: controller.signal,
        onProgress: (label) => {
          if (id !== requestRef.current) return
          setAnalysis({ status: 'loading', label })
        },
      })
      if (id !== requestRef.current) return
      setAnalysis({ status: 'ready', report })
    } catch (caught) {
      if (id !== requestRef.current || isAbort(caught)) return
      setAnalysis({ status: 'error', message: friendlyModelError(caught) })
    }
  }

  async function runCapture(capture: Capture) {
    const durationSec = capture.durationSec || (capture.pcm ? capture.pcm.length / SAMPLE_RATE : 0)
    rememberAudio(capture.parts, capture.fileName, durationSec)
    if (capture.parts.length === 0 || durationSec < MIN_AUDIO_SECONDS) {
      setError('That clip is too short. Give it at least half a second of speech.')
      setPhase({ type: 'idle' })
      return
    }
    if (durationSec > MAX_AUDIO_SECONDS + 1) {
      setError('That clip is longer than 60 minutes. Trim it and try again.')
      setPhase({ type: 'idle' })
      return
    }
    if (capture.pcm) {
      const problem = audioProblem(capture.pcm.length, MAX_AUDIO_SECONDS)
      if (problem) {
        setError(problem)
        setPhase({ type: 'idle' })
        return
      }
      if (isSilent(capture.pcm)) {
        setError('No speech was picked up. Check the microphone level, or try another file.')
        setPhase({ type: 'idle' })
        return
      }
    } else if (!capture.heard) {
      setError('No speech was picked up. Check the microphone level, or try another file.')
      setPhase({ type: 'idle' })
      return
    }

    const id = ++requestRef.current
    const current = settingsRef.current
    const choice = languageRef.current
    setError(null)
    setResult(null)
    setSampleMode(false)
    setAnalysis({ status: 'hidden' })
    setPhase({ type: 'working', label: 'Starting…', progress: null })
    const started = performance.now()
    const file = capture.parts[0] ?? new Blob()

    try {
      const chosen = await chooseTranscript(file, capture, durationSec, choice, id, current)
      if (id !== requestRef.current) return
      const transcript = chosen.transcript
      const ready = {
        transcript,
        fileName: capture.fileName,
        engineLabel: chosen.label,
        elapsedMs: performance.now() - started,
      }
      setResult(ready)
      void notifyTranscriptReady(capture.fileName)
      const diarized = await resolveSpeakers({
        segments: transcript.englishSegments,
        engine: current.engine,
        settings: await settingsForSpeakers(current),
        parts: capture.parts,
      })
      onCompleteRef.current?.({
        transcript,
        fileName: capture.fileName,
        engineLabel: ready.engineLabel,
        parts: capture.parts,
        bookmarks: bookmarksRef.current,
        speakerIds: diarized.ids,
        speakerSource: diarized.source,
      })
      setPhase({ type: 'idle' })
      void runAnalysis(transcript.englishText, id)
    } catch (caught) {
      if (id !== requestRef.current) return
      if (isAbort(caught)) return
      setError(friendlyModelError(caught))
      setPhase({ type: 'idle' })
    }
  }

  function statusFor(id: number) {
    return (label: string) => {
      if (id !== requestRef.current) return
      setPhase({ type: 'working', label, progress: null })
    }
  }

  function runGroq(file: Blob, capture: Capture, durationSec: number, choice: LanguageChoice, id: number) {
    const controller = new AbortController()
    abortRef.current = controller
    return transcribeWithGroq({
      file,
      filename: capture.fileName,
      pcm: capture.pcm,
      slices: capture.completeParts ? capture.parts : undefined,
      completeParts: capture.completeParts,
      apiKey: settingsRef.current.groqApiKey,
      model: settingsRef.current.groqWhisper,
      language: choice,
      durationSec,
      prompt: vocabularyHint(settingsRef.current),
      signal: controller.signal,
      onStatus: statusFor(id),
    })
  }

  function runOpenAI(file: Blob, capture: Capture, durationSec: number, choice: LanguageChoice, id: number) {
    const controller = new AbortController()
    abortRef.current = controller
    return transcribeWithOpenAI({
      file,
      filename: capture.fileName,
      pcm: capture.pcm,
      slices: capture.completeParts ? capture.parts : undefined,
      completeParts: capture.completeParts,
      apiKey: settingsRef.current.openaiApiKey,
      language: choice,
      durationSec,
      prompt: vocabularyHint(settingsRef.current),
      signal: controller.signal,
      onStatus: statusFor(id),
    })
  }

  function runGemini(file: Blob, capture: Capture, durationSec: number, choice: LanguageChoice, id: number) {
    const controller = new AbortController()
    abortRef.current = controller
    return transcribeWithGemini({
      file,
      filename: capture.fileName,
      pcm: capture.pcm,
      slices: capture.completeParts ? capture.parts : undefined,
      completeParts: capture.completeParts,
      apiKey: settingsRef.current.geminiApiKey,
      language: choice,
      durationSec,
      prompt: vocabularyHint(settingsRef.current),
      signal: controller.signal,
      onStatus: statusFor(id),
    })
  }

  function runDeepgram(file: Blob, durationSec: number, choice: LanguageChoice, id: number) {
    const controller = new AbortController()
    abortRef.current = controller
    return transcribeWithDeepgram({
      file,
      apiKey: settingsRef.current.deepgramApiKey,
      language: choice,
      durationSec,
      signal: controller.signal,
      onStatus: statusFor(id),
    })
  }

  function runAssembly(file: Blob, durationSec: number, choice: LanguageChoice, id: number) {
    const controller = new AbortController()
    abortRef.current = controller
    return transcribeWithAssembly({
      file,
      apiKey: settingsRef.current.assemblyApiKey,
      language: choice,
      durationSec,
      signal: controller.signal,
      onStatus: statusFor(id),
    })
  }

  function runBrowser(
    capture: Capture,
    durationSec: number,
    current: Settings,
    choice: LanguageChoice,
    id: number,
  ): Promise<Transcript> {
    const worker = workerRef.current ?? new Worker(new URL('../workers/whisper.worker.ts', import.meta.url), { type: 'module' })
    workerRef.current = worker
    return new Promise((resolve, reject) => {
      let waiter: { resolve: () => void; reject: (error: Error) => void } | null = null
      const fail = (message: string) => {
        const error = new Error(message)
        waiter?.reject(error)
        waiter = null
        reject(error)
      }
      worker.onerror = () => {
        workerRef.current?.terminate()
        workerRef.current = null
        fail('The speech engine hit a browser error. Try again, or pick a smaller model in Settings.')
      }
      worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
        const data = event.data
        if (data.id !== id || data.id !== requestRef.current) return
        if (data.type === 'status') {
          setPhase({ type: 'working', label: data.label, progress: data.progress })
        } else if (data.type === 'ack') {
          waiter?.resolve()
          waiter = null
        } else if (data.type === 'result') {
          resolve(data.transcript)
        } else {
          fail(data.message)
        }
      }
      const arm = () =>
        new Promise<void>((resolveAck, rejectAck) => {
          waiter = { resolve: resolveAck, reject: rejectAck }
        })
      void (async () => {
        const ready = arm()
        worker.postMessage({ id, type: 'begin', model: current.browserModel, language: choice, durationSec })
        await ready
        let index = 0
        const windowSamples = WHISPER_WINDOW_SECONDS * SAMPLE_RATE
        const total = capture.pcm
          ? Math.max(1, Math.ceil(capture.pcm.length / windowSamples))
          : Math.max(1, Math.ceil(durationSec / WHISPER_WINDOW_SECONDS))
        const feed = async (pcm: Float32Array, baseOffset: number) => {
          const size = WHISPER_WINDOW_SECONDS * SAMPLE_RATE
          for (let start = 0; start < pcm.length; start += size) {
            if (id !== requestRef.current) return
            const view = pcm.subarray(start, Math.min(pcm.length, start + size))
            const copy = new Float32Array(view)
            const next = arm()
            worker.postMessage(
              { id, type: 'window', audio: copy, index, total, offsetSec: baseOffset + start / SAMPLE_RATE },
              [copy.buffer],
            )
            index += 1
            await next
          }
        }
        if (capture.pcm) {
          await feed(capture.pcm, 0)
        } else {
          let base = 0
          for (const part of capture.parts) {
            if (id !== requestRef.current) return
            const pcm = await decodeFileTo16k(part)
            await feed(pcm, base)
            base += pcm.length / SAMPLE_RATE
          }
        }
        if (id !== requestRef.current) return
        worker.postMessage({ id, type: 'finish' })
      })().catch((caught: unknown) => {
        if (!isAbort(caught)) fail(caught instanceof Error ? caught.message : 'The speech model stopped.')
      })
    })
  }

  async function chooseTranscript(
    file: Blob,
    capture: Capture,
    durationSec: number,
    choice: LanguageChoice,
    id: number,
    current: Settings,
  ): Promise<{ transcript: Transcript; label: string }> {
    if (current.engine !== 'browser' && !cloudSelected(current)) {
      return { transcript: await dispatchEngine(current.engine, file, capture, durationSec, choice, id), label: engineLabel(current) }
    }
    if (!isIosApp()) {
      if (current.engine === 'browser') {
        return { transcript: await runBrowser(capture, durationSec, current, choice, id), label: browserEngineLabel(current) }
      }
      const allowed = await ensureThirdPartyConsent()
      if (!allowed) {
        return { transcript: await runBrowser(capture, durationSec, current, choice, id), label: browserEngineLabel(current) }
      }
      return { transcript: await dispatchEngine(current.engine, file, capture, durationSec, choice, id), label: engineLabel(current) }
    }
    if (cloudSelected(current)) {
      const allowed = await ensureThirdPartyConsent()
      if (allowed) {
        try {
          return { transcript: await dispatchEngine(current.engine, file, capture, durationSec, choice, id), label: engineLabel(current) }
        } catch (error) {
          const native = await transcribeOnDevice(capture, choice, durationSec)
          if (native) return { transcript: native, label: 'On iPhone · Speech' }
          throw error
        }
      }
    }
    const native = await transcribeOnDevice(capture, choice, durationSec)
    if (native) return { transcript: native, label: 'On iPhone · Speech' }
    const fallback = fallbackEngine(current)
    if (fallback && current.engine === 'browser') {
      const allowed = await ensureThirdPartyConsent()
      if (allowed) {
        const next = { ...current, engine: fallback }
        return { transcript: await dispatchEngine(fallback, file, capture, durationSec, choice, id), label: engineLabel(next) }
      }
    }
    return { transcript: await runBrowser(capture, durationSec, current, choice, id), label: browserEngineLabel(current) }
  }

  function dispatchEngine(
    engine: EngineId,
    file: Blob,
    capture: Capture,
    durationSec: number,
    choice: LanguageChoice,
    id: number,
  ): Promise<Transcript> {
    if (engine === 'openai') return runOpenAI(file, capture, durationSec, choice, id)
    if (engine === 'groq') return runGroq(file, capture, durationSec, choice, id)
    if (engine === 'gemini') return runGemini(file, capture, durationSec, choice, id)
    if (engine === 'assemblyai') return runAssembly(file, durationSec, choice, id)
    if (engine === 'deepgram') return runDeepgram(file, durationSec, choice, id)
    return runBrowser(capture, durationSec, settingsRef.current, choice, id)
  }

  async function transcribeOnDevice(capture: Capture, choice: LanguageChoice, durationSec: number): Promise<Transcript | null> {
    const native = vaakIos()
    if (!native) return null
    try {
      let path = iosPathRef.current
      if (!path) {
        const blob = capture.parts[0]
        if (!blob || blob.size > 8_000_000) return null
        const staged = await native.stageAudio({ base64: await blobToBase64(blob), filename: capture.fileName || 'audio.wav' })
        path = staged.path
      }
      iosPathRef.current = null
      const result = await native.transcribe({ path, language: choice })
      if (!result.ok || !result.text.trim()) return null
      return transcriptFromSpeech({
        text: result.text,
        language: result.language || choice,
        durationSec,
        segments: result.segments ?? [],
      })
    } catch {
      iosPathRef.current = null
      return null
    }
  }

  async function startRecording(call = false) {
    if (phase.type === 'working') return
    setError(null)
    const ios = vaakIos()
    if (ios && !call) {
      nativeRef.current = true
      recordedRef.current = 0
      bookmarksRef.current = []
      iosPathRef.current = null
      setBookmarks([])
      setLiveLines([])
      setRecordedSeconds(0)
      setPhase({ type: 'working', label: 'Requesting the microphone…', progress: null })
      try {
        await ios.startRecording()
        const listener = await ios.addListener('level', (event) => setLevel(Math.max(0, Math.min(1, event.value))))
        levelListenerRef.current = listener
        setPhase({ type: 'recording' })
      } catch (caught) {
        nativeRef.current = false
        setPhase({ type: 'idle' })
        setError(micErrorMessage(caught))
      }
      return
    }
    const bridge = androidBridge()
    if (bridge) {
      nativeRef.current = true
      recordedRef.current = 0
      bookmarksRef.current = []
      setBookmarks([])
      setLiveLines([])
      setRecordedSeconds(0)
      setPhase({ type: 'recording' })
      try {
        if (call) bridge.startCallAudio()
        else bridge.startMic()
      } catch (caught) {
        nativeRef.current = false
        setPhase({ type: 'idle' })
        setError(micErrorMessage(caught))
      }
      return
    }
    setPhase({ type: 'working', label: call ? 'Choose the call tab and turn on its audio…' : 'Requesting the microphone…', progress: null })
    const recorder = new MicRecorder()
    try {
      const cloud = cloudReady(settingsRef.current)
      await recorder.start(setLevel, { live: cloud, call, onShareEnded: () => void stopRef.current() })
      recorderRef.current = recorder
      recordedRef.current = 0
      bookmarksRef.current = []
      setBookmarks([])
      setLiveLines([])
      setRecordedSeconds(0)
      setPhase({ type: 'recording' })
    } catch (caught) {
      recorder.cancel()
      setPhase({ type: 'idle' })
      setError(micErrorMessage(caught))
    }
  }

  async function stopRecording() {
    if (nativeRef.current && vaakIos()) {
      const ios = vaakIos()
      nativeRef.current = false
      setLevel(0)
      void levelListenerRef.current?.remove()
      levelListenerRef.current = null
      setPhase({ type: 'working', label: 'Finishing the recording…', progress: null })
      if (!ios) {
        setPhase({ type: 'idle' })
        setError('The iPhone recorder is not available. Allow the microphone and try again.')
        return
      }
      try {
        const stopped = await ios.stopRecording()
        iosPathRef.current = stopped.path
        const response = await fetch(iosFileUrl(stopped.path))
        if (!response.ok) throw new Error('The recording could not be read back.')
        const blob = await response.blob()
        const file = new File([blob], 'recording.wav', { type: 'audio/wav' })
        await ingestRecording(file)
      } catch (caught) {
        iosPathRef.current = null
        setPhase({ type: 'idle' })
        setError(micErrorMessage(caught))
      }
      return
    }
    if (nativeRef.current) {
      nativeRef.current = false
      setLevel(0)
      setPhase({ type: 'working', label: 'Finishing the recording…', progress: null })
      const bridge = androidBridge()
      if (!bridge) {
        setPhase({ type: 'idle' })
        setError('The Android recorder is not available. Allow the microphone and try again.')
        return
      }
      try {
        bridge.stop()
      } catch (caught) {
        setPhase({ type: 'idle' })
        setError(micErrorMessage(caught))
      }
      return
    }
    const recorder = recorderRef.current
    if (!recorder) return
    recorderRef.current = null
    liveAbortRef.current?.abort()
    setLevel(0)
    setPhase({ type: 'working', label: 'Finishing the recording…', progress: null })
    try {
      const captured = await recorder.stop()
      const extension = captured.mime.includes('mp4') ? 'm4a' : captured.mime.includes('ogg') ? 'ogg' : 'webm'
      await runCapture({
        fileName: `recording.${extension}`,
        durationSec: Math.min(recordedRef.current, MAX_RECORD_SECONDS),
        pcm: null,
        parts: captured.parts,
        completeParts: true,
        heard: captured.heard,
      })
    } catch (caught) {
      setPhase({ type: 'idle' })
      setError(micErrorMessage(caught))
    }
  }

  useEffect(() => {
    stopRef.current = stopRecording
  })

  useEffect(() => {
    if (phase.type !== 'recording') return
    if (!cloudReady(settingsRef.current)) return
    const timer = window.setInterval(() => {
      void liveSliceRef.current()
    }, 6_000)
    return () => window.clearInterval(timer)
  }, [phase.type])

  useEffect(() => {
    liveSliceRef.current = transcribeLiveSlice
  })

  async function transcribeLiveSlice() {
    const recorder = recorderRef.current
    if (!recorder || liveBusyRef.current || phase.type !== 'recording') return
    liveBusyRef.current = true
    const offset = Math.max(0, recordedRef.current - 6)
    const controller = new AbortController()
    liveAbortRef.current = controller
    try {
      const blob = await recorder.pullLive()
      if (!blob || controller.signal.aborted) return
      const current = settingsRef.current
      const choice = languageRef.current
      const onStatus = () => undefined
      const transcript =
        current.engine === 'openai'
          ? await transcribeWithOpenAI({
              file: blob,
              filename: 'live.webm',
              apiKey: current.openaiApiKey,
              language: choice,
              durationSec: 6,
              prompt: vocabularyHint(current),
              signal: controller.signal,
              onStatus,
            })
          : current.engine === 'gemini'
            ? await transcribeWithGemini({
                file: blob,
                filename: 'live.webm',
                apiKey: current.geminiApiKey,
                language: choice,
                durationSec: 6,
                prompt: vocabularyHint(current),
                signal: controller.signal,
                onStatus,
              })
            : await transcribeWithGroq({
                file: blob,
                filename: 'live.webm',
                pcm: null,
                apiKey: current.groqApiKey,
                model: current.groqWhisper,
                language: choice,
                durationSec: 6,
                prompt: vocabularyHint(current),
                signal: controller.signal,
                onStatus,
              })
      const text = transcript.englishText || transcript.originalText
      if (!text.trim() || controller.signal.aborted) return
      setLiveLines((lines) => [...lines, { start: offset, text: text.trim() }])
    } catch (caught) {
      if (!isAbort(caught)) setLiveLines((lines) => lines)
    } finally {
      liveBusyRef.current = false
    }
  }

  function addBookmark() {
    if (phase.type !== 'recording') return
    const mark = { id: crypto.randomUUID(), timeSec: recordedRef.current, label: 'Bookmark' }
    bookmarksRef.current = [...bookmarksRef.current, mark]
    setBookmarks(bookmarksRef.current)
  }

  async function recordCall() {
    if (phase.type === 'recording') return
    await startRecording(true)
  }

  async function toggleRecording() {
    if (phase.type === 'recording') {
      await stopRecording()
      return
    }
    await startRecording()
  }

  async function takeFile(file: File) {
    if (phase.type === 'recording' || phase.type === 'working') return
    const problem = fileAcceptError(file, MAX_UPLOAD_BYTES)
    if (problem) {
      setError(problem)
      return
    }
    setPhase({ type: 'working', label: 'Reading the audio…', progress: null })
    setError(null)
    try {
      const pcm = await decodeFileTo16k(file)
      await runCapture({
        fileName: file.name,
        durationSec: pcm.length / SAMPLE_RATE,
        pcm,
        parts: [file],
        completeParts: false,
        heard: true,
      })
    } catch (caught) {
      setPhase({ type: 'idle' })
      setError(decodeErrorMessage(caught))
    }
  }

  async function ingestRecording(file: File) {
    setError(null)
    setPhase({ type: 'working', label: 'Reading the recording…', progress: null })
    try {
      const pcm = await decodeFileTo16k(file)
      await runCapture({
        fileName: file.name,
        durationSec: pcm.length / SAMPLE_RATE,
        pcm,
        parts: [file],
        completeParts: false,
        heard: true,
      })
    } catch (caught) {
      setPhase({ type: 'idle' })
      setError(decodeErrorMessage(caught))
    }
  }

  function failNative(message: string) {
    nativeRef.current = false
    recorderRef.current = null
    setLevel(0)
    setPhase({ type: 'idle' })
    setError(message)
  }

  async function loadSample(file: string, fileName: string) {
    if (phase.type === 'recording' || phase.type === 'working') return
    setPhase({ type: 'working', label: 'Loading the sample…', progress: null })
    setError(null)
    try {
      const response = await fetch(`${import.meta.env.BASE_URL}${file}`)
      if (!response.ok) throw new Error('The sample clip could not be loaded.')
      const blob = await response.blob()
      const pcm = await decodeFileTo16k(blob)
      await runCapture({
        fileName,
        durationSec: pcm.length / SAMPLE_RATE,
        pcm,
        parts: [blob],
        completeParts: false,
        heard: true,
      })
    } catch (caught) {
      setPhase({ type: 'idle' })
      setError(decodeErrorMessage(caught))
    }
  }

  function showSampleReport() {
    setSampleMode(true)
  }

  function hideSampleReport() {
    setSampleMode(false)
  }

  return {
    settings,
    updateSettings,
    language,
    setLanguage,
    phase,
    error,
    audio,
    result,
    analysis,
    sampleMode,
    recordedSeconds,
    level,
    toggleRecording,
    takeFile,
    loadSample,
    ingestRecording,
    failNative,
    cancel,
    showSampleReport,
    hideSampleReport,
    runAnalysis: () => {
      if (result) void runAnalysis(result.transcript.englishText, requestRef.current)
    },
    engineLabel: engineLabel(settings),
    liveLines,
    bookmarks,
    addBookmark,
    recordCall,
    setOnComplete: useCallback((fn: NonNullable<typeof onCompleteRef.current> | null) => {
      onCompleteRef.current = fn
    }, []),
  }
}

function browserEngineLabel(settings: Settings): string {
  const names = { tiny: 'Tiny', base: 'Base', small: 'Small' } as const
  if (isIosApp()) return `On iPhone · Whisper ${names[settings.browserModel]}`
  return `In browser · Whisper ${names[settings.browserModel]}`
}

function cloudSelected(settings: Settings): boolean {
  if (settings.engine === 'groq') return settings.groqApiKey.trim().length > 0
  if (settings.engine === 'openai') return settings.openaiApiKey.trim().length > 0
  if (settings.engine === 'gemini') return settings.geminiApiKey.trim().length > 0
  if (settings.engine === 'assemblyai') return settings.assemblyApiKey.trim().length > 0
  if (settings.engine === 'deepgram') return settings.deepgramApiKey.trim().length > 0
  return false
}

function fallbackEngine(settings: Settings): EngineId | null {
  if (settings.groqApiKey.trim()) return 'groq'
  if (settings.openaiApiKey.trim()) return 'openai'
  if (settings.geminiApiKey.trim()) return 'gemini'
  if (settings.assemblyApiKey.trim()) return 'assemblyai'
  if (settings.deepgramApiKey.trim()) return 'deepgram'
  return null
}

async function settingsForSpeakers(current: Settings): Promise<Settings> {
  const uploads =
    (current.speakerMode === 'assemblyai' && current.assemblyApiKey.trim().length > 0) ||
    (current.speakerMode === 'deepgram' && current.deepgramApiKey.trim().length > 0) ||
    (current.engine === 'gemini' && current.geminiApiKey.trim().length > 0) ||
    hasAnalysisKey(current)
  if (!uploads || (await ensureThirdPartyConsent())) return current
  return {
    ...current,
    groqApiKey: '',
    openaiApiKey: '',
    geminiApiKey: '',
    assemblyApiKey: '',
    deepgramApiKey: '',
    speakerMode: 'approximate',
  }
}

function androidBridge(): {
  isAvailable?: () => boolean
  startMic: () => void
  startCallAudio: () => void
  stop: () => void
} | null {
  const native = (window as unknown as {
    VaakNative?: {
      isAvailable?: () => boolean
      startMic: () => void
      startCallAudio: () => void
      stop: () => void
    }
  }).VaakNative
  if (!native || typeof native.startMic !== 'function' || typeof native.stop !== 'function') return null
  if (typeof native.isAvailable === 'function' && !native.isAvailable()) return null
  return native
}

function cloudReady(settings: Settings): boolean {
  if (settings.engine === 'groq') return settings.groqApiKey.trim().length > 0
  if (settings.engine === 'openai') return settings.openaiApiKey.trim().length > 0
  if (settings.engine === 'gemini') return settings.geminiApiKey.trim().length > 0
  if (settings.engine === 'assemblyai') return settings.assemblyApiKey.trim().length > 0
  if (settings.engine === 'deepgram') return settings.deepgramApiKey.trim().length > 0
  return false
}
