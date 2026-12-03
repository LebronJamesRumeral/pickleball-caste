import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

type OutboxRecord = {
  id: number
  booking_id: string
  recipient_email: string
  template_key: string
  payload: Record<string, unknown>
  attempt_count: number
}

const htmlEntities: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function escapeHtml(value: unknown) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => htmlEntities[character] ?? character)
}

function jsonResponse(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }
  if (request.method !== 'POST') return jsonResponse(405, { error: 'Method not allowed.' })

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  const resendApiKey = Deno.env.get('RESEND_API_KEY')
  const sender = Deno.env.get('RESEND_FROM_EMAIL')
  if (!supabaseUrl || !serviceRoleKey || !resendApiKey || !sender) {
    return jsonResponse(500, { error: 'Email delivery is not configured.' })
  }

  const token = request.headers.get('Authorization')?.replace(/^Bearer\s+/i, '')
  if (!token) return jsonResponse(401, { error: 'Authentication is required.' })

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: userData, error: authError } = await supabase.auth.getUser(token)
  if (authError || !userData.user) return jsonResponse(401, { error: 'Authentication is invalid.' })

  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', userData.user.id)
    .maybeSingle()
  if (profileError) return jsonResponse(500, { error: 'Administrator access could not be verified.' })
  if (profile?.role !== 'admin') return jsonResponse(403, { error: 'Administrator access is required.' })

  let requestBody: unknown
  try {
    requestBody = await request.json()
  } catch {
    return jsonResponse(400, { error: 'A booking ID is required.' })
  }
  const bookingId = isRecord(requestBody) && typeof requestBody.bookingId === 'string'
    ? requestBody.bookingId
    : ''
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(bookingId)) {
    return jsonResponse(400, { error: 'A valid booking ID is required.' })
  }

  const { data: queuedEmail, error: queueError } = await supabase
    .from('email_outbox')
    .select('id,booking_id,recipient_email,template_key,payload,attempt_count')
    .eq('booking_id', bookingId)
    .eq('template_key', 'booking_confirmation')
    .in('status', ['queued', 'failed'])
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle()
  if (queueError) return jsonResponse(500, { error: 'The booking receipt could not be loaded.' })
  if (!queuedEmail) return jsonResponse(404, { error: 'No queued receipt was found.' })

  const record = queuedEmail as OutboxRecord
  const { data: claimedEmail, error: claimError } = await supabase
    .from('email_outbox')
    .update({ status: 'sending', attempt_count: record.attempt_count + 1, last_error: null })
    .eq('id', record.id)
    .in('status', ['queued', 'failed'])
    .select('id')
    .maybeSingle()
  if (claimError) return jsonResponse(500, { error: 'The booking receipt could not be claimed.' })
  if (!claimedEmail) return jsonResponse(409, { error: 'The booking receipt is already being sent.' })

  const payload = record.payload
  const name = escapeHtml(payload.customer_name)
  const date = escapeHtml(payload.booking_date)
  const start = escapeHtml(payload.start_time)
  const end = escapeHtml(payload.end_time)
  const court = escapeHtml(payload.court_number)
  const service = escapeHtml(payload.service_name)
  const amount = Number(payload.amount)
  const amountLabel = Number.isFinite(amount) ? `₱${amount.toLocaleString('en-PH')}` : '—'
  const html = `<div style="font-family:Arial,sans-serif;color:#140b2e"><h1>RALLY 7 booking receipt</h1><p>Hello ${name}, your booking is approved.</p><p><strong>${service}</strong><br>${date}<br>${start} – ${end}<br>Court ${court}<br>Total: ${amountLabel}</p></div>`

  let providerResponse: Response
  try {
    providerResponse = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: sender,
        to: [record.recipient_email],
        subject: 'Your RALLY 7 booking receipt',
        html,
      }),
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Email provider request failed.'
    const { error: saveError } = await supabase
      .from('email_outbox')
      .update({ status: 'failed', last_error: message.slice(0, 1000) })
      .eq('id', record.id)
    if (saveError) return jsonResponse(500, { error: 'Email delivery failed and the failure could not be recorded.' })
    return jsonResponse(502, { error: 'The receipt email could not be delivered.' })
  }

  if (!providerResponse.ok) {
    const providerMessage = (await providerResponse.text()).slice(0, 1000)
    const { error: saveError } = await supabase
      .from('email_outbox')
      .update({ status: 'failed', last_error: providerMessage || `Email provider returned ${providerResponse.status}.` })
      .eq('id', record.id)
    if (saveError) return jsonResponse(500, { error: 'Email delivery failed and the failure could not be recorded.' })
    return jsonResponse(502, { error: 'The receipt email could not be delivered.' })
  }

  const { error: sentError } = await supabase
    .from('email_outbox')
    .update({ status: 'sent', sent_at: new Date().toISOString(), last_error: null })
    .eq('id', record.id)
  if (sentError) return jsonResponse(500, { error: 'The email was sent, but its delivery status could not be saved.' })

  return jsonResponse(200, { sent: true })
})