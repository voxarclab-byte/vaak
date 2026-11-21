const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: cors })
  const body = await request.json().catch(() => ({}))
  const botId = String(body.botId || '')
  const recallKey = String(body.apiKey || body.recallKey || '')
  const region = String(body.region || 'us-west-2')
  if (!botId || !recallKey) {
    return Response.json({ error: 'botId and apiKey are required.' }, { status: 400, headers: cors })
  }
  const response = await fetch(`https://${region}.recall.ai/api/v1/bot/${botId}/`, {
    headers: { Authorization: `Token ${recallKey}`, accept: 'application/json' },
  })
  const payload = await response.json().catch(() => ({}))
  const status = payload.status_changes?.at(-1)?.code || payload.status || 'unknown'
  const words = Array.isArray(payload.transcript) ? payload.transcript.map((row) => row.words?.map((word) => word.text).join(' ') || row.text || '').join(' ') : ''
  return Response.json({ id: botId, status, text: words }, { status: response.ok ? 200 : response.status, headers: cors })
})
