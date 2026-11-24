import { useState } from 'react'
import { Bookmark } from 'lucide-react'
import { ControlPanel } from './control-panel.tsx'
import { Button } from './ui/button.tsx'
import { formatStamp } from '../lib/text.ts'
import { cloudEnabled, hostedEnabled } from '../lib/cloud.ts'
import { isIosApp } from '../lib/platform.ts'
import { sendRecallBot, recallTranscript } from '../lib/recall.ts'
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
  error,
  liveLines,
  bookmarks,
  onBookmark,
  onRecordCall,
  onImportBot,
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
  error: string | null
  liveLines: Array<{ start: number; text: string }>
  bookmarks: Array<{ id: string; timeSec: number; label: string }>
  onBookmark: () => void
  onRecordCall: () => void
  onImportBot: (text: string, title: string) => void
  cloudLive: boolean
}) {
  const recording = phase.type === 'recording'
  const [meetingUrl, setMeetingUrl] = useState('')
  const [botNote, setBotNote] = useState('')
  const ios = isIosApp()
  const native = !ios && typeof window !== 'undefined' && 'VaakNative' in window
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
          error={error}
        />
        {recording ? (
          <Button className="mt-3 w-full" variant="outline" onClick={onBookmark}>
            <Bookmark className="h-4 w-4" />
            Bookmark this moment
          </Button>
        ) : ios ? null : (
          <Button className="mt-3 w-full" variant="outline" onClick={onRecordCall}>
            {native ? 'Record call audio' : 'Record a call tab'}
          </Button>
        )}
        {ios ? (
          <p className="mt-2 text-xs leading-relaxed text-soft">
            The microphone keeps recording if you leave Vaak, and the Live Activity shows the timer. It stops when you tap stop.
          </p>
        ) : (
          <p className="mt-2 text-xs leading-relaxed text-soft">
            On a computer, record a Zoom, Meet, or Teams tab plus your microphone. Share the tab and turn its audio on. This stays in the browser.
          </p>
        )}
      </div>
      <section className="rounded-3xl border border-line bg-card p-4">
        <h2 className="text-xs font-medium tracking-[0.16em] text-soft uppercase">Live transcript</h2>
        <p className="mt-2 text-sm text-soft">
          {ios
            ? 'Speech recognition runs on this iPhone. The transcript is written when you stop. A cloud key is optional, and audio leaves the phone only after you agree.'
            : cloudLive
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
          {native && recording ? <li className="text-sm text-soft">Recording on this phone. The transcript is created when you stop.</li> : null}
          {ios && recording ? <li className="text-sm text-soft">Recording on this iPhone. The timer stays in the Dynamic Island if you leave Vaak.</li> : null}
          {liveLines.length === 0 && recording && !native && !ios ? <li className="text-sm text-soft">Listening…</li> : null}
        </ul>
        {ios ? null : (
        <div className="mt-6 rounded-2xl border border-line p-3">
          <h2 className="text-xs font-medium tracking-[0.16em] text-soft uppercase">Send a bot</h2>
          <p className="mt-2 text-sm text-soft">
            Paste a Zoom, Meet, or Teams link. Vaak asks Recall.ai to join. This needs your Recall key
            {cloudEnabled() ? ' and the configured helper.' : '. With no helper deployed, the browser calls Recall directly and may be blocked.'}
          </p>
          <input
            value={meetingUrl}
            onChange={(event) => setMeetingUrl(event.target.value)}
            placeholder="https://meet.google.com/…"
            aria-label="Meeting link"
            className="mt-3 w-full rounded-xl border border-line bg-paper px-3 py-2 text-sm text-ink"
          />
          <Button
            className="mt-2"
            size="sm"
            variant="outline"
            onClick={() => {
              setBotNote('Asking Recall.ai to join…')
              void sendRecallBot({ meetingUrl, apiKey: settings.recallApiKey, region: settings.recallRegion })
                .then(async (bot) => {
                  setBotNote(`Bot ${bot.id.slice(0, 8)} is ${bot.status}. Checking for a transcript…`)
                  const later = await recallTranscript({ botId: bot.id, apiKey: settings.recallApiKey, region: settings.recallRegion })
                  if (later.text.trim()) onImportBot(later.text, 'Recall meeting')
                  else setBotNote(`Bot status: ${later.status}. Import again from Settings when the call has ended, or open the Recall dashboard.`)
                })
                .catch((error: unknown) => setBotNote(error instanceof Error ? error.message : 'The bot could not be sent.'))
            }}
          >
            Send bot
          </Button>
          {botNote ? <p className="mt-2 text-sm text-ink">{botNote}</p> : null}
          {native ? (
            <p className="mt-3 text-xs text-soft">This Android build can record the mic, and playback audio on Android 10+, without leaving the app.</p>
          ) : null}
          {hostedEnabled() && settings.hostedOptIn ? (
            <p className="mt-2 text-xs text-soft">Hosted mode is on. Transcription can use the free Vaak quota instead of your key.</p>
          ) : null}
        </div>
        )}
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
