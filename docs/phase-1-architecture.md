# Romes Villa Resort — Phase 1 architecture

## Product boundary

Phase 1 is the customer-facing foundation: a premium landing page, a five-step booking flow, a design system, and an explicit boundary between demo content and future production data.

The local implementation now persists bookings, private payment proofs, payment QR settings, package promos, admin-created reservations, and email delivery records in SQLite. Dates, packages, contact details, gallery images, and payment content remain configurable until the resort supplies final production details.

## Proposed production architecture

```text
                    ┌──────────────────────────────┐
                    │     Next.js / TypeScript      │
                    │ public site + guest booking   │
                    │ admin portal + accessible UI  │
                    └──────────────┬───────────────┘
                                   │ HTTPS / JSON API
                    ┌──────────────▼───────────────┐
                    │       Laravel application     │
                    │ auth · policies · availability│
                    │ transactions · notifications │
                    └───────┬───────────┬───────────┘
                            │           │
                ┌───────────▼───┐   ┌──▼────────────────┐
                │ MySQL         │   │ Private file store │
                │ normalized     │   │ payment proofs    │
                │ booking data   │   │ PDFs / email media │
                └───────────────┘   └───────────────────┘
                            │
                ┌───────────▼───────────┐
                │ Queue + mail provider │
                │ email / reminders     │
                └───────────────────────┘
```

Recommended production split:

- `apps/web`: Next.js guest and admin interfaces, sharing a typed API client and design tokens.
- `apps/api`: Laravel REST API with Form Requests, Policies, database transactions, queued notifications, and signed private-file downloads.
- `database`: MySQL migrations, seeders for demo mode, and indexes for availability queries.
- `storage`: private object storage for payment proofs and generated documents. Public pages only receive short-lived signed URLs.
- `queue`: a database or Redis-backed queue for email, document generation, payment reminders, and audit events.

The current Phase 1 implementation uses a small Vite React shell so the design can be reviewed quickly. The components and data shapes are intentionally close to the future `apps/web` contract.

## Booking flow

```text
Date → Package → Guest details → Review → Payment proof
  │                                         │
  └──────── 15-minute temporary hold ──────┘
                                             │
                           pending verification → confirmed / rejected
```

Availability rules must run server-side in Phase 3. The final reservation transaction should lock the relevant date/package resource, check confirmed bookings plus active holds, create the hold or booking, and release expired holds before returning a result. A screenshot upload must never change a booking to `confirmed` without a staff verification action.

## Database ERD (planned)

```mermaid
erDiagram
    users }o--o{ roles : assigned
    roles }o--o{ permissions : grants
    users ||--o{ activity_logs : creates
    users ||--o{ booking_status_logs : records
    guests ||--o{ bookings : makes
    packages ||--o{ bookings : selected_for
    packages ||--o{ package_inclusions : contains
    bookings ||--o{ booking_guests : includes
    bookings ||--o{ booking_status_logs : has
    bookings ||--o{ payments : receives
    payments ||--o{ payment_proofs : supports
    bookings ||--o{ temporary_booking_holds : protects
    resort_settings ||--o{ blocked_dates : configures

    users {
      bigint id PK
      string name
      string email UK
      string password_hash
      boolean is_active
      datetime created_at
    }
    roles {
      bigint id PK
      string name UK
    }
    permissions {
      bigint id PK
      string name UK
    }
    guests {
      bigint id PK
      string full_name
      string email INDEX
      string mobile
      datetime created_at
    }
    packages {
      bigint id PK
      string name
      text description
      decimal base_price
      unsigned capacity
      enum schedule_type
      string image_path
      boolean is_active
    }
    package_inclusions {
      bigint id PK
      bigint package_id FK
      string label
      unsigned sort_order
    }
    bookings {
      bigint id PK
      string reference UK
      bigint guest_id FK
      bigint package_id FK
      date reservation_date INDEX
      time check_in_time
      time check_out_time
      unsigned guest_count
      decimal total_amount
      decimal required_down_payment
      decimal amount_paid
      enum status INDEX
      text special_requests
      datetime expires_at
      datetime created_at
    }
    booking_guests {
      bigint booking_id FK
      string full_name
      string mobile
    }
    booking_status_logs {
      bigint id PK
      bigint booking_id FK
      bigint changed_by FK
      string previous_status
      string new_status
      text remarks
      datetime created_at
    }
    payments {
      bigint id PK
      bigint booking_id FK
      string method
      string reference_number
      decimal amount
      enum status
      bigint verified_by FK
      datetime verified_at
    }
    payment_proofs {
      bigint id PK
      bigint payment_id FK
      string private_path
      string mime_type
      unsigned file_size
      string checksum
    }
    temporary_booking_holds {
      bigint id PK
      bigint booking_id FK
      date reservation_date INDEX
      datetime expires_at INDEX
    }
    blocked_dates {
      bigint id PK
      date date UK
      string reason
      bigint created_by FK
    }
    resort_settings {
      bigint id PK
      string key UK
      json value
      datetime updated_at
    }
```

Content tables (`amenities`, `gallery_images`, `testimonials`, `faqs`, and `email_templates`) use the same `is_active`, `sort_order`, and timestamp conventions. `activity_logs` records sensitive admin actions with actor, action, subject, IP and metadata.

Important constraints:

- `bookings.reference` is unique and generated server-side.
- One active booking/hold can occupy a reservation date according to the package schedule rules. The exact database strategy—unique resource row or transaction + locking query—will be finalized with the availability rule in Phase 3.
- Payment proofs are private objects; only authorized users receive signed download URLs.
- Booking status changes are append-only in `booking_status_logs`.
- All money values use fixed-precision decimals, never floating point.

## Page structure

### Public guest experience

- `/` — hero, about, experience/amenities, packages, gallery, booking process, testimonial, FAQ, location, footer.
- `/book` — date availability, package, guest details, summary, payment proof.
- `/track` — booking reference + email, status, balance, confirmation document, house rules, check-in instructions.
- `/policies` — booking, cancellation, privacy, and terms content from settings.

### Authenticated admin portal

- `/admin` — metrics, pending work, revenue and booking trends.
- `/admin/bookings` — search, filters, booking details, status actions, audit trail.
- `/admin/calendar` — reservations, holds, blocks, maintenance and special dates.
- `/admin/payments` — proof review, verification, rejection, extra payments, payment history.
- `/admin/packages` — packages, pricing, capacity, inclusions and media.
- `/admin/guests` — guest search and booking history.
- `/admin/content` — homepage, amenities, gallery, testimonials, FAQ and contact content.
- `/admin/settings` — resort identity, payment QR settings, down payment, policies, email templates and admin users.
- `/admin/reports` — daily, weekly, monthly, revenue, payments and status exports.

## Design system

### Tokens

- Tropical green: `#163B32` / deep green `#0E2A24`
- Warm ivory: `#F5F1E9` / natural white `#FBFAF6`
- Muted beige: `#E5DBC9`
- Subtle gold: `#B59054`
- Body type: DM Sans
- Utility/meta type: DM Mono
- Editorial/display type: Playfair Display

### Interaction language

- Use movement to provide orientation: scroll reveal for sections, a magnetic primary action, and hover image previews for gallery browsing.
- Keep form state calm and explicit: selected states, availability dots, hold notice, and clear payment-verification language.
- Respect `prefers-reduced-motion` and never make an animated effect required to understand a booking action.
- Use sharp editorial surfaces with a few intentional image cards instead of a grid of identical rounded cards.

## Phase map

1. **Phase 1:** this architecture, tokens, public page, booking UI and configurable content.
2. **Phase 2:** Laravel API, migrations, authentication, roles and permissions.
3. **Phase 3:** database-backed availability, holds, transaction-safe reservations and references.
4. **Phase 4:** private proof uploads, admin verification, manual booking management and payment history.
5. **Phase 5:** SMTP confirmation notifications, email previews, PDFs and guest tracker enhancements.
6. **Phase 6:** CMS, reports, security review and settings.
7. **Phase 7:** integration tests, mobile QA, deployment and operations runbook.
