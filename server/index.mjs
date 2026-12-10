import 'dotenv/config'
import express from 'express'
import cors from 'cors'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import multer from 'multer'
import nodemailer from 'nodemailer'
import { z } from 'zod'
import initSqlJs from 'sql.js'
import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const rootDir = path.resolve(__dirname, '..')
const dataDir = path.join(rootDir, 'data')
const privateStorageDir = path.join(rootDir, 'storage', 'private')
const emailOutboxDir = path.join(privateStorageDir, 'email-outbox')
const publicPaymentStorageDir = path.join(rootDir, 'storage', 'public', 'payment-media')
const databasePath = path.join(dataDir, 'romes-villa.sqlite')
const port = Number(process.env.ROMES_API_PORT || 8787)
const jwtSecret = process.env.ROMES_JWT_SECRET || 'local-development-secret-change-before-deploying'
const adminEmail = process.env.ROMES_ADMIN_EMAIL || 'admin@romesvilla.local'
const adminPassword = process.env.ROMES_ADMIN_PASSWORD || 'ChangeMe123!'
const publicWebUrl = process.env.ROMES_PUBLIC_URL || 'http://127.0.0.1:5173'

const statusValues = ['pending_payment', 'for_verification', 'confirmed', 'rejected', 'cancelled', 'completed', 'expired']
const activeBookingStatuses = ['pending_payment', 'for_verification', 'confirmed']
const loginAttempts = new Map()

let db
let emailTransport

const now = () => new Date().toISOString()
const json = (value) => JSON.stringify(value ?? null)
const parseJson = (value, fallback = null) => {
  try { return value ? JSON.parse(value) : fallback } catch { return fallback }
}

function rows(sql, params = []) {
  const statement = db.prepare(sql)
  statement.bind(params)
  const result = []
  while (statement.step()) result.push(statement.getAsObject())
  statement.free()
  return result
}

function one(sql, params = []) {
  return rows(sql, params)[0] ?? null
}

function run(sql, params = []) {
  db.run(sql, params)
  return db.getRowsModified()
}

async function persistDatabase() {
  await fs.writeFile(databasePath, Buffer.from(db.export()))
}

function withTransaction(callback) {
  db.run('BEGIN IMMEDIATE TRANSACTION')
  try {
    const result = callback()
    db.run('COMMIT')
    return result
  } catch (error) {
    try { db.run('ROLLBACK') } catch { /* already rolled back */ }
    throw error
  }
}

function isValidDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
}

function dateRange(from, to) {
  const result = []
  const cursor = new Date(`${from}T00:00:00Z`)
  const end = new Date(`${to}T00:00:00Z`)
  while (cursor <= end && result.length < 370) {
    result.push(cursor.toISOString().slice(0, 10))
    cursor.setUTCDate(cursor.getUTCDate() + 1)
  }
  return result
}

function packagePricing(packageRow, pricingDate = new Date().toISOString().slice(0, 10)) {
  const basePrice = Number(packageRow.base_price)
  const promoType = packageRow.promo_type || 'none'
  const promoValue = Number(packageRow.promo_value || 0)
  const withinStart = !packageRow.promo_start_date || pricingDate >= packageRow.promo_start_date
  const withinEnd = !packageRow.promo_end_date || pricingDate <= packageRow.promo_end_date
  const active = promoType !== 'none' && promoValue > 0 && withinStart && withinEnd
  const discountAmount = active
    ? promoType === 'percent'
      ? Math.min(basePrice, Number((basePrice * promoValue / 100).toFixed(2)))
      : Math.min(basePrice, Number(promoValue.toFixed(2)))
    : 0
  const finalPrice = Number(Math.max(0, basePrice - discountAmount).toFixed(2))
  return { basePrice, promoType, promoValue, active, discountAmount, finalPrice }
}

function publicPackage(packageRow, pricingDate = new Date().toISOString().slice(0, 10)) {
  const pricing = packagePricing(packageRow, pricingDate)
  return {
    id: Number(packageRow.id),
    slug: packageRow.slug,
    name: packageRow.name,
    descriptor: packageRow.description,
    price: pricing.finalPrice,
    basePrice: pricing.basePrice,
    priceLabel: packageRow.price_label || 'Starting price',
    capacity: Number(packageRow.capacity),
    scheduleType: packageRow.schedule_type,
    checkInTime: packageRow.check_in_time || (packageRow.schedule_type === 'overnight' ? '14:00' : '09:00'),
    checkOutTime: packageRow.check_out_time || (packageRow.schedule_type === 'overnight' ? '11:00' : '18:00'),
    imagePath: packageRow.image_path,
    isActive: Boolean(packageRow.is_active),
    inclusions: rows('SELECT label FROM package_inclusions WHERE package_id = ? ORDER BY sort_order, id', [packageRow.id]).map((item) => item.label),
    promo: {
      active: pricing.active,
      name: packageRow.promo_name || '',
      type: pricing.promoType,
      value: pricing.promoValue,
      startsOn: packageRow.promo_start_date || null,
      endsOn: packageRow.promo_end_date || null,
      discountAmount: pricing.discountAmount,
      finalPrice: pricing.finalPrice,
    },
  }
}

function publicBooking(booking) {
  if (!booking) return null
  return {
    id: Number(booking.id),
    reference: booking.reference,
    guestName: booking.guest_name,
    guestEmail: booking.guest_email,
    mobile: booking.mobile,
    package: booking.package_name,
    packageSlug: booking.package_slug,
    reservationDate: booking.reservation_date,
    checkInTime: booking.check_in_time,
    checkOutTime: booking.check_out_time,
    guestCount: Number(booking.guest_count),
    totalAmount: Number(booking.total_amount),
    requiredDownPayment: Number(booking.required_down_payment),
    amountPaid: Number(booking.amount_paid),
    remainingBalance: Math.max(0, Number(booking.total_amount) - Number(booking.amount_paid)),
    status: booking.status,
    specialRequests: booking.special_requests,
    expiresAt: booking.expires_at,
    createdAt: booking.created_at,
  }
}

function bookingQuery() {
  return `
    SELECT b.*, g.full_name AS guest_name, g.email AS guest_email, g.mobile,
      p.name AS package_name, p.slug AS package_slug
    FROM bookings b
    JOIN guests g ON g.id = b.guest_id
    JOIN packages p ON p.id = b.package_id
  `
}

function cleanExpiredHolds() {
  const expired = rows("SELECT id, reference FROM bookings WHERE status = 'pending_payment' AND expires_at IS NOT NULL AND expires_at <= ?", [now()])
  if (!expired.length) return
  withTransaction(() => {
    expired.forEach((booking) => {
      run("UPDATE bookings SET status = 'expired', updated_at = ? WHERE id = ?", [now(), booking.id])
      run('DELETE FROM temporary_booking_holds WHERE booking_id = ?', [booking.id])
      run('INSERT INTO booking_status_logs (booking_id, previous_status, new_status, remarks, created_at) VALUES (?, ?, ?, ?, ?)', [booking.id, 'pending_payment', 'expired', 'Temporary hold expired.', now()])
    })
  })
}

function activity(userId, action, subjectType, subjectId, metadata = {}) {
  run('INSERT INTO activity_logs (user_id, action, subject_type, subject_id, metadata, created_at) VALUES (?, ?, ?, ?, ?, ?)', [userId ?? null, action, subjectType, subjectId ?? null, json(metadata), now()])
}

async function initializeDatabase() {
  await fs.mkdir(dataDir, { recursive: true })
  await fs.mkdir(privateStorageDir, { recursive: true })
  await fs.mkdir(emailOutboxDir, { recursive: true })
  await fs.mkdir(publicPaymentStorageDir, { recursive: true })
  const SQL = await initSqlJs({ locateFile: (file) => path.join(rootDir, 'node_modules', 'sql.js', 'dist', file) })
  const existing = await fs.readFile(databasePath).catch(() => null)
  db = existing ? new SQL.Database(new Uint8Array(existing)) : new SQL.Database()
  db.run(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS roles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      role_id INTEGER NOT NULL REFERENCES roles(id),
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS guests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL COLLATE NOCASE,
      mobile TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS guests_email_index ON guests(email);
    CREATE TABLE IF NOT EXISTS packages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      description TEXT NOT NULL,
      base_price NUMERIC NOT NULL,
      capacity INTEGER NOT NULL,
      schedule_type TEXT NOT NULL DEFAULT 'day_tour',
      check_in_time TEXT NOT NULL DEFAULT '09:00',
      check_out_time TEXT NOT NULL DEFAULT '18:00',
      image_path TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS package_inclusions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      package_id INTEGER NOT NULL REFERENCES packages(id) ON DELETE CASCADE,
      label TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS bookings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      reference TEXT NOT NULL UNIQUE,
      guest_id INTEGER NOT NULL REFERENCES guests(id),
      package_id INTEGER NOT NULL REFERENCES packages(id),
      reservation_date TEXT NOT NULL,
      check_in_time TEXT,
      check_out_time TEXT,
      guest_count INTEGER NOT NULL,
      total_amount NUMERIC NOT NULL,
      required_down_payment NUMERIC NOT NULL,
      amount_paid NUMERIC NOT NULL DEFAULT 0,
      status TEXT NOT NULL,
      special_requests TEXT,
      expires_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS bookings_date_status_index ON bookings(reservation_date, status);
    CREATE INDEX IF NOT EXISTS bookings_status_index ON bookings(status);
    CREATE TABLE IF NOT EXISTS booking_status_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
      previous_status TEXT,
      new_status TEXT NOT NULL,
      changed_by INTEGER REFERENCES users(id),
      remarks TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
      method TEXT NOT NULL,
      reference_number TEXT,
      amount NUMERIC NOT NULL,
      status TEXT NOT NULL DEFAULT 'submitted',
      verified_by INTEGER REFERENCES users(id),
      verified_at TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS payments_status_index ON payments(status);
    CREATE TABLE IF NOT EXISTS payment_proofs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      payment_id INTEGER NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
      private_path TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      file_size INTEGER NOT NULL,
      checksum TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS temporary_booking_holds (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      booking_id INTEGER NOT NULL UNIQUE REFERENCES bookings(id) ON DELETE CASCADE,
      reservation_date TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS holds_date_expiry_index ON temporary_booking_holds(reservation_date, expires_at);
    CREATE TABLE IF NOT EXISTS blocked_dates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      reservation_date TEXT NOT NULL UNIQUE,
      reason TEXT NOT NULL,
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS resort_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS activity_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id),
      action TEXT NOT NULL,
      subject_type TEXT,
      subject_id INTEGER,
      metadata TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS email_notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
      type TEXT NOT NULL,
      recipient TEXT NOT NULL,
      subject TEXT NOT NULL,
      status TEXT NOT NULL,
      provider_message_id TEXT,
      preview_path TEXT,
      error_message TEXT,
      sent_at TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS email_notifications_booking_index ON email_notifications(booking_id, type, status);
  `)

  const packageColumns = new Set(rows('PRAGMA table_info(packages)').map((column) => column.name))
  if (!packageColumns.has('price_label')) db.run("ALTER TABLE packages ADD COLUMN price_label TEXT NOT NULL DEFAULT 'Starting price'")
  if (!packageColumns.has('promo_name')) db.run("ALTER TABLE packages ADD COLUMN promo_name TEXT NOT NULL DEFAULT ''")
  if (!packageColumns.has('promo_type')) db.run("ALTER TABLE packages ADD COLUMN promo_type TEXT NOT NULL DEFAULT 'none'")
  if (!packageColumns.has('promo_value')) db.run('ALTER TABLE packages ADD COLUMN promo_value NUMERIC NOT NULL DEFAULT 0')
  if (!packageColumns.has('promo_start_date')) db.run('ALTER TABLE packages ADD COLUMN promo_start_date TEXT')
  if (!packageColumns.has('promo_end_date')) db.run('ALTER TABLE packages ADD COLUMN promo_end_date TEXT')
  if (!packageColumns.has('check_in_time')) db.run("ALTER TABLE packages ADD COLUMN check_in_time TEXT NOT NULL DEFAULT '09:00'")
  if (!packageColumns.has('check_out_time')) db.run("ALTER TABLE packages ADD COLUMN check_out_time TEXT NOT NULL DEFAULT '18:00'")
  run("UPDATE packages SET check_in_time = CASE WHEN schedule_type = 'overnight' THEN '14:00' ELSE '09:00' END WHERE check_in_time IS NULL OR check_in_time = ''")
  run("UPDATE packages SET check_out_time = CASE WHEN schedule_type = 'overnight' THEN '11:00' ELSE '18:00' END WHERE check_out_time IS NULL OR check_out_time = ''")
  run("UPDATE packages SET check_in_time = '14:00', check_out_time = '11:00' WHERE schedule_type = 'overnight' AND check_in_time = '09:00' AND check_out_time = '18:00'")

  const timestamp = now()
  ;['owner', 'administrator', 'staff'].forEach((role) => {
    run('INSERT OR IGNORE INTO roles (name, created_at) VALUES (?, ?)', [role, timestamp])
  })
  const role = one("SELECT id FROM roles WHERE name = 'owner'")
  const existingAdmin = one('SELECT id FROM users WHERE email = ?', [adminEmail])
  if (!existingAdmin) {
    const passwordHash = await bcrypt.hash(adminPassword, 12)
    run('INSERT INTO users (name, email, password_hash, role_id, is_active, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?)', ['Local Owner', adminEmail, passwordHash, role.id, timestamp, timestamp])
  }

  const samplePackages = [
    ['daylight', 'Daylight Escape', 'A private day by the water', 4500, 12, 'day_tour', '09:00', '18:00', 'f350fe74-b68d-4155-b7ac-0c9377eb9a96.jpg', 1, ['Private villa access', 'Pool & garden', 'Welcome refreshments']],
    ['overnight', 'Villa Overnight', 'Stay longer, soften the edges', 12000, 12, 'overnight', '14:00', '11:00', 'f79ec9fb-6e54-4752-b2da-e59a404b0760.jpg', 2, ['Private villa access', 'Overnight stay', 'Breakfast setup']],
    ['gathering', 'Gathering House', 'For the people worth bringing', 18000, 20, 'overnight', '14:00', '11:00', 'df967a96-a79e-422a-bc24-215782259379.jpg', 3, ['Whole villa access', 'Event-ready spaces', 'Dedicated host']],
  ]
  samplePackages.forEach(([slug, name, description, price, capacity, schedule, checkInTime, checkOutTime, image, sortOrder, inclusions]) => {
    const existing = one('SELECT id FROM packages WHERE slug = ?', [slug])
    if (!existing) {
      run('INSERT INTO packages (slug, name, description, base_price, price_label, promo_name, promo_type, promo_value, promo_start_date, promo_end_date, capacity, schedule_type, check_in_time, check_out_time, image_path, is_active, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)', [slug, name, description, price, 'Starting price', '', 'none', 0, null, null, capacity, schedule, checkInTime, checkOutTime, image, sortOrder, timestamp, timestamp])
      const packageRow = one('SELECT id FROM packages WHERE slug = ?', [slug])
      inclusions.forEach((label, index) => run('INSERT INTO package_inclusions (package_id, label, sort_order) VALUES (?, ?, ?)', [packageRow.id, label, index]))
    }
  })
  ;[
    ['resort_name', 'Romes Villa Resort'],
    ['currency', 'PHP'],
    ['down_payment_percent', '30'],
    ['temporary_hold_minutes', '15'],
    ['booking_policy', 'Payment proof is reviewed by an authorized resort administrator before confirmation.'],
    ['resort_phone', ''],
    ['facebook_url', 'https://www.facebook.com/profile.php?id=61586592249822'],
    ['instagram_url', ''],
    ['messenger_url', ''],
    ['map_url', ''],
    ['website_tagline', 'A private place to slow down, gather well, and let the day take its own shape.'],
    ['hero_eyebrow', 'Private villa resort'],
    ['hero_title_line1', 'Escape the'],
    ['hero_title_line2', 'ordinary.'],
    ['hero_description', 'A private place to slow down, gather well, and let the day take its own shape.'],
    ['about_description', 'Romes Villa is a private retreat designed around the simple pleasure of being together.'],
    ['cancellation_policy', 'Cancellation policies have not been configured yet.'],
    ['privacy_policy', 'Privacy policy has not been configured yet.'],
    ['terms_conditions', 'Terms and conditions have not been configured yet.'],
  ].forEach(([key, value]) => run('INSERT OR IGNORE INTO resort_settings (key, value, updated_at) VALUES (?, ?, ?)', [key, value, timestamp]))
  await persistDatabase()
}

function readSetting(key, fallback = '') {
  return one('SELECT value FROM resort_settings WHERE key = ?', [key])?.value ?? fallback
}

function requireAuth(req, res, next) {
  const raw = req.headers.authorization || ''
  const token = raw.startsWith('Bearer ') ? raw.slice(7) : null
  if (!token) return res.status(401).json({ message: 'Authentication required.' })
  try {
    const payload = jwt.verify(token, jwtSecret)
    const user = one('SELECT u.id, u.name, u.email, u.is_active, r.name AS role FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = ?', [payload.sub])
    if (!user || !user.is_active) return res.status(401).json({ message: 'Your account is inactive.' })
    req.user = user
    return next()
  } catch {
    return res.status(401).json({ message: 'Invalid or expired session.' })
  }
}

function requireRoles(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) return res.status(403).json({ message: 'You do not have permission for this action.' })
    return next()
  }
}

const loginSchema = z.object({ email: z.string().email(), password: z.string().min(8) })
const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a valid time in HH:MM format.')
const bookingSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  email: z.string().email().max(190),
  mobile: z.string().trim().min(7).max(40),
  packageSlug: z.string().trim().min(2).max(80),
  reservationDate: z.string().refine(isValidDate, 'A valid reservation date is required.'),
  guestCount: z.coerce.number().int().min(1).max(100),
  checkInTime: timeSchema.optional().default('09:00'),
  checkOutTime: timeSchema.optional().default('18:00'),
  specialRequests: z.string().max(2000).optional().default(''),
  paymentMethod: z.string().trim().max(40).optional().default(''),
  paymentReference: z.string().trim().max(120).optional().default(''),
  paymentAmount: z.coerce.number().min(0).max(10000000).optional().default(0),
})

const packageSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().min(2).max(500),
  basePrice: z.coerce.number().positive().max(100000000),
  priceLabel: z.string().trim().min(2).max(80).default('Starting price'),
  capacity: z.coerce.number().int().positive().max(1000),
  scheduleType: z.enum(['day_tour', 'overnight']),
  checkInTime: timeSchema.default('09:00'),
  checkOutTime: timeSchema.default('18:00'),
  isActive: z.boolean().optional().default(true),
  inclusions: z.array(z.string().trim().min(1).max(120)).max(20).default([]),
  promoName: z.string().trim().max(120).default(''),
  promoType: z.enum(['none', 'percent', 'fixed']).default('none'),
  promoValue: z.coerce.number().min(0).max(100000000).default(0),
  promoStartDate: z.preprocess((value) => value === '' || value == null ? null : value, z.string().refine(isValidDate).nullable()).default(null),
  promoEndDate: z.preprocess((value) => value === '' || value == null ? null : value, z.string().refine(isValidDate).nullable()).default(null),
}).superRefine((input, context) => {
  if (input.promoType === 'percent' && input.promoValue > 100) context.addIssue({ code: z.ZodIssueCode.custom, path: ['promoValue'], message: 'Percentage promo cannot exceed 100.' })
  if (input.promoType !== 'none' && input.promoValue <= 0) context.addIssue({ code: z.ZodIssueCode.custom, path: ['promoValue'], message: 'Enter a promo value greater than zero.' })
  if (input.promoStartDate && input.promoEndDate && input.promoEndDate < input.promoStartDate) context.addIssue({ code: z.ZodIssueCode.custom, path: ['promoEndDate'], message: 'Promo end date must be on or after the start date.' })
})

const blockDateSchema = z.object({ date: z.string().refine(isValidDate), reason: z.string().trim().min(2).max(200) })
const manualBookingSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  email: z.string().email().max(190),
  mobile: z.string().trim().min(7).max(40),
  packageSlug: z.string().trim().min(2).max(80),
  reservationDate: z.string().refine(isValidDate, 'A valid reservation date is required.'),
  guestCount: z.coerce.number().int().min(1).max(1000),
  checkInTime: timeSchema.optional().default('09:00'),
  checkOutTime: timeSchema.optional().default('18:00'),
  specialRequests: z.string().max(2000).optional().default(''),
  status: z.enum(['confirmed', 'pending_payment']).default('confirmed'),
  paymentMethod: z.string().trim().max(40).optional().default(''),
  paymentReference: z.string().trim().max(120).optional().default(''),
  paymentAmount: z.coerce.number().min(0).max(100000000).optional().default(0),
})

const escapeHtml = (value) => String(value ?? '')
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&#039;')

const emailMoney = (value) => `PHP ${Number(value || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

function emailList(value, fallback) {
  const lines = String(value || fallback).split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
  return lines.map((line) => `<li>${escapeHtml(line)}</li>`).join('')
}

function emailTransportForResort() {
  if (!process.env.ROMES_SMTP_HOST) return null
  if (!emailTransport) {
    const port = Number(process.env.ROMES_SMTP_PORT || 587)
    emailTransport = nodemailer.createTransport({
      host: process.env.ROMES_SMTP_HOST,
      port,
      secure: process.env.ROMES_SMTP_SECURE === 'true' || port === 465,
      auth: process.env.ROMES_SMTP_USER ? { user: process.env.ROMES_SMTP_USER, pass: process.env.ROMES_SMTP_PASS || '' } : undefined,
    })
  }
  return emailTransport
}

function renderBookingConfirmationEmail(booking, payments) {
  const resortName = readSetting('resort_name', 'Romes Villa Resort')
  const houseRules = readSetting('house_rules', 'House rules have not been configured yet. Please contact the resort before arrival.')
  const checkInInstructions = readSetting('check_in_instructions', 'Check-in instructions have not been configured yet. Please contact the resort before arrival.')
  const resortContact = readSetting('resort_contact', readSetting('resort_email', 'Please contact the resort for assistance.'))
  const resortAddress = readSetting('resort_address', '')
  const paymentRows = payments.length
    ? payments.map((payment) => `<tr><td>${escapeHtml(payment.created_at.slice(0, 10))}</td><td>${escapeHtml(payment.method)}</td><td>${escapeHtml(payment.reference_number || '—')}</td><td>${emailMoney(payment.amount)}</td><td>${escapeHtml(payment.status)}</td></tr>`).join('')
    : '<tr><td colspan="5">No payment entry was recorded.</td></tr>'
  const trackerUrl = `${publicWebUrl.replace(/\/$/, '')}/track`
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(resortName)} reservation ${escapeHtml(booking.reference)}</title><style>body{margin:0;background:#f4efe6;color:#173d33;font-family:Arial,sans-serif;line-height:1.55}.wrap{max-width:720px;margin:0 auto;padding:32px 18px}.card{background:#fffdf8;border:1px solid #ded6c7;padding:30px}.eyebrow{color:#9b753c;font-size:11px;letter-spacing:.14em;text-transform:uppercase}.hero{border-bottom:1px solid #ded6c7;padding-bottom:22px}.hero h1{margin:8px 0;font-family:Georgia,serif;font-size:32px;font-weight:500}.hero p{color:#66746d}.grid{display:grid;grid-template-columns:1fr 1fr;border-top:1px solid #ded6c7;margin-top:22px}.grid div{padding:14px 0;border-bottom:1px solid #ded6c7}.grid span{display:block;color:#77827a;font-size:11px;text-transform:uppercase;letter-spacing:.08em}.grid strong{display:block;margin-top:4px;font-size:15px}.amount{font-size:22px;color:#173d33}.section{margin-top:28px}.section h2{font-family:Georgia,serif;font-size:22px;font-weight:500}.section ul{padding-left:20px}.receipt{width:100%;border-collapse:collapse;font-size:12px}.receipt th,.receipt td{padding:9px 6px;border-bottom:1px solid #ded6c7;text-align:left}.receipt th{color:#77827a;font-size:10px;text-transform:uppercase;letter-spacing:.06em}.note{background:#f4efe6;padding:14px;font-size:11px;color:#66746d}.footer{margin-top:28px;padding-top:18px;border-top:1px solid #ded6c7;color:#66746d;font-size:12px}.footer a{color:#9b753c}</style></head><body><div class="wrap"><div class="card"><div class="hero"><div class="eyebrow">${escapeHtml(resortName)} · Reservation confirmed</div><h1>Your private escape is reserved.</h1><p>Hi ${escapeHtml(booking.guest_name)}, your payment was verified by the resort team. Please keep this email as your reservation confirmation and payment acknowledgment.</p></div><div class="grid"><div><span>Booking reference</span><strong>${escapeHtml(booking.reference)}</strong></div><div><span>Status</span><strong>Confirmed</strong></div><div><span>Package</span><strong>${escapeHtml(booking.package_name)}</strong></div><div><span>Reservation date</span><strong>${escapeHtml(booking.reservation_date)}</strong></div><div><span>Guests</span><strong>${escapeHtml(booking.guest_count)}</strong></div><div><span>Schedule</span><strong>${escapeHtml(booking.check_in_time || '09:00')} — ${escapeHtml(booking.check_out_time || '18:00')}</strong></div></div><div class="section"><h2>Reservation summary</h2><div class="grid"><div><span>Total amount</span><strong class="amount">${emailMoney(booking.total_amount)}</strong></div><div><span>Amount paid</span><strong class="amount">${emailMoney(booking.amount_paid)}</strong></div><div><span>Remaining balance</span><strong class="amount">${emailMoney(Math.max(0, Number(booking.total_amount) - Number(booking.amount_paid)))}</strong></div><div><span>Guest email</span><strong>${escapeHtml(booking.guest_email)}</strong></div></div></div><div class="section"><h2>Payment acknowledgment</h2><table class="receipt"><thead><tr><th>Date</th><th>Method</th><th>Reference</th><th>Amount</th><th>Status</th></tr></thead><tbody>${paymentRows}</tbody></table><p class="note">This is an automatically generated booking confirmation and payment acknowledgment. It is not a BIR-compliant official receipt unless the resort's invoicing setup supports it.</p></div><div class="section"><h2>House rules</h2><ul>${emailList(houseRules, 'Please contact the resort for the current house rules.')}</ul></div><div class="section"><h2>Check-in instructions</h2><ul>${emailList(checkInInstructions, 'Please contact the resort for check-in instructions.')}</ul></div><div class="footer"><strong>${escapeHtml(resortName)}</strong>${resortAddress ? `<br>${escapeHtml(resortAddress)}` : ''}<br>${escapeHtml(resortContact)}<br><br><a href="${escapeHtml(trackerUrl)}">Open the guest booking tracker</a></div></div></div></body></html>`
}

async function sendBookingConfirmationEmail(bookingId) {
  const booking = one(`${bookingQuery()} WHERE b.id = ?`, [bookingId])
  if (!booking) return { status: 'failed', message: 'Booking confirmation email could not find the reservation.' }
  const previous = one("SELECT status, provider_message_id, preview_path FROM email_notifications WHERE booking_id = ? AND type = 'booking_confirmation' ORDER BY id DESC LIMIT 1", [bookingId])
  if (previous?.status === 'sent') return { status: 'sent', message: 'Confirmation email was already sent.' }
  const payments = rows('SELECT method, reference_number, amount, status, created_at FROM payments WHERE booking_id = ? ORDER BY created_at', [bookingId])
  const subject = `Reservation confirmed · ${booking.reference}`
  const html = renderBookingConfirmationEmail(booking, payments)
  const transport = emailTransportForResort()
  let status = 'preview'
  let providerMessageId = null
  let previewPath = null
  let errorMessage = null
  let sentAt = null
  if (transport) {
    try {
      const info = await transport.sendMail({
        from: process.env.ROMES_SMTP_FROM || readSetting('resort_email', adminEmail),
        to: booking.guest_email,
        subject,
        html,
      })
      status = 'sent'
      providerMessageId = info.messageId || null
      sentAt = now()
    } catch (error) {
      status = 'failed'
      errorMessage = String(error?.message || error).slice(0, 1000)
    }
  } else {
    const fileName = `${booking.reference.toLowerCase()}-booking-confirmation.html`
    previewPath = path.join(emailOutboxDir, fileName)
    await fs.writeFile(previewPath, html, 'utf8')
  }
  run('INSERT INTO email_notifications (booking_id, type, recipient, subject, status, provider_message_id, preview_path, error_message, sent_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [bookingId, 'booking_confirmation', booking.guest_email, subject, status, providerMessageId, previewPath ? path.relative(rootDir, previewPath) : null, errorMessage, sentAt, now()])
  await persistDatabase()
  if (status === 'sent') return { status, message: `Confirmation email sent to ${booking.guest_email}.` }
  if (status === 'preview') return { status, message: `SMTP is not configured; email preview saved for ${booking.guest_email}.` }
  return { status, message: `Booking confirmed, but the confirmation email failed: ${errorMessage}` }
}

function makeReference() {
  return `RV-${new Date().getUTCFullYear()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`
}

function timeToMinutes(value, fallback = 0) {
  const match = String(value || '').match(/^(\d{2}):(\d{2})$/)
  if (!match) return fallback
  return Number(match[1]) * 60 + Number(match[2])
}

function dateOffset(date, days) {
  const value = new Date(`${date}T00:00:00Z`)
  value.setUTCDate(value.getUTCDate() + days)
  return value.toISOString().slice(0, 10)
}

function dateTimeFromMinutes(date, minutes) {
  const dayMinutes = ((minutes % (24 * 60)) + (24 * 60)) % (24 * 60)
  const dayOffset = Math.floor(minutes / (24 * 60))
  return `${dateOffset(date, dayOffset)}T${String(Math.floor(dayMinutes / 60)).padStart(2, '0')}:${String(dayMinutes % 60).padStart(2, '0')}:00Z`
}

function reservationWindow(date, checkInTime, checkOutTime, scheduleType = 'day_tour') {
  const start = timeToMinutes(checkInTime, scheduleType === 'overnight' ? 14 * 60 : 9 * 60)
  let end = timeToMinutes(checkOutTime, scheduleType === 'overnight' ? 11 * 60 : 18 * 60)
  if (scheduleType === 'overnight' || end <= start) end += 24 * 60
  return { start: dateTimeFromMinutes(date, start), end: dateTimeFromMinutes(date, end), startMinutes: start, endMinutes: end }
}

function windowsOverlap(first, second) {
  return first.start < second.end && second.start < first.end
}

function bookingConflict(date, packageRow = null, checkInTime = null, checkOutTime = null) {
  if (!packageRow) return one(`SELECT b.id, b.reference, b.status FROM bookings b WHERE b.reservation_date = ? AND b.status IN (${activeBookingStatuses.map(() => '?').join(',')}) LIMIT 1`, [date, ...activeBookingStatuses])
  const requested = reservationWindow(date, checkInTime || packageRow.check_in_time, checkOutTime || packageRow.check_out_time, packageRow.schedule_type)
  const candidates = rows(`
    SELECT b.id, b.reference, b.status, b.reservation_date, b.check_in_time, b.check_out_time, p.schedule_type
    FROM bookings b JOIN packages p ON p.id = b.package_id
    WHERE b.reservation_date BETWEEN ? AND ? AND b.status IN (${activeBookingStatuses.map(() => '?').join(',')})
  `, [dateOffset(date, -1), dateOffset(date, 1), ...activeBookingStatuses])
  return candidates.find((booking) => windowsOverlap(requested, reservationWindow(booking.reservation_date, booking.check_in_time, booking.check_out_time, booking.schedule_type))) || null
}

function slotStatus(date, slot, bookings, blocked) {
  const today = new Date().toISOString().slice(0, 10)
  if (date < today) return 'past'
  if (blocked) return 'unavailable'
  const ranges = {
    morning: { start: 9 * 60, end: 14 * 60 },
    night: { start: 14 * 60, end: 24 * 60 },
    overnight: null,
  }
  const matching = bookings.filter((booking) => {
    if (slot === 'overnight') {
      const window = reservationWindow(booking.reservation_date, booking.check_in_time, booking.check_out_time, booking.schedule_type)
      return windowsOverlap(window, reservationWindow(date, '14:00', '11:00', 'overnight'))
    }
    const window = reservationWindow(booking.reservation_date, booking.check_in_time, booking.check_out_time, booking.schedule_type)
    const slotStart = reservationWindow(date, `${String(Math.floor(ranges[slot].start / 60)).padStart(2, '0')}:${String(ranges[slot].start % 60).padStart(2, '0')}`, `${String(Math.floor(ranges[slot].end / 60) % 24).padStart(2, '0')}:${String(ranges[slot].end % 60).padStart(2, '0')}`, 'day_tour')
    return windowsOverlap(window, slotStart)
  })
  if (!matching.length) return 'available'
  return matching.some((booking) => booking.status === 'pending_payment') ? 'hold' : 'unavailable'
}

function createUpload() {
  return multer({
    storage: multer.diskStorage({
      destination: (_req, _file, callback) => callback(null, privateStorageDir),
      filename: (_req, file, callback) => callback(null, `payment-${Date.now()}-${crypto.randomBytes(6).toString('hex')}${path.extname(file.originalname).toLowerCase()}`),
    }),
    limits: { fileSize: 5 * 1024 * 1024 },
    fileFilter: (_req, file, callback) => callback(null, ['image/png', 'image/jpeg', 'application/pdf'].includes(file.mimetype)),
  })
}

function createPaymentMediaUpload() {
  return multer({
    storage: multer.diskStorage({
      destination: (_req, _file, callback) => callback(null, publicPaymentStorageDir),
      filename: (_req, file, callback) => callback(null, `payment-qr-${Date.now()}-${crypto.randomBytes(6).toString('hex')}${path.extname(file.originalname).toLowerCase()}`),
    }),
    limits: { fileSize: 5 * 1024 * 1024 },
    fileFilter: (_req, file, callback) => callback(null, ['image/png', 'image/jpeg', 'image/webp'].includes(file.mimetype)),
  })
}

async function main() {
  await initializeDatabase()
  const app = express()
  app.disable('x-powered-by')
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('X-Frame-Options', 'DENY')
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
    next()
  })
  app.use(cors({ origin: process.env.ROMES_WEB_ORIGIN || true }))
  app.use(express.json({ limit: '1mb' }))
  app.use(express.urlencoded({ extended: true, limit: '1mb' }))
  app.use('/payment-media', express.static(publicPaymentStorageDir, { index: false, maxAge: '1h' }))

  app.get('/api/health', (_req, res) => res.json({ ok: true, service: 'romes-villa-api', database: 'sqlite' }))

  app.post('/api/auth/login', async (req, res, next) => {
    try {
      const email = String(req.body?.email || '').toLowerCase()
      const attempt = loginAttempts.get(email) || { count: 0, resetAt: Date.now() + 10 * 60 * 1000 }
      if (attempt.resetAt < Date.now()) { attempt.count = 0; attempt.resetAt = Date.now() + 10 * 60 * 1000 }
      if (attempt.count >= 10) return res.status(429).json({ message: 'Too many login attempts. Try again later.' })
      const input = loginSchema.parse({ email, password: req.body?.password })
      const user = one('SELECT u.*, r.name AS role FROM users u JOIN roles r ON r.id = u.role_id WHERE u.email = ?', [input.email])
      if (!user || !user.is_active || !(await bcrypt.compare(input.password, user.password_hash))) {
        attempt.count += 1
        loginAttempts.set(email, attempt)
        return res.status(401).json({ message: 'Incorrect email or password.' })
      }
      loginAttempts.delete(email)
      const token = jwt.sign({ sub: user.id, role: user.role }, jwtSecret, { expiresIn: '8h' })
      activity(user.id, 'login', 'user', user.id)
      await persistDatabase()
      return res.json({ token, user: { id: Number(user.id), name: user.name, email: user.email, role: user.role } })
    } catch (error) { return next(error) }
  })

  app.get('/api/auth/me', requireAuth, (req, res) => res.json({ user: { id: Number(req.user.id), name: req.user.name, email: req.user.email, role: req.user.role } }))

  app.get('/api/packages', (req, res) => {
    const pricingDate = String(req.query.date || new Date().toISOString().slice(0, 10))
    if (!isValidDate(pricingDate)) return res.status(400).json({ message: 'Invalid pricing date.' })
    const result = rows('SELECT * FROM packages WHERE is_active = 1 ORDER BY sort_order, id').map((item) => publicPackage(item, pricingDate))
    return res.json({ packages: result })
  })

  app.get('/api/public-settings', (_req, res) => {
    const allowed = ['resort_name', 'currency', 'down_payment_percent', 'temporary_hold_minutes', 'booking_policy', 'cancellation_policy', 'privacy_policy', 'terms_conditions', 'gcash_qr_url', 'maya_qr_url', 'bank_qr_url', 'bank_account', 'house_rules', 'check_in_instructions', 'resort_contact', 'resort_phone', 'resort_address', 'resort_email', 'facebook_url', 'instagram_url', 'messenger_url', 'map_url', 'website_tagline', 'hero_eyebrow', 'hero_title_line1', 'hero_title_line2', 'hero_description', 'about_description']
    const settings = Object.fromEntries(rows('SELECT key, value FROM resort_settings').filter((item) => allowed.includes(item.key)).map((item) => [item.key, item.value]))
    return res.json({ settings })
  })

  app.get('/api/availability', (req, res) => {
    cleanExpiredHolds()
    const from = String(req.query.from || new Date().toISOString().slice(0, 10))
    const to = String(req.query.to || from)
    if (!isValidDate(from) || !isValidDate(to) || from > to) return res.status(400).json({ message: 'Invalid date range.' })
    const packageSlug = String(req.query.package || '')
    const packageRow = packageSlug ? one('SELECT * FROM packages WHERE slug = ? AND is_active = 1', [packageSlug]) : null
    if (packageSlug && !packageRow) return res.status(400).json({ message: 'Invalid package.' })
    const blocked = new Map(rows('SELECT reservation_date, reason FROM blocked_dates WHERE reservation_date BETWEEN ? AND ?', [from, to]).map((item) => [item.reservation_date, item.reason]))
    const bookingRows = rows(`
      SELECT b.reservation_date, b.status, b.expires_at, b.check_in_time, b.check_out_time, p.schedule_type
      FROM bookings b JOIN packages p ON p.id = b.package_id
      WHERE b.reservation_date BETWEEN ? AND ? AND b.status IN (${activeBookingStatuses.map(() => '?').join(',')})
    `, [dateOffset(from, -1), dateOffset(to, 1), ...activeBookingStatuses])
    const today = new Date().toISOString().slice(0, 10)
    const availability = dateRange(from, to).map((date) => {
      let status = date < today ? 'past' : 'available'
      let reason = ''
      if (blocked.has(date)) { status = 'unavailable'; reason = blocked.get(date) }
      const conflict = packageRow ? bookingConflict(date, packageRow, packageRow.check_in_time, packageRow.check_out_time) : bookingRows.find((booking) => booking.reservation_date === date)
      if (conflict && status !== 'past') {
        status = conflict.status === 'pending_payment' ? 'hold' : 'unavailable'
        reason = conflict.status === 'pending_payment' ? 'Temporary hold' : 'Reserved'
      }
      const slots = {
        morning: slotStatus(date, 'morning', bookingRows, blocked.has(date)),
        night: slotStatus(date, 'night', bookingRows, blocked.has(date)),
        overnight: slotStatus(date, 'overnight', bookingRows, blocked.has(date)),
      }
      const pricing = packageRow ? packagePricing(packageRow, date) : null
      return { date, status, reason, slots, pricing: pricing ? { price: pricing.finalPrice, basePrice: pricing.basePrice, promoActive: pricing.active, promoName: packageRow.promo_name || '', discountAmount: pricing.discountAmount } : null }
    })
    return res.json({ from, to, availability })
  })

  const upload = createUpload()
  const paymentMediaUpload = createPaymentMediaUpload()
  app.post('/api/bookings', upload.single('proof'), async (req, res, next) => {
    let filePath = req.file?.path
    try {
      cleanExpiredHolds()
      const input = bookingSchema.parse(req.body)
      const packageRow = one('SELECT * FROM packages WHERE slug = ? AND is_active = 1', [input.packageSlug])
      if (!packageRow) return res.status(422).json({ message: 'The selected package is not available.' })
      if (input.guestCount > Number(packageRow.capacity)) return res.status(422).json({ message: `This package allows up to ${packageRow.capacity} guests.` })
      if (input.reservationDate < new Date().toISOString().slice(0, 10)) return res.status(422).json({ message: 'Please choose a future reservation date.' })
      if (one('SELECT id FROM blocked_dates WHERE reservation_date = ?', [input.reservationDate])) return res.status(409).json({ message: 'That date is blocked by the resort.' })
      if (bookingConflict(input.reservationDate, packageRow, input.checkInTime, input.checkOutTime)) return res.status(409).json({ message: 'That time window is no longer available.' })

      const holdMinutes = Number(readSetting('temporary_hold_minutes', '15'))
      const pricing = packagePricing(packageRow, input.reservationDate)
      const requiredDownPayment = Number((pricing.finalPrice * Number(readSetting('down_payment_percent', '30')) / 100).toFixed(2))
      const hasPaymentSubmission = Boolean(req.file || input.paymentReference || input.paymentAmount > 0)
      if (hasPaymentSubmission && input.paymentAmount <= 0) return res.status(422).json({ message: 'Enter the amount paid when submitting payment details or proof.' })
      const bookingStatus = hasPaymentSubmission ? 'for_verification' : 'pending_payment'
      const expiresAt = bookingStatus === 'pending_payment' ? new Date(Date.now() + holdMinutes * 60 * 1000).toISOString() : null
      const proofChecksum = req.file ? crypto.createHash('sha256').update(await fs.readFile(req.file.path)).digest('hex') : null
      let created
      withTransaction(() => {
        const timestamp = now()
        let guest = one('SELECT id FROM guests WHERE email = ? ORDER BY id DESC LIMIT 1', [input.email])
        if (guest) run('UPDATE guests SET full_name = ?, mobile = ?, updated_at = ? WHERE id = ?', [input.fullName, input.mobile, timestamp, guest.id])
        else {
          run('INSERT INTO guests (full_name, email, mobile, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', [input.fullName, input.email, input.mobile, timestamp, timestamp])
          guest = one('SELECT last_insert_rowid() AS id')
        }
        let reference = makeReference()
        while (one('SELECT id FROM bookings WHERE reference = ?', [reference])) reference = makeReference()
        run('INSERT INTO bookings (reference, guest_id, package_id, reservation_date, check_in_time, check_out_time, guest_count, total_amount, required_down_payment, amount_paid, status, special_requests, expires_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)', [reference, guest.id, packageRow.id, input.reservationDate, input.checkInTime, input.checkOutTime, input.guestCount, pricing.finalPrice, requiredDownPayment, bookingStatus, input.specialRequests, expiresAt, timestamp, timestamp])
        const bookingId = one('SELECT last_insert_rowid() AS id').id
        run('INSERT INTO booking_status_logs (booking_id, previous_status, new_status, remarks, created_at) VALUES (?, ?, ?, ?, ?)', [bookingId, null, bookingStatus, 'Guest reservation request received.', timestamp])
        if (bookingStatus === 'pending_payment') run('INSERT INTO temporary_booking_holds (booking_id, reservation_date, expires_at, created_at) VALUES (?, ?, ?, ?)', [bookingId, input.reservationDate, expiresAt, timestamp])
        if (hasPaymentSubmission) {
          run('INSERT INTO payments (booking_id, method, reference_number, amount, status, created_at) VALUES (?, ?, ?, ?, ?, ?)', [bookingId, input.paymentMethod || 'Manual transfer', input.paymentReference || null, input.paymentAmount || 0, 'submitted', timestamp])
          const paymentId = one('SELECT last_insert_rowid() AS id').id
          if (req.file) {
            run('INSERT INTO payment_proofs (payment_id, private_path, mime_type, file_size, checksum, created_at) VALUES (?, ?, ?, ?, ?, ?)', [paymentId, path.relative(rootDir, req.file.path), req.file.mimetype, req.file.size, proofChecksum, timestamp])
          }
        }
        activity(null, 'booking_created', 'booking', bookingId, { reference, status: bookingStatus })
        created = one(`${bookingQuery()} WHERE b.id = ?`, [bookingId])
      })
      await persistDatabase()
      filePath = null
      return res.status(201).json({ booking: publicBooking(created), message: 'Reservation request received. An administrator must verify payment before confirmation.' })
    } catch (error) {
      if (filePath) await fs.unlink(filePath).catch(() => {})
      return next(error)
    }
  })

  app.post('/api/track', (req, res) => {
    const reference = String(req.body?.reference || '').trim().toUpperCase()
    const email = String(req.body?.email || '').trim().toLowerCase()
    if (!reference || !email) return res.status(422).json({ message: 'Booking reference and email are required.' })
    const booking = one(`${bookingQuery()} WHERE upper(b.reference) = ? AND lower(g.email) = ?`, [reference, email])
    if (!booking) return res.status(404).json({ message: 'No booking matched those details.' })
    const payments = rows('SELECT method, reference_number, amount, status, verified_at, created_at FROM payments WHERE booking_id = ? ORDER BY created_at', [booking.id])
    return res.json({ booking: publicBooking(booking), payments })
  })

  app.get('/api/admin/stats', requireAuth, requireRoles('owner', 'administrator', 'staff'), (req, res) => {
    cleanExpiredHolds()
    const metrics = one(`SELECT
      COUNT(*) AS total_bookings,
      SUM(CASE WHEN status IN ('pending_payment', 'for_verification') THEN 1 ELSE 0 END) AS pending_reservations,
      SUM(CASE WHEN status = 'confirmed' THEN 1 ELSE 0 END) AS confirmed_reservations,
      SUM(CASE WHEN status = 'for_verification' THEN 1 ELSE 0 END) AS pending_verification,
      COALESCE(SUM(CASE WHEN status IN ('confirmed', 'completed') THEN amount_paid ELSE 0 END), 0) AS collected_payments,
      COALESCE(SUM(CASE WHEN status IN ('confirmed', 'for_verification') THEN total_amount - amount_paid ELSE 0 END), 0) AS outstanding_balance
      FROM bookings`)
    const trend = rows("SELECT substr(created_at, 1, 7) AS month, COUNT(*) AS bookings, COALESCE(SUM(total_amount), 0) AS gross FROM bookings GROUP BY month ORDER BY month DESC LIMIT 6").reverse()
    return res.json({ metrics: Object.fromEntries(Object.entries(metrics).map(([key, value]) => [key, Number(value || 0)])), trend })
  })

  app.get('/api/admin/bookings', requireAuth, requireRoles('owner', 'administrator', 'staff'), (req, res) => {
    cleanExpiredHolds()
    const params = []
    const filters = []
    if (req.query.status && statusValues.includes(String(req.query.status))) { filters.push('b.status = ?'); params.push(String(req.query.status)) }
    if (req.query.q) { filters.push('(lower(b.reference) LIKE ? OR lower(g.full_name) LIKE ? OR lower(g.email) LIKE ?)'); const query = `%${String(req.query.q).toLowerCase()}%`; params.push(query, query, query) }
    const suffix = filters.length ? ` WHERE ${filters.join(' AND ')}` : ''
    const bookings = rows(`${bookingQuery()}${suffix} ORDER BY b.created_at DESC LIMIT 200`, params).map(publicBooking)
    return res.json({ bookings })
  })

  app.post('/api/admin/bookings', requireAuth, requireRoles('owner', 'administrator'), async (req, res, next) => {
    try {
      cleanExpiredHolds()
      const input = manualBookingSchema.parse(req.body)
      const packageRow = one('SELECT * FROM packages WHERE slug = ?', [input.packageSlug])
      if (!packageRow) return res.status(422).json({ message: 'The selected package does not exist.' })
      if (!packageRow.is_active) return res.status(422).json({ message: 'Activate the selected package before using it for a new booking.' })
      if (input.guestCount > Number(packageRow.capacity)) return res.status(422).json({ message: `This package allows up to ${packageRow.capacity} guests.` })
      if (input.reservationDate < new Date().toISOString().slice(0, 10)) return res.status(422).json({ message: 'Please choose today or a future reservation date.' })
      if (one('SELECT id FROM blocked_dates WHERE reservation_date = ?', [input.reservationDate])) return res.status(409).json({ message: 'That date is blocked by the resort.' })
      if (bookingConflict(input.reservationDate, packageRow, input.checkInTime, input.checkOutTime)) return res.status(409).json({ message: 'That time window is no longer available.' })

      const pricing = packagePricing(packageRow, input.reservationDate)
      const requiredDownPayment = Number((pricing.finalPrice * Number(readSetting('down_payment_percent', '30')) / 100).toFixed(2))
      const paymentAmount = Number(input.paymentAmount || 0)
      const hasPayment = Boolean(paymentAmount > 0 || input.paymentMethod || input.paymentReference)
      if (hasPayment && paymentAmount <= 0) return res.status(422).json({ message: 'Enter the amount paid when recording a manual payment.' })
      if (paymentAmount > pricing.finalPrice) return res.status(422).json({ message: 'The recorded payment cannot be greater than the booking total.' })
      const expiresAt = input.status === 'pending_payment' ? new Date(Date.now() + Number(readSetting('temporary_hold_minutes', '15')) * 60 * 1000).toISOString() : null
      let created
      withTransaction(() => {
        const timestamp = now()
        let guest = one('SELECT id FROM guests WHERE email = ? ORDER BY id DESC LIMIT 1', [input.email])
        if (guest) run('UPDATE guests SET full_name = ?, mobile = ?, updated_at = ? WHERE id = ?', [input.fullName, input.mobile, timestamp, guest.id])
        else {
          run('INSERT INTO guests (full_name, email, mobile, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', [input.fullName, input.email, input.mobile, timestamp, timestamp])
          guest = one('SELECT last_insert_rowid() AS id')
        }
        let reference = makeReference()
        while (one('SELECT id FROM bookings WHERE reference = ?', [reference])) reference = makeReference()
        const amountPaid = input.status === 'confirmed' ? paymentAmount : 0
        run('INSERT INTO bookings (reference, guest_id, package_id, reservation_date, check_in_time, check_out_time, guest_count, total_amount, required_down_payment, amount_paid, status, special_requests, expires_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [reference, guest.id, packageRow.id, input.reservationDate, input.checkInTime, input.checkOutTime, input.guestCount, pricing.finalPrice, requiredDownPayment, amountPaid, input.status, input.specialRequests, expiresAt, timestamp, timestamp])
        const bookingId = one('SELECT last_insert_rowid() AS id').id
        run('INSERT INTO booking_status_logs (booking_id, previous_status, new_status, changed_by, remarks, created_at) VALUES (?, ?, ?, ?, ?, ?)', [bookingId, null, input.status, req.user.id, 'Manual reservation added by resort staff.', timestamp])
        if (input.status === 'pending_payment') run('INSERT INTO temporary_booking_holds (booking_id, reservation_date, expires_at, created_at) VALUES (?, ?, ?, ?)', [bookingId, input.reservationDate, expiresAt, timestamp])
        if (hasPayment) run('INSERT INTO payments (booking_id, method, reference_number, amount, status, verified_by, verified_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [bookingId, input.paymentMethod || 'Manual transfer', input.paymentReference || null, paymentAmount, input.status === 'confirmed' ? 'verified' : 'submitted', input.status === 'confirmed' ? req.user.id : null, input.status === 'confirmed' ? timestamp : null, timestamp])
        activity(req.user.id, 'manual_booking_created', 'booking', bookingId, { reference, status: input.status })
        created = one(`${bookingQuery()} WHERE b.id = ?`, [bookingId])
      })
      await persistDatabase()
      const emailStatus = input.status === 'confirmed' ? await sendBookingConfirmationEmail(created.id) : null
      return res.status(201).json({ booking: publicBooking(created), message: 'Manual booking added and calendar availability updated.', emailStatus })
    } catch (error) { return next(error) }
  })

  app.get('/api/admin/bookings/:id', requireAuth, requireRoles('owner', 'administrator', 'staff'), (req, res) => {
    const booking = one(`${bookingQuery()} WHERE b.id = ?`, [req.params.id])
    if (!booking) return res.status(404).json({ message: 'Booking not found.' })
    return res.json({ booking: publicBooking(booking), payments: rows('SELECT p.*, pp.id AS proof_id, pp.mime_type, pp.file_size FROM payments p LEFT JOIN payment_proofs pp ON pp.payment_id = p.id WHERE p.booking_id = ? ORDER BY p.created_at DESC', [booking.id]), statusLogs: rows('SELECT l.*, u.name AS changed_by_name FROM booking_status_logs l LEFT JOIN users u ON u.id = l.changed_by WHERE l.booking_id = ? ORDER BY l.created_at DESC', [booking.id]) })
  })

  app.patch('/api/admin/bookings/:id/status', requireAuth, requireRoles('owner', 'administrator'), async (req, res, next) => {
    try {
      const nextStatus = String(req.body?.status || '')
      const remarks = String(req.body?.remarks || '').trim().slice(0, 1000)
      if (!statusValues.includes(nextStatus)) return res.status(422).json({ message: 'Invalid booking status.' })
      const booking = one(`${bookingQuery()} WHERE b.id = ?`, [req.params.id])
      if (!booking) return res.status(404).json({ message: 'Booking not found.' })
      if (nextStatus === 'confirmed') {
        const unverifiedPayment = one("SELECT id FROM payments WHERE booking_id = ? AND status = 'submitted'", [booking.id])
        if (unverifiedPayment) return res.status(409).json({ message: 'Verify the submitted payment before confirming this booking.' })
      }
      withTransaction(() => {
        run('UPDATE bookings SET status = ?, expires_at = NULL, updated_at = ? WHERE id = ?', [nextStatus, now(), booking.id])
        run('DELETE FROM temporary_booking_holds WHERE booking_id = ?', [booking.id])
        run('INSERT INTO booking_status_logs (booking_id, previous_status, new_status, changed_by, remarks, created_at) VALUES (?, ?, ?, ?, ?, ?)', [booking.id, booking.status, nextStatus, req.user.id, remarks || null, now()])
        activity(req.user.id, 'booking_status_changed', 'booking', booking.id, { previousStatus: booking.status, newStatus: nextStatus })
      })
      await persistDatabase()
      const emailStatus = nextStatus === 'confirmed' ? await sendBookingConfirmationEmail(booking.id) : null
      return res.json({ booking: publicBooking(one(`${bookingQuery()} WHERE b.id = ?`, [booking.id])), emailStatus })
    } catch (error) { return next(error) }
  })

  app.get('/api/admin/payments', requireAuth, requireRoles('owner', 'administrator', 'staff'), (req, res) => {
    const status = req.query.status ? String(req.query.status) : 'submitted'
    const payments = rows(`SELECT p.*, b.reference, b.reservation_date, b.total_amount, g.full_name AS guest_name, g.email AS guest_email, pp.id AS proof_id, pp.mime_type, pp.file_size FROM payments p JOIN bookings b ON b.id = p.booking_id JOIN guests g ON g.id = b.guest_id LEFT JOIN payment_proofs pp ON pp.payment_id = p.id WHERE p.status = ? ORDER BY p.created_at DESC`, [status])
    return res.json({ payments })
  })

  app.patch('/api/admin/payments/:id', requireAuth, requireRoles('owner', 'administrator'), async (req, res, next) => {
    try {
      const nextStatus = String(req.body?.status || '')
      const remarks = String(req.body?.remarks || '').trim().slice(0, 1000)
      if (!['verified', 'rejected'].includes(nextStatus)) return res.status(422).json({ message: 'Payment status must be verified or rejected.' })
      const payment = one('SELECT * FROM payments WHERE id = ?', [req.params.id])
      if (!payment) return res.status(404).json({ message: 'Payment not found.' })
      if (payment.status !== 'submitted') return res.status(409).json({ message: 'This payment has already been processed.' })
      withTransaction(() => {
        const timestamp = now()
        run('UPDATE payments SET status = ?, verified_by = ?, verified_at = ? WHERE id = ?', [nextStatus, req.user.id, timestamp, payment.id])
        const booking = one('SELECT * FROM bookings WHERE id = ?', [payment.booking_id])
        if (nextStatus === 'verified') {
          run('UPDATE bookings SET amount_paid = amount_paid + ?, status = ?, expires_at = NULL, updated_at = ? WHERE id = ?', [payment.amount, 'confirmed', timestamp, booking.id])
          run('DELETE FROM temporary_booking_holds WHERE booking_id = ?', [booking.id])
          run('INSERT INTO booking_status_logs (booking_id, previous_status, new_status, changed_by, remarks, created_at) VALUES (?, ?, ?, ?, ?, ?)', [booking.id, booking.status, 'confirmed', req.user.id, remarks || 'Payment verified.', timestamp])
        } else {
          run('UPDATE bookings SET status = ?, updated_at = ? WHERE id = ?', ['rejected', timestamp, booking.id])
          run('INSERT INTO booking_status_logs (booking_id, previous_status, new_status, changed_by, remarks, created_at) VALUES (?, ?, ?, ?, ?, ?)', [booking.id, booking.status, 'rejected', req.user.id, remarks || 'Payment proof rejected.', timestamp])
        }
        activity(req.user.id, `payment_${nextStatus}`, 'payment', payment.id, { bookingId: payment.booking_id })
      })
      await persistDatabase()
      const emailStatus = nextStatus === 'verified' ? await sendBookingConfirmationEmail(payment.booking_id) : null
      return res.json({ message: `Payment ${nextStatus}.`, emailStatus })
    } catch (error) { return next(error) }
  })

  app.get('/api/admin/payments/:id/proof', requireAuth, requireRoles('owner', 'administrator', 'staff'), (req, res) => {
    const proof = one('SELECT private_path, mime_type FROM payment_proofs WHERE payment_id = ?', [req.params.id])
    if (!proof) return res.status(404).json({ message: 'Payment proof not found.' })
    const absolutePath = path.resolve(rootDir, proof.private_path)
    if (!absolutePath.startsWith(path.resolve(privateStorageDir))) return res.status(400).json({ message: 'Invalid proof path.' })
    return res.type(proof.mime_type).sendFile(absolutePath)
  })

  app.get('/api/admin/blocked-dates', requireAuth, requireRoles('owner', 'administrator', 'staff'), (_req, res) => res.json({ blockedDates: rows('SELECT * FROM blocked_dates ORDER BY reservation_date') }))

  app.post('/api/admin/blocked-dates', requireAuth, requireRoles('owner', 'administrator'), async (req, res, next) => {
    try {
      const input = blockDateSchema.parse(req.body)
      if (bookingConflict(input.date)) return res.status(409).json({ message: 'That date already has an active reservation or hold.' })
      run('INSERT INTO blocked_dates (reservation_date, reason, created_by, created_at) VALUES (?, ?, ?, ?)', [input.date, input.reason, req.user.id, now()])
      activity(req.user.id, 'blocked_date_created', 'blocked_date', null, input)
      await persistDatabase()
      return res.status(201).json({ blockedDate: one('SELECT * FROM blocked_dates WHERE reservation_date = ?', [input.date]) })
    } catch (error) { return next(error) }
  })

  app.delete('/api/admin/blocked-dates/:date', requireAuth, requireRoles('owner', 'administrator'), async (req, res, next) => {
    try {
      run('DELETE FROM blocked_dates WHERE reservation_date = ?', [req.params.date])
      activity(req.user.id, 'blocked_date_deleted', 'blocked_date', null, { date: req.params.date })
      await persistDatabase()
      return res.json({ message: 'Blocked date removed.' })
    } catch (error) { return next(error) }
  })

  app.get('/api/admin/packages', requireAuth, requireRoles('owner', 'administrator', 'staff'), (_req, res) => res.json({ packages: rows('SELECT * FROM packages ORDER BY sort_order, id').map(publicPackage) }))

  app.patch('/api/admin/packages/:id', requireAuth, requireRoles('owner', 'administrator'), async (req, res, next) => {
    try {
      const input = packageSchema.parse(req.body)
      const packageRow = one('SELECT * FROM packages WHERE id = ?', [req.params.id])
      if (!packageRow) return res.status(404).json({ message: 'Package not found.' })
      withTransaction(() => {
        run('UPDATE packages SET name = ?, description = ?, base_price = ?, price_label = ?, capacity = ?, schedule_type = ?, check_in_time = ?, check_out_time = ?, is_active = ?, promo_name = ?, promo_type = ?, promo_value = ?, promo_start_date = ?, promo_end_date = ?, updated_at = ? WHERE id = ?', [input.name, input.description, input.basePrice, input.priceLabel, input.capacity, input.scheduleType, input.checkInTime, input.checkOutTime, input.isActive ? 1 : 0, input.promoName, input.promoType, input.promoValue, input.promoStartDate, input.promoEndDate, now(), packageRow.id])
        run('DELETE FROM package_inclusions WHERE package_id = ?', [packageRow.id])
        input.inclusions.forEach((label, index) => run('INSERT INTO package_inclusions (package_id, label, sort_order) VALUES (?, ?, ?)', [packageRow.id, label, index]))
        activity(req.user.id, 'package_updated', 'package', packageRow.id, input)
      })
      await persistDatabase()
      return res.json({ package: publicPackage(one('SELECT * FROM packages WHERE id = ?', [packageRow.id])) })
    } catch (error) { return next(error) }
  })

  app.get('/api/admin/settings', requireAuth, requireRoles('owner', 'administrator'), (_req, res) => {
    const settings = Object.fromEntries(rows('SELECT key, value FROM resort_settings').map((item) => [item.key, item.value]))
    return res.json({ settings })
  })

  app.patch('/api/admin/settings', requireAuth, requireRoles('owner', 'administrator'), async (req, res, next) => {
    try {
      const allowed = ['resort_name', 'currency', 'down_payment_percent', 'temporary_hold_minutes', 'booking_policy', 'cancellation_policy', 'privacy_policy', 'terms_conditions', 'gcash_qr_url', 'maya_qr_url', 'bank_qr_url', 'bank_account', 'house_rules', 'check_in_instructions', 'resort_contact', 'resort_phone', 'resort_address', 'resort_email', 'facebook_url', 'instagram_url', 'messenger_url', 'map_url', 'website_tagline', 'hero_eyebrow', 'hero_title_line1', 'hero_title_line2', 'hero_description', 'about_description']
      const timestamp = now()
      Object.entries(req.body || {}).filter(([key, value]) => allowed.includes(key) && typeof value === 'string').forEach(([key, value]) => run('INSERT INTO resort_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at', [key, value.slice(0, 3000), timestamp]))
      activity(req.user.id, 'settings_updated', 'settings', null, { keys: Object.keys(req.body || {}).filter((key) => allowed.includes(key)) })
      await persistDatabase()
      const settings = Object.fromEntries(rows('SELECT key, value FROM resort_settings').map((item) => [item.key, item.value]))
      return res.json({ settings })
    } catch (error) { return next(error) }
  })

  app.post('/api/admin/payment-media', requireAuth, requireRoles('owner', 'administrator'), paymentMediaUpload.single('file'), async (req, res, next) => {
    let filePath = req.file?.path
    try {
      const kind = String(req.body?.kind || '')
      const settingKey = ({ gcash: 'gcash_qr_url', maya: 'maya_qr_url', bank: 'bank_qr_url' })[kind]
      if (!settingKey) {
        if (filePath) await fs.unlink(filePath).catch(() => {})
        filePath = null
        return res.status(422).json({ message: 'Choose a valid payment QR type.' })
      }
      if (!req.file) return res.status(422).json({ message: 'Upload a PNG, JPG, or WEBP QR image up to 5 MB.' })
      const publicUrl = `/payment-media/${req.file.filename}`
      run('INSERT INTO resort_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at', [settingKey, publicUrl, now()])
      activity(req.user.id, 'payment_qr_uploaded', 'setting', null, { settingKey, fileName: req.file.filename })
      await persistDatabase()
      filePath = null
      return res.status(201).json({ settingKey, url: publicUrl, message: 'Payment QR uploaded.' })
    } catch (error) {
      if (filePath) await fs.unlink(filePath).catch(() => {})
      return next(error)
    }
  })

  app.use((error, _req, res, _next) => {
    if (error instanceof z.ZodError) return res.status(422).json({ message: 'Please check the submitted fields.', fields: error.flatten().fieldErrors })
    if (error?.code === 'LIMIT_FILE_SIZE') return res.status(422).json({ message: 'The uploaded file must be 5 MB or smaller.' })
    if (error?.code === 'LIMIT_UNEXPECTED_FILE') return res.status(422).json({ message: 'Only one upload file is allowed.' })
    console.error(error)
    return res.status(500).json({ message: 'Unexpected server error.' })
  })

  app.listen(port, () => {
    console.log(`Romes Villa API running at http://127.0.0.1:${port}`)
    console.log(`Local admin: ${adminEmail}`)
    console.log('Set ROMES_ADMIN_PASSWORD before deployment; the printed default is for local development only.')
  })
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
