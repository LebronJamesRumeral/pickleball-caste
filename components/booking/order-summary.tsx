'use client'

import { MapPin, ShieldCheck } from 'lucide-react'
import { useBookingWizard } from './use-booking-wizard'
import { priceLabel, timeLabel } from './booking-utils'

type Wizard = ReturnType<typeof useBookingWizard>

export function OrderSummary({ wizard }: { wizard: Wizard }) {
  const { selectedService, selectedUnitPrice, durationHours, courtPreference, selectedHour, dateLabel, selectedEnd, availableCourtFor, assignedCourt, bookingRate, step } = wizard
  const total = selectedService ? priceLabel((selectedUnitPrice ?? 0) * durationHours) : '—'
  const court = step === 4
    ? assignedCourt === null ? '—' : `Court ${assignedCourt}`
    : selectedHour === null
      ? courtPreference === null ? 'Any court' : `Court ${courtPreference}`
      : courtPreference === null
        ? availableCourtFor(selectedHour) ? `Court ${availableCourtFor(selectedHour)}` : 'Unavailable'
        : `Court ${courtPreference}`

  return (
    <div className={`summary-content ${step === 4 ? 'payment-summary-content' : ''}`}>
      <h3>Your court summary</h3>
      <div className={step === 4 ? 'payment-summary-row' : 'summary-row'}><span>Service</span><strong>{selectedService?.name ?? 'Choose a service'}</strong></div>
      <div className={step === 4 ? 'payment-summary-row' : 'summary-row'}><span>Duration</span><strong>{durationHours} {durationHours === 1 ? 'hour' : 'hours'}</strong></div>
      <div className={step === 4 ? 'payment-summary-row' : 'summary-row'}><span><MapPin aria-hidden="true" /> Court</span><strong>{court}</strong></div>
      {selectedHour !== null && <>
        <div className={step === 4 ? 'payment-summary-row' : 'summary-row'}><span>Date</span><strong>{dateLabel}</strong></div>
        <div className={step === 4 ? 'payment-summary-row' : 'summary-row'}><span>Time</span><strong>{`${timeLabel(selectedHour)} – ${timeLabel(selectedEnd ?? selectedHour)}`}</strong></div>
      </>}
      {step === 4 && bookingRate && bookingRate.discount_percent > 0 && <div className="payment-summary-row"><span>{bookingRate.role_name} discount</span><strong>{bookingRate.discount_percent}%</strong></div>}
      <div className={step === 4 ? 'payment-summary-total' : 'summary-total'}><span>Total</span><strong>{total}</strong></div>
      <span className={step === 4 ? 'payment-summary-note' : 'summary-note'}><ShieldCheck aria-hidden="true" /> Request is confirmed after staff approval</span>
    </div>
  )
}
