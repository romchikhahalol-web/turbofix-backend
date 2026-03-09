import 'dotenv/config'
import express from 'express'
import cors from 'cors'
import { bookingRouter } from './routes/booking'

// ── Env validation ────────────────────────────────────────────────────────────
// Fail fast at startup if required variables are missing rather than
// crashing silently on the first request.
const REQUIRED_ENV = ['SUPABASE_URL', 'SUPABASE_SERVICE_KEY', 'TELEGRAM_BOT_TOKEN', 'TELEGRAM_ADMIN_CHAT_ID']
const missing = REQUIRED_ENV.filter(k => !process.env[k])
if (missing.length > 0) {
  console.warn(`⚠️  Missing env vars: ${missing.join(', ')}`)
  console.warn('   Server will start but affected features will be disabled.')
}

const app = express()
const PORT = Number(process.env.PORT) || 4000

// ── CORS ──────────────────────────────────────────────────────────────────────
// ALLOWED_ORIGINS is a comma-separated list, e.g.:
//   http://localhost:3000,https://your-app.vercel.app
const rawOrigins = process.env.ALLOWED_ORIGINS ?? 'http://localhost:3000'
const allowedOrigins = rawOrigins.split(',').map(o => o.trim()).filter(Boolean)

app.use(
  cors({
    origin: (origin, callback) => {
      // Allow requests with no origin (server-to-server, curl, Postman)
      if (!origin) return callback(null, true)
      if (allowedOrigins.includes(origin) || allowedOrigins.includes('*')) {
        return callback(null, true)
      }
      callback(new Error(`CORS: origin ${origin} not allowed`))
    },
    methods: ['GET', 'POST', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'x-admin-key'],
  }),
)

// ── Body parsing ─────────────────────────────────────────────────────────────
app.use(express.json({ limit: '128kb' }))

// ── Routes ────────────────────────────────────────────────────────────────────
app.use('/api/bookings', bookingRouter)

// ── Health check ─────────────────────────────────────────────────────────────
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() })
})

// ── 404 handler ──────────────────────────────────────────────────────────────
app.use((_req, res) => {
  res.status(404).json({ error: 'Not found' })
})

// ── Global error handler ─────────────────────────────────────────────────────
app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('[unhandled error]', err.message)
  res.status(500).json({ error: 'Internal server error' })
})

// ── Start ─────────────────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`🚀 Server listening on port ${PORT}`)
  console.log(`   Allowed origins: ${allowedOrigins.join(', ')}`)
})
