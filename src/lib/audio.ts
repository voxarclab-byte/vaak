import { isIosApp } from './platform.ts'
import { PART_SECONDS } from './parts.ts'
import { SAMPLE_RATE } from './text.ts'

const SLICE_MS = 1000
const BITRATE = 24_000

async function resampleTo16k(samples: Float32Array, fromRate: number): Promise<Float32Array> {
  if (samples.length === 0) return samples
  if (fromRate === SAMPLE_RATE) return samples
  const length = Math.max(1, Math.ceil((samples.length * SAMPLE_RATE) / fromRate))
  const offline = new OfflineAudioContext(1, length, SAMPLE_RATE)
  const buffer = offline.createBuffer(1, samples.length, fromRate)
  buffer.copyToChannel(new Float32Array(samples), 0)
  const source = offline.createBufferSource()
  source.buffer = buffer
  source.connect(offline.destination)
  source.start(0)
  const rendered = await offline.startRendering()
  return new Float32Array(rendered.getChannelData(0))
}

export type Recording = {
  parts: Blob[]
  mime: string
  heard: boolean
}

type WakeLockSentinelLike = { release: () => Promise<void> }

export class MicRecorder {
  private context: AudioContext | null = null
  private stream: MediaStream | null = null
  private recorder: MediaRecorder | null = null
  private liveRecorder: MediaRecorder | null = null
  private liveChunks: Blob[] = []
  private liveEnabled = false
  private extraStreams: MediaStream[] = []
  private onShareEnded: (() => void) | null = null
  private segmentChunks: Blob[] = []
  private parts: Blob[] = []
  private raf = 0
  private segmentTimer = 0
  private onLevel: ((level: number) => void) | null = null
  private analyser: AnalyserNode | null = null
  private stopped = false
  private mime = 'audio/webm'
  private heard = false
  private wakeLock: WakeLockSentinelLike | null = null
  private finishing: Promise<void> | null = null
  private onVisible = () => {
    if (document.visibilityState === 'visible' && !this.stopped) void this.requestWake()
  }

  async start(onLevel: (level: number) => void, options?: { live?: boolean; call?: boolean; onShareEnded?: () => void }) {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('This browser cannot use a microphone. Upload a file instead.')
    }
    if (typeof MediaRecorder === 'undefined') {
      throw new Error('This browser cannot record audio. Upload a file instead.')
    }
    this.onLevel = onLevel
    this.onShareEnded = options?.onShareEnded ?? null
    this.mime = pickMime() || 'audio/mp4'
    this.context = new AudioContext()
    void this.context.resume()
    if (options?.call) {
      await this.openCallMix()
    } else {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
      })
    }
    const source = this.context.createMediaStreamSource(this.stream!)
    this.analyser = this.context.createAnalyser()
    this.analyser.fftSize = 1024
    source.connect(this.analyser)
    document.addEventListener('visibilitychange', this.onVisible)
    await this.requestWake()
    this.liveEnabled = options?.live === true
    this.openSegment()
    if (this.liveEnabled) this.openLive()
    this.pumpLevel()
  }

  /** Mix a shared tab's audio with the microphone. The video track stays alive so the browser keeps the audio. */
  private async openCallMix() {
    if (!navigator.mediaDevices.getDisplayMedia) {
      throw new Error('Recording a call tab works on desktop Chrome, Edge, and Safari.')
    }
    const display = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true })
    if (display.getAudioTracks().length === 0) {
      display.getTracks().forEach((track) => track.stop())
      throw new Error('That share had no audio. Choose a browser tab and turn tab audio on.')
    }
    const mic = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
    })
    this.extraStreams = [display, mic]
    for (const track of display.getTracks()) {
      track.addEventListener('ended', () => this.onShareEnded?.())
    }
    const dest = this.context!.createMediaStreamDestination()
    this.context!.createMediaStreamSource(new MediaStream(display.getAudioTracks())).connect(dest)
    this.context!.createMediaStreamSource(mic).connect(dest)
    this.stream = dest.stream
  }

  /** Finish the side recorder and return a self-contained chunk for live transcription. */
  async pullLive(): Promise<Blob | null> {
    if (!this.liveEnabled || this.stopped || !this.stream) return null
    const recorder = this.liveRecorder
    this.liveRecorder = null
    const blob = await this.stopRecorder(recorder, this.liveChunks)
    this.liveChunks = []
    if (!this.stopped) this.openLive()
    return blob && blob.size > 0 ? blob : null
  }

  private openLive() {
    if (!this.stream || this.stopped) return
    this.liveChunks = []
    const recorder = createRecorder(this.stream, this.mime)
    this.mime = recorder.mimeType || this.mime
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) this.liveChunks.push(event.data)
    }
    recorder.start()
    this.liveRecorder = recorder
  }

  private stopRecorder(recorder: MediaRecorder | null, chunks: Blob[]): Promise<Blob | null> {
    if (!recorder || recorder.state === 'inactive') {
      return Promise.resolve(chunks.length ? new Blob(chunks, { type: this.mime }) : null)
    }
    return new Promise((resolve) => {
      recorder.onstop = () => {
        resolve(chunks.length ? new Blob(chunks, { type: this.mime }) : null)
      }
      recorder.stop()
    })
  }

  private openSegment() {
    if (!this.stream || this.stopped) return
    this.segmentChunks = []
    const recorder = createRecorder(this.stream, this.mime)
    this.mime = recorder.mimeType || this.mime
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) this.segmentChunks.push(event.data)
    }
    recorder.start(SLICE_MS)
    this.recorder = recorder
    window.clearTimeout(this.segmentTimer)
    this.segmentTimer = window.setTimeout(() => void this.rotate(), PART_SECONDS * 1000)
  }

  private async rotate() {
    if (this.stopped) return
    await this.finishSegment()
    if (!this.stopped) this.openSegment()
  }

  private finishSegment(): Promise<void> {
    if (this.finishing) return this.finishing
    this.finishing = this.finishSegmentNow().finally(() => {
      this.finishing = null
    })
    return this.finishing
  }

  private finishSegmentNow(): Promise<void> {
    window.clearTimeout(this.segmentTimer)
    const recorder = this.recorder
    this.recorder = null
    if (!recorder || recorder.state === 'inactive') {
      this.pushSegment()
      return Promise.resolve()
    }
    return new Promise((resolve) => {
      recorder.onstop = () => {
        this.pushSegment()
        resolve()
      }
      recorder.stop()
    })
  }

  private pushSegment() {
    if (this.segmentChunks.length === 0) return
    this.parts.push(new Blob(this.segmentChunks, { type: this.mime }))
    this.segmentChunks = []
  }

  private pumpLevel() {
    let last = 0
    const tick = (time: number) => {
      this.raf = requestAnimationFrame(tick)
      if (time - last < 80 || !this.analyser) return
      last = time
      const bins = new Uint8Array(this.analyser.fftSize)
      this.analyser.getByteTimeDomainData(bins)
      let sum = 0
      for (const bin of bins) {
        const centered = (bin - 128) / 128
        sum += centered * centered
      }
      const level = Math.min(1, Math.sqrt(sum / bins.length) * 3.2)
      if (level > 0.04) this.heard = true
      this.onLevel?.(level)
    }
    this.raf = requestAnimationFrame(tick)
  }

  private async requestWake() {
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> }
    }
    if (!nav.wakeLock) return
    try {
      this.wakeLock = await nav.wakeLock.request('screen')
    } catch {
      this.wakeLock = null
    }
  }

  async stop(): Promise<Recording> {
    if (this.stopped) return { parts: [], mime: this.mime, heard: this.heard }
    this.stopped = true
    const live = this.liveRecorder
    this.liveRecorder = null
    this.liveChunks = []
    if (live && live.state !== 'inactive') {
      live.ondataavailable = null
      live.stop()
    }
    await this.finishSegment()
    const parts = this.parts
    this.parts = []
    this.teardown()
    return { parts, mime: this.mime, heard: this.heard }
  }

  cancel() {
    this.stopped = true
    window.clearTimeout(this.segmentTimer)
    if (this.recorder && this.recorder.state !== 'inactive') this.recorder.stop()
    if (this.liveRecorder && this.liveRecorder.state !== 'inactive') this.liveRecorder.stop()
    this.recorder = null
    this.liveRecorder = null
    this.segmentChunks = []
    this.parts = []
    this.teardown()
  }

  private teardown() {
    cancelAnimationFrame(this.raf)
    document.removeEventListener('visibilitychange', this.onVisible)
    void this.wakeLock?.release().catch(() => undefined)
    this.wakeLock = null
    this.onLevel?.(0)
    this.stream?.getTracks().forEach((track) => track.stop())
    for (const stream of this.extraStreams) stream.getTracks().forEach((track) => track.stop())
    this.extraStreams = []
    this.stream = null
    void this.context?.close()
    this.context = null
    this.analyser = null
  }
}

function pickMime(): string {
  const android = typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent)
  const types = android
    ? ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg']
    : ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus']
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') return ''
  for (const type of types) {
    if (MediaRecorder.isTypeSupported(type)) return type
  }
  return ''
}

function createRecorder(stream: MediaStream, mime: string): MediaRecorder {
  const attempts = mime ? [mime, 'audio/mp4', ''] : ['audio/mp4', '']
  let last: unknown
  for (const type of attempts) {
    try {
      return type
        ? new MediaRecorder(stream, { mimeType: type, audioBitsPerSecond: BITRATE })
        : new MediaRecorder(stream)
    } catch (error) {
      last = error
    }
  }
  throw last instanceof Error ? last : new Error('This device cannot record audio in a supported format.')
}

export function micErrorMessage(error: unknown): string {
  const name = error instanceof DOMException ? error.name : ''
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'Microphone permission was blocked. Allow the mic for this site, or upload a file.'
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return 'No microphone was found. You can still upload an audio file.'
  }
  if (error instanceof Error && error.message) return error.message
  return 'The microphone could not be started.'
}

export async function decodeFileTo16k(file: Blob): Promise<Float32Array> {
  const context = new AudioContext()
  try {
    const decoded = await context.decodeAudioData((await file.arrayBuffer()).slice(0))
    const frames = decoded.length
    const mixed = context.createBuffer(1, frames, decoded.sampleRate)
    const channel = mixed.getChannelData(0)
    const count = decoded.numberOfChannels
    for (let c = 0; c < count; c += 1) {
      const data = decoded.getChannelData(c)
      for (let i = 0; i < data.length; i += 1) channel[i] = (channel[i] ?? 0) + (data[i] ?? 0) / count
    }
    return resampleTo16k(new Float32Array(channel), decoded.sampleRate)
  } catch {
    throw new Error(isIosApp() ? 'Vaak couldn’t read that file. Try WAV, MP3, or M4A.' : 'This browser couldn’t decode that file. Try WAV or MP3.')
  } finally {
    await context.close()
  }
}

export function decodeErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message
  return 'That audio file could not be read.'
}
