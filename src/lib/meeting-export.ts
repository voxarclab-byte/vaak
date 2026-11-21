import type { Meeting, ViewLanguage } from './meetings.ts'
import { displayNotes, displaySegments, displayTerms } from './meetings.ts'
import { speakerName } from './speakers.ts'
import { formatClock, formatStamp } from './text.ts'
import { toSrt } from './export.ts'
import { docxBlob } from './docx.ts'

export function meetingBody(meeting: Meeting, view: ViewLanguage): string {
  const notes = displayNotes(meeting, view)
  const segments = displaySegments(meeting, view)
  const terms = displayTerms(meeting, view)
  const lines = [
    meeting.title,
    `${new Date(meeting.createdAt).toLocaleString()} · ${formatClock(meeting.durationSec)} · ${meeting.languageName}`,
    meeting.sample ? 'Sample meeting. Not from your microphone.' : '',
    '',
    'Summary',
    ...notes.summary.map((line) => `- ${line}`),
    '',
    'Outline',
    ...notes.outline.map((item) => `- ${formatStamp(item.start)} ${item.heading}`),
    '',
    'Action items',
    ...notes.actions.map((item) => `- ${item.task} — ${item.owner}. ${item.deadline}.`),
    '',
    'Key questions',
    ...notes.questions.map((question) => `- ${question}`),
    '',
    'Tech explained',
    ...terms.map((term) => `- ${term.term}: ${term.plainMeaning} ${term.whyItMatters}`),
    '',
    meeting.expert ? `Rating: ${meeting.expert.rating}/10. ${meeting.expert.ratingJustification}` : '',
    '',
    'Transcript',
    ...segments.map((segment, index) => {
      const speaker = speakerName(meeting.speakers, meeting.speakerIds[index] ?? 'speaker-1')
      return `[${formatStamp(segment.start)}] ${speaker}: ${segment.text}`
    }),
    '',
    'Speaker labels are approximate.',
  ]
  return lines.filter((line) => line !== undefined).join('\n')
}

export function actionChecklist(meeting: Meeting, view: ViewLanguage): string {
  const notes = displayNotes(meeting, view)
  if (notes.actions.length === 0) return '- [ ] No action items yet\n'
  return `${notes.actions.map((item) => `- [ ] ${item.task} — ${item.owner}. ${item.deadline}.`).join('\n')}\n`
}

export function summaryMailto(meeting: Meeting, view: ViewLanguage): string {
  const notes = displayNotes(meeting, view)
  const body = [`${meeting.title}`, '', ...notes.summary, '', ...notes.actions.map((item) => `- ${item.task} (${item.owner})`)].join('\n')
  return `mailto:?subject=${encodeURIComponent(meeting.title)}&body=${encodeURIComponent(body.slice(0, 1500))}`
}

export function meetingSrt(meeting: Meeting, view: ViewLanguage): string {
  return toSrt(displaySegments(meeting, view), meeting.durationSec)
}

export function meetingDocx(meeting: Meeting, view: ViewLanguage): Blob {
  return docxBlob(meetingBody(meeting, view).split('\n'))
}

export function downloadBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

export async function shareText(title: string, text: string): Promise<'shared' | 'copied'> {
  const nav = navigator as Navigator & { share?: (data: { title?: string; text?: string }) => Promise<void> }
  if (nav.share) {
    await nav.share({ title, text })
    return 'shared'
  }
  await navigator.clipboard.writeText(text)
  return 'copied'
}
