export const THIRD_PARTY_PROCESSORS = ['Groq', 'OpenAI', 'Gemini', 'AssemblyAI', 'Deepgram', 'Recall'] as const

const STORAGE_KEY = 'vaak.third-party-consent.v1'

export function consentCopy(): string {
  const names = THIRD_PARTY_PROCESSORS.join(', ')
  return `Vaak transcribes on this device unless you agree to send audio. ${names} receive audio or a meeting only after you tap agree. Nothing is sent if you decline.`
}

export function hasThirdPartyConsent(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'yes'
  } catch {
    return false
  }
}

type Waiter = (allowed: boolean) => void

const waiters: Waiter[] = []
const listeners = new Set<(pending: boolean) => void>()
let declinedThisSession = false

function notify(pending: boolean) {
  for (const listener of listeners) listener(pending)
}

export function subscribeConsent(listener: (pending: boolean) => void): () => void {
  listeners.add(listener)
  if (waiters.length > 0) listener(true)
  return () => {
    listeners.delete(listener)
  }
}

export function ensureThirdPartyConsent(): Promise<boolean> {
  if (hasThirdPartyConsent()) return Promise.resolve(true)
  if (declinedThisSession) return Promise.resolve(false)
  return new Promise((resolve) => {
    waiters.push(resolve)
    notify(true)
  })
}

export function settleThirdPartyConsent(allowed: boolean) {
  if (allowed) {
    declinedThisSession = false
    try {
      localStorage.setItem(STORAGE_KEY, 'yes')
    } catch {
      // The choice still applies to this session.
    }
  } else {
    declinedThisSession = true
  }
  const pending = waiters.splice(0, waiters.length)
  notify(false)
  for (const resolve of pending) resolve(allowed)
}

export class ConsentDeclined extends Error {
  constructor() {
    super('Vaak did not send the audio. It stays on this device.')
    this.name = 'ConsentDeclined'
  }
}
