import { FormEvent, useState } from 'react'
import { ArrowLeft, Check, Clock3, Search, ShieldCheck } from 'lucide-react'

type TrackerBooking = {
  reference: string
  guestName: string
  package: string
  reservationDate: string
  guestCount: number
  totalAmount: number
  amountPaid: number
  remainingBalance: number
  status: string
}

const money = (amount: number) => `₱${Number(amount || 0).toLocaleString('en-PH')}`
const displayDate = (value: string) => new Intl.DateTimeFormat('en-PH', { month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(`${value}T00:00:00`))
const statusLabel = (value: string) => value.replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())

export default function TrackerPage({ onBack }: { onBack: () => void }) {
  const [reference, setReference] = useState('')
  const [email, setEmail] = useState('')
  const [booking, setBooking] = useState<TrackerBooking | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setError('')
    setBooking(null)
    setLoading(true)
    try {
      const response = await fetch('/api/track', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reference, email }) })
      const result = await response.json()
      if (!response.ok) throw new Error(result.message || 'No booking matched those details.')
      setBooking(result.booking)
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Unable to find that booking.')
    } finally {
      setLoading(false)
    }
  }

  return <main className="tracker-page page-container">
    <button className="back-link" onClick={onBack}><ArrowLeft size={16} /> Back to Romes Villa</button>
    <div className="tracker-heading"><div><p className="eyebrow">Guest access · private lookup</p><h1>Track your<br /><em>booking.</em></h1></div><p>Enter the booking reference and email address used during checkout. We only show a matching reservation.</p></div>
    <div className="tracker-layout">
      <section className="tracker-card"><div className="tracker-card-kicker"><Search size={16} /> Find a reservation</div><form onSubmit={submit} className="tracker-form"><label>Booking reference<input value={reference} onChange={(event) => setReference(event.target.value.toUpperCase())} placeholder="RV-2026-AB12CD34" required /></label><label>Email address<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@email.com" required /></label>{error && <p className="booking-api-error">{error}</p>}<button className="button-dark" disabled={loading}>{loading ? 'Searching…' : 'View booking'} <Search size={16} /></button></form><p className="tracker-privacy"><ShieldCheck size={15} /> Your booking details are protected by a two-field match.</p></section>
      {booking ? <section className="tracker-result"><div className="tracker-result-top"><div><span className="eyebrow">Reservation found</span><h2>{booking.reference}</h2></div><span className={`tracker-status ${booking.status}`}>{statusLabel(booking.status)}</span></div><div className="tracker-result-grid"><div><span>Guest</span><strong>{booking.guestName}</strong></div><div><span>Package</span><strong>{booking.package}</strong></div><div><span>Reservation date</span><strong>{displayDate(booking.reservationDate)}</strong></div><div><span>Guests</span><strong>{booking.guestCount} people</strong></div></div><div className="tracker-financials"><div><span>Total amount</span><strong>{money(booking.totalAmount)}</strong></div><div><span>Amount paid</span><strong>{money(booking.amountPaid)}</strong></div><div><span>Remaining balance</span><strong>{money(booking.remainingBalance)}</strong></div></div><div className="tracker-status-note">{booking.status === 'confirmed' ? <Check size={16} /> : <Clock3 size={16} />} {booking.status === 'confirmed' ? 'Your reservation is confirmed. Resort instructions will be shared by staff.' : 'Your request is still being reviewed. Payment verification is required before confirmation.'}</div></section> : <section className="tracker-empty"><div><Clock3 size={20} /><span>Your reservation details will appear here.</span></div><p>Keep the reference from your booking confirmation email for future access.</p></section>}
    </div>
  </main>
}
