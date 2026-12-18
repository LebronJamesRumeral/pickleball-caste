'use client'

import Link from 'next/link'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, CalendarDays, Check, Clock3, ShieldCheck, X } from 'lucide-react'
import { BrandLink } from '@/components/landing/site'
import { PickleballLoader } from '@/components/ui/pickleball-loader'
import { useToast } from '@/components/ui/toast-provider'
import { getSupabaseClient } from '@/lib/supabase'

type BookingStatusData = { booking_date: string; start_time: string; end_time: string; status: 'awaiting_payment' | 'pending' | 'approved' | 'declined' | 'cancelled' | 'expired' | 'completed'; cancellation_reason: string | null; expires_at: string | null }

const formatTime = (value: string) => {
  const [hoursText, minutes] = value.split(':')
  const hours = Number(hoursText)
  if (hours === 24) return `12:${minutes.slice(0, 2)} MN`
  return `${hours % 12 || 12}:${minutes.slice(0, 2)} ${hours < 12 ? 'AM' : 'PM'}`
}

export function BookingStatus({ token }: { token: string }) {
  const supabase = getSupabaseClient()
  const toast = useToast()
  const [booking, setBooking] = useState<BookingStatusData | null>(null)
  const [loading, setLoading] = useState(true)
  const [realtimeConnected, setRealtimeConnected] = useState(false)
  const [error, setError] = useState('')
  const lastStatus = useRef<BookingStatusData['status'] | null>(null)

  const refresh = useCallback(async () => {
    if (!supabase) return
    const { data, error: queryError } = await supabase.rpc('get_booking_status', { p_access_token: token })
    if (queryError) {
      setError('Booking status is temporarily unavailable. Please try again later.')
      toast('error', 'Booking status is temporarily unavailable. Please try again later.')
    }
    else {
      const row = (data ?? [])[0] as BookingStatusData | undefined
      setBooking(row ?? null)
      setError(row ? '' : 'No booking was found for this status link.')
      if (row && lastStatus.current && lastStatus.current !== row.status) {
        const message = row.status === 'approved'
          ? 'Your booking has been approved.'
          : row.status === 'completed'
            ? 'Your session is complete.'
            : row.status === 'expired'
              ? 'Your request expired before staff could approve it.'
              : row.status === 'declined'
                ? 'Your booking request was declined.'
                : row.status === 'cancelled'
                  ? 'Your booking was cancelled.'
                  : 'Your booking status has been updated.'
        toast(row.status === 'approved' || row.status === 'completed' ? 'success' : 'info', message)
      }
      if (row) lastStatus.current = row.status
    }
    setLoading(false)
  }, [supabase, token, toast])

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
  const notFound = !loading && !booking && error === 'No booking was found for this status link.'
  const statusHeading = booking
    ? {
        awaiting_payment: 'Finish your payment.',
        pending: 'Your request is pending.',
        approved: 'Your booking is approved.',
        declined: 'Your request was declined.',
        cancelled: 'This booking was cancelled.',
        expired: 'Your request expired.',
        completed: 'Your session is complete.',
      }[booking.status]
    : loading
      ? 'Checking your booking…'
      : notFound
        ? 'Booking not found.'
        : 'Status unavailable.'
  const statusMessage = booking?.status === 'approved'
    ? 'Your booking is approved. We look forward to seeing you on court.'
    : booking?.status === 'declined'
      ? 'Your request was declined. The time slot is available again on the booking page.'
      : booking?.status === 'expired'
        ? 'The request was not approved in time, so it expired and the court is available again.'
        : booking?.status === 'completed'
          ? 'Your session has finished. Thanks for playing at RALLY 7.'
          : booking?.status === 'cancelled'
            ? 'This booking was cancelled and its time slot is available again.'
            : booking?.status === 'awaiting_payment'
              ? 'Your court time is held for 15 minutes. Upload payment proof to submit your booking request.'
              : booking?.status === 'pending' && booking.expires_at === null
                ? 'Your payment proof is awaiting staff review. The court time remains held while it is reviewed.'
                : booking?.status === 'pending'
                  ? 'Staff are reviewing your request. Pending requests temporarily hold this time slot for 15 minutes.'
                  : loading
                    ? 'We’re checking the latest details for this private booking link.'
                    : notFound
                      ? 'No booking matches this link. Check that you opened the complete URL or book a new session.'
                      : 'Booking status is temporarily unavailable. Please try again later.'

  return (
    <main className="booking-shell booking-status-page">
      <header className="booking-topbar"><div className="booking-topbar-inner"><BrandLink /><div className="booking-topbar-meta"><span className="booking-live"><i /> Booking status</span><small><CalendarDays aria-hidden="true" /> RALLY 7 · Castillejos</small></div></div></header>
      <div className="booking-status-content">
        <div className="booking-status-page-heading">
          <Link className="booking-status-back" href="/"><ArrowLeft aria-hidden="true" /> Back to RALLY 7</Link>
          <span className="section-kicker">YOUR RESERVATION</span>
          <h1>Booking <em>status.</em></h1>
          <p>Updates appear here as soon as staff review your request.</p>
        </div>
        <section className="booking-status-card" aria-live="polite">
          <div className={`booking-status-state ${booking ? `is-${booking.status}` : ''}`}>
            {booking && <div className="booking-status-icon" aria-hidden="true">
              {booking.status === 'awaiting_payment' || booking.status === 'pending' || booking.status === 'expired' ? <Clock3 /> : booking.status === 'approved' || booking.status === 'completed' ? <Check /> : <X />}
            </div>}
            <span className="booking-status-kicker">{booking ? 'REQUEST STATUS' : loading ? 'PLEASE WAIT' : notFound ? 'LINK NOT FOUND' : 'TEMPORARY ISSUE'}</span>
            <h2>{statusHeading}</h2>
          </div>
          {error && !notFound && <p className="booking-status-error" role="alert">{error}</p>}
          {booking && <div className="booking-status-details">
            <div className="booking-status-row"><span>Booking reference</span><strong>R7-{token.slice(0, 8).toUpperCase()}</strong></div>
            <div className="booking-status-row"><span>Date</span><strong>{dateLabel}</strong></div>
            <div className="booking-status-row"><span>Play time</span><strong>{formatTime(booking.start_time)} – {formatTime(booking.end_time)}</strong></div>
          </div>}
          {booking && <div className={`booking-status-connection ${realtimeConnected ? 'is-connected' : ''}`} role="status">
            <i aria-hidden="true" /> {realtimeConnected ? 'Live updates connected' : 'Reconnecting · automatic refresh is active'}
          </div>}
          {loading
            ? <PickleballLoader variant="section" message={statusMessage} />
            : <p className="booking-status-message">{statusMessage}</p>}
          <div className="booking-status-actions">
            <Link className="button button-primary" href="/book">Book another session</Link>
            <span className="booking-status-private"><ShieldCheck aria-hidden="true" /> Keep this private link to view status updates.</span>
          </div>
        </section>
      </div>
      <footer className="booking-footer"><BrandLink /><span><CalendarDays aria-hidden="true" /> RALLY 7 · Castillejos, Zambales</span></footer>
    </main>
  )
}
