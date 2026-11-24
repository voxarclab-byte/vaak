import { LoaderCircle, Mic, Square, Upload } from 'lucide-react'
import { useRef, useState } from 'react'
import type { ChangeEvent, DragEvent } from 'react'
import { Button } from './ui/button.tsx'
import { isIosApp } from '../lib/platform.ts'
import { SAMPLES } from '../lib/samples.ts'
import { formatClock, MAX_RECORD_SECONDS, WARN_RECORD_SECONDS } from '../lib/text.ts'
import type { LanguageChoice, Settings } from '../lib/types.ts'
import type { AudioMeta, Phase } from '../hooks/use-transcription.ts'

const CHOICES: Array<{ id: LanguageChoice; short: string; long: string }> = [
  { id: 'auto', short: 'Auto', long: 'Auto' },
  { id: 'en', short: 'En', long: 'English' },
  { id: 'hi', short: 'हिं', long: 'हिन्दी' },
  { id: 'ta', short: 'த', long: 'தமிழ்' },
]

export function ControlPanel({
  language,
  setLanguage,
  phase,
  recordedSeconds,
  level,
  audio,
  settings,
  toggleRecording,
  takeFile,
  loadSample,
  cancel,
  error,
}: {
  language: LanguageChoice
  setLanguage: (language: LanguageChoice) => void
  phase: Phase
  recordedSeconds: number
  level: number
  audio: AudioMeta | null
  settings: Settings
  toggleRecording: () => void
  takeFile: (file: File) => void
  loadSample: (file: string, fileName: string) => void
  cancel: () => void
  error?: string | null
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const ios = isIosApp()
  const [dragOver, setDragOver] = useState(false)
  const busy = phase.type === 'working'
  const recording = phase.type === 'recording'
  const nearLimit = recording && recordedSeconds >= WARN_RECORD_SECONDS
  const clock = formatClock(Math.min(recordedSeconds, MAX_RECORD_SECONDS))

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    setDragOver(false)
    const file = event.dataTransfer.files[0]
    if (file) takeFile(file)
  }

  function onBrowse(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (file) takeFile(file)
  }

  return (
    <section className="no-print rounded-3xl border border-line bg-card p-5 shadow-card lg:sticky lg:top-4">
      <p className="text-xs font-medium tracking-[0.16em] text-soft uppercase">Language</p>
      <div className="mt-2 grid grid-cols-4 gap-1 rounded-2xl bg-mist p-1" role="radiogroup" aria-label="Speech language">
        {CHOICES.map((choice) => {
          const selected = language === choice.id
          return (
            <button
              key={choice.id}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={busy || recording}
              onClick={() => setLanguage(choice.id)}
              className={`rounded-xl px-1 py-2 text-sm transition-colors focus-visible:ring-2 focus-visible:ring-leaf/40 focus-visible:outline-none disabled:opacity-45 ${
                selected ? 'bg-card font-medium text-ink shadow-sm' : 'text-soft hover:text-ink'
              }`}
            >
              <span className="sm:hidden">{choice.short}</span>
              <span className="hidden sm:inline">{choice.long}</span>
            </button>
          )
        })}
      </div>
      <p className="mt-2 text-xs leading-relaxed text-soft">
        Auto picks the language. Choose one when you already know it — that skips detection.
      </p>

      <div className="mt-6 flex flex-col items-center">
        <button
          type="button"
          className={`flex h-24 w-24 items-center justify-center rounded-full text-white transition-colors focus-visible:ring-2 focus-visible:ring-clay/40 focus-visible:outline-none disabled:opacity-45 ${
            recording ? 'record-live bg-clay' : 'bg-clay hover:bg-clay-deep'
          }`}
          onClick={(event) => {
            event.preventDefault()
            event.stopPropagation()
            toggleRecording()
          }}
          disabled={busy}
          aria-pressed={recording}
          aria-label={recording ? 'Stop recording' : 'Start recording'}
        >
          {busy ? <LoaderCircle className="h-7 w-7 animate-spin" /> : recording ? <Square className="h-7 w-7" /> : <Mic className="h-8 w-8" />}
        </button>
        <p
          className={`mt-3 font-medium tabular-nums ${nearLimit ? 'text-lg text-clay-deep' : 'text-ink'} ${recording ? 'text-lg' : 'text-sm'}`}
          aria-live="polite"
          aria-label={recording ? `Recording timer ${clock}` : 'Record length'}
        >
          {recording ? `${clock} / ${formatClock(MAX_RECORD_SECONDS)}` : busy && phase.type === 'working' ? phase.label : 'Record'}
        </p>
        {error ? (
          <p className="mt-2 max-w-xs text-center text-sm text-clay" role="alert">
            {error}
          </p>
        ) : null}
        <p className={`max-w-[16rem] text-center text-xs ${nearLimit ? 'font-medium text-clay-deep' : 'text-soft'}`}>
          {nearLimit
            ? 'About to hit 60:00. Recording stops and keeps the audio.'
            : recording
              ? ios
                ? 'Recording continues if you lock the phone or switch apps.'
                : 'Keep this tab in front. The screen stays awake when the browser allows it.'
              : 'Up to 60:00'}
        </p>
        {recording ? (
          <div className="mt-3 h-1.5 w-40 overflow-hidden rounded-full bg-mist">
            <div className="h-full rounded-full bg-clay transition-[width]" style={{ width: `${Math.round(level * 100)}%` }} />
          </div>
        ) : null}
      </div>

      <div
        className={`mt-6 rounded-2xl border border-dashed px-4 py-4 text-center transition-colors ${
          dragOver ? 'border-leaf bg-leaf/5' : 'border-line bg-paper/60'
        }`}
        onDragOver={(event) => {
          event.preventDefault()
          if (!busy && !recording) setDragOver(true)
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={onDrop}
      >
        <Upload className="mx-auto h-4 w-4 text-soft" />
        <p className="mt-2 text-sm text-ink">{ios ? 'Import audio · mp3, wav, m4a, webm, or ogg' : 'Drop mp3, wav, m4a, webm, or ogg'}</p>
        <Button
          className="mt-3"
          variant="outline"
          size="sm"
          disabled={busy || recording}
          onClick={() => inputRef.current?.click()}
        >
          Browse files
        </Button>
        <input
          ref={inputRef}
          className="sr-only"
          type="file"
          accept="audio/mpeg,audio/wav,audio/x-wav,audio/mp4,audio/webm,audio/ogg,.mp3,.wav,.m4a,.webm,.ogg"
          onChange={onBrowse}
        />
      </div>

      {audio ? <RecordingPlayback key={audio.urls[0] ?? audio.fileName} urls={audio.urls} /> : null}

      <div className="mt-6">
        <p className="text-xs font-medium tracking-[0.16em] text-soft uppercase">Try a sample</p>
        <div className="mt-2 grid grid-cols-2 gap-2">
          {SAMPLES.map((sample) => (
            <button
              key={sample.id}
              type="button"
              disabled={busy || recording}
              onClick={() => loadSample(sample.file, `${sample.id}.mp3`)}
              className="rounded-2xl border border-line bg-paper/50 px-3 py-2.5 text-left transition-colors hover:border-leaf/40 hover:bg-leaf/5 focus-visible:ring-2 focus-visible:ring-leaf/40 focus-visible:outline-none disabled:opacity-45"
            >
              <span className="block text-sm font-medium text-ink">{sample.title}</span>
              <span className="block text-xs text-soft">{sample.hint}</span>
            </button>
          ))}
        </div>
      </div>

      <p className="mt-5 text-xs leading-relaxed text-soft">
        {ios && settings.engine === 'browser'
          ? 'Speech recognition runs on this iPhone. Audio is not uploaded.'
          : ios
            ? `Audio is sent to ${engineName(settings.engine)} only after you agree. Your key stays on this iPhone.`
            : settings.engine === 'browser'
          ? 'Audio stays on this device. An hour is processed in 30-second steps and can take a long time. The first run downloads Whisper.'
          : settings.engine === 'groq'
            ? 'Audio is sent to Groq in about 10-minute parts, each under 25 MB. A failed part is retried. Your key stays in this browser.'
            : settings.engine === 'gemini'
              ? 'Audio is sent to Gemini in parts. Longer parts use the Files API. Your key stays in this browser.'
              : 'Audio is sent to OpenAI in about 10-minute parts, each under 25 MB. Your key stays in this browser.'}
      </p>
      {busy ? (
        <Button className="mt-3 w-full" variant="ghost" onClick={cancel}>
          Cancel
        </Button>
      ) : null}
    </section>
  )
}

function engineName(engine: Settings['engine']): string {
  if (engine === 'groq') return 'Groq'
  if (engine === 'openai') return 'OpenAI'
  if (engine === 'gemini') return 'Gemini'
  if (engine === 'assemblyai') return 'AssemblyAI'
  if (engine === 'deepgram') return 'Deepgram'
  return 'the provider'
}

function RecordingPlayback({ urls }: { urls: string[] }) {
  const [index, setIndex] = useState(0)
  const src = urls[index]
  if (!src) return null
  return (
    <div className="mt-4">
      <audio
        key={src}
        className="w-full"
        controls
        autoPlay
        src={src}
        preload="metadata"
        onEnded={() => {
          if (index < urls.length - 1) setIndex(index + 1)
        }}
      />
      {urls.length > 1 ? (
        <p className="mt-1 text-xs text-soft">
          Playback part {index + 1} of {urls.length}
        </p>
      ) : null}
    </div>
  )
}
