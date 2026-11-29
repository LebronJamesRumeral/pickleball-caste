'use client'

import Link from 'next/link'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { ArrowLeft, ArrowRight, CalendarDays, Check, Clock3, MapPin, Moon, ShieldCheck } from 'lucide-react'
import { BrandLink } from '@/components/landing/site'
import { getSupabaseClient } from '@/lib/supabase'

type Service = { id: string; name: string; duration_minutes: number; price: number }
type BusinessHours = { day_of_week: number; open_time: string; close_time: string; is_closed: boolean }
type Availability = { booking_date: string; start_time: string; end_time: string; status: 'pending' | 'approved'; court_number: number }

const courts = Array.from({ length: 7 }, (_, index) => index + 1)
const todayKey = () => {
  const today = new Date()
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
}
const dateFromKey = (value: string) => {
  const [year, month, day] = value.split('-').map(Number)
  return new Date(year, month - 1, day, 12)
}
const dateKey = (value: Date) => `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`
const timeMinutes = (value: string) => {
  const [hours, minutes] = value.split(':').map(Number)
  return hours * 60 + minutes
}
const timeLabel = (hour: number) => hour === 24 ? '12:00 MN' : `${hour % 12 || 12}:00 ${hour < 12 ? 'AM' : 'PM'}`
const priceLabel = (price: number) => `₱${Number(price).toLocaleString('en-PH')}`

function CalendarPicker({
  date,
  blockedDates,
  onSelect,
}: {
  date: string
  blockedDates: Set<string>
  onSelect: (date: string) => void
}) {
  const [monthOffset, setMonthOffset] = useState(0)
  const selected = dateFromKey(date)
  const monthStart = new Date(selected.getFullYear(), selected.getMonth() + monthOffset, 1, 12)
  const firstWeekday = monthStart.getDay()
  const daysInMonth = new Date(monthStart.getFullYear(), monthStart.getMonth() + 1, 0).getDate()
  const monthLabel = monthStart.toLocaleDateString('en-PH', { month: 'long', year: 'numeric' })
  const today = todayKey()

  return (
    <div className="calendar-card">
      <div className="calendar-heading">
        <div><CalendarDays aria-hidden="true" /><strong>{monthLabel}</strong></div>
        <div className="calendar-nav">
          <button type="button" onClick={() => setMonthOffset((value) => value - 1)} disabled={monthOffset <= 0} aria-label="Previous month"><ArrowLeft /></button>
          <button type="button" onClick={() => setMonthOffset((value) => value + 1)} aria-label="Next month"><ArrowRight /></button>
        </div>
      </div>
      <div className="calendar-weekdays" aria-hidden="true">{['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((day) => <span key={day}>{day}</span>)}</div>
      <div className="calendar-grid" role="group" aria-label={`Choose a date in ${monthLabel}`}>
        {Array.from({ length: firstWeekday }, (_, index) => <span className="calendar-blank" key={`blank-${index}`} />)}
        {Array.from({ length: daysInMonth }, (_, index) => {
          const value = dateKey(new Date(monthStart.getFullYear(), monthStart.getMonth(), index + 1, 12))
          const unavailable = value < today || blockedDates.has(value)
          return (
            <button type="button" key={value} disabled={unavailable} onClick={() => { onSelect(value); setMonthOffset(0) }}
              className={`${value === date ? 'day-selected' : ''} ${value === today ? 'day-today' : ''}`}
              aria-pressed={value === date}
              aria-label={`${dateFromKey(value).toLocaleDateString('en-PH', { weekday: 'long', month: 'long', day: 'numeric' })}${blockedDates.has(value) ? ', unavailable' : ''}`}>
              {index + 1}
            </button>
          )
        })}
      </div>
    </div>
  )
}

export function LiveBookingWizard() {
  const supabase = getSupabaseClient()
  const [services, setServices] = useState<Service[]>([])
  const [hours, setHours] = useState<BusinessHours[]>([])
  const [blockedDates, setBlockedDates] = useState<Set<string>>(new Set())
  const [availability, setAvailability] = useState<Availability[]>([])
  const [date, setDate] = useState(todayKey())
  const [serviceId, setServiceId] = useState('')
  const [durationHours, setDurationHours] = useState(1)
  const [courtPreference, setCourtPreference] = useState<number | null>(null)
  const [selectedHour, setSelectedHour] = useState<number | null>(null)
  const [step, setStep] = useState(1)
  const [loading, setLoading] = useState(true)
  const [availabilityLoading, setAvailabilityLoading] = useState(false)
  const [realtimeConnected, setRealtimeConnected] = useState(false)
  const [error, setError] = useState('')
  const [connectionMessage, setConnectionMessage] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [customer, setCustomer] = useState({ name: '', email: '', phone: '', notes: '' })
  const [statusToken, setStatusToken] = useState('')

  const selectedService = services.find((service) => service.id === serviceId)
  const selectedHours = hours.find((item) => item.day_of_week === dateFromKey(date).getDay())
  const openingHour = selectedHours ? Number(selectedHours.open_time.slice(0, 2)) : 6
  const closingHour = selectedHours ? Number(selectedHours.close_time.slice(0, 2)) : 24
  const selectedEnd = selectedHour === null ? null : selectedHour + durationHours
  const dateLabel = dateFromKey(date).toLocaleDateString('en-PH', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })

  const loadAvailability = async (showLoading = false) => {
    if (!supabase) return
    if (showLoading) setAvailabilityLoading(true)
    const { data, error: queryError } = await supabase.rpc('get_public_availability', { p_date: date })
    if (queryError) {
      setError('Availability could not be loaded. Please try again.')
    } else {
      setAvailability((data ?? []) as Availability[])
      setError('')
    }
    if (showLoading) setAvailabilityLoading(false)
  }

  useEffect(() => {
    if (!supabase) {
      setLoading(false)
      return
    }
    let active = true
    const loadOptions = async () => {
      const [serviceResult, hoursResult, blockedResult] = await Promise.all([
        supabase.from('services').select('id,name,duration_minutes,price').eq('is_active', true).order('name'),
        supabase.from('business_hours').select('day_of_week,open_time,close_time,is_closed'),
        supabase.from('blocked_dates').select('date'),
      ])
      if (!active) return
      const queryError = serviceResult.error || hoursResult.error || blockedResult.error
      if (queryError) setError(`Booking options could not be loaded: ${queryError.message}`)
      else {
        const serviceRows = (serviceResult.data ?? []) as Service[]
        setServices(serviceRows)
        setServiceId(serviceRows[0]?.id ?? '')
        setHours((hoursResult.data ?? []) as BusinessHours[])
        setBlockedDates(new Set((blockedResult.data ?? []).map((item) => item.date)))
      }
      setLoading(false)
    }
    void loadOptions()
    return () => { active = false }
  }, [supabase])

  useEffect(() => {
    if (!supabase || loading || !selectedHours || selectedHours.is_closed || blockedDates.has(date)) return
    void loadAvailability(true)
    const channel = supabase.channel(`availability:${date}`)
      .on('broadcast', { event: 'availability_changed' }, () => { void loadAvailability() })
      .subscribe((state) => {
        const connected = state === 'SUBSCRIBED'
        setRealtimeConnected(connected)
        setConnectionMessage(connected ? '' : 'Live updates are reconnecting; availability will refresh automatically.')
        if (connected) void loadAvailability()
      })
    const refreshTimer = window.setInterval(() => { void loadAvailability() }, 20000)
    return () => {
      window.clearInterval(refreshTimer)
      void supabase.removeChannel(channel)
    }
  }, [supabase, date, loading, selectedHours?.is_closed, blockedDates])

  const availableCourtFor = (hour: number) => {
    const start = hour * 60
    const end = (hour + durationHours) * 60
    const statusForCourt = (court: number) => availability.some((item) =>
      item.court_number === court &&
      timeMinutes(item.start_time) < end &&
      timeMinutes(item.end_time) > start,
    )
    if (courtPreference !== null) return statusForCourt(courtPreference) ? null : courtPreference
    return courts.find((court) => !statusForCourt(court)) ?? null
  }

  const statusForHour = (hour: number): 'available' | 'pending' | 'booked' => {
    if (availableCourtFor(hour) !== null) return 'available'
    const start = hour * 60
    const end = (hour + durationHours) * 60
    const overlaps = availability.filter((item) =>
      (courtPreference === null || item.court_number === courtPreference) &&
      timeMinutes(item.start_time) < end &&
      timeMinutes(item.end_time) > start,
    )
    return overlaps.some((item) => item.status === 'pending') ? 'pending' : 'booked'
  }

  const slots = useMemo(() => Array.from(
    { length: Math.max(0, closingHour - openingHour) },
    (_, index) => openingHour + index,
  ), [openingHour, closingHour])

  const submitBooking = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!supabase || !selectedService || selectedHour === null) return
    const assignedCourt = availableCourtFor(selectedHour)
    if (assignedCourt === null) {
      setError('This slot was just taken, please pick another time.')
      await loadAvailability(true)
      setStep(2)
      return
    }
    setSubmitting(true)
    setError('')
    const token = crypto.randomUUID()
    const { error: insertError } = await supabase.from('bookings').insert({
      customer_name: customer.name.trim(),
      customer_email: customer.email.trim(),
      customer_phone: customer.phone.trim(),
      service_id: selectedService.id,
      court_number: assignedCourt,
      booking_date: date,
      start_time: `${String(selectedHour).padStart(2, '0')}:00`,
      end_time: `${String(selectedHour + durationHours).padStart(2, '0')}:00`,
      notes: customer.notes.trim(),
      customer_access_token: token,
    })
    setSubmitting(false)
    if (insertError) {
      const conflict = insertError.code === '23P01' || insertError.code === '23505'
      setError(conflict
        ? 'This slot was just taken, please pick another time.'
        : insertError.message.includes('future') ? 'Choose a future date and time.'
          : insertError.message.includes('blocked') ? 'This date is unavailable. Please choose another date.'
            : `Your request could not be submitted: ${insertError.message}`)
      if (conflict) {
        setStep(2)
        await loadAvailability(true)
      }
      return
    }
    setStatusToken(token)
    setStep(4)
  }

  if (!supabase) {
    return <main className="booking-shell"><div className="booking-page"><section className="success-card"><div className="section-kicker">SETUP REQUIRED</div><h2>Connect <em>Supabase.</em></h2><p>Add SUPABASE_URL and SUPABASE_ANON_KEY to your environment, then restart the app.</p></section></div></main>
  }

  return (
    <main className="booking-shell">
      <header className="booking-topbar"><div className="booking-topbar-inner"><BrandLink /><div className="booking-topbar-meta"><span className="booking-live"><i /> Court reservation</span><small><MapPin aria-hidden="true" /> Castillejos, Zambales <b>·</b> Open 6 AM–12 MN</small></div></div></header>
      <div className="booking-page">
        <div className="booking-header"><Link className="back-link" href="/"><ArrowLeft aria-hidden="true" /> Back to RALLY 7</Link><div className="section-kicker">YOUR NEXT GAME STARTS HERE</div><h1>Book your <em>court.</em></h1><p>Pick your play, choose a time, and we&apos;ll see you out there.</p></div>
        {step < 4 && <nav className="stepper-desktop" aria-label="Booking steps">{['Service', 'Date & court', 'Your details'].map((label, index) => <button type="button" key={label} className={`step-item ${step === index + 1 ? 'active' : ''} ${step > index + 1 ? 'complete' : ''}`} onClick={() => step > index + 1 && setStep(index + 1)} disabled={step <= index + 1}><span>{step > index + 1 ? <Check aria-hidden="true" /> : index + 1}</span><b>{label}</b></button>)}</nav>}
        {loading ? <div className="availability-state" role="status">Loading booking options…</div> : step < 4 ? (
          <div className="wizard-layout">
            <section className="wizard-main" aria-live="polite">
              {step === 1 && <div className="wizard-step step-content"><div className="step-title"><span>01 / BOOKING SERVICE</span><h2>Who&apos;s playing?</h2><p>Choose the rate that fits your session.</p></div>{error && <p className="availability-error" role="alert">{error}</p>}{services.length === 0 && !error && <div className="availability-state">No services are currently available.</div>}<div className="type-grid">{services.map((service, index) => <button key={service.id} type="button" className={`type-card ${serviceId === service.id ? 'selected' : ''}`} onClick={() => setServiceId(service.id)} aria-pressed={serviceId === service.id}><span className="type-number">0{index + 1}</span><strong>{service.name}</strong><span>{service.duration_minutes} minute session</span><b>{priceLabel(service.price)} <small>/ hour</small></b>{serviceId === service.id && <span className="selected-check"><Check aria-hidden="true" /></span>}</button>)}</div><div className="duration-panel"><div><span className="mini-label">COURT TIME</span><strong><span>{durationHours}</span> {durationHours === 1 ? 'hour' : 'hours'}</strong><small>Reserve for 1–8 consecutive hours</small></div><div className="counter"><button type="button" aria-label="Remove one hour" onClick={() => setDurationHours((value) => Math.max(1, value - 1))} disabled={durationHours <= 1}>−</button><output>{durationHours}</output><button type="button" aria-label="Add one hour" onClick={() => setDurationHours((value) => Math.min(8, value + 1))} disabled={durationHours >= 8}>+</button></div></div><div className="wizard-actions"><span className="helper-text">{selectedService ? `Selected: ${selectedService.name}` : 'Select a service to continue.'}</span><button type="button" className="button button-primary" disabled={!selectedService} onClick={() => setStep(2)}>Choose a date <ArrowRight aria-hidden="true" /></button></div></div>}
              {step === 2 && <div className="wizard-step step-content"><div className="step-title"><span>02 / DATE & COURT</span><h2>Find your time.</h2><p>Pick an open date and the court you want.</p></div><div className="court-picker"><div className="court-picker-label-row"><span className="court-picker-label">CHOOSE A COURT</span><small>{courtPreference === null ? 'Any available court' : `Court ${courtPreference}`}</small></div><div className="court-picker-options"><button type="button" className={`court-pill ${courtPreference === null ? 'selected' : ''}`} onClick={() => { setCourtPreference(null); setSelectedHour(null) }}>Any available court</button>{courts.map((court) => <button type="button" className={`court-pill ${courtPreference === court ? 'selected' : ''}`} onClick={() => { setCourtPreference(court); setSelectedHour(null) }} key={court} aria-pressed={courtPreference === court}>Court {court}</button>)}</div></div><CalendarPicker date={date} blockedDates={blockedDates} onSelect={(value) => { setDate(value); setSelectedHour(null); setError('') }} /><div className="slot-heading"><div><span className="mini-label">OPENING HOURS</span><strong>{selectedHours && !selectedHours.is_closed ? `${timeLabel(openingHour)} — ${timeLabel(closingHour)}` : 'Closed'}</strong></div><span><i className="available-dot" /> Available <i className="pending-dot" /> Pending <i className="booked-dot" /> Booked</span></div><p className="availability-caption">Showing start times for {durationHours} {durationHours === 1 ? 'hour' : 'hours'} on {dateFromKey(date).toLocaleDateString('en-PH', { month: 'short', day: 'numeric' })}.</p>{availabilityLoading && <div className="availability-state" role="status">Loading live availability…</div>}{connectionMessage && <p className="availability-warning" role="status">{connectionMessage}</p>}{error && <p className="availability-error" role="alert">{error}</p>}{!selectedHours || selectedHours.is_closed || blockedDates.has(date) ? <div className="availability-state">{!selectedHours ? 'Business hours are unavailable for this date.' : blockedDates.has(date) ? 'This date is blocked. Please choose another date.' : 'No bookings are available on this date.'}</div> : slots.length === 0 ? <div className="availability-state">No time slots are available.</div> : <div className="slots-grid" role="group" aria-label="Court start times">{slots.map((hour) => { const status = statusForHour(hour); const closing = hour + durationHours > closingHour; const past = date === todayKey() && hour <= new Date().getHours(); const disabled = closing || past || status !== 'available' || availabilityLoading || Boolean(error); return <button key={hour} type="button" className={`${selectedHour === hour ? 'slot-selected' : ''} ${status !== 'available' ? `slot-${status}` : ''} ${hour >= 18 ? 'night-slot' : ''}`} onClick={() => { setSelectedHour(hour); setError('') }} disabled={disabled} title={closing ? 'This session would run past closing time.' : status === 'pending' ? 'A request is awaiting confirmation.' : status === 'booked' ? 'This time is booked.' : `Court time available${hour >= 18 ? ' for night play' : ''}`} aria-label={`${timeLabel(hour)} start, ${status}${past ? ', in the past' : ''}`} aria-pressed={selectedHour === hour}>{hour >= 18 && <span className="night-play" aria-label="Night play"><Moon aria-hidden="true" /></span>}{timeLabel(hour)}{status === 'pending' && <small>Pending</small>}</button> })}</div>}<p className="availability-caption">Pending requests temporarily hold the slot while staff review them. If a request is declined, the time opens again automatically.</p><p className="closing-note"><Clock3 aria-hidden="true" /> We close at <strong>{timeLabel(closingHour)}.</strong></p><div className="wizard-actions"><button type="button" className="button button-outline" onClick={() => setStep(1)}><ArrowLeft aria-hidden="true" /> Back</button><button type="button" className="button button-primary" onClick={() => setStep(3)} disabled={selectedHour === null || !realtimeConnected && availabilityLoading}>Your details <ArrowRight aria-hidden="true" /></button></div><span className={`availability-connection ${realtimeConnected ? 'is-connected' : ''}`}><i /> {realtimeConnected ? 'Live availability connected' : 'Live connection unavailable; latest loaded status shown'}</span></div>}
              {step === 3 && <div className="wizard-step step-content"><div className="step-title"><span>03 / YOUR DETAILS</span><h2>Who&apos;s on the booking?</h2><p>We&apos;ll use these details for your court request.</p></div><form className="details-form" onSubmit={submitBooking} noValidate><label>Full name<input autoComplete="name" minLength={2} maxLength={80} required value={customer.name} onChange={(event) => setCustomer({ ...customer, name: event.target.value })} placeholder="e.g. Mia Santos" /></label><label>Email address<input type="email" autoComplete="email" maxLength={254} required value={customer.email} onChange={(event) => setCustomer({ ...customer, email: event.target.value })} placeholder="you@example.com" /></label><label>Mobile number<input type="tel" autoComplete="tel" minLength={7} maxLength={32} required value={customer.phone} onChange={(event) => setCustomer({ ...customer, phone: event.target.value })} placeholder="09XX XXX XXXX" /></label><label>Anything we should know? <span>(optional)</span><textarea rows={3} maxLength={300} value={customer.notes} onChange={(event) => setCustomer({ ...customer, notes: event.target.value })} placeholder="Add a note for the court team" /></label><div className="details-review"><div className="review-card"><div className="review-heading"><span>BOOKING REVIEW</span><strong>{selectedService ? priceLabel(selectedService.price * durationHours) : ''}</strong></div><div className="payment-court"><span>COURT</span><strong>{courtPreference === null ? `Any available (currently Court ${availableCourtFor(selectedHour ?? openingHour) ?? '—'})` : `Court ${courtPreference}`}</strong></div><div className="review-row"><span>Service</span><strong>{selectedService?.name}</strong></div><div className="review-row"><span>Date</span><strong>{dateLabel}</strong></div><div className="review-row"><span>Play time</span><strong>{selectedHour === null ? '' : `${timeLabel(selectedHour)} – ${timeLabel(selectedEnd ?? selectedHour)}`}</strong></div><div className="review-row"><span>Duration</span><strong>{durationHours} {durationHours === 1 ? 'hour' : 'hours'}</strong></div></div></div>{error && <p className="availability-error" role="alert">{error}</p>}<div className="wizard-actions"><button type="button" className="button button-outline" onClick={() => setStep(2)}><ArrowLeft aria-hidden="true" /> Back</button><button type="submit" className="button button-primary" disabled={submitting}>{submitting ? 'Submitting…' : 'Submit booking request'} <ArrowRight aria-hidden="true" /></button></div></form></div>}
            </section>
            <aside className="order-summary"><div className="summary-content"><h3>Your court summary</h3><div className="summary-row"><span>{selectedService?.name ?? 'Choose a service'}</span><strong>{selectedService ? priceLabel(selectedService.price * durationHours) : ''}</strong></div><div className="summary-row"><span>{durationHours} {durationHours === 1 ? 'hour' : 'hours'}</span><strong>{selectedService ? `${priceLabel(selectedService.price)}/hr` : ''}</strong></div>{selectedHour !== null && <div className="summary-row summary-court"><span><MapPin aria-hidden="true" /> Court assignment</span><strong>{availableCourtFor(selectedHour) ? `Court ${availableCourtFor(selectedHour)}` : 'Unavailable'}</strong></div>}<div className="summary-total"><span>Total</span><strong>{selectedService ? priceLabel(selectedService.price * durationHours) : '—'}</strong></div><span className="summary-note"><ShieldCheck aria-hidden="true" /> Request is confirmed after staff approval</span></div></aside>
          </div>
        ) : <section className="success-card pending-confirmation"><div className="success-icon"><CalendarDays aria-hidden="true" /></div><div className="section-kicker">REQUEST RECEIVED</div><h2>Booking <em>pending.</em></h2><p>Your request is in the staff queue. This time is temporarily held and will reopen if the request is declined.</p><div className="review-card"><div className="review-heading"><span>REQUEST STATUS</span><strong>Pending</strong></div><div className="review-row"><span>Service</span><strong>{selectedService?.name}</strong></div><div className="review-row"><span>Date</span><strong>{dateLabel}</strong></div><div className="review-row"><span>Time</span><strong>{selectedHour === null ? '' : `${timeLabel(selectedHour)} – ${timeLabel(selectedEnd ?? selectedHour)}`}</strong></div><div className="review-row"><span>Customer update</span><strong>Live status page</strong></div></div><div className="success-actions"><Link className="button button-primary" href={`/booking-status/${statusToken}`}>View booking status <ArrowRight aria-hidden="true" /></Link><Link className="button button-outline" href="/book">Book another session</Link></div><span className="demo-disclaimer"><ShieldCheck aria-hidden="true" /> Save this status link to check staff approval.</span></section>}
      </div>
      <footer className="booking-footer"><BrandLink /><span><MapPin aria-hidden="true" /> Castillejos, Zambales · Open daily 6 AM–12 MN</span></footer>
    </main>
  )
}
