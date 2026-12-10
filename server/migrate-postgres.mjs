import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import dotenv from 'dotenv'
import pg from 'pg'
import bcrypt from 'bcryptjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const rootDir = path.resolve(__dirname, '..')
dotenv.config({ path: path.join(rootDir, '.env.production.local') })

const { Pool } = pg
const connectionString = process.env.DATABASE_URL || process.env.POSTGRES_URL
if (!connectionString) throw new Error('DATABASE_URL is not available. Pull Vercel production environment variables first.')

const pool = new Pool({
  connectionString,
  ssl: { rejectUnauthorized: false },
  max: 2,
})

const now = new Date()
const adminEmail = process.env.ROMES_ADMIN_EMAIL || 'admin@romesvilla.local'
const adminPassword = process.env.ROMES_ADMIN_PASSWORD || 'ChangeMe123!'

const settings = [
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
]

const packages = [
  ['daylight', 'Daylight Escape', 'A private day by the water', 4500, 12, 'day_tour', '09:00', '18:00', 'f350fe74-b68d-4155-b7ac-0c9377eb9a96.jpg', 1, ['Private villa access', 'Pool & garden', 'Welcome refreshments']],
  ['overnight', 'Villa Overnight', 'Stay longer, soften the edges', 12000, 12, 'overnight', '14:00', '11:00', 'f79ec9fb-6e54-4752-b2da-e59a404b0760.jpg', 2, ['Private villa access', 'Overnight stay', 'Breakfast setup']],
  ['gathering', 'Gathering House', 'For the people worth bringing', 18000, 20, 'overnight', '14:00', '11:00', 'df967a96-a79e-422a-bc24-215782259379.jpg', 3, ['Whole villa access', 'Event-ready spaces', 'Dedicated host']],
]

async function main() {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const schema = await fs.readFile(path.join(__dirname, 'schema.postgres.sql'), 'utf8')
    await client.query(schema)
    await client.query('ALTER TABLE payment_proofs ADD COLUMN IF NOT EXISTS file_data BYTEA')
    await client.query('ALTER TABLE payment_proofs ADD COLUMN IF NOT EXISTS original_name TEXT')

    for (const role of ['owner', 'administrator', 'staff']) {
      await client.query('INSERT INTO roles (name, created_at) VALUES ($1, $2) ON CONFLICT (name) DO NOTHING', [role, now])
    }

    const roleResult = await client.query('SELECT id FROM roles WHERE name = $1', ['owner'])
    const passwordHash = await bcrypt.hash(adminPassword, 12)
    const adminResult = await client.query('SELECT id FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1', [adminEmail])
    if (adminResult.rowCount === 0) {
      await client.query(
        'INSERT INTO users (name, email, password_hash, role_id, is_active, created_at, updated_at) VALUES ($1, $2, $3, $4, TRUE, $5, $5)',
        ['Resort Owner', adminEmail, passwordHash, roleResult.rows[0].id, now],
      )
    }

    for (const [slug, name, description, price, capacity, schedule, checkInTime, checkOutTime, image, sortOrder, inclusions] of packages) {
      const result = await client.query(
        `INSERT INTO packages (slug, name, description, base_price, price_label, promo_name, promo_type, promo_value, capacity, schedule_type, check_in_time, check_out_time, image_path, is_active, sort_order, created_at, updated_at)
         VALUES ($1, $2, $3, $4, 'Starting price', '', 'none', 0, $5, $6, $7, $8, $9, TRUE, $10, $11, $11)
         ON CONFLICT (slug) DO UPDATE SET updated_at = EXCLUDED.updated_at
         RETURNING id`,
        [slug, name, description, price, capacity, schedule, checkInTime, checkOutTime, image, sortOrder, now],
      )
      const packageId = result.rows[0]?.id || (await client.query('SELECT id FROM packages WHERE slug = $1', [slug])).rows[0].id
      for (const [index, label] of inclusions.entries()) {
        await client.query('INSERT INTO package_inclusions (package_id, label, sort_order) SELECT $1, $2, $3 WHERE NOT EXISTS (SELECT 1 FROM package_inclusions WHERE package_id = $1 AND label = $2)', [packageId, label, index])
      }
    }

    for (const [key, value] of settings) {
      await client.query('INSERT INTO resort_settings (key, value, updated_at) VALUES ($1, $2, $3) ON CONFLICT (key) DO NOTHING', [key, value, now])
    }

    await client.query('COMMIT')
    const counts = await client.query(`SELECT table_name, (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM %I', table_name), false, true, '')))[1]::text::int AS row_count FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('users', 'packages', 'resort_settings', 'bookings', 'payments') ORDER BY table_name`)
    console.log('Neon schema migration completed.')
    counts.rows.forEach((row) => console.log(`${row.table_name}: ${row.row_count}`))
    console.log(`Admin account seeded: ${adminEmail}`)
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {})
    throw error
  } finally {
    client.release()
    await pool.end()
  }
}

main().catch((error) => {
  console.error(error.message || error)
  process.exitCode = 1
})
