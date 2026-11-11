import { Settings } from 'lucide-react'
import { useState } from 'react'
import { Toaster } from 'sonner'
import { ControlPanel } from './components/control-panel.tsx'
import { SettingsDialog } from './components/settings-dialog.tsx'
import { TranscriptPanel } from './components/transcript-panel.tsx'
import { Button } from './components/ui/button.tsx'
import { useTranscription } from './hooks/use-transcription.ts'

function Mark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 36 36" className="h-10 w-10 shrink-0">
      <rect width="36" height="36" rx="12" fill="#1c1915" />
      <path
        d="M7 16c2.6-3.4 4.8-3.4 7.4 0s4.8 3.4 7.4 0 4.8-3.4 7.4 0"
        fill="none"
        stroke="#f6f1e7"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <path
        d="M10 23c2-2.4 3.5-2.4 5.5 0s3.5 2.4 5.5 0 3.5-2.4 5.5 0"
        fill="none"
        stroke="#e07a4c"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  )
}

export default function App() {
  const app = useTranscription()
  const [settingsOpen, setSettingsOpen] = useState(false)
  const needsKey =
    (app.settings.engine === 'openai' && !app.settings.openaiApiKey.trim()) ||
    (app.settings.engine === 'groq' && !app.settings.groqApiKey.trim()) ||
    (app.settings.engine === 'gemini' && !app.settings.geminiApiKey.trim())
  const keyHint =
    app.settings.engine === 'groq' ? 'Groq · add a key' : app.settings.engine === 'gemini' ? 'Gemini · add a key' : 'OpenAI · add a key'

  return (
    <div className="min-h-svh">
      <header className="no-print border-b border-line/80">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-4 lg:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <Mark />
            <div className="min-w-0">
              <h1 className="font-serif text-[1.7rem] leading-none tracking-tight">Vaak</h1>
              <p className="mt-1 text-sm leading-snug text-soft">
                Speak English, Hindi, or Tamil. Read it in English.
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <span
              className={`hidden rounded-full border px-3 py-1 text-xs sm:inline ${
                needsKey ? 'border-clay/40 text-clay-deep' : 'border-line bg-card text-soft'
              }`}
            >
              {needsKey ? keyHint : app.engineLabel}
            </span>
            <Button variant="outline" size="icon" aria-label="Settings" onClick={() => setSettingsOpen(true)}>
              <Settings className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto grid max-w-6xl gap-5 px-4 py-5 lg:grid-cols-[22rem_minmax(0,1fr)] lg:gap-6 lg:px-6 lg:py-6">
        <ControlPanel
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
        />
        <TranscriptPanel
          phase={app.phase}
          error={app.error}
          result={app.result}
          analysis={app.analysis}
          sampleMode={app.sampleMode}
          settings={app.settings}
          onRunAnalysis={app.runAnalysis}
          onOpenSettings={() => setSettingsOpen(true)}
          onShowSample={app.showSampleReport}
          onHideSample={app.hideSampleReport}
        />
      </main>

      <footer className="no-print mx-auto max-w-6xl px-4 pb-8 text-xs leading-relaxed text-soft lg:px-6">
        Vaak records up to 60 minutes. With no key, Whisper runs in this browser in 30-second steps. A Groq key uses
        hosted Whisper and writes a short expert briefing. Keys stay in this browser.
      </footer>

      <SettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        settings={app.settings}
        onChange={app.updateSettings}
      />
      <Toaster position="top-center" theme="light" />
    </div>
  )
}
