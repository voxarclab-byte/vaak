import { analysisKey } from './analysis.ts'
import { ensureThirdPartyConsent } from './consent.ts'
import { GEMINI_ANALYSIS_MODEL, GROQ_ANALYSIS_MODEL, OPENAI_ANALYSIS_MODEL } from './analysis.ts'
import type { Citation } from './chat.ts'
import { retryDelayMs } from './parts.ts'
import type { Settings } from './types.ts'
import type { Segment } from './types.ts'
import type { TranslatedPack, ViewLanguage } from './meetings.ts'

async function complete(settings: Settings, system: string, user: string, signal?: AbortSignal): Promise<string> {
  const key = analysisKey(settings)
  if (!key) throw new Error('Add an API key in Settings.')
  if (!(await ensureThirdPartyConsent())) throw new Error('This stays on the device until you agree to send it.')
  let waits = 0
  const provider = settings.analysisProvider
  for (;;) {
    const response =
      provider === 'gemini'
        ? await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_ANALYSIS_MODEL}:generateContent`, {
            method: 'POST',
            signal,
            headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: system }] },
              contents: [{ role: 'user', parts: [{ text: user }] }],
              generationConfig: { temperature: 0.2, responseMimeType: 'application/json' },
            }),
          })
        : await fetch(provider === 'openai' ? 'https://api.openai.com/v1/chat/completions' : 'https://api.groq.com/openai/v1/chat/completions', {
            method: 'POST',
            signal,
            headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              model: provider === 'openai' ? OPENAI_ANALYSIS_MODEL : GROQ_ANALYSIS_MODEL,
              temperature: 0.2,
              messages: [
                { role: 'system', content: system },
                { role: 'user', content: user },
              ],
              response_format: { type: 'json_object' },
            }),
          })
    if (response.status === 429 && waits < 4) {
      await new Promise((resolve) => setTimeout(resolve, retryDelayMs(waits, response.headers.get('retry-after'))))
      waits += 1
      continue
    }
    const payload: unknown = await response.json().catch(() => null)
    if (!response.ok) throw new Error('The model request failed.')
    return readText(payload)
  }
}

function readText(payload: unknown): string {
  if (!payload || typeof payload !== 'object') return ''
  const choices = (payload as { choices?: Array<{ message?: { content?: string } }> }).choices
  if (choices?.[0]?.message?.content) return choices[0].message.content
  const parts = (payload as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> }).candidates
  return parts?.[0]?.content?.parts?.map((part) => part.text ?? '').join('') ?? ''
}

function parseJson(text: string): Record<string, unknown> {
  const trimmed = text.trim()
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/)
  const value: unknown = JSON.parse(fenced?.[1]?.trim() ?? trimmed)
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('The model returned an unreadable answer.')
  return value as Record<string, unknown>
}

export async function labelSpeakersWithModel(settings: Settings, segments: Segment[], signal?: AbortSignal): Promise<string[]> {
  const lines = segments.map((segment, index) => `${index}. [${segment.start.toFixed(1)}] ${segment.text}`).join('\n')
  const raw = await complete(
    settings,
    'Label conversation turns. Speakers are approximate. Return JSON {"ids": string[]} with one id per line, like "speaker-1". Use a new id only when the speaker clearly changes. Do not invent names.',
    lines,
    signal,
  )
  const ids = parseJson(raw).ids
  if (!Array.isArray(ids) || ids.length !== segments.length) throw new Error('Speaker labels did not match the transcript.')
  return ids.map((id, index) => (typeof id === 'string' && id.trim() ? id.trim() : `speaker-${index + 1}`))
}

export async function translateMeetingPack(
  settings: Settings,
  source: TranslatedPack,
  target: Exclude<ViewLanguage, 'en' | 'original'>,
  signal?: AbortSignal,
): Promise<TranslatedPack> {
  const language = target === 'hi' ? 'Hindi' : 'Tamil'
  const raw = await complete(
    settings,
    `Translate every user-visible string into ${language}. Keep names, numbers, and dates. Return JSON with the same keys: segments (array of {start,end,text}), summary, outline ({start,heading,detail}), actions ({task,owner,deadline}), questions, terms ({term,plainMeaning,whyItMatters}), ratingJustification, improvements.`,
    JSON.stringify(source),
    signal,
  )
  const record = parseJson(raw)
  return {
    segments: asSegments(record.segments, source.segments),
    summary: asStrings(record.summary, source.summary),
    outline: source.outline.map((item, index) => {
      const row = Array.isArray(record.outline) ? (record.outline[index] as { heading?: string; detail?: string }) : undefined
      return { start: item.start, heading: row?.heading || item.heading, detail: row?.detail || item.detail }
    }),
    actions: source.actions.map((item, index) => {
      const row = Array.isArray(record.actions) ? (record.actions[index] as { task?: string; owner?: string; deadline?: string }) : undefined
      return { task: row?.task || item.task, owner: row?.owner || item.owner, deadline: row?.deadline || item.deadline }
    }),
    questions: asStrings(record.questions, source.questions),
    terms: source.terms.map((term, index) => {
      const row = Array.isArray(record.terms) ? (record.terms[index] as { term?: string; plainMeaning?: string; whyItMatters?: string }) : undefined
      return {
        term: row?.term || term.term,
        plainMeaning: row?.plainMeaning || term.plainMeaning,
        whyItMatters: row?.whyItMatters || term.whyItMatters,
      }
    }),
    ratingJustification: typeof record.ratingJustification === 'string' ? record.ratingJustification : source.ratingJustification,
    improvements: asStrings(record.improvements, source.improvements),
  }
}

export async function chatWithModel(
  settings: Settings,
  question: string,
  citations: Citation[],
  signal?: AbortSignal,
): Promise<string> {
  const context = citations.map((citation, index) => `[${index}] ${citation.title} @ ${citation.start}s: ${citation.quote}`).join('\n')
  const raw = await complete(
    settings,
    'Answer only from the numbered excerpts. If they do not say it, say so. One or two short sentences. Return JSON {"answer": string, "used": number[]}.',
    `Question: ${question}\n\nExcerpts:\n${context}`,
    signal,
  )
  const answer = parseJson(raw).answer
  return typeof answer === 'string' && answer.trim() ? answer.trim() : citations[0]?.quote ?? ''
}

function asStrings(value: unknown, fallback: string[]): string[] {
  if (!Array.isArray(value)) return fallback
  const strings = value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
  return strings.length > 0 ? strings : fallback
}

function asSegments(value: unknown, fallback: Segment[]): Segment[] {
  if (!Array.isArray(value)) return fallback
  return fallback.map((segment, index) => {
    const row = value[index] as { text?: string } | undefined
    return { ...segment, text: row?.text?.trim() || segment.text }
  })
}
