export type LanguageChoice = 'auto' | 'en' | 'hi' | 'ta'
export type BrowserModelId = 'tiny' | 'base' | 'small'
export type EngineId = 'browser' | 'openai' | 'groq' | 'gemini'
export type AnalysisProvider = 'groq' | 'openai' | 'gemini'
export type GroqWhisperModel = 'whisper-large-v3' | 'whisper-large-v3-turbo'
export type CodeMix = 'hinglish' | 'tanglish' | null
export type LanguageSource = 'manual' | 'detected' | 'code-mix'

export type Segment = {
  start: number
  end: number | null
  text: string
}

export type Transcript = {
  languageCode: string
  languageName: string
  languageSource: LanguageSource
  codeMix: CodeMix
  originalText: string
  englishText: string
  originalSegments: Segment[]
  englishSegments: Segment[]
  durationSec: number
}

export type Settings = {
  engine: EngineId
  browserModel: BrowserModelId
  openaiApiKey: string
  groqApiKey: string
  groqWhisper: GroqWhisperModel
  analysisProvider: AnalysisProvider
  geminiApiKey: string
}

export type WorkerStatus = {
  label: string
  progress: number | null
}

export type WorkerRequest =
  | { id: number; type: 'begin'; model: BrowserModelId; language: LanguageChoice; durationSec: number }
  | { id: number; type: 'window'; audio: Float32Array; index: number; total: number; offsetSec: number }
  | { id: number; type: 'finish' }

export type WorkerResponse =
  | ({ id: number; type: 'status' } & WorkerStatus)
  | { id: number; type: 'result'; transcript: Transcript }
  | { id: number; type: 'error'; message: string }
  | { id: number; type: 'ack' }
