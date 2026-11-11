import { normalizeLanguageCode, languageName } from './language.ts'
import { cleanTranscript } from './text.ts'
import type { LanguageChoice, Segment, Transcript } from './types.ts'
import { segmentsFromChunks } from './export.ts'

type VerboseSegment = { start?: number; end?: number; text?: string }
type VerboseResponse = {
  text?: string
  language?: string
  duration?: number
  segments?: VerboseSegment[]
}

function filenameFor(file: Blob, name: string): string {
  if (/\.(mp3|wav|m4a|webm|ogg|mp4|mpeg|aac)$/i.test(name)) return name
  if (file.type.includes('wav')) return 'audio.wav'
  if (file.type.includes('mpeg') || file.type.includes('mp3')) return 'audio.mp3'
  if (file.type.includes('mp4')) return 'audio.m4a'
  if (file.type.includes('ogg')) return 'audio.ogg'
  if (file.type.includes('webm')) return 'audio.webm'
  return 'audio.wav'
}

async function openaiAudio(
  path: 'transcriptions' | 'translations',
  file: Blob,
  filename: string,
  apiKey: string,
  fields: Record<string, string>,
  signal: AbortSignal,
): Promise<VerboseResponse> {
  const body = new FormData()
  body.append('file', file, filenameFor(file, filename))
  body.append('model', 'whisper-1')
  body.append('response_format', 'verbose_json')
  for (const [key, value] of Object.entries(fields)) body.append(key, value)
  const response = await fetch(`https://api.openai.com/v1/audio/${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}` },
    body,
    signal,
  })
  if (!response.ok) {
    let message = `OpenAI request failed (${response.status}).`
    try {
      const payload: unknown = await response.json()
      if (payload && typeof payload === 'object' && 'error' in payload) {
        const error = (payload as { error?: { message?: string } }).error
        if (error?.message) message = error.message
      }
    } catch {
      // Keep the status message.
    }
    throw new Error(message)
  }
  return (await response.json()) as VerboseResponse
}

function toSegments(segments: VerboseSegment[] | undefined): Segment[] {
  return segmentsFromChunks(
    (segments ?? []).map((segment) => ({
      text: segment.text,
      timestamp: [segment.start ?? 0, segment.end ?? null],
    })),
  )
}

export async function transcribeWithOpenAI(options: {
  file: Blob
  filename: string
  apiKey: string
  language: LanguageChoice
  durationSec: number
  signal: AbortSignal
  onStatus: (label: string) => void
}): Promise<Transcript> {
  const key = options.apiKey.trim()
  if (!key) {
    throw new Error('Add an OpenAI API key in Settings. It stays in this browser and is sent only to OpenAI.')
  }
  options.onStatus('Sending audio to OpenAI…')
  const fields: Record<string, string> = {}
  if (options.language !== 'auto') fields.language = options.language
  const originalResponse = await openaiAudio(
    'transcriptions',
    options.file,
    options.filename,
    key,
    fields,
    options.signal,
  )
  const detected = normalizeLanguageCode(originalResponse.language ?? options.language ?? 'en')
  const code = options.language === 'auto' ? detected : options.language
  const originalText = cleanTranscript(originalResponse.text ?? '')
  const originalSegments = toSegments(originalResponse.segments)
  let englishText = originalText
  let englishSegments = originalSegments
  if (code !== 'en') {
    options.onStatus('Asking OpenAI for the English translation…')
    const translated = await openaiAudio('translations', options.file, options.filename, key, {}, options.signal)
    englishText = cleanTranscript(translated.text ?? '') || originalText
    englishSegments = toSegments(translated.segments)
    if (englishSegments.length === 0 && englishText) englishSegments = originalSegments
  }
  return {
    languageCode: code,
    languageName: languageName(code),
    languageSource: options.language === 'auto' ? 'detected' : 'manual',
    codeMix: null,
    originalText,
    englishText,
    originalSegments,
    englishSegments,
    durationSec: originalResponse.duration ?? options.durationSec,
  }
}
