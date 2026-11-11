import { encodeWav } from './wav.ts'
import { SAMPLE_RATE } from './text.ts'

const WORKLET_SOURCE = `
class VaakRecorder extends AudioWorkletProcessor {
  constructor() {
    super()
    this.parts = []
    this.count = 0
    this.port.onmessage = () => this.flush(true)
  }
  flush(final) {
    if (this.count === 0) {
      if (final) this.port.postMessage({ type: 'flushed' })
      return
    }
    const merged = new Float32Array(this.count)
    let offset = 0
    for (const part of this.parts) {
      merged.set(part, offset)
      offset += part.length
    }
    this.parts = []
    this.count = 0
    this.port.postMessage({ type: final ? 'flushed' : 'chunk', samples: merged }, [merged.buffer])
  }
  process(inputs) {
    const channel = inputs[0] && inputs[0][0]
    if (channel && channel.length) {
      const copy = new Float32Array(channel)
      this.parts.push(copy)
      this.count += copy.length
      if (this.count >= sampleRate / 5) this.flush(false)
    }
    return true
  }
}
registerProcessor('vaak-recorder', VaakRecorder)
`

function concatFloat32(chunks: Float32Array[]): Float32Array {
  const length = chunks.reduce((sum, chunk) => sum + chunk.length, 0)
  const out = new Float32Array(length)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.length
  }
  return out
}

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

export class MicRecorder {
  private context: AudioContext | null = null
  private stream: MediaStream | null = null
  private chunks: Float32Array[] = []
  private node: AudioWorkletNode | ScriptProcessorNode | null = null
  private raf = 0
  private onLevel: ((level: number) => void) | null = null
  private analyser: AnalyserNode | null = null
  private flushWait: (() => void) | null = null
  private stopped = false

  async start(onLevel: (level: number) => void) {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('This browser cannot use a microphone. Upload a file instead.')
    }
    this.onLevel = onLevel
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
    })
    this.context = new AudioContext()
    await this.context.resume()
    const source = this.context.createMediaStreamSource(this.stream)
    this.analyser = this.context.createAnalyser()
    this.analyser.fftSize = 1024
    const mute = this.context.createGain()
    mute.gain.value = 0
    source.connect(this.analyser)

    try {
      const blob = new Blob([WORKLET_SOURCE], { type: 'application/javascript' })
      const url = URL.createObjectURL(blob)
      await this.context.audioWorklet.addModule(url)
      URL.revokeObjectURL(url)
      const worklet = new AudioWorkletNode(this.context, 'vaak-recorder')
      worklet.port.onmessage = (event: MessageEvent<{ type?: string; samples?: Float32Array }>) => {
        const data = event.data
        if (data.samples) this.chunks.push(data.samples)
        if (data.type === 'flushed') this.flushWait?.()
      }
      this.analyser.connect(worklet)
      worklet.connect(mute)
      this.node = worklet
    } catch {
      const processor = this.context.createScriptProcessor(4096, 1, 1)
      processor.onaudioprocess = (event) => {
        this.chunks.push(new Float32Array(event.inputBuffer.getChannelData(0)))
      }
      this.analyser.connect(processor)
      processor.connect(mute)
      this.node = processor
    }
    mute.connect(this.context.destination)
    this.pumpLevel()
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
      this.onLevel?.(Math.min(1, Math.sqrt(sum / bins.length) * 3.2))
    }
    this.raf = requestAnimationFrame(tick)
  }

  async stop(): Promise<{ pcm: Float32Array; wav: Blob }> {
    if (this.stopped) return { pcm: new Float32Array(), wav: encodeWav(new Float32Array()) }
    this.stopped = true
    const rate = this.context?.sampleRate ?? SAMPLE_RATE
    if (this.node instanceof AudioWorkletNode) {
      const flushed = new Promise<void>((resolve) => {
        this.flushWait = resolve
      })
      this.node.port.postMessage('flush')
      await Promise.race([flushed, new Promise((resolve) => setTimeout(resolve, 700))])
    }
    this.teardown()
    const pcm = await resampleTo16k(concatFloat32(this.chunks), rate)
    this.chunks = []
    return { pcm, wav: encodeWav(pcm, SAMPLE_RATE) }
  }

  cancel() {
    this.stopped = true
    this.teardown()
    this.chunks = []
  }

  private teardown() {
    cancelAnimationFrame(this.raf)
    this.onLevel?.(0)
    this.stream?.getTracks().forEach((track) => track.stop())
    this.stream = null
    void this.context?.close()
    this.context = null
    this.node = null
    this.analyser = null
  }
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
    throw new Error('This browser couldn’t decode that file. Try WAV or MP3.')
  } finally {
    await context.close()
  }
}

export function decodeErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message
  return 'That audio file could not be read.'
}
