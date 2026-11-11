import { NO_DEADLINE } from './dates.ts'
import type { MeetingReport } from './analysis.ts'

export function reportToMarkdown(input: {
  fileName: string
  englishText: string
  originalText: string
  sameText: boolean
  languageName: string
  report: MeetingReport
}): string {
  const { report } = input
  const terms =
    report.terms.length === 0
      ? '_No technical terms stood out._'
      : [
          '| Term | What it means | Why it matters here |',
          '| --- | --- | --- |',
          ...report.terms.map(
            (term) =>
              `| ${cell(term.term)} | ${cell(term.plainMeaning)} | ${cell(term.whyItMatters)} |`,
          ),
        ].join('\n')
  const actions =
    report.actions.length === 0
      ? '_No action items were stated._'
      : report.actions
          .map((item, index) => `${index + 1}. **${item.task}** — ${item.owner}. Deadline: ${item.deadline}.`)
          .join('\n')
  const improvements = report.improvements.map((item, index) => `${index + 1}. ${item}`).join('\n')
  const original = input.sameText
    ? ''
    : `## Original (${input.languageName})\n\n${input.originalText.trim()}\n`
  const sample = report.sample ? '> Sample report. This is not an analysis of your recording.\n\n' : ''
  return `${sample}# Vaak briefing
File: ${input.fileName}
Meeting date used for deadlines: ${report.meetingDateLabel}
Analysis: ${report.providerLabel}

## Executive summary

${report.executiveSummary.map((line) => `- ${line}`).join('\n')}

## English transcript

${input.englishText.trim()}

${original}## Tech decoder

${terms}

## To-dos

${actions}

## Meeting rating

**${report.rating}/10.** ${report.ratingJustification.trim()}

### What to improve

${improvements || '_No suggestions._'}
`
}

export function sectionMarkdown(title: string, body: string): string {
  return `## ${title}\n\n${body.trim()}\n`
}

export function termsMarkdown(report: MeetingReport): string {
  if (report.terms.length === 0) return 'No technical terms stood out.'
  return report.terms
    .map((term) => `${term.term}\nIn plain words: ${term.plainMeaning}\nWhy it matters: ${term.whyItMatters}`)
    .join('\n\n')
}

export function actionsMarkdown(report: MeetingReport): string {
  if (report.actions.length === 0) return 'No action items were stated.'
  return report.actions
    .map((item) => `- ${item.task} — ${item.owner}. Deadline: ${item.deadline}.`)
    .join('\n')
}

export function undatedCount(report: MeetingReport): number {
  return report.actions.filter((item) => item.deadline === NO_DEADLINE).length
}

function cell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\n+/g, ' ').trim()
}
