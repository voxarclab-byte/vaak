import { ensureThirdPartyConsent } from './consent.ts'
import { detectCodeMix, languageName, normalizeLanguageCode } from './language.ts'
import { cleanTranscript } from './text.ts'
import type { LanguageChoice, Segment, Transcript } from './types.ts'

type Utterance = { speaker?: string; start?: number; end?: number; text?: string }

export function assemblyTurns(utterances: Utterance[]): Array<{ start: number; end: number; speaker: string; text: string }> {
  return utterances
    .map((item) => ({
      start: Number(item.start ?? 0) / 1000,
      end: Number(item.end ?? item.start ?? 0) / 1000,
      speaker: `speaker-${letterIndex(item.speaker)}`,
      text: cleanTranscript(item.text ?? ''),
    }))
    .filter((item) => item.text.length > 0)
}

function letterIndex(speaker: string | undefined): number {
  const raw = (speaker ?? 'A').trim()
  if (/^\d+$/.test(raw)) return Number(raw) + 1
  const code = raw.toUpperCase().charCodeAt(0)
  if (code >= 65 && code <= 90) return code - 64
  return 1
}

export async function transcribeWithAssembly(options: {
  file: Blob
  apiKey: string
  language: LanguageChoice
  durationSec: number
  signal?: AbortSignal
  onStatus: (label: string) => void
}): Promise<Transcript> {
  const key = options.apiKey.trim()
  if (!key) throw new Error('Add an AssemblyAI API key in Settings. It stays in this browser.')
  if (!(await ensureThirdPartyConsent())) throw new Error('Vaak did not send the audio. It stays on this device.')
  options.onStatus('Uploading audio to AssemblyAI…')
  const upload = await fetch('https://api.assemblyai.com/v2/upload', {
    method: 'POST',
    signal: options.signal,
    headers: { authorization: key },
    body: options.file,
  })
  if (!upload.ok) throw new Error(`AssemblyAI upload failed (${upload.status}).`)
  const uploaded = (await upload.json()) as { upload_url?: string }
  if (!uploaded.upload_url) throw new Error('AssemblyAI did not return an upload URL.')
  options.onStatus('AssemblyAI is separating speakers…')
  const created = await fetch('https://api.assemblyai.com/v2/transcript', {
    method: 'POST',
    signal: options.signal,
    headers: { authorization: key, 'content-type': 'application/json' },
    body: JSON.stringify({
      audio_url: uploaded.upload_url,
      speaker_labels: true,
      language_detection: options.language === 'auto',
      language_code: options.language === 'auto' ? undefined : options.language,
    }),
  })
  if (!created.ok) throw new Error(`AssemblyAI could not start (${created.status}).`)
  const job = (await created.json()) as { id?: string }
  if (!job.id) throw new Error('AssemblyAI did not return a transcript id.')
  const done = await pollAssembly(job.id, key, options.signal, options.onStatus)
  return transcriptFromUtterances(assemblyTurns(done.utterances ?? []), done.language_code, options)
}

async function pollAssembly(
  id: string,
  key: string,
  signal: AbortSignal | undefined,
  onStatus: (label: string) => void,
): Promise<{ utterances?: Utterance[]; language_code?: string; text?: string }> {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    const response = await fetch(`https://api.assemblyai.com/v2/transcript/${id}`, {
      signal,
      headers: { authorization: key },
    })
    if (!response.ok) throw new Error(`AssemblyAI status failed (${response.status}).`)
    const body = (await response.json()) as { status?: string; error?: string; utterances?: Utterance[]; language_code?: string; text?: string }
    if (body.status === 'completed') return body
    if (body.status === 'error') throw new Error(body.error || 'AssemblyAI failed.')
    onStatus('Waiting for AssemblyAI speaker labels…')
    await new Promise((resolve) => setTimeout(resolve, 1500))
  }
  throw new Error('AssemblyAI took too long.')
}

function transcriptFromUtterances(
  turns: Array<{ start: number; end: number; speaker: string; text: string }>,
  languageCode: string | undefined,
  options: { language: LanguageChoice; durationSec: number },
): Transcript {
  const text = cleanTranscript(turns.map((turn) => turn.text).join(' '))
  const code = options.language === 'auto' ? normalizeLanguageCode(languageCode ?? 'en') : options.language
  const mix = code === 'en' ? detectCodeMix(text) : null
  const segments: Segment[] = turns.map((turn) => ({
    start: turn.start,
    end: turn.end,
    text: turn.text,
    speaker: turn.speaker,
  }))
  return {
    languageCode: mix === 'hinglish' ? 'hi' : mix === 'tanglish' ? 'ta' : code,
    languageName: mix === 'hinglish' ? 'Hinglish' : mix === 'tanglish' ? 'Tanglish' : languageName(code),
    languageSource: options.language === 'auto' ? (mix ? 'code-mix' : 'detected') : 'manual',
    codeMix: mix,
    originalText: text,
    englishText: text,
    originalSegments: segments,
    englishSegments: segments,
    durationSec: options.durationSec,
    speakerSource: 'provider',
  }
}
