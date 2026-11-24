import { Capacitor, registerPlugin } from '@capacitor/core'
import type { PluginListenerHandle } from '@capacitor/core'
import { isIosApp } from './platform.ts'
import type { SpeechSegment } from './speech-transcript.ts'

export type SpeechResult = {
  ok: boolean
  text: string
  language: string
  reason?: string
  segments: SpeechSegment[]
}

export type IosExportFormat = 'txt' | 'md' | 'pdf' | 'srt' | 'vaak' | 'docx'

export type VaakIosPlugin = {
  startRecording: () => Promise<{ started: boolean }>
  stopRecording: () => Promise<{ path: string; durationSec: number }>
  stageAudio: (options: { base64: string; filename: string }) => Promise<{ path: string }>
  transcribe: (options: { path: string; language: string }) => Promise<SpeechResult>
  exportDocument: (options: {
    filename: string
    text: string
    format: IosExportFormat
    title?: string
    base64?: string
  }) => Promise<{ shared: boolean }>
  notifyFinished: (options: { title: string; body: string }) => Promise<void>
  consumeStartRequest: () => Promise<{ start: boolean }>
  addListener: {
    (event: 'startRecording', callback: () => void): Promise<PluginListenerHandle>
    (event: 'level', callback: (event: { value: number }) => void): Promise<PluginListenerHandle>
  }
}

const plugin = registerPlugin<VaakIosPlugin>('VaakIos')

export function vaakIos(): VaakIosPlugin | null {
  if (!isIosApp()) return null
  return plugin
}

export function iosFileUrl(path: string): string {
  return Capacitor.convertFileSrc(path)
}

export async function blobToBase64(blob: Blob): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result ?? ''))
    reader.onerror = () => reject(reader.error ?? new Error('Could not read audio.'))
    reader.readAsDataURL(blob)
  })
  return dataUrl.split(',')[1] ?? ''
}

export async function notifyTranscriptReady(fileName: string): Promise<void> {
  const native = vaakIos()
  if (!native) return
  const title = fileName.replace(/\.[a-z0-9]+$/i, '') || 'Vaak'
  try {
    await native.notifyFinished({ title: 'Transcript ready', body: `${title} is ready to read in Vaak.` })
  } catch {
    // A missed banner does not change the saved transcript.
  }
}

export async function exportIosDocument(
  filename: string,
  text: string,
  format: IosExportFormat,
  options: { title?: string; blob?: Blob } = {},
): Promise<boolean> {
  const native = vaakIos()
  if (!native) return false
  const base64 = options.blob ? await blobToBase64(options.blob) : undefined
  const result = await native.exportDocument({ filename, text, format, title: options.title, base64 })
  return result?.shared === true
}
