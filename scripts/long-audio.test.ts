import assert from 'node:assert/strict'
import { transcriptChunks } from '../src/lib/analysis.ts'
import {
  API_AUDIO_MAX_BYTES,
  PART_SECONDS,
  RateLimitError,
  retryDelayMs,
  uploadParts,
  wavPartsFromPcm,
  withPartRetry,
} from '../src/lib/parts.ts'
import { SAMPLE_RATE } from '../src/lib/text.ts'

const seconds = 60 * 60
const samples = seconds * SAMPLE_RATE
const pcm = new Float32Array(samples)
for (let i = 0; i < SAMPLE_RATE; i += 1) {
  pcm[i] = Math.sin((2 * Math.PI * 440 * i) / SAMPLE_RATE) * 0.2
}
for (let offset = SAMPLE_RATE; offset < pcm.length; offset += SAMPLE_RATE) {
  pcm.copyWithin(offset, 0, Math.min(SAMPLE_RATE, pcm.length - offset))
}

const parts = wavPartsFromPcm(pcm)
assert.equal(parts.length, 6, `expected 6 parts, got ${parts.length}`)
parts.forEach((part, index) => {
  assert.ok(part.blob.size < API_AUDIO_MAX_BYTES, `part ${index + 1} is ${part.blob.size} bytes`)
  assert.ok(part.blob.size > 1024, `part ${index + 1} looks empty`)
  assert.equal(part.blob.type, 'audio/wav')
  assert.equal(part.offsetSec, index * PART_SECONDS)
  assert.equal(part.filename, `part-${index + 1}.wav`)
})
assert.equal(parts[0]?.offsetSec, 0)
assert.equal(parts[5]?.offsetSec, 50 * 60)

const slices = Array.from({ length: 6 }, () => new Blob([new Uint8Array(2048)], { type: 'audio/webm' }))
const recorded = uploadParts(slices[0]!, 'recording.webm', null, slices, true)
assert.equal(recorded.length, 6)
assert.equal(recorded[2]?.offsetSec, 20 * 60)
assert.ok(recorded.every((part) => part.blob.size === 2048))

const small = new Blob([new Uint8Array(32)], { type: 'audio/mpeg' })
assert.equal(uploadParts(small, 'clip.mp3', pcm).length, 1)

let attempts = 0
const recovered = await withPartRetry(async () => {
  attempts += 1
  if (attempts === 1) throw new Error('part failed')
  return 'ok'
})
assert.equal(recovered, 'ok')
assert.equal(attempts, 2)

let limited = 0
const started = Date.now()
const afterLimit = await withPartRetry(async () => {
  limited += 1
  if (limited === 1) throw new RateLimitError(30)
  return 'sent'
})
assert.equal(afterLimit, 'sent')
assert.ok(Date.now() - started >= 25)
assert.equal(retryDelayMs(0, '2'), 2000)

await assert.rejects(
  () => withPartRetry(async () => {
    throw Object.assign(new Error('stopped'), { name: 'AbortError' })
  }),
  (error: unknown) => error instanceof Error && error.name === 'AbortError',
)

const sentence = 'Priya ships the index today. '
const longText = sentence.repeat(Math.ceil(15_000 / sentence.length))
const chunks = transcriptChunks(longText)
assert.ok(chunks.length >= 2)
const rebuilt = chunks.join(' ').replace(/\s+/g, ' ').trim()
assert.equal(rebuilt, longText.trim())
assert.ok(chunks.every((chunk) => chunk.length <= 12_000))

console.log('long audio tests passed')
console.log(
  '60-min wav parts:',
  parts.map((part) => `${part.offsetSec}s ${Math.round(part.blob.size / (1024 * 1024))}MB`).join(', '),
)
