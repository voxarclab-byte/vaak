import { useEffect, useRef, useState } from 'react'
import {
  decodeErrorMessage,
  decodeFileTo16k,
  MicRecorder,
  micErrorMessage,
} from '../lib/audio.ts'
import { analyzeTranscript, hasAnalysisKey } from '../lib/analysis.ts'
import type { AnalysisPhase } from '../components/analysis-panel.tsx'
import { friendlyModelError } from '../lib/errors.ts'
import { transcribeWithGroq } from '../lib/groq.ts'
import { transcribeWithOpenAI } from '../lib/openai.ts'
import { loadSettings, saveSettings } from '../lib/storage.ts'
import {
  audioProblem,
  fileAcceptError,
  isSilent,
  MAX_AUDIO_SECONDS,
  MAX_GROQ_AUDIO_SECONDS,
  MAX_GROQ_UPLOAD_BYTES,
  MAX_UPLOAD_BYTES,
} from '../lib/text.ts'
import type { LanguageChoice, Settings, Transcript, WorkerResponse } from '../lib/types.ts'

export type Phase =
  | { type: 'idle' }
  | { type: 'recording' }
  | { type: 'working'; label: string; progress: number | null }

export type AudioMeta = {
  url: string
  fileName: string
  durationSec: number
  blob: Blob
}

export type RunResult = {
  transcript: Transcript
  fileName: string
  engineLabel: string
  elapsedMs: number
}

function engineLabel(settings: Settings): string {
  if (settings.engine === 'groq') {
    return settings.groqWhisper === 'whisper-large-v3-turbo' ? 'Groq · Whisper Turbo' : 'Groq · Whisper Large v3'
  }
  if (settings.engine === 'openai') return 'OpenAI · whisper-1'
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
  const audioUrlRef = useRef<string | null>(null)
  const settingsRef = useRef(settings)
  const languageRef = useRef(language)
  const stopRef = useRef<() => Promise<void>>(async () => {})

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
      if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current)
    }
  }, [])

  useEffect(() => {
    if (phase.type !== 'recording') return
    const started = Date.now()
    const timer = window.setInterval(() => {
      const seconds = (Date.now() - started) / 1000
      setRecordedSeconds(seconds)
      if (seconds >= 5 * 60) void stopRef.current()
    }, 200)
    return () => window.clearInterval(timer)
  }, [phase.type])

  function updateSettings(next: Settings) {
    settingsRef.current = next
    setSettings(next)
    saveSettings(next)
  }

  function rememberAudio(blob: Blob, fileName: string, durationSec: number) {
    if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current)
    const url = URL.createObjectURL(blob)
    audioUrlRef.current = url
    setAudio({ url, fileName, durationSec, blob })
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
    analysisAbortRef.current?.abort()
    const controller = new AbortController()
    analysisAbortRef.current = controller
    setAnalysis({ status: 'loading' })
    try {
      const report = await analyzeTranscript({
        englishText: text,
        settings: current,
        meetingDate: new Date(),
        signal: controller.signal,
      })
      if (id !== requestRef.current) return
      setAnalysis({ status: 'ready', report })
    } catch (caught) {
      if (id !== requestRef.current || isAbort(caught)) return
      setAnalysis({ status: 'error', message: friendlyModelError(caught) })
    }
  }

  async function runWithPcm(pcm: Float32Array, blob: Blob, fileName: string) {
    const durationSec = pcm.length / 16_000
    rememberAudio(blob, fileName, durationSec)
    const currentSettings = settingsRef.current
    const maxSeconds = currentSettings.engine === 'groq' ? MAX_GROQ_AUDIO_SECONDS : MAX_AUDIO_SECONDS
    const problem = audioProblem(pcm.length, maxSeconds)
    if (problem) {
      setError(problem)
      setPhase({ type: 'idle' })
      return
    }
    if (isSilent(pcm)) {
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

    try {
      const transcript =
        current.engine === 'openai'
          ? await runOpenAI(blob, fileName, pcm, durationSec, choice, id)
          : current.engine === 'groq'
            ? await runGroq(blob, fileName, pcm, durationSec, choice, id)
            : await runBrowser(pcm, current, choice, id)
      if (id !== requestRef.current) return
      setResult({
        transcript,
        fileName,
        engineLabel: engineLabel(current),
        elapsedMs: performance.now() - started,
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

  function runGroq(
    blob: Blob,
    fileName: string,
    pcm: Float32Array,
    durationSec: number,
    choice: LanguageChoice,
    id: number,
  ) {
    const controller = new AbortController()
    abortRef.current = controller
    return transcribeWithGroq({
      file: blob,
      filename: fileName,
      pcm,
      apiKey: settingsRef.current.groqApiKey,
      model: settingsRef.current.groqWhisper,
      language: choice,
      durationSec: durationSec || pcm.length / 16_000,
      signal: controller.signal,
      onStatus: (label) => {
        if (id !== requestRef.current) return
        setPhase({ type: 'working', label, progress: null })
      },
    })
  }

  function runOpenAI(
    blob: Blob,
    fileName: string,
    pcm: Float32Array,
    durationSec: number,
    choice: LanguageChoice,
    id: number,
  ) {
    const controller = new AbortController()
    abortRef.current = controller
    return transcribeWithOpenAI({
      file: blob,
      filename: fileName,
      apiKey: settingsRef.current.openaiApiKey,
      language: choice,
      durationSec: durationSec || pcm.length / 16_000,
      signal: controller.signal,
      onStatus: (label) => {
        if (id !== requestRef.current) return
        setPhase({ type: 'working', label, progress: null })
      },
    })
  }

  function runBrowser(
    pcm: Float32Array,
    current: Settings,
    choice: LanguageChoice,
    id: number,
  ): Promise<Transcript> {
    const worker = workerRef.current ?? new Worker(new URL('../workers/whisper.worker.ts', import.meta.url), { type: 'module' })
    workerRef.current = worker
    const copy = new Float32Array(pcm)
    return new Promise((resolve, reject) => {
      worker.onerror = () => {
        workerRef.current?.terminate()
        workerRef.current = null
        reject(new Error('The speech engine hit a browser error. Try again, or pick a smaller model in Settings.'))
      }
      worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
        const data = event.data
        if (data.id !== id || data.id !== requestRef.current) return
        if (data.type === 'status') {
          setPhase({ type: 'working', label: data.label, progress: data.progress })
        } else if (data.type === 'result') {
          resolve(data.transcript)
        } else {
          reject(new Error(data.message))
        }
      }
      worker.postMessage(
        {
          id,
          type: 'transcribe',
          model: current.browserModel,
          audio: copy,
          language: choice,
        },
        [copy.buffer],
      )
    })
  }

  async function startRecording() {
    if (phase.type === 'working') return
    setError(null)
    setPhase({ type: 'working', label: 'Requesting the microphone…', progress: null })
    const recorder = new MicRecorder()
    try {
      await recorder.start(setLevel)
      recorderRef.current = recorder
      setRecordedSeconds(0)
      setPhase({ type: 'recording' })
    } catch (caught) {
      recorder.cancel()
      setPhase({ type: 'idle' })
      setError(micErrorMessage(caught))
    }
  }

  async function stopRecording() {
    const recorder = recorderRef.current
    if (!recorder) return
    recorderRef.current = null
    setLevel(0)
    setPhase({ type: 'working', label: 'Finishing the recording…', progress: null })
    try {
      const captured = await recorder.stop()
      await runWithPcm(captured.pcm, captured.wav, 'recording.wav')
    } catch (caught) {
      setPhase({ type: 'idle' })
      setError(micErrorMessage(caught))
    }
  }

  useEffect(() => {
    stopRef.current = stopRecording
  })

  async function toggleRecording() {
    if (phase.type === 'recording') {
      await stopRecording()
      return
    }
    await startRecording()
  }

  async function takeFile(file: File) {
    if (phase.type === 'recording' || phase.type === 'working') return
    const maxBytes = settingsRef.current.engine === 'groq' ? MAX_GROQ_UPLOAD_BYTES : MAX_UPLOAD_BYTES
    const problem = fileAcceptError(file, maxBytes)
    if (problem) {
      setError(problem)
      return
    }
    setPhase({ type: 'working', label: 'Reading the audio…', progress: null })
    setError(null)
    try {
      const pcm = await decodeFileTo16k(file)
      await runWithPcm(pcm, file, file.name)
    } catch (caught) {
      setPhase({ type: 'idle' })
      setError(decodeErrorMessage(caught))
    }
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
      await runWithPcm(pcm, blob, fileName)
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
    cancel,
    showSampleReport,
    hideSampleReport,
    runAnalysis: () => {
      if (result) void runAnalysis(result.transcript.englishText, requestRef.current)
    },
    engineLabel: engineLabel(settings),
  }
}
