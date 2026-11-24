import { Mic, Search, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { chatWithModel } from '../lib/ai-extras.ts'
import { hasAnalysisKey } from '../lib/analysis.ts'
import { askMeetings, type Citation } from '../lib/chat.ts'
import { foldersOf, searchMeetings, snippet, type Meeting } from '../lib/meetings.ts'
import { isIosApp } from '../lib/platform.ts'
import { formatClock, formatStamp } from '../lib/text.ts'
import type { Settings } from '../lib/types.ts'
import { Button } from './ui/button.tsx'
import { Input } from './ui/input.tsx'

export function LibraryView({
  meetings,
  settings,
  onOpen,
  onRename,
  onDelete,
  onRecord,
  onExportBackup,
  onImportBackup,
  loading = false,
}: {
  meetings: Meeting[]
  loading?: boolean
  settings: Settings
  onOpen: (id: string) => void
  onRename: (meeting: Meeting, title: string) => void
  onDelete: (id: string) => void
  onRecord: () => void
  onExportBackup: () => void
  onImportBackup: (file: File) => void
}) {
  const ios = isIosApp()
  const [query, setQuery] = useState('')
  const [folder, setFolder] = useState<string | null>(null)
  const [pendingDelete, setPendingDelete] = useState<string | null>(null)
  const [question, setQuestion] = useState('')
  const [answer, setAnswer] = useState('')
  const [citations, setCitations] = useState<Citation[]>([])
  const folders = foldersOf(meetings)
  const shown = searchMeetings(meetings, query, folder)

  async function askAll() {
    const text = question.trim()
    if (!text) return
    const local = askMeetings(
      text,
      meetings.map((meeting) => ({ id: meeting.id, title: meeting.title, segments: meeting.englishSegments })),
    )
    let spoken = local.answer
    if (hasAnalysisKey(settings) && local.citations.length > 0) {
      try {
        spoken = await chatWithModel(settings, text, local.citations)
      } catch {
        spoken = local.answer
      }
    }
    setAnswer(spoken)
    setCitations(local.citations)
    if (local.citations.length === 0) toast('Nothing in the saved transcripts matches that.')
  }

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-4">
      <div className="flex items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-soft" />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search titles, tags, and transcripts"
            aria-label="Search meetings"
            className="pl-9"
          />
        </div>
        <Button variant="clay" onClick={onRecord} className="shrink-0" aria-label="Record">
          <Mic className="h-4 w-4" />
          Record
        </Button>
      </div>
      <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
        <FolderChip label="All" selected={folder === null} onClick={() => setFolder(null)} />
        {folders.map((name) => (
          <FolderChip key={name} label={name} selected={folder === name} onClick={() => setFolder(name)} />
        ))}
      </div>
      <form
        className="mt-4 flex flex-col gap-2 sm:flex-row"
        onSubmit={(event) => {
          event.preventDefault()
          void askAll()
        }}
      >
        <Input value={question} onChange={(event) => setQuestion(event.target.value)} placeholder="Ask your meetings" aria-label="Ask your meetings" />
        <Button type="submit" variant="clay" className="shrink-0">
          Ask
        </Button>
      </form>
      {answer ? (
        <div className="mt-3 rounded-2xl border border-line bg-card p-3 text-sm text-ink">
          <p>{answer}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {citations.map((citation) => (
              <button
                key={`${citation.meetingId}-${citation.start}`}
                type="button"
                className="rounded-full border border-clay/40 px-2 py-0.5 text-xs text-clay"
                onClick={() => onOpen(citation.meetingId)}
              >
                {citation.title} · {formatStamp(citation.start)}
              </button>
            ))}
          </div>
        </div>
      ) : null}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={onExportBackup}>
          Encrypted backup
        </Button>
        <label className="inline-flex h-9 cursor-pointer items-center rounded-full border border-line bg-card px-3 text-[13px] text-ink">
          Import backup
          <input
            className="sr-only"
            type="file"
            accept=".vaak,application/octet-stream"
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file) onImportBackup(file)
            }}
          />
        </label>
      </div>
      {shown.length === 0 && loading ? null : shown.length === 0 ? (
        <div className="mt-8 rounded-3xl border border-dashed border-line px-5 py-10 text-center">
          <p className="font-serif text-2xl text-ink">No meetings yet</p>
          <p className="mx-auto mt-2 max-w-sm text-sm text-soft">
            {ios
              ? 'Record up to 60 minutes or import audio. Notes, the transcript, and the tech briefing stay on this iPhone.'
              : 'Record up to 60 minutes or upload audio. Notes, the transcript, and the tech briefing stay in this browser.'}
          </p>
          <Button className="mt-4" variant="clay" onClick={onRecord}>
            Start a meeting
          </Button>
        </div>
      ) : (
        <ul className="mt-4 space-y-3">
          {shown.map((meeting) => (
            <li key={meeting.id} className="rounded-3xl border border-line bg-card p-4">
              <button type="button" className="w-full text-left" aria-label={meeting.title} onClick={() => onOpen(meeting.id)}>
                <span className="flex items-baseline justify-between gap-3">
                  <span className="font-serif text-xl leading-tight text-ink">{meeting.title}</span>
                  <span className="shrink-0 text-xs text-soft">{formatClock(meeting.durationSec)}</span>
                </span>
                <span className="mt-1 block text-xs text-soft">
                  {new Date(meeting.createdAt).toLocaleString()} · {meeting.languageName}
                  {meeting.sample ? ' · Sample' : ''}
                </span>
                <span className="mt-2 block text-sm leading-snug text-soft">{snippet(meeting)}</span>
              </button>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-mist px-2 py-0.5 text-xs text-soft">{meeting.folder}</span>
                {meeting.tags.map((tag) => (
                  <span key={tag} className="rounded-full border border-clay/40 px-2 py-0.5 text-xs text-clay">
                    {tag}
                  </span>
                ))}
                <label className="ml-auto text-xs text-soft">
                  <span className="sr-only">Rename {meeting.title}</span>
                  <input
                    defaultValue={meeting.title}
                    key={meeting.title}
                    className="w-36 rounded-lg border border-line bg-paper px-2 py-1 text-xs text-ink"
                    onBlur={(event) => {
                      const next = event.target.value.trim()
                      if (next && next !== meeting.title) onRename(meeting, next)
                    }}
                  />
                </label>
                {pendingDelete === meeting.id ? (
                  <Button size="sm" variant="clay" onClick={() => onDelete(meeting.id)}>
                    Confirm delete
                  </Button>
                ) : (
                  <Button size="sm" variant="ghost" aria-label={`Delete ${meeting.title}`} onClick={() => setPendingDelete(meeting.id)}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function FolderChip({ label, selected, onClick }: { label: string; selected: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`shrink-0 rounded-full border px-3 py-1 text-xs ${selected ? 'border-clay bg-clay text-white' : 'border-line text-soft'}`}
    >
      {label}
    </button>
  )
}
