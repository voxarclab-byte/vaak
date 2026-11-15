import type { Segment } from './types.ts'

export type Citation = {
  meetingId: string
  title: string
  start: number
  quote: string
}

export type AskHit = {
  answer: string
  citations: Citation[]
}

export type AskSource = {
  id: string
  title: string
  segments: Segment[]
}

const STOP = new Set(['the', 'a', 'an', 'is', 'are', 'was', 'what', 'when', 'who', 'did', 'does', 'do', 'to', 'of', 'and', 'in', 'on', 'for'])

function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((token) => token.length > 2 && !STOP.has(token))
}

/** Answer from saved transcripts only. No model call. */
export function askMeetings(question: string, sources: AskSource[]): AskHit {
  const wanted = tokens(question)
  const scored: Array<Citation & { score: number }> = []
  for (const source of sources) {
    for (const segment of source.segments) {
      const words = tokens(segment.text)
      if (words.length === 0) continue
      let score = 0
      for (const token of wanted) {
        if (words.includes(token)) score += 2
        else if (segment.text.toLowerCase().includes(token)) score += 1
      }
      if (score === 0) continue
      scored.push({
        meetingId: source.id,
        title: source.title,
        start: segment.start,
        quote: segment.text.trim(),
        score,
      })
    }
  }
  scored.sort((a, b) => b.score - a.score || a.start - b.start)
  const citations = scored.slice(0, 3).map(({ score: _score, ...citation }) => citation)
  if (citations.length === 0) {
    return { answer: 'Nothing in the saved transcripts matches that.', citations: [] }
  }
  const answer = citations.map((citation) => citation.quote).join(' ')
  return { answer, citations }
}
