import { encodeWav } from './wav.ts'
import { SAMPLE_RATE } from './text.ts'

/** Groq and OpenAI reject a single audio upload above 25 MB. */
export const API_AUDIO_MAX_BYTES = 25 * 1024 * 1024
/** ~10 minutes of 16 kHz mono 16-bit PCM stays near 19 MB, under the cap. */
export const PART_SECONDS = 10 * 60
export const WHISPER_WINDOW_SECONDS = 30

export type AudioPart = {
  blob: Blob
  filename: string
  offsetSec: number
}

export function chunkSampleRanges(sampleCount: number, maxSamples: number): Array<[number, number]> {
  if (sampleCount <= 0) return []
  const step = Math.max(1, Math.floor(maxSamples))
  const ranges: Array<[number, number]> = []
  for (let start = 0; start < sampleCount; start += step) {
    ranges.push([start, Math.min(sampleCount, start + step)])
  }
  return ranges
}

export function samplesPerApiPart(partSeconds = PART_SECONDS): number {
  const byTime = partSeconds * SAMPLE_RATE
  const byBytes = Math.floor((API_AUDIO_MAX_BYTES - 1024) / 2)
  return Math.max(SAMPLE_RATE, Math.min(byTime, byBytes))
}

export function wavPartsFromPcm(pcm: Float32Array): AudioPart[] {
  const ranges = chunkSampleRanges(pcm.length, samplesPerApiPart())
  return ranges.map(([start, end], index) => ({
    blob: encodeWav(pcm.subarray(start, end), SAMPLE_RATE),
    filename: `part-${index + 1}.wav`,
    offsetSec: start / SAMPLE_RATE,
  }))
}

/** Group compressed recorder slices so each part stays under the API cap and near 10 minutes. */
export function groupBlobs(slices: Blob[], maxBytes: number, maxSlices: number): Blob[] {
  const groups: Blob[][] = []
  let current: Blob[] = []
  let size = 0
  const flush = () => {
    if (current.length === 0) return
    groups.push(current)
    current = []
    size = 0
  }
  for (const slice of slices) {
    const tooBig = size > 0 && size + slice.size > maxBytes
    const tooLong = current.length >= maxSlices
    if (tooBig || tooLong) flush()
    current.push(slice)
    size += slice.size
  }
  flush()
  return groups.map((group) => new Blob(group, { type: group[0]?.type || 'audio/webm' }))
}

export function uploadParts(
  file: Blob,
  filename: string,
  pcm: Float32Array | null,
  slices?: Blob[],
  completeParts = false,
): AudioPart[] {
  if (completeParts && slices && slices.length > 0) {
    return slices.map((blob, index) => {
      if (blob.size > API_AUDIO_MAX_BYTES) {
        throw new Error(`Part ${index + 1} is over 25 MB. Record again, or upload a compressed file.`)
      }
      return {
        blob,
        filename: slices.length === 1 ? filename : `part-${index + 1}.${extensionFor(blob, filename)}`,
        offsetSec: index * PART_SECONDS,
      }
    })
  }
  const compressed = slices && slices.length > 1 ? groupBlobs(slices, API_AUDIO_MAX_BYTES - 256 * 1024, 60) : null
  if (compressed && compressed.length > 1) {
    return compressed.map((blob, index) => ({
      blob,
      filename: `part-${index + 1}.${extensionFor(blob, filename)}`,
      offsetSec: index * PART_SECONDS,
    }))
  }
  if (file.size > 0 && file.size <= API_AUDIO_MAX_BYTES && (!compressed || compressed.length <= 1)) {
    return [{ blob: file, filename, offsetSec: 0 }]
  }
  if (!pcm) {
    throw new Error('This file is over 25 MB and could not be split. Export a smaller clip.')
  }
  return wavPartsFromPcm(pcm)
}

export function retryDelayMs(attempt: number, retryAfterHeader: string | null): number {
  const header = retryAfterHeader ? Number(retryAfterHeader) : NaN
  if (Number.isFinite(header) && header > 0) return Math.min(header * 1000, 60_000)
  return Math.min(1000 * 2 ** attempt, 30_000)
}

export class RateLimitError extends Error {
  retryAfterMs: number
  constructor(retryAfterMs: number) {
    super('The speech service is busy. Waiting and retrying.')
    this.name = 'RateLimitError'
    this.retryAfterMs = retryAfterMs
  }
}

export async function withPartRetry<T>(
  run: () => Promise<T>,
  onWait?: (ms: number, reason: 'rate-limit' | 'retry') => void,
): Promise<T> {
  let rateWaits = 0
  let retried = false
  for (;;) {
    try {
      return await run()
    } catch (error) {
      if (isAbortError(error)) throw error
      if (error instanceof RateLimitError && rateWaits < 5) {
        const ms = Math.min(error.retryAfterMs * 2 ** rateWaits, 60_000)
        onWait?.(ms, 'rate-limit')
        await delay(ms)
        rateWaits += 1
        continue
      }
      if (!retried && !(error instanceof RateLimitError)) {
        retried = true
        onWait?.(1000, 'retry')
        await delay(1000)
        continue
      }
      throw error
    }
  }
}

function isAbortError(error: unknown): boolean {
  return (error instanceof DOMException || error instanceof Error) && error.name === 'AbortError'
}

export function stitchTexts(parts: string[]): string {
  return parts.map((part) => part.trim()).filter(Boolean).join(' ')
}

function extensionFor(blob: Blob, fallback: string): string {
  if (blob.type.includes('webm')) return 'webm'
  if (blob.type.includes('mp4') || blob.type.includes('m4a')) return 'm4a'
  if (blob.type.includes('ogg')) return 'ogg'
  if (blob.type.includes('mpeg') || blob.type.includes('mp3')) return 'mp3'
  if (blob.type.includes('wav')) return 'wav'
  const fromName = fallback.split('.').pop()
  return fromName && fromName !== fallback ? fromName : 'webm'
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
