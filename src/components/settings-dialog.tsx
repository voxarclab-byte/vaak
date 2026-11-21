import { useState, type ReactNode } from 'react'
import { BROWSER_MODELS } from '../lib/models.ts'
import { GEMINI_ANALYSIS_MODEL, GROQ_ANALYSIS_MODEL, OPENAI_ANALYSIS_MODEL } from '../lib/analysis.ts'
import { GEMINI_AUDIO_MODEL } from '../lib/gemini.ts'
import type { AnalysisProvider, BrowserModelId, Settings } from '../lib/types.ts'
import { Button } from './ui/button.tsx'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './ui/dialog.tsx'
import { Input } from './ui/input.tsx'
import { Label } from './ui/label.tsx'

export function SettingsDialog({
  open,
  onOpenChange,
  settings,
  onChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  settings: Settings
  onChange: (settings: Settings) => void
}) {
  const [show, setShow] = useState<'groq' | 'openai' | 'gemini' | null>(null)

  function setGroqKey(value: string) {
    const groqApiKey = value.trim()
    const gained = !settings.groqApiKey.trim() && groqApiKey.length > 0
    onChange({
      ...settings,
      groqApiKey,
      ...(gained ? { engine: 'groq' as const, analysisProvider: 'groq' as const } : {}),
      ...(!groqApiKey && settings.engine === 'groq' ? { engine: 'browser' as const } : {}),
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogTitle className="font-serif text-2xl tracking-tight">Settings</DialogTitle>
        <DialogDescription className="mt-1 text-sm text-soft">
          No key: Whisper runs in this browser. A Groq key is the recommended upgrade for Hindi, Tamil, and the expert briefing.
        </DialogDescription>

        <p className="mt-5 text-xs font-medium tracking-wide text-soft uppercase">Transcription</p>
        <div className="mt-2 grid gap-2">
          <EngineCard
            selected={settings.engine === 'groq'}
            title="Groq · recommended"
            body="Hosted Whisper Large v3. Stronger Hindi and Tamil. Audio is sent to Groq."
            onClick={() => onChange({ ...settings, engine: 'groq' })}
          />
          <EngineCard
            selected={settings.engine === 'browser'}
            title="In this browser"
            body="Whisper Small on this device. Nothing is uploaded. Weaker on Tamil."
            onClick={() => onChange({ ...settings, engine: 'browser' })}
          />
          <EngineCard
            selected={settings.engine === 'openai'}
            title="OpenAI"
            body="whisper-1. Audio is sent to OpenAI."
            onClick={() => onChange({ ...settings, engine: 'openai' })}
          />
          <EngineCard
            selected={settings.engine === 'gemini'}
            title="Gemini"
            body={`${GEMINI_AUDIO_MODEL}. Long audio is sent in parts, or through the Files API when a part is large.`}
            onClick={() => onChange({ ...settings, engine: 'gemini' })}
          />
        </div>

        {settings.engine === 'browser' ? (
          <div className="mt-4 grid gap-2">
            {(Object.keys(BROWSER_MODELS) as BrowserModelId[]).map((id) => {
              const model = BROWSER_MODELS[id]
              const selected = settings.browserModel === id
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onChange({ ...settings, browserModel: id })}
                  className={`rounded-2xl border px-3 py-2 text-left ${selected ? 'border-leaf bg-leaf/5' : 'border-line'}`}
                >
                  <span className="text-sm font-medium">{model.label}{id === 'small' ? ' · recommended' : ''}</span>
                  <span className="mt-0.5 block text-xs text-soft">{model.size}. {model.detail}</span>
                </button>
              )
            })}
          </div>
        ) : null}

        {settings.engine === 'groq' ? (
          <div className="mt-4 grid gap-2">
            <WhisperChoice
              selected={settings.groqWhisper === 'whisper-large-v3'}
              title="Whisper Large v3 · recommended"
              body="Best Groq accuracy for Hindi and Tamil."
              onClick={() => onChange({ ...settings, groqWhisper: 'whisper-large-v3' })}
            />
            <WhisperChoice
              selected={settings.groqWhisper === 'whisper-large-v3-turbo'}
              title="Whisper Large v3 Turbo"
              body="Faster, a bit less accurate."
              onClick={() => onChange({ ...settings, groqWhisper: 'whisper-large-v3-turbo' })}
            />
            <p className="text-xs text-soft">
              Recordings and files over 25 MB are split into about 10-minute parts. A failed part is retried once. A 429 waits and retries.
            </p>
          </div>
        ) : null}

        <p className="mt-5 text-xs font-medium tracking-wide text-soft uppercase">Expert briefing</p>
        <div className="mt-2 grid gap-2">
          {(
            [
              ['groq', `Groq · ${GROQ_ANALYSIS_MODEL}`, 'Recommended when a Groq key is saved.'],
              ['openai', `OpenAI · ${OPENAI_ANALYSIS_MODEL}`, 'Uses the OpenAI key.'],
              ['gemini', `Gemini · ${GEMINI_ANALYSIS_MODEL}`, 'Uses a Gemini key.'],
            ] as Array<[AnalysisProvider, string, string]>
          ).map(([id, title, body]) => (
            <EngineCard
              key={id}
              selected={settings.analysisProvider === id}
              title={title}
              body={body}
              onClick={() => onChange({ ...settings, analysisProvider: id })}
            />
          ))}
        </div>

        <div className="mt-4 space-y-3">
          <KeyField
            id="groq-key"
            label="Groq API key"
            placeholder="gsk_…"
            value={settings.groqApiKey}
            shown={show === 'groq'}
            onToggle={() => setShow((current) => (current === 'groq' ? null : 'groq'))}
            onChange={setGroqKey}
            hint={
              <>
                Create one at{' '}
                <a className="underline underline-offset-2" href="https://console.groq.com/keys" target="_blank" rel="noreferrer">
                  console.groq.com
                </a>
                . Stored in this browser only.
              </>
            }
          />
          <KeyField
            id="openai-key"
            label="OpenAI API key"
            placeholder="sk-…"
            value={settings.openaiApiKey}
            shown={show === 'openai'}
            onToggle={() => setShow((current) => (current === 'openai' ? null : 'openai'))}
            onChange={(value) => onChange({ ...settings, openaiApiKey: value.trim() })}
            hint="Used for OpenAI transcription and, if selected, the briefing."
          />
          <KeyField
            id="gemini-key"
            label="Gemini API key"
            placeholder="AIza…"
            value={settings.geminiApiKey}
            shown={show === 'gemini'}
            onToggle={() => setShow((current) => (current === 'gemini' ? null : 'gemini'))}
            onChange={(value) => {
              const geminiApiKey = value.trim()
              onChange({
                ...settings,
                geminiApiKey,
                ...(!geminiApiKey && settings.engine === 'gemini' ? { engine: 'browser' as const } : {}),
              })
            }}
            hint="Used for Gemini transcription and, if selected, the briefing."
          />
          <div>
            <Label htmlFor="vocabulary">Names and terms</Label>
            <textarea
              id="vocabulary"
              value={settings.vocabulary}
              onChange={(event) => onChange({ ...settings, vocabulary: event.target.value })}
              placeholder={'Priya\nLoRA\npgvector'}
              rows={4}
              className="mt-1 w-full rounded-xl border border-line bg-paper px-3 py-2 text-sm text-ink outline-none focus-visible:ring-2 focus-visible:ring-leaf/40"
            />
            <p className="mt-1 text-xs text-soft">
              Used when a cloud provider transcribes or writes notes, so names and jargon are spelled the way you write them. Hindi, Tamil, Hinglish, and Tanglish stay as spoken. Stored in this browser only.
            </p>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

function KeyField({
  id,
  label,
  placeholder,
  value,
  shown,
  onToggle,
  onChange,
  hint,
}: {
  id: string
  label: string
  placeholder: string
  value: string
  shown: boolean
  onToggle: () => void
  onChange: (value: string) => void
  hint: ReactNode
}) {
  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      <div className="mt-1 flex gap-2">
        <Input id={id} type={shown ? 'text' : 'password'} autoComplete="off" spellCheck={false} placeholder={placeholder} value={value} onChange={(event) => onChange(event.target.value)} />
        <Button type="button" variant="outline" onClick={onToggle}>{shown ? 'Hide' : 'Show'}</Button>
      </div>
      <p className="mt-1 text-xs text-soft">{hint}</p>
    </div>
  )
}

function EngineCard({
  selected,
  title,
  body,
  onClick,
}: {
  selected: boolean
  title: string
  body: string
  onClick: () => void
}) {
  return (
    <button type="button" onClick={onClick} className={`rounded-2xl border px-3 py-2 text-left ${selected ? 'border-leaf bg-leaf/5' : 'border-line'}`}>
      <span className="block text-sm font-medium text-ink">{title}</span>
      <span className="mt-0.5 block text-xs text-soft">{body}</span>
    </button>
  )
}

function WhisperChoice({
  selected,
  title,
  body,
  onClick,
}: {
  selected: boolean
  title: string
  body: string
  onClick: () => void
}) {
  return <EngineCard selected={selected} title={title} body={body} onClick={onClick} />
}
