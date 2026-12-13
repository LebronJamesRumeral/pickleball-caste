'use client'

import Link from 'next/link'
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { ArrowLeft, ArrowRight, CalendarDays, Check, Clock3, MapPin, Moon, QrCode, ShieldCheck, Upload } from 'lucide-react'
import { BrandLink } from '@/components/landing/site'
import { PickleballLoader } from '@/components/ui/pickleball-loader'
import { useToast } from '@/components/ui/toast-provider'
import { getSupabaseClient } from '@/lib/supabase'

type Service = { id: string; name: string; duration_minutes: number; price: number }
type BusinessHours = { day_of_week: number; open_time: string; close_time: string; is_closed: boolean }
type Availability = { booking_date: string; start_time: string; end_time: string; status: 'pending' | 'approved'; court_number: number }
type BookingFieldErrors = { name?: string; email?: string; phone?: string }

const courts = Array.from({ length: 7 }, (_, index) => index + 1)
const PAYMENT_QR_FALLBACK_SRC = '/payment-qr.png'
const PAYMENT_QR_SRC = process.env.NEXT_PUBLIC_PAYMENT_QR_SRC?.trim() || PAYMENT_QR_FALLBACK_SRC
const isValidEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())
const isValidPhilippineMobile = (value: string) => /^(09\d{9}|\+639\d{9})$/.test(value.replace(/[\s-]/g, ''))
const validateBookingDetails = (details: { name: string; email: string; phone: string }): BookingFieldErrors => ({
  ...(details.name.trim().length < 2 ? { name: 'Enter a name with at least 2 characters.' } : {}),
  ...(!isValidEmail(details.email) ? { email: 'Enter a valid email address.' } : {}),
  ...(!isValidPhilippineMobile(details.phone) ? { phone: 'Enter a valid Philippine mobile number.' } : {}),
})
const manilaDateAndHour = (date = new Date()) => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date)
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value ?? ''
  return {
    date: `${part('year')}-${part('month')}-${part('day')}`,
    hour: Number(part('hour')),
  }
}
const todayKey = () => manilaDateAndHour().date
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
  const toast = useToast()
  const [services, setServices] = useState<Service[]>([])
  const [hours, setHours] = useState<BusinessHours[]>([])
  const [blockedDates, setBlockedDates] = useState<Set<string>>(new Set())
  const [availability, setAvailability] = useState<Availability[]>([])
  const [date, setDate] = useState(todayKey())
  const [serviceId, setServiceId] = useState('')
  const [durationHours, setDurationHours] = useState(1)
  const [courtPreference, setCourtPreference] = useState<number | null>(null)
  const [assignedCourt, setAssignedCourt] = useState<number | null>(null)
  const [selectedHour, setSelectedHour] = useState<number | null>(null)
  const [step, setStep] = useState(1)
  const [loading, setLoading] = useState(true)
  const [availabilityLoading, setAvailabilityLoading] = useState(false)
  const [realtimeConnected, setRealtimeConnected] = useState(false)
  const [error, setError] = useState('')
  const [connectionMessage, setConnectionMessage] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const bookingSubmissionInFlight = useRef(false)
  const [customer, setCustomer] = useState({ name: '', email: '', phone: '', notes: '' })
  const [fieldErrors, setFieldErrors] = useState<BookingFieldErrors>({})
  const [statusToken, setStatusToken] = useState('')
  const [proofFile, setProofFile] = useState<File | null>(null)
  const [proofPreview, setProofPreview] = useState('')
  const [uploadedProofPath, setUploadedProofPath] = useState('')
  const [paymentQrSrc, setPaymentQrSrc] = useState(PAYMENT_QR_SRC)
  const [paymentQrUnavailable, setPaymentQrUnavailable] = useState(false)
  const [clockNow, setClockNow] = useState(() => Date.now())
  const firstRender = useRef(true)

  const selectedService = services.find((service) => service.id === serviceId)
  const selectedHours = hours.find((item) => item.day_of_week === dateFromKey(date).getDay())
  const openingHour = selectedHours ? Number(selectedHours.open_time.slice(0, 2)) : 6
  const closingHour = selectedHours ? Number(selectedHours.close_time.slice(0, 2)) : 24
  const selectedEnd = selectedHour === null ? null : selectedHour + durationHours
  const dateLabel = dateFromKey(date).toLocaleDateString('en-PH', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
  const manilaNow = manilaDateAndHour(new Date(clockNow))

  useEffect(() => {
    let interval: number | undefined
    const timeout = window.setTimeout(() => {
      setClockNow(Date.now())
      interval = window.setInterval(() => setClockNow(Date.now()), 60_000)
    }, 60_000 - (Date.now() % 60_000))
    return () => {
      window.clearTimeout(timeout)
      if (interval !== undefined) window.clearInterval(interval)
    }
  }, [])

  useEffect(() => {
    if (!proofFile) {
      setProofPreview('')
      return
    }
    const previewUrl = URL.createObjectURL(proofFile)
    setProofPreview(previewUrl)
    return () => URL.revokeObjectURL(previewUrl)
  }, [proofFile])

  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false
      return
    }
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }, [step])

  const loadAvailability = async (showLoading = false) => {
    if (!supabase) return
    if (showLoading) setAvailabilityLoading(true)
    const { data, error: queryError } = await supabase.rpc('get_public_availability', { p_date: date })
    if (queryError) {
      setError('Availability could not be loaded. Please try again.')
      toast('error', 'Live availability could not be refreshed. Please try again.')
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
      const refreshWhenVisible = () => {
        if (document.visibilityState === 'visible') void loadAvailability()
      }
      document.addEventListener('visibilitychange', refreshWhenVisible)
      window.addEventListener('focus', refreshWhenVisible)
      return () => {
        window.clearInterval(refreshTimer)
        document.removeEventListener('visibilitychange', refreshWhenVisible)
        window.removeEventListener('focus', refreshWhenVisible)
        void supabase.removeChannel(channel)
      }
  }, [supabase, date, loading, selectedHours?.is_closed, blockedDates])

  const availableCourtsFor = (hour: number) => {
    const start = hour * 60
    const end = (hour + durationHours) * 60
    const requestedCourts = courtPreference === null ? courts : [courtPreference]
    return requestedCourts.filter((court) => !availability.some((item) =>
      item.court_number === court &&
      timeMinutes(item.start_time) < end &&
      timeMinutes(item.end_time) > start,
    ))
  }

  const availableCourtFor = (hour: number) => {
    return availableCourtsFor(hour)[0] ?? null
  }

  const statusForHour = (hour: number): 'available' | 'pending' | 'booked' => {
    if (availableCourtsFor(hour).length > 0) return 'available'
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

  useEffect(() => {
    if (selectedHour === null || (step !== 2 && step !== 3) || availabilityLoading) return
    const isPast = date < manilaNow.date
      || (date === manilaNow.date && selectedHour <= manilaNow.hour)
    if (!isPast && availableCourtFor(selectedHour) !== null) return

    setSelectedHour(null)
    if (step === 3) setStep(2)
    setError('That time was just taken. Please pick another.')
    toast('info', 'That time is no longer available. Please choose another court or time.')
  }, [availability, availabilityLoading, courtPreference, date, durationHours, manilaNow.date, manilaNow.hour, selectedHour, step, toast])

  const friendlyBookingError = (message: string) => message.includes('This booking is locked')
    ? 'This session has ended, so the booking can no longer be changed.'
    : message

  const submitBooking = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const validationErrors = validateBookingDetails(customer)
    setFieldErrors(validationErrors)
    if (Object.keys(validationErrors).length > 0) return
    if (!supabase || !selectedService || selectedHour === null || bookingSubmissionInFlight.current) return
    const assignedCourtNumber = availableCourtFor(selectedHour)
    if (assignedCourtNumber === null) {
      setError('That time was just taken. Please pick another.')
      toast('error', 'That court was just taken. Please choose an available court or time.')
      await loadAvailability(true)
      setStep(2)
      return
    }
    bookingSubmissionInFlight.current = true
    setSubmitting(true)
    setError('')
    const token = crypto.randomUUID()
    const { error: insertError } = await supabase.from('bookings').insert({
      customer_name: customer.name.trim(),
      customer_email: customer.email.trim(),
      customer_phone: customer.phone.trim(),
      service_id: selectedService.id,
      court_number: assignedCourtNumber,
      booking_date: date,
      start_time: `${String(selectedHour).padStart(2, '0')}:00`,
      end_time: `${String(selectedHour + durationHours).padStart(2, '0')}:00`,
      notes: customer.notes.trim(),
      customer_access_token: token,
    })
    setSubmitting(false)
    bookingSubmissionInFlight.current = false
    if (insertError) {
      const conflict = insertError.code === '23P01'
      const duplicate = insertError.code === '23505'
      if (conflict || duplicate) {
        setSelectedHour(null)
        setStep(2)
        await loadAvailability(true)
        const message = conflict
          ? 'Another customer just booked that court and time. Your request was not submitted. Please choose an available court or time.'
          : 'A booking request already exists for this time. Your request was not submitted. Check your booking status or choose another time.'
        setError(message)
        toast('error', message)
      } else {
        const message = insertError.message.includes('future') ? 'Choose a future date and time.'
          : insertError.message.includes('blocked') ? 'This date is unavailable. Please choose another date.'
            : `Your request could not be submitted: ${friendlyBookingError(insertError.message)}`
        setError(message)
        toast('error', message)
      }
      return
    }
    setAssignedCourt(assignedCourtNumber)
    setStatusToken(token)
    setStep(4)
    toast('success', 'Your booking request was submitted successfully.')
  }

  const selectProofFile = (file: File | undefined) => {
    setError('')
    setUploadedProofPath('')
    if (!file) {
      setProofFile(null)
      return
    }
    if (!['image/jpeg', 'image/png'].includes(file.type)) {
      setProofFile(null)
      setError('Choose a JPG or PNG image.')
      return
    }
    if (file.size > 5 * 1024 * 1024) {
      setProofFile(null)
      setError('The image must be 5 MB or smaller.')
      return
    }
    setProofFile(file)
  }

  const submitPaymentProof = async () => {
    if (!supabase || !statusToken || !proofFile) return
    setSubmitting(true)
    setError('')
    let storagePath = uploadedProofPath
    if (!storagePath) {
      const extension = proofFile.type === 'image/png' ? 'png' : 'jpg'
      storagePath = `${statusToken}/${crypto.randomUUID()}.${extension}`
      const { error: uploadError } = await supabase.storage
        .from('payment-proofs')
        .upload(storagePath, proofFile, { contentType: proofFile.type, upsert: false })
      if (uploadError) {
        setSubmitting(false)
        setError(`The proof image could not be uploaded: ${uploadError.message}`)
        toast('error', `The proof image could not be uploaded: ${uploadError.message}`)
        return
      }
      setUploadedProofPath(storagePath)
    }
    const { error: proofError } = await supabase.rpc('submit_booking_payment_proof', {
      p_access_token: statusToken,
      p_storage_path: storagePath,
      p_content_type: proofFile.type,
      p_file_size_bytes: proofFile.size,
    })
    setSubmitting(false)
    if (proofError) {
      const cleanup = await supabase.storage.from('payment-proofs').remove([storagePath])
      setUploadedProofPath('')
      const friendlyError = friendlyBookingError(proofError.message)
      const retryMessage = cleanup.error
        ? `The proof could not be submitted: ${friendlyError} Please retry; the uploaded file may need to be removed by staff.`
        : `The proof could not be submitted: ${friendlyError} The uploaded file was removed. Please retry.`
      setError(retryMessage)
      toast('error', retryMessage)
      return
    }
    setStep(5)
    toast('success', 'Payment proof submitted. Staff will review your request.')
  }

  if (!supabase) {
    return <main className="booking-shell"><div className="booking-page"><section className="success-card"><div className="section-kicker">SETUP REQUIRED</div><h2>Connect <em>Supabase.</em></h2><p>Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY to your .env.local file, then restart the app.</p></section></div></main>
  }

  return (
    <main className={`booking-shell live-booking-page ${step === 4 ? 'payment-flow-shell' : ''}`}>
      <header className="booking-topbar"><div className="booking-topbar-inner"><BrandLink /><div className="booking-topbar-meta"><span className="booking-live"><i /> Court reservation</span><small><MapPin aria-hidden="true" /> Castillejos, Zambales <b>·</b> Open 6 AM–12 MN</small></div></div></header>
      <div className="booking-page">
        <div className="booking-header"><Link className="back-link" href="/"><ArrowLeft aria-hidden="true" /> Back to RALLY 7</Link><div className="section-kicker">YOUR NEXT GAME STARTS HERE</div><h1>Book your <em>court.</em></h1><p>Pick your play, choose a time, and we&apos;ll see you out there.</p></div>
        {step <= 4 && <nav className="stepper-desktop" aria-label="Booking steps">{['Service', 'Date & court', 'Your details', 'Payment'].map((label, index) => <button type="button" key={label} className={`step-item ${step === index + 1 ? 'active' : ''} ${step > index + 1 ? 'complete' : ''}`} onClick={() => step > index + 1 && setStep(index + 1)} disabled={step <= index + 1} aria-current={step === index + 1 ? 'step' : undefined}><span>{step > index + 1 ? <Check aria-hidden="true" /> : index + 1}</span><b>{label}</b></button>)}</nav>}
        {loading ? <PickleballLoader variant="section" message="Loading booking options…" /> : step <= 4 ? (
          <div className={`wizard-layout ${step === 4 ? 'payment-wizard-layout' : ''}`}>
            <section className={`wizard-main ${step === 4 ? 'payment-wizard-main' : ''}`} aria-live="polite">
              {step === 1 && <div className="wizard-step step-content"><div className="step-title"><span>01 / BOOKING SERVICE</span><h2>Who&apos;s playing?</h2><p>Choose the rate that fits your session.</p></div>{error && <p className="availability-error" role="alert">{error}</p>}{services.length === 0 && !error && <div className="availability-state">No services are currently available.</div>}<div className="type-grid">{services.map((service, index) => <button key={service.id} type="button" className={`type-card ${serviceId === service.id ? 'selected' : ''}`} onClick={() => setServiceId(service.id)} aria-pressed={serviceId === service.id}><span className="type-number">0{index + 1}</span><strong>{service.name}</strong><span>{service.duration_minutes} minute session</span><b>{priceLabel(service.price)} <small>/ hour</small></b>{serviceId === service.id && <span className="selected-check"><Check aria-hidden="true" /></span>}</button>)}</div><div className="duration-panel"><div><span className="mini-label">COURT TIME</span><strong><span>{durationHours}</span> {durationHours === 1 ? 'hour' : 'hours'}</strong><small>Reserve for 1–8 consecutive hours</small></div><div className="counter"><button type="button" aria-label="Remove one hour" onClick={() => setDurationHours((value) => Math.max(1, value - 1))} disabled={durationHours <= 1}>−</button><output>{durationHours}</output><button type="button" aria-label="Add one hour" onClick={() => setDurationHours((value) => Math.min(8, value + 1))} disabled={durationHours >= 8}>+</button></div></div><div className="wizard-actions"><span className="helper-text">{selectedService ? `Selected: ${selectedService.name}` : 'Select a service to continue.'}</span><button type="button" className="button button-primary" disabled={!selectedService} onClick={() => setStep(2)}>Choose a date <ArrowRight aria-hidden="true" /></button></div></div>}
              {step === 2 && <div className="wizard-step step-content">
                <div className="step-title"><span>02 / DATE & COURT</span><h2>Find your time.</h2><p>Pick an open date and the court you want.</p></div>
                <div className="court-picker">
                  <div className="court-picker-label-row"><span className="court-picker-label">CHOOSE A COURT</span><small>{courtPreference === null ? 'Any available court' : `Court ${courtPreference}`}</small></div>
                  <div className="court-picker-options">
                    <button type="button" className={`court-pill ${courtPreference === null ? 'selected' : ''}`} onClick={() => { setCourtPreference(null); setSelectedHour(null) }}>Any available court</button>
                    {courts.map((court) => <button type="button" className={`court-pill ${courtPreference === court ? 'selected' : ''}`} onClick={() => { setCourtPreference(court); setSelectedHour(null) }} key={court} aria-pressed={courtPreference === court}>Court {court}</button>)}
                  </div>
                </div>
                <CalendarPicker date={date} blockedDates={blockedDates} onSelect={(value) => { setDate(value); setSelectedHour(null); setError('') }} />
                <div className="slot-heading">
                  <div><span className="mini-label">OPENING HOURS</span><strong>{selectedHours && !selectedHours.is_closed ? `${timeLabel(openingHour)} — ${timeLabel(closingHour)}` : 'Closed'}</strong></div>
                  <span><i className="available-dot" /> Available <i className="pending-dot" /> Pending <i className="booked-dot" /> Booked</span>
                </div>
                <p className="availability-caption">Showing start times for {durationHours} {durationHours === 1 ? 'hour' : 'hours'} on {dateFromKey(date).toLocaleDateString('en-PH', { month: 'short', day: 'numeric' })}. Court numbers under each time show which courts are free for the full selected duration.</p>
                {availabilityLoading && <PickleballLoader variant="section" message="Loading live availability…" />}
                {connectionMessage && <p className="availability-warning" role="status">{connectionMessage}</p>}
                {error && <p className="availability-error" role="alert">{error}</p>}
                {!selectedHours || selectedHours.is_closed || blockedDates.has(date)
                  ? <div className="availability-state">{!selectedHours ? 'Business hours are unavailable for this date.' : blockedDates.has(date) ? 'This date is blocked. Please choose another date.' : 'No bookings are available on this date.'}</div>
                  : slots.length === 0
                    ? <div className="availability-state">No time slots are available.</div>
                    : <div className="slots-grid" role="group" aria-label="Court start times">
                      {slots.map((hour) => {
                        const status = statusForHour(hour)
                        const availableCourts = availableCourtsFor(hour)
                        const closing = hour + durationHours > closingHour
                        const past = date < manilaNow.date || (date === manilaNow.date && hour <= manilaNow.hour)
                        const disabled = closing || past || status !== 'available' || availabilityLoading || Boolean(error)
                        const availabilityLabel = closing
                          ? 'Outside hours'
                          : past
                            ? 'Past time'
                            : availabilityLoading
                              ? 'Checking…'
                              : availableCourts.length > 0
                                ? `${courtPreference === null ? 'Courts' : 'Court'} ${availableCourts.join(', ')}`
                                : status === 'pending' ? 'Pending approval' : 'Booked'
                        return (
                          <button key={hour} type="button" className={`${selectedHour === hour ? 'slot-selected' : ''} ${status !== 'available' ? `slot-${status}` : ''} ${hour >= 18 ? 'night-slot' : ''}`} onClick={() => { setSelectedHour(hour); setError('') }} disabled={disabled} title={closing ? 'This session would run past closing time.' : status === 'pending' ? 'A request is awaiting confirmation.' : status === 'booked' ? 'This time is booked.' : `Available on ${availableCourts.map((court) => `Court ${court}`).join(', ')}${hour >= 18 ? ' for night play' : ''}`} aria-label={`${timeLabel(hour)} start, ${availabilityLabel}${past ? ', in the past' : ''}`} aria-pressed={selectedHour === hour}>
                            {hour >= 18 && <span className="night-play" aria-label="Night play"><Moon aria-hidden="true" /></span>}
                            {timeLabel(hour)}
                            <small className="slot-availability">{availabilityLabel}</small>
                          </button>
                        )
                      })}
                    </div>}
                <p className="availability-caption">Pending requests temporarily hold their specific court for the entire booking duration, just like approved bookings. If declined, that court opens again automatically.</p>
                <p className="closing-note"><Clock3 aria-hidden="true" /> We close at <strong>{timeLabel(closingHour)}.</strong></p>
                <div className="wizard-actions">
                  <button type="button" className="button button-outline" onClick={() => setStep(1)}><ArrowLeft aria-hidden="true" /> Back</button>
                  <button type="button" className="button button-primary" onClick={() => setStep(3)} disabled={selectedHour === null || !realtimeConnected && availabilityLoading}>Your details <ArrowRight aria-hidden="true" /></button>
                </div>
                <span className={`availability-connection ${realtimeConnected ? 'is-connected' : ''}`}><i /> {realtimeConnected ? 'Live availability connected' : 'Live connection unavailable; latest loaded status shown'}</span>
              </div>}
              {step === 3 && <div className="wizard-step step-content">
                <div className="step-title"><span>03 / YOUR DETAILS</span><h2>Who&apos;s on the booking?</h2><p>We&apos;ll use these details for your court request.</p></div>
                <form className="details-form" onSubmit={submitBooking} noValidate>
                  <label className="details-name-field">
                    <span className="details-label-text">Full name</span>
                    <input id="booking-customer-name" autoComplete="name" minLength={2} maxLength={80} required value={customer.name} aria-invalid={Boolean(fieldErrors.name)} aria-describedby={fieldErrors.name ? 'booking-name-error' : undefined} onChange={(event) => {
                      const name = event.currentTarget.value
                      setCustomer((current) => ({ ...current, name }))
                      if (name.trim().length >= 2) setFieldErrors((current) => ({ ...current, name: undefined }))
                    }} placeholder="e.g. Mia Santos" />
                    {fieldErrors.name && <span className="details-field-error" id="booking-name-error" role="alert">{fieldErrors.name}</span>}
                  </label>
                  <label className="details-email-field">
                    <span className="details-label-text">Email address</span>
                    <input id="booking-customer-email" type="email" autoComplete="email" maxLength={254} required value={customer.email} aria-invalid={Boolean(fieldErrors.email)} aria-describedby={fieldErrors.email ? 'booking-email-error' : undefined} onChange={(event) => {
                      const email = event.currentTarget.value
                      setCustomer((current) => ({ ...current, email }))
                      if (isValidEmail(email)) setFieldErrors((current) => ({ ...current, email: undefined }))
                    }} placeholder="you@example.com" />
                    {fieldErrors.email && <span className="details-field-error" id="booking-email-error" role="alert">{fieldErrors.email}</span>}
                  </label>
                  <label className="details-phone-field">
                    <span className="details-label-text">Mobile number</span>
                    <input id="booking-customer-phone" type="tel" autoComplete="tel" minLength={7} maxLength={32} required value={customer.phone} aria-invalid={Boolean(fieldErrors.phone)} aria-describedby={fieldErrors.phone ? 'booking-phone-error' : undefined} onChange={(event) => {
                      const phone = event.currentTarget.value
                      setCustomer((current) => ({ ...current, phone }))
                      if (isValidPhilippineMobile(phone)) setFieldErrors((current) => ({ ...current, phone: undefined }))
                    }} placeholder="09XX XXX XXXX" />
                    {fieldErrors.phone && <span className="details-field-error" id="booking-phone-error" role="alert">{fieldErrors.phone}</span>}
                  </label>
                  <label className="details-notes-field">
                    <span className="details-label-text">Anything we should know? <span className="details-optional">(optional)</span></span>
                    <textarea rows={3} maxLength={300} value={customer.notes} onChange={(event) => setCustomer({ ...customer, notes: event.target.value })} placeholder="Add a note for the court team" />
                  </label>
                  <div className="details-review">
                    <div className="review-card">
                      <div className="review-heading"><span>BOOKING REVIEW</span><strong>{selectedService ? priceLabel(selectedService.price * durationHours) : ''}</strong></div>
                      <div className="payment-court"><span>COURT</span><strong>{courtPreference === null ? `Any available (currently Court ${availableCourtFor(selectedHour ?? openingHour) ?? '—'})` : `Court ${courtPreference}`}</strong></div>
                      <div className="review-row"><span>Service</span><strong>{selectedService?.name}</strong></div>
                      <div className="review-row"><span>Date</span><strong>{dateLabel}</strong></div>
                      <div className="review-row"><span>Play time</span><strong>{selectedHour === null ? '' : `${timeLabel(selectedHour)} – ${timeLabel(selectedEnd ?? selectedHour)}`}</strong></div>
                      <div className="review-row"><span>Duration</span><strong>{durationHours} {durationHours === 1 ? 'hour' : 'hours'}</strong></div>
                    </div>
                  </div>
                  {error && <p className="availability-error" role="alert">{error}</p>}
                  <div className="wizard-actions">
                    <button type="button" className="button button-outline" onClick={() => setStep(2)}><ArrowLeft aria-hidden="true" /> Back</button>
                    <button type="submit" className="button button-primary booking-submit-button" disabled={submitting}>{submitting ? <><PickleballLoader variant="inline" message="Submitting booking…" /> Submitting…</> : <>Continue to payment <ArrowRight aria-hidden="true" /></>}</button>
                  </div>
                </form>
              </div>}
              {step === 4 && <div className="payment-step step-content" aria-label="Payment proof">
                <div className="payment-step-heading">
                  <div>
                    <span className="section-kicker">04 / PAYMENT</span>
                    <h2>Complete your payment.</h2>
                    <p>Scan the QR, then upload your payment proof for staff verification.</p>
                  </div>
                </div>
                <div className="payment-qr-panel">
                  <span className="payment-qr-label"><QrCode aria-hidden="true" /> PAYMENT QR</span>
                  <div className="payment-qr-image">
                    {paymentQrUnavailable ? (
                      <p className="availability-error" role="alert">Payment QR not available, contact the venue.</p>
                    ) : (
                      <img
                        src={paymentQrSrc}
                        alt="Payment QR code"
                        width={240}
                        height={240}
                        onError={() => {
                          if (paymentQrSrc !== PAYMENT_QR_FALLBACK_SRC) {
                            setPaymentQrSrc(PAYMENT_QR_FALLBACK_SRC)
                          } else {
                            setPaymentQrUnavailable(true)
                          }
                        }}
                      />
                    )}
                  </div>
                  <span className="payment-qr-caption">SCAN TO PAY</span>
                  <span className="payment-amount-label">AMOUNT DUE</span>
                  <strong className="payment-amount">{selectedService ? priceLabel(selectedService.price * durationHours) : '—'}</strong>
                  <span className="payment-qr-brand">RALLY 7 · COURT RESERVATION</span>
                  <span className="payment-reference">Booking ref. R7-{statusToken.slice(0, 8).toUpperCase()}</span>
                  <span className="payment-status"><i /> Awaiting payment</span>
                </div>
                <div className="payment-upload-panel">
                  <label className="payment-proof-input">
                    <span className="payment-panel-label">Proof of payment</span>
                    <span className={`payment-upload-dropzone ${proofFile ? 'has-file' : ''}`}>
                      {proofPreview ? (
                        <img className="payment-proof-preview" src={proofPreview} alt="Selected payment proof preview" />
                      ) : (
                        <span className="payment-upload-placeholder">
                          <Upload aria-hidden="true" />
                          <strong>Choose a screenshot</strong>
                          <small>JPG or PNG · maximum 5 MB</small>
                        </span>
                      )}
                    </span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png"
                      onChange={(event) => {
                        selectProofFile(event.currentTarget.files?.[0])
                        event.currentTarget.value = ''
                      }}
                    />
                  </label>
                  {proofFile && <p className="payment-file-name"><Check aria-hidden="true" /> {proofFile.name}</p>}
                </div>
                <div className="payment-review-panel">
                  <div className="payment-review-heading"><span>BOOKING REVIEW</span><strong>{selectedService ? priceLabel(selectedService.price * durationHours) : '—'}</strong></div>
                  <div className="payment-review-row"><span>Assigned court</span><strong>{assignedCourt === null ? '—' : `Court ${assignedCourt}`}</strong></div>
                  <div className="payment-review-row"><span>Booking rate</span><strong>{selectedService ? `${selectedService.name} · ${priceLabel(selectedService.price)}/hr` : '—'}</strong></div>
                  <div className="payment-review-row"><span>Date</span><strong>{dateLabel}</strong></div>
                  <div className="payment-review-row"><span>Play time</span><strong>{selectedHour === null ? '—' : `${timeLabel(selectedHour)} – ${timeLabel(selectedEnd ?? selectedHour)}`}</strong></div>
                  <div className="payment-review-row"><span>Duration</span><strong>{durationHours} {durationHours === 1 ? 'hour' : 'hours'}</strong></div>
                  <div className="payment-review-row"><span>Extras</span><strong>None</strong></div>
                  <div className="payment-review-total"><span>Total due</span><strong>{selectedService ? priceLabel(selectedService.price * durationHours) : '—'}</strong></div>
                </div>
                {error && <p className="availability-error" role="alert">{error}</p>}
                <div className="payment-actions">
                  <button type="button" className="payment-back-link" onClick={() => setStep(3)}><ArrowLeft aria-hidden="true" /> Back to your details</button>
                  <button type="button" className="button button-primary payment-submit" disabled={!proofFile || submitting} onClick={() => void submitPaymentProof()}>
                    {submitting ? <><PickleballLoader variant="inline" message="Submitting payment proof…" /> Submitting…</> : <>Submit payment proof <ArrowRight aria-hidden="true" /></>}
                  </button>
                </div>
              </div>}
            </section>
            <aside className={`order-summary ${step === 4 ? 'payment-order-summary' : ''}`}>
              {step === 4 ? (
                <div className="payment-summary-content">
                  <h3>Your court summary</h3>
                  <div className="payment-summary-row"><span>Rate</span><strong>{selectedService?.name ?? '—'}</strong></div>
                  <div className="payment-summary-row"><span>Duration</span><strong>{durationHours} × {selectedService ? `${priceLabel(selectedService.price)}/hr` : '—'}</strong></div>
                  <div className="payment-summary-row"><span><MapPin aria-hidden="true" /> Court assignment</span><strong>{assignedCourt === null ? '—' : `Court ${assignedCourt}`}</strong></div>
                  <div className="payment-summary-total"><span>Total</span><strong>{selectedService ? priceLabel(selectedService.price * durationHours) : '—'}</strong></div>
                  <span className="payment-summary-note"><ShieldCheck aria-hidden="true" /> Secure court reservation</span>
                </div>
              ) : (
                <div className="summary-content"><h3>Your court summary</h3><div className="summary-row"><span>{selectedService?.name ?? 'Choose a service'}</span><strong>{selectedService ? priceLabel(selectedService.price * durationHours) : ''}</strong></div><div className="summary-row"><span>{durationHours} {durationHours === 1 ? 'hour' : 'hours'}</span><strong>{selectedService ? `${priceLabel(selectedService.price)}/hr` : ''}</strong></div>{selectedHour !== null && <div className="summary-row summary-court"><span><MapPin aria-hidden="true" /> Court assignment</span><strong>{availableCourtFor(selectedHour) ? `Court ${availableCourtFor(selectedHour)}` : 'Unavailable'}</strong></div>}<div className="summary-total"><span>Total</span><strong>{selectedService ? priceLabel(selectedService.price * durationHours) : '—'}</strong></div><span className="summary-note"><ShieldCheck aria-hidden="true" /> Request is confirmed after staff approval</span></div>
              )}
            </aside>
          </div>
        ) : (
          <section className="payment-submitted success-card" role="status">
            <div className="success-icon"><Check aria-hidden="true" /></div>
            <div className="section-kicker">PAYMENT RECEIVED</div>
            <h2>Proof submitted.</h2>
            <p>Your court slot is held while the RALLY 7 team verifies your payment.</p>
            <div className="payment-submission-ref">
              <span>Booking reference</span>
              <strong>R7-{statusToken.slice(0, 8).toUpperCase()}</strong>
            </div>
            <Link className="button button-primary" href={`/booking-status/${statusToken}`}>View booking status <ArrowRight aria-hidden="true" /></Link>
          </section>
        )}
      </div>
      <footer className="booking-footer"><BrandLink /><span><MapPin aria-hidden="true" /> Castillejos, Zambales · Open daily 6 AM–12 MN</span></footer>
    </main>
  )
}
