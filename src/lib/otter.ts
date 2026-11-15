import type { MeetingReport } from './analysis.ts'
import type { Segment } from './types.ts'

export type OutlineItem = { start: number; heading: string; detail: string }

export type OtterNotes = {
  summary: string[]
  outline: OutlineItem[]
  actions: MeetingReport['actions']
  questions: string[]
}

export function notesFromSegments(segments: Segment[]): OtterNotes {
  const summary = segments
    .slice(0, 3)
    .map((segment) => segment.text.trim())
    .filter(Boolean)
  const questions = segments.map((segment) => segment.text.trim()).filter((text) => text.endsWith('?')).slice(0, 6)
  return {
    summary,
    outline: segments.slice(0, 6).map((segment) => ({
      start: segment.start,
      heading: segment.text.trim().slice(0, 90),
      detail: segment.text.trim(),
    })),
    actions: [],
    questions,
  }
}

export function buildOtterNotes(report: MeetingReport, segments: Segment[]): OtterNotes {
  const questions = new Set<string>()
  for (const segment of segments) {
    const text = segment.text.trim()
    if (text.endsWith('?')) questions.add(text)
  }
  if (questions.size === 0) {
    for (const action of report.actions) {
      if (action.owner === 'Not stated' || /choose|own|measure|whether/i.test(action.task)) {
        const task = action.task.replace(/\.$/, '')
        questions.add(task.endsWith('?') ? task : `${task}?`)
      }
    }
  }
  const groups: Segment[][] = []
  for (const segment of segments) {
    const last = groups[groups.length - 1]
    if (!last || last.length >= 2) groups.push([segment])
    else last.push(segment)
  }
  const outline = groups.slice(0, 6).map((group) => {
    const first = group[0]!
    const sentence = first.text.split(/(?<=\.)\s/)[0] ?? first.text
    return {
      start: first.start,
      heading: sentence.replace(/\.$/, '').slice(0, 90),
      detail: group
        .map((segment) => segment.text.trim())
        .join(' ')
        .slice(0, 220),
    }
  })
  return {
    summary: report.executiveSummary.slice(0, 3),
    outline,
    actions: report.actions,
    questions: [...questions].slice(0, 6),
  }
}
