'use client'

import { useState } from 'react'
import { Check, Eye, X } from 'lucide-react'
import { PickleballLoader } from '@/components/ui/pickleball-loader'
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
  const [selected, setSelected] = useState<{ paymentId: string; url: string } | null>(null)
  const [loadingPaymentId, setLoadingPaymentId] = useState<string | null>(null)
  const [error, setError] = useState('')

  async function showProof(booking: PaymentReviewItem) {
    if (!supabase) return
    setLoadingPaymentId(booking.paymentId)
    setError('')
    const { data, error: signedUrlError } = await supabase.storage
      .from('payment-proofs')
      .createSignedUrl(booking.proofPath, 300)
    setLoadingPaymentId(null)
    if (signedUrlError) {
      setError('The private proof image could not be loaded.')
      return
    }
    setSelected({ paymentId: booking.paymentId, url: data.signedUrl })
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
              <button type="button" className="button button-outline button-busy-stable" onClick={() => void showProof(booking)} disabled={loadingPaymentId === booking.paymentId}>
                {loadingPaymentId === booking.paymentId ? <><PickleballLoader variant="inline" message="Loading proof image…" /> Loading…</> : <><Eye aria-hidden="true" /> View image</>}
              </button>
              <button type="button" className="button button-outline button-busy-stable" onClick={() => onReject(booking)} disabled={savingPaymentId === booking.paymentId}>
                {savingPaymentId === booking.paymentId ? <><PickleballLoader variant="inline" message="Saving payment review…" /> Saving…</> : <><X aria-hidden="true" /> Decline</>}
              </button>
              <button type="button" className="button button-primary button-busy-stable" onClick={() => onApprove(booking)} disabled={savingPaymentId === booking.paymentId}>
                {savingPaymentId === booking.paymentId ? <><PickleballLoader variant="inline" message="Saving payment review…" /> Saving…</> : <><Check aria-hidden="true" /> Approve booking</>}
              </button>
            </div>
            {selected?.paymentId === booking.paymentId && (
              <div className="payment-proof-inline">
                <img src={selected.url} alt={`Payment proof from ${booking.customer}`} />
              </div>
            )}
          </article>
        ))}
      </div>
    </section>
  )
}