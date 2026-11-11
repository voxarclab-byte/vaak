import ortMjs from '../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.mjs?url'
import ortWasm from '../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.wasm?url'
import { friendlyModelError, configureBrowserRuntime, WindowSession } from '../lib/whisper.ts'
import type { WorkerRequest, WorkerResponse } from '../lib/types.ts'

interface WorkerScope {
  onmessage: ((this: WorkerScope, event: MessageEvent<WorkerRequest>) => unknown) | null
  postMessage(message: WorkerResponse): void
}

const scope = self as unknown as WorkerScope

let session: WindowSession | null = null
let activeId = 0
const queue: WorkerRequest[] = []
let pumping = false

scope.onmessage = (event) => {
  queue.push(event.data)
  void pump()
}

async function pump() {
  if (pumping) return
  pumping = true
  try {
    while (queue.length > 0) {
      const message = queue.shift()
      if (message) await handle(message)
    }
  } finally {
    pumping = false
    if (queue.length > 0) void pump()
  }
}

async function handle(message: WorkerRequest) {
  const id = message.type === 'finish' ? activeId : message.id
  try {
    if (message.type === 'begin') {
      await session?.dispose()
      activeId = message.id
      configureBrowserRuntime(new URL(ortWasm, self.location.href).href, new URL(ortMjs, self.location.href).href)
      session = new WindowSession(message.model, message.language, message.durationSec, (status) => {
        scope.postMessage({ id: message.id, type: 'status', ...status })
      })
      scope.postMessage({ id: message.id, type: 'ack' })
      return
    }
    if (!session || id !== activeId) {
      scope.postMessage({ id, type: 'error', message: 'The speech model is not ready.' })
      return
    }
    if (message.type === 'window') {
      await session.push(message.audio, message.index, message.total, message.offsetSec)
      scope.postMessage({ id, type: 'ack' })
      return
    }
    const transcript = await session.finish()
    scope.postMessage({ id, type: 'result', transcript })
  } catch (error) {
    scope.postMessage({ id, type: 'error', message: friendlyModelError(error) })
  } finally {
    if (message.type === 'finish') {
      await session?.dispose()
      session = null
    }
  }
}
