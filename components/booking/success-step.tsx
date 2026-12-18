'use client'

import Link from 'next/link'
import { useToast } from '@/components/ui/toast-provider'
import { ArrowRight, Check, Copy } from 'lucide-react'
import { useBookingWizard } from './use-booking-wizard'

type Wizard = ReturnType<typeof useBookingWizard>

export function SuccessStep({ wizard }: { wizard: Wizard }) {
  const { statusToken, selectionNotice } = wizard
  const toast = useToast()
  const bookingIsNoLongerPending = selectionNotice.includes('no longer awaiting payment')
  const statusUrl = typeof window === 'undefined' ? `/booking-status/${statusToken}` : `${window.location.origin}/booking-status/${statusToken}`

  const copyStatusLink = async () => {
    try {
      await navigator.clipboard.writeText(statusUrl)
      toast('success', 'Booking status link copied.')
    } catch (copyError) {
      toast('error', copyError instanceof Error ? `Status link could not be copied: ${copyError.message}` : 'Status link could not be copied.')
    }
  }

  return (
    <section className="payment-submitted success-card" role="status">
      <div className="success-icon"><Check aria-hidden="true" /></div>
      <div className="section-kicker">{bookingIsNoLongerPending ? 'BOOKING UPDATE' : 'PAYMENT RECEIVED'}</div>
      <h2>{bookingIsNoLongerPending ? 'Booking update.' : 'Proof submitted.'}</h2>
      <p>{selectionNotice || 'Your court slot is held while the RALLY 7 team verifies your payment.'}</p>
      <div className="payment-submission-ref"><span>Booking reference</span><strong>R7-{statusToken.slice(0, 8).toUpperCase()}</strong></div>
      <div className="success-actions">
        <Link className="button button-primary" href={`/booking-status/${statusToken}`}>View booking status <ArrowRight aria-hidden="true" /></Link>
        <button type="button" className="button button-outline" onClick={() => void copyStatusLink()}><Copy aria-hidden="true" /> Copy status link</button>
      </div>
    </section>
  )
}
