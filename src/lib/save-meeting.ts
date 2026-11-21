import { notesFromSegments } from './otter.ts'
import { assignSpeakers, speakersFromIds } from './speakers.ts'
import { segmentsOrWhole } from './export.ts'
import type { Bookmark, Meeting } from './meetings.ts'
import type { Transcript } from './types.ts'

export function meetingFromTranscript(input: {
  transcript: Transcript
  fileName: string
  engineLabel: string
  bookmarks: Bookmark[]
  speakerIds?: string[]
  speakerSource?: 'provider' | 'approximate'
}): Meeting {
  const createdAt = Date.now()
  const englishSegments = segmentsOrWhole(input.transcript.englishSegments, input.transcript.englishText, input.transcript.durationSec)
  const originalSegments = segmentsOrWhole(input.transcript.originalSegments, input.transcript.originalText, input.transcript.durationSec)
  const speakerIds = input.speakerIds && input.speakerIds.length === englishSegments.length ? input.speakerIds : assignSpeakers(englishSegments)
  const base = input.fileName.replace(/\.[a-z0-9]+$/i, '')
  const title =
    base && base !== 'recording'
      ? base
      : `Meeting ${new Date(createdAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`
  return {
    id: crypto.randomUUID(),
    title,
    createdAt,
    durationSec: input.transcript.durationSec,
    languageCode: input.transcript.languageCode,
    languageName: input.transcript.languageName,
    folder: 'Inbox',
    tags: [],
    sample: false,
    engineLabel: input.engineLabel,
    originalText: input.transcript.originalText,
    englishText: input.transcript.englishText,
    originalSegments,
    englishSegments,
    speakerIds,
    speakers: speakersFromIds(speakerIds),
    speakerSource: input.speakerSource ?? 'approximate',
    notes: notesFromSegments(englishSegments),
    expert: null,
    highlights: [],
    bookmarks: input.bookmarks,
    chat: [],
    translations: {},
    status: 'ready',
  }
}
