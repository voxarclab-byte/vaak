import { Bookmark } from 'lucide-react'
import { ControlPanel } from './control-panel.tsx'
import { Button } from './ui/button.tsx'
import { formatStamp } from '../lib/text.ts'
import type { Settings } from '../lib/types.ts'
import type { AudioMeta, Phase } from '../hooks/use-transcription.ts'
import type { LanguageChoice } from '../lib/types.ts'

export function RecordScreen({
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
  liveLines,
  bookmarks,
  onBookmark,
  onRecordCall,
  cloudLive,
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
  liveLines: Array<{ start: number; text: string }>
  bookmarks: Array<{ id: string; timeSec: number; label: string }>
  onBookmark: () => void
  onRecordCall: () => void
  cloudLive: boolean
}) {
  const recording = phase.type === 'recording'
  return (
    <div className="mx-auto grid w-full max-w-6xl gap-5 px-4 py-4 lg:grid-cols-[22rem_minmax(0,1fr)]">
      <div>
        <ControlPanel
          language={language}
          setLanguage={setLanguage}
          phase={phase}
          recordedSeconds={recordedSeconds}
          level={level}
          audio={audio}
          settings={settings}
          toggleRecording={toggleRecording}
          takeFile={takeFile}
          loadSample={loadSample}
          cancel={cancel}
        />
        {recording ? (
          <Button className="mt-3 w-full" variant="outline" onClick={onBookmark}>
            <Bookmark className="h-4 w-4" />
            Bookmark this moment
          </Button>
        ) : (
          <Button className="mt-3 w-full" variant="outline" onClick={onRecordCall}>
            Record a call tab
          </Button>
        )}
        <p className="mt-2 text-xs leading-relaxed text-soft">
          On a computer, record a Zoom, Meet, or Teams tab plus your microphone. Share the tab and turn its audio on. This stays in the browser.
        </p>
      </div>
      <section className="rounded-3xl border border-line bg-card p-4">
        <h2 className="text-xs font-medium tracking-[0.16em] text-soft uppercase">Live transcript</h2>
        <p className="mt-2 text-sm text-soft">
          {cloudLive
            ? 'With a cloud key, a short slice is transcribed about every 6 seconds while you record. A full pass still runs after you stop. Keep this tab in front.'
            : 'Live text needs a Groq, OpenAI, or Gemini key. The full transcript still runs after you stop, including in-browser Whisper.'}
        </p>
        <ul className="mt-4 space-y-3">
          {liveLines.map((line) => (
            <li key={`${line.start}-${line.text.slice(0, 12)}`} className="text-sm text-ink">
              <span className="mr-2 text-xs text-clay">{formatStamp(line.start)}</span>
              {line.text}
            </li>
          ))}
          {bookmarks.map((mark) => (
            <li key={mark.id} className="text-xs text-clay">
              Bookmark {formatStamp(mark.timeSec)}
            </li>
          ))}
          {liveLines.length === 0 && recording ? <li className="text-sm text-soft">Listening…</li> : null}
        </ul>
        {phase.type === 'working' ? (
          <p className="mt-4 text-sm text-ink">
            {phase.label}
            {phase.progress != null ? ` · ${Math.round(phase.progress * 100)}%` : ''}
          </p>
        ) : null}
      </section>
    </div>
  )
}
