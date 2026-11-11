import { Copy, Download } from 'lucide-react'
import { toast } from 'sonner'
import type { MeetingReport } from '../lib/analysis.ts'
import { hasAnalysisKey } from '../lib/analysis.ts'
import { actionsMarkdown, reportToMarkdown, sectionMarkdown, termsMarkdown } from '../lib/report.ts'
import type { Settings } from '../lib/types.ts'
import { Button } from './ui/button.tsx'
import { Progress } from './ui/progress.tsx'

export type AnalysisPhase =
  | { status: 'hidden' }
  | { status: 'needs-key' }
  | { status: 'loading'; label?: string }
  | { status: 'error'; message: string }
  | { status: 'ready'; report: MeetingReport }

async function copy(text: string, label: string) {
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    const area = document.createElement('textarea')
    area.value = text
    area.setAttribute('readonly', '')
    area.style.position = 'fixed'
    area.style.left = '-9999px'
    document.body.appendChild(area)
    area.select()
    document.execCommand('copy')
    area.remove()
  }
  toast.success(label)
}

function download(filename: string, contents: string, type: string) {
  const blob = new Blob([contents], { type })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

export function AnalysisBlock({
  phase,
  settings,
  englishText,
  originalText,
  sameText,
  languageName,
  fileName,
  onRun,
  onOpenSettings,
  onShowSample,
}: {
  phase: AnalysisPhase
  settings: Settings
  englishText: string
  originalText: string
  sameText: boolean
  languageName: string
  fileName: string
  onRun: () => void
  onOpenSettings: () => void
  onShowSample: () => void
}) {
  if (phase.status === 'hidden') return null
  return (
    <div className="mt-8 border-t border-line pt-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-xs font-medium tracking-[0.16em] text-soft uppercase">Expert briefing</h2>
        {phase.status === 'ready' ? (
          <span className="text-xs text-soft">{phase.report.providerLabel}</span>
        ) : null}
      </div>
      {phase.status === 'loading' ? (
        <div className="mt-3">
          <p className="text-sm text-ink">{phase.label || 'Reading the transcript for terms, tasks, and a rating…'}</p>
          <Progress className="mt-3" value={null} />
        </div>
      ) : null}
      {phase.status === 'needs-key' ? (
        <div className="mt-3 rounded-2xl border border-line bg-paper/70 px-4 py-3">
          <p className="text-sm text-ink">
            Add a Groq API key in Settings to run this briefing. Groq is the recommended option. OpenAI and Gemini
            work too. The key stays in this browser.
          </p>
          <div className="no-print mt-3 flex flex-wrap gap-2">
            <Button size="sm" variant="leaf" onClick={onOpenSettings}>
              Add a key
            </Button>
            <Button size="sm" variant="outline" onClick={onShowSample}>
              Preview a sample report
            </Button>
          </div>
        </div>
      ) : null}
      {phase.status === 'error' ? (
        <div className="mt-3 rounded-2xl border border-clay/30 bg-clay/5 px-4 py-3">
          <p className="text-sm text-clay-deep">{phase.message}</p>
          <div className="no-print mt-3 flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={onRun} disabled={!hasAnalysisKey(settings)}>
              Try again
            </Button>
            <Button size="sm" variant="ghost" onClick={onOpenSettings}>
              Settings
            </Button>
          </div>
        </div>
      ) : null}
      {phase.status === 'ready' ? (
        <ReportView
          report={phase.report}
          englishText={englishText}
          originalText={originalText}
          sameText={sameText}
          languageName={languageName}
          fileName={fileName}
        />
      ) : null}
    </div>
  )
}

function ReportView({
  report,
  englishText,
  originalText,
  sameText,
  languageName,
  fileName,
}: {
  report: MeetingReport
  englishText: string
  originalText: string
  sameText: boolean
  languageName: string
  fileName: string
}) {
  const markdown = reportToMarkdown({
    fileName,
    englishText,
    originalText,
    sameText,
    languageName,
    report,
  })
  return (
    <div className="mt-3 space-y-5">
      {report.sample ? (
        <p className="text-xs text-soft">Sample report for {report.meetingDateLabel}. Not from your recording.</p>
      ) : (
        <p className="text-xs text-soft">Deadlines resolved from {report.meetingDateLabel}.</p>
      )}
      <section>
        <SectionHead title="Summary" onCopy={() => void copy(report.executiveSummary.map((line) => `- ${line}`).join('\n'), 'Summary copied')} />
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-ink">
          {report.executiveSummary.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </section>
      <section>
        <SectionHead title="Tech decoder" onCopy={() => void copy(termsMarkdown(report), 'Decoder copied')} />
        <div className="mt-2 hidden md:block">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-line text-xs tracking-wide text-soft uppercase">
                <th className="w-[22%] py-2 pr-3 font-medium">Term</th>
                <th className="w-[39%] py-2 pr-3 font-medium">In plain words</th>
                <th className="py-2 font-medium">Why it matters here</th>
              </tr>
            </thead>
            <tbody>
              {report.terms.map((term) => (
                <tr key={term.term} className="border-b border-line/80 align-top">
                  <td className="py-2 pr-3 font-medium text-ink">{term.term}</td>
                  <td className="py-2 pr-3 text-ink">{term.plainMeaning}</td>
                  <td className="py-2 text-ink">{term.whyItMatters}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-2 space-y-2 md:hidden">
          {report.terms.map((term) => (
            <article key={term.term} className="rounded-2xl border border-line bg-paper/70 px-3 py-2">
              <h3 className="text-sm font-medium text-ink">{term.term}</h3>
              <p className="mt-1 text-sm text-ink">{term.plainMeaning}</p>
              <p className="mt-1 text-sm text-soft">{term.whyItMatters}</p>
            </article>
          ))}
        </div>
      </section>
      <section>
        <SectionHead title="To-dos" onCopy={() => void copy(actionsMarkdown(report), 'To-dos copied')} />
        <ul className="mt-2 space-y-2">
          {report.actions.map((item) => (
            <li key={`${item.task}-${item.deadline}`} className="text-sm text-ink">
              <span className="font-medium">{item.task}</span>
              <span className="mt-0.5 block text-soft">
                {item.owner} · {item.deadline}
              </span>
            </li>
          ))}
        </ul>
      </section>
      <section>
        <SectionHead
          title="Meeting rating"
          onCopy={() =>
            void copy(
              sectionMarkdown(
                'Meeting rating',
                `${report.rating}/10. ${report.ratingJustification}\n\n${report.improvements.map((line) => `- ${line}`).join('\n')}`,
              ),
              'Rating copied',
            )
          }
        />
        <p className="mt-2 font-serif text-3xl tracking-tight text-ink">
          {report.rating}
          <span className="text-lg text-soft">/10</span>
        </p>
        <p className="mt-1 text-sm text-ink">{report.ratingJustification}</p>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-ink">
          {report.improvements.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </section>
      <div className="no-print flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="outline"
          onClick={() => download(`${fileName.replace(/\.[^.]+$/, '') || 'vaak'}-briefing.md`, markdown, 'text/markdown;charset=utf-8')}
        >
          <Download className="h-3.5 w-3.5" />
          Download Markdown
        </Button>
        <Button size="sm" variant="outline" onClick={() => window.print()}>
          Save PDF
        </Button>
      </div>
    </div>
  )
}

function SectionHead({ title, onCopy }: { title: string; onCopy: () => void }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <h3 className="text-xs font-medium tracking-[0.16em] text-soft uppercase">{title}</h3>
      <button type="button" className="no-print text-xs text-leaf-deep underline-offset-2 hover:underline" onClick={onCopy}>
        <Copy className="mr-1 inline h-3 w-3" />
        Copy
      </button>
    </div>
  )
}
