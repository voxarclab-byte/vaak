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
  assemblyApiKey: '',
  deepgramApiKey: '',
  speakerMode: 'auto',
  recallApiKey: '',
  recallRegion: 'us-west-2',
  hostedOptIn: false,
}

function isEngine(value: unknown): value is EngineId {
  return value === 'browser' || value === 'openai' || value === 'groq' || value === 'gemini' || value === 'assemblyai' || value === 'deepgram'
}

function isModel(value: unknown): value is BrowserModelId {
  return value === 'tiny' || value === 'base' || value === 'small'
}

function isAnalysisProvider(value: unknown): value is AnalysisProvider {
  return value === 'groq' || value === 'openai' || value === 'gemini'
}

function isSpeakerMode(value: unknown): value is Settings['speakerMode'] {
  return value === 'auto' || value === 'assemblyai' || value === 'deepgram' || value === 'approximate'
}

function isRecallRegion(value: unknown): value is Settings['recallRegion'] {
  return value === 'us-west-2' || value === 'eu-central-1' || value === 'ap-northeast-1'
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
      assemblyApiKey: typeof record.assemblyApiKey === 'string' ? record.assemblyApiKey : '',
      deepgramApiKey: typeof record.deepgramApiKey === 'string' ? record.deepgramApiKey : '',
      speakerMode: isSpeakerMode(record.speakerMode) ? record.speakerMode : 'auto',
      recallApiKey: typeof record.recallApiKey === 'string' ? record.recallApiKey : '',
      recallRegion: isRecallRegion(record.recallRegion) ? record.recallRegion : 'us-west-2',
      hostedOptIn: record.hostedOptIn === true,
    }
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

export function saveSettings(settings: Settings) {
  localStorage.setItem(KEY, JSON.stringify(settings))
}
