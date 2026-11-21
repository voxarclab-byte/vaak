const env = import.meta.env

/** Present only when the site is built with these Vite env vars. Never hardcoded. */
export const cloudConfig = {
  url: env?.VITE_SUPABASE_URL?.replace(/\/$/, '') || '',
  anonKey: env?.VITE_SUPABASE_ANON_KEY || '',
  hosted: env?.VITE_HOSTED_MODE === 'true',
}

export function cloudEnabled(): boolean {
  return cloudConfig.url.length > 0 && cloudConfig.anonKey.length > 0
}

export function hostedEnabled(): boolean {
  return cloudEnabled() && cloudConfig.hosted
}

const SESSION_KEY = 'vaak.cloud.session'

export type CloudSession = { accessToken: string; email: string; userId: string }

export function loadSession(): CloudSession | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as CloudSession
    if (!parsed.accessToken || !parsed.userId) return null
    return parsed
  } catch {
    return null
  }
}

export function saveSession(session: CloudSession | null) {
  if (!session) localStorage.removeItem(SESSION_KEY)
  else localStorage.setItem(SESSION_KEY, JSON.stringify(session))
}

export async function sendMagicLink(email: string): Promise<void> {
  if (!cloudEnabled()) throw new Error('Cloud sign-in is off. See SETUP.md.')
  const response = await fetch(`${cloudConfig.url}/auth/v1/otp`, {
    method: 'POST',
    headers: { apikey: cloudConfig.anonKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, create_user: true }),
  })
  if (!response.ok) throw new Error('The magic link could not be sent.')
}

export function googleSignInUrl(): string {
  const redirect = encodeURIComponent(window.location.origin + window.location.pathname)
  return `${cloudConfig.url}/auth/v1/authorize?provider=google&redirect_to=${redirect}`
}

export async function captureSessionFromUrl(): Promise<CloudSession | null> {
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''))
  const accessToken = hash.get('access_token')
  if (!accessToken || !cloudEnabled()) return null
  const response = await fetch(`${cloudConfig.url}/auth/v1/user`, {
    headers: { apikey: cloudConfig.anonKey, Authorization: `Bearer ${accessToken}` },
  })
  if (!response.ok) return null
  const user = (await response.json()) as { id?: string; email?: string }
  if (!user.id) return null
  const session = { accessToken, email: user.email || '', userId: user.id }
  saveSession(session)
  return session
}
