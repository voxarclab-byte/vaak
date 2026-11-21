import type { MeetingReport, TechTerm, ActionItem } from './analysis.ts'
import type { Citation } from './chat.ts'
import type { OtterNotes, OutlineItem } from './otter.ts'
import type { Speaker } from './speakers.ts'
import type { Segment } from './types.ts'

export type ViewLanguage = 'en' | 'hi' | 'ta' | 'original'

export type TranslatedPack = {
  segments: Segment[]
  summary: string[]
  outline: OutlineItem[]
  actions: ActionItem[]
  questions: string[]
  terms: TechTerm[]
  ratingJustification: string
  improvements: string[]
}

export type Highlight = { id: string; segmentIndex: number; note: string }
export type Bookmark = { id: string; timeSec: number; label: string }
export type ChatTurn = { id: string; role: 'user' | 'assistant'; text: string; citations: Citation[] }

export type Meeting = {
  id: string
  title: string
  createdAt: number
  durationSec: number
  languageCode: string
  languageName: string
  folder: string
  tags: string[]
  sample: boolean
  engineLabel: string
  originalText: string
  englishText: string
  originalSegments: Segment[]
  englishSegments: Segment[]
  speakerIds: string[]
  speakers: Speaker[]
  /** provider = the audio model separated voices. approximate = pauses or a text-only guess. */
  speakerSource?: 'provider' | 'approximate'
  notes: OtterNotes
  expert: MeetingReport | null
  highlights: Highlight[]
  bookmarks: Bookmark[]
  chat: ChatTurn[]
  translations: Partial<Record<'hi' | 'ta', TranslatedPack>>
  status: 'ready' | 'recording'
}

export function searchMeetings(meetings: Meeting[], query: string, folder: string | null): Meeting[] {
  const q = query.trim().toLowerCase()
  return meetings
    .filter((meeting) => {
      if (folder && meeting.folder !== folder) return false
      if (!q) return true
      const hay = [
        meeting.title,
        meeting.folder,
        meeting.languageName,
        meeting.tags.join(' '),
        meeting.englishText,
        meeting.originalText,
        meeting.notes.summary.join(' '),
        meeting.notes.questions.join(' '),
        meeting.notes.actions.map((action) => action.task).join(' '),
      ]
        .join('\n')
        .toLowerCase()
      return hay.includes(q)
    })
    .sort((a, b) => b.createdAt - a.createdAt)
}

export function foldersOf(meetings: Meeting[]): string[] {
  const names = new Set<string>()
  for (const meeting of meetings) names.add(meeting.folder || 'Inbox')
  return [...names].sort()
}

export function displaySegments(meeting: Meeting, view: ViewLanguage): Segment[] {
  if (view === 'original') return meeting.originalSegments
  if (view === 'hi' || view === 'ta') return meeting.translations[view]?.segments ?? meeting.englishSegments
  return meeting.englishSegments
}

export function displayNotes(meeting: Meeting, view: ViewLanguage): OtterNotes {
  if (view === 'hi' || view === 'ta') {
    const pack = meeting.translations[view]
    if (pack) {
      return { summary: pack.summary, outline: pack.outline, actions: pack.actions, questions: pack.questions }
    }
  }
  return meeting.notes
}

export function displayTerms(meeting: Meeting, view: ViewLanguage): TechTerm[] {
  if ((view === 'hi' || view === 'ta') && meeting.translations[view]) return meeting.translations[view]!.terms
  return meeting.expert?.terms ?? []
}

export function englishPack(meeting: Meeting): TranslatedPack {
  return {
    segments: meeting.englishSegments,
    summary: meeting.notes.summary,
    outline: meeting.notes.outline,
    actions: meeting.notes.actions,
    questions: meeting.notes.questions,
    terms: meeting.expert?.terms ?? [],
    ratingJustification: meeting.expert?.ratingJustification ?? '',
    improvements: meeting.expert?.improvements ?? [],
  }
}

export function editSegment(meeting: Meeting, view: ViewLanguage, index: number, text: string): Meeting {
  const next = text.replace(/\s+/g, ' ').trim()
  const apply = (segments: Segment[]) => segments.map((segment, i) => (i === index ? { ...segment, text: next } : segment))
  if (view === 'original') {
    const originalSegments = apply(meeting.originalSegments)
    return { ...meeting, originalSegments, originalText: originalSegments.map((segment) => segment.text).join(' ') }
  }
  if (view === 'hi' || view === 'ta') {
    const pack = meeting.translations[view]
    if (!pack) return meeting
    const segments = apply(pack.segments)
    return { ...meeting, translations: { ...meeting.translations, [view]: { ...pack, segments } } }
  }
  const englishSegments = apply(meeting.englishSegments)
  return { ...meeting, englishSegments, englishText: englishSegments.map((segment) => segment.text).join(' ') }
}

export function snippet(meeting: Meeting): string {
  const line = meeting.notes.summary[0] || meeting.englishText || meeting.originalText
  return line.length > 140 ? `${line.slice(0, 137)}…` : line
}
