import { isIosApp } from './platform.ts'
import { ensureThirdPartyConsent } from './consent.ts'
import { detectCodeMix, languageName, normalizeLanguageCode } from './language.ts'
import { cleanTranscript } from './text.ts'
import type { GroqWhisperModel, LanguageChoice, Segment, Transcript } from './types.ts'
import { segmentsFromChunks } from './export.ts'
import {
  RateLimitError,
  retryDelayMs,
  stitchTexts,
  uploadParts,
  withPartRetry,
  type AudioPart,
} from './parts.ts'

export { chunkSampleRanges } from './parts.ts'

type VerboseSegment = { start?: number; end?: number; text?: string; speaker?: string }
type VerboseResponse = {
  text?: string
  language?: string
  duration?: number
  segments?: VerboseSegment[]
}

function shiftSegments(segments: VerboseSegment[] | undefined, offsetSec: number): Segment[] {
  return segmentsFromChunks(
    (segments ?? []).map((segment) => ({
      text: segment.text,
      speaker: segment.speaker,
      timestamp: [(segment.start ?? 0) + offsetSec, segment.end == null ? null : segment.end + offsetSec],
    })),
  )
}

async function groqAudio(
  path: 'transcriptions' | 'translations',
  piece: AudioPart,
  apiKey: string,
  model: GroqWhisperModel,
  fields: Record<string, string>,
  signal?: AbortSignal,
): Promise<VerboseResponse> {
  const body = new FormData()
  body.append('file', piece.blob, piece.filename)
  body.append('model', model)
  body.append('response_format', 'verbose_json')
  body.append('temperature', '0')
  for (const [key, value] of Object.entries(fields)) body.append(key, value)
  const response = await fetch(`https://api.groq.com/openai/v1/audio/${path}`, {
    method: 'POST',
    signal,
    headers: { Authorization: `Bearer ${apiKey}` },
    body,
  })
  if (response.status === 429) {
    throw new RateLimitError(retryDelayMs(0, response.headers.get('retry-after')))
  }
  if (!response.ok) {
    let message = `Groq audio request failed (${response.status}).`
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

export async function transcribeWithGroq(options: {
  file: Blob
  filename: string
  pcm: Float32Array | null
  slices?: Blob[]
  completeParts?: boolean
  apiKey: string
  model: GroqWhisperModel
  language: LanguageChoice
  durationSec: number
  prompt?: string
  signal?: AbortSignal
  onStatus: (label: string) => void
}): Promise<Transcript> {
  const key = options.apiKey.trim()
  if (!key) {
    throw new Error(`Add a Groq API key in Settings. It stays ${isIosApp() ? 'on this iPhone' : 'in this browser'} and is sent only to Groq.`)
  }
  if (!(await ensureThirdPartyConsent())) throw new Error('Vaak did not send the audio. It stays on this device.')
  const pieces = uploadParts(options.file, options.filename, options.pcm, options.slices, options.completeParts)
  return transcribePieces(pieces, { ...options, apiKey: key })
}

async function transcribePieces(
  pieces: AudioPart[],
  options: {
    apiKey: string
    model: GroqWhisperModel
    language: LanguageChoice
    durationSec: number
    prompt?: string
    signal?: AbortSignal
    onStatus: (label: string) => void
  },
): Promise<Transcript> {
  if (pieces.length === 0) throw new Error('That audio file was empty.')
  const fields: Record<string, string> = {}
  if (options.language !== 'auto') fields.language = options.language
  if (options.prompt?.trim()) fields.prompt = options.prompt.trim().slice(0, 800)
  const originalParts: string[] = []
  const englishParts: string[] = []
  const originalSegments: Segment[] = []
  const englishSegments: Segment[] = []
  let detected: string = options.language === 'auto' ? 'en' : options.language

  for (let index = 0; index < pieces.length; index += 1) {
    const piece = pieces[index]
    if (!piece) continue
    const prefix = pieces.length > 1 ? `Part ${index + 1} of ${pieces.length}: ` : ''
    options.onStatus(`${prefix}Transcribing with Groq Whisper…`)
    const original = await withPartRetry(
      () => groqAudio('transcriptions', piece, options.apiKey, options.model, fields, options.signal),
      (ms, reason) =>
        options.onStatus(
          reason === 'rate-limit' ? `${prefix}Groq is busy. Retrying in ${Math.ceil(ms / 1000)}s…` : `${prefix}Retrying…`,
        ),
    )
    if (index === 0) detected = normalizeLanguageCode(original.language ?? detected)
    originalParts.push(cleanTranscript(original.text ?? ''))
    originalSegments.push(...shiftSegments(original.segments, piece.offsetSec))
  }

  const code = options.language === 'auto' ? detected : options.language
  const codeMix = code === 'en' ? detectCodeMix(originalParts.join(' ')) : null
  const translate = code !== 'en' || codeMix != null
  if (translate) {
    for (let index = 0; index < pieces.length; index += 1) {
      const piece = pieces[index]
      if (!piece) continue
      const prefix = pieces.length > 1 ? `Part ${index + 1} of ${pieces.length}: ` : ''
      options.onStatus(`${prefix}Translating into English…`)
      const english = await withPartRetry(
        () => groqAudio('translations', piece, options.apiKey, options.model, {}, options.signal),
        (ms, reason) =>
          options.onStatus(
            reason === 'rate-limit' ? `${prefix}Groq is busy. Retrying in ${Math.ceil(ms / 1000)}s…` : `${prefix}Retrying…`,
          ),
      )
      englishParts.push(cleanTranscript(english.text ?? ''))
      englishSegments.push(...shiftSegments(english.segments, piece.offsetSec))
    }
  }

  const originalText = cleanTranscript(stitchTexts(originalParts))
  const englishText = translate ? cleanTranscript(stitchTexts(englishParts)) || originalText : originalText
  return {
    languageCode: codeMix === 'hinglish' ? 'hi' : codeMix === 'tanglish' ? 'ta' : code,
    languageName: codeMix === 'hinglish' ? 'Hinglish' : codeMix === 'tanglish' ? 'Tanglish' : languageName(code),
    languageSource: options.language === 'auto' ? (codeMix ? 'code-mix' : 'detected') : 'manual',
    codeMix,
    originalText,
    englishText,
    originalSegments,
    englishSegments: translate && englishSegments.length > 0 ? englishSegments : originalSegments,
    durationSec: options.durationSec,
  }
}
