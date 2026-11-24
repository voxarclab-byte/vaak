import { Settings } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { toast, Toaster } from 'sonner'
import { ConsentDialog } from './components/consent-dialog.tsx'
import { LibraryView } from './components/library-view.tsx'
import { MeetingView } from './components/meeting-view.tsx'
import { RecordScreen } from './components/record-screen.tsx'
import { SettingsDialog } from './components/settings-dialog.tsx'
import { Button } from './components/ui/button.tsx'
import { useTranscription } from './hooks/use-transcription.ts'
import { buildOtterNotes } from './lib/otter.ts'
import { decryptBackup, encryptBackup } from './lib/backup.ts'
import { deleteMeeting, getAudio, getMeeting, listMeetings, putAudio, putMeeting, seedLibrary } from './lib/idb.ts'
import { exportIosDocument, vaakIos } from './lib/native-ios.ts'
import { isIosApp } from './lib/platform.ts'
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
  const [welcome, setWelcome] = useState(() => localStorage.getItem('vaak.welcomed.v1') !== '1')
  const [meetings, setMeetings] = useState<Meeting[]>([])
  const [libraryLoaded, setLibraryLoaded] = useState(false)
  const [openMeeting, setOpenMeeting] = useState<Meeting | null>(null)
  const [audioUrls, setAudioUrls] = useState<string[]>([])
  const meetingId = hash.startsWith('#/m/') ? decodeURIComponent(hash.slice(4)) : null
  const pendingId = useRef<string | null>(null)
  const startFromShortcut = useRef<() => void>(() => {})
  const ios = isIosApp()
  const phaseRef = useRef(app.phase.type)
  const toggleRef = useRef(app.toggleRecording)
  useEffect(() => {
    phaseRef.current = app.phase.type
    toggleRef.current = app.toggleRecording
    startFromShortcut.current = () => {
      window.location.hash = '#/record'
      if (phaseRef.current !== 'recording') void toggleRef.current()
    }
  })

  async function refresh() {
    setMeetings(await listMeetings())
    setLibraryLoaded(true)
  }

  useEffect(() => {
    // Show the sample meetings as soon as they are saved, before the sample audio finishes loading.
    void seedLibrary(() => void refresh()).then(refresh)
  }, [])

  useEffect(() => {
    const native = vaakIos()
    if (!native) return
    let remove = () => {}
    let pending = false
    const start = () => {
      if (pending) return
      pending = true
      window.setTimeout(() => {
        pending = false
      }, 1500)
      startFromShortcut.current()
    }
    void native.addListener('startRecording', start).then((handle) => {
      remove = () => {
        void handle.remove()
      }
    })
    void native.consumeStartRequest().then((result) => {
      if (result.start) start()
    })
    return () => remove()
  }, [])

  useEffect(() => {
    app.setOnComplete((payload) => {
      void (async () => {
        const meeting = meetingFromTranscript({
          ...payload,
          speakerIds: payload.speakerIds,
          speakerSource: payload.speakerSource,
        })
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
    (app.settings.engine === 'gemini' && !app.settings.geminiApiKey.trim()) ||
    (app.settings.engine === 'assemblyai' && !app.settings.assemblyApiKey.trim()) ||
    (app.settings.engine === 'deepgram' && !app.settings.deepgramApiKey.trim())
  async function exportBackup() {
    const passphrase = window.prompt('Choose a passphrase for this backup. You will need it on the other device.')
    if (!passphrase || passphrase.trim().length < 4) return
    const rows = await listMeetings()
    const audio: Record<string, string[]> = {}
    for (const meeting of rows) {
      const parts = await getAudio(meeting.id)
      audio[meeting.id] = await Promise.all(parts.map((part) => blobToBase64(part)))
    }
    const blob = await encryptBackup(JSON.stringify({ version: 1, meetings: rows, audio }), passphrase.trim())
    if (ios) {
      try {
        if (await exportIosDocument('vaak-backup.vaak', '', 'vaak', { title: 'Vaak backup', blob })) toast.success('Backup saved')
      } catch (error) {
        toast.error(error instanceof Error ? error.message : 'Vaak could not open the share sheet.')
      }
      return
    }
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'vaak-backup.vaak'
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
    toast.success('Backup downloaded')
  }

  async function importBackup(file: File) {
    const passphrase = window.prompt('Passphrase for this backup')
    if (!passphrase) return
    try {
      const json = await decryptBackup(file, passphrase.trim())
      const parsed = JSON.parse(json) as { meetings?: Meeting[]; audio?: Record<string, string[]> }
      for (const meeting of parsed.meetings ?? []) await putMeeting(meeting)
      for (const [id, parts] of Object.entries(parsed.audio ?? {})) {
        const blobs = parts.map((part) => base64ToBlob(part)).filter((part) => part.size > 0)
        if (blobs.length > 0) await putAudio(id, blobs)
      }
      await refresh()
      toast.success('Backup imported')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'The backup could not be opened.')
    }
  }

  async function importBot(text: string, title: string) {
    const transcript = {
      languageCode: 'en',
      languageName: 'English',
      languageSource: 'detected' as const,
      codeMix: null,
      originalText: text,
      englishText: text,
      originalSegments: [{ start: 0, end: null, text }],
      englishSegments: [{ start: 0, end: null, text }],
      durationSec: 0,
      speakerSource: 'provider' as const,
    }
    const meeting = meetingFromTranscript({ transcript, fileName: title, engineLabel: 'Recall.ai', bookmarks: [] })
    meeting.title = title
    await putMeeting(meeting)
    await refresh()
    window.location.hash = `#/m/${meeting.id}`
  }

  useEffect(() => {
    const win = window as unknown as {
      vaakOnNativeAudio?: (audio: string, note: string) => void
    }
    win.vaakOnNativeAudio = (audio, note) => {
      if (!audio) {
        app.failNative(note || 'The microphone did not start. Allow the microphone and notifications, then tap Record again.')
        return
      }
      const binary = atob(audio)
      const bytes = new Uint8Array(binary.length)
      for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
      const wav = note === 'Android recording' && audio.startsWith('UklGR')
      const file = new File([bytes], wav ? 'android-recording.wav' : 'android-recording.m4a', {
        type: wav ? 'audio/wav' : 'audio/mp4',
      })
      void app.ingestRecording(file)
    }
  }, [app])

  const cloudLive =
    (app.settings.engine === 'groq' && app.settings.groqApiKey.trim().length > 0) ||
    (app.settings.engine === 'openai' && app.settings.openaiApiKey.trim().length > 0) ||
    (app.settings.engine === 'gemini' && app.settings.geminiApiKey.trim().length > 0)

  return (
    <div className="min-h-svh">
      <header className="no-print sticky top-0 z-30 border-b border-line/80 bg-paper/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
          <button type="button" className="flex min-w-0 items-center gap-3 text-left" aria-label="Vaak home" onClick={() => (window.location.hash = '#/')}>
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
            <Button variant="outline" size="icon" aria-label="Settings" data-screen="settings" onClick={() => setSettingsOpen(true)}>
              <Settings className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </header>
      {welcome ? (
        <div className="no-print border-b border-line bg-card">
          <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center">
            <p className="text-sm text-ink">
              {ios
                ? 'Vaak keeps recordings on this iPhone. Speech recognition runs here. A key is optional, and audio is sent only after you agree. No account is required.'
                : 'Vaak keeps recordings on this device. Add a key only if you want Groq, AssemblyAI, Deepgram, or a meeting bot. No account is required.'}
            </p>
            <Button
              size="sm"
              variant="clay"
              aria-label="Got it"
              onClick={() => {
                localStorage.setItem('vaak.welcomed.v1', '1')
                setWelcome(false)
              }}
            >
              Got it
            </Button>
          </div>
        </div>
      ) : null}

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
          error={app.error}
          liveLines={app.liveLines}
          bookmarks={app.bookmarks}
          onBookmark={app.addBookmark}
          onRecordCall={() => void app.recordCall()}
          onImportBot={(text, title) => void importBot(text, title)}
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
          settings={app.settings}
          onOpen={(id) => (window.location.hash = `#/m/${id}`)}
          onRename={(meeting, title) => void putMeeting({ ...meeting, title }).then(refresh)}
          onDelete={(id) => void deleteMeeting(id).then(refresh)}
          onRecord={() => (window.location.hash = '#/record')}
          onExportBackup={() => void exportBackup()}
          onImportBackup={(file) => void importBackup(file)}
          loading={!libraryLoaded}
        />
      )}

      {app.error ? <p className="mx-auto max-w-3xl px-4 pb-6 text-sm text-clay">{app.error}</p> : null}

      <footer className="no-print mx-auto max-w-6xl px-4 pb-8 text-xs leading-relaxed text-soft">
        {ios
          ? 'Meetings stay on this iPhone. Recordings run to 60:00 and continue in the background only while you are recording. No account and nothing to buy.'
          : 'Meetings stay in this browser. Recordings run to 60:00. A Groq key is the fast path for live text, Hindi, Tamil, and the briefing. No account, no server.'}{' '}
        <a className="underline underline-offset-2" href="./privacy.html">
          Privacy
        </a>
        {' · '}
        <a className="underline underline-offset-2" href="./accuracy.html">
          Accuracy
        </a>
      </footer>

      <SettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} settings={app.settings} onChange={app.updateSettings} />
      <ConsentDialog />
      <Toaster position="top-center" theme="dark" />
    </div>
  )
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const value = String(reader.result ?? '')
      resolve(value.split(',')[1] ?? '')
    }
    reader.onerror = () => reject(reader.error ?? new Error('Could not read audio.'))
    reader.readAsDataURL(blob)
  })
}

function base64ToBlob(value: string): Blob {
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return new Blob([bytes], { type: 'audio/webm' })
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
