import assert from 'node:assert/strict'
import { askMeetings } from '../src/lib/chat.ts'
import { docxBlob, docxContains } from '../src/lib/docx.ts'
import { fixtureMeetings } from '../src/lib/fixture.ts'
import { searchMeetings } from '../src/lib/meetings.ts'
import { buildOtterNotes } from '../src/lib/otter.ts'
import { assignSpeakers } from '../src/lib/speakers.ts'
import { meetingBody, meetingSrt } from '../src/lib/meeting-export.ts'
import type { Segment } from '../src/lib/types.ts'

const meetings = fixtureMeetings()
const rag = meetings.find((meeting) => meeting.id === 'sample-rag-sync')
assert.ok(rag)
assert.ok(rag.speakerIds.includes('speaker-2'))
assert.equal(rag.speakers.length >= 2, true)

const found = searchMeetings(meetings, 'pgvector', null)
assert.deepEqual(found.map((meeting) => meeting.id), ['sample-rag-sync'])
assert.equal(searchMeetings(meetings, 'offline playback', 'Product').length, 1)
assert.equal(searchMeetings(meetings, 'pgvector', 'Product').length, 0)

const renamed = searchMeetings([{ ...rag, title: 'Standup notes' }], 'standup', null)
assert.equal(renamed.length, 1)

const turns = assignSpeakers([
  { start: 0, end: 2, text: 'First point.' },
  { start: 2.2, end: 4, text: 'Same speaker continues.' },
  { start: 8, end: 10, text: 'Someone else answers.' },
])
assert.deepEqual(turns, ['speaker-1', 'speaker-1', 'speaker-2'])

assert.ok(rag.notes.summary.length <= 3)
assert.ok(rag.notes.summary.length >= 1)
assert.ok(rag.notes.questions.some((question) => /pgvector/i.test(question)))
assert.ok(rag.notes.actions.some((action) => action.owner === 'Priya'))
assert.equal(rag.expert?.rating, 4)

const hit = askMeetings('When does Priya ship the RAG service?', [
  { id: rag.id, title: rag.title, segments: rag.englishSegments },
])
assert.match(hit.answer, /Priya/i)
assert.ok(hit.citations.length >= 1)
assert.equal(hit.citations[0]?.meetingId, rag.id)
assert.equal(typeof hit.citations[0]?.start, 'number')
assert.match(hit.citations[0]?.quote ?? '', /production|end of day/i)

const empty = askMeetings('quantum origami budget', [{ id: rag.id, title: rag.title, segments: rag.englishSegments }])
assert.equal(empty.citations.length, 0)

assert.match(rag.translations.hi?.segments[0]?.text ?? '', /प्रिया/)
assert.match(rag.translations.ta?.segments[0]?.text ?? '', /ப்ரியா/)
assert.ok((rag.translations.hi?.terms.length ?? 0) >= 1)

const body = meetingBody(rag, 'hi')
assert.match(body, /प्रिया/)
assert.match(body, /approximate/i)
const srt = meetingSrt(rag, 'en')
assert.match(srt, /00:00:00,000/)
assert.match(srt, /RAG service/)

const docx = docxBlob(['RAG launch sync', 'Priya ships today'])
const bytes = new Uint8Array(await docx.arrayBuffer())
assert.equal(bytes[0], 0x50)
assert.equal(bytes[1], 0x4b)
assert.equal(await docxContains(docx, 'RAG launch sync'), true)

const quiet: Segment[] = [{ start: 0, end: 1, text: 'Only one voice.' }]
const solo = buildOtterNotes(
  {
    executiveSummary: ['Only one voice.'],
    terms: [],
    actions: [],
    rating: 8,
    ratingJustification: 'Short and owned.',
    improvements: [],
    meetingDate: '2026-11-11',
    meetingDateLabel: '11 November 2026',
    providerLabel: 'test',
    sample: true,
  },
  quiet,
)
assert.equal(solo.summary[0], 'Only one voice.')

console.log('meeting tests passed')
console.log('speakers', rag.speakerIds.join(','))
console.log('ask', hit.answer.slice(0, 80))
