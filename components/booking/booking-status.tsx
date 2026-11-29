'use client'

import Link from 'next/link'
import { useCallback, useEffect, useState } from 'react'
import { ArrowLeft, CalendarDays, Clock3, ShieldCheck } from 'lucide-react'
import { BrandLink } from '@/components/landing/site'
import { getSupabaseClient } from '@/lib/supabase'

type BookingStatusData = { booking_date: string; start_time: string; end_time: string; status: 'pending' | 'approved' | 'declined' | 'cancelled' }

const formatTime = (value: string) => {
  const [hoursText, minutes] = value.split(':')
  const hours = Number(hoursText)
  if (hours === 24) return `12:${minutes.slice(0, 2)} MN`
  return `${hours % 12 || 12}:${minutes.slice(0, 2)} ${hours < 12 ? 'AM' : 'PM'}`
}

export function BookingStatus({ token }: { token: string }) {
  const supabase = getSupabaseClient()
  const [booking, setBooking] = useState<BookingStatusData | null>(null)
  const [loading, setLoading] = useState(true)
  const [realtimeConnected, setRealtimeConnected] = useState(false)
  const [error, setError] = useState('')

  const refresh = useCallback(async () => {
    if (!supabase) return
    const { data, error: queryError } = await supabase.rpc('get_booking_status', { p_access_token: token })
    if (queryError) setError('Booking status is temporarily unavailable. Please try again later.')
    else {
      const row = (data ?? [])[0] as BookingStatusData | undefined
      setBooking(row ?? null)
      setError(row ? '' : 'No booking was found for this status link.')
    }
    setLoading(false)
  }, [supabase, token])

  useEffect(() => {
    if (!supabase) {
      setError('Booking status is not configured.')
      setLoading(false)
      return
    }
    void refresh()
    const channel = supabase.channel(`booking-status:${token}`)
      .on('broadcast', { event: 'booking_status_changed' }, () => { void refresh() })
      .subscribe((state) => {
        const connected = state === 'SUBSCRIBED'
        setRealtimeConnected(connected)
        if (connected) void refresh()
      })
    const refreshTimer = window.setInterval(() => { void refresh() }, 20000)
    return () => {
      window.clearInterval(refreshTimer)
      void supabase.removeChannel(channel)
    }
  }, [supabase, token, refresh])

  const dateLabel = booking
    ? new Date(`${booking.booking_date}T12:00:00`).toLocaleDateString('en-PH', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
    : ''

  return (
    <main className="booking-shell">
      <header className="booking-topbar"><div className="booking-topbar-inner"><BrandLink /><div className="booking-topbar-meta"><span className="booking-live"><i /> Booking status</span><small><CalendarDays aria-hidden="true" /> RALLY 7 · Castillejos</small></div></div></header>
      <div className="booking-page">
        <div className="booking-header"><Link className="back-link" href="/"><ArrowLeft aria-hidden="true" /> Back to RALLY 7</Link><div className="section-kicker">YOUR RESERVATION</div><h1>Booking <em>status.</em></h1><p>Updates appear here as soon as staff review your request.</p></div>
        <section className="success-card pending-confirmation" aria-live="polite">
          <div className="success-icon"><Clock3 aria-hidden="true" /></div>
          <div className="section-kicker">REQUEST STATUS</div>
          <h2>{loading ? 'Checking your ' : 'Your request is '}<em>{loading ? 'booking…' : booking?.status ?? 'not found'}</em></h2>
          {error && <p className="availability-error" role="alert">{error}</p>}
          {booking && <div className="review-card">
            <div className="review-heading"><span>LIVE BOOKING STATUS</span><strong className={`status-badge status-${booking.status}`}>{booking.status}</strong></div>
            <div className="review-row"><span>Date</span><strong>{dateLabel}</strong></div>
            <div className="review-row"><span>Time</span><strong>{formatTime(booking.start_time)} – {formatTime(booking.end_time)}</strong></div>
            <div className="review-row"><span>Realtime</span><strong>{realtimeConnected ? 'Connected' : 'Reconnecting / refresh fallback'}</strong></div>
          </div>}
          <p>{booking?.status === 'approved' ? 'Your booking is approved. We look forward to seeing you on court.' : booking?.status === 'declined' ? 'Your request was declined. The time slot is available again on the booking page.' : booking?.status === 'cancelled' ? 'This booking was cancelled and its time slot is available again.' : booking?.status === 'pending' ? 'Staff are reviewing your request. Pending requests temporarily hold this time slot.' : 'Keep this link to check your booking status.'}</p>
          <div className="success-actions"><Link className="button button-primary" href="/book">Book another session</Link><span className="demo-disclaimer"><ShieldCheck aria-hidden="true" /> Keep this private link to view status updates.</span></div>
        </section>
      </div>
      <footer className="booking-footer"><BrandLink /><span><CalendarDays aria-hidden="true" /> RALLY 7 · Castillejos, Zambales</span></footer>
    </main>
  )
}
