import { env, pipeline, Tensor } from '@huggingface/transformers'
import { friendlyModelError } from './errors.ts'
import { codeFromTokenKey, detectCodeMix, languageName, normalizeLanguageCode } from './language.ts'
import { BROWSER_MODELS } from './models.ts'
import { WHISPER_WINDOW_SECONDS } from './parts.ts'
import { cleanTranscript, SAMPLE_RATE } from './text.ts'
import type { BrowserModelId, LanguageChoice, Segment, Transcript, WorkerStatus } from './types.ts'
import { segmentsFromChunks } from './export.ts'

type Logits = { data: ArrayLike<number>; dims: ArrayLike<number> }

type DetectModel = {
  generation_config?: {
    decoder_start_token_id?: number
    lang_to_id?: Record<string, number> | Map<string, number>
  }
  config?: { decoder_start_token_id?: number }
} & ((inputs: Record<string, unknown>) => Promise<{ logits?: Logits }>)

type AsrOutput = {
  text?: string
  chunks?: Array<{ text?: string; timestamp?: Array<number | null> }>
}

type AsrPipeline = {
  (audio: Float32Array, options: Record<string, unknown>): Promise<AsrOutput>
  model: DetectModel
  processor: (audio: Float32Array) => Promise<{ input_features: unknown }>
  dispose?: () => Promise<void>
}

export type LoadedModel = {
  id: string
  pipeline: AsrPipeline
}

type ProgressEvent = {
  status?: string
  file?: string
  progress?: number
  loaded?: number
  total?: number
}

function isNodeRuntime(): boolean {
  return typeof process !== 'undefined' && process.release?.name === 'node'
}

let browserConfigured = false

/** Point ONNX Runtime at the WASM files bundled with this app. Single-threaded, so static hosts need no special headers. */
export function configureBrowserRuntime(wasmUrl: string, mjsUrl: string) {
  if (browserConfigured || isNodeRuntime()) return
  browserConfigured = true
  env.allowLocalModels = false
  env.useBrowserCache = true
  const wasm = env.backends.onnx?.wasm as
    | {
        numThreads?: number
        wasmPaths?: { mjs: string; wasm: string } | string
      }
    | undefined
  if (!wasm) {
    throw new Error('The ONNX runtime did not start in this browser.')
  }
  wasm.numThreads = 1
  wasm.wasmPaths = { mjs: mjsUrl, wasm: wasmUrl }
}

export async function loadTranscriber(
  model: BrowserModelId,
  onStatus?: (status: WorkerStatus) => void,
): Promise<LoadedModel> {
  env.allowLocalModels = false
  const repo = BROWSER_MODELS[model].id
  const transcriber = (await pipeline('automatic-speech-recognition', repo, {
    dtype: 'q8',
    device: isNodeRuntime() ? 'cpu' : 'wasm',
    progress_callback: (info: ProgressEvent) => {
      if (!onStatus) return
      if (info.status === 'progress_total' && typeof info.progress === 'number') {
        const loadedBytes = info.loaded ?? 0
        const total = info.total ?? 0
        const progress = Math.max(0, Math.min(100, Math.round(info.progress)))
        const label =
          progress >= 100
            ? 'Loading the speech model'
            : total > 0
              ? `Downloading the speech model · ${mb(loadedBytes)} of ${mb(total)}`
              : 'Downloading the speech model'
        onStatus({ label, progress })
        return
      }
      if (info.status === 'ready') onStatus({ label: 'Speech model ready', progress: 100 })
    },
  })) as unknown as AsrPipeline

  return { id: repo, pipeline: transcriber }
}

function mb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(0)} MB`
}

function tableEntries(table: Record<string, number> | Map<string, number> | undefined): Array<[string, number]> {
  if (!table) return []
  if (table instanceof Map) {
    return [...table.entries()].map(([key, value]) => [String(key), Number(value)])
  }
  return Object.entries(table).map(([key, value]) => [key, Number(value)])
}

function flattenIds(value: unknown): number[] {
  if (typeof value === 'bigint' || typeof value === 'number') return [Number(value)]
  if (Array.isArray(value)) return value.flatMap((item) => flattenIds(item))
  return []
}

function generatedTokenIds(generated: unknown): number[] {
  if (generated && typeof generated === 'object' && 'tolist' in generated) {
    const list = (generated as { tolist: () => unknown }).tolist()
    const rows = Array.isArray(list) ? list : []
    const row = Array.isArray(rows[0]) ? rows[0] : rows
    return flattenIds(row)
  }
  if (generated && typeof generated === 'object' && 'sequences' in generated) {
    return generatedTokenIds((generated as { sequences: unknown }).sequences)
  }
  return []
}

/**
 * Whisper's pipeline assumes English when `language` is omitted. One official
 * generate step from `<|startoftranscript|>` predicts the language token without
 * running a raw decoder forward, which would leave the cache dirty for the
 * real transcription.
 */
async function detectLanguage(
  transcriber: AsrPipeline,
  pcm: Float32Array,
): Promise<{ code: string; ranked: Array<{ code: string; score: number }> }> {
  const slice = pcm.length > SAMPLE_RATE * 30 ? pcm.subarray(0, SAMPLE_RATE * 30) : pcm
  const features = await transcriber.processor(slice)
  const model = transcriber.model as DetectModel & {
    generate?: (options: Record<string, unknown>) => Promise<unknown>
  }
  const sot = Number(
    model.generation_config?.decoder_start_token_id ?? model.config?.decoder_start_token_id ?? 50258,
  )
  const idToCode = new Map<number, string>()
  for (const [key, id] of tableEntries(model.generation_config?.lang_to_id)) {
    const code = codeFromTokenKey(key)
    if (code && Number.isFinite(id)) idToCode.set(id, code)
  }
  if (idToCode.size === 0 || !model.generate) {
    throw new Error(
      'This speech model did not expose language labels. Pick English, Hindi, or Tamil instead of Auto.',
    )
  }
  const decoderInput = new Tensor('int64', BigInt64Array.from([BigInt(sot)]), [1, 1])
  const generated = await model.generate({
    inputs: features.input_features,
    max_new_tokens: 1,
    decoder_input_ids: decoderInput,
    return_timestamps: false,
  })
  const ids = generatedTokenIds(generated)
  const langId = ids[ids.length - 1]
  const code = langId == null ? undefined : idToCode.get(langId)
  if (!code) {
    throw new Error('Language detection did not return a language. Pick English, Hindi, or Tamil.')
  }
  return { code, ranked: [{ code, score: 0 }] }
}

async function runTask(
  transcriber: AsrPipeline,
  pcm: Float32Array,
  language: string,
  task: 'transcribe' | 'translate',
  timestamps: boolean,
): Promise<{ text: string; segments: ReturnType<typeof segmentsFromChunks> }> {
  const duration = pcm.length / SAMPLE_RATE
  const options: Record<string, unknown> = {
    language,
    task,
    return_timestamps: timestamps,
  }
  if (duration > 32) {
    options.chunk_length_s = 30
    options.stride_length_s = 5
  }
  const output = await transcriber(pcm, options)
  return {
    text: cleanTranscript(output.text ?? ''),
    segments: segmentsFromChunks(output.chunks),
  }
}

async function openPipeline<T>(
  model: BrowserModelId,
  onStatus: ((status: WorkerStatus) => void) | undefined,
  run: (pipeline: AsrPipeline) => Promise<T>,
): Promise<T> {
  const loaded = await loadTranscriber(model, onStatus)
  try {
    return await run(loaded.pipeline)
  } finally {
    await loaded.pipeline.dispose?.()
  }
}

/**
 * Each pass gets its own ONNX session. The merged Whisper decoder keeps cache
 * state that makes a later pass on the same session much less accurate.
 */
export async function transcribeClip(
  model: BrowserModelId,
  pcm: Float32Array,
  languageChoice: LanguageChoice,
  onStatus?: (status: WorkerStatus) => void,
  onDetect?: (info: { code: string; ranked: Array<{ code: string; score: number }> }) => void,
): Promise<Transcript> {
  const manual = languageChoice === 'auto' ? null : languageChoice
  let code: string = manual ?? 'en'
  let languageSource: Transcript['languageSource'] = manual ? 'manual' : 'detected'
  let codeMix: Transcript['codeMix'] = null

  if (!manual) {
    onStatus?.({ label: 'Detecting the language…', progress: null })
    const detected = await openPipeline(model, onStatus, (pipeline) => detectLanguage(pipeline, pcm))
    onDetect?.(detected)
    code = detected.code
  }

  onStatus?.({ label: 'Transcribing the original speech…', progress: null })
  let original = await openPipeline(model, onStatus, (pipeline) =>
    runTask(pipeline, pcm, code, 'transcribe', true),
  )

  if (!manual && code === 'en') {
    const mix = detectCodeMix(original.text)
    if (mix === 'hinglish') {
      code = 'hi'
      codeMix = 'hinglish'
      languageSource = 'code-mix'
    } else if (mix === 'tanglish') {
      code = 'ta'
      codeMix = 'tanglish'
      languageSource = 'code-mix'
    }
    if (codeMix) {
      onStatus?.({ label: 'Transcribing the original speech…', progress: null })
      original = await openPipeline(model, onStatus, (pipeline) =>
        runTask(pipeline, pcm, code, 'transcribe', true),
      )
    }
  }

  let english = original
  if (code !== 'en') {
    onStatus?.({ label: 'Translating into English…', progress: null })
    const translated = await openPipeline(model, onStatus, (pipeline) =>
      runTask(pipeline, pcm, code, 'translate', true),
    )
    if (translated.text) english = translated
  }

  const normalized = normalizeLanguageCode(code)
  return {
    languageCode: normalized,
    languageName: codeMix === 'hinglish' ? 'Hinglish' : codeMix === 'tanglish' ? 'Tanglish' : languageName(normalized),
    languageSource,
    codeMix,
    originalText: original.text,
    englishText: english.text,
    originalSegments: original.segments,
    englishSegments: english.segments,
    durationSec: pcm.length / SAMPLE_RATE,
  }
}

export { friendlyModelError }

/**
 * One loaded session per task (detect, then transcribe, then translate).
 * Callers feed 30-second windows and drop each buffer after push returns.
 */
export class WindowSession {
  private transcriber: AsrPipeline | null = null
  private translator: AsrPipeline | null = null
  private code = 'en'
  private languageSource: Transcript['languageSource'] = 'detected'
  private codeMix: Transcript['codeMix'] = null
  private ready = false
  private originalTexts: string[] = []
  private englishTexts: string[] = []
  private originalSegments: Segment[] = []
  private englishSegments: Segment[] = []
  private model: BrowserModelId
  private languageChoice: LanguageChoice
  private durationSec: number
  private onStatus?: (status: WorkerStatus) => void

  constructor(
    model: BrowserModelId,
    languageChoice: LanguageChoice,
    durationSec: number,
    onStatus?: (status: WorkerStatus) => void,
  ) {
    this.model = model
    this.languageChoice = languageChoice
    this.durationSec = durationSec
    this.onStatus = onStatus
  }

  async push(pcm: Float32Array, index: number, total: number, offsetSec: number) {
    const slow = total > 4
    const prefix = total > 1 ? `Window ${index + 1} of ${total}. ` : ''
    if (!this.ready) {
      await this.prepare(pcm)
      this.ready = true
    }
    this.onStatus?.({
      label: `${prefix}${slow ? 'In-browser Whisper is slow on long audio. ' : ''}Transcribing…`,
      progress: total > 0 ? (index + 0.15) / total : null,
    })
    let original = await runTask(this.transcriber!, pcm, this.code, 'transcribe', true)
    if (index === 0 && this.languageChoice === 'auto' && this.code === 'en') {
      const mix = detectCodeMix(original.text)
      if (mix) {
        this.code = mix === 'hinglish' ? 'hi' : 'ta'
        this.codeMix = mix
        this.languageSource = 'code-mix'
        await this.transcriber?.dispose?.()
        this.transcriber = (await loadTranscriber(this.model, this.onStatus)).pipeline
        original = await runTask(this.transcriber, pcm, this.code, 'transcribe', true)
      }
    }
    this.originalTexts.push(original.text)
    this.originalSegments.push(...shiftBy(original.segments, offsetSec))
    if (this.code !== 'en') {
      if (!this.translator) {
        this.translator = (await loadTranscriber(this.model, this.onStatus)).pipeline
      }
      this.onStatus?.({
        label: `${prefix}${slow ? 'In-browser Whisper is slow on long audio. ' : ''}Translating…`,
        progress: total > 0 ? (index + 0.7) / total : null,
      })
      const english = await runTask(this.translator, pcm, this.code, 'translate', true)
      this.englishTexts.push(english.text || original.text)
      this.englishSegments.push(...shiftBy(english.segments.length ? english.segments : original.segments, offsetSec))
    }
  }

  async finish(): Promise<Transcript> {
    const originalText = cleanTranscript(this.originalTexts.filter(Boolean).join(' '))
    const translated = this.code !== 'en'
    const englishText = translated ? cleanTranscript(this.englishTexts.filter(Boolean).join(' ')) || originalText : originalText
    const normalized = normalizeLanguageCode(this.code)
    return {
      languageCode: normalized,
      languageName: this.codeMix === 'hinglish' ? 'Hinglish' : this.codeMix === 'tanglish' ? 'Tanglish' : languageName(normalized),
      languageSource: this.languageChoice === 'auto' ? this.languageSource : 'manual',
      codeMix: this.codeMix,
      originalText,
      englishText,
      originalSegments: this.originalSegments,
      englishSegments: translated && this.englishSegments.length > 0 ? this.englishSegments : this.originalSegments,
      durationSec: this.durationSec,
    }
  }

  async dispose() {
    await this.transcriber?.dispose?.()
    await this.translator?.dispose?.()
    this.transcriber = null
    this.translator = null
  }

  private async prepare(first: Float32Array) {
    if (this.languageChoice === 'auto') {
      this.onStatus?.({ label: 'Detecting the language…', progress: null })
      const detected = await openPipeline(this.model, this.onStatus, (pipeline) => detectLanguage(pipeline, first))
      this.code = detected.code
      this.languageSource = 'detected'
    } else {
      this.code = this.languageChoice
      this.languageSource = 'manual'
    }
    this.onStatus?.({ label: 'Loading the speech model…', progress: null })
    this.transcriber = (await loadTranscriber(this.model, this.onStatus)).pipeline
  }
}

export function windowCount(sampleCount: number): number {
  const size = WHISPER_WINDOW_SECONDS * SAMPLE_RATE
  return Math.max(1, Math.ceil(sampleCount / size))
}

function shiftBy(segments: Segment[], offsetSec: number): Segment[] {
  if (offsetSec === 0) return segments
  return segments.map((segment) => ({
    ...segment,
    start: segment.start + offsetSec,
    end: segment.end == null ? null : segment.end + offsetSec,
  }))
}
