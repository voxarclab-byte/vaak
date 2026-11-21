import { transcribeWithAssembly } from './assembly.ts'
import { transcribeWithDeepgram } from './deepgram.ts'
import { GEMINI_AUDIO_MODEL } from './gemini.ts'
import { PART_SECONDS } from './parts.ts'
import { assignSpeakers, speakersFromIds, type Speaker } from './speakers.ts'
import { labelSpeakersWithModel } from './ai-extras.ts'
import { hasAnalysisKey } from './analysis.ts'
import type { EngineId, Segment, Settings } from './types.ts'

export type SpeakerSource = 'provider' | 'approximate'

export type Diarized = {
  ids: string[]
  source: SpeakerSource
  speakers: Speaker[]
}

export function speakerIdsFromSegments(segments: Segment[]): string[] | null {
  if (!segments.some((segment) => segment.speaker && segment.speaker.trim())) return null
  return segments.map((segment) => normalizeSpeakerId(segment.speaker))
}

export function assignFromTurns(segments: Segment[], turns: Array<{ start: number; end: number; speaker: string }>): string[] {
  return segments.map((segment) => {
    const mid = segment.start + ((segment.end ?? segment.start) - segment.start) / 2
    const hit = turns.find((turn) => mid >= turn.start && mid <= turn.end + 0.05)
    return normalizeSpeakerId(hit?.speaker)
  })
}

export async function resolveSpeakers(options: {
  segments: Segment[]
  engine: EngineId
  settings: Settings
  parts?: Blob[]
  signal?: AbortSignal
}): Promise<Diarized> {
  const tagged = speakerIdsFromSegments(options.segments)
  if (tagged && options.settings.speakerMode !== 'assemblyai' && options.settings.speakerMode !== 'deepgram') {
    return pack(tagged, 'provider')
  }
  if (options.settings.speakerMode === 'approximate') return pack(assignSpeakers(options.segments), 'approximate')

  const overlay = await externalTurns(options)
  if (overlay) return pack(assignFromTurns(options.segments, overlay), 'provider')

  if (tagged) return pack(tagged, 'provider')

  if (options.engine === 'gemini' && options.settings.geminiApiKey.trim() && options.parts && options.parts.length > 0) {
    try {
      const turns = await geminiTurns(options.parts, options.settings.geminiApiKey.trim(), options.signal)
      if (turns.length > 0) return pack(assignFromTurns(options.segments, turns), 'provider')
    } catch {
      // Fall through to the approximate labeler.
    }
  }

  if (hasAnalysisKey(options.settings) && options.segments.length > 0) {
    try {
      const ids = (await labelSpeakersWithModel(options.settings, options.segments, options.signal)).map(normalizeSpeakerId)
      return pack(ids, 'approximate')
    } catch {
      // Pause-based split below.
    }
  }

  return pack(assignSpeakers(options.segments), 'approximate')
}

function pack(ids: string[], source: SpeakerSource): Diarized {
  return { ids, source, speakers: speakersFromIds(ids) }
}

function normalizeSpeakerId(value: string | undefined): string {
  const raw = (value ?? '').trim().toLowerCase()
  const number = raw.match(/(\d+)/)?.[1]
  if (number) return `speaker-${number}`
  if (raw.startsWith('speaker-')) return raw
  return 'speaker-1'
}

async function externalTurns(options: {
  settings: Settings
  parts?: Blob[]
  signal?: AbortSignal
}): Promise<Array<{ start: number; end: number; speaker: string }> | null> {
  const mode = options.settings.speakerMode
  const blob = options.parts?.[0]
  if (!blob) return null
  if (mode === 'assemblyai' && options.settings.assemblyApiKey.trim()) {
    const transcript = await transcribeWithAssembly({
      file: blob,
      apiKey: options.settings.assemblyApiKey,
      language: 'auto',
      durationSec: 0,
      signal: options.signal,
      onStatus: () => undefined,
    })
    return transcript.englishSegments.map((segment) => ({
      start: segment.start,
      end: segment.end ?? segment.start,
      speaker: segment.speaker || 'speaker-1',
    }))
  }
  if (mode === 'deepgram' && options.settings.deepgramApiKey.trim()) {
    const transcript = await transcribeWithDeepgram({
      file: blob,
      apiKey: options.settings.deepgramApiKey,
      language: 'auto',
      durationSec: 0,
      signal: options.signal,
      onStatus: () => undefined,
    })
    return transcript.englishSegments.map((segment) => ({
      start: segment.start,
      end: segment.end ?? segment.start,
      speaker: segment.speaker || 'speaker-1',
    }))
  }
  return null
}

async function geminiTurns(parts: Blob[], apiKey: string, signal?: AbortSignal): Promise<Array<{ start: number; end: number; speaker: string }>> {
  const turns: Array<{ start: number; end: number; speaker: string }> = []
  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index]
    if (!part || part.size > 8 * 1024 * 1024) continue
    const offset = index * PART_SECONDS
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_AUDIO_MODEL}:generateContent`,
      {
        method: 'POST',
        signal,
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: 'Diarize this audio. Return JSON {"turns":[{"start":number,"end":number,"speaker":"speaker-1"}]} using seconds from the start of this clip. One id per distinct voice. Do not invent personal names.',
                },
                { inline_data: { mime_type: part.type || 'audio/webm', data: await blobBase64(part) } },
              ],
            },
          ],
          generationConfig: { temperature: 0, responseMimeType: 'application/json' },
        }),
      },
    )
    if (!response.ok) continue
    const payload: unknown = await response.json().catch(() => null)
    const text = readText(payload)
    const parsed = parseTurns(text)
    for (const turn of parsed) {
      turns.push({ start: turn.start + offset, end: turn.end + offset, speaker: turn.speaker })
    }
  }
  return turns
}

function parseTurns(text: string): Array<{ start: number; end: number; speaker: string }> {
  if (!text.trim()) return []
  const fenced = text.trim().match(/```(?:json)?\s*([\s\S]*?)```/)
  const value: unknown = JSON.parse(fenced?.[1]?.trim() ?? text)
  const turns = value && typeof value === 'object' ? (value as { turns?: unknown }).turns : undefined
  if (!Array.isArray(turns)) return []
  return turns
    .map((turn) => {
      const row = turn as { start?: number; end?: number; speaker?: string }
      const start = Number(row.start ?? 0)
      const end = Number(row.end ?? start)
      return { start, end: end >= start ? end : start, speaker: row.speaker || 'speaker-1' }
    })
    .filter((turn) => Number.isFinite(turn.start))
}

function readText(payload: unknown): string {
  if (!payload || typeof payload !== 'object') return ''
  const candidates = (payload as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> }).candidates
  return candidates?.[0]?.content?.parts?.map((part) => part.text ?? '').join('') ?? ''
}

async function blobBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ''
  const step = 0x8000
  for (let i = 0; i < bytes.length; i += step) binary += String.fromCharCode(...bytes.subarray(i, i + step))
  return btoa(binary)
}
