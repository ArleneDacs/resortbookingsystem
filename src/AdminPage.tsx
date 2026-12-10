import { FormEvent, useEffect, useMemo, useState } from 'react'
import {
  AtSign,
  ArrowLeft,
  BarChart3,
  CalendarDays,
  Check,
  ChevronRight,
  CircleDollarSign,
  ClipboardList,
  Clock3,
  FileDown,
  FileCheck2,
  LogOut,
  MapPin,
  Package,
  Plus,
  RefreshCw,
  Settings2,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react'

type AdminUser = { id: number; name: string; email: string; role: string }
type Stats = {
  total_bookings: number
  pending_reservations: number
  confirmed_reservations: number
  pending_verification: number
  collected_payments: number
  outstanding_balance: number
}
type Booking = {
  id: number
  reference: string
  guestName: string
  guestEmail: string
  mobile: string
  package: string
  reservationDate: string
  guestCount: number
  totalAmount: number
  amountPaid: number
  remainingBalance: number
  status: string
  createdAt: string
}
type Payment = {
  id: number
  reference: string
  reservation_date: string
  guest_name: string
  guest_email: string
  amount: number
  method: string
  reference_number: string | null
  proof_id: number | null
  status: string
}
type PackagePromo = {
  active: boolean
  name: string
  type: 'none' | 'percent' | 'fixed'
  value: number
  startsOn: string | null
  endsOn: string | null
  discountAmount: number
  finalPrice: number
}
type AdminPackage = {
  id: number
  slug: string
  name: string
  descriptor: string
  price: number
  basePrice: number
  priceLabel: string
  capacity: number
  scheduleType: string
  checkInTime: string
  checkOutTime: string
  isActive: boolean
  inclusions: string[]
  promo: PackagePromo
}
type ManualBookingValues = {
  fullName: string
  email: string
  mobile: string
  packageSlug: string
  reservationDate: string
  guestCount: number
  checkInTime: string
  checkOutTime: string
  specialRequests: string
  status: 'confirmed' | 'pending_payment'
  paymentMethod: string
  paymentReference: string
  paymentAmount: number
}
type BlockedDate = { id: number; reservation_date: string; reason: string }
type Tab = 'overview' | 'bookings' | 'payments' | 'calendar' | 'packages' | 'reports' | 'settings' | 'details'

const money = (amount: number) => `₱${Number(amount || 0).toLocaleString('en-PH')}`
const prettyStatus = (status: string) => status.replace(/_/g, ' ').replace(/\b\w/g, (letter: string) => letter.toUpperCase())

async function apiRequest<T>(path: string, options: RequestInit = {}, token?: string): Promise<T> {
  const headers = new Headers(options.headers)
  if (options.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
  if (token) headers.set('Authorization', `Bearer ${token}`)
  const response = await fetch(`/api${path}`, { ...options, headers })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(body.message || 'Request failed.')
  return body as T
}

function LoginScreen({ onLogin }: { onLogin: (token: string, user: AdminUser) => void }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setError('')
    setLoading(true)
    try {
      const response = await apiRequest<{ token: string; user: AdminUser }>('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) })
      onLogin(response.token, response.user)
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Unable to sign in.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="admin-login-page">
      <div className="admin-login-art"><span>Romes Villa</span><em>Private hospitality, made clear.</em></div>
      <section className="admin-login-card">
        <p className="eyebrow">Staff portal · secure access</p>
        <h1>Welcome<br /><em>back.</em></h1>
        <p className="admin-muted">Sign in to review reservations, verify payments, and keep the villa calendar accurate.</p>
        <form onSubmit={submit} className="admin-login-form">
          <label>Email address<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="admin@yourresort.com" required /></label>
          <label>Password<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Your password" minLength={8} required /></label>
          {error && <p className="admin-error">{error}</p>}
          <button className="admin-primary-button" disabled={loading}>{loading ? 'Signing in…' : 'Open dashboard'} <ChevronRight size={16} /></button>
        </form>
        <p className="admin-login-note"><ShieldCheck size={15} /> Admin routes are protected by server-side role checks.</p>
      </section>
    </main>
  )
}

function MetricCard({ label, value, icon, tone = '' }: { label: string; value: string; icon: React.ReactNode; tone?: string }) {
  return <div className={`admin-metric-card ${tone}`}><div className="admin-metric-icon">{icon}</div><span>{label}</span><strong>{value}</strong></div>
}

export default function AdminPage({ onExit }: { onExit: () => void }) {
  const [token, setToken] = useState(() => localStorage.getItem('romes_admin_token'))
  const [user, setUser] = useState<AdminUser | null>(null)
  const [tab, setTab] = useState<Tab>('overview')
  const [stats, setStats] = useState<Stats | null>(null)
  const [bookings, setBookings] = useState<Booking[]>([])
  const [payments, setPayments] = useState<Payment[]>([])
  const [packages, setPackages] = useState<AdminPackage[]>([])
  const [blockedDates, setBlockedDates] = useState<BlockedDate[]>([])
  const [settings, setSettings] = useState<Record<string, string>>({})
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [blockedDate, setBlockedDate] = useState('')
  const [blockedReason, setBlockedReason] = useState('Maintenance')
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [uploadingQr, setUploadingQr] = useState('')

  const canWrite = user?.role === 'owner' || user?.role === 'administrator'

  const loadData = async (activeToken = token) => {
    if (!activeToken) return
    setLoading(true)
    setError('')
    try {
      const query = new URLSearchParams()
      if (search) query.set('q', search)
      if (statusFilter) query.set('status', statusFilter)
      const [me, statsResponse, bookingsResponse, paymentsResponse, packagesResponse, blockedResponse] = await Promise.all([
        apiRequest<{ user: AdminUser }>('/auth/me', {}, activeToken),
        apiRequest<{ metrics: Stats }>('/admin/stats', {}, activeToken),
        apiRequest<{ bookings: Booking[] }>(`/admin/bookings?${query.toString()}`, {}, activeToken),
        apiRequest<{ payments: Payment[] }>('/admin/payments?status=submitted', {}, activeToken),
        apiRequest<{ packages: AdminPackage[] }>('/admin/packages', {}, activeToken),
        apiRequest<{ blockedDates: BlockedDate[] }>('/admin/blocked-dates', {}, activeToken),
      ])
      setUser(me.user)
      setStats(statsResponse.metrics)
      setBookings(bookingsResponse.bookings)
      setPayments(paymentsResponse.payments)
      setPackages(packagesResponse.packages)
      setBlockedDates(blockedResponse.blockedDates)
      if (me.user.role === 'owner' || me.user.role === 'administrator') {
        const settingsResponse = await apiRequest<{ settings: Record<string, string> }>('/admin/settings', {}, activeToken)
        setSettings(settingsResponse.settings)
      }
    } catch (requestError) {
      const message = requestError instanceof Error ? requestError.message : 'Unable to load the admin portal.'
      setError(message)
      if (message.toLowerCase().includes('session') || message.toLowerCase().includes('authentication')) logout()
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (!token) return
    loadData(token)
    // The refresh action and filter controls explicitly reload data.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token])

  const logout = () => {
    localStorage.removeItem('romes_admin_token')
    setToken(null)
    setUser(null)
  }

  const handleLogin = (nextToken: string, nextUser: AdminUser) => {
    localStorage.setItem('romes_admin_token', nextToken)
    setToken(nextToken)
    setUser(nextUser)
  }

  const runAction = async (action: () => Promise<string | void>, success: string) => {
    setError('')
    setNotice('')
    try { const actionMessage = await action(); setNotice(actionMessage || success); await loadData() } catch (requestError) { setError(requestError instanceof Error ? requestError.message : 'Action failed.') }
  }

  const changeBookingStatus = (id: number, nextStatus: string) => runAction(async () => {
    const result = await apiRequest<{ emailStatus?: { message: string } | null }>(`/admin/bookings/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status: nextStatus }) }, token || undefined)
    return result.emailStatus?.message
  }, `Booking status changed to ${prettyStatus(nextStatus)}.`)

  const verifyPayment = (id: number, nextStatus: 'verified' | 'rejected') => runAction(async () => {
    const result = await apiRequest<{ message: string; emailStatus?: { status: string; message: string } | null }>(`/admin/payments/${id}`, { method: 'PATCH', body: JSON.stringify({ status: nextStatus }) }, token || undefined)
    return result.emailStatus?.message || result.message
  }, `Payment ${nextStatus}.`)

  const createManualBooking = async (values: ManualBookingValues) => {
    setError('')
    setNotice('')
    try {
      const result = await apiRequest<{ message: string; emailStatus?: { message: string } | null }>('/admin/bookings', { method: 'POST', body: JSON.stringify(values) }, token || undefined)
      setNotice(result.emailStatus?.message ? `${result.message} ${result.emailStatus.message}` : result.message)
      await loadData()
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Manual booking failed.')
      throw requestError
    }
  }

  const addBlockedDate = async (event: FormEvent) => {
    event.preventDefault()
    await runAction(async () => {
      await apiRequest('/admin/blocked-dates', { method: 'POST', body: JSON.stringify({ date: blockedDate, reason: blockedReason }) }, token || undefined)
      setBlockedDate('')
    }, 'Blocked date added.')
  }

  const removeBlockedDate = (date: string) => runAction(async () => {
    await apiRequest(`/admin/blocked-dates/${date}`, { method: 'DELETE' }, token || undefined)
  }, 'Blocked date removed.')

  const savePackage = (item: AdminPackage, values: { name: string; description: string; priceLabel: string; basePrice: string; capacity: string; scheduleType: 'day_tour' | 'overnight'; checkInTime: string; checkOutTime: string; isActive: boolean; inclusions: string[]; promoName: string; promoType: 'none' | 'percent' | 'fixed'; promoValue: string; promoStartDate: string; promoEndDate: string }) => runAction(async () => {
    await apiRequest(`/admin/packages/${item.id}`, { method: 'PATCH', body: JSON.stringify({ ...values, basePrice: Number(values.basePrice), capacity: Number(values.capacity), promoValue: Number(values.promoValue || 0), promoStartDate: values.promoStartDate || null, promoEndDate: values.promoEndDate || null }) }, token || undefined)
    const refreshed = await apiRequest<{ packages: AdminPackage[] }>('/admin/packages', {}, token || undefined)
    setPackages(refreshed.packages)
  }, `${item.name} updated.`)

  const saveSettings = () => runAction(async () => {
    await apiRequest('/admin/settings', { method: 'PATCH', body: JSON.stringify(settings) }, token || undefined)
  }, 'Resort settings saved.')

  const uploadPaymentQr = (kind: 'gcash' | 'maya' | 'bank', file: File) => runAction(async () => {
    setUploadingQr(kind)
    try {
      const body = new FormData()
      body.append('kind', kind)
      body.append('file', file)
      const response = await fetch('/api/admin/payment-media', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body })
      const result = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(result.message || 'Unable to upload payment QR.')
      setSettings((current) => ({ ...current, [result.settingKey]: result.url }))
    } finally {
      setUploadingQr('')
    }
  }, `${kind.toUpperCase()} payment QR uploaded.`)

  const exportBookings = () => {
    const header = ['Reference', 'Guest', 'Email', 'Package', 'Date', 'Guests', 'Total', 'Paid', 'Balance', 'Status']
    const lines = [header, ...bookings.map((booking) => [booking.reference, booking.guestName, booking.guestEmail, booking.package, booking.reservationDate, booking.guestCount, booking.totalAmount, booking.amountPaid, booking.remainingBalance, booking.status])]
    const csv = lines.map((line) => line.map((value) => `"${String(value).replace(/"/g, '""')}"`).join(',')).join('\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `romes-villa-bookings-${new Date().toISOString().slice(0, 10)}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  const navItems: { id: Tab; label: string; icon: React.ReactNode }[] = [
    { id: 'overview', label: 'Overview', icon: <BarChart3 size={17} /> },
    { id: 'bookings', label: 'Bookings', icon: <ClipboardList size={17} /> },
    { id: 'payments', label: 'Payments', icon: <CircleDollarSign size={17} /> },
    { id: 'calendar', label: 'Calendar', icon: <CalendarDays size={17} /> },
    { id: 'packages', label: 'Packages', icon: <Package size={17} /> },
    { id: 'details', label: 'Resort details', icon: <MapPin size={17} /> },
    { id: 'reports', label: 'Reports', icon: <FileDown size={17} /> },
    { id: 'settings', label: 'Settings', icon: <Settings2 size={17} /> },
  ]

  const filteredBookings = useMemo(() => bookings, [bookings])

  if (!token) return <LoginScreen onLogin={handleLogin} />

  return (
    <main className="admin-shell">
      <aside className="admin-sidebar">
        <div className="admin-brand"><span>R</span><div><strong>Romes Villa</strong><small>Resort operations</small></div></div>
        <div className="admin-side-label">Workspace</div>
        <nav className="admin-nav">{navItems.map((item) => <button className={tab === item.id ? 'is-active' : ''} key={item.id} onClick={() => setTab(item.id)}>{item.icon}{item.label}</button>)}</nav>
        <div className="admin-side-bottom"><div className="admin-secure-note"><ShieldCheck size={16} /><span>Private operations<br />portal</span></div><button className="admin-exit-button" onClick={onExit}><ArrowLeft size={15} /> Public site</button></div>
      </aside>

      <section className="admin-main">
        <header className="admin-topbar"><div><span className="admin-overline">Romes Villa / Admin</span><h1>{navItems.find((item) => item.id === tab)?.label}</h1></div><div className="admin-user"><div><strong>{user?.name || 'Staff member'}</strong><span>{user?.role || 'authenticated'}</span></div><button onClick={logout} aria-label="Sign out"><LogOut size={17} /></button></div></header>
        {notice && <div className="admin-notice"><Check size={15} /> {notice}</div>}
        {error && <div className="admin-error admin-global-error"><X size={15} /> {error}</div>}
        <div className="admin-toolbar"><span>{loading ? 'Syncing with the reservation database…' : 'Live reservation database'}</span><button onClick={() => loadData()}><RefreshCw size={15} /> Refresh</button></div>

        {tab === 'details' && <ResortDetailsPanel settings={settings} setSettings={setSettings} canWrite={Boolean(canWrite)} onSave={saveSettings} />}

        {tab === 'overview' && stats && <section className="admin-content admin-overview-content">
          <div className="admin-metrics-grid">
            <MetricCard label="Total bookings" value={String(stats.total_bookings)} icon={<ClipboardList size={18} />} />
            <MetricCard label="Pending reservations" value={String(stats.pending_reservations)} icon={<Clock3 size={18} />} tone="gold" />
            <MetricCard label="Confirmed reservations" value={String(stats.confirmed_reservations)} icon={<Check size={18} />} tone="green" />
            <MetricCard label="Payment verification" value={String(stats.pending_verification)} icon={<FileCheck2 size={18} />} tone="red" />
          </div>
          <div className="admin-overview-grid">
            <div className="admin-panel admin-revenue-panel"><div className="admin-panel-heading"><div><span className="admin-panel-kicker">Collected payments</span><strong>{money(stats.collected_payments)}</strong></div><CircleDollarSign size={22} /></div><div className="admin-balance-row"><span>Outstanding balances</span><strong>{money(stats.outstanding_balance)}</strong></div><div className="admin-placeholder-chart"><i style={{ height: '42%' }} /><i style={{ height: '65%' }} /><i style={{ height: '51%' }} /><i style={{ height: '78%' }} /><i style={{ height: '63%' }} /><i style={{ height: '90%' }} /></div><small>Revenue chart will use confirmed payment history.</small></div>
            <div className="admin-panel"><div className="admin-panel-heading"><div><span className="admin-panel-kicker">Needs attention</span><strong>{payments.length} payment submissions</strong></div><button className="admin-panel-link" onClick={() => setTab('payments')}>Review <ChevronRight size={15} /></button></div>{payments.slice(0, 4).map((payment) => <div className="admin-attention-row" key={payment.id}><span className="admin-status-dot pending" /><div><strong>{payment.reference}</strong><small>{payment.guest_name} · {money(payment.amount)}</small></div><button onClick={() => setTab('payments')}><ChevronRight size={16} /></button></div>)}{!payments.length && <div className="admin-empty"><Check size={18} /> No payment submissions waiting.</div>}</div>
          </div>
        </section>}

        {tab === 'bookings' && <section className="admin-content">{canWrite && <ManualBookingForm packages={packages} onSave={createManualBooking} />}<div className="admin-filter-bar"><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search reference, guest or email" /><select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="">All statuses</option>{['pending_payment', 'for_verification', 'confirmed', 'rejected', 'cancelled', 'completed', 'expired'].map((value) => <option value={value} key={value}>{prettyStatus(value)}</option>)}</select><button className="admin-secondary-button" onClick={() => loadData()}><RefreshCw size={15} /> Apply</button></div><div className="admin-panel admin-table-panel"><div className="admin-table-wrap"><table><thead><tr><th>Booking</th><th>Guest</th><th>Date</th><th>Amount</th><th>Status</th><th>Action</th></tr></thead><tbody>{filteredBookings.map((booking) => <tr key={booking.id}><td><strong>{booking.reference}</strong><small>{booking.package}</small></td><td><strong>{booking.guestName}</strong><small>{booking.guestEmail}</small></td><td>{booking.reservationDate}<small>{booking.guestCount} guests</small></td><td><strong>{money(booking.totalAmount)}</strong><small>Paid {money(booking.amountPaid)}</small></td><td><span className={`admin-status-pill ${booking.status}`}>{prettyStatus(booking.status)}</span></td><td>{canWrite && <select className="admin-row-select" value={booking.status} onChange={(event) => changeBookingStatus(booking.id, event.target.value)}><option value={booking.status}>{prettyStatus(booking.status)}</option>{['confirmed', 'rejected', 'cancelled', 'completed'].filter((value) => value !== booking.status).map((value) => <option value={value} key={value}>{prettyStatus(value)}</option>)}</select>}</td></tr>)}</tbody></table>{!filteredBookings.length && <div className="admin-empty">No bookings match the current filter.</div>}</div></div></section>}

        {tab === 'payments' && <section className="admin-content"><div className="admin-section-intro"><div><span className="admin-panel-kicker">Manual verification queue</span><h2>Review submitted payments.</h2></div><p>Proof uploads never confirm a booking automatically. Check the screenshot, amount, and reference; approving sends the confirmation email.</p></div><div className="admin-payment-grid">{payments.map((payment) => <article className="admin-payment-card" key={payment.id}><div className="admin-payment-top"><span className="admin-status-pill for_verification">For verification</span><strong>{payment.reference}</strong></div><div className="admin-payment-amount"><span>{payment.guest_name}</span><strong>{money(payment.amount)}</strong></div><dl><div><dt>Method</dt><dd>{payment.method}</dd></div><div><dt>Reference</dt><dd>{payment.reference_number || 'Not supplied'}</dd></div><div><dt>Date</dt><dd>{payment.reservation_date}</dd></div></dl><div className="admin-payment-actions">{payment.proof_id && <button className="admin-secondary-button" onClick={async () => { const response = await fetch(`/api/admin/payments/${payment.id}/proof`, { headers: { Authorization: `Bearer ${token}` } }); const blob = await response.blob(); window.open(URL.createObjectURL(blob), '_blank') }}>View proof</button>}{canWrite && <><button className="admin-approve-button" onClick={() => verifyPayment(payment.id, 'verified')}><Check size={15} /> Approve &amp; email</button><button className="admin-reject-button" onClick={() => verifyPayment(payment.id, 'rejected')}><X size={15} /></button></>}</div></article>)}{!payments.length && <div className="admin-panel admin-empty"><Check size={18} /> Payment queue is clear.</div>}</div></section>}

        {tab === 'calendar' && <section className="admin-content"><div className="admin-section-intro"><div><span className="admin-panel-kicker">Availability controls</span><h2>Keep the calendar honest.</h2></div><p>Blocked dates are enforced by the server before a guest reservation is created.</p></div><div className="admin-calendar-grid"><div className="admin-panel"><div className="admin-panel-heading"><div><span className="admin-panel-kicker">Block a date</span><strong>Maintenance or private use</strong></div><CalendarDays size={21} /></div><form className="admin-block-form" onSubmit={addBlockedDate}><label>Date<input type="date" value={blockedDate} onChange={(event) => setBlockedDate(event.target.value)} required /></label><label>Reason<input value={blockedReason} onChange={(event) => setBlockedReason(event.target.value)} required /></label><button className="admin-primary-button" disabled={!canWrite}><Plus size={15} /> Add blocked date</button></form></div><div className="admin-panel"><div className="admin-panel-heading"><div><span className="admin-panel-kicker">Current blocks</span><strong>{blockedDates.length} dates unavailable</strong></div><Settings2 size={21} /></div><div className="admin-block-list">{blockedDates.map((item) => <div key={item.id}><div><strong>{item.reservation_date}</strong><span>{item.reason}</span></div>{canWrite && <button onClick={() => removeBlockedDate(item.reservation_date)} aria-label={`Remove ${item.reservation_date}`}><Trash2 size={15} /></button>}</div>)}{!blockedDates.length && <div className="admin-empty">No manually blocked dates.</div>}</div></div></div></section>}

        {tab === 'packages' && <section className="admin-content"><div className="admin-section-intro"><div><span className="admin-panel-kicker">Package management</span><h2>Shape the offer.</h2></div><p>Edit the package name, price label, inclusions, guest capacity, schedule, and limited-time promo. Active promo pricing is shown automatically on the guest site and is recalculated by the booking API using the selected reservation date.</p></div><div className="admin-package-grid">{packages.map((item) => <PackageEditor key={item.id} item={item} canWrite={canWrite} onSave={savePackage} />)}</div></section>}
        {tab === 'reports' && <section className="admin-content"><div className="admin-section-intro"><div><span className="admin-panel-kicker">Operational exports</span><h2>Reports, ready when you are.</h2></div><p>Export the current booking register for daily operations, reconciliation, or handoff to accounting.</p></div><div className="admin-report-grid"><div className="admin-panel"><div className="admin-panel-heading"><div><span className="admin-panel-kicker">Booking report</span><strong>{bookings.length} records loaded</strong></div><FileDown size={21} /></div><p className="admin-report-copy">The CSV includes guest contact, package, date, revenue, payment and status fields currently available to this admin session.</p><button className="admin-primary-button" onClick={exportBookings}><FileDown size={15} /> Download CSV</button></div><div className="admin-panel"><div className="admin-panel-heading"><div><span className="admin-panel-kicker">Status distribution</span><strong>Current register</strong></div><BarChart3 size={21} /></div>{['pending_payment', 'for_verification', 'confirmed', 'rejected', 'cancelled', 'completed'].map((status) => { const count = bookings.filter((booking) => booking.status === status).length; return <div className="admin-report-row" key={status}><span>{prettyStatus(status)}</span><strong>{count}</strong></div> })}</div></div></section>}
        {tab === 'settings' && <section className="admin-content"><div className="admin-section-intro"><div><span className="admin-panel-kicker">Business configuration</span><h2>Make the rules yours.</h2></div><p>These values are stored in the database and used by the booking API. Replace the development values before launch.</p></div>{canWrite ? <div className="admin-settings-grid"><div className="admin-panel admin-settings-form"><label>Resort name<input value={settings.resort_name || ''} onChange={(event) => setSettings({ ...settings, resort_name: event.target.value })} /></label><div className="admin-settings-columns"><label>Down payment %<input type="number" min="0" max="100" value={settings.down_payment_percent || ''} onChange={(event) => setSettings({ ...settings, down_payment_percent: event.target.value })} /></label><label>Hold duration (minutes)<input type="number" min="1" max="1440" value={settings.temporary_hold_minutes || ''} onChange={(event) => setSettings({ ...settings, temporary_hold_minutes: event.target.value })} /></label></div><PaymentQrField label="GCash QR" kind="gcash" value={settings.gcash_qr_url || ''} canWrite={canWrite} uploading={uploadingQr === 'gcash'} onUrlChange={(value) => setSettings({ ...settings, gcash_qr_url: value })} onUpload={uploadPaymentQr} /><PaymentQrField label="Maya QR" kind="maya" value={settings.maya_qr_url || ''} canWrite={canWrite} uploading={uploadingQr === 'maya'} onUrlChange={(value) => setSettings({ ...settings, maya_qr_url: value })} onUpload={uploadPaymentQr} /><label>Bank transfer details<textarea value={settings.bank_account || ''} onChange={(event) => setSettings({ ...settings, bank_account: event.target.value })} rows={5} placeholder="Bank name, account name, account number, branch, and payment instructions" /></label><PaymentQrField label="Bank QR" kind="bank" value={settings.bank_qr_url || ''} canWrite={canWrite} uploading={uploadingQr === 'bank'} onUrlChange={(value) => setSettings({ ...settings, bank_qr_url: value })} onUpload={uploadPaymentQr} /><label>House rules<textarea value={settings.house_rules || ''} onChange={(event) => setSettings({ ...settings, house_rules: event.target.value })} rows={6} placeholder="One rule per line. These are included in the confirmation email." /></label><label>Check-in instructions<textarea value={settings.check_in_instructions || ''} onChange={(event) => setSettings({ ...settings, check_in_instructions: event.target.value })} rows={5} placeholder="One instruction per line. These are included in the confirmation email." /></label><div className="admin-settings-columns"><label>Resort contact<input value={settings.resort_contact || ''} onChange={(event) => setSettings({ ...settings, resort_contact: event.target.value })} placeholder="Phone, email, or Messenger contact" /></label><label>Resort address<input value={settings.resort_address || ''} onChange={(event) => setSettings({ ...settings, resort_address: event.target.value })} placeholder="Address shown in confirmation email" /></label></div><label>Resort email<input type="email" value={settings.resort_email || ''} onChange={(event) => setSettings({ ...settings, resort_email: event.target.value })} placeholder="hello@yourresort.com" /></label><button className="admin-primary-button" onClick={saveSettings}><Save size={15} /> Save settings</button></div><div className="admin-panel admin-settings-note"><ShieldCheck size={24} /><h3>Payment and email display</h3><p>Upload the resort payment QR or paste a hosted image URL. Bank details and the selected QR appear automatically in the guest payment step. After payment approval, the guest receives the reservation summary, payment acknowledgment, house rules, and check-in instructions. Payment proof submitted by guests remains private.</p></div></div> : <div className="admin-panel admin-empty">Only owners and administrators can change settings.</div>}</section>}
      </section>
    </main>
  )
}

function ResortDetailsPanel({ settings, setSettings, canWrite, onSave }: { settings: Record<string, string>; setSettings: (value: Record<string, string>) => void; canWrite: boolean; onSave: () => void }) {
  const update = (key: string, value: string) => setSettings({ ...settings, [key]: value })
  const field = (key: string, label: string, placeholder = '', type = 'text') => <label key={key}>{label}<input type={type} value={settings[key] || ''} onChange={(event) => update(key, event.target.value)} placeholder={placeholder} /></label>
  const longField = (key: string, label: string, placeholder = '', rows = 4) => <label key={key}>{label}<textarea value={settings[key] || ''} onChange={(event) => update(key, event.target.value)} placeholder={placeholder} rows={rows} /></label>

  if (!canWrite) return <section className="admin-content"><div className="admin-panel admin-empty">Only owners and administrators can manage resort details.</div></section>
  return <section className="admin-content">
    <div className="admin-section-intro"><div><span className="admin-panel-kicker">Public website content</span><h2>Keep every detail current.</h2></div><p>Everything saved here is read by the guest website through the public settings API. Leave a field blank when the resort does not use that channel.</p></div>
    <div className="admin-settings-grid">
      <div className="admin-panel admin-settings-form">
        <div className="admin-panel-heading"><div><span className="admin-panel-kicker">Contact and location</span><strong>Where guests can find you</strong></div><MapPin size={21} /></div>
        {field('resort_name', 'Resort name', 'Romes Villa Resort')}
        <div className="admin-settings-columns">{field('resort_phone', 'Phone number', '+63 9XX XXX XXXX')}{field('resort_email', 'Booking email', 'reservations@example.com', 'email')}</div>
        {field('resort_contact', 'Primary contact line', 'Phone, Messenger, or booking contact')}
        {field('resort_address', 'Complete resort address', 'Street, barangay, city, province')}
        {field('map_url', 'Google Maps / directions URL', 'https://maps.google.com/...', 'url')}
        <button className="admin-primary-button" onClick={onSave}><Save size={15} /> Save resort details</button>
      </div>
      <div className="admin-panel admin-settings-form">
        <div className="admin-panel-heading"><div><span className="admin-panel-kicker">Social channels</span><strong>Connect with your guests</strong></div><AtSign size={21} /></div>
        {field('facebook_url', 'Facebook page URL', 'https://facebook.com/your-page', 'url')}
        {field('instagram_url', 'Instagram URL', 'https://instagram.com/your-page', 'url')}
        {field('messenger_url', 'Messenger URL', 'https://m.me/your-page', 'url')}
        {longField('website_tagline', 'Website tagline', 'Short line used across the guest site.', 3)}
        <p className="admin-field-help">The Facebook page provided for this project is prefilled. Update it here anytime without touching code.</p>
      </div>
      <div className="admin-panel admin-settings-form">
        <div className="admin-panel-heading"><div><span className="admin-panel-kicker">Homepage hero</span><strong>Set the first impression</strong></div><Sparkles size={21} /></div>
        {field('hero_eyebrow', 'Hero eyebrow', 'Private villa resort')}
        <div className="admin-settings-columns">{field('hero_title_line1', 'Headline line 1', 'Escape the')}{field('hero_title_line2', 'Headline line 2', 'ordinary.')}</div>
        {longField('hero_description', 'Hero description', 'A short introduction shown beside the booking button.', 4)}
        {longField('about_description', 'About section description', 'A concise description of the resort.', 5)}
      </div>
      <div className="admin-panel admin-settings-form">
        <div className="admin-panel-heading"><div><span className="admin-panel-kicker">Policies</span><strong>Set clear expectations</strong></div><ShieldCheck size={21} /></div>
        {longField('booking_policy', 'Booking policy', 'Payment verification and reservation rules.', 5)}
        {longField('cancellation_policy', 'Cancellation policy', 'Cancellation and refund rules.', 5)}
        {longField('privacy_policy', 'Privacy policy', 'How guest information is handled.', 5)}
        {longField('terms_conditions', 'Terms and conditions', 'Terms guests agree to before booking.', 5)}
        <button className="admin-primary-button" onClick={onSave}><Save size={15} /> Save website content</button>
      </div>
    </div>
  </section>
}

function ManualBookingForm({ packages, onSave }: { packages: AdminPackage[]; onSave: (values: ManualBookingValues) => Promise<void> }) {
  const today = new Date().toISOString().slice(0, 10)
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [mobile, setMobile] = useState('')
  const [packageSlug, setPackageSlug] = useState(packages.find((item) => item.isActive)?.slug || '')
  const [reservationDate, setReservationDate] = useState(today)
  const [guestCount, setGuestCount] = useState('1')
  const [checkInTime, setCheckInTime] = useState(packages.find((item) => item.slug === packageSlug)?.checkInTime || '09:00')
  const [checkOutTime, setCheckOutTime] = useState(packages.find((item) => item.slug === packageSlug)?.checkOutTime || '18:00')
  const [specialRequests, setSpecialRequests] = useState('')
  const [status, setStatus] = useState<'confirmed' | 'pending_payment'>('confirmed')
  const [paymentMethod, setPaymentMethod] = useState('')
  const [paymentReference, setPaymentReference] = useState('')
  const [paymentAmount, setPaymentAmount] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const selectedPackage = packages.find((item) => item.slug === packageSlug)

  useEffect(() => {
    if (!selectedPackage) return
    setCheckInTime(selectedPackage.checkInTime || (selectedPackage.scheduleType === 'overnight' ? '14:00' : '09:00'))
    setCheckOutTime(selectedPackage.checkOutTime || (selectedPackage.scheduleType === 'overnight' ? '11:00' : '18:00'))
    setGuestCount((current) => String(Math.min(Number(current || 1), selectedPackage.capacity)))
  }, [selectedPackage?.slug])

  const reset = () => {
    setFullName('')
    setEmail('')
    setMobile('')
    setReservationDate(today)
    setGuestCount('1')
    setCheckInTime('09:00')
    setCheckOutTime('18:00')
    setSpecialRequests('')
    setStatus('confirmed')
    setPaymentMethod('')
    setPaymentReference('')
    setPaymentAmount('')
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setError('')
    setSaving(true)
    try {
      await onSave({ fullName, email, mobile, packageSlug, reservationDate, guestCount: Number(guestCount), checkInTime, checkOutTime, specialRequests, status, paymentMethod, paymentReference, paymentAmount: Number(paymentAmount || 0) })
      reset()
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Unable to add manual booking.')
    } finally {
      setSaving(false)
    }
  }

  return <section className="admin-panel admin-manual-booking"><div className="admin-panel-heading"><div><span className="admin-panel-kicker">Staff entry</span><strong>Add a manual booking</strong></div><Plus size={21} /></div><p className="admin-manual-copy">Use this for phone, walk-in, or Messenger reservations. The same date conflict check runs here, so confirmed manual bookings immediately block the guest calendar.</p><form className="admin-manual-form" onSubmit={submit}><div className="admin-manual-grid"><label>Guest full name<input value={fullName} onChange={(event) => setFullName(event.target.value)} required /></label><label>Email address<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required /></label><label>Mobile number<input value={mobile} onChange={(event) => setMobile(event.target.value)} required /></label><label>Package<select value={packageSlug} onChange={(event) => setPackageSlug(event.target.value)} required><option value="" disabled>Select package</option>{packages.filter((item) => item.isActive).map((item) => <option value={item.slug} key={item.slug}>{item.name} · {money(item.price)} · {item.capacity} pax</option>)}</select></label><label>Reservation date<input type="date" min={today} value={reservationDate} onChange={(event) => setReservationDate(event.target.value)} required /></label><label>Guests / pax<input type="number" min="1" max={selectedPackage?.capacity || 1000} value={guestCount} onChange={(event) => setGuestCount(event.target.value)} required /></label><label>Check-in time<input type="time" value={checkInTime} onChange={(event) => setCheckInTime(event.target.value)} /></label><label>Check-out time<input type="time" value={checkOutTime} onChange={(event) => setCheckOutTime(event.target.value)} /></label><label>Booking status<select value={status} onChange={(event) => setStatus(event.target.value as 'confirmed' | 'pending_payment')}><option value="confirmed">Confirmed / reserve date</option><option value="pending_payment">Pending payment / temporary hold</option></select></label><label>Payment method<select value={paymentMethod} onChange={(event) => setPaymentMethod(event.target.value)}><option value="">No payment recorded</option><option value="GCash">GCash</option><option value="Maya">Maya</option><option value="Bank transfer">Bank transfer</option><option value="Cash">Cash</option></select></label><label>Amount paid<input type="number" min="0" value={paymentAmount} onChange={(event) => setPaymentAmount(event.target.value)} placeholder="0.00" /></label><label>Payment reference<input value={paymentReference} onChange={(event) => setPaymentReference(event.target.value)} placeholder="Optional" /></label></div><label>Special requests<textarea value={specialRequests} onChange={(event) => setSpecialRequests(event.target.value)} rows={2} placeholder="Optional guest notes" /></label>{error && <p className="booking-api-error">{error}</p>}<div className="admin-manual-actions"><button className="admin-primary-button" disabled={saving || !packages.some((item) => item.isActive)}><Plus size={15} /> {saving ? 'Adding booking…' : 'Add manual booking'}</button><small>{selectedPackage ? `Selected package: ${selectedPackage.name} · ${money(selectedPackage.price)} before any active date promo.` : 'Activate at least one package to add a booking.'}</small></div></form></section>
}

function PaymentQrField({ label, kind, value, canWrite, uploading, onUrlChange, onUpload }: { label: string; kind: 'gcash' | 'maya' | 'bank'; value: string; canWrite: boolean; uploading: boolean; onUrlChange: (value: string) => void; onUpload: (kind: 'gcash' | 'maya' | 'bank', file: File) => void }) {
  return <div className="admin-payment-media-field"><label>{label} image URL<input value={value} onChange={(event) => onUrlChange(event.target.value)} placeholder="https://… or uploaded media URL" disabled={!canWrite} /></label><div className="admin-upload-row"><label className="admin-file-button"><Upload size={14} />{uploading ? 'Uploading…' : 'Upload QR'}<input type="file" accept="image/png,image/jpeg,image/webp" disabled={!canWrite || uploading} onChange={(event) => { const file = event.target.files?.[0]; if (file) onUpload(kind, file); event.currentTarget.value = '' }} /></label>{value && <a href={value} target="_blank" rel="noreferrer">Preview image</a>}</div><small className="admin-field-help">PNG, JPG, or WEBP · maximum 5 MB. Save settings after pasting a URL.</small></div>
}

function PackageEditor({ item, canWrite, onSave }: { item: AdminPackage; canWrite: boolean; onSave: (item: AdminPackage, values: { name: string; description: string; priceLabel: string; basePrice: string; capacity: string; scheduleType: 'day_tour' | 'overnight'; checkInTime: string; checkOutTime: string; isActive: boolean; inclusions: string[]; promoName: string; promoType: 'none' | 'percent' | 'fixed'; promoValue: string; promoStartDate: string; promoEndDate: string }) => void }) {
  const [name, setName] = useState(item.name)
  const [description, setDescription] = useState(item.descriptor)
  const [priceLabel, setPriceLabel] = useState(item.priceLabel || 'Starting price')
  const [price, setPrice] = useState(String(item.basePrice ?? item.price))
  const [capacity, setCapacity] = useState(String(item.capacity))
  const [scheduleType, setScheduleType] = useState<'day_tour' | 'overnight'>(item.scheduleType === 'overnight' ? 'overnight' : 'day_tour')
  const [checkInTime, setCheckInTime] = useState(item.checkInTime || (item.scheduleType === 'overnight' ? '14:00' : '09:00'))
  const [checkOutTime, setCheckOutTime] = useState(item.checkOutTime || (item.scheduleType === 'overnight' ? '11:00' : '18:00'))
  const [active, setActive] = useState(item.isActive)
  const [inclusions, setInclusions] = useState(item.inclusions.join('\n'))
  const [promoName, setPromoName] = useState(item.promo?.name || '')
  const [promoType, setPromoType] = useState<'none' | 'percent' | 'fixed'>(item.promo?.type || 'none')
  const [promoValue, setPromoValue] = useState(String(item.promo?.value || 0))
  const [promoStartDate, setPromoStartDate] = useState(item.promo?.startsOn || '')
  const [promoEndDate, setPromoEndDate] = useState(item.promo?.endsOn || '')
  const promoPreview = item.promo?.active ? `Active now: ${money(item.price)} (was ${money(item.basePrice)})` : 'No active promo today'
  return <article className="admin-panel admin-package-editor">
    <div className="admin-package-editor-top"><div><span className="admin-panel-kicker">{scheduleType.replace('_', ' ')}</span><h3>{name}</h3></div><label className="admin-switch"><input type="checkbox" checked={active} onChange={(event) => setActive(event.target.checked)} disabled={!canWrite} /><span /></label></div>
    <div className="admin-package-fields">
      <label>Package name<input value={name} onChange={(event) => setName(event.target.value)} disabled={!canWrite} /></label>
      <label>Description<textarea value={description} onChange={(event) => setDescription(event.target.value)} rows={2} disabled={!canWrite} /></label>
      <div className="admin-settings-columns"><label>Base price<input type="number" min="0" value={price} onChange={(event) => setPrice(event.target.value)} disabled={!canWrite} /></label><label>Price label<input value={priceLabel} onChange={(event) => setPriceLabel(event.target.value)} placeholder="Starting price" disabled={!canWrite} /></label></div>
      <div className="admin-settings-columns"><label>Maximum guests / pax<input type="number" min="1" value={capacity} onChange={(event) => setCapacity(event.target.value)} disabled={!canWrite} /></label><label>Schedule<select value={scheduleType} onChange={(event) => { const next = event.target.value as 'day_tour' | 'overnight'; setScheduleType(next); if (next === 'overnight') { setCheckInTime('14:00'); setCheckOutTime('11:00') } else { setCheckInTime('09:00'); setCheckOutTime('18:00') } }} disabled={!canWrite}><option value="day_tour">Day tour</option><option value="overnight">Overnight</option></select></label></div>
      <div className="admin-settings-columns"><label>Check-in time<input type="time" value={checkInTime} onChange={(event) => setCheckInTime(event.target.value)} disabled={!canWrite} /></label><label>Check-out time<input type="time" value={checkOutTime} onChange={(event) => setCheckOutTime(event.target.value)} disabled={!canWrite} /></label></div>
      <small className="admin-field-help">These times appear on the guest package card, booking summary, and calendar availability logic.</small>
      <label>Inclusions <small className="admin-field-help">One inclusion per line</small><textarea value={inclusions} onChange={(event) => setInclusions(event.target.value)} rows={5} placeholder={'Private villa access\nPool use\nWelcome drinks'} disabled={!canWrite} /></label>
    </div>
    <div className="admin-promo-editor"><div className="admin-promo-heading"><div><span className="admin-panel-kicker">Promo / price drop</span><strong>{promoPreview}</strong></div><Sparkles size={18} /></div><div className="admin-settings-columns"><label>Promo name<input value={promoName} onChange={(event) => setPromoName(event.target.value)} placeholder="Summer escape" disabled={!canWrite} /></label><label>Discount type<select value={promoType} onChange={(event) => setPromoType(event.target.value as 'none' | 'percent' | 'fixed')} disabled={!canWrite}><option value="none">No promo</option><option value="percent">Percentage off</option><option value="fixed">Fixed amount off</option></select></label></div><div className="admin-settings-columns"><label>Discount value<input type="number" min="0" max={promoType === 'percent' ? 100 : undefined} value={promoValue} onChange={(event) => setPromoValue(event.target.value)} disabled={!canWrite || promoType === 'none'} placeholder={promoType === 'percent' ? '10' : '1000'} /></label><label>Promo starts<input type="date" value={promoStartDate} onChange={(event) => setPromoStartDate(event.target.value)} disabled={!canWrite || promoType === 'none'} /></label><label>Promo ends<input type="date" value={promoEndDate} onChange={(event) => setPromoEndDate(event.target.value)} disabled={!canWrite || promoType === 'none'} /></label></div><small className="admin-field-help">Leave dates blank for an ongoing promo. The discount applies to reservations within the selected date range.</small></div>
    {canWrite && <button className="admin-secondary-button" onClick={() => onSave(item, { name, description, priceLabel, basePrice: price, capacity, scheduleType, checkInTime, checkOutTime, isActive: active, inclusions: inclusions.split('\n').map((value) => value.trim()).filter(Boolean), promoName, promoType, promoValue, promoStartDate, promoEndDate })}>Save package <Check size={15} /></button>}
  </article>
}
