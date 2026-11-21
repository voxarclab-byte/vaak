import type { AnalysisProvider, BrowserModelId, EngineId, Settings } from './types.ts'

const KEY = 'vaak.settings.v1'

export const DEFAULT_SETTINGS: Settings = {
  engine: 'browser',
  browserModel: 'small',
  openaiApiKey: '',
  groqApiKey: '',
  groqWhisper: 'whisper-large-v3',
  analysisProvider: 'groq',
  geminiApiKey: '',
  vocabulary: '',
}

function isEngine(value: unknown): value is EngineId {
  return value === 'browser' || value === 'openai' || value === 'groq' || value === 'gemini'
}

function isModel(value: unknown): value is BrowserModelId {
  return value === 'tiny' || value === 'base' || value === 'small'
}

function isAnalysisProvider(value: unknown): value is AnalysisProvider {
  return value === 'groq' || value === 'openai' || value === 'gemini'
}

function isGroqWhisper(value: unknown): value is Settings['groqWhisper'] {
  return value === 'whisper-large-v3' || value === 'whisper-large-v3-turbo'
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
      groqApiKey: typeof record.groqApiKey === 'string' ? record.groqApiKey : '',
      groqWhisper: isGroqWhisper(record.groqWhisper) ? record.groqWhisper : 'whisper-large-v3',
      analysisProvider: isAnalysisProvider(record.analysisProvider) ? record.analysisProvider : 'groq',
      geminiApiKey: typeof record.geminiApiKey === 'string' ? record.geminiApiKey : '',
      vocabulary: typeof record.vocabulary === 'string' ? record.vocabulary : '',
    }
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

export function saveSettings(settings: Settings) {
  localStorage.setItem(KEY, JSON.stringify(settings))
}
