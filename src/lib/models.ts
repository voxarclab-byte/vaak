import type { BrowserModelId } from './types.ts'

export const BROWSER_MODELS: Record<
  BrowserModelId,
  { id: string; label: string; size: string; detail: string }
> = {
  tiny: {
    id: 'onnx-community/whisper-tiny',
    label: 'Tiny',
    size: '42 MB',
    detail: 'Fastest. Fine for clear English, weak on Hindi and Tamil.',
  },
  base: {
    id: 'onnx-community/whisper-base',
    label: 'Base',
    size: 'About 150 MB',
    detail: 'A quicker download. Better Hindi than Tiny, still shaky Tamil.',
  },
  small: {
    id: 'onnx-community/whisper-small',
    label: 'Small',
    size: '240 MB',
    detail: 'Recommended. Best local accuracy for Hindi and Tamil.',
  },
}
