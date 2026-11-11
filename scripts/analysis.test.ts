import assert from 'node:assert/strict'
import { sampleReport, SAMPLE_TRANSCRIPT, parseAnalysis, buildAnalysisPrompt, SYSTEM_PROMPT } from '../src/lib/analysis.ts'
import { comingWeekday, formatLongDate, NO_DEADLINE } from '../src/lib/dates.ts'
import { chunkSampleRanges } from '../src/lib/groq.ts'
import { reportToMarkdown, undatedCount } from '../src/lib/report.ts'

const meeting = new Date(2026, 10, 11)
assert.equal(meeting.getDay(), 3)
const friday = comingWeekday(meeting, 5)
assert.equal(formatLongDate(friday), '13 November 2026')
assert.equal(formatLongDate(comingWeekday(new Date(2026, 10, 13), 5)), '20 November 2026')

const report = sampleReport(meeting)
assert.ok(report.executiveSummary.length <= 3)
assert.ok(report.executiveSummary.length >= 1)
assert.ok(report.improvements.length <= 4)
for (const term of report.terms) {
  assert.equal(term.plainMeaning.includes('\n'), false)
  assert.ok(term.plainMeaning.length < 180, term.term)
  assert.ok(term.whyItMatters.length < 160, term.term)
  assert.notEqual(term.plainMeaning, term.whyItMatters)
}
assert.equal(report.actions[0]?.owner, 'Priya')
assert.match(report.actions[0]?.deadline ?? '', /11 November 2026/)
assert.equal(report.actions[1]?.owner, 'Arjun')
assert.match(report.actions[1]?.deadline ?? '', /13 November 2026/)
assert.ok(report.actions.some((item) => item.deadline === NO_DEADLINE))
assert.equal(undatedCount(report), 3)
assert.match(report.ratingJustification, /launch|owner|date/i)
assert.ok(report.ratingJustification.split(/\s+/).length < 45)

const markdown = reportToMarkdown({
  fileName: SAMPLE_TRANSCRIPT.fileName,
  englishText: SAMPLE_TRANSCRIPT.englishText,
  originalText: SAMPLE_TRANSCRIPT.originalText,
  sameText: false,
  languageName: 'Hinglish',
  report,
})
assert.match(markdown, /## Executive summary/)
assert.match(markdown, /## Tech decoder/)
assert.match(markdown, /## To-dos/)
assert.match(markdown, /No deadline stated/)
assert.match(markdown, /4\/10/)
assert.equal((markdown.match(/^- /gm) ?? []).length >= 3, true)

const parsed = parseAnalysis(
  {
    executiveSummary: 'One line only\nSecond line',
    terms: [{ term: 'RAG', plainMeaning: 'Looks up docs.', whyItMatters: 'Priya ships it.' }],
    actions: [{ task: 'Ship it', owner: '', deadline: '' }],
    rating: 4.2,
    ratingJustification: 'Short.',
    improvements: ['A', 'B', 'C', 'D', 'E'],
  },
  { meetingDate: meeting, providerLabel: 'test' },
)
assert.deepEqual(parsed.executiveSummary, ['One line only', 'Second line'])
assert.equal(parsed.actions[0]?.owner, 'Not stated')
assert.equal(parsed.actions[0]?.deadline, 'No deadline stated')
assert.equal(parsed.improvements.length, 4)
assert.equal(parsed.rating, 4)

assert.match(SYSTEM_PROMPT, /at most 3 bullets/)
assert.match(SYSTEM_PROMPT, /ONE short sentence/)
assert.match(SYSTEM_PROMPT, /at most 4 bullets/)

const prompt = buildAnalysisPrompt('Ship the model by EOD.', meeting)
assert.match(prompt, /No deadline stated/)
assert.match(prompt, /11 November 2026/)
assert.match(prompt, /13 November 2026/)
assert.match(prompt, /Ship the model by EOD/)

const ranges = chunkSampleRanges(100, 40)
assert.deepEqual(ranges, [
  [0, 40],
  [40, 80],
  [80, 100],
])

console.log('analysis tests passed')
console.log('summary:', report.executiveSummary.join(' | '))
console.log('priya:', report.actions[0]?.deadline)
console.log('arjun:', report.actions[1]?.deadline)
console.log('rating:', report.rating, report.ratingJustification)
