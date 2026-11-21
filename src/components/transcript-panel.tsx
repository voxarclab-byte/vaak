import { Copy, Download } from 'lucide-react'
import { toast } from 'sonner'
import { SAMPLE_TRANSCRIPT, sampleReport } from '../lib/analysis.ts'
import { Button } from './ui/button.tsx'
import { AnalysisBlock, type AnalysisPhase } from './analysis-panel.tsx'
import { Progress } from './ui/progress.tsx'
import { segmentsOrWhole, textsMatch, toSrt, toTxt } from '../lib/export.ts'
import { formatClock, formatStamp } from '../lib/text.ts'
import type { Settings, Transcript } from '../lib/types.ts'
import type { Phase, RunResult } from '../hooks/use-transcription.ts'

function download(filename: string, contents: string) {
  const blob = new Blob([contents], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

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

function badge(transcript: Transcript): string {
  if (transcript.codeMix === 'hinglish') return 'Detected · Hinglish'
  if (transcript.codeMix === 'tanglish') return 'Detected · Tanglish'
  if (transcript.languageSource === 'manual') return `Set to ${transcript.languageName}`
  return `Detected · ${transcript.languageName}`
}

function how(transcript: Transcript): string {
  if (transcript.languageSource === 'manual') return 'set manually'
  if (transcript.languageSource === 'code-mix') return 'detected as a mix'
  return 'detected'
}

export function TranscriptPanel({
  phase,
  error,
  result,
  analysis,
  sampleMode,
  settings,
  onRunAnalysis,
  onOpenSettings,
  onShowSample,
  onHideSample,
}: {
  phase: Phase
  error: string | null
  result: RunResult | null
  analysis: AnalysisPhase
  sampleMode: boolean
  settings: Settings
  onRunAnalysis: () => void
  onOpenSettings: () => void
  onShowSample: () => void
  onHideSample: () => void
}) {
  return (
    <section className="print-root min-w-0 rounded-3xl border border-line bg-card p-5 shadow-card sm:p-7">
      {phase.type === 'working' ? (
        <div className="mb-6">
          <p className="text-sm text-ink" aria-live="polite">
            {phase.label}
          </p>
          <Progress className="mt-3" value={phase.progress} />
          <p className="mt-2 text-xs text-soft">
            {phase.progress == null
              ? 'Short clips usually finish in well under a minute once the model is cached.'
              : 'The model is saved in this browser, so the next clip skips the download.'}
          </p>
        </div>
      ) : null}

      {error ? (
        <p className="mb-6 rounded-2xl border border-clay/30 bg-clay/5 px-4 py-3 text-sm text-clay-deep" role="alert">
          {error}
        </p>
      ) : null}

      {sampleMode ? (
        <SampleView onHide={onHideSample} />
      ) : result ? (
        <ResultView
          result={result}
          analysis={analysis}
          settings={settings}
          onRunAnalysis={onRunAnalysis}
          onOpenSettings={onOpenSettings}
          onShowSample={onShowSample}
        />
      ) : phase.type !== 'working' && !error ? (
        <EmptyState onShowSample={onShowSample} />
      ) : null}
    </section>
  )
}

function EmptyState({ onShowSample }: { onShowSample: () => void }) {
  return (
    <div className="flex min-h-72 flex-col justify-center">
      <p className="text-xs font-medium tracking-[0.16em] text-soft uppercase">Transcript</p>
      <h2 className="mt-2 font-serif text-3xl tracking-tight text-ink">Nothing written down yet.</h2>
      <p className="mt-3 max-w-md text-sm leading-relaxed text-soft">
        Record a few seconds, drop in an audio file, or play a sample. English is transcribed as spoken.
        Hindi and Tamil are translated into English, with the original wording kept beside it.
      </p>
      <Button className="no-print mt-4 w-fit" variant="outline" size="sm" onClick={onShowSample}>
        Preview a sample briefing
      </Button>
    </div>
  )
}

function ResultView({
  result,
  analysis,
  settings,
  onRunAnalysis,
  onOpenSettings,
  onShowSample,
}: {
  result: RunResult
  analysis: AnalysisPhase
  settings: Settings
  onRunAnalysis: () => void
  onOpenSettings: () => void
  onShowSample: () => void
}) {
  const { transcript } = result
  const same = textsMatch(transcript.originalText, transcript.englishText)
  const supported = ['en', 'hi', 'ta'].includes(transcript.languageCode) || transcript.codeMix != null
  const englishSegments = segmentsOrWhole(transcript.englishSegments, transcript.englishText, transcript.durationSec)
  const originalSegments = segmentsOrWhole(
    transcript.originalSegments,
    transcript.originalText,
    transcript.durationSec,
  )
  const stem = result.fileName.replace(/\.[^.]+$/, '') || 'vaak'

  function saveTxt() {
    download(
      `${stem}-transcript.txt`,
      toTxt({
        fileName: result.fileName,
        engineLabel: result.engineLabel,
        languageName: transcript.languageName,
        languageHow: how(transcript),
        durationSec: transcript.durationSec,
        elapsedSec: result.elapsedMs / 1000,
        originalText: transcript.originalText,
        englishText: transcript.englishText,
        originalSegments,
        englishSegments,
        sameText: same,
      }),
    )
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-full bg-leaf/10 px-3 py-1 text-xs font-medium text-leaf-deep">{badge(transcript)}</span>
        <span className="text-xs text-soft">
          {result.fileName} · {formatClock(transcript.durationSec)} · {result.engineLabel} ·{' '}
          {(result.elapsedMs / 1000).toFixed(1)}s
        </span>
      </div>

      {transcript.codeMix === 'hinglish' ? (
        <p className="mt-3 text-sm text-soft">
          This sounds like Hindi mixed into English. The original line keeps that mix; the English line is the
          translation.
        </p>
      ) : null}
      {transcript.codeMix === 'tanglish' ? (
        <p className="mt-3 text-sm text-soft">
          This sounds like Tamil mixed into English. The original line keeps that mix; the English line is the
          translation.
        </p>
      ) : null}
      {!supported ? (
        <p className="mt-3 text-sm text-soft">
          Vaak is tuned for English, Hindi, and Tamil. Other languages are a best effort.
        </p>
      ) : null}

      <h2 className="mt-6 text-xs font-medium tracking-[0.16em] text-soft uppercase">English</h2>
      <p className="english-text mt-2 text-ink">{transcript.englishText || 'No words came back.'}</p>

      {same ? (
        <p className="mt-4 text-sm text-soft">Spoken in English, so the transcript is already the English text.</p>
      ) : (
        <div className="mt-6 rounded-2xl border border-line bg-paper/70 px-4 py-4">
          <h3 className="text-xs font-medium tracking-[0.16em] text-soft uppercase">
            Original · {transcript.languageName}
          </h3>
          <p className="transcript-text mt-2 text-ink">{transcript.originalText || 'No words came back.'}</p>
        </div>
      )}

      <div className="no-print mt-6 flex flex-wrap gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={() => void copy(transcript.englishText, 'English transcript copied')}
          disabled={!transcript.englishText}
        >
          <Copy className="h-3.5 w-3.5" />
          Copy English
        </Button>
        {same ? null : (
          <Button
            variant="outline"
            size="sm"
            onClick={() => void copy(transcript.originalText, 'Original transcript copied')}
            disabled={!transcript.originalText}
          >
            <Copy className="h-3.5 w-3.5" />
            Copy original
          </Button>
        )}
        <Button variant="outline" size="sm" onClick={saveTxt}>
          <Download className="h-3.5 w-3.5" />
          Download .txt
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => download(`${stem}-english.srt`, toSrt(englishSegments, transcript.durationSec))}
          disabled={englishSegments.length === 0}
        >
          English .srt
        </Button>
        {same ? null : (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => download(`${stem}-original.srt`, toSrt(originalSegments, transcript.durationSec))}
            disabled={originalSegments.length === 0}
          >
            Original .srt
          </Button>
        )}
      </div>

      {englishSegments.length > 0 ? (
        <details className="mt-6" open>
          <summary className="cursor-pointer text-sm text-soft">Timestamped segments</summary>
          <ol className="mt-3 space-y-2">
            {englishSegments.map((segment, index) => (
              <li key={`${segment.start}-${index}`} className="grid grid-cols-[5.5rem_1fr] gap-3 text-sm">
                <span className="text-soft tabular-nums">
                  {formatStamp(segment.start)}
                </span>
                <span>{segment.text}</span>
              </li>
            ))}
          </ol>
        </details>
      ) : null}
      <AnalysisBlock
        phase={analysis}
        settings={settings}
        englishText={transcript.englishText}
        originalText={transcript.originalText}
        sameText={same}
        languageName={transcript.languageName}
        fileName={result.fileName}
        onRun={onRunAnalysis}
        onOpenSettings={onOpenSettings}
        onShowSample={onShowSample}
      />
    </div>
  )
}

function SampleView({ onHide }: { onHide: () => void }) {
  const report = sampleReport(new Date())
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="rounded-full bg-mist px-3 py-1 text-xs font-medium text-ink">Sample · Hinglish tech sync</span>
        <Button className="no-print" size="sm" variant="ghost" onClick={onHide}>
          Close sample
        </Button>
      </div>
      <h2 className="mt-4 text-xs font-medium tracking-[0.16em] text-soft uppercase">English</h2>
      <p className="english-text mt-2 text-ink">{SAMPLE_TRANSCRIPT.englishText}</p>
      <div className="mt-4 rounded-2xl border border-line bg-paper/70 px-4 py-3">
        <h3 className="text-xs font-medium tracking-[0.16em] text-soft uppercase">Original · Hinglish</h3>
        <p className="transcript-text mt-2 text-sm text-ink">{SAMPLE_TRANSCRIPT.originalText}</p>
      </div>
      <AnalysisBlock
        phase={{ status: 'ready', report }}
        settings={{
          engine: 'browser',
          browserModel: 'small',
          openaiApiKey: '',
          groqApiKey: '',
          groqWhisper: 'whisper-large-v3',
          analysisProvider: 'groq',
          geminiApiKey: '',
          vocabulary: '',
        }}
        englishText={SAMPLE_TRANSCRIPT.englishText}
        originalText={SAMPLE_TRANSCRIPT.originalText}
        sameText={false}
        languageName="Hinglish"
        fileName={SAMPLE_TRANSCRIPT.fileName}
        onRun={() => undefined}
        onOpenSettings={() => undefined}
        onShowSample={() => undefined}
      />
    </div>
  )
}
