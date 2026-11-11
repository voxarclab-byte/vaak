export const MAX_AUDIO_SECONDS = 10 * 60
export const MAX_GROQ_AUDIO_SECONDS = 60 * 60
export const MAX_RECORD_SECONDS = 5 * 60
export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024
export const MAX_GROQ_UPLOAD_BYTES = 100 * 1024 * 1024
export const MIN_AUDIO_SECONDS = 0.45
export const SAMPLE_RATE = 16_000

const ALLOWED_EXTENSIONS = new Set(['mp3', 'wav', 'm4a', 'webm', 'ogg', 'mp4', 'mpeg', 'aac'])

export function formatClock(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds))
  const minutes = Math.floor(whole / 60)
  const remain = whole % 60
  return `${minutes}:${remain.toString().padStart(2, '0')}`
}

export function formatStamp(seconds: number): string {
  const safe = Math.max(0, seconds)
  const minutes = Math.floor(safe / 60)
  const remain = safe - minutes * 60
  return `${minutes}:${remain.toFixed(1).padStart(4, '0')}`
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(0)} MB`
}

export function audioProblem(sampleCount: number, maxSeconds = MAX_AUDIO_SECONDS): string | null {
  const seconds = sampleCount / SAMPLE_RATE
  if (sampleCount < 160 || seconds < MIN_AUDIO_SECONDS) {
    return 'That clip is too short. Give it at least half a second of speech.'
  }
  if (seconds > maxSeconds) {
    const minutes = Math.round(maxSeconds / 60)
    return `That clip is longer than ${minutes} minutes. Trim it and try again.`
  }
  return null
}

export function isSilent(pcm: Float32Array): boolean {
  let peak = 0
  const step = Math.max(1, Math.floor(pcm.length / 8_000))
  for (let i = 0; i < pcm.length; i += step) {
    peak = Math.max(peak, Math.abs(pcm[i] ?? 0))
  }
  return peak < 0.002
}

export function fileAcceptError(file: File, maxBytes = MAX_UPLOAD_BYTES): string | null {
  if (file.size <= 0) return 'That file is empty.'
  if (file.size > maxBytes) {
    const mb = Math.round(maxBytes / (1024 * 1024))
    return `That file is over ${mb} MB. Export a smaller clip and try again.`
  }
  const ext = file.name.split('.').pop()?.toLowerCase() ?? ''
  const mimeOk = file.type.startsWith('audio/') || file.type === 'video/webm'
  if (!ALLOWED_EXTENSIONS.has(ext) && !mimeOk) {
    return 'Use an mp3, wav, m4a, webm, or ogg file.'
  }
  return null
}

export function normalizeText(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

/** Collapse a phrase that Whisper sometimes repeats when the audio goes quiet. */
export function collapseLoops(text: string): string {
  const words = normalizeText(text).split(' ').filter(Boolean)
  if (words.length < 6) return words.join(' ')
  const out: string[] = []
  let index = 0
  while (index < words.length) {
    let consumed = 0
    const maxSize = Math.min(10, Math.floor((words.length - index) / 3))
    for (let size = 1; size <= maxSize; size += 1) {
      const phrase = words.slice(index, index + size).join(' ')
      let reps = 1
      while (index + (reps + 1) * size <= words.length) {
        const next = words.slice(index + reps * size, index + (reps + 1) * size).join(' ')
        if (next !== phrase) break
        reps += 1
      }
      if (reps >= 3) {
        out.push(phrase)
        consumed = reps * size
        break
      }
    }
    if (consumed > 0) {
      index += consumed
    } else {
      const word = words[index]
      if (word) out.push(word)
      index += 1
    }
  }
  return out.join(' ')
}

export function cleanTranscript(text: string): string {
  return collapseLoops(normalizeText(text))
}
