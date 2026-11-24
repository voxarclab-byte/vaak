import type { RecallRegion } from './types.ts'
import { cloudConfig } from './cloud.ts'
import { ensureThirdPartyConsent } from './consent.ts'

export type RecallBot = { id: string; status: string; text: string }

export async function sendRecallBot(options: {
  meetingUrl: string
  apiKey: string
  region: RecallRegion
  signal?: AbortSignal
}): Promise<RecallBot> {
  const key = options.apiKey.trim()
  if (!key) throw new Error('Add a Recall.ai API key in Settings. It stays in this browser.')
  if (!/^https?:\/\//.test(options.meetingUrl.trim())) throw new Error('Paste a full Zoom, Meet, or Teams link.')
  if (!(await ensureThirdPartyConsent())) throw new Error('The meeting link was not sent.')
  if (cloudConfig.url) return viaFunction('recall-bot', options)
  return direct(options, key)
}

export async function recallTranscript(options: {
  botId: string
  apiKey: string
  region: RecallRegion
  signal?: AbortSignal
}): Promise<RecallBot> {
  const key = options.apiKey.trim()
  if (cloudConfig.url) return viaFunction('recall-status', options)
  const response = await fetch(`https://${options.region}.recall.ai/api/v1/bot/${options.botId}/`, {
    signal: options.signal,
    headers: { Authorization: `Token ${key}`, accept: 'application/json' },
  })
  if (!response.ok) throw new Error(corsOrStatus(response.status))
  const body = (await response.json()) as { id?: string; status_changes?: Array<{ code?: string }>; status?: string }
  const status = body.status_changes?.at(-1)?.code || body.status || 'unknown'
  return { id: body.id || options.botId, status, text: '' }
}

async function direct(
  options: { meetingUrl: string; region: RecallRegion; signal?: AbortSignal },
  key: string,
): Promise<RecallBot> {
  let response: Response
  try {
    response = await fetch(`https://${options.region}.recall.ai/api/v1/bot/`, {
      method: 'POST',
      signal: options.signal,
      headers: { Authorization: `Token ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ meeting_url: options.meetingUrl.trim(), bot_name: 'Vaak' }),
    })
  } catch {
    throw new Error('The browser could not reach Recall.ai. Deploy the recall-bot edge function from SETUP.md, then set the Supabase URL.')
  }
  if (!response.ok) throw new Error(corsOrStatus(response.status))
  const body = (await response.json()) as { id?: string; status?: string }
  if (!body.id) throw new Error('Recall.ai did not return a bot id.')
  return { id: body.id, status: body.status || 'joining', text: '' }
}

async function viaFunction(name: string, body: unknown): Promise<RecallBot> {
  const response = await fetch(`${cloudConfig.url}/functions/v1/${name}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: cloudConfig.anonKey,
      Authorization: `Bearer ${cloudConfig.anonKey}`,
    },
    body: JSON.stringify(body),
  })
  const payload = (await response.json().catch(() => null)) as { id?: string; status?: string; text?: string; error?: string } | null
  if (!response.ok) throw new Error(payload?.error || `Recall helper failed (${response.status}).`)
  return { id: payload?.id || '', status: payload?.status || 'unknown', text: payload?.text || '' }
}

function corsOrStatus(status: number): string {
  if (status === 0) return 'Recall.ai blocked the browser. Use the edge function in SETUP.md.'
  return `Recall.ai returned ${status}.`
}
