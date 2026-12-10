# Romes Villa Resort Booking Web

Functional local foundation for a premium resort booking and management platform.

## Run locally

```bash
npm install
npm run dev
```

To run the guest site and API together:

```bash
npm run dev:full
```

Open the guest site at `http://127.0.0.1:5173/`.

Open the staff portal at `http://127.0.0.1:5173/admin`.

The development seed account is:

```text
Email: admin@romesvilla.local
Password: ChangeMe123!
```

Change it with `ROMES_ADMIN_EMAIL`, `ROMES_ADMIN_PASSWORD`, and `ROMES_JWT_SECRET` before any shared or production deployment. The local SQLite database is created at `data/romes-villa.sqlite`; payment proofs are stored outside the public web root in `storage/private`.

Build the current preview with:

```bash
npm run build
```

## Current scope

The preview contains:

- Public resort landing page with configurable demo copy and imagery.
- Responsive five-step booking experience.
- Availability calendar with available, hold, unavailable and past states.
- Package selection, guest details, booking summary and payment-proof UI.
- Database-backed guest reservation creation with server-side package, capacity, date, and conflict validation.
- Temporary booking holds, booking references, status logs, private payment-proof uploads, and admin payment verification.
- Admin payment verification now confirms the reservation, records the verified payment, and generates a branded confirmation email containing the reservation summary, payment acknowledgment, house rules, and check-in instructions. Configure SMTP variables from `.env.example` for real delivery; without SMTP, a private HTML email preview is written to `storage/private/email-outbox`.
- Admin manual booking entry for phone, walk-in, or Messenger reservations uses the same package, blocked-date, and active-booking conflict checks as guest bookings, so confirmed manual reservations immediately affect the guest availability calendar.
- Protected admin portal with owner role, dashboard metrics, booking status actions, blocked dates, payment queue, and package management.
- Editable packages with name, description, price label, base price, maximum pax, schedule, inclusions, active state, percentage/fixed promos, and promo date windows. Promo pricing is shown on the public package cards and booking calendar, then recalculated server-side from the selected reservation date.
- Public booking tracker at `/track`, protected by booking reference and guest email.
- Motion details: scroll reveal, magnetic CTA, image-trail gallery, stacked process cards and editorial marquee.

PDF confirmation documents, full CMS editing, and production deployment credentials still require the next integration phase. Admins can upload GCash, Maya, or bank QR images, edit bank transfer details, and configure house rules/check-in instructions; those settings appear in the guest payment step or confirmation email. The architecture and planned database are documented in [docs/phase-1-architecture.md](docs/phase-1-architecture.md).
