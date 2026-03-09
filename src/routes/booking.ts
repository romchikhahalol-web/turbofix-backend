import { Router, type Request, type Response, type NextFunction } from 'express'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

export const bookingRouter = Router()

// ── Types ─────────────────────────────────────────────────────────────────────

interface BookingPayload {
  categoryId?: string
  categoryLabel: string
  vehicleFields?: Record<string, string>
  preferredDate: string
  preferredTime: string
  name: string
  phone: string
  comment?: string
  telegramUserId?: number
  telegramUsername?: string
}

interface BookingRow {
  id?: string
  category_id: string | null
  category_label: string
  vehicle_fields: Record<string, string>
  preferred_date: string
  preferred_time: string
  client_name: string
  client_phone: string
  comment: string | null
  telegram_user_id: number | null
  telegram_username: string | null
  status: 'new'
  created_at: string
}

// ── Supabase ──────────────────────────────────────────────────────────────────

let _supabase: SupabaseClient | null = null

function getSupabase(): SupabaseClient | null {
  if (_supabase) return _supabase
  const url = process.env.SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_KEY
  if (!url || !key) return null
  _supabase = createClient(url, key)
  return _supabase
}

// ── Telegram ──────────────────────────────────────────────────────────────────

/**
 * Escapes user-supplied content before embedding in a Telegram HTML message.
 * Without this a user could inject arbitrary HTML tags into admin notifications.
 * Spec: https://core.telegram.org/bots/api#html-style
 */
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

async function sendTelegramNotification(booking: BookingRow, bookingId: string): Promise<void> {
  const token  = process.env.TELEGRAM_BOT_TOKEN
  const chatId = process.env.TELEGRAM_ADMIN_CHAT_ID
  if (!token || !chatId) {
    console.warn('[telegram] TELEGRAM_BOT_TOKEN or TELEGRAM_ADMIN_CHAT_ID not set — skipping notification')
    return
  }

  const vf = booking.vehicle_fields
  const vehicleParts = [vf['brand'], vf['model'], vf['year'] ? `(${vf['year']})` : '', vf['plate'] ? `· ${vf['plate']}` : '']
  const vehicleLine = vehicleParts.filter(Boolean).map(escapeHtml).join(' ')

  const lines: string[] = [
    `🔔 <b>Новая заявка #${escapeHtml(bookingId)}</b>`,
    '',
    `🔧 <b>Услуга:</b> ${escapeHtml(booking.category_label)}`,
  ]
  if (vehicleLine) lines.push(`🚗 <b>Объект:</b> ${vehicleLine}`)
  lines.push(`📅 <b>Дата:</b> ${escapeHtml(booking.preferred_date)} в ${escapeHtml(booking.preferred_time)}`)
  lines.push(`👤 <b>Клиент:</b> ${escapeHtml(booking.client_name)}`)
  lines.push(`📞 <b>Телефон:</b> ${escapeHtml(booking.client_phone)}`)
  if (booking.comment) lines.push(`💬 <b>Комментарий:</b> ${escapeHtml(booking.comment)}`)
  if (booking.telegram_username) lines.push(`🤖 <b>Telegram:</b> @${escapeHtml(booking.telegram_username)}`)

  const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text: lines.join('\n'),
      parse_mode: 'HTML',
    }),
  })

  if (!res.ok) {
    const body = await res.text()
    console.error(`[telegram] sendMessage failed: ${res.status} ${body}`)
  }
}

// ── Validation ────────────────────────────────────────────────────────────────

const REQUIRED_FIELDS: (keyof BookingPayload)[] = [
  'categoryLabel',
  'preferredDate',
  'preferredTime',
  'name',
  'phone',
]

function validatePayload(body: unknown): { data: BookingPayload; errors: string[] } | { data: null; errors: string[] } {
  if (!body || typeof body !== 'object') {
    return { data: null, errors: ['Request body must be a JSON object'] }
  }

  const b = body as Record<string, unknown>
  const errors: string[] = []

  for (const field of REQUIRED_FIELDS) {
    if (!b[field] || typeof b[field] !== 'string' || !(b[field] as string).trim()) {
      errors.push(`Missing or empty required field: ${field}`)
    }
  }

  if (errors.length > 0) return { data: null, errors }

  return {
    data: {
      categoryId:       typeof b['categoryId'] === 'string'       ? b['categoryId']       : undefined,
      categoryLabel:    b['categoryLabel']    as string,
      vehicleFields:    typeof b['vehicleFields'] === 'object' && b['vehicleFields'] !== null
                          ? (b['vehicleFields'] as Record<string, string>)
                          : {},
      preferredDate:    b['preferredDate']    as string,
      preferredTime:    b['preferredTime']    as string,
      name:             b['name']             as string,
      phone:            b['phone']            as string,
      comment:          typeof b['comment']          === 'string' ? b['comment']          : undefined,
      telegramUserId:   typeof b['telegramUserId']   === 'number' ? b['telegramUserId']   : undefined,
      telegramUsername: typeof b['telegramUsername'] === 'string' ? b['telegramUsername'] : undefined,
    },
    errors: [],
  }
}

// ── Admin middleware ──────────────────────────────────────────────────────────

function requireAdminKey(req: Request, res: Response, next: NextFunction): void {
  const adminKey = process.env.ADMIN_API_KEY
  if (!adminKey) {
    res.status(503).json({ error: 'Admin access not configured on this server' })
    return
  }
  const provided = req.headers['x-admin-key']
  if (provided !== adminKey) {
    res.status(401).json({ error: 'Unauthorized' })
    return
  }
  next()
}

// ── POST /api/bookings ────────────────────────────────────────────────────────

bookingRouter.post('/', async (req: Request, res: Response): Promise<void> => {
  const validated = validatePayload(req.body)

  if (!validated.data) {
    res.status(400).json({ error: 'Validation failed', details: validated.errors })
    return
  }

  const payload = validated.data

  const booking: BookingRow = {
    category_id:      payload.categoryId   ?? null,
    category_label:   payload.categoryLabel,
    vehicle_fields:   payload.vehicleFields ?? {},
    preferred_date:   payload.preferredDate,
    preferred_time:   payload.preferredTime,
    client_name:      payload.name,
    client_phone:     payload.phone,
    comment:          payload.comment?.trim() || null,
    telegram_user_id: payload.telegramUserId   ?? null,
    telegram_username:payload.telegramUsername ?? null,
    status:           'new',
    created_at:       new Date().toISOString(),
  }

  // ── Persist to Supabase ──────────────────────────────────────────────────
  let bookingId = `demo-${Date.now()}`
  const supabase = getSupabase()

  if (supabase) {
    const { data, error } = await supabase
      .from('bookings')
      .insert(booking)
      .select('id')
      .single()

    if (error) {
      console.error('[supabase] insert error:', error.message)
      res.status(500).json({ error: 'Не удалось сохранить заявку. Попробуйте ещё раз.' })
      return
    }

    bookingId = data.id as string
  } else {
    console.log('[demo] Supabase not configured — booking not persisted:', booking)
  }

  // ── Notify admin via Telegram ─────────────────────────────────────────────
  // Fire-and-forget: a failed notification must not fail the client response.
  sendTelegramNotification(booking, bookingId).catch(err => {
    console.error('[telegram] notification error:', (err as Error).message)
  })

  res.status(201).json({ success: true, bookingId })
})

// ── GET /api/bookings ─────────────────────────────────────────────────────────
// Protected. Call with header: x-admin-key: <ADMIN_API_KEY>

bookingRouter.get('/', requireAdminKey, async (_req: Request, res: Response): Promise<void> => {
  const supabase = getSupabase()

  if (!supabase) {
    res.json({ bookings: [], demo: true, message: 'Supabase not configured' })
    return
  }

  const { data, error } = await supabase
    .from('bookings')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(100)

  if (error) {
    console.error('[supabase] select error:', error.message)
    res.status(500).json({ error: error.message })
    return
  }

  res.json({ bookings: data, total: data.length })
})
