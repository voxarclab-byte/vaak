import {
  comingWeekday,
  formatLongDate,
  localIsoDate,
  meetingDateFacts,
  NO_DEADLINE,
  NO_OWNER,
  startOfLocalDay,
} from './dates.ts'
import { retryDelayMs } from './parts.ts'
import { ensureThirdPartyConsent } from './consent.ts'
import { vocabularyHint } from './vocab.ts'
import type { Settings } from './types.ts'

export const OPENAI_ANALYSIS_MODEL = 'gpt-6-astra'
export const GEMINI_ANALYSIS_MODEL = 'gemini-3.1-pro-preview'
export const GROQ_ANALYSIS_MODEL = 'openai/gpt-oss-120b'

export type TechTerm = {
  term: string
  plainMeaning: string
  whyItMatters: string
}

export type ActionItem = {
  task: string
  owner: string
  deadline: string
}

export type MeetingReport = {
  /** At most three short bullets. */
  executiveSummary: string[]
  terms: TechTerm[]
  actions: ActionItem[]
  rating: number
  ratingJustification: string
  improvements: string[]
  meetingDate: string
  meetingDateLabel: string
  providerLabel: string
  sample: boolean
}

export function analysisKey(settings: Settings): string {
  if (settings.analysisProvider === 'gemini') return settings.geminiApiKey.trim()
  if (settings.analysisProvider === 'openai') return settings.openaiApiKey.trim()
  return settings.groqApiKey.trim()
}

export function hasAnalysisKey(settings: Settings): boolean {
  return analysisKey(settings).length > 0
}

export function providerLabel(settings: Settings): string {
  if (settings.analysisProvider === 'gemini') return `Gemini · ${GEMINI_ANALYSIS_MODEL}`
  if (settings.analysisProvider === 'openai') return `OpenAI · ${OPENAI_ANALYSIS_MODEL}`
  return `Groq · ${GROQ_ANALYSIS_MODEL}`
}

const ANALYSIS_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['executiveSummary', 'terms', 'actions', 'rating', 'ratingJustification', 'improvements'],
  properties: {
    executiveSummary: { type: 'array', maxItems: 3, items: { type: 'string' } },
    terms: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['term', 'plainMeaning', 'whyItMatters'],
        properties: {
          term: { type: 'string' },
          plainMeaning: { type: 'string' },
          whyItMatters: { type: 'string' },
        },
      },
    },
    actions: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['task', 'owner', 'deadline'],
        properties: {
          task: { type: 'string' },
          owner: { type: 'string' },
          deadline: { type: 'string' },
        },
      },
    },
    rating: { type: 'integer' },
    ratingJustification: { type: 'string' },
    improvements: { type: 'array', maxItems: 4, items: { type: 'string' } },
  },
} as const

export const SYSTEM_PROMPT = `You are a postgraduate-level expert in software, machine learning, and AI systems. Write for a smart non-engineer. Minimal wording, full context. No filler, no repetition, drop nothing important.

- executiveSummary: at most 3 bullets. One short sentence each. Decided, still open, next.
- terms: every critical technical or AI term, acronym, product, or architecture the speech relies on. Skip small talk. plainMeaning is ONE short sentence in everyday words, expert-accurate. whyItMatters is ONE different short sentence about this conversation only. Do not restate the definition there.
- actions: only real commitments or requests. task is one crisp imperative. Owner name, or exactly "Not stated". Deadline resolved with the meeting-date rules, or exactly "No deadline stated". Never invent a date or owner.
- rating: integer 1-10. ratingJustification: one or two tight sentences on clarity, decisions, ownership, agenda, and time. improvements: at most 4 bullets, each one concrete sentence about this meeting.

Return only JSON matching the schema.`

export const ANALYSIS_DIRECT_CHARS = 12_000
const ANALYSIS_CHUNK_CHARS = 8_000

const NOTES_SYSTEM = `Extract compact notes from this part of a meeting transcript. Keep every decision, owner, deadline, number, open question, and technical term. Drop small talk. Short bullets. Do not write the final briefing.`

export function transcriptChunks(text: string, size = ANALYSIS_CHUNK_CHARS): string[] {
  const trimmed = text.replace(/\s+/g, ' ').trim()
  if (trimmed.length <= ANALYSIS_DIRECT_CHARS) return [trimmed]
  const chunks: string[] = []
  let rest = trimmed
  while (rest.length > size) {
    let cut = rest.lastIndexOf('. ', size)
    if (cut >= size * 0.4) cut += 1
    else {
      cut = rest.lastIndexOf(' ', size)
      if (cut < size * 0.4) cut = size
    }
    chunks.push(rest.slice(0, cut).trim())
    rest = rest.slice(cut).trim()
  }
  if (rest) chunks.push(rest)
  return chunks
}

export function buildAnalysisPrompt(englishText: string, meetingDate: Date): string {
  return `${meetingDateFacts(meetingDate)}

English transcript:
"""
${englishText.trim()}
"""`
}

export function parseAnalysis(
  raw: unknown,
  meta: { meetingDate: Date; providerLabel: string; sample?: boolean },
): MeetingReport {
  const record = asRecord(raw)
  const terms = asArray(record.terms).map(parseTerm).filter((term) => term.term.length > 0)
  const actions = asArray(record.actions).map(parseAction).filter((item) => item.task.length > 0)
  const rating = clampRating(record.rating)
  const improvements = bulletList(record.improvements, 4)
  const day = startOfLocalDay(meta.meetingDate)
  return {
    executiveSummary: bulletList(record.executiveSummary, 3),
    terms,
    actions,
    rating,
    ratingJustification: stringField(record.ratingJustification),
    improvements,
    meetingDate: localIsoDate(day),
    meetingDateLabel: `${formatLongDate(day)}`,
    providerLabel: meta.providerLabel,
    sample: meta.sample ?? false,
  }
}

export function extractJson(text: string): unknown {
  const trimmed = text.trim()
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/)
  return JSON.parse(fenced?.[1]?.trim() ?? trimmed) as unknown
}

export async function analyzeTranscript(options: {
  englishText: string
  settings: Settings
  meetingDate: Date
  signal?: AbortSignal
  onProgress?: (label: string) => void
}): Promise<MeetingReport> {
  const key = analysisKey(options.settings)
  if (!key) {
    throw new Error('Add an analysis API key in Settings. It stays in this browser.')
  }
  if (!(await ensureThirdPartyConsent())) {
    throw new Error('The briefing stays on this device until you agree to send the transcript.')
  }
  const chunks = transcriptChunks(options.englishText)
  let prompt = buildAnalysisPrompt(options.englishText, options.meetingDate)
  if (chunks.length > 1) {
    const notes: string[] = []
    for (let index = 0; index < chunks.length; index += 1) {
      options.onProgress?.(`Summarising part ${index + 1} of ${chunks.length}…`)
      const note = await plainCompletion(
        options.settings,
        key,
        NOTES_SYSTEM,
        `${meetingDateFacts(options.meetingDate)}\n\nPart ${index + 1} of ${chunks.length}:\n${chunks[index] ?? ''}`,
        options.signal,
      )
      notes.push(note.trim())
    }
    options.onProgress?.('Merging the full meeting…')
    const merged = notes.map((note, index) => `Part ${index + 1}:\n${note}`).join('\n\n')
    prompt = `${meetingDateFacts(options.meetingDate)}\n\nThese notes cover the full meeting in order. Use every part. Keep the usual limits: at most 3 summary bullets, one line per decoder row, crisp to-dos, and at most 4 improvements.\n\n${merged}`
  }
  const glossary = vocabularyHint(options.settings)
  if (glossary) prompt = `${glossary}\n\n${prompt}`
  options.onProgress?.('Writing the briefing…')
  const text =
    options.settings.analysisProvider === 'gemini'
      ? await geminiAnalysis(key, prompt, options.signal)
      : options.settings.analysisProvider === 'openai'
        ? await openAiAnalysis(key, prompt, options.signal)
        : await groqAnalysis(key, prompt, options.signal)
  return parseAnalysis(extractJson(text), {
    meetingDate: options.meetingDate,
    providerLabel: providerLabel(options.settings),
  })
}

async function plainCompletion(
  settings: Settings,
  apiKey: string,
  system: string,
  user: string,
  signal?: AbortSignal,
): Promise<string> {
  if (settings.analysisProvider === 'gemini') return geminiPlain(apiKey, system, user, signal)
  if (settings.analysisProvider === 'openai') return openAiPlain(apiKey, system, user, signal)
  return groqPlain(apiKey, system, user, signal)
}

async function openAiAnalysis(apiKey: string, prompt: string, signal?: AbortSignal): Promise<string> {
  const payload = await postJson(
    'https://api.openai.com/v1/chat/completions',
    {
      method: 'POST',
      signal,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: OPENAI_ANALYSIS_MODEL,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: prompt },
        ],
        response_format: {
          type: 'json_schema',
          json_schema: {
            name: 'meeting_analysis',
            strict: true,
            schema: ANALYSIS_SCHEMA,
          },
        },
      }),
    },
    'OpenAI analysis failed',
  )
  const content = readOpenAiContent(payload)
  if (!content) throw new Error('OpenAI returned an empty analysis.')
  return content
}

async function groqAnalysis(apiKey: string, prompt: string, signal?: AbortSignal): Promise<string> {
  const payload = await postJson(
    'https://api.groq.com/openai/v1/chat/completions',
    {
      method: 'POST',
      signal,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: GROQ_ANALYSIS_MODEL,
        temperature: 0.2,
        messages: [
          { role: 'system', content: `${SYSTEM_PROMPT}\n\nSchema:\n${JSON.stringify(ANALYSIS_SCHEMA)}` },
          { role: 'user', content: prompt },
        ],
        response_format: { type: 'json_object' },
      }),
    },
    'Groq analysis failed',
  )
  const content = readOpenAiContent(payload)
  if (!content) throw new Error('Groq returned an empty analysis.')
  return content
}

async function geminiAnalysis(apiKey: string, prompt: string, signal?: AbortSignal): Promise<string> {
  const payload = await postJson(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_ANALYSIS_MODEL}:generateContent`,
    {
      method: 'POST',
      signal,
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.2,
          responseMimeType: 'application/json',
          responseSchema: ANALYSIS_SCHEMA,
        },
      }),
    },
    'Gemini analysis failed',
  )
  const text = readGeminiText(payload)
  if (!text) throw new Error('Gemini returned an empty analysis.')
  return text
}

export const SAMPLE_TRANSCRIPT = {
  fileName: 'sample-rag-sync.txt',
  languageName: 'Hinglish',
  originalText:
    'Priya, RAG service ko production mein EOD tak daalna hai. Embedding index abhi staging GPU pe hai. Arjun, Hindi support tickets pe LoRA adapter fine-tune karke next Friday tak staging mein ready rakhna. pgvector pe hi retrieval rahe ya dedicated vector database lein, yeh decide nahi hua. Retrieval step ka latency SLO 300 milliseconds hai. Eval harness ka owner abhi koi nahi hai. Hallucination rate bhi kisi ko dekhna chahiye, par aaj assign nahi kar raha. PRD doc mein hai, naya owner nahi diya.',
  englishText:
    'Priya, the RAG service needs to be in production by end of day. The embedding index is still on the staging GPU. Arjun, fine-tune the LoRA adapter on the Hindi support tickets and have it ready in staging next Friday. We have not decided whether retrieval stays on pgvector or moves to a dedicated vector database. The latency SLO for the retrieval step is 300 milliseconds. Nobody owns the eval harness yet. Someone should look at the hallucination rate, but I am not assigning that today. The PRD is in the doc, and I am not giving it a new owner.',
}

export function sampleReport(meetingDate: Date): MeetingReport {
  const today = startOfLocalDay(meetingDate)
  const friday = comingWeekday(today, 5)
  const eod = `${formatLongDate(today)} (end of day)`
  const stagingBy = formatLongDate(friday)
  return parseAnalysis(
    {
      executiveSummary: [
        'Priya ships the RAG service and embedding index to production today.',
        'Arjun puts a Hindi LoRA adapter in staging by the coming Friday.',
        'Search backend and quality checks were named and left unowned.',
      ],
      terms: [
        {
          term: 'RAG',
          plainMeaning: 'The bot looks up your documents before it answers, instead of guessing from memory.',
          whyItMatters: 'This is the service Priya must put live by end of day.',
        },
        {
          term: 'Embedding index',
          plainMeaning: 'A catalog that finds passages by meaning, not just matching words.',
          whyItMatters: 'It is still on the practice machine, so production cannot search yet.',
        },
        {
          term: 'GPU',
          plainMeaning: 'The chip that runs the heavy AI math.',
          whyItMatters: 'The index is on a staging GPU, not the live one.',
        },
        {
          term: 'LoRA adapter',
          plainMeaning: 'A small add-on that teaches a big model one specialty without retraining all of it.',
          whyItMatters: 'Arjun uses it so the model learns Hindi support tickets.',
        },
        {
          term: 'Fine-tune',
          plainMeaning: 'Extra training on your own examples.',
          whyItMatters: 'Here it means training that LoRA add-on, due in staging not production.',
        },
        {
          term: 'Staging',
          plainMeaning: 'A dress rehearsal that customers do not see.',
          whyItMatters: "Arjun's Friday target is rehearsal; Priya's today target is the live system.",
        },
        {
          term: 'pgvector',
          plainMeaning: 'A Postgres add-on that searches those meaning-maps inside the database you already run.',
          whyItMatters: 'One of the two search options, and the room did not pick.',
        },
        {
          term: 'Vector database',
          plainMeaning: 'A separate product built only to search those meaning-maps.',
          whyItMatters: 'The other option; choosing it changes cost and who operates the data.',
        },
        {
          term: 'Latency SLO',
          plainMeaning: 'A speed promise; 300 milliseconds is about a third of a second for the lookup step only.',
          whyItMatters: 'It is the bar for whichever search they pick, with no owner if they miss it.',
        },
        {
          term: 'Eval harness',
          plainMeaning: 'A fixed quiz and scoring script so "better" is measured the same way every time.',
          whyItMatters: 'Nobody owns it, so the Friday adapter has no agreed pass mark.',
        },
        {
          term: 'Hallucination rate',
          plainMeaning: 'How often the model states something the source documents do not support.',
          whyItMatters: 'The speaker asked for it and then refused to assign it on launch day.',
        },
        {
          term: 'PRD',
          plainMeaning: 'The written list of what is in scope to build.',
          whyItMatters: 'Mentioned only to say it already exists and gets no new owner.',
        },
      ],
      actions: [
        {
          task: 'Ship the RAG service and embedding index to production.',
          owner: 'Priya',
          deadline: eod,
        },
        {
          task: 'Fine-tune the Hindi-ticket LoRA adapter and put it in staging.',
          owner: 'Arjun',
          deadline: stagingBy,
        },
        {
          task: 'Choose pgvector or a dedicated vector database.',
          owner: 'Not stated',
          deadline: 'No deadline stated',
        },
        {
          task: 'Own the eval harness.',
          owner: 'Not stated',
          deadline: 'No deadline stated',
        },
        {
          task: 'Measure the hallucination rate.',
          owner: 'Not stated',
          deadline: 'No deadline stated',
        },
      ],
      rating: 4,
      ratingJustification:
        'Two tasks have a name and a date. The search decision and both quality checks were left with no owner, so today\'s launch has no agreed way to tell if answers are good.',
      improvements: [
        'Name who picks pgvector versus a vector database, and by when, before Priya ships.',
        'Assign the eval harness before Friday and say what score blocks the adapter.',
        'Either name someone for the hallucination rate or drop it from the launch bar.',
        'Say who is told if the 300ms retrieval promise is missed after today.',
      ],
    },
    { meetingDate: today, providerLabel: 'Sample fixture', sample: true },
  )
}

function parseTerm(value: unknown): TechTerm {
  const record = asRecord(value)
  return {
    term: stringField(record.term),
    plainMeaning: stringField(record.plainMeaning),
    whyItMatters: stringField(record.whyItMatters),
  }
}

function parseAction(value: unknown): ActionItem {
  const record = asRecord(value)
  const owner = stringField(record.owner)
  const deadline = stringField(record.deadline)
  return {
    task: stringField(record.task),
    owner: owner || NO_OWNER,
    deadline: deadline || NO_DEADLINE,
  }
}

function clampRating(value: unknown): number {
  const number = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(number)) return 0
  return Math.max(1, Math.min(10, Math.round(number)))
}

function stringField(value: unknown): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : ''
}

function bulletList(value: unknown, max: number): string[] {
  const source = Array.isArray(value)
    ? value
    : typeof value === 'string'
      ? value.split(/\n+/)
      : []
  return source
    .map((item) => (typeof item === 'string' ? item.replace(/^[-*•]\s*/, '').replace(/\s+/g, ' ').trim() : ''))
    .filter(Boolean)
    .slice(0, max)
}

function asRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('The analysis was not a JSON object.')
  }
  return value as Record<string, unknown>
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

async function postJson(url: string, init: RequestInit, label: string): Promise<unknown> {
  let waits = 0
  for (;;) {
    const response = await fetch(url, init)
    if (response.status === 429 && waits < 5) {
      await delay(retryDelayMs(waits, response.headers.get('retry-after')))
      waits += 1
      continue
    }
    const payload: unknown = await response.json().catch(() => null)
    if (!response.ok) throw new Error(apiError(payload, `${label} (${response.status}).`))
    return payload
  }
}

async function groqPlain(apiKey: string, system: string, user: string, signal?: AbortSignal): Promise<string> {
  const payload = await postJson(
    'https://api.groq.com/openai/v1/chat/completions',
    {
      method: 'POST',
      signal,
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: GROQ_ANALYSIS_MODEL,
        temperature: 0.2,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
      }),
    },
    'Groq notes failed',
  )
  const content = readOpenAiContent(payload)
  if (!content) throw new Error('Groq returned empty notes.')
  return content
}

async function openAiPlain(apiKey: string, system: string, user: string, signal?: AbortSignal): Promise<string> {
  const payload = await postJson(
    'https://api.openai.com/v1/chat/completions',
    {
      method: 'POST',
      signal,
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: OPENAI_ANALYSIS_MODEL,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
      }),
    },
    'OpenAI notes failed',
  )
  const content = readOpenAiContent(payload)
  if (!content) throw new Error('OpenAI returned empty notes.')
  return content
}

async function geminiPlain(apiKey: string, system: string, user: string, signal?: AbortSignal): Promise<string> {
  const payload = await postJson(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_ANALYSIS_MODEL}:generateContent`,
    {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: user }] }],
        generationConfig: { temperature: 0.2 },
      }),
    },
    'Gemini notes failed',
  )
  const text = readGeminiText(payload)
  if (!text) throw new Error('Gemini returned empty notes.')
  return text
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function apiError(payload: unknown, fallback: string): string {
  if (!payload || typeof payload !== 'object') return fallback
  const record = payload as { error?: { message?: string } | string; message?: string }
  if (typeof record.error === 'string' && record.error.trim()) return record.error
  if (record.error && typeof record.error === 'object' && record.error.message) return record.error.message
  if (typeof record.message === 'string' && record.message.trim()) return record.message
  return fallback
}

function readOpenAiContent(payload: unknown): string {
  if (!payload || typeof payload !== 'object') return ''
  const choices = (payload as { choices?: Array<{ message?: { content?: unknown; refusal?: unknown } }> }).choices
  const message = choices?.[0]?.message
  if (!message) return ''
  if (typeof message.refusal === 'string' && message.refusal.trim()) {
    throw new Error(message.refusal)
  }
  return typeof message.content === 'string' ? message.content : ''
}

function readGeminiText(payload: unknown): string {
  if (!payload || typeof payload !== 'object') return ''
  const candidates = (
    payload as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> }
  ).candidates
  return candidates?.[0]?.content?.parts?.map((part) => part.text ?? '').join('') ?? ''
}
