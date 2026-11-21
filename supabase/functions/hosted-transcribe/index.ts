// Proxies transcription with the OWNER's Groq key. Off unless GROQ_API_KEY is set on the function.
// Free quota: 8 requests per user per UTC day. plan = 'pro' skips the cap (no payment code).
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
}
const FREE_DAILY = 8

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: cors })
  const groqKey = Deno.env.get('GROQ_API_KEY')
  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!groqKey || !supabaseUrl || !serviceKey) {
    return Response.json({ error: 'Hosted mode is not configured.' }, { status: 404, headers: cors })
  }
  const jwt = (request.headers.get('Authorization') || '').replace('Bearer ', '')
  const userResponse = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${jwt}` },
  })
  if (!userResponse.ok) return Response.json({ error: 'Sign in required.' }, { status: 401, headers: cors })
  const user = await userResponse.json()
  const profile = await fetch(`${supabaseUrl}/rest/v1/profiles?id=eq.${user.id}&select=plan`, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` },
  }).then((response) => response.json())
  const plan = profile?.[0]?.plan || 'free'
  const day = new Date().toISOString().slice(0, 10)
  if (plan !== 'pro') {
    const usage = await fetch(`${supabaseUrl}/rest/v1/hosted_usage?user_id=eq.${user.id}&day=eq.${day}&select=requests`, {
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` },
    }).then((response) => response.json())
    const count = usage?.[0]?.requests || 0
    if (count >= FREE_DAILY) {
      return Response.json({ error: 'Free daily quota reached.', plan }, { status: 429, headers: cors })
    }
    await fetch(`${supabaseUrl}/rest/v1/hosted_usage`, {
      method: 'POST',
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates' },
      body: JSON.stringify({ user_id: user.id, day, requests: count + 1 }),
    })
  }
  const form = await request.formData()
  form.set('model', 'whisper-large-v3')
  const groq = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${groqKey}` },
    body: form,
  })
  const payload = await groq.json().catch(() => ({}))
  return Response.json({ ...payload, plan }, { status: groq.status, headers: cors })
})
