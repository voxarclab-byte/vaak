// Sends a Recall.ai bot. The caller's key is used once and not stored.
// Deploy: supabase functions deploy recall-bot --no-verify-jwt
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: cors })
  const body = await request.json().catch(() => ({}))
  const meetingUrl = String(body.meetingUrl || '')
  const recallKey = String(body.recallKey || body.apiKey || '')
  const region = String(body.region || 'us-west-2')
  if (!meetingUrl || !recallKey) {
    return Response.json({ error: 'meetingUrl and recallKey are required.' }, { status: 400, headers: cors })
  }
  const response = await fetch(`https://${region}.recall.ai/api/v1/bot/`, {
    method: 'POST',
    headers: { Authorization: `Token ${recallKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ meeting_url: meetingUrl, bot_name: 'Vaak' }),
  })
  const payload = await response.json().catch(() => ({}))
  return Response.json(
    { id: payload.id, status: payload.status || 'joining', error: response.ok ? undefined : payload.detail || payload.error },
    { status: response.status, headers: cors },
  )
})
