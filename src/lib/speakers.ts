import type { Segment } from './types.ts'

export type Speaker = { id: string; name: string }

/** Pause-based turn split. Not acoustic diarization. */
export function assignSpeakers(segments: Segment[], gapSec = 1.2): string[] {
  const ids: string[] = []
  let speaker = 1
  let lastEnd = 0
  segments.forEach((segment, index) => {
    if (index > 0 && segment.start - lastEnd >= gapSec) speaker = speaker === 1 ? 2 : 1
    ids.push(`speaker-${speaker}`)
    lastEnd = segment.end ?? segment.start
  })
  return ids
}

export function speakersFromIds(ids: string[]): Speaker[] {
  const seen: Speaker[] = []
  for (const id of ids) {
    if (seen.some((speaker) => speaker.id === id)) continue
    const number = id.replace('speaker-', '')
    seen.push({ id, name: `Speaker ${number}` })
  }
  return seen
}

export function renameSpeaker(speakers: Speaker[], id: string, name: string): Speaker[] {
  const next = name.trim()
  if (!next) return speakers
  return speakers.map((speaker) => (speaker.id === id ? { ...speaker, name: next } : speaker))
}

export function speakerName(speakers: Speaker[], id: string): string {
  return speakers.find((speaker) => speaker.id === id)?.name ?? 'Speaker'
}
