'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import { useToast } from '@/components/ui/toast-provider'
import { getSupabaseClient } from '@/lib/supabase'
import type { Availability, BookingAccount, BookingFieldErrors, BookingRate, BusinessHours, CustomerDetails, RoleServiceLink, Service, WizardProgress } from './booking-types'
import { clearWizardProgress, COURTS, dateFromKey, dateLabel as formatDateLabel, isServiceAccessible, isValidEmail, isValidPhilippineMobile, manilaDateAndHour, PAYMENT_QR_FALLBACK_SRC, PAYMENT_QR_SRC, priceLabel, readWizardProgress, safeBookingReturnTo, timeLabel, timeMinutes, todayKey, validateBookingDetails, writeWizardProgress } from './booking-utils'

export function useBookingWizard() {
  const router = useRouter()
  const supabase = getSupabaseClient()
  const toast = useToast()
  const [services, setServices] = useState<Service[]>([])
  const [account, setAccount] = useState<BookingAccount | null>(null)
  const [authReady, setAuthReady] = useState(false)
  const [loginOpen, setLoginOpen] = useState(false)
  const [loginEmail, setLoginEmail] = useState('')
  const [loginPassword, setLoginPassword] = useState('')
  const [showLoginPassword, setShowLoginPassword] = useState(false)
  const [loginLoading, setLoginLoading] = useState(false)
  const [resetLoading, setResetLoading] = useState(false)
  const [loginError, setLoginError] = useState('')
  const [loginNotice, setLoginNotice] = useState('')
  const [bookingRate, setBookingRate] = useState<BookingRate | null>(null)
  const [bookingRateLoading, setBookingRateLoading] = useState(false)
  const [bookingRateError, setBookingRateError] = useState('')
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
  const [selectionNotice, setSelectionNotice] = useState('')
  const [connectionMessage, setConnectionMessage] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const bookingSubmissionInFlight = useRef(false)
  const [customer, setCustomer] = useState({ name: '', email: '', phone: '', notes: '' })
  const [fieldErrors, setFieldErrors] = useState<BookingFieldErrors>({})
  const [statusToken, setStatusToken] = useState('')
  const [heldUnitPrice, setHeldUnitPrice] = useState<number | null>(null)
  const [restoredPayment, setRestoredPayment] = useState(false)
  const [proofFile, setProofFile] = useState<File | null>(null)
  const [proofPreview, setProofPreview] = useState('')
  const [uploadedProofPath, setUploadedProofPath] = useState('')
  const [paymentQrSrc, setPaymentQrSrc] = useState(PAYMENT_QR_SRC)
  const [paymentQrUnavailable, setPaymentQrUnavailable] = useState(false)
  const [clockNow, setClockNow] = useState(() => Date.now())
  const firstRender = useRef(true)
  const progressRestored = useRef(false)
  const restoredServiceId = useRef<string | null>(null)
  const [unavailableHour, setUnavailableHour] = useState<number | null>(null)
  const accountRef = useRef(account)

  useEffect(() => {
    accountRef.current = account
  }, [account])

  const selectedService = services.find((service) =>
    service.id === serviceId && (step === 4 && statusToken || isServiceAccessible(service, account?.role ?? null)),
  )
  const selectedUnitPrice = selectedService
    ? Number(step === 4 && statusToken ? heldUnitPrice ?? bookingRate?.service_unit_price ?? selectedService.price : bookingRate?.service_unit_price ?? selectedService.price)
    : null
  const priceForService = (service: Service) => Number(service.price)
  const selectedHours = hours.find((item) => item.day_of_week === dateFromKey(date).getDay())
  const openingHour = selectedHours ? Number(selectedHours.open_time.slice(0, 2)) : 6
  const closingHour = selectedHours ? Number(selectedHours.close_time.slice(0, 2)) : 24
  const selectedEnd = selectedHour === null ? null : selectedHour + durationHours
  const bookingDateLabel = formatDateLabel(date)
  const manilaNow = manilaDateAndHour(new Date(clockNow))

  const loadBookingAccount = useCallback(async (userId: string, email?: string | null) => {
    if (!supabase) return 'Sign-in is not configured.'
    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('role,full_name,email,mobile,is_active,must_change_password')
      .eq('id', userId)
      .maybeSingle()
    if (profileError) return `Account details could not be loaded: ${profileError.message}`
    if (!profile || !profile.is_active) return 'This account is disabled and cannot sign in.'
    if (profile.must_change_password) return 'Complete the required password change before booking.'

    const { data: role, error: roleError } = await supabase
      .from('roles')
      .select('service_id,display_name')
      .eq('key', profile.role)
      .maybeSingle()
    if (roleError) return `Your role could not be loaded: ${roleError.message}`
    let roleName = role?.display_name ?? profile.role
    if (role?.service_id) {
      const { data: service, error: serviceError } = await supabase
        .from('services')
        .select('name')
        .eq('id', role.service_id)
        .maybeSingle()
      if (serviceError) return `Your booking rate could not be loaded: ${serviceError.message}`
      roleName = service?.name ?? roleName
    }
    setAccount({
      id: userId,
      name: profile.full_name || email || profile.email || 'Member',
      full_name: profile.full_name ?? '',
      email: email ?? profile.email ?? '',
      mobile: profile.mobile ?? '',
      role: profile.role,
      role_name: roleName,
    })
    return null
  }, [supabase])

  const submitLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!supabase) return
    setLoginLoading(true)
    setLoginError('')
    setLoginNotice('')
    const { error: signInError } = await supabase.auth.signInWithPassword({
      email: loginEmail.trim(),
      password: loginPassword,
    })
    if (signInError) {
      setLoginLoading(false)
      setLoginError(signInError.code === 'user_banned' || /banned|disabled/i.test(signInError.message)
        ? 'This account is disabled and cannot sign in. Contact an administrator.'
        : signInError.message)
      return
    }
    const { data: userData, error: userError } = await supabase.auth.getUser()
    if (userError || !userData.user) {
      await supabase.auth.signOut()
      setLoginLoading(false)
      setLoginError(userError?.message ?? 'Your account could not be verified.')
      return
    }
    const accountError = await loadBookingAccount(userData.user.id, userData.user.email)
    if (accountError) {
      await supabase.auth.signOut()
      setLoginLoading(false)
      setLoginError(accountError)
      return
    }
    setLoginLoading(false)
    setLoginPassword('')
    setShowLoginPassword(false)
    setLoginOpen(false)
    const returnTo = safeBookingReturnTo()
    const currentLocation = `${window.location.pathname}${window.location.search}${window.location.hash}`
    if (returnTo !== currentLocation) router.replace(returnTo)
  }

  const sendPasswordReset = async () => {
    if (!supabase || !loginEmail.trim()) {
      setLoginError('Enter your email address to receive a password reset link.')
      return
    }
    setResetLoading(true)
    setLoginError('')
    setLoginNotice('')
    const redirectTo = `${window.location.origin}/book?returnTo=${encodeURIComponent(safeBookingReturnTo())}`
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(loginEmail.trim(), { redirectTo })
    setResetLoading(false)
    if (resetError) {
      setLoginError(`Password reset could not be sent: ${resetError.message}`)
      return
    }
    setLoginNotice('If this email belongs to an account, a password reset link has been sent.')
  }

  const signOut = async () => {
    if (!supabase) return
    const { error: signOutError } = await supabase.auth.signOut()
    if (signOutError) {
      setError(`Could not sign out: ${signOutError.message}`)
      toast('error', `Could not sign out: ${signOutError.message}`)
      return
    }
    setAccount(null)
    setBookingRate(null)
    setSelectionNotice('')
    if (!statusToken || step !== 4) {
      const walkIn = services.find((service) => service.required_role_key === 'customer')
      setServiceId(walkIn?.id ?? '')
      setSelectedHour(null)
      setStep(1)
    }
  }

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
    const saved = readWizardProgress()
    if (saved) {
      if (typeof saved.service_id === 'string') {
        setServiceId(saved.service_id)
        restoredServiceId.current = saved.service_id || null
      }
      if (/^\d{4}-\d{2}-\d{2}$/.test(saved.date)) setDate(saved.date)
      if (Number.isInteger(saved.duration_hours) && saved.duration_hours >= 1 && saved.duration_hours <= 8) {
        setDurationHours(saved.duration_hours)
      }
      if (saved.court_preference === null || (typeof saved.court_preference === 'number' && Number.isInteger(saved.court_preference) && COURTS.includes(saved.court_preference))) {
        setCourtPreference(saved.court_preference)
      }
      if (typeof saved.selected_hour === 'number' && Number.isInteger(saved.selected_hour) && saved.selected_hour >= 0 && saved.selected_hour <= 23) {
        setSelectedHour(saved.selected_hour)
      }
      if (Number.isInteger(saved.step) && saved.step >= 1 && saved.step <= 3) setStep(saved.step)
      if (saved.status_token && typeof saved.status_token === 'string' && saved.assigned_court && COURTS.includes(saved.assigned_court)) {
        setStatusToken(saved.status_token)
        setAssignedCourt(saved.assigned_court)
        if (typeof saved.held_unit_price === 'number' && Number.isFinite(saved.held_unit_price) && saved.held_unit_price >= 0) setHeldUnitPrice(saved.held_unit_price)
        setStep(4)
        setRestoredPayment(true)
      }
      if (saved.customer && typeof saved.customer.name === 'string') {
        setCustomer({
          name: saved.customer.name,
          email: saved.customer.email ?? '',
          phone: saved.customer.phone ?? '',
          notes: saved.customer.notes ?? '',
        })
      }
    }
    progressRestored.current = true
  }, [])

  useEffect(() => {
    if (!progressRestored.current) return
    if (step === 5) {
      clearWizardProgress()
      return
    }
    const progress: WizardProgress = {
      service_id: serviceId,
      date,
      duration_hours: durationHours,
      court_preference: courtPreference,
      selected_hour: selectedHour,
      step: Math.min(step, statusToken ? 4 : 3),
      status_token: statusToken || undefined,
      assigned_court: assignedCourt,
      held_unit_price: heldUnitPrice,
      customer,
    }
    writeWizardProgress(progress)
  }, [serviceId, date, durationHours, courtPreference, selectedHour, step, customer, statusToken, assignedCourt, heldUnitPrice])

  useEffect(() => {
    if (!restoredPayment || !statusToken || !supabase) return
    let active = true
    const verifyHeldBooking = async () => {
      const { data, error: statusError } = await supabase.rpc('get_booking_status', { p_access_token: statusToken })
      if (!active) return
      if (statusError) {
        setError(`Your held booking status could not be confirmed: ${statusError.message}`)
        return
      }
      const row = (data ?? [])[0] as { status?: string; expires_at?: string | null } | undefined
      if (!row) {
        clearWizardProgress()
        setStatusToken('')
        setAssignedCourt(null)
        setHeldUnitPrice(null)
        setRestoredPayment(false)
        setStep(1)
        setSelectionNotice('Your saved booking is no longer available. Choose a new date and time.')
        return
      }
      const heldUntil = row.expires_at ? Date.parse(row.expires_at) : NaN
      const isAwaitingPayment = (row.status === 'awaiting_payment' || row.status === 'pending')
        && Number.isFinite(heldUntil)
        && heldUntil > Date.now()
      if (!isAwaitingPayment) {
        clearWizardProgress()
        setRestoredPayment(false)
        setSelectionNotice(row.status === 'pending' && row.expires_at === null
          ? 'Your payment proof is already on file. View your booking status for updates.'
          : 'This booking is no longer awaiting payment. View its current status below.')
        setStep(5)
      }
    }
    void verifyHeldBooking()
    return () => { active = false }
  }, [restoredPayment, statusToken, supabase])

  useEffect(() => {
    if (!supabase) return
    let active = true
    const loadCurrentSession = async () => {
      const { data, error: sessionError } = await supabase.auth.getSession()
      if (!active) return
      if (sessionError) {
        setError(`Your sign-in status could not be checked: ${sessionError.message}`)
        setAuthReady(true)
        return
      }
      if (data.session) {
        const accountError = await loadBookingAccount(data.session.user.id, data.session.user.email)
        if (active && accountError) {
          setError(accountError)
          await supabase.auth.signOut()
        }
      }
      if (active) setAuthReady(true)
    }
    void loadCurrentSession()
    const { data: authListener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session) {
        setAccount(null)
        setAuthReady(true)
        return
      }
      window.setTimeout(() => {
        if (!active) return
        void loadBookingAccount(session.user.id, session.user.email).then(async (accountError) => {
          if (!active || !accountError) return
          setError(accountError)
          await supabase.auth.signOut()
        })
      }, 0)
    })
    return () => {
      active = false
      authListener.subscription.unsubscribe()
    }
  }, [supabase, loadBookingAccount])

  useEffect(() => {
    if (!supabase || !account) return
    const channel = supabase.channel(`booking-account:${account.id}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'profiles', filter: `id=eq.${account.id}` }, () => {
        void loadBookingAccount(account.id).then(async (accountError) => {
          if (!accountError) return
          setAccount(null)
          setError(accountError)
          await supabase.auth.signOut()
        })
      })
      .subscribe()
    return () => { void supabase.removeChannel(channel) }
  }, [supabase, account, loadBookingAccount])

  useEffect(() => {
    if (!account) return
    setCustomer((current) => ({
      ...current,
      name: current.name || account.full_name,
      email: current.email || account.email,
      phone: current.phone || account.mobile,
    }))
  }, [account])

  useEffect(() => {
    if (loading || !authReady || !progressRestored.current) return
    if (statusToken && step === 4) return
    const walkIn = services.find((service) => service.required_role_key === 'customer')
    const restoredId = restoredServiceId.current
    if (restoredId) {
      restoredServiceId.current = null
      const restored = services.find((service) => service.id === restoredId)
      if (restored && isServiceAccessible(restored, account?.role ?? null)) {
        setServiceId(restored.id)
        return
      }
      setServiceId(walkIn?.id ?? '')
      setSelectedHour(null)
      setStep(1)
      setSelectionNotice('Your saved service selection is no longer available to this account. Choose another service.')
      return
    }

    if (!serviceId) {
      if (walkIn) setServiceId(walkIn.id)
      return
    }
    const selected = services.find((service) => service.id === serviceId)
    if (selected && isServiceAccessible(selected, account?.role ?? null)) return
    setServiceId(walkIn?.id ?? '')
    setSelectedHour(null)
    if (step > 1) setStep(1)
    setSelectionNotice('Your booking access changed. Choose another service to continue.')
  }, [account, authReady, loading, serviceId, services, step, statusToken])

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

  const loadAvailability = useCallback(async (showLoading = false) => {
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
  }, [supabase, date, toast])

  useEffect(() => {
  if (!supabase) {
      setLoading(false)
      return
    }
    let active = true
    const loadOptions = async () => {
      const [serviceResult, roleResult, hoursResult, blockedResult] = await Promise.all([
        supabase.from('services').select('id,name,description,duration_minutes,price,is_active').order('name'),
        supabase.from('roles').select('key,service_id'),
        supabase.from('business_hours').select('day_of_week,open_time,close_time,is_closed'),
        supabase.from('blocked_dates').select('date'),
      ])
      if (!active) return
      const queryError = serviceResult.error || roleResult.error || hoursResult.error || blockedResult.error
      if (queryError) setError(`Booking options could not be loaded: ${queryError.message}`)
      else {
        const roleLinks = (roleResult.data ?? []) as RoleServiceLink[]
        const roleByService = new Map(roleLinks.flatMap((role) => role.service_id ? [[role.service_id, role.key] as const] : []))
        const serviceRows = (serviceResult.data ?? []).map((service) => ({
          ...service,
          required_role_key: roleByService.get(service.id) ?? null,
        })) as Service[]
        setServices(serviceRows)
        setHours((hoursResult.data ?? []) as BusinessHours[])
        setBlockedDates(new Set((blockedResult.data ?? []).map((item) => item.date)))
      }
      setLoading(false)
    }
    void loadOptions()
    const refreshBookingOptions = () => {
      void loadOptions()
      const currentAccount = accountRef.current
      if (currentAccount) void loadBookingAccount(currentAccount.id)
    }
    const channel = supabase.channel('booking-service-rates')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'services' }, refreshBookingOptions)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'roles' }, refreshBookingOptions)
      .subscribe()
    return () => {
      active = false
      void supabase.removeChannel(channel)
    }
  }, [supabase, loadBookingAccount])

  useEffect(() => {
    if (!supabase || !serviceId) {
      setBookingRate(null)
      setBookingRateError('')
      setBookingRateLoading(false)
      return
    }
    let active = true
    setBookingRate(null)
    setBookingRateError('')
    setBookingRateLoading(true)
    const loadRate = async () => {
      const { data, error: rateError } = await supabase.rpc('get_booking_rate', { p_service_id: serviceId })
      if (!active) return
      if (rateError) {
        setBookingRateError(`Your booking rate could not be loaded: ${rateError.message}`)
        setBookingRateLoading(false)
        return
      }
      const rows = (data ?? []) as BookingRate[]
      setBookingRate(rows[0] ?? null)
      setBookingRateError(rows.length === 0 ? 'The booking rate is unavailable. Please try again.' : '')
      setBookingRateLoading(false)
    }
    void loadRate()
    const { data: authListener } = supabase.auth.onAuthStateChange(() => { void loadRate() })
    return () => {
      active = false
      authListener.subscription.unsubscribe()
    }
  }, [supabase, serviceId, services])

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
    let refreshTimer: number | undefined
    const scheduleRefresh = () => {
      if (document.visibilityState !== 'visible') return
      refreshTimer = window.setTimeout(async () => {
        if (document.visibilityState === 'visible') await loadAvailability()
        scheduleRefresh()
      }, 20000)
    }
    scheduleRefresh()
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') {
        if (refreshTimer !== undefined) window.clearTimeout(refreshTimer)
        void loadAvailability()
        scheduleRefresh()
      } else if (refreshTimer !== undefined) {
        window.clearTimeout(refreshTimer)
        refreshTimer = undefined
      }
    }
    document.addEventListener('visibilitychange', refreshWhenVisible)
    window.addEventListener('focus', refreshWhenVisible)
    return () => {
      if (refreshTimer !== undefined) window.clearTimeout(refreshTimer)
      document.removeEventListener('visibilitychange', refreshWhenVisible)
      window.removeEventListener('focus', refreshWhenVisible)
      void supabase.removeChannel(channel)
    }
  }, [supabase, date, loading, selectedHours, blockedDates, loadAvailability])

  const availableCourtsFor = useCallback((hour: number) => {
    const start = hour * 60
    const end = (hour + durationHours) * 60
    const requestedCourts = courtPreference === null ? COURTS : [courtPreference]
    return requestedCourts.filter((court) => !availability.some((item) =>
      item.court_number === court &&
      timeMinutes(item.start_time) < end &&
      timeMinutes(item.end_time) > start,
    ))
  }, [availability, durationHours, courtPreference])

  const availableCourtFor = useCallback((hour: number) => {
    return availableCourtsFor(hour)[0] ?? null
  }, [availableCourtsFor])

  const statusForHour = useCallback((hour: number): 'available' | 'pending' | 'booked' => {
    if (availableCourtsFor(hour).length > 0) return 'available'
    const start = hour * 60
    const end = (hour + durationHours) * 60
    const overlaps = availability.filter((item) =>
      (courtPreference === null || item.court_number === courtPreference) &&
      timeMinutes(item.start_time) < end &&
      timeMinutes(item.end_time) > start,
    )
    return overlaps.some((item) => item.status === 'pending' || item.status === 'awaiting_payment') ? 'pending' : 'booked'
  }, [availableCourtsFor, availability, durationHours, courtPreference])

  const slots = useMemo(() => Array.from(
    { length: Math.max(0, closingHour - openingHour) },
    (_, index) => openingHour + index,
  ), [openingHour, closingHour])

  const nearestAlternativeHour = useMemo(() => {
    const targetHour = unavailableHour ?? selectedHour
    if (targetHour === null) return null
    return slots
      .filter((hour) => hour !== targetHour)
      .filter((hour) => hour + durationHours <= closingHour)
      .filter((hour) => date > manilaNow.date || (date === manilaNow.date && hour > manilaNow.hour))
      .filter((hour) => statusForHour(hour) === 'available')
      .sort((left, right) => Math.abs(left - targetHour) - Math.abs(right - targetHour))[0] ?? null
  }, [slots, selectedHour, unavailableHour, durationHours, closingHour, date, manilaNow.date, manilaNow.hour, statusForHour])

  useEffect(() => {
    if (selectedHour !== null) setUnavailableHour(null)
  }, [selectedHour])

  useEffect(() => {
    if (selectedHour === null || (step !== 2 && step !== 3) || availabilityLoading) return
    const isPast = date < manilaNow.date
      || (date === manilaNow.date && selectedHour <= manilaNow.hour)
    if (!isPast && availableCourtFor(selectedHour) !== null) return

    setUnavailableHour(selectedHour)
    setSelectedHour(null)
    if (step === 3) setStep(2)
    setError(nearestAlternativeHour === null
      ? 'That time was just taken. Please pick another.'
      : `That time was just taken. The nearest available start time is ${timeLabel(nearestAlternativeHour)}.`)
    toast('info', 'That time is no longer available. Please choose another court or time.')
  }, [availability, availabilityLoading, courtPreference, date, durationHours, manilaNow.date, manilaNow.hour, selectedHour, step, toast, availableCourtFor, nearestAlternativeHour])

  const friendlyBookingError = (message: string) => message.includes('This booking is locked')
    ? 'This session has ended, so the booking can no longer be changed.'
    : message

  const submitBooking = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const validationErrors = validateBookingDetails(customer)
    setFieldErrors(validationErrors)
    if (Object.keys(validationErrors).length > 0) return
    if (!supabase || !selectedService || selectedHour === null || bookingSubmissionInFlight.current) return
    if (!bookingRate || bookingRateLoading) {
      const message = bookingRateError || 'Your account rate is still loading. Please try again.'
      setError(message)
      toast('error', message)
      return
    }
    if (!bookingRate.is_authorized) {
      const message = account ? "Your account doesn't have access to this rate." : 'Log in to unlock this booking rate.'
      setError(message)
      toast('error', message)
      return
    }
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
    const { error: insertError } = await supabase.rpc('create_booking', {
      p_customer_name: customer.name.trim(),
      p_customer_email: customer.email.trim(),
      p_customer_phone: customer.phone.trim(),
      p_service_id: selectedService.id,
      p_court_number: assignedCourtNumber,
      p_booking_date: date,
      p_start_time: `${String(selectedHour).padStart(2, '0')}:00`,
      p_end_time: `${String(selectedHour + durationHours).padStart(2, '0')}:00`,
      p_notes: customer.notes.trim(),
      p_access_token: token,
    })
    setSubmitting(false)
    bookingSubmissionInFlight.current = false
    if (insertError) {
      if (insertError.code === '42501' && /booking rate|cannot make bookings|account does not have access/i.test(insertError.message)) {
        setServiceId(services.find((service) => service.required_role_key === 'customer')?.id ?? '')
        setSelectedHour(null)
        setStep(1)
        setSelectionNotice('Your booking access changed before submission. Choose another service to continue.')
        const accountUnavailable = /cannot make bookings/i.test(insertError.message)
        if (accountUnavailable) {
          const { error: signOutError } = await supabase.auth.signOut()
          if (signOutError) {
            setError(`Your account can no longer make bookings, and sign-out failed: ${signOutError.message}`)
            toast('error', 'Your account can no longer make bookings. Please reload and sign in again.')
            return
          }
          setAccount(null)
          setBookingRate(null)
        }
        const message = accountUnavailable
          ? 'Your account can no longer make bookings. Please sign in again or contact an administrator.'
          : 'Your booking access changed. Please choose another service.'
        setError(message)
        toast(accountUnavailable ? 'error' : 'info', message)
        return
      }
      const conflict = insertError.code === '23P01'
      const duplicate = insertError.code === '23505'
      if (conflict || duplicate) {
          setUnavailableHour(selectedHour)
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
    setHeldUnitPrice(selectedUnitPrice)
    setStep(4)
    setRestoredPayment(false)
    toast('info', 'Your time is held for 15 minutes. Upload your payment proof to submit the booking request.')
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
    setRestoredPayment(false)
    toast('success', 'Payment proof submitted. Staff will review your request.')
  }


  return {
    supabase, services, account, setAccount, loginOpen, setLoginOpen, loginEmail, setLoginEmail, loginPassword, setLoginPassword,
    showLoginPassword, setShowLoginPassword, loginLoading, resetLoading, loginError, setLoginError, loginNotice, setLoginNotice,
    bookingRate, bookingRateLoading, bookingRateError, hours, blockedDates, availability, date, setDate, serviceId, setServiceId,
    durationHours, setDurationHours, courtPreference, setCourtPreference, assignedCourt, setAssignedCourt, selectedHour, setSelectedHour,
    step, setStep, loading, availabilityLoading, realtimeConnected, error, setError, selectionNotice, setSelectionNotice,
    connectionMessage, submitting, customer, setCustomer, fieldErrors, setFieldErrors, statusToken, setStatusToken, proofFile, restoredPayment,
    proofPreview, paymentQrSrc, setPaymentQrSrc, paymentQrUnavailable, selectedService, selectedUnitPrice, selectedHours, openingHour,
    closingHour, selectedEnd, dateLabel: bookingDateLabel, manilaNow, priceForService, submitLogin, sendPasswordReset, signOut,
    loadAvailability, availableCourtsFor, availableCourtFor, statusForHour, slots, nearestAlternativeHour, submitBooking, selectProofFile, submitPaymentProof,
    setPaymentQrUnavailable,
  }
}
