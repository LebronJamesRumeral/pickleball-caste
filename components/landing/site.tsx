'use client'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useId, useRef, useState } from 'react'
import { ArrowDown, ArrowRight, ArrowUpRight, Check, ChevronLeft, ChevronRight, Clock3, Grid2X2, MapPin, Menu, Moon, QrCode, Sparkles, Table2, X } from 'lucide-react'
import { business } from '@/lib/mock-data'
import { getSupabaseClient } from '@/lib/supabase'
import { PickleballLoader } from '@/components/ui/pickleball-loader'

const SOCIAL_LINKS = {
  // TODO: Add the official Instagram URL when it is available.
  instagram: '',
  // TODO: Add the official Facebook URL when it is available.
  facebook: '',
}

export function RallyMark() {
  const instanceId = useId().replace(/:/g, '')
  const gradientId = `rally-gradient-${instanceId}`
  const glowId = `rally-glow-${instanceId}`

  return (
    <span className="brand-mark" aria-hidden="true">
      <svg viewBox="0 0 52 52" role="presentation">
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
            <stop stopColor="var(--brand-pink)" />
            <stop offset="1" stopColor="var(--brand-violet)" />
          </linearGradient>
          <filter id={glowId} x="-80%" y="-80%" width="260%" height="260%">
            <feGaussianBlur stdDeviation="2.5" result="blur" />
            <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
          </filter>
        </defs>
        <g fill="none" stroke={`url(#${gradientId})`} strokeWidth="3.2" strokeLinecap="round" filter={`url(#${glowId})`}>
          <path d="M10 12c-4 4-4 10 0 14s10 4 14 0L10 12Z" />
          <path d="m12 27 13 14" />
          <path d="M42 12c4 4 4 10 0 14s-10 4-14 0l14-14Z" />
          <path d="M40 27 27 41" />
        </g>
        <circle cx="26" cy="19" r="8" fill={`url(#${gradientId})`} filter={`url(#${glowId})`} />
        <g fill="var(--brand-background)">
          <circle cx="23" cy="17" r="1.1" />
          <circle cx="29" cy="17" r="1.1" />
          <circle cx="26" cy="22" r="1.1" />
        </g>
      </svg>
    </span>
  )
}

export function BrandLink({ admin = false }: { admin?: boolean }) {
  return (
    <Link href="/" className="brand" aria-label="RALLY 7 Castillejos home">
      <RallyMark />
      <span className="brand-copy">
        <strong>RALLY <span className="brand-ball" aria-hidden="true"><i /><i /><i /></span> 7</strong>
        <small>{admin ? 'COURT ADMINISTRATION' : 'Castillejos, Zambales · Pickleball Court'}</small>
      </span>
    </Link>
  )
}

export function SiteNav() {
  const pathname = usePathname()
  const [open, setOpen] = useState(false)
  const [scrolled, setScrolled] = useState(false)
  const [activeSection, setActiveSection] = useState('')

  useEffect(() => {
    const sectionIds = ['courts', 'pricing', 'how-it-works', 'contact']
    const updateScrollState = () => {
      setScrolled(window.scrollY > 8)
      const navHeight = document.querySelector('.site-nav')?.getBoundingClientRect().height ?? 76
      const activationPoint = window.scrollY + navHeight + 48
      const active = sectionIds.reduce((current, id) => {
        const section = document.getElementById(id)
        return section && section.offsetTop <= activationPoint ? id : current
      }, '')
      setActiveSection(active)
    }
    const closeOnHashChange = () => setOpen(false)
    updateScrollState()
    window.addEventListener('scroll', updateScrollState, { passive: true })
    window.addEventListener('hashchange', closeOnHashChange)
    window.addEventListener('popstate', closeOnHashChange)
    return () => {
      window.removeEventListener('scroll', updateScrollState)
      window.removeEventListener('hashchange', closeOnHashChange)
      window.removeEventListener('popstate', closeOnHashChange)
    }
  }, [])

  useEffect(() => setOpen(false), [pathname])

  useEffect(() => {
    if (!open) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [open])

  return (
    <header className={`site-nav ${scrolled ? 'is-scrolled' : ''}`}>
      <div className="nav-inner">
        <BrandLink />
        <button
          type="button"
          className="menu-toggle"
          onClick={() => setOpen((value) => !value)}
          aria-label={open ? 'Close navigation' : 'Open navigation'}
          aria-expanded={open}
          aria-controls="primary-navigation"
        >
          {open ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
        </button>
        <nav id="primary-navigation" className={`nav-links ${open ? 'is-open' : ''}`} aria-label="Main navigation">
          <Link href="/#courts" className={activeSection === 'courts' ? 'is-active' : ''} aria-current={activeSection === 'courts' ? 'location' : undefined} onClick={() => setOpen(false)}>The courts</Link>
          <Link href="/#pricing" className={activeSection === 'pricing' ? 'is-active' : ''} aria-current={activeSection === 'pricing' ? 'location' : undefined} onClick={() => setOpen(false)}>Pricing</Link>
          <Link href="/#how-it-works" className={activeSection === 'how-it-works' ? 'is-active' : ''} aria-current={activeSection === 'how-it-works' ? 'location' : undefined} onClick={() => setOpen(false)}>How it works</Link>
          <Link href="/#contact" className={activeSection === 'contact' ? 'is-active' : ''} aria-current={activeSection === 'contact' ? 'location' : undefined} onClick={() => setOpen(false)}>Find us</Link>
          <Link className="button button-primary nav-cta" href="/book" onClick={() => setOpen(false)}>Book a court <ArrowUpRight size={16} aria-hidden="true" /></Link>
        </nav>
      </div>
    </header>
  )
}

function Hero() {
  return (
    <section className="hero" aria-labelledby="landing-title">
      <div className="hero-image" role="img" aria-label="Lit pickleball courts at night in Castillejos" />
      <div className="hero-content">
        <div className="eyebrow"><span aria-hidden="true" /> YOUR NEW FAVORITE RALLY SPOT</div>
        <h1 id="landing-title">Serve.<br /><em>Rally.</em><br />Repeat.</h1>
        <p className="hero-subheading">Seven courts. Open daily until midnight.</p>
        <p className="hero-description">Good games, great people, and a court with your name on it. Find your rhythm in Castillejos.</p>
        <div className="hero-actions">
          <Link href="/book" className="button button-primary button-large">Book a court <ArrowRight size={18} aria-hidden="true" /></Link>
          <a className="text-link" href="#courts">Explore the courts <ArrowDown size={16} aria-hidden="true" /></a>
        </div>
        <div className="hero-trust" aria-label="Venue highlights">
          <span><Grid2X2 aria-hidden="true" /> 7 courts</span>
          <span><Moon aria-hidden="true" /> Open until midnight</span>
          <span><Table2 aria-hidden="true" /> Paddle rental</span>
        </div>
      </div>
    </section>
  )
}

function QuickFacts() {
  return (
    <section className="stats-strip" aria-label="Club details" data-reveal>
      <article><span className="fact-icon fact-number" aria-hidden="true">7</span><span><strong>Seven courts</strong><small>Pickleball, your way</small></span></article>
      <article><span className="fact-icon"><Clock3 aria-hidden="true" /></span><span><strong>Open daily</strong><small>6 AM to 12 MN</small></span></article>
      <article><span className="fact-icon"><Table2 aria-hidden="true" /></span><span><strong>Paddle rental</strong><small>Available on site</small></span></article>
      <article><span className="fact-icon"><QrCode aria-hidden="true" /></span><span><strong>Pay by QR</strong><small>Upload proof for confirmation</small></span></article>
    </section>
  )
}

function CourtsSection() {
  const [activeCourt, setActiveCourt] = useState(0)
  const courts = Array.from({ length: 7 }, (_, index) => ({
    name: `Court ${String(index + 1).padStart(2, '0')}`,
    image: '/courts/hero.png',
  }))
  const currentCourt = courts[activeCourt]
  const showCourt = (index: number) => setActiveCourt((index + courts.length) % courts.length)

  return (
    <section id="courts" className="section court-intro" data-reveal>
      <div className="section-kicker">CASTILLEJOS, ZAMBALES</div>
      <div className="split-heading">
        <h2>Seven courts.<br />Room for <em>one more rally.</em></h2>
        <p>Pickleball under the lights, court time for your crew, and a welcoming spot to play from first serve to late night.</p>
      </div>
      <div className="court-feature">
        <div
          className="court-photo"
          role="group"
          aria-roledescription="carousel"
          aria-label="RALLY 7 courts"
          style={{ backgroundImage: `linear-gradient(0deg,rgba(var(--brand-background-rgb),.88),transparent 62%),url("${currentCourt.image}")` }}
        >
          <div className="court-photo-label" aria-live="polite">
            <span>{String(activeCourt + 1).padStart(2, '0')} / THE COURTS</span><b>{currentCourt.name} · Find your flow.</b>
          </div>
          <div className="court-carousel-controls">
            <button type="button" className="court-carousel-arrow" aria-label="Previous court" onClick={() => showCourt(activeCourt - 1)}><ChevronLeft aria-hidden="true" /></button>
            <div className="court-carousel-dots" role="group" aria-label="Choose a court">
              {courts.map((court, index) => (
                <button
                  type="button"
                  key={court.name}
                  className={index === activeCourt ? 'is-active' : ''}
                  aria-label={`Show ${court.name}`}
                  aria-pressed={index === activeCourt}
                  onClick={() => showCourt(index)}
                />
              ))}
            </div>
            <button type="button" className="court-carousel-arrow" aria-label="Next court" onClick={() => showCourt(activeCourt + 1)}><ChevronRight aria-hidden="true" /></button>
          </div>
        </div>
        <div className="court-details">
          <span className="mini-label">{business.racketPlayName.toUpperCase()} · COURTS</span>
          <h3>All the space<br />to play your way.</h3>
          <p>Seven courts, paddle rentals, and enough room for the friendly rivalries that make a great game.</p>
          <div className="court-highlights" aria-label="Court highlights">
            <span><Grid2X2 aria-hidden="true" /> Seven courts</span>
            <span><Moon aria-hidden="true" /> Night play lights</span>
            <span><Table2 aria-hidden="true" /> Paddle rental</span>
          </div>
          <Link href="/book" className="text-link">Explore the courts <ArrowRight size={16} aria-hidden="true" /></Link>
          <div className="court-detail-foot"><span><MapPin aria-hidden="true" /> {business.address}</span><span><Clock3 aria-hidden="true" /> {business.hours}</span></div>
        </div>
      </div>
    </section>
  )
}
type PublicPricing = { id: string; name: string; description: string; price: number; sort_order: number }
function PricingSection(){
  const supabase=getSupabaseClient()
  const [services,setServices]=useState<PublicPricing[]>([])
  const [extras,setExtras]=useState<{paddle_rental_price:number;pickleballs_price:number}|null>(null)
  const [loading,setLoading]=useState(true)
  const [error,setError]=useState('')
  useEffect(()=>{
    if(!supabase){setError('Pricing is temporarily unavailable.');setLoading(false);return}
    let active=true
    const load=async()=>{
      const [serviceResult,settingsResult]=await Promise.all([
        supabase.from('services').select('id,name,description,price,sort_order').eq('is_active',true).order('sort_order').order('name'),
        supabase.from('pricing_settings').select('paddle_rental_price,pickleballs_price').eq('id',true).maybeSingle(),
      ])
      if(!active)return
      if(serviceResult.error||settingsResult.error){setError('Pricing is temporarily unavailable. Please try again later.')}
      else{
        setServices((serviceResult.data??[]) as PublicPricing[])
        setExtras(settingsResult.data as {paddle_rental_price:number;pickleballs_price:number}|null)
        setError('')
      }
      setLoading(false)
    }
    void load()
    const channel=supabase.channel('public-pricing')
      .on('postgres_changes',{event:'*',schema:'public',table:'services'},()=>{void load()})
      .on('postgres_changes',{event:'*',schema:'public',table:'pricing_settings'},()=>{void load()})
      .subscribe()
    return()=>{active=false;void supabase.removeChannel(channel)}
  },[supabase])
  const lowestPrice=Math.min(...services.map((item)=>Number(item.price)))
  return (
    <section id="pricing" className="section pricing-section" data-reveal>
      <div className="section-head">
        <div><div className="section-kicker">STRAIGHT-UP PRICING</div><h2>Pick your <em>play.</em></h2></div>
        <p>One easy hourly rate, plus extras if you need them. Everything else is just good company.</p>
      </div>
      {error && <p className="availability-warning" role="status">{error}</p>}
      {loading ? <PickleballLoader variant="section" message="Loading current pricing…" /> : services.length === 0 && !error ? (
        <div className="availability-state">Pricing is not configured yet.</div>
      ) : (
        <div className="price-grid">
          {services.map((item, index) => {
            const isLowestPrice = Number(item.price) === lowestPrice
            const formattedPrice = `₱${Number(item.price).toLocaleString('en-PH')}`
            return (
              <Link
                href="/book"
                aria-label={`Book ${item.name} at ${formattedPrice} per hour`}
                className={`price-card ${isLowestPrice ? 'price-low' : ''}`}
                key={item.id}
              >
                <div className="price-card-top">
                  <span className="price-index">{String(index + 1).padStart(2, '0')} / {String(services.length).padStart(2, '0')}</span>
                  {isLowestPrice && <span className="price-badge">LOWEST RATE</span>}
                </div>
                <h3>{item.name}</h3>
                <p>{item.description}</p>
                <div className="price-line"><strong>{formattedPrice}</strong><small>per hour</small></div>
                <span className="price-book">Book this rate <ArrowUpRight size={17} aria-hidden="true" /></span>
              </Link>
            )
          })}
        </div>
      )}
      {extras && (
        <div className="pricing-note" aria-label="Optional extras">
          <span>Paddle rental <strong>₱{Number(extras.paddle_rental_price).toLocaleString('en-PH')}</strong> each per hour</span>
          <span className="pricing-note-separator" aria-hidden="true" />
          <span>Pickleballs to keep <strong>₱{Number(extras.pickleballs_price).toLocaleString('en-PH')}</strong> each</span>
        </div>
      )}
    </section>
  )
}
function HowItWorks() {
  const rows = [
    { title: 'Choose a service', copy: 'Pick the rate that suits your group.' },
    { title: 'Set your session', copy: 'Choose your hours and add optional gear.' },
    { title: 'Pick date and court', copy: 'Choose an open date, time, and court.' },
    { title: 'Share details and pay', copy: 'Scan the QR, upload your payment proof, and wait for staff verification.' },
  ]

  return (
    <section id="how-it-works" className="section steps-section" data-reveal>
      <div className="section-kicker">NO FUSS. JUST FUN.</div>
      <div className="split-heading">
        <h2>Four steps.<br />Then <em>game on.</em></h2>
        <p>Your next match is just a few taps away. Bring a crew, or come meet one.</p>
      </div>
      <div className="steps-grid">
        {rows.map((row, index) => (
          <article key={row.title}>
            <span className="step-marker" aria-hidden="true">0{index + 1}</span>
            <div><h3>{row.title}</h3><p>{row.copy}</p></div>
            {index === rows.length - 1 ? <Check aria-hidden="true" /> : <ArrowDown aria-hidden="true" />}
          </article>
        ))}
      </div>
    </section>
  )
}

function BookingCallout() {
  return (
    <section className="cta-band" data-reveal>
      <div>
        <div className="section-kicker">YOUR COURT IS CALLING</div>
        <h2>Ready to <em>rally?</em></h2>
        <p>Pick your time. We&apos;ll take it from there.</p>
      </div>
      <Link href="/book" className="button button-primary button-large">Book a court <ArrowRight size={18} aria-hidden="true" /></Link>
    </section>
  )
}

function Footer() {
  // TODO: Add a developer credit when the approved credit text is provided.
  const socialLinks = [
    { label: 'Instagram', href: SOCIAL_LINKS.instagram },
    { label: 'Facebook', href: SOCIAL_LINKS.facebook },
  ].filter((social) => social.href.length > 0)

  return (
    <footer id="contact" className="footer" data-reveal>
      <div className="footer-grid">
        <div className="footer-brand">
          <BrandLink />
          <p>Good games happen here.<br />See you on court.</p>
        </div>
        <nav className="footer-links" aria-label="Footer navigation">
          <h2>Explore</h2>
          <Link href="/#courts">The courts</Link>
          <Link href="/#pricing">Pricing</Link>
          <Link href="/#how-it-works">How it works</Link>
          <Link href="/book">Book a court</Link>
        </nav>
        <div className="footer-contact">
          <h2>Find us</h2>
          <span><MapPin aria-hidden="true" /> {business.address}</span>
          <span><Clock3 aria-hidden="true" /> {business.hours}</span>
        </div>
        {socialLinks.length > 0 && (
          <nav className="footer-social" aria-label="Social links">
            <h2>Follow</h2>
            {socialLinks.map(({ label, href }) => (
              <a href={href} key={label} target="_blank" rel="noreferrer" aria-label={`RALLY 7 on ${label}`}>
                {label} <ArrowUpRight aria-hidden="true" />
              </a>
            ))}
          </nav>
        )}
      </div>
      <div className="footer-bottom">
        <span>© 2026 RALLY 7 · Castillejos, Zambales</span>
        <span>Rates are in Philippine pesos</span>
      </div>
    </footer>
  )
}

export function LandingPage() {
  const pageRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const page = pageRef.current
    if (!page || window.matchMedia('(prefers-reduced-motion: reduce)').matches || !('IntersectionObserver' in window)) return
    const revealItems = page.querySelectorAll<HTMLElement>('[data-reveal]')
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible')
          observer.unobserve(entry.target)
        }
      })
    }, { threshold: 0.12, rootMargin: '0px 0px -5% 0px' })
    page.classList.add('reveal-ready')
    revealItems.forEach((item) => observer.observe(item))
    return () => {
      observer.disconnect()
      page.classList.remove('reveal-ready')
    }
  }, [])

  return (
    <div className="landing-page" ref={pageRef}>
      <SiteNav />
      <main>
        <Hero />
        <QuickFacts />
        <CourtsSection />
        <PricingSection />
        <HowItWorks />
        <BookingCallout />
      </main>
      <Footer />
    </div>
  )
}
