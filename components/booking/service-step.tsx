'use client'

import { ArrowRight, Check, LockKeyhole, LogIn } from 'lucide-react'
import { PickleballLoader } from '@/components/ui/pickleball-loader'
import { useBookingWizard } from './use-booking-wizard'
import { isServiceAccessible, priceLabel } from './booking-utils'

type Wizard = ReturnType<typeof useBookingWizard>

export function ServiceStep({ wizard, loading, onLogin }: { wizard: Wizard; loading: boolean; onLogin: () => void }) {
  const { services, account, serviceId, setServiceId, error, bookingRateError, selectionNotice, priceForService, durationHours, setDurationHours, selectedService, bookingRateLoading, bookingRate, setError, setSelectionNotice, setStep } = wizard

  return (
    <div className="wizard-step step-content">
      <div className="step-title"><span>01 / BOOKING SERVICE</span><h2>Who&apos;s playing?</h2><p>Choose the rate that fits your session.</p></div>
      {error && <p className="availability-error" role="alert">{error}</p>}
      {selectionNotice && <p className="availability-notice" role="status">{selectionNotice}</p>}
      {bookingRateError && <p className="availability-error" role="alert">{bookingRateError}</p>}
      {loading ? (
        <div className="booking-service-skeletons" role="status" aria-label="Loading services">
          <div className="booking-loading-feedback" aria-hidden="true"><PickleballLoader variant="inline" message="Loading services…" /><span>Loading services…</span></div>
          <div className="booking-service-skeleton-list" aria-hidden="true">
            {[0, 1, 2].map((item) => <div className="booking-service-skeleton" key={item}><i /><i /><i /></div>)}
          </div>
        </div>
      ) : services.length === 0 && !error ? (
        <div className="availability-state">No services are currently available.</div>
      ) : (
        <div className="type-grid">
          {services.map((service, index) => {
            const canBookService = isServiceAccessible(service, account?.role ?? null)
            const selected = serviceId === service.id && canBookService
            const lockHint = !service.is_active
              ? 'This service is currently unavailable'
              : account
                ? "Your account doesn't have access to this rate"
                : 'Log in to unlock'
            const content = (
              <>
                <span className="type-number">0{index + 1}</span>
                <strong>{service.name}</strong>
                <span className="type-description">{service.description}</span>
                <span>{service.duration_minutes} minute session</span>
                <b>{priceLabel(priceForService(service))} <small>/ hour</small></b>
                {selected && <span className="selected-check"><Check aria-hidden="true" /></span>}
              </>
            )

            return canBookService ? (
              <button
                key={service.id}
                type="button"
                className={`type-card ${selected ? 'selected' : ''}`}
                onClick={() => { setServiceId(service.id); setError(''); setSelectionNotice('') }}
                aria-pressed={selected}
              >
                {content}
              </button>
            ) : (
              <div className="type-card rate-locked" key={service.id}>
                {content}
                <span className="type-lock-hint"><LockKeyhole aria-hidden="true" /> {lockHint}</span>
                {!service.is_active || account ? null : (
                  <button type="button" className="type-lock-action" onClick={onLogin}><LogIn aria-hidden="true" /> Log in to unlock</button>
                )}
              </div>
            )
          })}
        </div>
      )}
      {!account && services.some((service) => !isServiceAccessible(service, null) && service.is_active) && (
        <button type="button" className="booking-unlock-button" onClick={onLogin}><LogIn aria-hidden="true" /> Log in to unlock member rates</button>
      )}
      <div className="duration-panel">
        <div><span className="mini-label">COURT TIME</span><strong><span>{durationHours}</span> {durationHours === 1 ? 'hour' : 'hours'}</strong><small>1 hour · Reserve 1–8 hours</small></div>
        <div className="counter">
          <button type="button" aria-label="Remove one hour" onClick={() => setDurationHours((value) => Math.max(1, value - 1))} disabled={durationHours <= 1}>−</button>
          <output>{durationHours}</output>
          <button type="button" aria-label="Add one hour" onClick={() => setDurationHours((value) => Math.min(8, value + 1))} disabled={durationHours >= 8}>+</button>
        </div>
      </div>
      <div className="wizard-actions">
        <span className="helper-text">{bookingRateLoading ? 'Loading your account rate…' : selectedService ? `Selected: ${selectedService.name}` : 'Select a service to continue.'}</span>
        <button type="button" className="button button-primary" disabled={!selectedService || bookingRateLoading || !bookingRate?.is_authorized} onClick={() => setStep(2)}>Choose a date <ArrowRight aria-hidden="true" /></button>
      </div>
    </div>
  )
}
