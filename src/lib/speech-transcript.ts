import type { Transcript } from './types.ts'

const NAMES: Record<string, { code: string; name: string }> = {
  'en-IN': { code: 'en', name: 'English' },
  'hi-IN': { code: 'hi', name: 'Hindi' },
  'ta-IN': { code: 'ta', name: 'Tamil' },
  en: { code: 'en', name: 'English' },
  hi: { code: 'hi', name: 'Hindi' },
  ta: { code: 'ta', name: 'Tamil' },
}

export type SpeechSegment = { text: string; start: number; duration: number }

/** Map an on-device SFSpeechRecognizer result into the transcript the rest of Vaak already saves. */
export function transcriptFromSpeech(input: {
  text: string
  language: string
  durationSec: number
  segments: SpeechSegment[]
}): Transcript {
  const known = NAMES[input.language] ?? { code: 'en', name: 'English' }
  const text = input.text.trim()
  const segments = input.segments
    .map((segment) => ({
      start: Number.isFinite(segment.start) ? segment.start : 0,
      end: (Number.isFinite(segment.start) ? segment.start : 0) + (Number.isFinite(segment.duration) ? segment.duration : 0),
      text: segment.text.trim(),
    }))
    .filter((segment) => segment.text.length > 0)
  const usable = segments.length > 0 ? segments : text ? [{ start: 0, end: input.durationSec, text }] : []
  return {
    languageCode: known.code,
    languageName: known.name,
    languageSource: input.language === 'auto' ? 'detected' : 'manual',
    codeMix: null,
    originalText: text,
    englishText: text,
    originalSegments: usable,
    englishSegments: usable,
    durationSec: input.durationSec,
  }
}
