import { ensureThirdPartyConsent } from './consent.ts'
import { detectCodeMix, languageName, normalizeLanguageCode } from './language.ts'
import { cleanTranscript } from './text.ts'
import type { LanguageChoice, Transcript } from './types.ts'
import {
  API_AUDIO_MAX_BYTES,
  RateLimitError,
  retryDelayMs,
  stitchTexts,
  uploadParts,
  withPartRetry,
  type AudioPart,
} from './parts.ts'

export const GEMINI_AUDIO_MODEL = 'gemini-2.5-flash'

const INLINE_LIMIT = 8 * 1024 * 1024

type SpeechJson = { language?: string; original?: string; english?: string }

export async function transcribeWithGemini(options: {
  file: Blob
  filename: string
  pcm?: Float32Array | null
  slices?: Blob[]
  completeParts?: boolean
  apiKey: string
  language: LanguageChoice
  durationSec: number
  prompt?: string
  signal?: AbortSignal
  onStatus: (label: string) => void
}): Promise<Transcript> {
  const key = options.apiKey.trim()
  if (!key) {
    throw new Error('Add a Gemini API key in Settings. It stays in this browser and is sent only to Google.')
  }
  if (!(await ensureThirdPartyConsent())) throw new Error('Vaak did not send the audio. It stays on this device.')
  const pieces = uploadParts(options.file, options.filename, options.pcm ?? null, options.slices, options.completeParts)
  if (pieces.length === 0) throw new Error('That audio file was empty.')
  const originalParts: string[] = []
  const englishParts: string[] = []
  let detected: string = options.language === 'auto' ? 'en' : options.language

  for (let index = 0; index < pieces.length; index += 1) {
    const piece = pieces[index]
    if (!piece) continue
    const prefix = pieces.length > 1 ? `Part ${index + 1} of ${pieces.length}: ` : ''
    options.onStatus(`${prefix}Transcribing with Gemini…`)
    const spoken = await withPartRetry(
      () => geminiSpeech(piece, key, options.language, options.signal, options.prompt),
      (ms, reason) =>
        options.onStatus(
          reason === 'rate-limit' ? `${prefix}Gemini is busy. Retrying in ${Math.ceil(ms / 1000)}s…` : `${prefix}Retrying…`,
        ),
    )
    if (index === 0 && options.language === 'auto') detected = normalizeLanguageCode(spoken.language ?? detected)
    originalParts.push(cleanTranscript(spoken.original ?? ''))
    englishParts.push(cleanTranscript(spoken.english ?? ''))
  }

  const joined = originalParts.join(' ')
  const code = options.language === 'auto' ? detected : options.language
  const codeMix = code === 'en' ? detectCodeMix(joined) : null
  const languageCode = codeMix === 'hinglish' ? 'hi' : codeMix === 'tanglish' ? 'ta' : code
  const originalText = cleanTranscript(stitchTexts(originalParts))
  const englishText = cleanTranscript(stitchTexts(englishParts)) || originalText
  return {
    languageCode,
    languageName: codeMix === 'hinglish' ? 'Hinglish' : codeMix === 'tanglish' ? 'Tanglish' : languageName(languageCode),
    languageSource: options.language === 'auto' ? (codeMix ? 'code-mix' : 'detected') : 'manual',
    codeMix,
    originalText,
    englishText,
    originalSegments: [],
    englishSegments: [],
    durationSec: options.durationSec,
  }
}

async function geminiSpeech(
  piece: AudioPart,
  apiKey: string,
  language: LanguageChoice,
  signal?: AbortSignal,
  prompt?: string,
): Promise<SpeechJson> {
  const mime = piece.blob.type || mimeFromName(piece.filename)
  const audioPart =
    piece.blob.size > INLINE_LIMIT || piece.blob.size > API_AUDIO_MAX_BYTES
      ? { file_data: { mime_type: mime, file_uri: await uploadGeminiFile(piece, mime, apiKey, signal) } }
      : { inline_data: { mime_type: mime, data: await blobBase64(piece.blob) } }
  const hint = language === 'auto' ? 'Detect the spoken language.' : `The speech is ${language}.`
  const glossary = prompt?.trim() ? ` ${prompt.trim()}` : ''
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_AUDIO_MODEL}:generateContent`,
    {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `${hint}${glossary} Transcribe the audio in the original language. Also give an English translation. If it is already English, repeat it as the translation. Hindi, Tamil, Hinglish, and Tanglish should stay faithful. Return JSON {"language":"en"|"hi"|"ta"|"other","original":"...","english":"..."}.`,
              },
              audioPart,
            ],
          },
        ],
        generationConfig: { temperature: 0, responseMimeType: 'application/json' },
      }),
    },
  )
  if (response.status === 429) throw new RateLimitError(retryDelayMs(0, response.headers.get('retry-after')))
  const payload: unknown = await response.json().catch(() => null)
  if (!response.ok) throw new Error(geminiError(payload, `Gemini audio request failed (${response.status}).`))
  const text = readGeminiText(payload)
  if (!text) throw new Error('Gemini returned an empty transcript.')
  return parseSpeech(text)
}

async function uploadGeminiFile(piece: AudioPart, mime: string, apiKey: string, signal?: AbortSignal): Promise<string> {
  const start = await fetch('https://generativelanguage.googleapis.com/upload/v1beta/files', {
    method: 'POST',
    signal,
    headers: {
      'x-goog-api-key': apiKey,
      'X-Goog-Upload-Protocol': 'resumable',
      'X-Goog-Upload-Command': 'start',
      'X-Goog-Upload-Header-Content-Length': String(piece.blob.size),
      'X-Goog-Upload-Header-Content-Type': mime,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ file: { display_name: piece.filename } }),
  })
  if (start.status === 429) throw new RateLimitError(retryDelayMs(0, start.headers.get('retry-after')))
  if (!start.ok) throw new Error(`Gemini file upload failed (${start.status}).`)
  const uploadUrl = start.headers.get('x-goog-upload-url')
  if (!uploadUrl) throw new Error('Gemini did not return an upload URL.')
  const put = await fetch(uploadUrl, {
    method: 'POST',
    signal,
    headers: {
      'Content-Type': mime,
      'X-Goog-Upload-Offset': '0',
      'X-Goog-Upload-Command': 'upload, finalize',
    },
    body: piece.blob,
  })
  if (put.status === 429) throw new RateLimitError(retryDelayMs(0, put.headers.get('retry-after')))
  const payload: unknown = await put.json().catch(() => null)
  if (!put.ok) throw new Error(geminiError(payload, `Gemini file upload failed (${put.status}).`))
  const uri = fileUri(payload)
  if (!uri) throw new Error('Gemini file upload did not return a file URI.')
  return uri
}

function parseSpeech(text: string): SpeechJson {
  const trimmed = text.trim()
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/)
  const parsed: unknown = JSON.parse(fenced?.[1]?.trim() ?? trimmed)
  if (!parsed || typeof parsed !== 'object') throw new Error('Gemini returned an unreadable transcript.')
  return parsed as SpeechJson
}

function fileUri(payload: unknown): string {
  if (!payload || typeof payload !== 'object') return ''
  const file = (payload as { file?: { uri?: string } }).file
  return file?.uri ?? ''
}

function readGeminiText(payload: unknown): string {
  if (!payload || typeof payload !== 'object') return ''
  const candidates = (payload as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> }).candidates
  return candidates?.[0]?.content?.parts?.map((part) => part.text ?? '').join('') ?? ''
}

function geminiError(payload: unknown, fallback: string): string {
  if (!payload || typeof payload !== 'object') return fallback
  const record = payload as { error?: { message?: string } }
  return record.error?.message || fallback
}

async function blobBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ''
  const step = 0x8000
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step))
  }
  return btoa(binary)
}

function mimeFromName(filename: string): string {
  const ext = filename.split('.').pop()?.toLowerCase()
  if (ext === 'mp3') return 'audio/mpeg'
  if (ext === 'wav') return 'audio/wav'
  if (ext === 'm4a' || ext === 'mp4') return 'audio/mp4'
  if (ext === 'ogg') return 'audio/ogg'
  return 'audio/webm'
}
