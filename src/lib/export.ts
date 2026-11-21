import type { Segment } from './types.ts'
import { cleanTranscript, formatStamp } from './text.ts'

export function segmentsFromChunks(
  chunks: Array<{ text?: string; timestamp?: Array<number | null>; speaker?: string }> | undefined,
): Segment[] {
  if (!chunks) return []
  return chunks
    .map((chunk) => {
      const start = Number(chunk.timestamp?.[0] ?? 0)
      const endRaw = chunk.timestamp?.[1]
      const end = endRaw == null ? null : Number(endRaw)
      return {
        start: Number.isFinite(start) ? start : 0,
        end: end != null && Number.isFinite(end) ? end : null,
        text: cleanTranscript(chunk.text ?? ''),
        speaker: chunk.speaker,
      }
    })
    .filter((segment) => segment.text.length > 0)
}

export function segmentsOrWhole(segments: Segment[], text: string, duration: number): Segment[] {
  if (segments.length > 0) return segments
  const cleaned = cleanTranscript(text)
  if (!cleaned) return []
  return [{ start: 0, end: duration, text: cleaned }]
}

function srtTime(seconds: number): string {
  const totalMs = Math.max(0, Math.round(seconds * 1000))
  const ms = totalMs % 1000
  const totalSec = Math.floor(totalMs / 1000)
  const s = totalSec % 60
  const m = Math.floor(totalSec / 60) % 60
  const h = Math.floor(totalSec / 3600)
  const pad = (value: number, width = 2) => value.toString().padStart(width, '0')
  return `${pad(h)}:${pad(m)}:${pad(s)},${pad(ms, 3)}`
}

function cueEnd(segment: Segment, next: Segment | undefined, duration: number): number {
  if (segment.end != null && segment.end > segment.start) return segment.end
  if (next && next.start > segment.start) return next.start
  if (duration > segment.start) return duration
  return segment.start + 2
}

export function toSrt(segments: Segment[], duration: number): string {
  return segments
    .map((segment, index) => {
      const end = cueEnd(segment, segments[index + 1], duration)
      return `${index + 1}\n${srtTime(segment.start)} --> ${srtTime(end)}\n${segment.text}\n`
    })
    .join('\n')
}

function segmentBlock(title: string, segments: Segment[]): string {
  if (segments.length === 0) return ''
  const lines = segments.map(
    (segment) =>
      `[${formatStamp(segment.start)} --> ${formatStamp(segment.end ?? segment.start)}] ${segment.text}`,
  )
  return `\n${title}\n${'-'.repeat(title.length)}\n${lines.join('\n')}\n`
}

export function toTxt(input: {
  fileName: string
  engineLabel: string
  languageName: string
  languageHow: string
  durationSec: number
  elapsedSec: number | null
  originalText: string
  englishText: string
  originalSegments: Segment[]
  englishSegments: Segment[]
  sameText: boolean
}): string {
  const header = [
    'Vaak transcript',
    `File: ${input.fileName}`,
    `Duration: ${formatStamp(input.durationSec)}`,
    `Language: ${input.languageName} (${input.languageHow})`,
    `Engine: ${input.engineLabel}`,
    input.elapsedSec != null ? `Took: ${input.elapsedSec.toFixed(1)}s` : '',
    '',
    'English',
    '-------',
    input.englishText || '(empty)',
  ].filter((line, index, all) => line !== '' || all[index - 1] !== '')

  const original = input.sameText
    ? ['', 'The speech was already English, so there is no separate original transcript.']
    : ['', `Original (${input.languageName})`, '-'.repeat(`Original (${input.languageName})`.length), input.originalText || '(empty)']

  return [
    ...header,
    ...original,
    segmentBlock('English segments', input.englishSegments),
    input.sameText ? '' : segmentBlock('Original segments', input.originalSegments),
  ]
    .filter((part) => part !== '')
    .join('\n')
    .trimEnd()
    .concat('\n')
}

export function textsMatch(a: string, b: string): boolean {
  return a.replace(/\s+/g, ' ').trim().toLowerCase() === b.replace(/\s+/g, ' ').trim().toLowerCase()
}
