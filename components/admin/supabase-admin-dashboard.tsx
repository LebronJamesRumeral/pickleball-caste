'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { ArrowDownToLine, CalendarDays, ChevronLeft, ChevronRight, Check, Clock3, MapPin, RefreshCw, ScrollText, Search, ShieldCheck, Users, X } from 'lucide-react'
import { PaymentReviewQueue, type PaymentReviewItem } from '@/components/admin/payment-review-queue'
import { AdminShell } from '@/components/admin/admin-shell'
import { PickleballLoader } from '@/components/ui/pickleball-loader'
import { useToast } from '@/components/ui/toast-provider'
import { getSupabaseClient } from '@/lib/supabase'

type BookingStatus = 'awaiting_payment' | 'pending' | 'approved' | 'declined' | 'cancelled' | 'expired' | 'completed'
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
  service_name_used: string
  service_unit_price_used: number
  service_name: string
  price: number
  quoted_amount: number
  payment_id: string | null
  payment_status: 'proof_submitted' | 'verified' | 'rejected' | null
  proof_path: string | null
}
type ServiceRow = { id: string; name: string }
type PaymentRow = { id: string; booking_id: string; status: BookingRow['payment_status'] }
type ProofRow = { payment_id: string; storage_path: string }
type Action = { booking: BookingRow; mode: 'approve' | 'decline' | 'cancel' | 'reschedule' }
type AuditLogRow = {
  id: number
  actor_id: string | null
  actor_type: 'customer' | 'admin' | 'system'
  entity_type: 'booking' | 'court' | 'payment' | 'account' | 'role' | 'service'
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
const bookingLockTime = (booking: Pick<BookingRow, 'booking_date' | 'end_time'>) => {
  const [year, month, day] = booking.booking_date.split('-').map(Number)
  const [hour, minute] = booking.end_time.split(':').map(Number)
  return Date.UTC(year, month - 1, day, hour, minute) - 8 * 60 * 60 * 1000 + 15 * 60 * 1000
}
const priceLabel = (value: number) => `₱${Number(value).toLocaleString('en-PH')}`
const friendlyBookingError = (message: string) => message.includes('This booking is locked')
  ? 'This booking is locked because the session has ended. No changes were saved.'
  : 'Could not save this booking. Please try again.'
const auditActionLabel = (action: string) => ({
  booking_submitted: 'Booking submitted',
  booking_status_changed: 'Booking status changed',
  booking_rescheduled: 'Booking rescheduled',
  court_closed: 'Court closed',
  court_reopened: 'Court reopened',
  payment_verified: 'Payment verified',
  payment_rejected: 'Payment rejected',
  payment_proof_resubmitted: 'Payment proof resubmitted',
  account_created: 'Account created',
  account_updated: 'Account updated',
  account_role_changed: 'Account role changed',
  account_disabled: 'Account disabled',
  account_enabled: 'Account enabled',
  password_reset_requested: 'Password reset requested',
  password_changed: 'Password changed',
  role_created: 'Role created',
  role_updated: 'Role updated',
  role_deleted: 'Role deleted',
}[action] ?? action.replaceAll('_', ' '))
const auditDetailLabel = (key: string) => key
  .split('_')
  .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
  .join(' ')
const auditDetailValue = (key: string, value: unknown): string => {
  if (value === null || value === undefined) return '—'
  if (typeof value !== 'string') return JSON.stringify(value)

  if (key === 'cancellation_reason') {
    return ({
      pending_timeout: 'Not approved before the review deadline',
      admin: 'Staff action',
      customer: 'Customer request',
    } as Record<string, string>)[value] ?? value.replaceAll('_', ' ')
  }

  if (key.endsWith('status')) {
    return value.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
  }

  if (key === 'actor_type') {
    return ({ admin: 'Administrator', system: 'System', customer: 'Customer' } as Record<string, string>)[value] ?? value
  }

  return value.replaceAll('_', ' ')
}
const auditDetailsLabel = (details: Record<string, unknown>) => Object.entries(details)
  .map(([key, value]) => `${auditDetailLabel(key)}: ${auditDetailValue(key, value)}`)
  .join(' · ')

export function SupabaseAdminDashboard() {
  const pathname = usePathname()
  const isAuditView = pathname === '/admin/audit-logs'
  const isConfirmationsView = pathname === '/admin/confirmations'
  const router = useRouter()
  const supabase = getSupabaseClient()
  const toast = useToast()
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
  const [currentTime, setCurrentTime] = useState(() => Date.now())
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [currentPage, setCurrentPage] = useState(1)
  const pageSize = 10
  const actionTriggerRef = useRef<HTMLElement | null>(null)
  const dialogRef = useRef<HTMLElement | null>(null)
  const savingRef = useRef(saving)

  useEffect(() => { savingRef.current = saving }, [saving])

  useEffect(() => {
    let interval: number | undefined
    const timeout = window.setTimeout(() => {
      setCurrentTime(Date.now())
      interval = window.setInterval(() => setCurrentTime(Date.now()), 60_000)
    }, 60_000 - (Date.now() % 60_000))
    return () => {
      window.clearTimeout(timeout)
      if (interval !== undefined) window.clearInterval(interval)
    }
  }, [])

  const loadBookings = useCallback(async () => {
    if (!supabase) return
    const [bookingResult, serviceResult, paymentResult, proofResult] = await Promise.all([
      supabase.from('bookings').select('id,customer_name,customer_email,customer_phone,booking_date,start_time,end_time,status,cancellation_reason,notes,court_number,service_id,service_name_used,quoted_amount,service_unit_price_used,role_key_used,role_name_used,role_discount_percent').order('booking_date', { ascending: false }).order('start_time'),
      supabase.from('services').select('id,name'),
      supabase.from('booking_payments').select('id,booking_id,status'),
      supabase.from('booking_payment_proofs').select('payment_id,storage_path'),
    ])
    if (bookingResult.error || serviceResult.error || paymentResult.error || proofResult.error) {
      console.error('Could not load booking information:', bookingResult.error ?? serviceResult.error ?? paymentResult.error ?? proofResult.error)
      const message = 'Bookings could not be loaded. Please try again.'
      setError(message)
      toast('error', message)
      setLoading(false)
      return
    }
    const serviceMap = new Map(((serviceResult.data ?? []) as ServiceRow[]).map((service) => [service.id, service]))
    const paymentMap = new Map(((paymentResult.data ?? []) as PaymentRow[]).map((payment) => [payment.booking_id, payment]))
    const proofMap = new Map(((proofResult.data ?? []) as ProofRow[]).map((proof) => [proof.payment_id, proof]))
    const mappedBookings = ((bookingResult.data ?? []) as Omit<BookingRow, 'service_name' | 'price' | 'payment_id' | 'payment_status' | 'proof_path'>[]).map((booking) => {
      const payment = paymentMap.get(booking.id)
      const proof = payment ? proofMap.get(payment.id) : undefined
      const quotedAmount = Number(booking.quoted_amount)
      const storedUnitPrice = Number(booking.service_unit_price_used)
      const durationHours = (timeAsMinutes(booking.end_time) - timeAsMinutes(booking.start_time)) / 60
      return {
      ...booking,
      service_name: booking.service_name_used || serviceMap.get(booking.service_id)?.name || 'Unknown service',
      price: storedUnitPrice || (quotedAmount > 0 && durationHours > 0 ? quotedAmount / durationHours : 0),
      quoted_amount: quotedAmount,
      payment_id: payment?.id ?? null,
      payment_status: payment?.status ?? null,
      proof_path: proof?.storage_path ?? null,
    }})
    setBookings(mappedBookings.filter((booking) =>
      booking.status !== 'awaiting_payment'
      && !(booking.status === 'pending' && (!booking.payment_id || !booking.proof_path)),
    ))
    setError('')
    setLoading(false)
  }, [supabase, toast])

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
      console.error('Could not load audit logs:', auditQueryError)
      setAuditError('Audit logs could not be loaded. Please try again.')
      return
    }
    setAuditLogs((data ?? []) as AuditLogRow[])
  }, [supabase])

  useEffect(() => {
    if (!supabase) {
      setError('The admin portal is temporarily unavailable. Please try again later.')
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
        console.error('Could not verify the administrator profile:', profileError)
        setError('Could not verify administrator access. Please sign in again.')
        setLoading(false)
        await supabase.auth.signOut()
        return
      }
      if (!profile) {
        setError('This account is not set up for staff access. Please contact an administrator.')
        setLoading(false)
        await supabase.auth.signOut()
        return
      }
      if (profile.role !== 'admin') {
        setError('This account does not have administrator access.')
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
    if (isAuditView) {
      channel.on('postgres_changes', { event: '*', schema: 'public', table: 'audit_logs' }, () => { void loadAuditLogs() })
    }
    channel.subscribe()
    return () => {
      active = false
      void supabase.removeChannel(channel)
    }
  }, [supabase, router, loadBookings, loadAuditLogs, isAuditView])

  const filteredBookings = useMemo(() => {
    const query = search.trim().toLowerCase()
    return bookings.filter((booking) =>
      (!isConfirmationsView ||
        (booking.status === 'pending'
          && booking.payment_status === 'proof_submitted'
          && Boolean(booking.payment_id)
          && Boolean(booking.proof_path))) &&
      (!query || [booking.customer_name, booking.customer_email, booking.customer_phone, booking.service_name].some((value) => value.toLowerCase().includes(query))) &&
      (statusFilter === 'all' || booking.status === statusFilter) &&
      (!dateFilter || booking.booking_date === dateFilter),
    )
  }, [bookings, isConfirmationsView, search, statusFilter, dateFilter])
  const hasActiveFilters = Boolean(search.trim() || statusFilter !== 'all' || dateFilter)
  const totalPages = Math.max(1, Math.ceil(filteredBookings.length / pageSize))
  const pagedBookings = filteredBookings.slice((currentPage - 1) * pageSize, currentPage * pageSize)

  useEffect(() => {
    setCurrentPage(1)
  }, [search, statusFilter, dateFilter])

  useEffect(() => {
    if (currentPage > totalPages) setCurrentPage(totalPages)
  }, [currentPage, totalPages])

  const changePage = (page: number) => {
    if (page === currentPage) return
    setCurrentPage(page)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const paymentReviews = useMemo<PaymentReviewItem[]>(() => bookings.flatMap((booking) => {
    if (booking.status !== 'pending'
      || bookingLockTime(booking) <= currentTime
      || booking.payment_status !== 'proof_submitted'
      || !booking.payment_id
      || !booking.proof_path) return []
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
  }), [bookings, currentTime])

  const auditGroups = useMemo(() => {
    const groups = new Map<string, { label: string; logs: AuditLogRow[] }>()
    auditLogs.forEach((log) => {
      const date = new Date(log.created_at)
      const key = `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`
      const label = date.toLocaleDateString('en-PH', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
      const group = groups.get(key) ?? { label, logs: [] }
      group.logs.push(log)
      groups.set(key, group)
    })
    return [...groups.values()]
  }, [auditLogs])

  const openAction = (booking: BookingRow, mode: Action['mode']) => {
    actionTriggerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setAction({ booking, mode })
    setError('')
    setRescheduleDate(booking.booking_date)
    setRescheduleTime(booking.start_time.slice(0, 5))
    setRescheduleCourt(booking.court_number)
  }

  useEffect(() => {
    if (!action) return
    const dialog = dialogRef.current
    const trigger = actionTriggerRef.current
    dialog?.focus()
    const handleDialogKeys = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !savingRef.current) {
        setAction(null)
        return
      }
      if (event.key !== 'Tab' || !dialog) return
      const focusable = [...dialog.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])')]
      if (!focusable.length) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', handleDialogKeys)
    return () => {
      document.removeEventListener('keydown', handleDialogKeys)
      if (trigger?.isConnected) trigger.focus()
    }
  }, [action])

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
      if (paymentError) console.error('Could not update payment status:', paymentError)
      const message = paymentError ? 'Could not update payment status. Please try again.' : 'This payment proof has already been reviewed.'
      await loadBookings()
      setError(message)
      toast('error', message)
      return
    }
    await loadBookings()
    if (status === 'rejected') {
      setNotice('Booking declined.')
      toast('success', 'Payment proof declined. The booking request was declined.')
      return
    }
    const { error: emailError } = await supabase.functions.invoke('send-booking-confirmation', {
      body: { bookingId },
    })
    if (emailError) console.error('Could not send booking receipt email:', emailError)
    setNotice(emailError
      ? 'Booking approved, but the receipt email could not be sent. Please try again later.'
      : 'Booking approved and receipt email sent.')
    toast(emailError ? 'info' : 'success', emailError
      ? 'Booking approved, but its receipt email could not be sent.'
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
      if (!conflict) console.error('Could not update the booking:', updateError)
      const message = conflict ? 'That time was just taken or duplicates another request. Choose another slot.' : friendlyBookingError(updateError.message)
      setError(message)
      toast('error', message)
      return
    }
    const successMessage = action.mode === 'reschedule' ? 'Booking rescheduled.' : `Booking ${action.mode === 'approve' ? 'approved' : action.mode === 'cancel' ? 'cancelled' : 'declined'}.`
    setNotice(successMessage)
    toast('success', successMessage)
    const approvedBookingId = action.mode === 'approve' ? action.booking.id : null
    setAction(null)
    await loadBookings()
    if (approvedBookingId) {
      const { error: emailError } = await supabase.functions.invoke('send-booking-confirmation', {
        body: { bookingId: approvedBookingId },
      })
      if (emailError) {
        console.error('Could not send booking receipt email:', emailError)
        setNotice('Booking approved, but the receipt email could not be sent. Please try again later.')
        toast('info', 'Booking approved, but its receipt email could not be sent.')
      } else {
        setNotice('Booking approved and receipt email sent.')
        toast('success', 'Receipt email sent.')
      }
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
    <AdminShell activeNav={isAuditView ? 'audit-logs' : isConfirmationsView ? 'confirmations' : 'bookings'} subtitle={formatDate(todayKey())} statusLabel="LIVE" onSignOut={signOut}>
        <div className="admin-content">
          <div className="admin-heading"><div><div className="section-kicker">{isAuditView ? 'SYSTEM HISTORY' : isConfirmationsView ? 'PAYMENT REVIEW' : `COURT OPERATIONS · ${formatDate(todayKey()).toUpperCase()}`}</div><h1>{isAuditView ? <>Audit <em>logs.</em></> : isConfirmationsView ? <>Review <em>confirmations.</em></> : <>Manage <em>bookings.</em></>}</h1><p>{isAuditView ? 'Review administrative and system activity across accounts, roles, bookings, payments, and courts.' : isConfirmationsView ? 'Review bookings awaiting payment-proof approval.' : 'Review and update customer requests. Status changes update public availability live.'}</p></div>{!isAuditView && <button type="button" className="button button-outline export-button" onClick={exportBookings}><ArrowDownToLine aria-hidden="true" /> Export CSV</button>}</div>
          {!isAuditView && <>
            <PaymentReviewQueue
              bookings={paymentReviews}
              savingPaymentId={savingPaymentId}
              onApprove={(booking) => void reviewPayment(booking.bookingId, booking.paymentId, 'verified')}
              onReject={(booking) => void reviewPayment(booking.bookingId, booking.paymentId, 'rejected')}
            />
            {!isConfirmationsView && <section className="admin-stats" aria-label="Booking totals">
              <article><span>Total bookings</span><div><strong>{bookings.length}</strong><i><CalendarDays aria-hidden="true" /></i></div><small>All dates</small></article>
              <article className="stat-priority"><span>Pending requests</span><div><strong>{bookings.filter((booking) => booking.status === 'pending' && bookingLockTime(booking) > currentTime).length}</strong><i className="stat-pending"><Clock3 aria-hidden="true" /></i></div><small>Awaiting staff review</small></article>
              <article><span>Approved</span><div><strong>{bookings.filter((booking) => booking.status === 'approved').length}</strong><i className="stat-green"><Check aria-hidden="true" /></i></div><small>Confirmed reservations</small></article>
            </section>}
          </>}
          {isAuditView && <section className="audit-card" aria-labelledby="audit-logs-title">
            <div className="table-heading">
              <div><div className="section-kicker">LATEST ACTIVITY</div><h2 id="audit-logs-title">Audit trail <span>{auditLogs.length}</span></h2></div>
              <button type="button" className="button button-outline" onClick={() => void loadAuditLogs()} disabled={auditLoading}><RefreshCw aria-hidden="true" /> Refresh</button>
            </div>
            {auditError && <p className="availability-error" role="alert">{auditError}</p>}
            {auditLoading ? <PickleballLoader variant="section" message="Loading audit logs…" /> : auditGroups.length === 0 ? <div className="admin-empty"><ScrollText aria-hidden="true" /><strong>No audit activity yet</strong><span>Booking and payment changes will appear here.</span></div> : <div className="audit-timeline">{auditGroups.map((group) => (
              <section className="audit-day-group" key={group.label}>
                <h3 className="audit-day-heading">{group.label}</h3>
                <div className="audit-list">{group.logs.map((log) => {
                  const details = Object.entries(log.details)
                  const actionTone = log.action.includes('verified') || log.action.includes('reopened') ? 'is-success' : log.action.includes('rejected') || log.action.includes('closed') ? 'is-warning' : ''
                  return (
                    <article key={log.id}>
                      <span className={`audit-icon audit-icon-${log.entity_type}`} aria-hidden="true">
                        {log.entity_type === 'booking' ? <CalendarDays /> : log.entity_type === 'payment' || log.entity_type === 'role' ? <ShieldCheck /> : log.entity_type === 'account' ? <Users /> : <MapPin />}
                      </span>
                      <div className="audit-event-content">
                        <div className="audit-event-heading">
                          <strong>{log.entity_type === 'booking' ? 'Booking activity' : log.entity_type === 'payment' ? 'Payment activity' : log.entity_type === 'account' ? 'Account activity' : log.entity_type === 'role' ? 'Role activity' : 'Court activity'}</strong>
                          <span className={`audit-action-chip ${actionTone}`}>{auditActionLabel(log.action)}</span>
                        </div>
                        <div className="audit-event-meta">
                          <span>{log.entity_type}</span>
                          <span className="audit-meta-separator" aria-hidden="true">·</span>
                          <span className="audit-entity-id" title={log.entity_id}>ID {log.entity_id.slice(0, 8)}</span>
                          <span className="audit-meta-separator" aria-hidden="true">·</span>
                          <span>{log.actor_type}{log.actor_id ? ` · ${log.actor_id.slice(0, 8)}` : ''}</span>
                        </div>
                        {details.length > 0 ? <dl className="audit-detail-grid">{details.map(([key, value]) => (
                          <div className="audit-detail-item" key={key} title={auditDetailsLabel({ [key]: value })}>
                            <dt>{auditDetailLabel(key)}</dt>
                            <dd>{auditDetailValue(key, value)}</dd>
                          </div>
                        ))}</dl> : <span className="audit-no-details">No additional details</span>}
                      </div>
                      <time dateTime={log.created_at}>{new Date(log.created_at).toLocaleString('en-PH', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })}</time>
                    </article>
                  )
                })}</div>
              </section>
            ))}</div>}
          </section>}
          {!isAuditView && <section className="admin-table-card" aria-labelledby="bookings-title">
            <div className="table-heading bookings-table-heading">
              <div><div className="section-kicker">RESERVATIONS</div><h2 id="bookings-title">Bookings <span>{filteredBookings.length}</span></h2></div>
              <div className="table-filter-tools">
                <div className="table-filters">
                  <label className="search-box"><Search aria-hidden="true" /><span className="sr-only">Search bookings</span><input type="search" placeholder="Search name, phone, or email…" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
                  <label><span className="sr-only">Filter by status</span><select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="all">All statuses</option><option value="pending">Pending</option><option value="approved">Approved</option><option value="declined">Declined</option><option value="cancelled">Cancelled</option><option value="expired">Expired</option><option value="completed">Completed</option></select></label>
                  <label><span className="sr-only">Filter by date</span><input type="date" aria-label="Filter by date" value={dateFilter} onChange={(event) => setDateFilter(event.target.value)} /></label>
                </div>
                {hasActiveFilters && <button type="button" className="clear-filters" onClick={() => { setSearch(''); setStatusFilter('all'); setDateFilter('') }}>Clear filters</button>}
              </div>
            </div>
            {error && <p className="availability-error" role="alert">{error}</p>}{notice && <p className="availability-notice" role="status">{notice}</p>}
            {loading ? <PickleballLoader variant="section" message="Loading bookings…" /> : filteredBookings.length === 0 ? <div className="admin-empty"><Users aria-hidden="true" /><strong>No bookings found</strong><span>Try adjusting the search or filters.</span></div> : <div className="table-scroll"><table><caption className="sr-only">RALLY 7 bookings and administrative actions</caption><thead><tr><th scope="col">CUSTOMER</th><th scope="col">SERVICE</th><th scope="col">DATE & TIME</th><th scope="col">COURT</th><th scope="col">STATUS</th><th scope="col">ACTIONS</th></tr></thead><tbody>{pagedBookings.map((booking) => {
              const isLocked = booking.status === 'expired' || booking.status === 'completed' || bookingLockTime(booking) <= currentTime
              const lockedTitle = isLocked ? 'Locked: session has ended' : undefined
              return <tr key={booking.id}><td data-mobile-label="CUSTOMER"><span className="customer-cell">{booking.customer_name}</span><small>{booking.customer_email} · {booking.customer_phone}</small></td><td data-mobile-label="SERVICE">{booking.service_name}<small>{priceLabel(booking.price)}/hour</small></td><td data-mobile-label="DATE & TIME">{formatDate(booking.booking_date)}<small>{formatTime(booking.start_time)} – {formatTime(booking.end_time)}</small></td><td data-mobile-label="COURT"><span className="court-badge">Court {booking.court_number}</span></td><td data-mobile-label="STATUS"><span className={`status-badge status-${booking.status}`}>{booking.status === 'approved' || booking.status === 'completed' ? <Check aria-hidden="true" /> : booking.status === 'pending' || booking.status === 'expired' ? <Clock3 aria-hidden="true" /> : <X aria-hidden="true" />}{booking.status}</span></td><td data-mobile-label="ACTIONS"><div className="row-actions"><button type="button" title={lockedTitle ?? 'Approve'} aria-label={`Approve booking for ${booking.customer_name}${isLocked ? ', locked: session has ended' : ''}`} disabled={isLocked || booking.status !== 'pending'} onClick={() => openAction(booking, 'approve')}><Check aria-hidden="true" /></button><button type="button" title={lockedTitle ?? (booking.status === 'approved' ? 'Cancel booking' : 'Decline')} aria-label={`${booking.status === 'approved' ? 'Cancel' : 'Decline'} booking for ${booking.customer_name}${isLocked ? ', locked: session has ended' : ''}`} disabled={isLocked || (booking.status !== 'pending' && booking.status !== 'approved')} onClick={() => openAction(booking, booking.status === 'approved' ? 'cancel' : 'decline')}><X aria-hidden="true" /></button><button type="button" title={lockedTitle ?? 'Reschedule'} aria-label={`Reschedule booking for ${booking.customer_name}${isLocked ? ', locked: session has ended' : ''}`} disabled={isLocked || booking.status === 'declined' || booking.status === 'cancelled'} onClick={() => openAction(booking, 'reschedule')}><CalendarDays aria-hidden="true" /></button></div></td></tr>
            })}</tbody></table></div>}
          </section>}
          {!isAuditView && filteredBookings.length > 0 && (
            <nav className="admin-pagination" aria-label="Booking reservations pagination">
              <p>Showing {(currentPage - 1) * pageSize + 1}–{Math.min(currentPage * pageSize, filteredBookings.length)} of {filteredBookings.length}</p>
              <div>
                <button type="button" onClick={() => changePage(Math.max(1, currentPage - 1))} disabled={currentPage <= 1} aria-label="Previous page"><ChevronLeft aria-hidden="true" /> Previous</button>
                <span>Page {currentPage} of {totalPages}</span>
                <button type="button" onClick={() => changePage(Math.min(totalPages, currentPage + 1))} disabled={currentPage >= totalPages} aria-label="Next page">Next <ChevronRight aria-hidden="true" /></button>
              </div>
            </nav>
          )}
          <p className="admin-footnote"><ShieldCheck aria-hidden="true" /> Administrator access only.</p>
        </div>
      {action && (
        <div className="booking-review-backdrop admin-action-backdrop" onMouseDown={(event) => {
          if (!saving && event.target === event.currentTarget) setAction(null)
        }}>
          <section ref={dialogRef} className="booking-review-modal admin-action-dialog" role="dialog" aria-modal="true" aria-labelledby="booking-action-title" tabIndex={-1}>
            <div className="booking-review-head">
              <div><div className="section-kicker">CONFIRM BOOKING CHANGE</div><h2 id="booking-action-title">{action.mode === 'approve' ? 'Approve request?' : action.mode === 'decline' ? 'Decline request?' : action.mode === 'cancel' ? 'Cancel booking?' : 'Reschedule booking?'}</h2></div>
              <button type="button" className="modal-close" aria-label="Close dialog" onClick={() => !saving && setAction(null)} disabled={saving}><X aria-hidden="true" /></button>
            </div>
            <dl className="admin-action-summary">
              <div><dt>Customer</dt><dd>{action.booking.customer_name}</dd></div>
              <div><dt>Service</dt><dd>{action.booking.service_name}</dd></div>
              <div><dt>Date</dt><dd>{formatDate(action.booking.booking_date)}</dd></div>
              <div><dt>Time</dt><dd>{formatTime(action.booking.start_time)} – {formatTime(action.booking.end_time)}</dd></div>
              <div><dt>Court</dt><dd>Court {action.booking.court_number}</dd></div>
              <div><dt>Amount</dt><dd>{priceLabel(action.booking.quoted_amount)}</dd></div>
              <div><dt>Payment</dt><dd>{action.booking.payment_status ? action.booking.payment_status.replaceAll('_', ' ') : 'No payment proof'}</dd></div>
            </dl>
            {action.mode === 'reschedule' && <div className="reschedule-fields"><label>Date<input type="date" min={todayKey()} required value={rescheduleDate} onChange={(event) => setRescheduleDate(event.target.value)} /></label><label>Start time<input type="time" required value={rescheduleTime} onChange={(event) => setRescheduleTime(event.target.value)} /></label><label>Court<select value={rescheduleCourt} onChange={(event) => setRescheduleCourt(Number(event.target.value))}>{Array.from({ length: 7 }, (_, index) => <option key={index + 1} value={index + 1}>Court {index + 1}</option>)}</select></label></div>}
            {error && <p className="availability-error" role="alert">{error}</p>}
            <form onSubmit={confirmAction}>
              <div className="booking-review-actions">
                <button type="button" className="button button-outline" onClick={() => setAction(null)} disabled={saving}>Cancel</button>
                <button type="submit" className={`button button-primary button-busy-stable action-confirm action-confirm-${action.mode}`} disabled={saving}>
                  {saving ? <><PickleballLoader variant="inline" message="Saving booking change…" /> Saving…</> : action.mode === 'approve' ? 'Confirm approval' : action.mode === 'decline' ? 'Confirm decline' : action.mode === 'cancel' ? 'Confirm cancellation' : 'Confirm reschedule'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </AdminShell>
  )
}
