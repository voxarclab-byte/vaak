import assert from 'node:assert/strict'
import { decryptBackup, encryptBackup } from '../src/lib/backup.ts'
import { assignFromTurns, speakerIdsFromSegments } from '../src/lib/diarize.ts'
import { actionChecklist } from '../src/lib/meeting-export.ts'
import { fixtureMeetings } from '../src/lib/fixture.ts'
import { vocabularyHint, vocabularyTerms } from '../src/lib/vocab.ts'
import { DEFAULT_SETTINGS } from '../src/lib/storage.ts'

const terms = vocabularyTerms({ ...DEFAULT_SETTINGS, vocabulary: 'Priya, LoRA\npgvector' })
assert.deepEqual(terms, ['Priya', 'LoRA', 'pgvector'])
assert.match(vocabularyHint({ ...DEFAULT_SETTINGS, vocabulary: 'Priya' }), /Priya/)
assert.equal(vocabularyHint(DEFAULT_SETTINGS), '')

const segments = [
  { start: 0, end: 2, text: 'Hello there.' },
  { start: 3, end: 5, text: 'Second voice.' },
]
const ids = assignFromTurns(segments, [
  { start: 0, end: 2.2, speaker: 'speaker-1' },
  { start: 2.5, end: 6, speaker: 'Speaker 2' },
])
assert.deepEqual(ids, ['speaker-1', 'speaker-2'])
assert.equal(
  speakerIdsFromSegments([
    { start: 0, end: 1, text: 'A', speaker: 'speaker-3' },
    { start: 1, end: 2, text: 'B' },
  ])?.[0],
  'speaker-3',
)

const rag = fixtureMeetings()[0]
assert.ok(rag)
const checklist = actionChecklist(rag, 'en')
assert.match(checklist, /^- \[ \] /m)
assert.match(checklist, /Priya/)

const secret = JSON.stringify({ version: 1, meetings: [{ id: 'sample-rag-sync', title: 'RAG launch sync' }] })
const blob = await encryptBackup(secret, 'correct horse')
const opened = await decryptBackup(blob, 'correct horse')
assert.equal(opened, secret)
await assert.rejects(() => decryptBackup(blob, 'wrong'), /passphrase/)

const bytes = new Uint8Array(await blob.arrayBuffer())
assert.equal(new TextDecoder().decode(bytes.slice(0, 5)), 'VAAK1')

console.log('release tests passed')
