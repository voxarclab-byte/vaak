import { encodeWav } from './wav.ts'
import { detectCodeMix, languageName, normalizeLanguageCode } from './language.ts'
import { cleanTranscript, SAMPLE_RATE } from './text.ts'
import type { GroqWhisperModel, LanguageChoice, Segment, Transcript } from './types.ts'
import { segmentsFromChunks } from './export.ts'

export const GROQ_MAX_BYTES = 25 * 1024 * 1024
const CHUNK_GUARD_BYTES = 24 * 1024 * 1024

type VerboseSegment = { start?: number; end?: number; text?: string }
type VerboseResponse = {
  text?: string
  language?: string
  duration?: number
  segments?: VerboseSegment[]
}

type Piece = { blob: Blob; filename: string; offsetSec: number }

export function chunkSampleRanges(sampleCount: number, maxSamples: number): Array<[number, number]> {
  if (sampleCount <= 0) return []
  const step = Math.max(1, maxSamples)
  const ranges: Array<[number, number]> = []
  for (let start = 0; start < sampleCount; start += step) {
    ranges.push([start, Math.min(sampleCount, start + step)])
  }
  return ranges
}

function maxSamplesForWav(maxBytes: number): number {
  return Math.floor((maxBytes - 44) / 2)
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

export function audioPieces(file: Blob, filename: string, pcm: Float32Array): Piece[] {
  if (file.size > 0 && file.size <= GROQ_MAX_BYTES) {
    return [{ blob: file, filename: filenameFor(file, filename), offsetSec: 0 }]
  }
  const ranges = chunkSampleRanges(pcm.length, maxSamplesForWav(CHUNK_GUARD_BYTES))
  return ranges.map(([start, end], index) => {
    const slice = pcm.subarray(start, end)
    return {
      blob: encodeWav(slice, SAMPLE_RATE),
      filename: `part-${index + 1}.wav`,
      offsetSec: start / SAMPLE_RATE,
    }
  })
}

function shiftSegments(segments: VerboseSegment[] | undefined, offsetSec: number): Segment[] {
  return segmentsFromChunks(
    (segments ?? []).map((segment) => ({
      text: segment.text,
      timestamp: [(segment.start ?? 0) + offsetSec, segment.end == null ? null : segment.end + offsetSec],
    })),
  )
}

async function groqAudio(
  path: 'transcriptions' | 'translations',
  piece: Piece,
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
  pcm: Float32Array
  apiKey: string
  model: GroqWhisperModel
  language: LanguageChoice
  durationSec: number
  signal?: AbortSignal
  onStatus: (label: string) => void
}): Promise<Transcript> {
  const key = options.apiKey.trim()
  if (!key) {
    throw new Error('Add a Groq API key in Settings. It stays in this browser and is sent only to Groq.')
  }
  const pieces = audioPieces(options.file, options.filename, options.pcm)
  if (pieces.length === 0) throw new Error('That audio file was empty.')
  const fields: Record<string, string> = {}
  if (options.language !== 'auto') fields.language = options.language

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
    const original = await groqAudio('transcriptions', piece, key, options.model, fields, options.signal)
    if (index === 0) {
      detected = normalizeLanguageCode(original.language ?? detected)
    }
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
      const english = await groqAudio('translations', piece, key, options.model, {}, options.signal)
      englishParts.push(cleanTranscript(english.text ?? ''))
      englishSegments.push(...shiftSegments(english.segments, piece.offsetSec))
    }
  }

  const originalText = cleanTranscript(originalParts.filter(Boolean).join(' '))
  const englishText = translate ? cleanTranscript(englishParts.filter(Boolean).join(' ')) || originalText : originalText
  const source = options.language === 'auto' ? (codeMix ? 'code-mix' : 'detected') : 'manual'
  return {
    languageCode: codeMix === 'hinglish' ? 'hi' : codeMix === 'tanglish' ? 'ta' : code,
    languageName: codeMix === 'hinglish' ? 'Hinglish' : codeMix === 'tanglish' ? 'Tanglish' : languageName(code),
    languageSource: source,
    codeMix,
    originalText,
    englishText,
    originalSegments,
    englishSegments: translate && englishSegments.length > 0 ? englishSegments : originalSegments,
    durationSec: options.durationSec,
  }
}
