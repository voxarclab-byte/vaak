import { isIosApp } from './platform.ts'
import { ensureThirdPartyConsent } from './consent.ts'
import { detectCodeMix, languageName, normalizeLanguageCode } from './language.ts'
import { cleanTranscript } from './text.ts'
import type { LanguageChoice, Segment, Transcript } from './types.ts'

type DeepgramUtterance = { speaker?: number; start?: number; end?: number; transcript?: string }

export function deepgramTurns(utterances: DeepgramUtterance[]): Array<{ start: number; end: number; speaker: string; text: string }> {
  return utterances
    .map((item) => ({
      start: Number(item.start ?? 0),
      end: Number(item.end ?? item.start ?? 0),
      speaker: `speaker-${Number(item.speaker ?? 0) + 1}`,
      text: cleanTranscript(item.transcript ?? ''),
    }))
    .filter((item) => item.text.length > 0)
}

export async function transcribeWithDeepgram(options: {
  file: Blob
  apiKey: string
  language: LanguageChoice
  durationSec: number
  signal?: AbortSignal
  onStatus: (label: string) => void
}): Promise<Transcript> {
  const key = options.apiKey.trim()
  if (!key) throw new Error(`Add a Deepgram API key in Settings. It stays ${isIosApp() ? 'on this iPhone' : 'in this browser'}.`)
  if (!(await ensureThirdPartyConsent())) throw new Error('Vaak did not send the audio. It stays on this device.')
  options.onStatus('Deepgram is separating speakers…')
  const params = new URLSearchParams({
    diarize: 'true',
    utterances: 'true',
    punctuate: 'true',
    smart_format: 'true',
  })
  if (options.language === 'auto') params.set('detect_language', 'true')
  else params.set('language', options.language)
  const response = await fetch(`https://api.deepgram.com/v1/listen?${params.toString()}`, {
    method: 'POST',
    signal: options.signal,
    headers: { Authorization: `Token ${key}`, 'Content-Type': options.file.type || 'audio/webm' },
    body: options.file,
  })
  if (!response.ok) throw new Error(`Deepgram failed (${response.status}).`)
  const body = (await response.json()) as {
    results?: {
      utterances?: DeepgramUtterance[]
      channels?: Array<{ detected_language?: string; alternatives?: Array<{ transcript?: string }> }>
    }
  }
  const turns = deepgramTurns(body.results?.utterances ?? [])
  const detected = body.results?.channels?.[0]?.detected_language
  const text = cleanTranscript(turns.map((turn) => turn.text).join(' ')) || cleanTranscript(body.results?.channels?.[0]?.alternatives?.[0]?.transcript ?? '')
  const code = options.language === 'auto' ? normalizeLanguageCode(detected ?? 'en') : options.language
  const mix = code === 'en' ? detectCodeMix(text) : null
  const segments: Segment[] = turns.map((turn) => ({ start: turn.start, end: turn.end, text: turn.text, speaker: turn.speaker }))
  return {
    languageCode: mix === 'hinglish' ? 'hi' : mix === 'tanglish' ? 'ta' : code,
    languageName: mix === 'hinglish' ? 'Hinglish' : mix === 'tanglish' ? 'Tanglish' : languageName(code),
    languageSource: options.language === 'auto' ? (mix ? 'code-mix' : 'detected') : 'manual',
    codeMix: mix,
    originalText: text,
    englishText: text,
    originalSegments: segments.length > 0 ? segments : [{ start: 0, end: options.durationSec, text }],
    englishSegments: segments.length > 0 ? segments : [{ start: 0, end: options.durationSec, text }],
    durationSec: options.durationSec,
    speakerSource: turns.length > 0 ? 'provider' : 'approximate',
  }
}
