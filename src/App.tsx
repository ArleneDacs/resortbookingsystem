import { FormEvent, useEffect, useMemo, useState } from 'react'
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  Check,
  ChevronDown,
  Clock3,
  Camera,
  AtSign,
  Mail,
  MapPin,
  Menu,
  Minus,
  Phone,
  Plus,
  ShieldCheck,
  Sparkles,
  Upload,
  Waves,
  X,
} from 'lucide-react'

import diningPhoto from './assets/resort/2ae7c5be-2e33-489c-8c7b-5b9d6ac734e7.jpg'
import gardenPhoto from './assets/resort/1ec099c6-daee-40d0-bef3-4eb59235c2b2.jpg'
import pavilionPhoto from './assets/resort/df967a96-a79e-422a-bc24-215782259379.jpg'
import poolPhoto from './assets/resort/f350fe74-b68d-4155-b7ac-0c9377eb9a96.jpg'
import poolWaterfallPhoto from './assets/resort/1fc4d47f-ca06-495e-acf1-ef12880afa4b.jpg'
import poolWidePhoto from './assets/resort/48071eb0-dc47-44f1-897b-e54b74ebf952.jpg'
import roomPhoto from './assets/resort/f79ec9fb-6e54-4752-b2da-e59a404b0760.jpg'
import resortHero from './assets/resort/474dfd8a-a499-408f-96f0-7d2badc96e99.jpg'
import resortNightPhoto from './assets/resort/d3c220fe-cd50-48eb-8c3f-ccf00f44d89c.jpg'
import resortLogo from './assets/romes-villa-logo.jpg'
import AdminPage from './AdminPage'
import TrackerPage from './TrackerPage'

type Page = 'home' | 'booking' | 'track' | 'admin'

const demoConfig = {
  resortName: 'Romes Villa Resort',
  location: 'Configurable resort location',
  email: 'hello@yourresort.com',
  phone: '+63 900 000 0000',
  facebookUrl: 'https://www.facebook.com/profile.php?id=61586592249822',
  modeLabel: 'Preview environment · content is configurable',
}

const gallery = [
  {
    title: 'Private pool',
    category: 'Slow mornings',
    image: poolWidePhoto,
  },
  {
    title: 'The villa',
    category: 'A place to arrive',
    image: resortHero,
  },
  {
    title: 'Open water',
    category: 'Island hours',
    image: poolWaterfallPhoto,
  },
  {
    title: 'Long table',
    category: 'Gather well',
    image: diningPhoto,
  },
  { title: 'Garden path', category: 'Find your way', image: gardenPhoto },
  { title: 'The pavilion', category: 'Gather under cover', image: pavilionPhoto },
  { title: 'After dark', category: 'Stay late', image: resortNightPhoto },
]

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

type PackageData = {
  id: string
  name: string
  descriptor: string
  price: number
  basePrice: number
  priceLabel: string
  capacity: number
  checkInTime: string
  checkOutTime: string
  unit: string
  image: string
  inclusions: string[]
  promo: PackagePromo | null
}

type CalendarSlotStatus = 'available' | 'hold' | 'unavailable' | 'past'
type CalendarSlots = { morning: CalendarSlotStatus; night: CalendarSlotStatus; overnight: CalendarSlotStatus }

const packages: PackageData[] = [
  {
    id: 'daylight',
    name: 'Daylight Escape',
    descriptor: 'A private day by the water',
    price: 4500,
    basePrice: 4500,
    priceLabel: 'Starting price',
    capacity: 12,
    checkInTime: '09:00',
    checkOutTime: '18:00',
    unit: 'up to 12 guests',
    image: poolPhoto,
    inclusions: ['Private villa access', 'Pool & garden', 'Welcome refreshments'],
    promo: null,
  },
  {
    id: 'overnight',
    name: 'Villa Overnight',
    descriptor: 'Stay longer, soften the edges',
    price: 12000,
    basePrice: 12000,
    priceLabel: 'Starting price',
    capacity: 12,
    checkInTime: '14:00',
    checkOutTime: '11:00',
    unit: 'up to 12 guests',
    image: roomPhoto,
    inclusions: ['Private villa access', 'Overnight stay', 'Breakfast setup'],
    promo: null,
  },
  {
    id: 'gathering',
    name: 'Gathering House',
    descriptor: 'For the people worth bringing',
    price: 18000,
    basePrice: 18000,
    priceLabel: 'Starting price',
    capacity: 20,
    checkInTime: '14:00',
    checkOutTime: '11:00',
    unit: 'up to 20 guests',
    image: pavilionPhoto,
    inclusions: ['Whole villa access', 'Event-ready spaces', 'Dedicated host'],
    promo: null,
  },
]

type ApiPackage = {
  slug: string
  name: string
  descriptor: string
  price: number
  basePrice: number
  priceLabel: string
  capacity: number
  checkInTime: string
  checkOutTime: string
  inclusions: string[]
  promo: PackagePromo
}

const mergePackageData = (item: ApiPackage): PackageData => {
  const local = packages.find((packageItem) => packageItem.id === item.slug) ?? packages[0]
  return { ...local, id: item.slug, name: item.name, descriptor: item.descriptor, price: item.price, basePrice: item.basePrice ?? item.price, priceLabel: item.priceLabel || 'Starting price', capacity: item.capacity, checkInTime: item.checkInTime || local.checkInTime, checkOutTime: item.checkOutTime || local.checkOutTime, unit: `up to ${item.capacity} guests`, inclusions: item.inclusions, promo: item.promo || null }
}

const amenities = [
  {
    number: '01',
    title: 'A private kind of quiet',
    text: 'Designed for unhurried days, with room to move between shaded gardens, bright water and the comfort of your own villa.',
    image: gardenPhoto,
  },
  {
    number: '02',
    title: 'Everything in its place',
    text: 'Thoughtful spaces for swimming, cooking, resting and coming together—without asking you to follow a schedule.',
    image: poolWaterfallPhoto,
  },
  {
    number: '03',
    title: 'Made for your people',
    text: 'Whether it is a sunlit day trip or a longer table shared with friends, the villa gives the occasion room to become itself.',
    image: pavilionPhoto,
  },
]

const faqs = [
  {
    question: 'How do I know if my preferred date is available?',
    answer:
      'Select Book now to open the live availability flow. Green dates are available, yellow dates are temporarily held, and red dates are unavailable. The production version will read these states from the booking database.',
  },
  {
    question: 'When is my reservation confirmed?',
    answer:
      'Submitting a payment proof creates a reservation request only. Your date is confirmed after an authorized resort administrator verifies the payment and approves the booking.',
  },
  {
    question: 'Can I bring more guests than the package limit?',
    answer:
      'Each package has a configurable guest capacity. If your group is larger than the listed capacity, contact the resort before submitting a request so staff can recommend the right package.',
  },
  {
    question: 'What is included in the payment amount?',
    answer:
      'The booking summary shows the selected package, configured down payment, amount paid and remaining balance. Taxes, fees and policies will be managed from the admin settings in the production release.',
  },
]

const calendarDays = [
  { day: 1, status: 'past' },
  { day: 2, status: 'past' },
  { day: 3, status: 'available' },
  { day: 4, status: 'available' },
  { day: 5, status: 'hold' },
  { day: 6, status: 'available' },
  { day: 7, status: 'unavailable' },
  { day: 8, status: 'available' },
  { day: 9, status: 'available' },
  { day: 10, status: 'available' },
  { day: 11, status: 'unavailable' },
  { day: 12, status: 'hold' },
  { day: 13, status: 'available' },
  { day: 14, status: 'available' },
  { day: 15, status: 'available' },
  { day: 16, status: 'unavailable' },
  { day: 17, status: 'available' },
  { day: 18, status: 'available' },
  { day: 19, status: 'available' },
  { day: 20, status: 'hold' },
  { day: 21, status: 'available' },
  { day: 22, status: 'available' },
  { day: 23, status: 'unavailable' },
  { day: 24, status: 'available' },
  { day: 25, status: 'available' },
  { day: 26, status: 'available' },
  { day: 27, status: 'available' },
  { day: 28, status: 'available' },
  { day: 29, status: 'unavailable' },
  { day: 30, status: 'available' },
  { day: 31, status: 'available' },
]

const money = (amount: number) => `₱${amount.toLocaleString('en-PH')}`
const formatDisplayDate = (value: string) => value ? new Intl.DateTimeFormat('en-PH', { month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(`${value}T00:00:00`)) : 'Choose a date'
const toDateKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
const monthCells = (month: Date) => {
  const firstDay = new Date(month.getFullYear(), month.getMonth(), 1).getDay()
  const daysInMonth = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()
  return [...Array(firstDay).fill(null), ...Array.from({ length: daysInMonth }, (_, index) => new Date(month.getFullYear(), month.getMonth(), index + 1))]
}

function useReveal(page: Page) {
  useEffect(() => {
    const elements = document.querySelectorAll<HTMLElement>('.reveal')
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible')
            observer.unobserve(entry.target)
          }
        })
      },
      { threshold: 0.12 },
    )
    elements.forEach((element) => observer.observe(element))
    return () => observer.disconnect()
  }, [page])
}

function MagneticButton({
  children,
  className = '',
  onClick,
  type = 'button',
}: {
  children: React.ReactNode
  className?: string
  onClick?: () => void
  type?: 'button' | 'submit'
}) {
  const [transform, setTransform] = useState('translate(0, 0)')

  return (
    <button
      className={`magnetic-button ${className}`}
      type={type}
      onClick={onClick}
      onMouseMove={(event) => {
        const rect = event.currentTarget.getBoundingClientRect()
        const x = (event.clientX - rect.left - rect.width / 2) * 0.16
        const y = (event.clientY - rect.top - rect.height / 2) * 0.16
        setTransform(`translate(${x}px, ${y}px)`)
      }}
      onMouseLeave={() => setTransform('translate(0, 0)')}
      style={{ transform }}
    >
      {children}
    </button>
  )
}

function Logo({ light = false }: { light?: boolean }) {
  return (
    <a className={`logo ${light ? 'logo-light' : ''}`} href="#top" aria-label="Romes Villa Resort home">
      <img className="logo-image" src={resortLogo} alt="Romes Villa Resort logo" />
    </a>
  )
}

function App() {
  const [page, setPage] = useState<Page>(() => window.location.pathname.startsWith('/admin') ? 'admin' : window.location.pathname.startsWith('/track') ? 'track' : window.location.pathname.startsWith('/book') ? 'booking' : 'home')
  const [mobileMenu, setMobileMenu] = useState(false)

  useReveal(page)

  const openBooking = () => {
    setPage('booking')
    setMobileMenu(false)
    window.history.pushState({}, '', '/book')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const openTracker = () => {
    setPage('track')
    setMobileMenu(false)
    window.history.pushState({}, '', '/track')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const goToSection = (id: string) => {
    setPage('home')
    setMobileMenu(false)
    window.setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' }), 50)
  }

  const exitAdmin = () => {
    window.history.pushState({}, '', '/')
    setPage('home')
  }

  if (page === 'admin') return <AdminPage onExit={exitAdmin} />

  return (
    <div className="app-shell" id="top">
      <header className={`site-header ${page === 'booking' || page === 'track' ? 'site-header-solid' : ''}`}>
        <Logo />
        <nav className={`main-nav ${mobileMenu ? 'is-open' : ''}`} aria-label="Primary navigation">
          <button onClick={() => goToSection('about')}>About</button>
          <button onClick={() => goToSection('experience')}>Experience</button>
          <button onClick={() => goToSection('packages')}>Packages</button>
          <button onClick={() => goToSection('gallery')}>Gallery</button>
          <button onClick={() => goToSection('contact')}>Contact</button>
          <button onClick={openTracker}>Track booking</button>
          <button className="mobile-book-button" onClick={openBooking}>Book your stay <ArrowUpRight size={15} /></button>
        </nav>
        <div className="header-actions">
          <button className="header-track" onClick={openTracker}>Track booking</button>
          <MagneticButton className="header-book" onClick={openBooking}>Book your stay <ArrowUpRight size={15} /></MagneticButton>
          <button className="menu-toggle" onClick={() => setMobileMenu((value) => !value)} aria-label="Toggle navigation">
            {mobileMenu ? <X size={22} /> : <Menu size={22} />}
          </button>
        </div>
      </header>

      {page === 'home' ? <HomePage onBook={openBooking} onSection={goToSection} /> : page === 'booking' ? <FunctionalBookingPage onBack={() => { window.history.pushState({}, '', '/'); setPage('home') }} /> : <TrackerPage onBack={() => { window.history.pushState({}, '', '/'); setPage('home') }} />}

      <div className="demo-ribbon">
        <Sparkles size={13} /> {demoConfig.modeLabel}
      </div>
    </div>
  )
}

function HomePage({ onBook, onSection }: { onBook: () => void; onSection: (id: string) => void }) {
  const [activeFaq, setActiveFaq] = useState(0)
  const [trailImage, setTrailImage] = useState(gallery[0].image)
  const [trailPosition, setTrailPosition] = useState({ x: 42, y: 50 })
  const [isExploded, setIsExploded] = useState(false)
  const [livePackages, setLivePackages] = useState<PackageData[]>(packages)
  const [siteSettings, setSiteSettings] = useState<Record<string, string>>({})

  const resortName = siteSettings.resort_name || demoConfig.resortName
  const resortLocation = siteSettings.resort_address || demoConfig.location

  useEffect(() => {
    fetch('/api/packages')
      .then((response) => response.json())
      .then((payload) => {
        if (Array.isArray(payload.packages)) setLivePackages(payload.packages.map((item: ApiPackage) => mergePackageData(item)))
      })
      .catch(() => {})
  }, [])

  useEffect(() => {
    fetch('/api/public-settings')
      .then((response) => response.json())
      .then((payload) => {
        const next = payload.settings || {}
        Object.assign(demoConfig, {
          resortName: next.resort_name || demoConfig.resortName,
          location: next.resort_address || demoConfig.location,
          email: next.resort_email || demoConfig.email,
          phone: next.resort_phone || next.resort_contact || demoConfig.phone,
          facebookUrl: next.facebook_url || demoConfig.facebookUrl,
        })
        setSiteSettings(next)
      })
      .catch(() => {})
  }, [])

  return (
    <main>
      <section className="hero-section">
        <div className="hero-image" style={{ backgroundImage: `url(${resortHero})` }} aria-hidden="true" />
        <div className="hero-overlay" aria-hidden="true" />
        <div className="hero-content page-container">
          <div className="hero-copy reveal">
            <p className="eyebrow eyebrow-light"><span /> {siteSettings.hero_eyebrow || 'Private villa resort'}</p>
            <h1>{siteSettings.hero_title_line1 || 'Escape the'}<br /><em>{siteSettings.hero_title_line2 || 'ordinary.'}</em></h1>
            <p className="hero-description">{siteSettings.hero_description || 'A private place to slow down, gather well, and let the day take its own shape.'}</p>
            <div className="hero-actions">
              <MagneticButton className="button-cream" onClick={onBook}>Plan your escape <ArrowUpRight size={16} /></MagneticButton>
              <button className="text-link text-link-light" onClick={() => onSection('experience')}>Explore the villa <ArrowDown size={16} /></button>
            </div>
          </div>
          <div className="hero-note reveal reveal-delay-2">
            <span className="hero-note-line" />
            <p>Sunlit spaces.<br />Unhurried days.</p>
          </div>
          <div className="hero-scroll-cue"><span>Scroll to wander</span><ArrowDown size={15} /></div>
        </div>
        <div className="hero-booking-tease reveal reveal-delay-1">
          <div className="tease-topline"><span>Begin with a date</span><span>01 / 03</span></div>
          <div className="tease-fields">
            <div><span>Arrival</span><strong>Choose a date</strong></div>
            <div><span>Stay type</span><strong>Daylight escape</strong></div>
          </div>
          <button onClick={onBook}>Check availability <ArrowRight size={15} /></button>
        </div>
      </section>

      <section className="intro-section page-container reveal" id="about">
        <div className="section-kicker">01 / The villa</div>
        <div className="intro-grid">
          <div className="intro-heading">
            <h2>A little more<br /><em>room to breathe.</em></h2>
            <div className="vertical-rule" />
          </div>
          <div className="intro-copy">
            <p className="large-copy">{siteSettings.about_description || `${resortName} is a private retreat designed around the simple pleasure of being together.`}</p>
            <p>Think morning swims, long lunches, warm afternoons under the trees, and the rare luxury of having nowhere else to be. Every detail is intentionally quiet, so your time here can feel entirely your own.</p>
            <button className="text-link" onClick={() => onSection('experience')}>Discover the experience <ArrowUpRight size={16} /></button>
          </div>
        </div>
        <div className="intro-image-wrap">
          <img className="resort-photo" src={poolPhoto} alt="Romes Villa pool and garden" />
          <div className="image-caption"><span>01</span><span>The art of staying in</span><span>Romes Villa</span></div>
        </div>
      </section>

      <section className="marquee-section" aria-label="Resort values">
        <div className="marquee-track">
          <span>Slow mornings</span><i>✳</i><span>Long lunches</span><i>✳</i><span>Open water</span><i>✳</i><span>Good company</span><i>✳</i><span>Slow mornings</span><i>✳</i><span>Long lunches</span>
        </div>
      </section>

      <section className="experience-section page-container" id="experience">
        <div className="section-heading-row reveal">
          <div>
            <div className="section-kicker">02 / The experience</div>
            <h2>Nothing<br /><em>overdone.</em></h2>
          </div>
          <p>Come for the space.<br />Stay for how it makes<br />you feel.</p>
        </div>
        <div className="amenity-list">
          {amenities.map((amenity, index) => (
            <article className={`amenity-item reveal reveal-delay-${index + 1}`} key={amenity.number}>
              <div className="amenity-number">{amenity.number}</div>
              <div className="amenity-image"><img className="resort-photo" src={amenity.image} alt={amenity.title} /></div>
              <div className="amenity-copy"><h3>{amenity.title}</h3><p>{amenity.text}</p></div>
              <ArrowUpRight className="amenity-arrow" size={20} />
            </article>
          ))}
        </div>
      </section>

      <section className="exploded-section page-container reveal" id="exploded">
        <div className="exploded-heading">
          <div>
            <div className="section-kicker">03 / The layout</div>
            <h2>Every part<br /><em>has a place.</em></h2>
          </div>
          <div className="exploded-intro">
            <p>See the resort as a layered private escape—from the garden path to the pool, villa and pavilion.</p>
            <button className="text-link" onClick={() => setIsExploded((value) => !value)}>
              {isExploded ? 'Reassemble the view' : 'Explode the view'}
              {isExploded ? <Minus size={16} /> : <Plus size={16} />}
            </button>
          </div>
        </div>
        <div className={`exploded-view ${isExploded ? 'is-exploded' : ''}`}>
          <div className="exploded-ground" />
          <div className="exploded-layer exploded-layer-garden">
            <img className="resort-photo" src={gardenPhoto} alt="Romes Villa garden path" />
            <span>01 / Garden</span>
          </div>
          <div className="exploded-layer exploded-layer-pool">
            <img className="resort-photo" src={poolWaterfallPhoto} alt="Romes Villa pool waterfall" />
            <span>02 / Pool</span>
          </div>
          <div className="exploded-layer exploded-layer-villa">
            <img className="resort-photo" src={resortHero} alt="Romes Villa courtyard" />
            <span>03 / Villa</span>
          </div>
          <div className="exploded-layer exploded-layer-pavilion">
            <img className="resort-photo" src={pavilionPhoto} alt="Romes Villa bamboo pavilion" />
            <span>04 / Pavilion</span>
          </div>
          <div className="exploded-label"><span>Romes Villa Resort</span><small>Private day tours · overnight stays · celebrations</small></div>
        </div>
      </section>

      <section className="packages-section" id="packages">
        <div className="page-container">
          <div className="section-heading-row reveal">
            <div><div className="section-kicker">04 / Choose your pace</div><h2>Stay a while.<br /><em>Your way.</em></h2></div>
            <p>Configurable packages<br />for the shape of your day.</p>
          </div>
          <div className="package-grid">
            {livePackages.map((item, index) => (
              <article className={`package-card reveal reveal-delay-${index + 1}`} key={item.id}>
                <div className="package-image"><img className="resort-photo" src={item.image} alt={item.name} /><span className={`package-tag ${item.promo?.active ? 'promo-tag' : ''}`}>{item.promo?.active ? item.promo.name || 'Limited-time offer' : index === 1 ? 'Most loved' : 'Available to book'}</span></div>
                <div className="package-card-body">
                  <div className="package-meta"><span>{item.descriptor}</span><span>{item.unit}</span></div>
                  <h3>{item.name}</h3>
                  <div className="package-inclusions">{item.inclusions.map((inclusion) => <span key={inclusion}><Check size={13} /> {inclusion}</span>)}</div>
                  <div className="package-footer"><div><small>{item.priceLabel || 'Starting price'}</small>{item.promo?.active && <del>{money(item.basePrice)}</del>}<strong>{money(item.price)}</strong>{item.promo?.active && <span className="package-savings">Save {money(item.promo.discountAmount)}</span>}</div><button onClick={onBook} aria-label={`Book ${item.name}`}><ArrowUpRight size={18} /></button></div>
                </div>
              </article>
            ))}
          </div>
          <div className="center-action"><button className="text-link" onClick={onBook}>View availability <ArrowRight size={16} /></button></div>
        </div>
      </section>

      <section className="gallery-section page-container" id="gallery">
        <div className="section-heading-row reveal"><div><div className="section-kicker">05 / A sense of place</div><h2>Seen in<br /><em>between.</em></h2></div><p>Some moments are<br />better left unplanned.</p></div>
        <div className="gallery-trail-wrap reveal" onMouseMove={(event) => {
          const rect = event.currentTarget.getBoundingClientRect()
          setTrailPosition({ x: ((event.clientX - rect.left) / rect.width) * 100, y: ((event.clientY - rect.top) / rect.height) * 100 })
        }}>
          <div className="gallery-trail-image" style={{ left: `${trailPosition.x}%`, top: `${trailPosition.y}%` }}><img className="resort-photo" src={trailImage} alt="Gallery preview" /></div>
          <div className="gallery-list">
            {gallery.map((item, index) => <button className={`gallery-row ${index === 0 ? 'is-active' : ''}`} key={item.title} onMouseEnter={() => setTrailImage(item.image)}><span className="gallery-index">0{index + 1}</span><span className="gallery-title">{item.title}</span><span className="gallery-category">{item.category}</span><ArrowUpRight size={18} /></button>)}
          </div>
        </div>
      </section>

      <section className="process-section page-container reveal">
        <div className="section-kicker">06 / How it works</div>
        <div className="process-layout">
          <div><h2>From maybe<br />to <em>see you soon.</em></h2><p className="process-intro">A considered booking journey, so the anticipation feels as good as the arrival.</p><button className="text-link" onClick={onBook}>Start your booking <ArrowUpRight size={16} /></button></div>
          <div className="stacking-cards">
            <div className="process-card process-card-back"><span>03</span><strong>Arrive & settle in</strong><p>Receive your confirmation, directions and a stay designed around you.</p></div>
            <div className="process-card process-card-mid"><span>02</span><strong>Make it yours</strong><p>Choose a package, share your details and add the little things that matter.</p></div>
            <div className="process-card process-card-front"><span>01</span><strong>Find your date</strong><p>See live availability and choose the pace that feels right for your people.</p><ArrowUpRight size={20} /></div>
          </div>
        </div>
      </section>

      <section className="testimonial-section">
        <div className="page-container testimonial-inner reveal"><div className="quote-mark">“</div><blockquote>It felt like we had discovered a place that had been waiting for us.</blockquote><div className="testimonial-author"><span className="author-line" />A guest story · configurable content</div><div className="testimonial-dots"><span className="is-active" /><span /><span /></div></div>
      </section>

      <section className="faq-section page-container" id="contact">
        <div className="faq-heading reveal"><div className="section-kicker">07 / Good to know</div><h2>Questions,<br /><em>answered.</em></h2><p>We want the booking part to feel as easy as the stay itself.</p></div>
        <div className="faq-list reveal reveal-delay-1">{faqs.map((faq, index) => <div className={`faq-item ${activeFaq === index ? 'is-open' : ''}`} key={faq.question}><button onClick={() => setActiveFaq(activeFaq === index ? -1 : index)}><span>0{index + 1}</span><strong>{faq.question}</strong>{activeFaq === index ? <Minus size={18} /> : <Plus size={18} />}</button>{activeFaq === index && <p>{faq.answer}</p>}</div>)}</div>
      </section>

      <section className="location-section">
        <div className="location-image" style={{ backgroundImage: `url(${gardenPhoto})` }} aria-hidden="true" />
        <div className="location-overlay" />
        <div className="page-container location-content reveal"><div className="section-kicker eyebrow-light">08 / Find your way</div><h2>A little off<br /><em>the usual path.</em></h2><div className="location-details"><MapPin size={17} /><div><strong>{resortLocation}</strong><span>{siteSettings.resort_contact || 'Contact the resort for directions and arrival details.'}</span></div></div>{siteSettings.map_url ? <a className="button-cream" href={siteSettings.map_url} target="_blank" rel="noreferrer">Open directions <ArrowUpRight size={16} /></a> : <button className="button-cream" onClick={onBook}>Plan your escape <ArrowUpRight size={16} /></button>}</div>
      </section>

      <footer className="site-footer"><div className="page-container"><div className="footer-top"><Logo light /><div className="footer-tagline">A private place<br /><em>to come back to.</em></div><div className="footer-socials"><a href={demoConfig.facebookUrl} target="_blank" rel="noreferrer" aria-label="Romes Villa Resort on Facebook"><Camera size={18} /></a><a href="#contact" aria-label="Contact"><AtSign size={18} /></a><a href={`mailto:${demoConfig.email}`} aria-label="Email"><Mail size={18} /></a></div></div><div className="footer-bottom"><div><span>{demoConfig.email}</span><span>{demoConfig.phone}</span></div><div><a href="#contact">Policies</a><a href="#contact">Privacy</a><span>© 2026 Romes Villa Resort</span></div></div></div></footer>
    </main>
  )
}

function BookingPage({ onBack }: { onBack: () => void }) {
  const [step, setStep] = useState(1)
  const today = new Date()
  const [calendarMonth, setCalendarMonth] = useState(new Date(today.getFullYear(), today.getMonth(), 1))
  const [selectedDate, setSelectedDate] = useState(toDateKey(today))
  const [selectedDay, setSelectedDay] = useState(today.getDate())
  const [availability, setAvailability] = useState<Record<string, string>>({})
  const [paymentSettings, setPaymentSettings] = useState<Record<string, string>>({})
  const [bookingPackages, setBookingPackages] = useState(packages)
  const [selectedPackageId, setSelectedPackageId] = useState(packages[1].id)
  const [paymentMethod, setPaymentMethod] = useState('GCash')
  const [uploadedFile, setUploadedFile] = useState('')
  const [paymentFile, setPaymentFile] = useState<File | null>(null)
  const [paymentReference, setPaymentReference] = useState('')
  const [paymentAmount, setPaymentAmount] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const [bookingReference, setBookingReference] = useState('')
  const [apiError, setApiError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [guests, setGuests] = useState(4)
  const [form, setForm] = useState({ name: '', email: '', phone: '', requests: '' })
  const selectedPackage = bookingPackages.find((item) => item.id === selectedPackageId) ?? bookingPackages[1]
  const deposit = Math.round(selectedPackage.price * 0.3)
  const remaining = selectedPackage.price - deposit
  const isDetailsValid = form.name.trim() && form.email.includes('@') && form.phone.trim()
  const calendarMonthPrefix = `${calendarMonth.getFullYear()}-${String(calendarMonth.getMonth() + 1).padStart(2, '0')}`
  const currentMonthPrefix = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`
  const isCurrentMonth = calendarMonthPrefix === currentMonthPrefix

  useEffect(() => {
    fetch('/api/packages')
      .then((response) => response.json())
      .then((payload) => {
        if (!Array.isArray(payload.packages)) return
        setBookingPackages(payload.packages.map((item: { slug: string; name: string; descriptor: string; price: number; capacity: number; inclusions: string[] }) => {
          const local = packages.find((packageItem) => packageItem.id === item.slug) ?? packages[0]
          return { ...local, id: item.slug, name: item.name, descriptor: item.descriptor, price: item.price, unit: `up to ${item.capacity} guests`, inclusions: item.inclusions }
        }))
      })
      .catch(() => {})
  }, [])

  useEffect(() => {
    const firstDay = toDateKey(new Date(calendarMonth.getFullYear(), calendarMonth.getMonth(), 1))
    const lastDay = toDateKey(new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 0))
    fetch(`/api/availability?from=${firstDay}&to=${lastDay}`)
      .then((response) => response.json())
      .then((payload) => {
        const nextAvailability = Object.fromEntries((payload.availability || []).map((item: { date: string; status: string }) => [item.date, item.status])) as Record<string, string>
        setAvailability(nextAvailability)
        const firstAvailable = payload.availability?.find((item: { date: string; status: string }) => item.status === 'available')
        setSelectedDate((current) => current.startsWith(calendarMonthPrefix) && nextAvailability[current] === 'available' ? current : firstAvailable?.date || current)
      })
      .catch(() => setApiError('Availability is temporarily unavailable. Please try again.'))
  }, [calendarMonthPrefix])

  const monthLabel = new Intl.DateTimeFormat('en-PH', { month: 'long', year: 'numeric' }).format(calendarMonth)
  const cells = monthCells(calendarMonth)
  const availabilityFor = (date: Date) => availability[toDateKey(date)] || (toDateKey(date) < toDateKey(today) ? 'past' : 'available')

  const goNext = () => setStep((current) => Math.min(5, current + 1))
  const goBack = () => setStep((current) => Math.max(1, current - 1))

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setApiError('')
    setSubmitting(true)
    try {
      const payload = new FormData()
      payload.append('fullName', form.name)
      payload.append('email', form.email)
      payload.append('mobile', form.phone)
      payload.append('packageSlug', selectedPackage.id)
      payload.append('reservationDate', selectedDate)
      payload.append('guestCount', String(guests))
      payload.append('checkInTime', selectedPackage.checkInTime)
      payload.append('checkOutTime', selectedPackage.checkOutTime)
      payload.append('specialRequests', form.requests)
      payload.append('paymentMethod', paymentMethod)
      payload.append('paymentReference', paymentReference)
      payload.append('paymentAmount', paymentAmount || '0')
      if (paymentFile) payload.append('proof', paymentFile)
      const response = await fetch('/api/bookings', { method: 'POST', body: payload })
      const result = await response.json()
      if (!response.ok) throw new Error(result.message || 'Unable to submit your reservation.')
      setBookingReference(result.booking.reference)
      setSubmitted(true)
    } catch (error) {
      setApiError(error instanceof Error ? error.message : 'Unable to submit your reservation.')
    } finally {
      setSubmitting(false)
    }
  }

  if (submitted) {
    return <main className="booking-page page-container booking-success"><div className="success-card reveal is-visible"><div className="success-icon"><Check size={24} /></div><p className="eyebrow">Request received</p><h1>Your escape is<br /><em>on its way.</em></h1><p>Thanks, {form.name || 'guest'}. Your reservation request has been created as <strong>{bookingReference}</strong>. An authorized resort administrator will review your payment proof before the booking is confirmed.</p><div className="success-details"><span>Requested date <strong>{formatDisplayDate(selectedDate)}</strong></span><span>Package <strong>{selectedPackage.name}</strong></span><span>Payment status <strong>{paymentFile || paymentReference ? 'Awaiting verification' : 'Pending payment'}</strong></span></div><button className="button-dark" onClick={onBack}>Return to Romes Villa <ArrowRight size={16} /></button><small>Keep your booking reference and email address for the guest booking tracker.</small></div></main>
    return <main className="booking-page page-container booking-success"><div className="success-card reveal is-visible"><div className="success-icon"><Check size={24} /></div><p className="eyebrow">Request received · Demo flow</p><h1>Your escape is<br /><em>on its way.</em></h1><p>Thanks, {form.name || 'guest'}. Your reservation request has been created as <strong>RV-DEMO-240613</strong>. An authorized resort administrator will review your payment proof before the booking is confirmed.</p><div className="success-details"><span>Requested date <strong>June {selectedDay}, 2026</strong></span><span>Package <strong>{selectedPackage.name}</strong></span><span>Payment status <strong>Awaiting verification</strong></span></div><button className="button-dark" onClick={onBack}>Return to Romes Villa <ArrowRight size={16} /></button><small>This demo does not send email or store files yet. Those integrations are part of the backend phases.</small></div></main>
  }

  return (
    <main className="booking-page page-container">
      <div className="booking-head reveal"><button className="back-link" onClick={onBack}><ArrowLeft size={16} /> Back to Romes Villa</button><p className="eyebrow">A considered booking journey</p><h1>Plan your<br /><em>escape.</em></h1><p>Choose your date, your pace, and the people you want to bring along.</p></div>
      <div className="booking-layout">
        <div className="booking-main">
          <div className="stepper">{['Date', 'Package', 'Details', 'Review', 'Payment'].map((label, index) => <button key={label} className={step === index + 1 ? 'is-active' : step > index + 1 ? 'is-complete' : ''} onClick={() => step > index + 1 && setStep(index + 1)}><span>{step > index + 1 ? <Check size={13} /> : `0${index + 1}`}</span>{label}</button>)}</div>
          {step === 1 && <section className="booking-panel reveal is-visible"><div className="panel-heading"><div><p className="eyebrow">Step 01</p><h2>Find your date</h2></div><span className="panel-status"><i className="status-dot available-dot" /> Live preview</span></div><div className="calendar-head"><button><ArrowLeft size={16} /></button><strong>June 2026</strong><button><ArrowRight size={16} /></button></div><div className="calendar-weekdays">{['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => <span key={day}>{day}</span>)}</div><div className="calendar-grid">{calendarDays.map((date) => <button key={date.day} disabled={date.status !== 'available'} className={`calendar-day ${date.status} ${selectedDay === date.day ? 'selected' : ''}`} onClick={() => setSelectedDay(date.day)}><span>{date.day}</span>{date.status !== 'past' && <i />}</button>)}</div><div className="calendar-legend"><span><i className="status-dot available-dot" /> Available</span><span><i className="status-dot hold-dot" /> Temporary hold</span><span><i className="status-dot unavailable-dot" /> Unavailable</span><span><i className="status-dot past-dot" /> Past</span></div><div className="panel-note"><ShieldCheck size={17} /><p>Your selected date is held for 15 minutes while you complete this request. A date is only confirmed after payment verification.</p></div><button className="button-dark panel-next" onClick={goNext}>Continue to packages <ArrowRight size={16} /></button></section>}
          {step === 2 && <section className="booking-panel reveal is-visible"><div className="panel-heading"><div><p className="eyebrow">Step 02</p><h2>Choose your pace</h2></div><span className="panel-status">June {selectedDay}, 2026</span></div><div className="booking-package-list">{packages.map((item) => <button className={`booking-package ${selectedPackageId === item.id ? 'selected' : ''}`} key={item.id} onClick={() => setSelectedPackageId(item.id)}><img className="resort-photo" src={item.image} alt="" /><span className="booking-package-copy"><small>{item.descriptor}</small><strong>{item.name}</strong><span>{item.unit} · from {money(item.price)}</span></span><span className="radio-check">{selectedPackageId === item.id && <Check size={14} />}</span></button>)}</div><div className="booking-actions"><button className="button-quiet" onClick={goBack}><ArrowLeft size={16} /> Back</button><button className="button-dark" onClick={goNext}>Continue to details <ArrowRight size={16} /></button></div></section>}
          {step === 3 && <section className="booking-panel reveal is-visible"><div className="panel-heading"><div><p className="eyebrow">Step 03</p><h2>Tell us about you</h2></div><span className="panel-status">Private & secure</span></div><form className="guest-form" onSubmit={(event) => { event.preventDefault(); if (isDetailsValid) goNext() }}><label>Full name<input required value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="Your full name" /></label><div className="form-row"><label>Email address<input type="email" required value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} placeholder="you@email.com" /></label><label>Mobile number<input required value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} placeholder="+63 900 000 0000" /></label></div><div className="guest-count-field"><div><span>Number of guests</span><small>Up to {selectedPackage.unit.replace('up to ', '')}</small></div><div className="guest-stepper"><button type="button" onClick={() => setGuests(Math.max(1, guests - 1))}><Minus size={15} /></button><strong>{guests}</strong><button type="button" onClick={() => setGuests(Math.min(20, guests + 1))}><Plus size={15} /></button></div></div><label>Special requests <textarea value={form.requests} onChange={(event) => setForm({ ...form, requests: event.target.value })} placeholder="Tell us anything that would make the stay feel more like yours..." rows={4} /></label><label className="checkbox-label"><input type="checkbox" required /><span>I agree to the booking policies and understand this request is subject to payment verification.</span></label><div className="booking-actions"><button type="button" className="button-quiet" onClick={goBack}><ArrowLeft size={16} /> Back</button><button type="submit" className="button-dark">Review request <ArrowRight size={16} /></button></div></form></section>}
          {step === 4 && <section className="booking-panel reveal is-visible"><div className="panel-heading"><div><p className="eyebrow">Step 04</p><h2>Review your request</h2></div><span className="panel-status"><ShieldCheck size={15} /> Nothing is confirmed yet</span></div><div className="review-list"><div><span>Date</span><strong>June {selectedDay}, 2026</strong><button onClick={() => setStep(1)}>Edit</button></div><div><span>Package</span><strong>{selectedPackage.name}</strong><button onClick={() => setStep(2)}>Edit</button></div><div><span>Guest</span><strong>{form.name || 'Your name'} · {guests} guests</strong><button onClick={() => setStep(3)}>Edit</button></div><div><span>Contact</span><strong>{form.email || 'Your email'}</strong><button onClick={() => setStep(3)}>Edit</button></div></div><div className="review-policy"><Check size={15} /><span>30% down payment is configured for this demo. The actual percentage or fixed amount will be managed from resort settings.</span></div><div className="booking-actions"><button className="button-quiet" onClick={goBack}><ArrowLeft size={16} /> Back</button><button className="button-dark" onClick={goNext}>Continue to payment <ArrowRight size={16} /></button></div></section>}
          {step === 5 && <section className="booking-panel reveal is-visible"><div className="panel-heading"><div><p className="eyebrow">Step 05</p><h2>Submit payment proof</h2></div><span className="panel-status"><ShieldCheck size={15} /> Verified by the resort</span></div><div className="payment-methods">{['GCash', 'Maya', 'Bank transfer'].map((method) => <button key={method} className={paymentMethod === method ? 'selected' : ''} onClick={() => setPaymentMethod(method)}><span className="payment-method-icon">{method === 'GCash' ? 'G' : method === 'Maya' ? 'M' : 'B'}</span>{method}<i>{paymentMethod === method && <Check size={13} />}</i></button>)}</div><div className="payment-instructions"><div className="qr-placeholder"><div className="qr-inner"><span>QR</span><small>Configured by admin</small></div></div><div><p className="eyebrow">{paymentMethod} instructions</p><p>Scan the configured resort QR code using your banking app, then upload your proof below. The screenshot is private and visible only to authorized resort staff.</p><span className="payment-amount">Pay now <strong>{money(deposit)}</strong></span></div></div><div className="payment-fields"><label>Payment reference number<input placeholder="Enter reference number" /></label><label>Amount paid<input placeholder="₱ 0.00" /></label></div><label className="upload-zone"><Upload size={19} /><span>{uploadedFile || 'Upload payment screenshot'}</span><small>PNG, JPG or PDF · max 5 MB</small><input type="file" accept="image/png,image/jpeg,application/pdf" onChange={(event) => setUploadedFile(event.target.files?.[0]?.name ?? '')} /></label><div className="booking-actions"><button className="button-quiet" onClick={goBack}><ArrowLeft size={16} /> Back</button><button className="button-dark" onClick={handleSubmit}>Send reservation request <ArrowRight size={16} /></button></div><p className="payment-disclaimer"><ShieldCheck size={14} /> Uploading proof does not automatically confirm your booking. Confirmation follows administrator verification.</p></section>}
        </div>
        <aside className="booking-summary-card"><div className="summary-image"><img className="resort-photo" src={selectedPackage.image} alt={selectedPackage.name} /><span>Preview total</span></div><div className="summary-body"><p className="eyebrow">Your request</p><h3>{selectedPackage.name}</h3><div className="summary-row"><span>Date</span><strong>June {selectedDay}, 2026</strong></div><div className="summary-row"><span>Guests</span><strong>{guests} people</strong></div><div className="summary-row"><span>Check-in / out</span><strong>{selectedPackage.id === 'overnight' ? '2:00 PM / 11:00 AM' : '9:00 AM / 6:00 PM'}</strong></div><div className="summary-divider" /><div className="summary-row"><span>Total amount</span><strong>{money(selectedPackage.price)}</strong></div><div className="summary-row"><span>Down payment · 30%</span><strong>{money(deposit)}</strong></div><div className="summary-total"><span>Remaining balance</span><strong>{money(remaining)}</strong></div><div className="summary-trust"><ShieldCheck size={16} /><span>Your information is kept private and only used to process this reservation.</span></div></div></aside>
      </div>
    </main>
  )
}

function FunctionalBookingPage({ onBack }: { onBack: () => void }) {
  const today = new Date()
  const [step, setStep] = useState(1)
  const [calendarMonth, setCalendarMonth] = useState(new Date(today.getFullYear(), today.getMonth(), 1))
  const [selectedDate, setSelectedDate] = useState(toDateKey(today))
  const [availability, setAvailability] = useState<Record<string, string>>({})
  const [availabilitySlots, setAvailabilitySlots] = useState<Record<string, CalendarSlots>>({})
  const [availabilityPricing, setAvailabilityPricing] = useState<Record<string, { price: number; basePrice: number; promoActive: boolean; promoName: string; discountAmount: number }>>({})
  const [paymentSettings, setPaymentSettings] = useState<Record<string, string>>({})
  const [bookingPackages, setBookingPackages] = useState(packages)
  const [selectedPackageId, setSelectedPackageId] = useState(packages[1].id)
  const [showPackageDetails, setShowPackageDetails] = useState(false)
  const [paymentMethod, setPaymentMethod] = useState('GCash')
  const [paymentReference, setPaymentReference] = useState('')
  const [paymentAmount, setPaymentAmount] = useState('')
  const [paymentFile, setPaymentFile] = useState<File | null>(null)
  const [uploadedFile, setUploadedFile] = useState('')
  const [guests, setGuests] = useState(4)
  const [form, setForm] = useState({ name: '', email: '', phone: '', requests: '' })
  const [submitted, setSubmitted] = useState(false)
  const [bookingReference, setBookingReference] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const selectedPackage = bookingPackages.find((item) => item.id === selectedPackageId) ?? bookingPackages[0]
  const depositPercent = Number(paymentSettings.down_payment_percent || 30)
  const deposit = Math.round(selectedPackage.price * depositPercent / 100)
  const amountPaid = Number(paymentAmount || 0)
  const remaining = Math.max(0, selectedPackage.price - amountPaid)
  const calendarMonthPrefix = `${calendarMonth.getFullYear()}-${String(calendarMonth.getMonth() + 1).padStart(2, '0')}`
  const currentMonthPrefix = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`
  const monthLabel = new Intl.DateTimeFormat('en-PH', { month: 'long', year: 'numeric' }).format(calendarMonth)
  const cells = monthCells(calendarMonth)

  useEffect(() => {
    fetch(`/api/packages?date=${selectedDate}`)
      .then((response) => response.json())
      .then((payload) => {
        if (!Array.isArray(payload.packages)) return
        setBookingPackages(payload.packages.map((item: ApiPackage) => mergePackageData(item)))
      })
      .catch(() => {})
  }, [selectedDate])

  useEffect(() => {
    fetch('/api/public-settings')
      .then((response) => response.json())
      .then((payload) => setPaymentSettings(payload.settings || {}))
      .catch(() => {})
  }, [])

  useEffect(() => {
    const from = toDateKey(new Date(calendarMonth.getFullYear(), calendarMonth.getMonth(), 1))
    const to = toDateKey(new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 0))
    fetch(`/api/availability?from=${from}&to=${to}&package=${encodeURIComponent(selectedPackageId)}`)
      .then((response) => response.json())
      .then((payload) => {
        const next = Object.fromEntries((payload.availability || []).map((item: { date: string; status: string }) => [item.date, item.status])) as Record<string, string>
        setAvailability(next)
        const slots = Object.fromEntries((payload.availability || []).map((item: { date: string; slots?: CalendarSlots }) => [item.date, item.slots || { morning: 'available', night: 'available', overnight: 'available' }])) as Record<string, CalendarSlots>
        setAvailabilitySlots(slots)
        const pricing = Object.fromEntries((payload.availability || []).filter((item: { date: string; pricing?: { price: number; basePrice: number; promoActive: boolean; promoName: string; discountAmount: number } | null }) => item.pricing).map((item: { date: string; pricing: { price: number; basePrice: number; promoActive: boolean; promoName: string; discountAmount: number } }) => [item.date, item.pricing])) as Record<string, { price: number; basePrice: number; promoActive: boolean; promoName: string; discountAmount: number }>
        setAvailabilityPricing(pricing)
        const firstAvailable = payload.availability?.find((item: { date: string; status: string }) => item.status === 'available')
        setSelectedDate((current) => next[current] === 'available' ? current : firstAvailable?.date || current)
      })
      .catch(() => setError('Availability is temporarily unavailable. Please refresh and try again.'))
  }, [calendarMonthPrefix, selectedPackageId])

  const dateStatus = (date: Date) => {
    const key = toDateKey(date)
    return availability[key] || (key < toDateKey(today) ? 'past' : 'available')
  }

  const slotStatusFor = (date: Date): CalendarSlots => availabilitySlots[toDateKey(date)] || { morning: 'available', night: 'available', overnight: 'available' }

  const submitBooking = async () => {
    setError('')
    setSubmitting(true)
    try {
      const payload = new FormData()
      payload.append('fullName', form.name)
      payload.append('email', form.email)
      payload.append('mobile', form.phone)
      payload.append('packageSlug', selectedPackage.id)
      payload.append('reservationDate', selectedDate)
      payload.append('guestCount', String(guests))
      payload.append('checkInTime', selectedPackage.checkInTime)
      payload.append('checkOutTime', selectedPackage.checkOutTime)
      payload.append('specialRequests', form.requests)
      payload.append('paymentMethod', paymentMethod)
      payload.append('paymentReference', paymentReference)
      payload.append('paymentAmount', paymentAmount || '0')
      if (paymentFile) payload.append('proof', paymentFile)
      const response = await fetch('/api/bookings', { method: 'POST', body: payload })
      const result = await response.json()
      if (!response.ok) throw new Error(result.message || 'Unable to submit your reservation.')
      setBookingReference(result.booking.reference)
      setSubmitted(true)
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Unable to submit your reservation.')
    } finally {
      setSubmitting(false)
    }
  }

  if (submitted) return <main className="booking-page page-container booking-success"><div className="success-card reveal is-visible"><div className="success-icon"><Check size={24} /></div><p className="eyebrow">Request received</p><h1>Your escape is<br /><em>on its way.</em></h1><p>Thanks, {form.name || 'guest'}. Your reservation request has been created as <strong>{bookingReference}</strong>. An authorized resort administrator will review your payment proof before the booking is confirmed.</p><div className="success-details"><span>Requested date <strong>{formatDisplayDate(selectedDate)}</strong></span><span>Package <strong>{selectedPackage.name}</strong></span><span>Payment status <strong>{paymentFile || paymentReference ? 'Awaiting verification' : 'Pending payment'}</strong></span></div><button className="button-dark" onClick={onBack}>Return to Romes Villa <ArrowRight size={16} /></button><small>Keep your booking reference and email address for the guest booking tracker.</small></div></main>

  return <main className="booking-page page-container">
    <div className="booking-head reveal"><button className="back-link" onClick={onBack}><ArrowLeft size={16} /> Back to Romes Villa</button><p className="eyebrow">A considered booking journey</p><h1>Plan your<br /><em>escape.</em></h1><p>Choose your date, your pace, and the people you want to bring along.</p></div>
    <div className="booking-layout">
      <div className="booking-main">
        <div className="booking-schedule-strip"><Clock3 size={15} /><span>Selected package schedule</span><strong>{selectedPackage.name} · {selectedPackage.checkInTime}–{selectedPackage.checkOutTime}</strong></div>
        <div className="stepper">{['Date', 'Package', 'Details', 'Review', 'Payment'].map((label, index) => <button key={label} className={step === index + 1 ? 'is-active' : step > index + 1 ? 'is-complete' : ''} onClick={() => step > index + 1 && setStep(index + 1)}><span>{step > index + 1 ? <Check size={13} /> : `0${index + 1}`}</span>{label}</button>)}</div>
        {step === 1 && <section className="booking-panel reveal is-visible"><div className="panel-heading"><div><p className="eyebrow">Step 01</p><h2>Find your date</h2></div><span className="panel-status"><i className="status-dot available-dot" /> Live availability</span></div><div className="calendar-head"><button disabled={calendarMonthPrefix === currentMonthPrefix} onClick={() => setCalendarMonth(new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() - 1, 1))}><ArrowLeft size={16} /></button><strong>{monthLabel}</strong><button onClick={() => setCalendarMonth(new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 1))}><ArrowRight size={16} /></button></div><div className="calendar-weekdays">{['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => <span key={day}>{day}</span>)}</div><div className="calendar-grid">{cells.map((date, index) => date ? (() => { const key = toDateKey(date); const status = dateStatus(date); const slots = slotStatusFor(date); const pricing = availabilityPricing[key]; return <button key={key} disabled={status !== 'available'} className={`calendar-day ${status} ${selectedDate === key ? 'selected' : ''}`} onClick={() => setSelectedDate(key)} title={`Morning: ${slots.morning} · Night: ${slots.night} · Overnight: ${slots.overnight}`}><span>{date.getDate()}</span>{pricing?.promoActive && <small className="calendar-promo-mark">%</small>}<i className={`calendar-slot morning-slot ${slots.morning}`} /><i className={`calendar-slot night-slot ${slots.night}`} /><i className={`calendar-slot overnight-slot ${slots.overnight}`} /></button> })() : <span className="calendar-day-empty" key={`empty-${index}`} />)}</div><div className="calendar-legend calendar-slot-legend"><span><i className="calendar-slot morning-slot available" /> Morning</span><span><i className="calendar-slot night-slot available" /> Night</span><span><i className="calendar-slot overnight-slot available" /> Overnight</span><span><i className="status-dot hold-dot" /> Pending hold</span><span><i className="status-dot unavailable-dot" /> Unavailable</span></div><div className="panel-note"><ShieldCheck size={17} /><p>Morning, night, and overnight windows are shown separately. Yellow marks morning, green marks night, and red marks overnight; dimmed segments are held or unavailable.</p></div>{error && <p className="booking-api-error">{error}</p>}<button className="button-dark panel-next" disabled={!selectedDate} onClick={() => setStep(2)}>Continue to packages <ArrowRight size={16} /></button></section>}
        {step === 2 && <section className="booking-panel reveal is-visible">
          <div className="panel-heading"><div><p className="eyebrow">Step 02</p><h2>Choose your pace</h2></div><span className="panel-status">{formatDisplayDate(selectedDate)}</span></div>
          <div className="booking-package-list">{bookingPackages.map((item) => <button className={`booking-package ${selectedPackageId === item.id ? 'selected' : ''}`} key={item.id} onClick={() => { setSelectedPackageId(item.id); setGuests((current) => Math.min(current, item.capacity)); setShowPackageDetails(true) }}><img className="resort-photo" src={item.image} alt="" /><span className="booking-package-copy"><small>{item.descriptor}</small><strong>{item.name}</strong><span>{item.unit} · {item.priceLabel || 'Starting price'} {item.promo?.active && <del>{money(item.basePrice)}</del>} <b>{money(item.price)}</b></span>{item.promo?.active && <em className="booking-promo-line">{item.promo.name || 'Limited-time promo'} · save {money(item.promo.discountAmount)}</em>}</span><span className="radio-check">{selectedPackageId === item.id && <Check size={14} />}</span></button>)}</div>
          {showPackageDetails && <div className="booking-package-details reveal is-visible" aria-live="polite">
            <div className="booking-package-details-heading"><div><p className="eyebrow">Package details</p><h3>{selectedPackage.name}</h3><p>{selectedPackage.descriptor}</p></div><div className="booking-package-detail-price"><span>{selectedPackage.priceLabel || 'Current price'}</span><strong>{money(selectedPackage.price)}</strong>{selectedPackage.promo?.active && <del>{money(selectedPackage.basePrice)}</del>}</div></div>
            <div className="booking-package-detail-meta"><div><span>Capacity</span><strong>Up to {selectedPackage.capacity} pax</strong></div><div><span>Schedule</span><strong>{selectedPackage.checkInTime} – {selectedPackage.checkOutTime}</strong></div></div>
            <div className="booking-package-inclusions"><span className="booking-package-detail-label">Included in this package</span><ul>{selectedPackage.inclusions.map((inclusion) => <li key={inclusion}><Check size={13} />{inclusion}</li>)}</ul></div>
            {selectedPackage.promo?.active && <p className="booking-package-promo-detail"><Sparkles size={14} />{selectedPackage.promo.name || 'Limited-time promo'} · save {money(selectedPackage.promo.discountAmount)}</p>}
          </div>}
          <div className="booking-actions"><button className="button-quiet" onClick={() => setStep(1)}><ArrowLeft size={16} /> Back</button><button className="button-dark" onClick={() => setStep(3)}>Continue to details <ArrowRight size={16} /></button></div>
        </section>}
        {step === 3 && <section className="booking-panel reveal is-visible"><div className="panel-heading"><div><p className="eyebrow">Step 03</p><h2>Tell us about you</h2></div><span className="panel-status">Private & secure</span></div><form className="guest-form" onSubmit={(event) => { event.preventDefault(); if (form.name.trim() && form.email.includes('@') && form.phone.trim()) setStep(4) }}><label>Full name<input required value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="Your full name" /></label><div className="form-row"><label>Email address<input type="email" required value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} placeholder="you@email.com" /></label><label>Mobile number<input required value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} placeholder="+63 900 000 0000" /></label></div><div className="guest-count-field"><div><span>Number of guests</span><small>Up to {selectedPackage.capacity} pax</small></div><div className="guest-stepper"><button type="button" onClick={() => setGuests(Math.max(1, guests - 1))}><Minus size={15} /></button><strong>{guests}</strong><button type="button" onClick={() => setGuests(Math.min(selectedPackage.capacity, guests + 1))}><Plus size={15} /></button></div></div><label>Special requests <textarea value={form.requests} onChange={(event) => setForm({ ...form, requests: event.target.value })} placeholder="Tell us anything that would make the stay feel more like yours..." rows={4} /></label><label className="checkbox-label"><input type="checkbox" required /><span>I agree to the booking policies and understand this request is subject to payment verification.</span></label><div className="booking-actions"><button type="button" className="button-quiet" onClick={() => setStep(2)}><ArrowLeft size={16} /> Back</button><button type="submit" className="button-dark">Review request <ArrowRight size={16} /></button></div></form></section>}
        {step === 4 && <section className="booking-panel reveal is-visible"><div className="panel-heading"><div><p className="eyebrow">Step 04</p><h2>Review your request</h2></div><span className="panel-status"><ShieldCheck size={15} /> Nothing is confirmed yet</span></div><div className="review-list"><div><span>Date</span><strong>{formatDisplayDate(selectedDate)}</strong><button onClick={() => setStep(1)}>Edit</button></div><div><span>Package</span><strong>{selectedPackage.name}</strong><button onClick={() => setStep(2)}>Edit</button></div><div><span>Guest</span><strong>{form.name} · {guests} guests</strong><button onClick={() => setStep(3)}>Edit</button></div><div><span>Contact</span><strong>{form.email}</strong><button onClick={() => setStep(3)}>Edit</button></div></div><div className="review-policy"><Check size={15} /><span>Required down payment: {money(deposit)} ({depositPercent}%). Payment proof is reviewed manually by an authorized administrator.</span></div><div className="booking-actions"><button className="button-quiet" onClick={() => setStep(3)}><ArrowLeft size={16} /> Back</button><button className="button-dark" onClick={() => setStep(5)}>Continue to payment <ArrowRight size={16} /></button></div></section>}
        {step === 5 && <section className="booking-panel reveal is-visible"><div className="panel-heading"><div><p className="eyebrow">Step 05</p><h2>Submit payment proof</h2></div><span className="panel-status"><ShieldCheck size={15} /> Manual verification</span></div><div className="payment-methods">{['GCash', 'Maya', 'Bank transfer'].map((method) => <button type="button" key={method} className={paymentMethod === method ? 'selected' : ''} onClick={() => setPaymentMethod(method)}><span className="payment-method-icon">{method === 'GCash' ? 'G' : method === 'Maya' ? 'M' : 'B'}</span>{method}<i>{paymentMethod === method && <Check size={13} />}</i></button>)}</div><div className="payment-instructions"><div className="qr-placeholder">{paymentMethod === 'GCash' && paymentSettings.gcash_qr_url ? <img src={paymentSettings.gcash_qr_url} alt="GCash payment QR" /> : paymentMethod === 'Maya' && paymentSettings.maya_qr_url ? <img src={paymentSettings.maya_qr_url} alt="Maya payment QR" /> : paymentMethod === 'Bank transfer' && paymentSettings.bank_qr_url ? <img src={paymentSettings.bank_qr_url} alt="Bank payment QR" /> : <div className="qr-inner"><span>QR</span><small>Configured by admin</small></div>}</div><div><p className="eyebrow">{paymentMethod} instructions</p><p>{paymentMethod === 'Bank transfer' && paymentSettings.bank_account ? paymentSettings.bank_account : 'Scan the configured resort QR code using your banking app, then upload your proof below. Your booking remains pending until staff verification.'}</p><span className="payment-amount">Suggested down payment <strong>{money(deposit)}</strong></span></div></div><div className="payment-fields"><label>Payment reference number<input value={paymentReference} onChange={(event) => setPaymentReference(event.target.value)} placeholder="Enter reference number" /></label><label>Amount paid<input type="number" min="0" value={paymentAmount} onChange={(event) => setPaymentAmount(event.target.value)} placeholder="₱ 0.00" /></label></div><label className="upload-zone"><Upload size={19} /><span>{uploadedFile || 'Upload payment screenshot'}</span><small>PNG, JPG or PDF · max 5 MB</small><input type="file" accept="image/png,image/jpeg,application/pdf" onChange={(event) => { const file = event.target.files?.[0] || null; setPaymentFile(file); setUploadedFile(file?.name || '') }} /></label>{error && <p className="booking-api-error">{error}</p>}<div className="booking-actions"><button className="button-quiet" onClick={() => setStep(4)}><ArrowLeft size={16} /> Back</button><button className="button-dark" onClick={() => { if (!paymentFile || !paymentReference.trim() || Number(paymentAmount) <= 0) { setError('Upload your payment screenshot and enter the payment reference and amount before submitting.'); return } submitBooking() }} disabled={submitting}>{submitting ? 'Submitting…' : 'Send reservation request'} <ArrowRight size={16} /></button></div><p className="payment-disclaimer"><ShieldCheck size={14} /> Uploading proof does not automatically confirm your booking.</p></section>}
      </div>
      <aside className="booking-summary-card"><div className="summary-image"><img className="resort-photo" src={selectedPackage.image} alt={selectedPackage.name} /><span>Live request</span></div><div className="summary-body"><p className="eyebrow">Your request</p><h3>{selectedPackage.name}</h3><div className="summary-row"><span>Date</span><strong>{formatDisplayDate(selectedDate)}</strong></div><div className="summary-row"><span>Guests</span><strong>{guests} people</strong></div><div className="summary-row"><span>Check-in / out</span><strong>{selectedPackage.id === 'overnight' ? '2:00 PM / 11:00 AM' : '9:00 AM / 6:00 PM'}</strong></div><div className="summary-divider" />{selectedPackage.promo?.active && <div className="summary-row summary-promo"><span>Promo savings</span><strong>-{money(selectedPackage.promo.discountAmount)}</strong></div>}<div className="summary-row"><span>Total amount</span><strong>{money(selectedPackage.price)}</strong></div><div className="summary-row"><span>Required down payment · {depositPercent}%</span><strong>{money(deposit)}</strong></div><div className="summary-total"><span>Balance after actual payment</span><strong>{money(remaining)}</strong></div><p className="summary-payment-note">The down payment is shown as a requirement only. It is not deducted until you enter a payment amount and the resort verifies it.</p><div className="summary-trust"><ShieldCheck size={16} /><span>Your information is private and only used to process this reservation.</span></div></div></aside>
    </div>
  </main>
}

export default App
