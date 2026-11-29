'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  ArrowDownToLine,
  ArrowLeft,
  CalendarDays,
  Check,
  Clock3,
  Eye,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Mail,
  Power,
  ScrollText,
  Search,
  ShieldCheck,
  TableProperties,
  TrendingUp,
  Users,
  X,
} from 'lucide-react'
import { business, initialBookings, type BookingStatus, type MockBooking } from '@/lib/mock-data'
import { COURT_AVAILABILITY_EVENT, defaultCourtAvailability, readCourtAvailability, saveCourtAvailability, type CourtAvailability } from '@/lib/court-availability'
import { BOOKINGS_EVENT, readBookings, saveBookings } from '@/lib/booking-storage'

const formatPrice = (amount: number) => `₱${amount.toLocaleString('en-PH')}`
const localDateKey = () => {
  const date = new Date()
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}
const formatDate = (value: string) => new Date(`${value}T12:00:00`).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' })

export function AdminDashboard({ initialView = 'overview' }: { initialView?: 'overview'|'confirmations'|'bookings'|'audit' }) {
  const router = useRouter()
  const [authorized, setAuthorized] = useState(false)
  const [bookings, setBookings] = useState<MockBooking[]>(initialBookings)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [dateFilter, setDateFilter] = useState('')
  const [courtFilter, setCourtFilter] = useState('all')
  const [selected, setSelected] = useState<MockBooking | null>(null)
  const [receiptNotice, setReceiptNotice] = useState('')
  const [courtAvailability, setCourtAvailability] = useState<CourtAvailability>(() => defaultCourtAvailability())
  const [activeView, setActiveView] = useState<'overview'|'confirmations'|'bookings'|'audit'>(initialView)
  const [auditLogs, setAuditLogs] = useState<Array<{id:string;time:string;action:string;reference:string}>>([
    { id: '1', time: 'Today · 8:32 AM', action: 'Staff signed in', reference: 'Admin session' },
    { id: '2', time: 'Today · 8:15 AM', action: 'Payment proof reviewed', reference: 'RL7-20261122-0042' },
  ])
  const today = localDateKey()

  useEffect(() => {
    if (window.sessionStorage.getItem('rally7-admin-auth') !== 'true') {
      router.replace('/admin-login')
      return
    }
    setAuthorized(true)
  }, [router])

  useEffect(() => {
    const refresh = () => setCourtAvailability(readCourtAvailability())
    refresh()
    window.addEventListener(COURT_AVAILABILITY_EVENT, refresh)
    window.addEventListener('storage', refresh)
    return () => {
      window.removeEventListener(COURT_AVAILABILITY_EVENT, refresh)
      window.removeEventListener('storage', refresh)
    }
  }, [])

  useEffect(() => {
    const refresh = () => setBookings(readBookings())
    refresh()
    window.addEventListener(BOOKINGS_EVENT, refresh)
    window.addEventListener('storage', refresh)
    return () => {
      window.removeEventListener(BOOKINGS_EVENT, refresh)
      window.removeEventListener('storage', refresh)
    }
  }, [])

  const filteredBookings = useMemo(() => {
    const query = search.trim().toLowerCase()
    return bookings.filter((booking) => {
      const matchesSearch = !query || [booking.reference, booking.customer, booking.phone, booking.type].some((value) => value.toLowerCase().includes(query))
      const matchesStatus = statusFilter === 'all' || booking.status === statusFilter
      const matchesDate = !dateFilter || booking.date === dateFilter
      const matchesCourt = courtFilter === 'all' || booking.court === Number(courtFilter)
      return matchesSearch && matchesStatus && matchesDate && matchesCourt
    })
  }, [bookings, search, statusFilter, dateFilter, courtFilter])

  const todaysBookings = bookings.filter((booking) => booking.date === today)
  const pendingPayments = bookings.filter((booking) => booking.status === 'Pending').length
  const revenueToday = todaysBookings.filter((booking) => booking.status === 'Paid').reduce((sum, booking) => sum + booking.amount, 0)
  const tableBookings = activeView === 'confirmations' ? filteredBookings.filter((booking) => booking.status === 'Pending') : filteredBookings

  function updateStatus(reference: string, status: BookingStatus) {
    setBookings((current) => {
      const next = current.map((booking) => booking.reference === reference ? { ...booking, status } : booking)
      saveBookings(next)
      return next
    })
    setSelected((current) => current?.reference === reference ? { ...current, status } : current)
    setAuditLogs((current) => [{ id: String(Date.now()), time: 'Just now', action: status === 'Paid' ? 'Booking confirmed' : 'Payment rejected', reference }, ...current])
  }

  function toggleCourt(courtId: number) {
    const next = { ...courtAvailability, [courtId]: !courtAvailability[courtId] }
    setCourtAvailability(next)
    saveCourtAvailability(next)
    setAuditLogs((current) => [{
      id: String(Date.now()),
      time: 'Just now',
      action: `${next[courtId] ? 'Court reopened' : 'Court marked unavailable'}`,
      reference: `Court ${courtId}`,
    }, ...current])
  }

  function sendReceipt(booking: MockBooking) {
    const email = booking.email || `${booking.customer.toLowerCase().replace(/[^a-z]+/g, '.')}@example.com`
    const subject = encodeURIComponent(`RALLY 7 booking receipt · ${booking.reference}`)
    const body = encodeURIComponent(`Hi ${booking.customer},\n\nYour RALLY 7 booking is confirmed.\n\nReference: ${booking.reference}\nDate: ${formatDate(booking.date)}\nTime: ${booking.time}\nCourt: ${booking.court}\nAmount: ${formatPrice(booking.amount)}\n\nSee you on court!`)
    setReceiptNotice(`Receipt prepared for ${email}`)
    window.location.href = `mailto:${email}?subject=${subject}&body=${body}`
  }

  function exportBookings() {
    const rows = [
      ['Reference', 'Customer', 'Phone', 'Type', 'Date', 'Time', 'Court', 'Amount', 'Status'],
      ...filteredBookings.map((booking) => [booking.reference, booking.customer, booking.phone, booking.type, booking.date, booking.time, `Court ${booking.court}`, String(booking.amount), booking.status]),
    ]
    const csv = rows.map((row) => row.map((value) => `"${value.replaceAll('"', '""')}"`).join(',')).join('\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `rally-7-bookings-${today}.csv`
    anchor.click()
    URL.revokeObjectURL(url)
  }

  if (!authorized) return null

  return (
    <main className="admin-page">
      <aside className="admin-sidebar">
        <Link href="/" className="brand admin-sidebar-brand" aria-label="RALLY 7 home">
          <span className="brand-mark" aria-hidden="true"><svg viewBox="0 0 52 52" role="presentation"><defs><linearGradient id="admin-gradient" x1="0" y1="0" x2="1" y2="1"><stop stopColor="var(--brand-pink)"/><stop offset="1" stopColor="var(--brand-violet)"/></linearGradient></defs><g fill="none" stroke="url(#admin-gradient)" strokeWidth="3.2" strokeLinecap="round"><path d="M10 12c-4 4-4 10 0 14s10 4 14 0L10 12Z"/><path d="m12 27 13 14"/><path d="M42 12c4 4 4 10 0 14s-10 4-14 0l14-14Z"/><path d="M40 27 27 41"/></g><circle cx="26" cy="19" r="8" fill="url(#admin-gradient)"/><g fill="var(--brand-background)"><circle cx="23" cy="17" r="1.1"/><circle cx="29" cy="17" r="1.1"/><circle cx="26" cy="22" r="1.1"/></g></svg></span>
          <span className="brand-copy"><strong>RALLY <span className="brand-ball" aria-hidden="true"><i/><i/><i/></span> 7</strong><small>COURT ADMINISTRATION</small></span>
        </Link>
        <nav className="admin-sidebar-nav" aria-label="Admin navigation">
          <Link href="/admin" title="Overview" aria-label="Overview" className={activeView==='overview'?'active':''}><LayoutDashboard aria-hidden="true"/><span>Overview</span></Link>
          <Link href="/admin/confirmations" title="Confirmations" aria-label={`Confirmations, ${pendingPayments} pending`} className={activeView==='confirmations'?'active':''}><ListChecks aria-hidden="true"/><span>Confirmations</span><b>{pendingPayments}</b></Link>
          <Link href="/admin/bookings" title="All bookings" aria-label="All bookings" className={activeView==='bookings'?'active':''}><TableProperties aria-hidden="true"/><span>All bookings</span></Link>
          <Link href="/admin/audit-logs" title="Audit logs" aria-label="Audit logs" className={activeView==='audit'?'active':''}><ScrollText aria-hidden="true"/><span>Audit logs</span></Link>
        </nav>
        <div className="admin-sidebar-foot"><span><i/> Staff online</span><small>RALLY 7 · Castillejos</small></div>
      </aside>

      <section className="admin-workspace">
        <header className="admin-workspace-header">
          <div><span>Staff portal</span><small>{formatDate(today)}</small></div>
          <div className="admin-topbar-actions"><span className="admin-live"><i/> MOCK DATA</span><button type="button" className="admin-logout" title="Sign out" aria-label="Sign out" onClick={() => {window.sessionStorage.removeItem('rally7-admin-auth');router.replace('/admin-login')}}><LogOut aria-hidden="true"/><span>Sign out</span></button></div>
        </header>
        <div className="admin-content">
        <div className="admin-heading">
          <div><div className="section-kicker">COURT OPERATIONS · {formatDate(today).toUpperCase()}</div><h1>{activeView==='overview'?'Good day, ':activeView==='confirmations'?'Review ':activeView==='bookings'?'Manage ':'System '}<em>{activeView==='overview'?'team.':activeView==='confirmations'?'confirmations.':activeView==='bookings'?'bookings.':'audit.'}</em></h1><p>{activeView==='overview'?`Here’s what’s happening at ${business.name}.`:activeView==='confirmations'?'Verify payment proofs before confirming court reservations.':activeView==='bookings'?'Search and manage every RALLY 7 reservation.':'Review staff actions and booking status changes.'}</p></div>
          <button type="button" className="button button-outline export-button" onClick={exportBookings}><ArrowDownToLine aria-hidden="true"/> Export CSV</button>
        </div>

        {activeView!=='audit'&&<section className="admin-stats" aria-label="Today at RALLY 7">
          <article><span>TODAY&apos;S BOOKINGS</span><div><strong>{todaysBookings.length}</strong><i><CalendarDays aria-hidden="true"/></i></div><small>Scheduled for {formatDate(today)}</small></article>
          <article><span>PENDING PAYMENTS</span><div><strong>{pendingPayments}</strong><i className="stat-pending"><Clock3 aria-hidden="true"/></i></div><small>Across all court dates</small></article>
          <article><span>REVENUE TODAY</span><div><strong>{formatPrice(revenueToday)}</strong><i className="stat-green"><TrendingUp aria-hidden="true"/></i></div><small>Paid bookings only</small></article>
        </section>}

        {activeView==='overview'&&<section className="court-availability-card" aria-labelledby="court-availability-title">
          <div className="table-heading"><div><div className="section-kicker">COURT OPERATIONS</div><h2 id="court-availability-title">Court availability</h2></div><span className="court-open-count">{Object.values(courtAvailability).filter(Boolean).length}/{business.courts} open</span></div>
          <p className="court-availability-help">Mark a court unavailable for maintenance or private use. Changes appear on the booking page immediately.</p>
          <div className="court-availability-grid">{Array.from({ length: business.courts }, (_, index) => index + 1).map((courtId) => {
            const isOpen = courtAvailability[courtId]
            return <article className={`court-availability-item ${isOpen ? 'is-open' : 'is-closed'}`} key={courtId}><div className="court-card-heading"><span className="court-number">{String(courtId).padStart(2, '0')}</span><span className="court-status-label">{isOpen ? 'OPEN' : 'CLOSED'}</span></div><div className="court-card-copy"><strong>Court {courtId}</strong><small>{isOpen ? 'Available to book' : 'Hidden from booking'}</small></div><button type="button" className={`court-toggle ${isOpen ? 'toggle-open' : 'toggle-closed'}`} onClick={() => toggleCourt(courtId)} aria-pressed={isOpen}><Power aria-hidden="true"/>{isOpen ? 'Keep open' : 'Reopen court'}</button></article>
          })}</div>
        </section>}

        {activeView==='audit'?<section className="audit-card"><div className="table-heading"><div><div className="section-kicker">SYSTEM HISTORY</div><h2>Audit logs</h2></div><span className="audit-live"><i/> Live</span></div><div className="audit-list">{auditLogs.map((log)=><article key={log.id}><span className="audit-icon"><ShieldCheck aria-hidden="true"/></span><div><strong>{log.action}</strong><small>{log.reference}</small></div><time>{log.time}</time></article>)}</div></section>:<section className="admin-table-card" aria-labelledby="bookings-title">
          <div className="table-heading"><div><div className="section-kicker">RESERVATIONS</div><h2 id="bookings-title">{activeView==='confirmations'?'Payment confirmations':activeView==='bookings'?'Court bookings':'Recent bookings'} <span>{tableBookings.length}</span></h2></div>
            <div className="table-filters">
              <label className="search-box"><Search aria-hidden="true"/><span className="sr-only">Search bookings</span><input type="search" placeholder="Search name, phone, or ref…" value={search} onChange={(event) => setSearch(event.target.value)}/></label>
              <label><span className="sr-only">Filter by payment status</span><select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="all">All statuses</option><option value="Pending">Pending</option><option value="Paid">Paid</option><option value="Cancelled">Cancelled</option></select></label>
              <label><span className="sr-only">Filter by date</span><input type="date" aria-label="Filter by date" value={dateFilter} onChange={(event) => setDateFilter(event.target.value)}/></label>
              <label><span className="sr-only">Filter by court</span><select value={courtFilter} onChange={(event) => setCourtFilter(event.target.value)}><option value="all">All courts</option>{Array.from({ length: business.courts }, (_, index) => <option key={index + 1} value={index + 1}>Court {index + 1}</option>)}</select></label>
            </div>
          </div>

          {tableBookings.length === 0 ? (
            <div className="admin-empty"><Users aria-hidden="true"/><strong>No bookings found</strong><span>Try adjusting the search or filters.</span><button type="button" className="button button-outline" onClick={() => { setSearch(''); setStatusFilter('all'); setDateFilter(''); setCourtFilter('all') }}>Clear filters</button></div>
          ) : (
            <div className="table-scroll"><table><caption className="sr-only">RALLY 7 court bookings, payment status, and action controls</caption><thead><tr><th scope="col">REFERENCE</th><th scope="col">CUSTOMER</th><th scope="col">BOOKING TYPE</th><th scope="col">DATE &amp; TIME</th><th scope="col">COURT</th><th scope="col">AMOUNT</th><th scope="col">STATUS</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead><tbody>{tableBookings.map((booking) => <tr key={booking.reference}><td data-mobile-label="REFERENCE" className="reference-cell">{booking.reference}</td><td data-mobile-label="CUSTOMER"><span className="customer-cell">{booking.customer}</span><small>{booking.phone}</small></td><td data-mobile-label="BOOKING TYPE">{booking.type}</td><td data-mobile-label="DATE &amp; TIME">{formatDate(booking.date)}<small>{booking.time}</small></td><td data-mobile-label="COURT"><span className="court-badge">Court {booking.court}</span></td><td data-mobile-label="AMOUNT" className="amount-cell">{formatPrice(booking.amount)}</td><td data-mobile-label="STATUS"><span className={`status-badge status-${booking.status.toLowerCase()}`}>{booking.status==='Paid'?<Check aria-hidden="true"/>:booking.status==='Pending'?<Clock3 aria-hidden="true"/>:<X aria-hidden="true"/>}{booking.status}</span></td><td data-mobile-label="ACTIONS"><div className="row-actions"><button type="button" aria-label={`Review proof for ${booking.reference}`} title="Review proof" onClick={() => setSelected(booking)}><Eye aria-hidden="true"/></button><button type="button" aria-label={`Approve payment for ${booking.reference}`} title="Mark as paid" onClick={() => updateStatus(booking.reference, 'Paid')} disabled={booking.status !== 'Pending'}><Check aria-hidden="true"/></button><button type="button" aria-label={`Cancel booking ${booking.reference}`} title="Cancel booking" onClick={() => updateStatus(booking.reference, 'Cancelled')} disabled={booking.status === 'Cancelled'}><X aria-hidden="true"/></button></div></td></tr>)}</tbody></table></div>
          )}
        </section>}
        <p className="admin-footnote"><ShieldCheck aria-hidden="true"/> Staff dashboard · Demo data only · {business.address}</p>
      </div>
      </section>
      <nav className="admin-mobile-nav" aria-label="Mobile admin navigation">
        <Link href="/admin" title="Overview" aria-label="Overview" className={activeView==='overview'?'active':''}><LayoutDashboard aria-hidden="true"/><span>Overview</span></Link>
        <Link href="/admin/confirmations" title="Confirmations" aria-label={`Confirmations, ${pendingPayments} pending`} className={activeView==='confirmations'?'active':''}><ListChecks aria-hidden="true"/><span>Confirmations</span>{pendingPayments>0&&<b>{pendingPayments}</b>}</Link>
        <Link href="/admin/bookings" title="All bookings" aria-label="All bookings" className={activeView==='bookings'?'active':''}><TableProperties aria-hidden="true"/><span>Bookings</span></Link>
        <Link href="/admin/audit-logs" title="Audit logs" aria-label="Audit logs" className={activeView==='audit'?'active':''}><ScrollText aria-hidden="true"/><span>Audit log</span></Link>
        <button type="button" title="Sign out" aria-label="Sign out" onClick={() => {window.sessionStorage.removeItem('rally7-admin-auth');router.replace('/admin-login')}}><LogOut aria-hidden="true"/><span>Sign out</span></button>
      </nav>
      {selected&&<div className="booking-review-backdrop" role="presentation" onMouseDown={(event)=>{if(event.target===event.currentTarget)setSelected(null)}}><section className="booking-review-modal" role="dialog" aria-modal="true" aria-labelledby="proof-review-title"><div className="booking-review-head"><div><div className="section-kicker">PAYMENT REVIEW</div><h2 id="proof-review-title">Proof for {selected.reference}</h2></div><button type="button" className="modal-close" aria-label="Close payment review" onClick={()=>setSelected(null)}><X aria-hidden="true"/></button></div><div className="booking-review-grid"><div className="proof-preview"><span>PAYMENT PROOF</span><div><ShieldCheck aria-hidden="true"/><strong>{selected.proofName||'No proof uploaded'}</strong><small>{selected.status==='Pending'?'Awaiting staff review':'Proof record available'}</small></div></div><div className="booking-review-details"><div><span>Customer</span><strong>{selected.customer}</strong><small>{selected.email||'No email provided'}</small></div><div><span>Booking</span><strong>{formatDate(selected.date)}</strong><small>{selected.time} · Court {selected.court}</small></div><div><span>Amount</span><strong>{formatPrice(selected.amount)}</strong><small>{selected.type}</small></div><div><span>Status</span><strong className={`review-status status-${selected.status.toLowerCase()}`}>{selected.status}</strong></div></div></div>{receiptNotice&&<p className="receipt-notice"><Mail aria-hidden="true"/> {receiptNotice}</p>}<div className="booking-review-actions"><button type="button" className="button button-outline" onClick={()=>updateStatus(selected.reference,'Cancelled')} disabled={selected.status==='Cancelled'}><X aria-hidden="true"/> Reject proof</button>{selected.status==='Pending'&&<button type="button" className="button button-primary" onClick={()=>updateStatus(selected.reference,'Paid')}><Check aria-hidden="true"/> Confirm booking</button>}{selected.status==='Paid'&&<button type="button" className="button button-primary" onClick={()=>sendReceipt(selected)}><Mail aria-hidden="true"/> Send email receipt</button>}</div></section></div>}
    </main>
  )
}
