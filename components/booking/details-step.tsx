'use client'

import { useEffect, useRef, type KeyboardEvent } from 'react'
import { ArrowLeft, ArrowRight, ChevronDown } from 'lucide-react'
import { PickleballLoader } from '@/components/ui/pickleball-loader'
import { useBookingWizard } from './use-booking-wizard'
import { isValidEmail, isValidPhilippineMobile, priceLabel, timeLabel } from './booking-utils'

type Wizard = ReturnType<typeof useBookingWizard>
const INPUT_IDS = ['booking-customer-name', 'booking-customer-email', 'booking-customer-phone', 'booking-customer-notes']

export function DetailsStep({ wizard }: { wizard: Wizard }) {
  const { customer, setCustomer, fieldErrors, setFieldErrors, submitBooking, error, submitting, setStep, selectedService, selectedUnitPrice, durationHours, courtPreference, availableCourtFor, selectedHour, dateLabel, selectedEnd } = wizard
  const formRef = useRef<HTMLFormElement>(null)

  useEffect(() => {
    const firstInvalid = INPUT_IDS.find((id) => {
      const key = id.replace('booking-customer-', '') as keyof typeof fieldErrors
      return Boolean(fieldErrors[key])
    })
    if (!firstInvalid) return
    const field = document.getElementById(firstInvalid)
    if (field instanceof HTMLElement) {
      field.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' })
      field.focus({ preventScroll: true })
    }
  }, [fieldErrors])

  const moveOnEnter = (event: KeyboardEvent<HTMLInputElement>, currentIndex: number) => {
    if (event.key !== 'Enter') return
    event.preventDefault()
    if (currentIndex === INPUT_IDS.length - 1) {
      formRef.current?.requestSubmit()
      return
    }
    document.getElementById(INPUT_IDS[currentIndex + 1])?.focus()
  }

  return (
    <div className="wizard-step step-content">
      <div className="step-title"><span>03 / YOUR DETAILS</span><h2>Who&apos;s on the booking?</h2><p>We&apos;ll use these details for your court request.</p></div>
      <form ref={formRef} id="booking-details-form" className="details-form" onSubmit={(event) => void submitBooking(event)} noValidate>
        <label className="details-name-field">
          <span className="details-label-text">Full name</span>
          <input id={INPUT_IDS[0]} autoComplete="name" inputMode="text" enterKeyHint="next" minLength={2} maxLength={80} required value={customer.name} aria-invalid={Boolean(fieldErrors.name)} aria-describedby={fieldErrors.name ? 'booking-name-error' : undefined} onKeyDown={(event) => moveOnEnter(event, 0)} onChange={(event) => {
            const name = event.currentTarget.value
            setCustomer((current) => ({ ...current, name }))
            if (name.trim().length >= 2) setFieldErrors((current) => ({ ...current, name: undefined }))
          }} placeholder="e.g. Mia Santos" />
          {fieldErrors.name && <span className="details-field-error" id="booking-name-error" role="alert">{fieldErrors.name}</span>}
        </label>
        <label className="details-email-field">
          <span className="details-label-text">Email address</span>
          <input id={INPUT_IDS[1]} type="email" autoComplete="email" inputMode="email" enterKeyHint="next" maxLength={254} required value={customer.email} aria-invalid={Boolean(fieldErrors.email)} aria-describedby={fieldErrors.email ? 'booking-email-error' : undefined} onKeyDown={(event) => moveOnEnter(event, 1)} onChange={(event) => {
            const email = event.currentTarget.value
            setCustomer((current) => ({ ...current, email }))
            if (isValidEmail(email)) setFieldErrors((current) => ({ ...current, email: undefined }))
          }} placeholder="you@example.com" />
          {fieldErrors.email && <span className="details-field-error" id="booking-email-error" role="alert">{fieldErrors.email}</span>}
        </label>
        <label className="details-phone-field">
          <span className="details-label-text">Mobile number</span>
          <input id={INPUT_IDS[2]} type="tel" autoComplete="tel" inputMode="tel" enterKeyHint="next" minLength={7} maxLength={32} required value={customer.phone} aria-invalid={Boolean(fieldErrors.phone)} aria-describedby={fieldErrors.phone ? 'booking-phone-error' : undefined} onKeyDown={(event) => moveOnEnter(event, 2)} onChange={(event) => {
            const phone = event.currentTarget.value
            setCustomer((current) => ({ ...current, phone }))
            if (isValidPhilippineMobile(phone)) setFieldErrors((current) => ({ ...current, phone: undefined }))
          }} placeholder="09XX XXX XXXX" />
          {fieldErrors.phone && <span className="details-field-error" id="booking-phone-error" role="alert">{fieldErrors.phone}</span>}
        </label>
        <label className="details-notes-field">
          <span className="details-label-text">Anything we should know? <span className="details-optional">(optional)</span></span>
          <textarea id={INPUT_IDS[3]} rows={3} maxLength={300} autoComplete="off" inputMode="text" enterKeyHint="send" value={customer.notes} onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault()
              formRef.current?.requestSubmit()
            }
          }} onChange={(event) => setCustomer((current) => ({ ...current, notes: event.target.value }))} placeholder="Add a note for the court team" />
        </label>
        <details className="details-review">
          <summary><span>Booking review</span><span className="details-review-summary-meta"><strong>{selectedService ? priceLabel((selectedUnitPrice ?? 0) * durationHours) : ''}</strong><ChevronDown aria-hidden="true" /></span></summary>
          <div className="review-card">
            <div className="review-heading"><span>BOOKING REVIEW</span><strong>{selectedService ? priceLabel((selectedUnitPrice ?? 0) * durationHours) : ''}</strong></div>
            <div className="payment-court"><span>COURT</span><strong>{courtPreference === null ? `Any available (currently Court ${availableCourtFor(selectedHour ?? 6) ?? '—'})` : `Court ${courtPreference}`}</strong></div>
            <div className="review-row"><span>Service</span><strong>{selectedService?.name}</strong></div>
            <div className="review-row"><span>Date</span><strong>{dateLabel}</strong></div>
            <div className="review-row"><span>Play time</span><strong>{selectedHour === null ? '' : `${timeLabel(selectedHour)} – ${timeLabel(selectedEnd ?? selectedHour)}`}</strong></div>
            <div className="review-row"><span>Duration</span><strong>{durationHours} {durationHours === 1 ? 'hour' : 'hours'}</strong></div>
          </div>
        </details>
        {error && <p className="availability-error" role="alert">{error}</p>}
        <div className="wizard-actions">
          <button type="button" className="button button-outline" onClick={() => setStep(2)}><ArrowLeft aria-hidden="true" /> Back</button>
          <button type="submit" className="button button-primary booking-submit-button" disabled={submitting}>{submitting ? <><PickleballLoader variant="inline" message="Submitting booking…" /> Submitting…</> : <>Continue to payment <ArrowRight aria-hidden="true" /></>}</button>
        </div>
      </form>
    </div>
  )
}
