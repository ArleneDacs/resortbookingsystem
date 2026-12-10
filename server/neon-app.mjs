import express from 'express'
import cors from 'cors'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import multer from 'multer'
import nodemailer from 'nodemailer'
import { z } from 'zod'
import pg from 'pg'
import dotenv from 'dotenv'
import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const rootDir = path.resolve(__dirname, '..')
dotenv.config({ path: process.env.ROMES_DOTENV_PATH || path.join(rootDir, '.env.local') })
const { Pool } = pg
const pool = new Pool({ connectionString: process.env.DATABASE_URL || process.env.POSTGRES_URL, ssl: { rejectUnauthorized: false }, max: 3 })
const jwtSecret = process.env.ROMES_JWT_SECRET || 'local-development-secret-change-before-deploying'
const adminEmail = process.env.ROMES_ADMIN_EMAIL || 'admin@romesvilla.local'
const adminPassword = process.env.ROMES_ADMIN_PASSWORD || 'ChangeMe123!'
const publicWebUrl = process.env.ROMES_PUBLIC_URL || 'https://romes-villa-resort-booking.vercel.app'
const statusValues = ['pending_payment', 'for_verification', 'confirmed', 'rejected', 'cancelled', 'completed', 'expired']
const activeBookingStatuses = ['pending_payment', 'for_verification', 'confirmed']
const loginAttempts = new Map()
let readyPromise
let emailTransport

const now = () => new Date()
const json = (value) => JSON.stringify(value ?? null)
const toIso = (value) => value instanceof Date ? value.toISOString() : value
const isValidDate = (value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
}
const dateOffset = (date, days) => {
  const value = new Date(`${date}T00:00:00Z`)
  value.setUTCDate(value.getUTCDate() + days)
  return value.toISOString().slice(0, 10)
}
const dateRange = (from, to) => {
  const result = []
  const cursor = new Date(`${from}T00:00:00Z`)
  const end = new Date(`${to}T00:00:00Z`)
  while (cursor <= end && result.length < 370) {
    result.push(cursor.toISOString().slice(0, 10))
    cursor.setUTCDate(cursor.getUTCDate() + 1)
  }
  return result
}

async function rows(sql, params = [], client = pool) {
  const result = await client.query(sql, params)
  return result.rows
}

async function one(sql, params = [], client = pool) {
  return (await rows(sql, params, client))[0] ?? null
}

async function withTransaction(callback) {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const result = await callback(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {})
    throw error
  } finally {
    client.release()
  }
}

async function initializeDatabase() {
  if (!process.env.DATABASE_URL && !process.env.POSTGRES_URL) throw new Error('DATABASE_URL is not configured on this deployment.')
  await pool.query('SELECT 1 FROM roles LIMIT 1')
}

async function ensureReady() {
  if (!readyPromise) readyPromise = initializeDatabase().catch((error) => { readyPromise = null; throw error })
  return readyPromise
}

async function readSetting(key, fallback = '') {
  return (await one('SELECT value FROM resort_settings WHERE key = $1', [key]))?.value ?? fallback
}

async function activity(userId, action, subjectType, subjectId, metadata = {}, client = pool) {
  await client.query('INSERT INTO activity_logs (user_id, action, subject_type, subject_id, metadata, created_at) VALUES ($1, $2, $3, $4, $5::jsonb, $6)', [userId ?? null, action, subjectType, subjectId ?? null, json(metadata), now()])
}

function packagePricing(packageRow, pricingDate = new Date().toISOString().slice(0, 10)) {
  const basePrice = Number(packageRow.base_price)
  const promoType = packageRow.promo_type || 'none'
  const promoValue = Number(packageRow.promo_value || 0)
  const startsOn = packageRow.promo_start_date ? String(packageRow.promo_start_date).slice(0, 10) : null
  const endsOn = packageRow.promo_end_date ? String(packageRow.promo_end_date).slice(0, 10) : null
  const active = promoType !== 'none' && promoValue > 0 && (!startsOn || pricingDate >= startsOn) && (!endsOn || pricingDate <= endsOn)
  const discountAmount = active ? promoType === 'percent' ? Math.min(basePrice, Number((basePrice * promoValue / 100).toFixed(2))) : Math.min(basePrice, Number(promoValue.toFixed(2))) : 0
  return { basePrice, promoType, promoValue, active, discountAmount, finalPrice: Number(Math.max(0, basePrice - discountAmount).toFixed(2)) }
}

async function publicPackage(packageRow, pricingDate) {
  const pricing = packagePricing(packageRow, pricingDate)
  const inclusions = await rows('SELECT label FROM package_inclusions WHERE package_id = $1 ORDER BY sort_order, id', [packageRow.id])
  return { id: Number(packageRow.id), slug: packageRow.slug, name: packageRow.name, descriptor: packageRow.description, price: pricing.finalPrice, basePrice: pricing.basePrice, priceLabel: packageRow.price_label || 'Starting price', capacity: Number(packageRow.capacity), scheduleType: packageRow.schedule_type, checkInTime: packageRow.check_in_time || (packageRow.schedule_type === 'overnight' ? '14:00' : '09:00'), checkOutTime: packageRow.check_out_time || (packageRow.schedule_type === 'overnight' ? '11:00' : '18:00'), imagePath: packageRow.image_path, isActive: Boolean(packageRow.is_active), inclusions: inclusions.map((item) => item.label), promo: { active: pricing.active, name: packageRow.promo_name || '', type: pricing.promoType, value: pricing.promoValue, startsOn: packageRow.promo_start_date || null, endsOn: packageRow.promo_end_date || null, discountAmount: pricing.discountAmount, finalPrice: pricing.finalPrice } }
}

function publicBooking(booking) {
  if (!booking) return null
  return { id: Number(booking.id), reference: booking.reference, guestName: booking.guest_name, guestEmail: booking.guest_email, mobile: booking.mobile, package: booking.package_name, packageSlug: booking.package_slug, reservationDate: String(booking.reservation_date).slice(0, 10), checkInTime: booking.check_in_time, checkOutTime: booking.check_out_time, guestCount: Number(booking.guest_count), totalAmount: Number(booking.total_amount), requiredDownPayment: Number(booking.required_down_payment), amountPaid: Number(booking.amount_paid), remainingBalance: Math.max(0, Number(booking.total_amount) - Number(booking.amount_paid)), status: booking.status, specialRequests: booking.special_requests, expiresAt: toIso(booking.expires_at), createdAt: toIso(booking.created_at) }
}

const bookingQuery = () => `SELECT b.*, g.full_name AS guest_name, g.email AS guest_email, g.mobile, p.name AS package_name, p.slug AS package_slug FROM bookings b JOIN guests g ON g.id = b.guest_id JOIN packages p ON p.id = b.package_id`

async function cleanExpiredHolds() {
  const expired = await rows("SELECT id FROM bookings WHERE status = 'pending_payment' AND expires_at IS NOT NULL AND expires_at <= NOW()")
  if (!expired.length) return
  await withTransaction(async (client) => {
    for (const booking of expired) {
      const timestamp = now()
      await client.query("UPDATE bookings SET status = 'expired', updated_at = $1 WHERE id = $2", [timestamp, booking.id])
      await client.query('DELETE FROM temporary_booking_holds WHERE booking_id = $1', [booking.id])
      await client.query('INSERT INTO booking_status_logs (booking_id, previous_status, new_status, remarks, created_at) VALUES ($1, $2, $3, $4, $5)', [booking.id, 'pending_payment', 'expired', 'Temporary hold expired.', timestamp])
    }
  })
}

function timeToMinutes(value, fallback = 0) { const match = String(value || '').match(/^(\d{2}):(\d{2})$/); return match ? Number(match[1]) * 60 + Number(match[2]) : fallback }
function dateTimeFromMinutes(date, minutes) { const dayMinutes = ((minutes % 1440) + 1440) % 1440; return `${dateOffset(date, Math.floor(minutes / 1440))}T${String(Math.floor(dayMinutes / 60)).padStart(2, '0')}:${String(dayMinutes % 60).padStart(2, '0')}:00Z` }
function reservationWindow(date, checkInTime, checkOutTime, scheduleType = 'day_tour') { const start = timeToMinutes(checkInTime, scheduleType === 'overnight' ? 840 : 540); let end = timeToMinutes(checkOutTime, scheduleType === 'overnight' ? 660 : 1080); if (scheduleType === 'overnight' || end <= start) end += 1440; return { start: dateTimeFromMinutes(date, start), end: dateTimeFromMinutes(date, end) } }
function windowsOverlap(first, second) { return first.start < second.end && second.start < first.end }

async function bookingConflict(date, packageRow = null, checkInTime = null, checkOutTime = null) {
  if (!packageRow) return one(`SELECT b.id, b.reference, b.status FROM bookings b WHERE b.reservation_date = $1 AND b.status = ANY($2::text[]) LIMIT 1`, [date, activeBookingStatuses])
  const requested = reservationWindow(date, checkInTime || packageRow.check_in_time, checkOutTime || packageRow.check_out_time, packageRow.schedule_type)
  const candidates = await rows(`SELECT b.id, b.reference, b.status, b.reservation_date, b.check_in_time, b.check_out_time, p.schedule_type FROM bookings b JOIN packages p ON p.id = b.package_id WHERE b.reservation_date BETWEEN $1 AND $2 AND b.status = ANY($3::text[])`, [dateOffset(date, -1), dateOffset(date, 1), activeBookingStatuses])
  return candidates.find((booking) => windowsOverlap(requested, reservationWindow(String(booking.reservation_date).slice(0, 10), booking.check_in_time, booking.check_out_time, booking.schedule_type))) || null
}

function slotStatus(date, slot, bookings, blocked) {
  if (date < new Date().toISOString().slice(0, 10)) return 'past'
  if (blocked) return 'unavailable'
  const ranges = { morning: [540, 840], night: [840, 1440] }
  const matching = bookings.filter((booking) => {
    const bookingWindow = reservationWindow(String(booking.reservation_date).slice(0, 10), booking.check_in_time, booking.check_out_time, booking.schedule_type)
    const slotWindow = slot === 'overnight' ? reservationWindow(date, '14:00', '11:00', 'overnight') : reservationWindow(date, `${String(Math.floor(ranges[slot][0] / 60)).padStart(2, '0')}:00`, `${String(Math.floor(ranges[slot][1] / 60) % 24).padStart(2, '0')}:00`, 'day_tour')
    return windowsOverlap(bookingWindow, slotWindow)
  })
  if (!matching.length) return 'available'
  return matching.some((booking) => booking.status === 'pending_payment') ? 'hold' : 'unavailable'
}

const loginSchema = z.object({ email: z.string().email(), password: z.string().min(8) })
const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
const bookingSchema = z.object({ fullName: z.string().trim().min(2).max(120), email: z.string().email().max(190), mobile: z.string().trim().min(7).max(40), packageSlug: z.string().trim().min(2).max(80), reservationDate: z.string().refine(isValidDate), guestCount: z.coerce.number().int().min(1).max(1000), checkInTime: timeSchema.optional().default('09:00'), checkOutTime: timeSchema.optional().default('18:00'), specialRequests: z.string().max(2000).optional().default(''), paymentMethod: z.string().trim().max(40).optional().default(''), paymentReference: z.string().trim().max(120).optional().default(''), paymentAmount: z.coerce.number().min(0).max(10000000).optional().default(0) })
const packageSchema = z.object({ name: z.string().trim().min(2).max(120), description: z.string().trim().min(2).max(500), basePrice: z.coerce.number().positive().max(100000000), priceLabel: z.string().trim().min(2).max(80).default('Starting price'), capacity: z.coerce.number().int().positive().max(1000), scheduleType: z.enum(['day_tour', 'overnight']), checkInTime: timeSchema.default('09:00'), checkOutTime: timeSchema.default('18:00'), isActive: z.boolean().optional().default(true), inclusions: z.array(z.string().trim().min(1).max(120)).max(20).default([]), promoName: z.string().trim().max(120).default(''), promoType: z.enum(['none', 'percent', 'fixed']).default('none'), promoValue: z.coerce.number().min(0).max(100000000).default(0), promoStartDate: z.preprocess((value) => value === '' || value == null ? null : value, z.string().refine(isValidDate).nullable()).default(null), promoEndDate: z.preprocess((value) => value === '' || value == null ? null : value, z.string().refine(isValidDate).nullable()).default(null) })
const blockDateSchema = z.object({ date: z.string().refine(isValidDate), reason: z.string().trim().min(2).max(200) })
const manualBookingSchema = bookingSchema.extend({ status: z.enum(['confirmed', 'pending_payment']).default('confirmed') })

const asyncHandler = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next)
function requireAuth(req, res, next) { asyncHandler(async () => { const raw = req.headers.authorization || ''; const token = raw.startsWith('Bearer ') ? raw.slice(7) : null; if (!token) return res.status(401).json({ message: 'Authentication required.' }); try { const payload = jwt.verify(token, jwtSecret); const user = await one('SELECT u.id, u.name, u.email, u.is_active, r.name AS role FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = $1', [payload.sub]); if (!user || !user.is_active) return res.status(401).json({ message: 'Your account is inactive.' }); req.user = user; return next() } catch { return res.status(401).json({ message: 'Invalid or expired session.' }) } })(req, res, next) }
const requireRoles = (...allowedRoles) => (req, res, next) => !req.user || !allowedRoles.includes(req.user.role) ? res.status(403).json({ message: 'You do not have permission for this action.' }) : next()

function createUpload() { return multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 }, fileFilter: (_req, file, callback) => callback(null, ['image/png', 'image/jpeg', 'application/pdf'].includes(file.mimetype)) }) }
function createPaymentMediaUpload() { return multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 }, fileFilter: (_req, file, callback) => callback(null, ['image/png', 'image/jpeg', 'image/webp'].includes(file.mimetype)) }) }

function emailTransportForResort() { if (!process.env.ROMES_SMTP_HOST) return null; if (!emailTransport) { const port = Number(process.env.ROMES_SMTP_PORT || 587); emailTransport = nodemailer.createTransport({ host: process.env.ROMES_SMTP_HOST, port, secure: process.env.ROMES_SMTP_SECURE === 'true' || port === 465, auth: process.env.ROMES_SMTP_USER ? { user: process.env.ROMES_SMTP_USER, pass: process.env.ROMES_SMTP_PASS || '' } : undefined }) }; return emailTransport }
async function sendBookingConfirmationEmail(bookingId) {
  const booking = await one(`${bookingQuery()} WHERE b.id = $1`, [bookingId])
  if (!booking) return { status: 'failed', message: 'Booking confirmation email could not find the reservation.' }
  const payments = await rows('SELECT method, reference_number, amount, status, created_at FROM payments WHERE booking_id = $1 ORDER BY created_at', [bookingId])
  const subject = `Reservation confirmed · ${booking.reference}`
  const resortName = await readSetting('resort_name', 'Romes Villa Resort')
  const houseRules = await readSetting('house_rules', 'Please contact the resort for the current house rules.')
  const checkIn = await readSetting('check_in_instructions', 'Please contact the resort for check-in instructions.')
  const html = `<div style="font-family:Arial,sans-serif;max-width:680px;margin:auto;color:#173d33"><h1>${resortName} · Reservation confirmed</h1><p>Hi ${booking.guest_name}, your reservation <strong>${booking.reference}</strong> is confirmed.</p><p><strong>${booking.package_name}</strong><br>${String(booking.reservation_date).slice(0, 10)} · ${booking.guest_count} guests<br>Total: PHP ${Number(booking.total_amount).toLocaleString('en-PH')} · Paid: PHP ${Number(booking.amount_paid).toLocaleString('en-PH')} · Balance: PHP ${Math.max(0, Number(booking.total_amount) - Number(booking.amount_paid)).toLocaleString('en-PH')}</p><h2>House rules</h2><p>${String(houseRules).replaceAll('\n', '<br>')}</p><h2>Check-in instructions</h2><p>${String(checkIn).replaceAll('\n', '<br>')}</p><p>This is an automatically generated booking confirmation and payment acknowledgment, not a BIR-compliant official receipt unless supported by the resort's invoicing setup.</p></div>`
  const transport = emailTransportForResort()
  let status = 'preview'; let errorMessage = null; let sentAt = null; let providerMessageId = null
  if (transport) { try { const info = await transport.sendMail({ from: process.env.ROMES_SMTP_FROM || await readSetting('resort_email', adminEmail), to: booking.guest_email, subject, html }); status = 'sent'; sentAt = now(); providerMessageId = info.messageId || null } catch (error) { status = 'failed'; errorMessage = String(error?.message || error).slice(0, 1000) } }
  await pool.query('INSERT INTO email_notifications (booking_id, type, recipient, subject, status, provider_message_id, error_message, sent_at, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)', [bookingId, 'booking_confirmation', booking.guest_email, subject, status, providerMessageId, errorMessage, sentAt, now()])
  return status === 'sent' ? { status, message: `Confirmation email sent to ${booking.guest_email}.` } : status === 'preview' ? { status, message: 'SMTP is not configured; confirmation email was recorded as a preview.' } : { status, message: `Booking confirmed, but the confirmation email failed: ${errorMessage}` }
}

export async function createApp() {
  await ensureReady()
  const app = express()
  app.disable('x-powered-by')
  app.use((req, res, next) => { res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('X-Frame-Options', 'DENY'); res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin'); next() })
  app.use(cors({ origin: process.env.ROMES_WEB_ORIGIN || true }))
  app.use(express.json({ limit: '1mb' }))
  app.use(express.urlencoded({ extended: true, limit: '1mb' }))
  app.get('/api/health', (_req, res) => res.json({ ok: true, service: 'romes-villa-api', database: 'neon-postgres' }))

  app.post('/api/auth/login', asyncHandler(async (req, res) => {
    const email = String(req.body?.email || '').toLowerCase()
    const attempt = loginAttempts.get(email) || { count: 0, resetAt: Date.now() + 10 * 60 * 1000 }
    if (attempt.resetAt < Date.now()) { attempt.count = 0; attempt.resetAt = Date.now() + 10 * 60 * 1000 }
    if (attempt.count >= 10) return res.status(429).json({ message: 'Too many login attempts. Try again later.' })
    const input = loginSchema.parse({ email, password: req.body?.password })
    const user = await one('SELECT u.*, r.name AS role FROM users u JOIN roles r ON r.id = u.role_id WHERE LOWER(u.email) = LOWER($1)', [input.email])
    if (!user || !user.is_active || !(await bcrypt.compare(input.password, user.password_hash))) { attempt.count += 1; loginAttempts.set(email, attempt); return res.status(401).json({ message: 'Incorrect email or password.' }) }
    loginAttempts.delete(email)
    const token = jwt.sign({ sub: user.id, role: user.role }, jwtSecret, { expiresIn: '8h' })
    await activity(user.id, 'login', 'user', user.id)
    return res.json({ token, user: { id: Number(user.id), name: user.name, email: user.email, role: user.role } })
  }))
  app.get('/api/auth/me', requireAuth, (req, res) => res.json({ user: { id: Number(req.user.id), name: req.user.name, email: req.user.email, role: req.user.role } }))
  app.get('/api/packages', asyncHandler(async (req, res) => { const pricingDate = String(req.query.date || new Date().toISOString().slice(0, 10)); if (!isValidDate(pricingDate)) return res.status(400).json({ message: 'Invalid pricing date.' }); const packages = await rows('SELECT * FROM packages WHERE is_active = TRUE ORDER BY sort_order, id'); return res.json({ packages: await Promise.all(packages.map((item) => publicPackage(item, pricingDate))) }) }))
  app.get('/api/public-settings', asyncHandler(async (_req, res) => { const allowed = ['resort_name', 'currency', 'down_payment_percent', 'temporary_hold_minutes', 'booking_policy', 'cancellation_policy', 'privacy_policy', 'terms_conditions', 'gcash_qr_url', 'maya_qr_url', 'bank_qr_url', 'bank_account', 'house_rules', 'check_in_instructions', 'resort_contact', 'resort_phone', 'resort_address', 'resort_email', 'facebook_url', 'instagram_url', 'messenger_url', 'map_url', 'website_tagline', 'hero_eyebrow', 'hero_title_line1', 'hero_title_line2', 'hero_description', 'about_description']; const settings = Object.fromEntries((await rows('SELECT key, value FROM resort_settings WHERE key = ANY($1::text[])', [allowed])).map((item) => [item.key, item.value])); return res.json({ settings }) }))
  app.get('/api/payment-media/:kind', asyncHandler(async (req, res) => { const media = await one('SELECT data, mime_type FROM resort_media WHERE key = $1', [String(req.params.kind)]); if (!media) return res.status(404).end(); res.type(media.mime_type).set('Cache-Control', 'public, max-age=3600').send(media.data) }))

  app.get('/api/availability', asyncHandler(async (req, res) => {
    await cleanExpiredHolds()
    const from = String(req.query.from || new Date().toISOString().slice(0, 10)); const to = String(req.query.to || from); if (!isValidDate(from) || !isValidDate(to) || from > to) return res.status(400).json({ message: 'Invalid date range.' })
    const packageSlug = String(req.query.package || ''); const packageRow = packageSlug ? await one('SELECT * FROM packages WHERE slug = $1 AND is_active = TRUE', [packageSlug]) : null; if (packageSlug && !packageRow) return res.status(400).json({ message: 'Invalid package.' })
    const blockedRows = await rows('SELECT reservation_date, reason FROM blocked_dates WHERE reservation_date BETWEEN $1 AND $2', [from, to]); const blocked = new Map(blockedRows.map((item) => [String(item.reservation_date).slice(0, 10), item.reason]))
    const bookingRows = await rows('SELECT b.reservation_date, b.status, b.expires_at, b.check_in_time, b.check_out_time, p.schedule_type FROM bookings b JOIN packages p ON p.id = b.package_id WHERE b.reservation_date BETWEEN $1 AND $2 AND b.status = ANY($3::text[])', [dateOffset(from, -1), dateOffset(to, 1), activeBookingStatuses])
    const today = new Date().toISOString().slice(0, 10)
    const availability = []
    for (const date of dateRange(from, to)) { let status = date < today ? 'past' : 'available'; let reason = ''; if (blocked.has(date)) { status = 'unavailable'; reason = blocked.get(date) }; const conflict = packageRow ? await bookingConflict(date, packageRow, packageRow.check_in_time, packageRow.check_out_time) : bookingRows.find((booking) => String(booking.reservation_date).slice(0, 10) === date); if (conflict && status !== 'past') { status = conflict.status === 'pending_payment' ? 'hold' : 'unavailable'; reason = conflict.status === 'pending_payment' ? 'Temporary hold' : 'Reserved' }; const pricing = packageRow ? packagePricing(packageRow, date) : null; availability.push({ date, status, reason, slots: { morning: slotStatus(date, 'morning', bookingRows, blocked.has(date)), night: slotStatus(date, 'night', bookingRows, blocked.has(date)), overnight: slotStatus(date, 'overnight', bookingRows, blocked.has(date)) }, pricing: pricing ? { price: pricing.finalPrice, basePrice: pricing.basePrice, promoActive: pricing.active, promoName: packageRow.promo_name || '', discountAmount: pricing.discountAmount } : null }) }
    return res.json({ from, to, availability })
  }))

  const upload = createUpload(); const paymentMediaUpload = createPaymentMediaUpload()
  app.post('/api/bookings', upload.single('proof'), asyncHandler(async (req, res) => {
    await cleanExpiredHolds(); const input = bookingSchema.parse(req.body); const packageRow = await one('SELECT * FROM packages WHERE slug = $1 AND is_active = TRUE', [input.packageSlug]); if (!packageRow) return res.status(422).json({ message: 'The selected package is not available.' }); if (input.guestCount > Number(packageRow.capacity)) return res.status(422).json({ message: `This package allows up to ${packageRow.capacity} guests.` }); if (input.reservationDate < new Date().toISOString().slice(0, 10)) return res.status(422).json({ message: 'Please choose a future reservation date.' }); if (await one('SELECT id FROM blocked_dates WHERE reservation_date = $1', [input.reservationDate])) return res.status(409).json({ message: 'That date is blocked by the resort.' }); if (await bookingConflict(input.reservationDate, packageRow, input.checkInTime, input.checkOutTime)) return res.status(409).json({ message: 'That time window is no longer available.' })
    const pricing = packagePricing(packageRow, input.reservationDate); const requiredDownPayment = Number((pricing.finalPrice * Number(await readSetting('down_payment_percent', '30')) / 100).toFixed(2)); const hasPayment = Boolean(req.file || input.paymentReference || input.paymentAmount > 0); if (hasPayment && input.paymentAmount <= 0) return res.status(422).json({ message: 'Enter the amount paid when submitting payment details or proof.' }); const bookingStatus = hasPayment ? 'for_verification' : 'pending_payment'; const expiresAt = bookingStatus === 'pending_payment' ? new Date(Date.now() + Number(await readSetting('temporary_hold_minutes', '15')) * 60000) : null
    const created = await withTransaction(async (client) => { const timestamp = now(); let guest = await one('SELECT id FROM guests WHERE LOWER(email) = LOWER($1) ORDER BY id DESC LIMIT 1', [input.email], client); if (guest) await client.query('UPDATE guests SET full_name = $1, mobile = $2, updated_at = $3 WHERE id = $4', [input.fullName, input.mobile, timestamp, guest.id]); else guest = (await client.query('INSERT INTO guests (full_name, email, mobile, created_at, updated_at) VALUES ($1, $2, $3, $4, $4) RETURNING id', [input.fullName, input.email, input.mobile, timestamp])).rows[0]; let reference = makeReference(); while (await one('SELECT id FROM bookings WHERE reference = $1', [reference], client)) reference = makeReference(); const booking = (await client.query('INSERT INTO bookings (reference, guest_id, package_id, reservation_date, check_in_time, check_out_time, guest_count, total_amount, required_down_payment, amount_paid, status, special_requests, expires_at, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 0, $10, $11, $12, $13, $13) RETURNING id', [reference, guest.id, packageRow.id, input.reservationDate, input.checkInTime, input.checkOutTime, input.guestCount, pricing.finalPrice, requiredDownPayment, bookingStatus, input.specialRequests, expiresAt, timestamp])).rows[0]; await client.query('INSERT INTO booking_status_logs (booking_id, previous_status, new_status, remarks, created_at) VALUES ($1, $2, $3, $4, $5)', [booking.id, null, bookingStatus, 'Guest reservation request received.', timestamp]); if (bookingStatus === 'pending_payment') await client.query('INSERT INTO temporary_booking_holds (booking_id, reservation_date, expires_at, created_at) VALUES ($1, $2, $3, $4)', [booking.id, input.reservationDate, expiresAt, timestamp]); if (hasPayment) { const payment = (await client.query('INSERT INTO payments (booking_id, method, reference_number, amount, status, created_at) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id', [booking.id, input.paymentMethod || 'Manual transfer', input.paymentReference || null, input.paymentAmount || 0, 'submitted', timestamp])).rows[0]; if (req.file) await client.query('INSERT INTO payment_proofs (payment_id, private_path, mime_type, file_size, checksum, file_data, original_name, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)', [payment.id, 'database', req.file.mimetype, req.file.size, crypto.createHash('sha256').update(req.file.buffer).digest('hex'), req.file.buffer, req.file.originalname, timestamp]) }; await activity(null, 'booking_created', 'booking', booking.id, { reference, status: bookingStatus }, client); return await one(`${bookingQuery()} WHERE b.id = $1`, [booking.id], client) })
    return res.status(201).json({ booking: publicBooking(created), message: 'Reservation request received. An administrator must verify payment before confirmation.' })
  }))
  app.post('/api/track', asyncHandler(async (req, res) => { const reference = String(req.body?.reference || '').trim().toUpperCase(); const email = String(req.body?.email || '').trim().toLowerCase(); if (!reference || !email) return res.status(422).json({ message: 'Booking reference and email are required.' }); const booking = await one(`${bookingQuery()} WHERE UPPER(b.reference) = $1 AND LOWER(g.email) = $2`, [reference, email]); if (!booking) return res.status(404).json({ message: 'No booking matched those details.' }); return res.json({ booking: publicBooking(booking), payments: await rows('SELECT method, reference_number, amount, status, verified_at, created_at FROM payments WHERE booking_id = $1 ORDER BY created_at', [booking.id]) }) }))

  app.get('/api/admin/stats', requireAuth, requireRoles('owner', 'administrator', 'staff'), asyncHandler(async (_req, res) => { await cleanExpiredHolds(); const metrics = await one(`SELECT COUNT(*) AS total_bookings, COUNT(*) FILTER (WHERE status IN ('pending_payment', 'for_verification')) AS pending_reservations, COUNT(*) FILTER (WHERE status = 'confirmed') AS confirmed_reservations, COUNT(*) FILTER (WHERE status = 'for_verification') AS pending_verification, COALESCE(SUM(amount_paid) FILTER (WHERE status IN ('confirmed', 'completed')), 0) AS collected_payments, COALESCE(SUM(total_amount - amount_paid) FILTER (WHERE status IN ('confirmed', 'for_verification')), 0) AS outstanding_balance FROM bookings`); const trend = await rows("SELECT TO_CHAR(created_at, 'YYYY-MM') AS month, COUNT(*) AS bookings, COALESCE(SUM(total_amount), 0) AS gross FROM bookings GROUP BY month ORDER BY month DESC LIMIT 6"); return res.json({ metrics: Object.fromEntries(Object.entries(metrics).map(([key, value]) => [key, Number(value || 0)])), trend: trend.reverse() }) }))
  app.get('/api/admin/bookings', requireAuth, requireRoles('owner', 'administrator', 'staff'), asyncHandler(async (req, res) => { await cleanExpiredHolds(); const params = []; const filters = []; if (req.query.status && statusValues.includes(String(req.query.status))) { params.push(String(req.query.status)); filters.push(`b.status = $${params.length}`) }; if (req.query.q) { const query = `%${String(req.query.q).toLowerCase()}%`; params.push(query, query, query); filters.push(`(LOWER(b.reference) LIKE $${params.length - 2} OR LOWER(g.full_name) LIKE $${params.length - 1} OR LOWER(g.email) LIKE $${params.length})`) }; const suffix = filters.length ? ` WHERE ${filters.join(' AND ')}` : ''; return res.json({ bookings: (await rows(`${bookingQuery()}${suffix} ORDER BY b.created_at DESC LIMIT 200`, params)).map(publicBooking) }) }))
  app.post('/api/admin/bookings', requireAuth, requireRoles('owner', 'administrator'), asyncHandler(async (req, res) => { await cleanExpiredHolds(); const input = manualBookingSchema.parse(req.body); const packageRow = await one('SELECT * FROM packages WHERE slug = $1', [input.packageSlug]); if (!packageRow || !packageRow.is_active) return res.status(422).json({ message: 'The selected package is not available.' }); if (input.guestCount > Number(packageRow.capacity)) return res.status(422).json({ message: `This package allows up to ${packageRow.capacity} guests.` }); if (await bookingConflict(input.reservationDate, packageRow, input.checkInTime, input.checkOutTime)) return res.status(409).json({ message: 'That time window is no longer available.' }); const pricing = packagePricing(packageRow, input.reservationDate); const required = Number((pricing.finalPrice * Number(await readSetting('down_payment_percent', '30')) / 100).toFixed(2)); const paid = Number(input.paymentAmount || 0); const expiresAt = input.status === 'pending_payment' ? new Date(Date.now() + Number(await readSetting('temporary_hold_minutes', '15')) * 60000) : null; const created = await withTransaction(async (client) => { const timestamp = now(); let guest = await one('SELECT id FROM guests WHERE LOWER(email) = LOWER($1) ORDER BY id DESC LIMIT 1', [input.email], client); if (!guest) guest = (await client.query('INSERT INTO guests (full_name, email, mobile, created_at, updated_at) VALUES ($1, $2, $3, $4, $4) RETURNING id', [input.fullName, input.email, input.mobile, timestamp])).rows[0]; else await client.query('UPDATE guests SET full_name = $1, mobile = $2, updated_at = $3 WHERE id = $4', [input.fullName, input.mobile, timestamp, guest.id]); const booking = (await client.query('INSERT INTO bookings (reference, guest_id, package_id, reservation_date, check_in_time, check_out_time, guest_count, total_amount, required_down_payment, amount_paid, status, special_requests, expires_at, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $14) RETURNING id, reference', [makeReference(), guest.id, packageRow.id, input.reservationDate, input.checkInTime, input.checkOutTime, input.guestCount, pricing.finalPrice, required, input.status === 'confirmed' ? paid : 0, input.status, input.specialRequests, expiresAt, timestamp])).rows[0]; await client.query('INSERT INTO booking_status_logs (booking_id, new_status, changed_by, remarks, created_at) VALUES ($1, $2, $3, $4, $5)', [booking.id, input.status, req.user.id, 'Manual reservation added by resort staff.', timestamp]); if (expiresAt) await client.query('INSERT INTO temporary_booking_holds (booking_id, reservation_date, expires_at, created_at) VALUES ($1, $2, $3, $4)', [booking.id, input.reservationDate, expiresAt, timestamp]); if (paid > 0 || input.paymentMethod || input.paymentReference) await client.query('INSERT INTO payments (booking_id, method, reference_number, amount, status, verified_by, verified_at, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)', [booking.id, input.paymentMethod || 'Manual transfer', input.paymentReference || null, paid, input.status === 'confirmed' ? 'verified' : 'submitted', input.status === 'confirmed' ? req.user.id : null, input.status === 'confirmed' ? timestamp : null, timestamp]); await activity(req.user.id, 'manual_booking_created', 'booking', booking.id, { reference: booking.reference, status: input.status }, client); return one(`${bookingQuery()} WHERE b.id = $1`, [booking.id], client) }); const emailStatus = input.status === 'confirmed' ? await sendBookingConfirmationEmail(created.id) : null; return res.status(201).json({ booking: publicBooking(created), message: 'Manual booking added and calendar availability updated.', emailStatus }) }))
  app.get('/api/admin/bookings/:id', requireAuth, requireRoles('owner', 'administrator', 'staff'), asyncHandler(async (req, res) => { const booking = await one(`${bookingQuery()} WHERE b.id = $1`, [req.params.id]); if (!booking) return res.status(404).json({ message: 'Booking not found.' }); return res.json({ booking: publicBooking(booking), payments: await rows('SELECT p.*, pp.id AS proof_id, pp.mime_type, pp.file_size FROM payments p LEFT JOIN payment_proofs pp ON pp.payment_id = p.id WHERE p.booking_id = $1 ORDER BY p.created_at DESC', [booking.id]), statusLogs: await rows('SELECT l.*, u.name AS changed_by_name FROM booking_status_logs l LEFT JOIN users u ON u.id = l.changed_by WHERE l.booking_id = $1 ORDER BY l.created_at DESC', [booking.id]) }) }))
  app.patch('/api/admin/bookings/:id/status', requireAuth, requireRoles('owner', 'administrator'), asyncHandler(async (req, res) => { const nextStatus = String(req.body?.status || ''); const remarks = String(req.body?.remarks || '').trim().slice(0, 1000); if (!statusValues.includes(nextStatus)) return res.status(422).json({ message: 'Invalid booking status.' }); const booking = await one(`${bookingQuery()} WHERE b.id = $1`, [req.params.id]); if (!booking) return res.status(404).json({ message: 'Booking not found.' }); if (nextStatus === 'confirmed' && await one("SELECT id FROM payments WHERE booking_id = $1 AND status = 'submitted'", [booking.id])) return res.status(409).json({ message: 'Verify the submitted payment before confirming this booking.' }); await withTransaction(async (client) => { const timestamp = now(); await client.query('UPDATE bookings SET status = $1, expires_at = NULL, updated_at = $2 WHERE id = $3', [nextStatus, timestamp, booking.id]); await client.query('DELETE FROM temporary_booking_holds WHERE booking_id = $1', [booking.id]); await client.query('INSERT INTO booking_status_logs (booking_id, previous_status, new_status, changed_by, remarks, created_at) VALUES ($1, $2, $3, $4, $5, $6)', [booking.id, booking.status, nextStatus, req.user.id, remarks || null, timestamp]); await activity(req.user.id, 'booking_status_changed', 'booking', booking.id, { previousStatus: booking.status, newStatus: nextStatus }, client) }); const emailStatus = nextStatus === 'confirmed' ? await sendBookingConfirmationEmail(booking.id) : null; return res.json({ booking: publicBooking(await one(`${bookingQuery()} WHERE b.id = $1`, [booking.id])), emailStatus }) }))
  app.get('/api/admin/payments', requireAuth, requireRoles('owner', 'administrator', 'staff'), asyncHandler(async (req, res) => { const status = req.query.status ? String(req.query.status) : 'submitted'; const payments = await rows('SELECT p.*, b.reference, b.reservation_date, b.total_amount, g.full_name AS guest_name, g.email AS guest_email, pp.id AS proof_id, pp.mime_type, pp.file_size FROM payments p JOIN bookings b ON b.id = p.booking_id JOIN guests g ON g.id = b.guest_id LEFT JOIN payment_proofs pp ON pp.payment_id = p.id WHERE p.status = $1 ORDER BY p.created_at DESC', [status]); return res.json({ payments }) }))
  app.patch('/api/admin/payments/:id', requireAuth, requireRoles('owner', 'administrator'), asyncHandler(async (req, res) => { const nextStatus = String(req.body?.status || ''); const remarks = String(req.body?.remarks || '').trim().slice(0, 1000); if (!['verified', 'rejected'].includes(nextStatus)) return res.status(422).json({ message: 'Payment status must be verified or rejected.' }); const payment = await one('SELECT * FROM payments WHERE id = $1', [req.params.id]); if (!payment) return res.status(404).json({ message: 'Payment not found.' }); if (payment.status !== 'submitted') return res.status(409).json({ message: 'This payment has already been processed.' }); await withTransaction(async (client) => { const timestamp = now(); await client.query('UPDATE payments SET status = $1, verified_by = $2, verified_at = $3 WHERE id = $4', [nextStatus, req.user.id, timestamp, payment.id]); const booking = await one('SELECT * FROM bookings WHERE id = $1', [payment.booking_id], client); if (nextStatus === 'verified') { await client.query("UPDATE bookings SET amount_paid = amount_paid + $1, status = 'confirmed', expires_at = NULL, updated_at = $2 WHERE id = $3", [payment.amount, timestamp, booking.id]); await client.query('DELETE FROM temporary_booking_holds WHERE booking_id = $1', [booking.id]); await client.query('INSERT INTO booking_status_logs (booking_id, previous_status, new_status, changed_by, remarks, created_at) VALUES ($1, $2, $3, $4, $5, $6)', [booking.id, booking.status, 'confirmed', req.user.id, remarks || 'Payment verified.', timestamp]) } else { await client.query("UPDATE bookings SET status = 'rejected', updated_at = $1 WHERE id = $2", [timestamp, booking.id]); await client.query('INSERT INTO booking_status_logs (booking_id, previous_status, new_status, changed_by, remarks, created_at) VALUES ($1, $2, $3, $4, $5, $6)', [booking.id, booking.status, 'rejected', req.user.id, remarks || 'Payment proof rejected.', timestamp]) }; await activity(req.user.id, `payment_${nextStatus}`, 'payment', payment.id, { bookingId: payment.booking_id }, client) }); const emailStatus = nextStatus === 'verified' ? await sendBookingConfirmationEmail(payment.booking_id) : null; return res.json({ message: `Payment ${nextStatus}.`, emailStatus }) }))
  app.get('/api/admin/payments/:id/proof', requireAuth, requireRoles('owner', 'administrator', 'staff'), asyncHandler(async (req, res) => { const proof = await one('SELECT file_data, mime_type, original_name FROM payment_proofs WHERE payment_id = $1', [req.params.id]); if (!proof?.file_data) return res.status(404).json({ message: 'Payment proof not found.' }); res.type(proof.mime_type).set('Content-Disposition', `inline; filename="${String(proof.original_name || 'payment-proof').replaceAll('"', '')}"`).send(proof.file_data) }))
  app.get('/api/admin/blocked-dates', requireAuth, requireRoles('owner', 'administrator', 'staff'), asyncHandler(async (_req, res) => res.json({ blockedDates: await rows('SELECT * FROM blocked_dates ORDER BY reservation_date') })))
  app.post('/api/admin/blocked-dates', requireAuth, requireRoles('owner', 'administrator'), asyncHandler(async (req, res) => { const input = blockDateSchema.parse(req.body); if (await bookingConflict(input.date)) return res.status(409).json({ message: 'That date already has an active reservation or hold.' }); await pool.query('INSERT INTO blocked_dates (reservation_date, reason, created_by, created_at) VALUES ($1, $2, $3, $4) ON CONFLICT (reservation_date) DO UPDATE SET reason = EXCLUDED.reason', [input.date, input.reason, req.user.id, now()]); await activity(req.user.id, 'blocked_date_created', 'blocked_date', null, input); return res.status(201).json({ blockedDate: await one('SELECT * FROM blocked_dates WHERE reservation_date = $1', [input.date]) }) }))
  app.delete('/api/admin/blocked-dates/:date', requireAuth, requireRoles('owner', 'administrator'), asyncHandler(async (req, res) => { await pool.query('DELETE FROM blocked_dates WHERE reservation_date = $1', [req.params.date]); await activity(req.user.id, 'blocked_date_deleted', 'blocked_date', null, { date: req.params.date }); return res.json({ message: 'Blocked date removed.' }) }))
  app.get('/api/admin/packages', requireAuth, requireRoles('owner', 'administrator', 'staff'), asyncHandler(async (_req, res) => { const packages = await rows('SELECT * FROM packages ORDER BY sort_order, id'); return res.json({ packages: await Promise.all(packages.map((item) => publicPackage(item, new Date().toISOString().slice(0, 10)))) }) }))
  app.patch('/api/admin/packages/:id', requireAuth, requireRoles('owner', 'administrator'), asyncHandler(async (req, res) => { const input = packageSchema.parse(req.body); const packageRow = await one('SELECT id FROM packages WHERE id = $1', [req.params.id]); if (!packageRow) return res.status(404).json({ message: 'Package not found.' }); await withTransaction(async (client) => { await client.query('UPDATE packages SET name = $1, description = $2, base_price = $3, price_label = $4, capacity = $5, schedule_type = $6, check_in_time = $7, check_out_time = $8, is_active = $9, promo_name = $10, promo_type = $11, promo_value = $12, promo_start_date = $13, promo_end_date = $14, updated_at = $15 WHERE id = $16', [input.name, input.description, input.basePrice, input.priceLabel, input.capacity, input.scheduleType, input.checkInTime, input.checkOutTime, input.isActive, input.promoName, input.promoType, input.promoValue, input.promoStartDate, input.promoEndDate, now(), packageRow.id]); await client.query('DELETE FROM package_inclusions WHERE package_id = $1', [packageRow.id]); for (const [index, label] of input.inclusions.entries()) await client.query('INSERT INTO package_inclusions (package_id, label, sort_order) VALUES ($1, $2, $3)', [packageRow.id, label, index]); await activity(req.user.id, 'package_updated', 'package', packageRow.id, input, client) }); return res.json({ package: await publicPackage(await one('SELECT * FROM packages WHERE id = $1', [packageRow.id]), new Date().toISOString().slice(0, 10)) }) }))
  app.get('/api/admin/settings', requireAuth, requireRoles('owner', 'administrator'), asyncHandler(async (_req, res) => res.json({ settings: Object.fromEntries((await rows('SELECT key, value FROM resort_settings')).map((item) => [item.key, item.value])) })))
  app.patch('/api/admin/settings', requireAuth, requireRoles('owner', 'administrator'), asyncHandler(async (req, res) => { const allowed = ['resort_name', 'currency', 'down_payment_percent', 'temporary_hold_minutes', 'booking_policy', 'cancellation_policy', 'privacy_policy', 'terms_conditions', 'gcash_qr_url', 'maya_qr_url', 'bank_qr_url', 'bank_account', 'house_rules', 'check_in_instructions', 'resort_contact', 'resort_phone', 'resort_address', 'resort_email', 'facebook_url', 'instagram_url', 'messenger_url', 'map_url', 'website_tagline', 'hero_eyebrow', 'hero_title_line1', 'hero_title_line2', 'hero_description', 'about_description']; const timestamp = now(); for (const [key, value] of Object.entries(req.body || {})) if (allowed.includes(key) && typeof value === 'string') await pool.query('INSERT INTO resort_settings (key, value, updated_at) VALUES ($1, $2, $3) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at', [key, value.slice(0, 3000), timestamp]); await activity(req.user.id, 'settings_updated', 'settings', null, { keys: Object.keys(req.body || {}).filter((key) => allowed.includes(key)) }); return res.json({ settings: Object.fromEntries((await rows('SELECT key, value FROM resort_settings')).map((item) => [item.key, item.value])) }) }))
  app.post('/api/admin/payment-media', requireAuth, requireRoles('owner', 'administrator'), paymentMediaUpload.single('file'), asyncHandler(async (req, res) => { const kind = String(req.body?.kind || ''); const settingKey = ({ gcash: 'gcash_qr_url', maya: 'maya_qr_url', bank: 'bank_qr_url' })[kind]; if (!settingKey || !req.file) return res.status(422).json({ message: 'Upload a PNG, JPG, or WEBP QR image up to 5 MB.' }); await pool.query('INSERT INTO resort_media (key, data, mime_type, updated_at) VALUES ($1, $2, $3, $4) ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data, mime_type = EXCLUDED.mime_type, updated_at = EXCLUDED.updated_at', [kind, req.file.buffer, req.file.mimetype, now()]); const publicUrl = `/api/payment-media/${kind}`; await pool.query('INSERT INTO resort_settings (key, value, updated_at) VALUES ($1, $2, $3) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at', [settingKey, publicUrl, now()]); await activity(req.user.id, 'payment_qr_uploaded', 'setting', null, { settingKey, fileName: req.file.originalname }); return res.status(201).json({ settingKey, url: publicUrl, message: 'Payment QR uploaded.' }) }))
  app.use((error, _req, res, _next) => { if (error instanceof z.ZodError) return res.status(422).json({ message: 'Please check the submitted fields.', fields: error.flatten().fieldErrors }); if (error?.code === 'LIMIT_FILE_SIZE') return res.status(422).json({ message: 'The uploaded file must be 5 MB or smaller.' }); if (error?.code === 'LIMIT_UNEXPECTED_FILE') return res.status(422).json({ message: 'Only one upload file is allowed.' }); console.error(error); return res.status(500).json({ message: 'Unexpected server error.' }) })
  return app
}

function makeReference() { return `RV-${new Date().getUTCFullYear()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}` }

export async function handler(req, res) { const app = await createApp(); return app(req, res) }

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename)) {
  const port = Number(process.env.ROMES_API_PORT || 8787)
  createApp().then((app) => app.listen(port, () => console.log(`Romes Villa Neon API running at http://127.0.0.1:${port}`))).catch((error) => { console.error(error); process.exitCode = 1 })
}
