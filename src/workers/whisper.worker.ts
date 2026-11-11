import ortMjs from '../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.mjs?url'
import ortWasm from '../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.wasm?url'
import { friendlyModelError, configureBrowserRuntime, transcribeClip } from '../lib/whisper.ts'
import type { WorkerRequest, WorkerResponse } from '../lib/types.ts'

interface WorkerScope {
  onmessage: ((this: WorkerScope, event: MessageEvent<WorkerRequest>) => unknown) | null
  postMessage(message: WorkerResponse): void
}

const scope = self as unknown as WorkerScope

let busy = false

scope.onmessage = async (event) => {
  const message = event.data
  if (busy) {
    scope.postMessage({ id: message.id, type: 'error', message: 'The speech model is already working.' })
    return
  }
  busy = true
  try {
    configureBrowserRuntime(new URL(ortWasm, self.location.href).href, new URL(ortMjs, self.location.href).href)
    const transcript = await transcribeClip(message.model, message.audio, message.language, (status) => {
      scope.postMessage({ id: message.id, type: 'status', ...status })
    })
    scope.postMessage({ id: message.id, type: 'result', transcript })
  } catch (error) {
    scope.postMessage({ id: message.id, type: 'error', message: friendlyModelError(error) })
  } finally {
    busy = false
  }
}
