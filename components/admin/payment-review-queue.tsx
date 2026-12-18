'use client'

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, Eye, X } from 'lucide-react'
import { PickleballLoader } from '@/components/ui/pickleball-loader'
import { useToast } from '@/components/ui/toast-provider'
import { getSupabaseClient } from '@/lib/supabase'

export type PaymentReviewItem = {
  bookingId: string
  paymentId: string
  customer: string
  bookingDate: string
  bookingTime: string
  courtNumber: number
  amount: number
  proofPath: string
}

export function PaymentReviewQueue({
  bookings,
  savingPaymentId,
  onApprove,
  onReject,
}: {
  bookings: PaymentReviewItem[]
  savingPaymentId: string | null
  onApprove: (booking: PaymentReviewItem) => void
  onReject: (booking: PaymentReviewItem) => void
}) {
  const supabase = getSupabaseClient()
  const toast = useToast()
  const [selected, setSelected] = useState<{ customer: string; url: string } | null>(null)
  const [loadingPaymentId, setLoadingPaymentId] = useState<string | null>(null)
  const [error, setError] = useState('')
  const triggerRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    if (!selected) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    const closeOnDialogKeys = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSelected(null)
        return
      }
      if (event.key !== 'Tab') return

      const dialog = document.querySelector<HTMLElement>('.payment-proof-modal')
      const focusable = dialog?.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])')
      if (!dialog || !focusable?.length) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]

      if (!dialog.contains(document.activeElement)) {
        event.preventDefault()
        ;(event.shiftKey ? last : first).focus()
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
    window.addEventListener('keydown', closeOnDialogKeys)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', closeOnDialogKeys)
      if (triggerRef.current?.isConnected) triggerRef.current.focus()
    }
  }, [selected])

  async function showProof(booking: PaymentReviewItem) {
    if (!supabase) return
    triggerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setLoadingPaymentId(booking.paymentId)
    setError('')
    const { data, error: signedUrlError } = await supabase.storage
      .from('payment-proofs')
      .createSignedUrl(booking.proofPath, 300)
    setLoadingPaymentId(null)
    if (signedUrlError) {
      console.error('Could not load the payment proof image:', signedUrlError)
      setError('The private proof image could not be loaded.')
      toast('error', 'The private proof image could not be loaded.')
      return
    }
    setSelected({ customer: booking.customer, url: data.signedUrl })
  }

  if (bookings.length === 0) return null

  return (
    <section className="payment-review-queue" aria-labelledby="payment-review-title">
      <div className="table-heading">
        <div>
          <div className="section-kicker">PAYMENT PROOFS</div>
          <h2 id="payment-review-title">Awaiting approval <span>{bookings.length}</span></h2>
        </div>
      </div>
      {error && <p className="availability-error" role="alert">{error}</p>}
      <div className="payment-review-list">
        {bookings.map((booking) => (
          <article className="payment-review-item" key={booking.paymentId}>
            <div className="payment-review-summary">
              <strong>{booking.customer}</strong>
              <small>{booking.bookingDate} · {booking.bookingTime} · Court {booking.courtNumber}</small>
              <b>₱{booking.amount.toLocaleString('en-PH')}</b>
            </div>
            <div className="payment-review-actions">
              <button type="button" className="button button-outline button-busy-stable payment-action-view" onClick={() => void showProof(booking)} disabled={loadingPaymentId === booking.paymentId}>
                {loadingPaymentId === booking.paymentId ? <><PickleballLoader variant="inline" message="Loading proof image…" /> Loading…</> : <><Eye aria-hidden="true" /> View proof</>}
              </button>
              <button type="button" className="button button-outline button-busy-stable payment-action-reject" onClick={() => onReject(booking)} disabled={savingPaymentId === booking.paymentId}>
                {savingPaymentId === booking.paymentId ? <><PickleballLoader variant="inline" message="Saving payment review…" /> Saving…</> : <><X aria-hidden="true" /> Decline</>}
              </button>
              <button type="button" className="button button-primary button-busy-stable payment-action-approve" onClick={() => onApprove(booking)} disabled={savingPaymentId === booking.paymentId}>
                {savingPaymentId === booking.paymentId ? <><PickleballLoader variant="inline" message="Saving payment review…" /> Saving…</> : <><Check aria-hidden="true" /> Approve booking</>}
              </button>
            </div>
          </article>
        ))}
      </div>
      {selected && typeof document !== 'undefined' && createPortal(
        <div
          className="booking-review-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setSelected(null)
          }}
        >
          <section className="booking-review-modal payment-proof-modal" role="dialog" aria-modal="true" aria-labelledby="payment-proof-title">
            <div className="booking-review-head">
              <div>
                <div className="section-kicker">PAYMENT PROOF</div>
                <h2 id="payment-proof-title">Proof from {selected.customer}</h2>
              </div>
              <button type="button" className="modal-close" aria-label="Close payment proof" onClick={() => setSelected(null)} autoFocus>
                <X aria-hidden="true" />
              </button>
            </div>
            <div className="payment-proof-modal-content">
              <img src={selected.url} alt={`Payment proof from ${selected.customer}`} />
            </div>
          </section>
        </div>,
        document.body,
      )}
    </section>
  )
}