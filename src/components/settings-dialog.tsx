import { useState } from 'react'
import { BROWSER_MODELS } from '../lib/models.ts'
import type { BrowserModelId, Settings } from '../lib/types.ts'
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
  const [showKey, setShowKey] = useState(false)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogTitle className="font-serif text-2xl tracking-tight">Settings</DialogTitle>
        <DialogDescription className="mt-1 text-sm text-soft">
          The browser engine needs no key. OpenAI is optional, for when Tamil or a noisy recording needs a stronger model.
        </DialogDescription>

        <div className="mt-5 grid gap-2">
          <EngineCard
            selected={settings.engine === 'browser'}
            title="In this browser"
            body="Whisper runs locally. Audio is not uploaded."
            onClick={() => onChange({ ...settings, engine: 'browser' })}
          />
          <EngineCard
            selected={settings.engine === 'openai'}
            title="OpenAI"
            body="whisper-1 transcribes and translates. The key never leaves this browser except to call OpenAI."
            onClick={() => onChange({ ...settings, engine: 'openai' })}
          />
        </div>

        {settings.engine === 'browser' ? (
          <div className="mt-5">
            <Label>Model</Label>
            <div className="mt-2 grid gap-2">
              {(Object.keys(BROWSER_MODELS) as BrowserModelId[]).map((id) => {
                const model = BROWSER_MODELS[id]
                const selected = settings.browserModel === id
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => onChange({ ...settings, browserModel: id })}
                    className={`rounded-2xl border px-3 py-3 text-left ${
                      selected ? 'border-leaf bg-leaf/5' : 'border-line hover:bg-mist'
                    }`}
                  >
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="text-sm font-medium text-ink">
                        {model.label}
                        {id === 'small' ? ' · recommended' : ''}
                      </span>
                      <span className="text-xs text-soft">{model.size}</span>
                    </span>
                    <span className="mt-1 block text-xs leading-relaxed text-soft">{model.detail}</span>
                  </button>
                )
              })}
            </div>
          </div>
        ) : (
          <div className="mt-5">
            <Label htmlFor="openai-key">API key</Label>
            <div className="mt-2 flex gap-2">
              <Input
                id="openai-key"
                type={showKey ? 'text' : 'password'}
                autoComplete="off"
                spellCheck={false}
                placeholder="sk-…"
                value={settings.openaiApiKey}
                onChange={(event) => onChange({ ...settings, openaiApiKey: event.target.value.trim() })}
              />
              <Button type="button" variant="outline" onClick={() => setShowKey((value) => !value)}>
                {showKey ? 'Hide' : 'Show'}
              </Button>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-soft">
              Create a key at{' '}
              <a
                className="underline decoration-line underline-offset-2"
                href="https://platform.openai.com/api-keys"
                target="_blank"
                rel="noreferrer"
              >
                platform.openai.com/api-keys
              </a>
              . Use one you can revoke. Vaak stores it in local storage and sends it only with your transcription
              requests.
            </p>
            {settings.openaiApiKey ? (
              <button
                type="button"
                className="mt-2 text-xs text-clay underline-offset-2 hover:underline"
                onClick={() => onChange({ ...settings, openaiApiKey: '' })}
              >
                Remove key
              </button>
            ) : null}
          </div>
        )}
      </DialogContent>
    </Dialog>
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
    <button
      type="button"
      onClick={onClick}
      className={`rounded-2xl border px-3 py-3 text-left ${selected ? 'border-leaf bg-leaf/5' : 'border-line hover:bg-mist'}`}
    >
      <span className="block text-sm font-medium text-ink">{title}</span>
      <span className="mt-1 block text-xs leading-relaxed text-soft">{body}</span>
    </button>
  )
}
