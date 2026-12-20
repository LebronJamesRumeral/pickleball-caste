'use client'

import Link from 'next/link'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { ArrowLeft, ArrowRight, Check, ChevronUp, LoaderCircle, LogIn, LogOut, MapPin } from 'lucide-react'
import { BrandLink } from '@/components/landing/site'
import { useBookingWizard } from './use-booking-wizard'
import { ServiceStep } from './service-step'
import { DateCourtStep } from './date-court-step'
import { DetailsStep } from './details-step'
import { PaymentStep } from './payment-step'
import { SuccessStep } from './success-step'
import { LoginDialog } from './login-dialog'
import { OrderSummary } from './order-summary'
import { priceLabel } from './booking-utils'
import { BookingSheetHandle } from './booking-sheet-handle'

const STEPS = ['Service', 'Date & court', 'Your details', 'Payment']
const STEP_NAMES = ['Service', 'Date & court', 'Your details', 'Payment']

export function LiveBookingWizard() {
  const wizard = useBookingWizard()
  const { supabase, account, loginOpen, setLoginOpen, setLoginError, setLoginNotice, signOut, step, setStep, loading, selectedService, selectedUnitPrice, durationHours, bookingRateLoading, bookingRate, selectedHour, proofFile, submitting, statusToken, error } = wizard
  const [accountMenuOpen, setAccountMenuOpen] = useState(false)
  const [summaryOpen, setSummaryOpen] = useState(false)
  const [keyboardInset, setKeyboardInset] = useState(0)
  const loginTriggerRef = useRef<HTMLElement | null>(null)
  const summaryTriggerRef = useRef<HTMLButtonElement | null>(null)
  const summaryPanelRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    if (!summaryOpen) return
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const summaryTrigger = summaryTriggerRef.current
    const panel = summaryPanelRef.current
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const focusables = () => panel?.querySelectorAll<HTMLElement>('button:not(:disabled),a[href]') ?? []
    focusables()[0]?.focus()
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setSummaryOpen(false)
        return
      }
      if (event.key !== 'Tab') return
      const items = Array.from(focusables())
      if (!items.length) return
      const first = items[0]
      const last = items[items.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      document.body.style.overflow = previousOverflow
      const returnTarget = summaryTrigger ?? previousFocus
      window.requestAnimationFrame(() => returnTarget?.focus())
    }
  }, [summaryOpen])

  useEffect(() => {
    const viewport = window.visualViewport
    if (!viewport) return
    const updateInset = () => setKeyboardInset(Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop))
    updateInset()
    viewport.addEventListener('resize', updateInset)
    viewport.addEventListener('scroll', updateInset)
    window.addEventListener('resize', updateInset)
    return () => {
      viewport.removeEventListener('resize', updateInset)
      viewport.removeEventListener('scroll', updateInset)
      window.removeEventListener('resize', updateInset)
    }
  }, [])

  if (!supabase) {
    return <main className="booking-shell"><div className="booking-page"><section className="success-card"><div className="section-kicker">SETUP REQUIRED</div><h2>Connect <em>Supabase.</em></h2><p>Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY to your .env.local file, then restart the app.</p></section></div></main>
  }

  const openLogin = (trigger?: HTMLElement | null) => {
    loginTriggerRef.current = trigger ?? loginTriggerRef.current
    setLoginOpen(true)
    setLoginError('')
    setLoginNotice('')
  }
  const total = selectedService ? priceLabel((selectedUnitPrice ?? 0) * durationHours) : '—'
  const actionLabel = step === 1 ? 'Choose a date'
    : step === 2 ? 'Your details'
      : step === 3 ? 'Continue to payment'
        : 'Submit payment proof'
  const actionDisabled = step === 1
    ? !selectedService || bookingRateLoading || !bookingRate?.is_authorized
    : step === 2
      ? selectedHour === null || (!wizard.realtimeConnected && wizard.availabilityLoading)
      : step === 4
        ? !proofFile || submitting
        : submitting

  const advance = () => {
    if (step === 1) setStep(2)
    else if (step === 2) setStep(3)
    else if (step === 3) {
      const form = document.getElementById('booking-details-form')
      if (form instanceof HTMLFormElement) form.requestSubmit()
    }
    else if (step === 4) void wizard.submitPaymentProof()
  }
  const goBack = () => {
    if (step > 1 && step <= 4) setStep(step - 1)
  }

  return (
    <main className={`booking-shell live-booking-page ${step === 4 ? 'payment-flow-shell' : ''}`} style={{ '--booking-keyboard-inset': `${keyboardInset}px` } as CSSProperties}>
      <header className="booking-topbar">
        <div className="booking-topbar-inner">
          <BrandLink />
          <div className="booking-topbar-meta"><span className="booking-live"><i /> Court reservation</span><small><MapPin aria-hidden="true" /> Castillejos, Zambales <b>·</b> Open 6 AM–12 MN</small></div>
          <div className="booking-account-controls">
            {account ? (
              <>
                <span className="booking-user-name">{account.name}<small className="booking-role-badge">{account.role_name}</small></span>
                <button type="button" className="button button-outline booking-logout-desktop" onClick={() => void signOut()}><LogOut aria-hidden="true" /> Log out</button>
                <button type="button" className="booking-account-chip" aria-expanded={accountMenuOpen} aria-controls="booking-account-menu" onClick={() => setAccountMenuOpen((open) => !open)}><span className="booking-account-chip-name">{account.name}</span><small>{account.role_name}</small></button>
                {accountMenuOpen && <div className="booking-account-menu" id="booking-account-menu"><span>{account.name}<small>{account.role_name}</small></span><button type="button" onClick={() => void signOut()}><LogOut aria-hidden="true" /> Log out</button></div>}
              </>
            ) : (
              <button type="button" className="button button-outline booking-login-trigger" ref={(node) => { if (node) loginTriggerRef.current = node }} onClick={(event) => openLogin(event.currentTarget)}><LogIn aria-hidden="true" /> Log in</button>
            )}
          </div>
        </div>
      </header>

      <LoginDialog wizard={wizard} triggerRef={loginTriggerRef} />
      {step <= 4 && <div className="booking-mobile-progress">
        <button type="button" className="booking-mobile-back" onClick={goBack} disabled={step === 1} aria-label={step === 1 ? 'First step' : 'Go to previous step'}><ArrowLeft aria-hidden="true" /></button>
        <div className="booking-mobile-progress-content">
          <div className="booking-mobile-progress-label">Step {step} of 4 · {STEP_NAMES[step - 1]}</div>
          <div className="booking-mobile-progress-track" role="progressbar" aria-label="Booking progress" aria-valuemin={1} aria-valuemax={4} aria-valuenow={step}><span style={{ width: `${step * 25}%` }} /></div>
        </div>
      </div>}

      <div className="booking-page">
        <div className="booking-header">
          <Link className="back-link" href="/"><ArrowLeft aria-hidden="true" /> Back to RALLY 7</Link>
          <div className="section-kicker">YOUR NEXT GAME STARTS HERE</div>
          <h1>Book your <em>court.</em></h1>
          <p>Pick your play, choose a time, and we&apos;ll see you out there.</p>
        </div>
        {step <= 4 && <nav className="stepper-desktop" aria-label="Booking steps">{STEPS.map((label, index) => <button type="button" key={label} className={`step-item ${step === index + 1 ? 'active' : ''} ${step > index + 1 ? 'complete' : ''}`} onClick={() => step > index + 1 && setStep(index + 1)} disabled={step <= index + 1} aria-current={step === index + 1 ? 'step' : undefined}><span>{step > index + 1 ? <Check aria-hidden="true" /> : index + 1}</span><b>{label}</b></button>)}</nav>}
        {step <= 4 ? (
          <div className={`wizard-layout ${step === 4 ? 'payment-wizard-layout' : ''}`}>
            <section className={`wizard-main ${step === 4 ? 'payment-wizard-main' : ''}`} aria-live={step === 2 ? 'off' : 'polite'} key={step}>
              {step === 1 && <ServiceStep wizard={wizard} loading={loading} onLogin={() => openLogin(document.activeElement instanceof HTMLElement ? document.activeElement : null)} />}
              {step === 2 && <DateCourtStep wizard={wizard} />}
              {step === 3 && <DetailsStep wizard={wizard} />}
              {step === 4 && <PaymentStep wizard={wizard} />}
            </section>
            <aside className={`order-summary ${step === 4 ? 'payment-order-summary' : ''}`}><OrderSummary wizard={wizard} /></aside>
          </div>
        ) : <SuccessStep wizard={wizard} />}
      </div>

      {step <= 4 && <div className="booking-mobile-action-bar">
        <button ref={summaryTriggerRef} type="button" className="booking-mobile-total" onClick={() => setSummaryOpen(true)} aria-label={`View booking summary, total ${total}`} aria-haspopup="dialog"><span className="booking-mobile-total-label">Total <ChevronUp aria-hidden="true" /></span><strong>{total}</strong></button>
        <button type="button" className="button button-primary booking-mobile-next" disabled={actionDisabled} onClick={advance}>{submitting ? <><LoaderCircle className="booking-action-spinner" aria-hidden="true" /> Submitting…</> : <>{actionLabel}<ArrowRight aria-hidden="true" /></>}</button>
      </div>}
      {summaryOpen && <div className="booking-summary-backdrop" role="presentation" onMouseDown={(event) => {
        if (event.target === event.currentTarget) setSummaryOpen(false)
      }}>
        <section ref={summaryPanelRef} className="booking-summary-sheet" role="dialog" aria-modal="true" aria-labelledby="booking-summary-title" tabIndex={-1}>
          <BookingSheetHandle onDismiss={() => setSummaryOpen(false)} />
          <div className="booking-summary-sheet-heading"><h2 id="booking-summary-title">Booking summary</h2><button type="button" className="modal-close" aria-label="Close booking summary" onClick={() => setSummaryOpen(false)}>×</button></div>
          <OrderSummary wizard={wizard} />
        </section>
      </div>}
      <footer className="booking-footer"><BrandLink /><span><MapPin aria-hidden="true" /> Castillejos, Zambales · Open daily 6 AM–12 MN</span></footer>
    </main>
  )
}
