import { useState, type ReactNode } from 'react'
import { BROWSER_MODELS } from '../lib/models.ts'
import { GEMINI_ANALYSIS_MODEL, GROQ_ANALYSIS_MODEL, OPENAI_ANALYSIS_MODEL } from '../lib/analysis.ts'
import { GEMINI_AUDIO_MODEL } from '../lib/gemini.ts'
import { cloudEnabled, googleSignInUrl, hostedEnabled, sendMagicLink } from '../lib/cloud.ts'
import { isIosApp } from '../lib/platform.ts'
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
  const [show, setShow] = useState<'groq' | 'openai' | 'gemini' | 'assembly' | 'deepgram' | 'recall' | null>(null)
  const ios = isIosApp()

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
          {ios
            ? 'No key: speech recognition runs on this iPhone. A key is optional. Audio is sent only after you agree, and there is no account and no purchase.'
            : 'No key: Whisper runs in this browser. A Groq key is the recommended upgrade for Hindi, Tamil, and the expert briefing.'}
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
            title={ios ? 'On this iPhone' : 'In this browser'}
            body={ios ? 'Apple speech recognition on this iPhone for English, Hindi, and Tamil. Nothing is uploaded.' : 'Whisper Small on this device. Nothing is uploaded. Weaker on Tamil.'}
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
            body={`${GEMINI_AUDIO_MODEL}. Can separate voices from the audio. Long audio is sent in parts.`}
            onClick={() => onChange({ ...settings, engine: 'gemini' })}
          />
          <EngineCard
            selected={settings.engine === 'assemblyai'}
            title="AssemblyAI"
            body="True speaker diarization. Audio is sent to AssemblyAI with your key."
            onClick={() => onChange({ ...settings, engine: 'assemblyai', speakerMode: 'assemblyai' })}
          />
          <EngineCard
            selected={settings.engine === 'deepgram'}
            title="Deepgram"
            body="True speaker diarization. Audio is sent to Deepgram with your key."
            onClick={() => onChange({ ...settings, engine: 'deepgram', speakerMode: 'deepgram' })}
          />
        </div>

        <p className="mt-4 text-xs font-medium tracking-wide text-soft uppercase">Speaker separation</p>
        <div className="mt-2 grid gap-2">
          {(
            [
              ['auto', 'Automatic', 'Gemini, AssemblyAI, or Deepgram when that engine or key is selected. Otherwise an approximate split.'],
              ['assemblyai', 'AssemblyAI', 'Label voices with AssemblyAI even if another engine writes the words.'],
              ['deepgram', 'Deepgram', 'Label voices with Deepgram even if another engine writes the words.'],
              ['approximate', 'Approximate only', 'Pauses and a text guess. Nothing extra is uploaded for speakers.'],
            ] as const
          ).map(([id, title, body]) => (
            <EngineCard key={id} selected={settings.speakerMode === id} title={title} body={body} onClick={() => onChange({ ...settings, speakerMode: id })} />
          ))}
        </div>

        {settings.engine === 'browser' && !ios ? (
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
                . {ios ? 'Stored on this iPhone only.' : 'Stored in this browser only.'}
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
            hint="Used for Gemini transcription, speaker separation, and the briefing."
          />
          <KeyField
            id="assembly-key"
            label="AssemblyAI API key"
            placeholder="…"
            value={settings.assemblyApiKey}
            shown={show === 'assembly'}
            onToggle={() => setShow((current) => (current === 'assembly' ? null : 'assembly'))}
            onChange={(value) => {
              const assemblyApiKey = value.trim()
              onChange({
                ...settings,
                assemblyApiKey,
                ...(!assemblyApiKey && settings.engine === 'assemblyai' ? { engine: 'browser' as const } : {}),
              })
            }}
            hint={ios ? 'Used only if you choose AssemblyAI. Stored on this iPhone.' : 'Used only if you choose AssemblyAI. Stored in this browser.'}
          />
          <KeyField
            id="deepgram-key"
            label="Deepgram API key"
            placeholder="…"
            value={settings.deepgramApiKey}
            shown={show === 'deepgram'}
            onToggle={() => setShow((current) => (current === 'deepgram' ? null : 'deepgram'))}
            onChange={(value) => {
              const deepgramApiKey = value.trim()
              onChange({
                ...settings,
                deepgramApiKey,
                ...(!deepgramApiKey && settings.engine === 'deepgram' ? { engine: 'browser' as const } : {}),
              })
            }}
            hint={ios ? 'Used only if you choose Deepgram. Stored on this iPhone.' : 'Used only if you choose Deepgram. Stored in this browser.'}
          />
          {ios ? null : (
          <KeyField
            id="recall-key"
            label="Recall.ai API key"
            placeholder="…"
            value={settings.recallApiKey}
            shown={show === 'recall'}
            onToggle={() => setShow((current) => (current === 'recall' ? null : 'recall'))}
            onChange={(value) => onChange({ ...settings, recallApiKey: value.trim() })}
            hint="Sends a bot to a Zoom, Meet, or Teams link. The meeting URL and audio go to Recall.ai, not to the developer."
          />
          )}
          {ios ? null : (
          <label className="block text-xs text-soft">
            Recall region
            <select
              className="mt-1 w-full rounded-xl border border-line bg-paper px-3 py-2 text-sm text-ink"
              value={settings.recallRegion}
              onChange={(event) => onChange({ ...settings, recallRegion: event.target.value as Settings['recallRegion'] })}
            >
              <option value="us-west-2">US West</option>
              <option value="eu-central-1">EU Central</option>
              <option value="ap-northeast-1">Asia Pacific</option>
            </select>
          </label>
          )}
          {ios ? null : (
          <label className="flex items-start gap-2 text-xs text-soft">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={settings.hostedOptIn}
              onChange={(event) => onChange({ ...settings, hostedOptIn: event.target.checked })}
            />
            <span>If Ram has turned on hosted mode, use the free Vaak quota instead of my own key. Off unless this site was built with that mode. {hostedEnabled() ? 'This build has hosted mode.' : 'This build does not.'}</span>
          </label>
          )}
          {ios ? (
            <p className="text-xs text-soft">Vaak does not ask you to sign in, and there is nothing to buy.</p>
          ) : cloudEnabled() ? (
            <CloudSignIn />
          ) : (
            <p className="text-xs text-soft">Accounts, sync, and team sharing are off. Vaak works without them. SETUP.md explains how to turn them on.</p>
          )}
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
              Used when a cloud provider transcribes or writes notes, so names and jargon are spelled the way you write them. Hindi, Tamil, Hinglish, and Tanglish stay as spoken. {ios ? 'Stored on this iPhone only.' : 'Stored in this browser only.'}
            </p>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

function CloudSignIn() {
  const [email, setEmail] = useState('')
  const [note, setNote] = useState('')
  return (
    <div className="rounded-2xl border border-line p-3">
      <p className="text-sm font-medium text-ink">Optional account</p>
      <p className="mt-1 text-xs text-soft">Magic link or Google. Shared meetings are visible to workspace members. Private sync is encrypted on this device.</p>
      <div className="mt-2 flex gap-2">
        <Input value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" aria-label="Email" />
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            void sendMagicLink(email)
              .then(() => setNote('Check your email for the link.'))
              .catch((error: unknown) => setNote(error instanceof Error ? error.message : 'Could not send the link.'))
          }}
        >
          Email link
        </Button>
      </div>
      <a className="mt-2 inline-block text-xs text-clay underline" href={googleSignInUrl()}>
        Continue with Google
      </a>
      {note ? <p className="mt-2 text-xs text-ink">{note}</p> : null}
    </div>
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
