import { Settings } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Toaster } from 'sonner'
import { LibraryView } from './components/library-view.tsx'
import { MeetingView } from './components/meeting-view.tsx'
import { RecordScreen } from './components/record-screen.tsx'
import { SettingsDialog } from './components/settings-dialog.tsx'
import { Button } from './components/ui/button.tsx'
import { useTranscription } from './hooks/use-transcription.ts'
import { buildOtterNotes } from './lib/otter.ts'
import { deleteMeeting, getAudio, getMeeting, listMeetings, putAudio, putMeeting, seedLibrary } from './lib/idb.ts'
import { meetingFromTranscript } from './lib/save-meeting.ts'
import type { Meeting } from './lib/meetings.ts'

function useHash() {
  const [hash, setHash] = useState(() => window.location.hash || '#/')
  useEffect(() => {
    const onChange = () => setHash(window.location.hash || '#/')
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])
  return hash
}

export default function App() {
  const app = useTranscription()
  const hash = useHash()
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [meetings, setMeetings] = useState<Meeting[]>([])
  const [openMeeting, setOpenMeeting] = useState<Meeting | null>(null)
  const [audioUrls, setAudioUrls] = useState<string[]>([])
  const meetingId = hash.startsWith('#/m/') ? decodeURIComponent(hash.slice(4)) : null
  const pendingId = useRef<string | null>(null)

  async function refresh() {
    setMeetings(await listMeetings())
  }

  useEffect(() => {
    void seedLibrary().then(refresh)
  }, [])

  useEffect(() => {
    app.setOnComplete((payload) => {
      void (async () => {
        const meeting = meetingFromTranscript(payload)
        pendingId.current = meeting.id
        await putMeeting(meeting)
        if (payload.parts.length > 0) await putAudio(meeting.id, payload.parts)
        await refresh()
        window.location.hash = `#/m/${meeting.id}`
      })()
    })
    return () => app.setOnComplete(null)
  }, [app.setOnComplete])

  useEffect(() => {
    if (app.analysis.status !== 'ready' || !pendingId.current) return
    const id = pendingId.current
    const report = app.analysis.report
    pendingId.current = null
    void (async () => {
      const current = await getMeeting(id)
      if (!current || current.sample) return
      await putMeeting({ ...current, expert: report, notes: buildOtterNotes(report, current.englishSegments) })
      await refresh()
    })()
  }, [app.analysis])

  useEffect(() => {
    if (!meetingId) {
      setOpenMeeting(null)
      return
    }
    let cancelled = false
    void getMeeting(meetingId).then((meeting) => {
      if (!cancelled) setOpenMeeting(meeting)
    })
    return () => {
      cancelled = true
    }
  }, [meetingId, meetings])

  useEffect(() => {
    if (!meetingId) return
    let urls: string[] = []
    void getAudio(meetingId).then((parts) => {
      urls = parts.map((part) => URL.createObjectURL(part))
      setAudioUrls(urls)
    })
    return () => {
      for (const url of urls) URL.revokeObjectURL(url)
      setAudioUrls([])
    }
  }, [meetingId])

  const needsKey =
    (app.settings.engine === 'openai' && !app.settings.openaiApiKey.trim()) ||
    (app.settings.engine === 'groq' && !app.settings.groqApiKey.trim()) ||
    (app.settings.engine === 'gemini' && !app.settings.geminiApiKey.trim())
  const cloudLive =
    (app.settings.engine === 'groq' && app.settings.groqApiKey.trim().length > 0) ||
    (app.settings.engine === 'openai' && app.settings.openaiApiKey.trim().length > 0) ||
    (app.settings.engine === 'gemini' && app.settings.geminiApiKey.trim().length > 0)

  return (
    <div className="min-h-svh">
      <header className="no-print sticky top-0 z-30 border-b border-line/80 bg-paper/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
          <button type="button" className="flex min-w-0 items-center gap-3 text-left" onClick={() => (window.location.hash = '#/')}>
            <Mark />
            <span className="min-w-0">
              <span className="block font-serif text-[1.6rem] leading-none text-ink">Vaak</span>
              <span className="mt-1 block truncate text-xs text-soft">Meeting notes · English, Hindi, Tamil</span>
            </span>
          </button>
          <div className="flex shrink-0 items-center gap-2">
            <span className={`hidden rounded-full border px-3 py-1 text-xs sm:inline ${needsKey ? 'border-clay/50 text-clay' : 'border-line text-soft'}`}>
              {needsKey ? 'Add a key for live text' : app.engineLabel}
            </span>
            <Button variant="outline" size="icon" aria-label="Settings" onClick={() => setSettingsOpen(true)}>
              <Settings className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </header>

      {hash.startsWith('#/record') ? (
        <RecordScreen
          language={app.language}
          setLanguage={app.setLanguage}
          phase={app.phase}
          recordedSeconds={app.recordedSeconds}
          level={app.level}
          audio={app.audio}
          settings={app.settings}
          toggleRecording={() => void app.toggleRecording()}
          takeFile={(file) => void app.takeFile(file)}
          loadSample={(file, name) => void app.loadSample(file, name)}
          cancel={app.cancel}
          liveLines={app.liveLines}
          bookmarks={app.bookmarks}
          onBookmark={app.addBookmark}
          cloudLive={cloudLive}
        />
      ) : openMeeting ? (
        <MeetingView
          meeting={openMeeting}
          library={meetings}
          audioUrls={audioUrls}
          settings={app.settings}
          onChange={(next) => {
            setOpenMeeting(next)
            void putMeeting(next).then(refresh)
          }}
          onBack={() => (window.location.hash = '#/')}
          onOpenSettings={() => setSettingsOpen(true)}
        />
      ) : (
        <LibraryView
          meetings={meetings}
          onOpen={(id) => (window.location.hash = `#/m/${id}`)}
          onRename={(meeting, title) => void putMeeting({ ...meeting, title }).then(refresh)}
          onDelete={(id) => void deleteMeeting(id).then(refresh)}
          onRecord={() => (window.location.hash = '#/record')}
        />
      )}

      {app.error ? <p className="mx-auto max-w-3xl px-4 pb-6 text-sm text-clay">{app.error}</p> : null}

      <footer className="no-print mx-auto max-w-6xl px-4 pb-8 text-xs leading-relaxed text-soft">
        Meetings stay in this browser. Recordings run to 60:00. A Groq key is the fast path for live text, Hindi, Tamil,
        and the briefing. No account, no server.{' '}
        <a className="underline underline-offset-2" href="./privacy.html">
          Privacy
        </a>
      </footer>

      <SettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} settings={app.settings} onChange={app.updateSettings} />
      <Toaster position="top-center" theme="dark" />
    </div>
  )
}

function Mark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 36 36" className="h-10 w-10 shrink-0">
      <rect width="36" height="36" rx="12" fill="#e07a4c" />
      <path d="M7 16c2.6-3.4 4.8-3.4 7.4 0s4.8 3.4 7.4 0 4.8-3.4 7.4 0" fill="none" stroke="#1a100c" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M10 23c2-2.4 3.5-2.4 5.5 0s3.5 2.4 5.5 0 3.5-2.4 5.5 0" fill="none" stroke="#1a100c" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  )
}
