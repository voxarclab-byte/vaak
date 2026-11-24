import { ArrowLeft, Bookmark, Highlighter, Share } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { chatWithModel, labelSpeakersWithModel, translateMeetingPack } from '../lib/ai-extras.ts'
import { analyzeTranscript, hasAnalysisKey } from '../lib/analysis.ts'
import { askMeetings } from '../lib/chat.ts'
import { buildOtterNotes } from '../lib/otter.ts'
import { actionChecklist, downloadBlob, meetingBody, meetingDocx, meetingSrt, shareText, summaryMailto } from '../lib/meeting-export.ts'
import { exportIosDocument } from '../lib/native-ios.ts'
import { isIosApp } from '../lib/platform.ts'
import {
  displayNotes,
  displaySegments,
  displayTerms,
  editSegment,
  englishPack,
  type Meeting,
  type ViewLanguage,
} from '../lib/meetings.ts'
import { renameSpeaker, speakerName, speakersFromIds } from '../lib/speakers.ts'
import { PART_SECONDS } from '../lib/parts.ts'
import { formatStamp } from '../lib/text.ts'
import type { Settings } from '../lib/types.ts'
import { Button } from './ui/button.tsx'
import { Input } from './ui/input.tsx'

const VIEWS: Array<{ id: ViewLanguage; label: string }> = [
  { id: 'en', label: 'English' },
  { id: 'hi', label: 'हिन्दी' },
  { id: 'ta', label: 'தமிழ்' },
  { id: 'original', label: 'Original' },
]

export function MeetingView({
  meeting,
  library,
  audioUrls,
  settings,
  onChange,
  onBack,
  onOpenSettings,
}: {
  meeting: Meeting
  library: Meeting[]
  audioUrls: string[]
  settings: Settings
  onChange: (meeting: Meeting) => void
  onBack: () => void
  onOpenSettings: () => void
}) {
  const audioRef = useRef<HTMLAudioElement>(null)
  const pendingSeek = useRef<number | null>(null)
  const [partIndex, setPartIndex] = useState(0)
  const [partDurations, setPartDurations] = useState<number[]>([])
  const [time, setTime] = useState(0)
  const [tab, setTab] = useState<'transcript' | 'notes' | 'ask'>('transcript')
  const [view, setView] = useState<ViewLanguage>('en')
  const [editing, setEditing] = useState<number | null>(null)
  const [draft, setDraft] = useState('')
  const [question, setQuestion] = useState('')
  const [across, setAcross] = useState(false)
  const [busy, setBusy] = useState('')
  const lineRefs = useRef<Array<HTMLLIElement | null>>([])

  const segments = displaySegments(meeting, view)
  const notes = displayNotes(meeting, view)
  const terms = displayTerms(meeting, view)
  const active = activeIndex(segments, time)
  const missingTranslation = (view === 'hi' || view === 'ta') && !meeting.translations[view]

  useEffect(() => {
    const node = lineRefs.current[active]
    node?.scrollIntoView({ block: 'nearest' })
  }, [active, tab])

  function partOffset(index: number): number {
    if (partDurations.length === audioUrls.length && partDurations.every((value) => value > 0)) {
      return partDurations.slice(0, index).reduce((sum, value) => sum + value, 0)
    }
    return index * PART_SECONDS
  }

  function seek(start: number) {
    const audio = audioRef.current
    if (!audio || audioUrls.length === 0) return
    let index = 0
    if (audioUrls.length > 1) {
      index = audioUrls.findIndex((_, part) => start < partOffset(part) + (partDurations[part] || PART_SECONDS))
      if (index < 0) index = audioUrls.length - 1
    }
    const local = Math.max(0, start - partOffset(index))
    if (index !== partIndex) {
      pendingSeek.current = local
      setPartIndex(index)
      return
    }
    audio.currentTime = local
    void audio.play().catch(() => undefined)
  }

  async function chooseView(next: ViewLanguage) {
    setView(next)
    if (next !== 'hi' && next !== 'ta') return
    if (meeting.translations[next] || !hasAnalysisKey(settings)) return
    setBusy(`Translating into ${next === 'hi' ? 'Hindi' : 'Tamil'}…`)
    try {
      const pack = await translateMeetingPack(settings, englishPack(meeting), next)
      onChange({ ...meeting, translations: { ...meeting.translations, [next]: pack } })
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Translation failed.')
    } finally {
      setBusy('')
    }
  }

  async function relabel() {
    if (!hasAnalysisKey(settings)) {
      toast('Speaker labels stay approximate. Add a key to ask the model.')
      return
    }
    setBusy('Labeling turns…')
    try {
      const ids = await labelSpeakersWithModel(settings, meeting.englishSegments)
      onChange({ ...meeting, speakerIds: ids, speakers: speakersFromIds(ids) })
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not label speakers.')
    } finally {
      setBusy('')
    }
  }

  async function ask() {
    const text = question.trim()
    if (!text) return
    const sources = (across ? library : [meeting]).map((item) => ({
      id: item.id,
      title: item.title,
      segments: item.englishSegments,
    }))
    const local = askMeetings(text, sources)
    let answer = local.answer
    if (hasAnalysisKey(settings) && local.citations.length > 0) {
      try {
        answer = await chatWithModel(settings, text, local.citations)
      } catch {
        answer = local.answer
      }
    }
    onChange({
      ...meeting,
      chat: [
        ...meeting.chat,
        { id: crypto.randomUUID(), role: 'user', text, citations: [] },
        { id: crypto.randomUUID(), role: 'assistant', text: answer, citations: local.citations },
      ],
    })
    setQuestion('')
  }

  const body = meetingBody(meeting, view)
  const ios = isIosApp()

  async function saveText(format: 'txt' | 'md' | 'pdf' | 'srt', filename: string, text: string, mime: string) {
    if (ios) {
      try {
        // Closing the share sheet without picking anything is not an error.
        if (await exportIosDocument(filename, text, format, { title: meeting.title })) toast.success('Shared')
      } catch (error) {
        toast.error(error instanceof Error ? error.message : 'Vaak could not open the share sheet.')
      }
      return
    }
    downloadBlob(filename, new Blob([text], { type: mime }))
  }

  async function shareIosBlob(format: 'docx', filename: string, blob: Blob) {
    try {
      if (await exportIosDocument(filename, '', format, { title: meeting.title, blob })) toast.success('Shared')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Vaak could not open the share sheet.')
    }
  }

  return (
    <article className="print-root mx-auto w-full max-w-3xl px-4 py-4">
      <div className="no-print flex items-center gap-2">
        <Button variant="ghost" size="icon" aria-label="Back to meetings" onClick={onBack}>
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <input
          value={meeting.title}
          aria-label="Meeting title"
          onChange={(event) => onChange({ ...meeting, title: event.target.value })}
          className="min-w-0 flex-1 bg-transparent font-serif text-2xl text-ink outline-none"
        />
      </div>
      <p className="mt-1 text-xs text-soft">
        {new Date(meeting.createdAt).toLocaleString()} · {meeting.languageName} · {meeting.engineLabel}
        {meeting.sample ? ' · Sample' : ''}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Input
          aria-label="Folder"
          value={meeting.folder}
          onChange={(event) => onChange({ ...meeting, folder: event.target.value || 'Inbox' })}
          className="h-9 max-w-[9rem]"
        />
        <Input
          aria-label="Tags"
          value={meeting.tags.join(', ')}
          placeholder="Tags"
          onChange={(event) =>
            onChange({
              ...meeting,
              tags: event.target.value
                .split(',')
                .map((tag) => tag.trim())
                .filter(Boolean),
            })
          }
          className="h-9 min-w-0 flex-1"
        />
      </div>

      {audioUrls.length > 0 ? (
        <audio
          ref={audioRef}
          key={audioUrls[partIndex]}
          className="no-print mt-4 w-full"
          controls
          src={audioUrls[partIndex]}
          preload="metadata"
          onLoadedMetadata={(event) => {
            const duration = event.currentTarget.duration
            if (Number.isFinite(duration)) {
              setPartDurations((current) => {
                const next = current.slice()
                next[partIndex] = duration
                return next
              })
            }
            if (pendingSeek.current != null) {
              event.currentTarget.currentTime = pendingSeek.current
              pendingSeek.current = null
              void event.currentTarget.play().catch(() => undefined)
            }
          }}
          onTimeUpdate={(event) => setTime(partOffset(partIndex) + event.currentTarget.currentTime)}
          onEnded={() => {
            if (partIndex < audioUrls.length - 1) setPartIndex(partIndex + 1)
          }}
        />
      ) : (
        <p className="no-print mt-4 text-sm text-soft">No audio stored for this meeting.</p>
      )}
      {audioUrls.length > 1 ? (
        <p className="no-print mt-1 text-xs text-soft">
          Playback part {partIndex + 1} of {audioUrls.length}
        </p>
      ) : null}
      {meeting.bookmarks.length > 0 ? (
        <div className="no-print mt-2 flex gap-2 overflow-x-auto">
          {meeting.bookmarks.map((mark) => (
            <button
              key={mark.id}
              type="button"
              className="shrink-0 rounded-full border border-clay/50 px-2 py-1 text-xs text-clay"
              onClick={() => seek(mark.timeSec)}
            >
              <Bookmark className="mr-1 inline h-3 w-3" />
              {mark.label} {formatStamp(mark.timeSec)}
            </button>
          ))}
        </div>
      ) : null}

      <div className="no-print mt-4 flex gap-1 overflow-x-auto rounded-2xl bg-mist p-1">
        {VIEWS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => void chooseView(item.id)}
            className={`shrink-0 rounded-xl px-3 py-1.5 text-sm ${view === item.id ? 'bg-clay text-white' : 'text-soft'}`}
          >
            {item.label}
          </button>
        ))}
      </div>
      {missingTranslation ? (
        <p className="mt-2 text-xs text-soft">
          {hasAnalysisKey(settings)
            ? busy || 'Translating…'
            : 'This sample includes Hindi and Tamil. Your own meetings translate when a key is saved.'}{' '}
          <button type="button" className="underline" onClick={onOpenSettings}>
            Settings
          </button>
        </p>
      ) : null}
      {busy ? <p className="mt-2 text-xs text-clay">{busy}</p> : null}

      <div className="no-print mt-4 flex gap-2">
        {(
          [
            ['transcript', 'Transcript'],
            ['notes', 'Notes'],
            ['ask', 'Ask'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`rounded-full px-3 py-1 text-sm ${tab === id ? 'bg-ink text-paper' : 'text-soft'}`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'transcript' ? (
        <section className="mt-4">
          <p className="text-xs text-soft">
            {meeting.speakerSource === 'provider'
              ? 'Speakers come from the audio model. Rename anyone who was guessed wrong.'
              : 'Speaker names are approximate. They follow pauses, or a text-only guess, not separate voices.'}
          </p>
          <Button className="no-print mt-2" size="sm" variant="outline" onClick={() => void relabel()}>
            Relabel turns
          </Button>
          <ol className="mt-3 space-y-2">
            {segments.map((segment, index) => {
              const speakerId = meeting.speakerIds[index] ?? 'speaker-1'
              const highlighted = meeting.highlights.find((item) => item.segmentIndex === index)
              const current = index === active
              return (
                <li
                  key={`${segment.start}-${index}`}
                  ref={(node) => {
                    lineRefs.current[index] = node
                  }}
                  className={`rounded-2xl border px-3 py-2 ${current ? 'border-clay bg-clay/10' : 'border-line bg-card'}`}
                >
                  <div className="flex items-center gap-2 text-xs text-soft">
                    <button type="button" className="text-clay" onClick={() => seek(segment.start)}>
                      {formatStamp(segment.start)}
                    </button>
                    <input
                      aria-label={`Speaker name ${index + 1}`}
                      value={speakerName(meeting.speakers, speakerId)}
                      onChange={(event) => onChange({ ...meeting, speakers: renameSpeaker(meeting.speakers, speakerId, event.target.value) })}
                      className="w-28 bg-transparent text-ink outline-none"
                    />
                    <button
                      type="button"
                      className="no-print text-xs text-soft"
                      onClick={() => {
                        setEditing(index)
                        setDraft(segment.text)
                      }}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className={`no-print ml-auto ${highlighted ? 'text-clay' : 'text-soft'}`}
                      aria-label="Highlight line"
                      onClick={() => {
                        const highlights = highlighted
                          ? meeting.highlights.filter((item) => item.id !== highlighted.id)
                          : [...meeting.highlights, { id: crypto.randomUUID(), segmentIndex: index, note: '' }]
                        onChange({ ...meeting, highlights })
                      }}
                    >
                      <Highlighter className="h-4 w-4" />
                    </button>
                  </div>
                  {editing === index ? (
                    <textarea
                      value={draft}
                      onChange={(event) => setDraft(event.target.value)}
                      onBlur={() => {
                        onChange(editSegment(meeting, view, index, draft))
                        setEditing(null)
                      }}
                      className="mt-1 w-full rounded-xl border border-line bg-paper p-2 text-sm text-ink"
                    />
                  ) : (
                    <button
                      type="button"
                      className="mt-1 block w-full text-left text-sm leading-relaxed text-ink"
                      onClick={() => seek(segment.start)}
                      onDoubleClick={() => {
                        setEditing(index)
                        setDraft(segment.text)
                      }}
                    >
                      {segment.text}
                    </button>
                  )}
                  {highlighted ? (
                    <input
                      value={highlighted.note}
                      placeholder="Comment"
                      aria-label="Highlight comment"
                      onChange={(event) =>
                        onChange({
                          ...meeting,
                          highlights: meeting.highlights.map((item) =>
                            item.id === highlighted.id ? { ...item, note: event.target.value } : item,
                          ),
                        })
                      }
                      className="mt-2 w-full bg-transparent text-xs text-soft outline-none"
                    />
                  ) : null}
                </li>
              )
            })}
          </ol>
        </section>
      ) : null}

      {tab === 'notes' ? (
        <section className="mt-4 space-y-5">
          <div className="no-print">
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              if (!hasAnalysisKey(settings)) {
                toast('Add a key in Settings to regenerate the notes.')
                onOpenSettings()
                return
              }
              setBusy('Updating the notes from the edited transcript…')
              void analyzeTranscript({
                englishText: meeting.englishText,
                settings,
                meetingDate: new Date(meeting.createdAt),
              })
                .then((report) => {
                  onChange({ ...meeting, expert: { ...report, sample: false }, notes: buildOtterNotes(report, meeting.englishSegments) })
                  toast.success('Notes updated')
                })
                .catch((error: unknown) => toast.error(error instanceof Error ? error.message : 'The notes could not be updated.'))
                .finally(() => setBusy(''))
            }}
          >
            Regenerate notes
          </Button>
        </div>
          <Block title="Summary" items={notes.summary} />
          <div>
            <h2 className="text-xs font-medium tracking-[0.16em] text-soft uppercase">Outline</h2>
            <ul className="mt-2 space-y-2">
              {notes.outline.map((item) => (
                <li key={`${item.start}-${item.heading}`}>
                  <button type="button" className="text-left" onClick={() => seek(item.start)}>
                    <span className="text-xs text-clay">{formatStamp(item.start)}</span>
                    <span className="mt-0.5 block text-sm text-ink">{item.heading}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h2 className="text-xs font-medium tracking-[0.16em] text-soft uppercase">Action items</h2>
            {notes.actions.length === 0 ? (
              <p className="mt-2 text-sm text-soft">No action items yet.</p>
            ) : (
              <ul className="mt-2 space-y-2 text-sm text-ink">
                {notes.actions.map((item) => (
                  <li key={item.task}>
                    {item.task} <span className="text-soft">— {item.owner}. {item.deadline}.</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <Block title="Key questions" items={notes.questions} />
          <div>
            <h2 className="text-xs font-medium tracking-[0.16em] text-soft uppercase">Tech explained</h2>
            {terms.length === 0 ? (
              <p className="mt-2 text-sm text-soft">
                {hasAnalysisKey(settings) ? 'The tech table appears with the briefing.' : 'Add a key in Settings for the tech table and the rating.'}
              </p>
            ) : (
              <div className="mt-2 space-y-3">
                {terms.map((term) => (
                  <div key={term.term} className="rounded-2xl border border-line bg-card p-3">
                    <p className="text-sm font-medium text-ink">{term.term}</p>
                    <p className="mt-1 text-sm text-soft">{term.plainMeaning}</p>
                    <p className="mt-1 text-sm text-ink">{term.whyItMatters}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
          {meeting.expert ? (
            <div className="rounded-2xl border border-clay/40 bg-card p-4">
              <p className="font-serif text-3xl text-clay">{meeting.expert.rating}/10</p>
              <p className="mt-1 text-sm text-ink">{view === 'hi' || view === 'ta' ? meeting.translations[view]?.ratingJustification || meeting.expert.ratingJustification : meeting.expert.ratingJustification}</p>
              <ul className="mt-3 space-y-1 text-sm text-soft">
                {(view === 'hi' || view === 'ta' ? meeting.translations[view]?.improvements || meeting.expert.improvements : meeting.expert.improvements).map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </section>
      ) : null}

      {tab === 'ask' ? (
        <section className="no-print mt-4">
          <label className="flex items-center gap-2 text-xs text-soft">
            <input type="checkbox" checked={across} onChange={(event) => setAcross(event.target.checked)} />
            Search all meetings
          </label>
          <div className="mt-3 space-y-3">
            {meeting.chat.map((turn) => (
              <div key={turn.id} className={`rounded-2xl px-3 py-2 text-sm ${turn.role === 'user' ? 'bg-mist text-ink' : 'border border-line bg-card text-ink'}`}>
                <p>{turn.text}</p>
                {turn.citations.length > 0 ? (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {turn.citations.map((citation) => (
                      <button
                        key={`${citation.meetingId}-${citation.start}`}
                        type="button"
                        className="rounded-full border border-clay/40 px-2 py-0.5 text-xs text-clay"
                        onClick={() => {
                          if (citation.meetingId === meeting.id) seek(citation.start)
                        }}
                      >
                        {citation.title} · {formatStamp(citation.start)}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
          <form
            className="mt-3 flex gap-2"
            onSubmit={(event) => {
              event.preventDefault()
              void ask()
            }}
          >
            <Input value={question} onChange={(event) => setQuestion(event.target.value)} placeholder="Ask about this meeting" aria-label="Question" />
            <Button type="submit" variant="clay">
              Ask
            </Button>
          </form>
          <p className="mt-2 text-xs text-soft">Answers quote the transcript. A key lets the model phrase them. Citations stay tied to timestamps.</p>
        </section>
      ) : null}

      <div className="no-print mt-6 flex flex-wrap gap-2">
        <Button size="sm" variant="outline" aria-label="Export TXT" onClick={() => void saveText('txt', `${meeting.title}.txt`, body, 'text/plain')}>
          TXT
        </Button>
        <Button size="sm" variant="outline" aria-label="Export Markdown" onClick={() => void saveText('md', `${meeting.title}.md`, body, 'text/markdown')}>
          Markdown
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            if (ios) void shareIosBlob('docx', `${meeting.title}.docx`, meetingDocx(meeting, view))
            else downloadBlob(`${meeting.title}.docx`, meetingDocx(meeting, view))
          }}
        >
          DOCX
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            if (ios) void saveText('srt', `${meeting.title}.srt`, meetingSrt(meeting, view), 'application/x-subrip')
            else downloadBlob(`${meeting.title}.srt`, new Blob([meetingSrt(meeting, view)], { type: 'application/x-subrip' }))
          }}
        >
          SRT
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            if (ios) void saveText('md', `${meeting.title} actions.md`, actionChecklist(meeting, view), 'text/markdown')
            else downloadBlob(`${meeting.title}-actions.md`, new Blob([actionChecklist(meeting, view)], { type: 'text/markdown' }))
          }}
        >
          Checklist
        </Button>
        <a className="inline-flex h-9 items-center rounded-full border border-line bg-card px-3 text-[13px] text-ink" href={summaryMailto(meeting, view)}>
          Email
        </a>
        <Button
          size="sm"
          variant="outline"
          aria-label="Export PDF"
          onClick={() => {
            if (ios) void saveText('pdf', `${meeting.title}.pdf`, body, 'application/pdf')
            else window.print()
          }}
        >
          PDF
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            void navigator.clipboard.writeText(body).then(() => toast.success('Copied'))
          }}
        >
          Copy
        </Button>
        <Button
          size="sm"
          variant="clay"
          aria-label="Share"
          onClick={() => {
            if (ios) {
              void saveText('md', `${meeting.title}.md`, body, 'text/markdown')
              return
            }
            void shareText(meeting.title, body)
              .then((mode) => toast.success(mode === 'shared' ? 'Shared' : 'Copied'))
              .catch(() => toast.error('Share was cancelled.'))
          }}
        >
          <Share className="h-4 w-4" />
          Share
        </Button>
      </div>
    </article>
  )
}

function Block({ title, items }: { title: string; items: string[] }) {
  return (
    <div>
      <h2 className="text-xs font-medium tracking-[0.16em] text-soft uppercase">{title}</h2>
      {items.length === 0 ? (
        <p className="mt-2 text-sm text-soft">Nothing here yet.</p>
      ) : (
        <ul className="mt-2 space-y-1 text-sm text-ink">
          {items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      )}
    </div>
  )
}

function activeIndex(segments: { start: number }[], time: number): number {
  let index = 0
  segments.forEach((segment, i) => {
    if (segment.start <= time + 0.15) index = i
  })
  return index
}
