'use client'

import { useEffect, useRef, useState } from 'react'
import Image from 'next/image'
import { ArrowLeft, ArrowRight, Check, Copy, QrCode, ShieldCheck, Upload, X } from 'lucide-react'
import { useToast } from '@/components/ui/toast-provider'
import { PickleballLoader } from '@/components/ui/pickleball-loader'
import { useBookingWizard } from './use-booking-wizard'
import { PAYMENT_QR_FALLBACK_SRC, priceLabel, timeLabel } from './booking-utils'

type Wizard = ReturnType<typeof useBookingWizard>

export function PaymentStep({ wizard }: { wizard: Wizard }) {
  const { selectedService, selectedUnitPrice, durationHours, statusToken, paymentQrSrc, setPaymentQrSrc, paymentQrUnavailable, setPaymentQrUnavailable, proofFile, proofPreview, selectProofFile, submitPaymentProof, submitting, assignedCourt, bookingRate, dateLabel, selectedHour, selectedEnd, error, setStep, restoredPayment } = wizard
  const toast = useToast()
  const inputRef = useRef<HTMLInputElement>(null)
  const qrTriggerRef = useRef<HTMLButtonElement>(null)
  const qrPanelRef = useRef<HTMLElement>(null)
  const [qrOpen, setQrOpen] = useState(false)
  const amount = selectedService ? (selectedUnitPrice ?? 0) * durationHours : 0
  const formattedAmount = selectedService ? priceLabel(amount) : '—'

  useEffect(() => {
    if (!qrOpen) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const focusables = () => qrPanelRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled),a[href]') ?? []
    focusables()[0]?.focus()
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setQrOpen(false)
      } else if (event.key === 'Tab') {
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
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      document.body.style.overflow = previousOverflow
      window.requestAnimationFrame(() => qrTriggerRef.current?.focus())
    }
  }, [qrOpen])

  const copyAmount = async () => {
    try {
      await navigator.clipboard.writeText(String(amount))
      toast('success', 'Amount copied.')
    } catch (copyError) {
      toast('error', copyError instanceof Error ? `Amount could not be copied: ${copyError.message}` : 'Amount could not be copied.')
    }
  }

  return (
    <div className="payment-step step-content" aria-label="Payment proof">
      <div className="payment-step-heading">
        <div><span className="section-kicker">04 / PAYMENT</span><h2>Complete your payment.</h2><p>Scan the QR, then upload your payment proof for staff verification.</p></div>
      </div>
      <p className="booking-restored-note" role="status"><ShieldCheck aria-hidden="true" /> Your time is held for 15 minutes. {restoredPayment ? 'Upload your payment proof to finish.' : 'Your booking request is sent to staff after you submit your payment proof.'}</p>
      <div className="payment-qr-panel">
        <span className="payment-reference payment-reference-prominent">Booking ref. R7-{statusToken.slice(0, 8).toUpperCase()}</span>
        <span className="payment-amount-label">AMOUNT DUE</span>
        <strong className="payment-amount">{formattedAmount}</strong>
        <span className="payment-qr-label"><QrCode aria-hidden="true" /> PAYMENT QR</span>
        {paymentQrUnavailable ? (
          <div className="payment-qr-image">
            <p className="availability-error" role="alert">Payment QR not available, contact the venue.</p>
          </div>
        ) : (
          <button ref={qrTriggerRef} type="button" className="payment-qr-image" onClick={() => setQrOpen(true)} aria-label="Tap to enlarge payment QR code">
            <Image src={paymentQrSrc} alt="Payment QR code" width={240} height={240} unoptimized onError={() => {
              if (paymentQrSrc !== PAYMENT_QR_FALLBACK_SRC) setPaymentQrSrc(PAYMENT_QR_FALLBACK_SRC)
              else setPaymentQrUnavailable(true)
            }} />
          </button>
        )}
        {!paymentQrUnavailable && <span className="payment-qr-enlarge-hint">Tap the QR code to enlarge</span>}
        <span className="payment-qr-caption">SCAN TO PAY</span>
        <span className="payment-qr-brand">RALLY 7 · COURT RESERVATION</span>
        <span className="payment-status"><i aria-hidden="true" /> Awaiting payment</span>
        {!paymentQrUnavailable && (
          <div className="payment-utility-actions">
            <a className="button button-outline" href={paymentQrSrc} download="rally7-payment-qr">Save QR image</a>
            <button type="button" className="button button-outline" onClick={() => void copyAmount()}><Copy aria-hidden="true" /> Copy amount</button>
          </div>
        )}
      </div>
      <div className="payment-upload-panel">
        <div className="payment-proof-input">
          <span className="payment-panel-label">Proof of payment</span>
          <button type="button" className={`payment-upload-dropzone ${proofFile ? 'has-file' : ''}`} onClick={() => inputRef.current?.click()} aria-label={proofFile ? 'Replace proof of payment image' : 'Choose proof of payment image'}>
            {proofPreview ? <Image className="payment-proof-preview" src={proofPreview} alt="Selected payment proof preview" width={480} height={300} unoptimized /> : <span className="payment-upload-placeholder"><Upload aria-hidden="true" /><strong>Choose a screenshot</strong><small>JPG or PNG · maximum 5 MB</small></span>}
          </button>
          <input ref={inputRef} type="file" accept="image/jpeg,image/png" aria-label="Proof of payment image" tabIndex={-1} onChange={(event) => {
            selectProofFile(event.currentTarget.files?.[0])
            event.currentTarget.value = ''
          }} />
          {proofFile && <div className="payment-file-row"><p className="payment-file-name"><Check aria-hidden="true" /> {proofFile.name}</p><div className="payment-file-actions"><button type="button" className="payment-replace-button" onClick={() => inputRef.current?.click()}>Replace</button><button type="button" className="payment-replace-button payment-remove-button" onClick={() => selectProofFile(undefined)}>Remove</button></div></div>}
        </div>
      </div>
      <div className="payment-review-panel">
        <div className="payment-review-heading"><span>BOOKING REVIEW</span><strong>{formattedAmount}</strong></div>
        <div className="payment-review-row"><span>Assigned court</span><strong>{assignedCourt === null ? '—' : `Court ${assignedCourt}`}</strong></div>
        <div className="payment-review-row"><span>Booking rate</span><strong>{selectedService ? `${selectedService.name} · ${priceLabel(selectedUnitPrice ?? 0)}/hr` : '—'}</strong></div>
        {bookingRate && bookingRate.discount_percent > 0 && <div className="payment-review-row"><span>{bookingRate.role_name} discount</span><strong>{bookingRate.discount_percent}%</strong></div>}
        <div className="payment-review-row"><span>Date</span><strong>{dateLabel}</strong></div>
        <div className="payment-review-row"><span>Play time</span><strong>{selectedHour === null ? '—' : `${timeLabel(selectedHour)} – ${timeLabel(selectedEnd ?? selectedHour)}`}</strong></div>
        <div className="payment-review-row"><span>Duration</span><strong>{durationHours} {durationHours === 1 ? 'hour' : 'hours'}</strong></div>
        <div className="payment-review-row"><span>Extras</span><strong>None</strong></div>
        <div className="payment-review-total"><span>Total due</span><strong>{formattedAmount}</strong></div>
      </div>
      {error && <p className="availability-error" role="alert">{error}</p>}
      <div className="payment-actions">
        <button type="button" className="payment-back-link" onClick={() => setStep(3)}><ArrowLeft aria-hidden="true" /> Back to your details</button>
        <button type="button" className="button button-primary payment-submit" disabled={!proofFile || submitting} onClick={() => void submitPaymentProof()}>
          {submitting ? <><PickleballLoader variant="inline" message="Submitting payment proof…" /> Submitting…</> : <>Submit payment proof <ArrowRight aria-hidden="true" /></>}
        </button>
      </div>
      {qrOpen && <div className="payment-qr-lightbox" role="presentation" onMouseDown={(event) => {
        if (event.target === event.currentTarget) setQrOpen(false)
      }}>
        <section ref={qrPanelRef} className="payment-qr-lightbox-panel" role="dialog" aria-modal="true" aria-labelledby="payment-qr-lightbox-title">
          <div className="payment-qr-lightbox-heading"><h2 id="payment-qr-lightbox-title">Payment QR code</h2><button type="button" className="modal-close" aria-label="Close enlarged QR code" onClick={() => setQrOpen(false)}><X aria-hidden="true" /></button></div>
          <Image src={paymentQrSrc} alt="Enlarged payment QR code" width={520} height={520} unoptimized />
        </section>
      </div>}
    </div>
  )
}
