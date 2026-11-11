import type { BrowserModelId, EngineId, Settings } from './types.ts'

const KEY = 'vaak.settings.v1'

export const DEFAULT_SETTINGS: Settings = {
  engine: 'browser',
  browserModel: 'small',
  openaiApiKey: '',
}

function isEngine(value: unknown): value is EngineId {
  return value === 'browser' || value === 'openai'
}

function isModel(value: unknown): value is BrowserModelId {
  return value === 'tiny' || value === 'base' || value === 'small'
}

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return { ...DEFAULT_SETTINGS }
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return { ...DEFAULT_SETTINGS }
    const record = parsed as Record<string, unknown>
    return {
      engine: isEngine(record.engine) ? record.engine : DEFAULT_SETTINGS.engine,
      browserModel: isModel(record.browserModel) ? record.browserModel : DEFAULT_SETTINGS.browserModel,
      openaiApiKey: typeof record.openaiApiKey === 'string' ? record.openaiApiKey : '',
    }
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

export function saveSettings(settings: Settings) {
  localStorage.setItem(KEY, JSON.stringify(settings))
}
