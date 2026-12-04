'use client'

import Link from 'next/link'
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { ArrowDownToLine, CalendarDays, Check, Clock3, LogOut, RefreshCw, ScrollText, Search, ShieldCheck, Tag, Users, X } from 'lucide-react'
import { PaymentReviewQueue, type PaymentReviewItem } from '@/components/admin/payment-review-queue'
import { PickleballLoader } from '@/components/ui/pickleball-loader'
import { getSupabaseClient } from '@/lib/supabase'

type BookingStatus = 'pending' | 'approved' | 'declined' | 'cancelled' | 'expired'
type BookingRow = {
  id: string
  customer_name: string
  customer_email: string
  customer_phone: string
  booking_date: string
  start_time: string
  end_time: string
  status: BookingStatus
  notes: string
  court_number: number
  service_id: string
  service_name: string
  price: number
  quoted_amount: number
  payment_id: string | null
  payment_status: 'proof_submitted' | 'verified' | 'rejected' | null
  proof_path: string | null
}
type ServiceRow = { id: string; name: string; price: number }
type PaymentRow = { id: string; booking_id: string; status: BookingRow['payment_status'] }
type ProofRow = { payment_id: string; storage_path: string }
type Action = { booking: BookingRow; mode: 'approve' | 'decline' | 'cancel' | 'reschedule' }
type AuditLogRow = {
  id: number
  actor_id: string | null
  actor_type: 'customer' | 'admin' | 'system'
  entity_type: 'booking' | 'court' | 'payment'
  entity_id: string
  action: string
  details: Record<string, unknown>
  created_at: string
}

const todayKey = () => {
  const date = new Date()
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}
const formatDate = (value: string) => new Date(`${value}T12:00:00`).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' })
const timeAsMinutes = (value: string) => {
  const [hours, minutes] = value.split(':').map(Number)
  return hours * 60 + minutes
}
const formatTime = (value: string) => {
  const [hoursText, minutes] = value.split(':')
  const hours = Number(hoursText)
  if (hours === 24) return `12:${minutes.slice(0, 2)} MN`
  return `${hours % 12 || 12}:${minutes.slice(0, 2)} ${hours < 12 ? 'AM' : 'PM'}`
}
const priceLabel = (value: number) => `₱${Number(value).toLocaleString('en-PH')}`
const auditActionLabel = (action: string) => ({
  booking_submitted: 'Booking submitted',
  booking_status_changed: 'Booking status changed',
  booking_rescheduled: 'Booking rescheduled',
  court_closed: 'Court closed',
  court_reopened: 'Court reopened',
  payment_verified: 'Payment verified',
  payment_rejected: 'Payment rejected',
  payment_proof_resubmitted: 'Payment proof resubmitted',
}[action] ?? action.replaceAll('_', ' '))
const auditDetailsLabel = (details: Record<string, unknown>) => Object.entries(details)
  .map(([key, value]) => `${key.replaceAll('_', ' ')}: ${typeof value === 'string' ? value : JSON.stringify(value)}`)
  .join(' · ')

export function SupabaseAdminDashboard() {
  const pathname = usePathname()
  const isAuditView = pathname === '/admin/audit-logs'
  const router = useRouter()
  const supabase = getSupabaseClient()
  const [authorized, setAuthorized] = useState(false)
  const [bookings, setBookings] = useState<BookingRow[]>([])
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([])
  const [auditLoading, setAuditLoading] = useState(false)
  const [auditError, setAuditError] = useState('')
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [dateFilter, setDateFilter] = useState('')
  const [action, setAction] = useState<Action | null>(null)
  const [rescheduleDate, setRescheduleDate] = useState('')
  const [rescheduleTime, setRescheduleTime] = useState('')
  const [rescheduleCourt, setRescheduleCourt] = useState(1)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [savingPaymentId, setSavingPaymentId] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const loadBookings = useCallback(async () => {
    if (!supabase) return
    const [bookingResult, serviceResult, paymentResult, proofResult] = await Promise.all([
      supabase.from('bookings').select('id,customer_name,customer_email,customer_phone,booking_date,start_time,end_time,status,cancellation_reason,notes,court_number,service_id,quoted_amount').order('booking_date', { ascending: false }).order('start_time'),
      supabase.from('services').select('id,name,price'),
      supabase.from('booking_payments').select('id,booking_id,status'),
      supabase.from('booking_payment_proofs').select('payment_id,storage_path'),
    ])
    if (bookingResult.error || serviceResult.error || paymentResult.error || proofResult.error) {
      setError(`Bookings could not be loaded: ${bookingResult.error?.message ?? serviceResult.error?.message ?? paymentResult.error?.message ?? proofResult.error?.message}`)
      setLoading(false)
      return
    }
    const serviceMap = new Map(((serviceResult.data ?? []) as ServiceRow[]).map((service) => [service.id, service]))
    const paymentMap = new Map(((paymentResult.data ?? []) as PaymentRow[]).map((payment) => [payment.booking_id, payment]))
    const proofMap = new Map(((proofResult.data ?? []) as ProofRow[]).map((proof) => [proof.payment_id, proof]))
    setBookings(((bookingResult.data ?? []) as Omit<BookingRow, 'service_name' | 'price' | 'payment_id' | 'payment_status' | 'proof_path'>[]).map((booking) => {
      const payment = paymentMap.get(booking.id)
      const proof = payment ? proofMap.get(payment.id) : undefined
      return {
      ...booking,
      service_name: serviceMap.get(booking.service_id)?.name ?? 'Unknown service',
      price: serviceMap.get(booking.service_id)?.price ?? 0,
      quoted_amount: Number(booking.quoted_amount),
      payment_id: payment?.id ?? null,
      payment_status: payment?.status ?? null,
      proof_path: proof?.storage_path ?? null,
    }}))
    setError('')
    setLoading(false)
  }, [supabase])

  const loadAuditLogs = useCallback(async () => {
    if (!supabase) return
    setAuditLoading(true)
    setAuditError('')
    const { data, error: auditQueryError } = await supabase
      .from('audit_logs')
      .select('id,actor_id,actor_type,entity_type,entity_id,action,details,created_at')
      .order('created_at', { ascending: false })
      .limit(100)
    setAuditLoading(false)
    if (auditQueryError) {
      setAuditError(`Audit logs could not be loaded: ${auditQueryError.message}`)
      return
    }
    setAuditLogs((data ?? []) as AuditLogRow[])
  }, [supabase])

  useEffect(() => {
    if (!supabase) {
      setError('Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY to enable the admin dashboard.')
      setLoading(false)
      return
    }
    let active = true
    const authorize = async () => {
      const { data: userData, error: userError } = await supabase.auth.getUser()
      if (!active) return
      if (userError || !userData.user) {
        router.replace('/admin-login')
        return
      }
      const { data: profile, error: profileError } = await supabase.from('profiles').select('role').eq('id', userData.user.id).maybeSingle()
      if (!active) return
      if (profileError) {
        setError(`Could not verify the administrator profile for ${userData.user.email ?? userData.user.id}: ${profileError.message}`)
        setLoading(false)
        await supabase.auth.signOut()
        return
      }
      if (!profile) {
        setError(`No profile matches ${userData.user.email ?? 'the signed-in user'}. The profile ID must match this Supabase Auth user ID: ${userData.user.id}.`)
        setLoading(false)
        await supabase.auth.signOut()
        return
      }
      if (profile.role !== 'admin') {
        setError(`The profile for ${userData.user.email ?? 'the signed-in user'} has role "${profile.role}", not "admin".`)
        setLoading(false)
        await supabase.auth.signOut()
        return
      }
      setAuthorized(true)
      if (isAuditView) await loadAuditLogs()
      else await loadBookings()
    }
    void authorize()
    const channel = supabase.channel('admin-bookings')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bookings' }, () => { void loadBookings() })
      .subscribe()
    return () => {
      active = false
      void supabase.removeChannel(channel)
    }
  }, [supabase, router, loadBookings, loadAuditLogs, isAuditView])

  const filteredBookings = useMemo(() => {
    const query = search.trim().toLowerCase()
    return bookings.filter((booking) =>
      (!query || [booking.customer_name, booking.customer_email, booking.customer_phone, booking.service_name].some((value) => value.toLowerCase().includes(query))) &&
      (statusFilter === 'all' || booking.status === statusFilter) &&
      (!dateFilter || booking.booking_date === dateFilter),
    )
  }, [bookings, search, statusFilter, dateFilter])

  const paymentReviews = useMemo<PaymentReviewItem[]>(() => bookings.flatMap((booking) => {
    if (booking.status !== 'pending' || booking.payment_status !== 'proof_submitted' || !booking.payment_id || !booking.proof_path) return []
    return [{
      bookingId: booking.id,
      paymentId: booking.payment_id,
      customer: booking.customer_name,
      bookingDate: formatDate(booking.booking_date),
      bookingTime: `${formatTime(booking.start_time)} – ${formatTime(booking.end_time)}`,
      courtNumber: booking.court_number,
      amount: booking.quoted_amount,
      proofPath: booking.proof_path,
    }]
  }), [bookings])

  const openAction = (booking: BookingRow, mode: Action['mode']) => {
    setAction({ booking, mode })
    setError('')
    setRescheduleDate(booking.booking_date)
    setRescheduleTime(booking.start_time.slice(0, 5))
    setRescheduleCourt(booking.court_number)
  }

  const reviewPayment = async (bookingId: string, paymentId: string, status: 'verified' | 'rejected') => {
    if (!supabase) return
    setSavingPaymentId(paymentId)
    setError('')
    setNotice('')
    const { data, error: paymentError } = await supabase
      .from('booking_payments')
      .update({ status })
      .eq('id', paymentId)
      .eq('status', 'proof_submitted')
      .select('id')
      .maybeSingle()
    setSavingPaymentId(null)
    if (paymentError || !data) {
      const message = paymentError?.message ?? 'This payment proof has already been reviewed.'
      await loadBookings()
      setError(message)
      return
    }
    await loadBookings()
    if (status === 'rejected') {
      setNotice('Booking declined.')
      return
    }
    const { error: emailError } = await supabase.functions.invoke('send-booking-confirmation', {
      body: { bookingId },
    })
    setNotice(emailError
      ? 'Booking approved, but the receipt email could not be sent. Check the email function setup.'
      : 'Booking approved and receipt email sent.')
  }

  const confirmAction = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!supabase || !action) return
    const paymentId = action.booking.payment_id
    if (paymentId && action.booking.payment_status === 'proof_submitted' && (action.mode === 'approve' || action.mode === 'decline')) {
      const { booking, mode } = action
      setAction(null)
      await reviewPayment(booking.id, paymentId, mode === 'approve' ? 'verified' : 'rejected')
      return
    }
    setSaving(true)
    setError('')
    const updates = action.mode === 'reschedule'
      ? (() => {
          const durationMinutes = timeAsMinutes(action.booking.end_time) - timeAsMinutes(action.booking.start_time)
          const [hour, minute] = rescheduleTime.split(':').map(Number)
          const endMinutes = hour * 60 + minute + durationMinutes
          const endTime = `${String(Math.floor(endMinutes / 60)).padStart(2, '0')}:${String(endMinutes % 60).padStart(2, '0')}`
          return { booking_date: rescheduleDate, start_time: rescheduleTime, end_time: endTime, court_number: rescheduleCourt }
        })()
      : { status: action.mode === 'approve' ? 'approved' : action.mode === 'cancel' ? 'cancelled' : 'declined' }
    const { error: updateError } = await supabase.from('bookings').update(updates).eq('id', action.booking.id)
    setSaving(false)
    if (updateError) {
      const conflict = updateError.code === '23P01' || updateError.code === '23505'
      setError(conflict ? 'That time was just taken or duplicates another request. Choose another slot.' : updateError.message)
      return
    }
    setNotice(action.mode === 'reschedule' ? 'Booking rescheduled.' : `Booking ${action.mode === 'approve' ? 'approved' : action.mode === 'cancel' ? 'cancelled' : 'declined'}.`)
    const approvedBookingId = action.mode === 'approve' ? action.booking.id : null
    setAction(null)
    await loadBookings()
    if (approvedBookingId) {
      const { error: emailError } = await supabase.functions.invoke('send-booking-confirmation', {
        body: { bookingId: approvedBookingId },
      })
      if (emailError) setNotice('Booking approved, but the receipt email could not be sent. Check the email function setup.')
      else setNotice('Booking approved and receipt email sent.')
    }
  }

  const exportBookings = () => {
    const rows = [
      ['Customer', 'Email', 'Phone', 'Service', 'Date', 'Start', 'End', 'Court', 'Status'],
      ...filteredBookings.map((booking) => [booking.customer_name, booking.customer_email, booking.customer_phone, booking.service_name, booking.booking_date, booking.start_time, booking.end_time, `Court ${booking.court_number}`, booking.status]),
    ]
    const csv = rows.map((row) => row.map((value) => `"${String(value).replaceAll('"', '""')}"`).join(',')).join('\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `rally-7-bookings-${todayKey()}.csv`
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const signOut = async () => {
    await supabase?.auth.signOut()
    router.replace('/admin-login')
  }

  if (!authorized) return <main className="admin-page"><section className="admin-content">{loading ? <PickleballLoader variant="section" message="Checking staff access…" /> : <div className="admin-empty">{error}</div>}</section></main>

  return (
    <main className="admin-page">
      <aside className="admin-sidebar">
        <Link href="/" className="brand admin-sidebar-brand" aria-label="RALLY 7 home"><span className="brand-mark" aria-hidden="true">R7</span><span className="brand-copy"><strong>RALLY 7</strong><small>COURT ADMINISTRATION</small></span></Link>
        <nav className="admin-sidebar-nav" aria-label="Admin navigation"><Link href="/admin" className={!isAuditView ? 'active' : ''}><CalendarDays aria-hidden="true" /><span>Bookings</span></Link><Link href="/admin/pricing"><Tag aria-hidden="true" /><span>Pricing</span></Link><Link href="/admin/audit-logs" className={isAuditView ? 'active' : ''}><ScrollText aria-hidden="true" /><span>Audit logs</span></Link></nav>
        <div className="admin-sidebar-foot"><span><i /> Staff portal</span><small>RALLY 7 · Castillejos</small></div>
      </aside>
      <section className="admin-workspace">
        <header className="admin-workspace-header"><div><span>Staff portal</span><small>{formatDate(todayKey())}</small></div><div className="admin-topbar-actions"><span className="admin-live"><i /> SUPABASE LIVE</span><button type="button" className="admin-logout" onClick={signOut}><LogOut aria-hidden="true" /><span>Sign out</span></button></div></header>
        <div className="admin-content">
          <div className="admin-heading"><div><div className="section-kicker">{isAuditView ? 'SYSTEM HISTORY' : `COURT OPERATIONS · ${formatDate(todayKey()).toUpperCase()}`}</div><h1>{isAuditView ? <>Audit <em>logs.</em></> : <>Manage <em>bookings.</em></>}</h1><p>{isAuditView ? 'Review administrative and system activity across bookings, payments, and courts.' : 'Review and update customer requests. Status changes update public availability live.'}</p></div>{!isAuditView && <button type="button" className="button button-outline export-button" onClick={exportBookings}><ArrowDownToLine aria-hidden="true" /> Export CSV</button>}</div>
          {!isAuditView && <>
            <section className="admin-stats" aria-label="Booking totals"><article><span>TOTAL BOOKINGS</span><div><strong>{bookings.length}</strong><i><CalendarDays aria-hidden="true" /></i></div><small>All dates</small></article><article><span>PENDING REQUESTS</span><div><strong>{bookings.filter((booking) => booking.status === 'pending').length}</strong><i className="stat-pending"><Clock3 aria-hidden="true" /></i></div><small>Awaiting staff review</small></article><article><span>APPROVED</span><div><strong>{bookings.filter((booking) => booking.status === 'approved').length}</strong><i className="stat-green"><Check aria-hidden="true" /></i></div><small>Confirmed reservations</small></article></section>
            <PaymentReviewQueue
              bookings={paymentReviews}
              savingPaymentId={savingPaymentId}
              onApprove={(booking) => void reviewPayment(booking.bookingId, booking.paymentId, 'verified')}
              onReject={(booking) => void reviewPayment(booking.bookingId, booking.paymentId, 'rejected')}
            />
          </>}
          {isAuditView && <section className="audit-card" aria-labelledby="audit-logs-title">
            <div className="table-heading">
              <div><div className="section-kicker">LATEST ACTIVITY</div><h2 id="audit-logs-title">Audit trail <span>{auditLogs.length}</span></h2></div>
              <button type="button" className="button button-outline" onClick={() => void loadAuditLogs()} disabled={auditLoading}><RefreshCw aria-hidden="true" /> Refresh</button>
            </div>
            {auditError && <p className="availability-error" role="alert">{auditError}</p>}
            {auditLoading ? <PickleballLoader variant="section" message="Loading audit logs…" /> : auditLogs.length === 0 ? <div className="admin-empty"><ScrollText aria-hidden="true" /><strong>No audit activity yet</strong><span>Booking and payment changes will appear here.</span></div> : <div className="audit-list">{auditLogs.map((log) => (
              <article key={log.id}>
                <span className="audit-icon"><ShieldCheck aria-hidden="true" /></span>
                <div>
                  <strong>{auditActionLabel(log.action)}</strong>
                  <small>{log.entity_type} · {log.entity_id} · {log.actor_type}{log.actor_id ? ` · ${log.actor_id.slice(0, 8)}` : ''}</small>
                  <small>{auditDetailsLabel(log.details) || 'No additional details'}</small>
                </div>
                <time dateTime={log.created_at}>{new Date(log.created_at).toLocaleString('en-PH', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })}</time>
              </article>
            ))}</div>}
          </section>}
          {!isAuditView && <section className="admin-table-card" aria-labelledby="bookings-title">
            <div className="table-heading"><div><div className="section-kicker">RESERVATIONS</div><h2 id="bookings-title">Bookings <span>{filteredBookings.length}</span></h2></div><div className="table-filters"><label className="search-box"><Search aria-hidden="true" /><span className="sr-only">Search bookings</span><input type="search" placeholder="Search name, phone, or email…" value={search} onChange={(event) => setSearch(event.target.value)} /></label><label><span className="sr-only">Filter by status</span><select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="all">All statuses</option><option value="pending">Pending</option><option value="approved">Approved</option><option value="declined">Declined</option><option value="cancelled">Cancelled</option><option value="expired">Expired</option></select></label><label><span className="sr-only">Filter by date</span><input type="date" aria-label="Filter by date" value={dateFilter} onChange={(event) => setDateFilter(event.target.value)} /></label></div></div>
            {error && <p className="availability-error" role="alert">{error}</p>}{notice && <p className="availability-notice" role="status">{notice}</p>}
            {loading ? <PickleballLoader variant="section" message="Loading bookings…" /> : filteredBookings.length === 0 ? <div className="admin-empty"><Users aria-hidden="true" /><strong>No bookings found</strong><span>Try adjusting the search or filters.</span></div> : <div className="table-scroll"><table><caption className="sr-only">RALLY 7 bookings and administrative actions</caption><thead><tr><th scope="col">CUSTOMER</th><th scope="col">SERVICE</th><th scope="col">DATE & TIME</th><th scope="col">COURT</th><th scope="col">STATUS</th><th scope="col">ACTIONS</th></tr></thead><tbody>{filteredBookings.map((booking) => <tr key={booking.id}><td data-mobile-label="CUSTOMER"><span className="customer-cell">{booking.customer_name}</span><small>{booking.customer_email} · {booking.customer_phone}</small></td><td data-mobile-label="SERVICE">{booking.service_name}<small>{priceLabel(booking.price)}/hour</small></td><td data-mobile-label="DATE & TIME">{formatDate(booking.booking_date)}<small>{formatTime(booking.start_time)} – {formatTime(booking.end_time)}</small></td><td data-mobile-label="COURT"><span className="court-badge">Court {booking.court_number}</span></td><td data-mobile-label="STATUS"><span className={`status-badge status-${booking.status}`}>{booking.status === 'approved' ? <Check aria-hidden="true" /> : booking.status === 'pending' ? <Clock3 aria-hidden="true" /> : <X aria-hidden="true" />}{booking.status}</span></td><td data-mobile-label="ACTIONS"><div className="row-actions"><button type="button" title="Approve" aria-label={`Approve booking for ${booking.customer_name}`} disabled={booking.status !== 'pending'} onClick={() => openAction(booking, 'approve')}><Check aria-hidden="true" /></button><button type="button" title={booking.status === 'approved' ? 'Cancel booking' : 'Decline'} aria-label={`${booking.status === 'approved' ? 'Cancel' : 'Decline'} booking for ${booking.customer_name}`} disabled={booking.status !== 'pending' && booking.status !== 'approved'} onClick={() => openAction(booking, booking.status === 'approved' ? 'cancel' : 'decline')}><X aria-hidden="true" /></button><button type="button" title="Reschedule" aria-label={`Reschedule booking for ${booking.customer_name}`} disabled={booking.status === 'declined' || booking.status === 'cancelled' || booking.status === 'expired'} onClick={() => openAction(booking, 'reschedule')}><CalendarDays aria-hidden="true" /></button></div></td></tr>)}</tbody></table></div>}
          </section>}
          <p className="admin-footnote"><ShieldCheck aria-hidden="true" /> Admin-only access enforced by Supabase Auth and row-level security.</p>
        </div>
      </section>
      {action && <div className="booking-review-backdrop"><section className="booking-review-modal" role="dialog" aria-modal="true" aria-labelledby="booking-action-title"><div className="booking-review-head"><div><div className="section-kicker">CONFIRM BOOKING CHANGE</div><h2 id="booking-action-title">{action.mode === 'approve' ? 'Approve request?' : action.mode === 'decline' ? 'Decline request?' : action.mode === 'cancel' ? 'Cancel booking?' : 'Reschedule booking?'}</h2></div><button type="button" className="modal-close" aria-label="Close dialog" onClick={() => setAction(null)}><X aria-hidden="true" /></button></div><p>{action.booking.customer_name} · {formatDate(action.booking.booking_date)} · {formatTime(action.booking.start_time)}–{formatTime(action.booking.end_time)}</p>{action.mode === 'reschedule' && <div className="reschedule-fields"><label>Date<input type="date" min={todayKey()} required value={rescheduleDate} onChange={(event) => setRescheduleDate(event.target.value)} /></label><label>Start time<input type="time" required value={rescheduleTime} onChange={(event) => setRescheduleTime(event.target.value)} /></label><label>Court<select value={rescheduleCourt} onChange={(event) => setRescheduleCourt(Number(event.target.value))}>{Array.from({ length: 7 }, (_, index) => <option key={index + 1} value={index + 1}>Court {index + 1}</option>)}</select></label></div>}{error && <p className="availability-error" role="alert">{error}</p>}<form onSubmit={confirmAction}><div className="booking-review-actions"><button type="button" className="button button-outline" onClick={() => setAction(null)}>Cancel</button><button type="submit" className="button button-primary button-busy-stable" disabled={saving}>{saving ? <><PickleballLoader variant="inline" message="Saving booking change…" /> Saving…</> : action.mode === 'approve' ? 'Confirm approval' : action.mode === 'decline' ? 'Confirm decline' : action.mode === 'cancel' ? 'Confirm cancellation' : 'Confirm reschedule'}</button></div></form></section></div>}
    </main>
  )
}
