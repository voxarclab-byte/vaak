import { Mic, Search, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { foldersOf, searchMeetings, snippet, type Meeting } from '../lib/meetings.ts'
import { formatClock } from '../lib/text.ts'
import { Button } from './ui/button.tsx'
import { Input } from './ui/input.tsx'

export function LibraryView({
  meetings,
  onOpen,
  onRename,
  onDelete,
  onRecord,
}: {
  meetings: Meeting[]
  onOpen: (id: string) => void
  onRename: (meeting: Meeting, title: string) => void
  onDelete: (id: string) => void
  onRecord: () => void
}) {
  const [query, setQuery] = useState('')
  const [folder, setFolder] = useState<string | null>(null)
  const [pendingDelete, setPendingDelete] = useState<string | null>(null)
  const folders = foldersOf(meetings)
  const shown = searchMeetings(meetings, query, folder)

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
        <Button variant="clay" onClick={onRecord} className="shrink-0">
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
      {shown.length === 0 ? (
        <div className="mt-8 rounded-3xl border border-dashed border-line px-5 py-10 text-center">
          <p className="font-serif text-2xl text-ink">No meetings yet</p>
          <p className="mx-auto mt-2 max-w-sm text-sm text-soft">
            Record up to 60 minutes or upload audio. Notes, the transcript, and the tech briefing stay in this browser.
          </p>
          <Button className="mt-4" variant="clay" onClick={onRecord}>
            Start a meeting
          </Button>
        </div>
      ) : (
        <ul className="mt-4 space-y-3">
          {shown.map((meeting) => (
            <li key={meeting.id} className="rounded-3xl border border-line bg-card p-4">
              <button type="button" className="w-full text-left" onClick={() => onOpen(meeting.id)}>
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
