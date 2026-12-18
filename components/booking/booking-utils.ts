'use client'

import type { BookingFieldErrors, CustomerDetails, Service, WizardProgress } from './booking-types'

export const COURTS = [1, 2, 3, 4, 5, 6, 7]
export const WIZARD_PROGRESS_KEY = 'rally7-booking-wizard-progress'
export const PAYMENT_QR_FALLBACK_SRC = '/payment-qr.png'
export const PAYMENT_QR_SRC = process.env.NEXT_PUBLIC_PAYMENT_QR_SRC?.trim() || PAYMENT_QR_FALLBACK_SRC

export function todayKey() {
  return manilaDateAndHour(new Date()).date
}

export function dateFromKey(value: string) {
  const [year, month, day] = value.split('-').map(Number)
  return new Date(year, month - 1, day, 12)
}

export function dateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

export function dateLabel(value: string) {
  return formatDateKey(value, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  })
}

export function formatDateKey(value: string, options: Intl.DateTimeFormatOptions) {
  const [year, month, day] = value.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, day, 12)).toLocaleDateString('en-PH', {
    ...options,
    timeZone: 'Asia/Manila',
  })
}

export function timeLabel(hour: number) {
  if (hour === 24) return '12:00 MN'
  return `${hour % 12 || 12}:00 ${hour < 12 ? 'AM' : 'PM'}`
}

export function timeMinutes(value: string) {
  const [hours, minutes] = value.split(':').map(Number)
  return hours * 60 + minutes
}

export function manilaDateAndHour(date: Date) {
  const values: Record<string, string> = {}
  for (const part of new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date)) {
    if (part.type !== 'literal') values[part.type] = part.value
  }
  return {
    date: `${values.year}-${values.month}-${values.day}`,
    hour: Number(values.hour),
  }
}

export function priceLabel(amount: number) {
  return `₱${amount.toLocaleString('en-PH')}`
}

export function isServiceAccessible(service: Service, role: string | null) {
  if (!service.is_active) return false
  if (!service.required_role_key) return true
  if (service.required_role_key === 'customer') return role === null || role === 'customer'
  return role === service.required_role_key
}

export function isValidEmail(value: string) {
  const email = value.trim()
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
}

export function isValidPhilippineMobile(value: string) {
  const phone = value.replace(/[\s-]/g, '')
  return /^(?:\+639\d{9}|09\d{9})$/.test(phone)
}

export function validateBookingDetails(customer: CustomerDetails): BookingFieldErrors {
  const errors: BookingFieldErrors = {}
  const name = customer.name.trim()
  const email = customer.email.trim()

  if (name.length < 2) errors.name = 'Please enter your full name.'
  else if (name.length > 80) errors.name = 'Please keep your name under 80 characters.'

  if (!isValidEmail(email)) errors.email = 'Enter a valid email address.'

  if (!isValidPhilippineMobile(customer.phone)) {
    errors.phone = 'Use a Philippine mobile number, such as 09XX XXX XXXX.'
  }

  if (customer.notes.trim().length > 300) errors.notes = 'Please keep notes under 300 characters.'
  return errors
}

export function readWizardProgress(): WizardProgress | null {
  if (typeof window === 'undefined') return null
  const stored = window.sessionStorage.getItem(WIZARD_PROGRESS_KEY)
  if (!stored) return null
  const value: unknown = JSON.parse(stored)
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as WizardProgress
    : null
}

export function writeWizardProgress(progress: WizardProgress) {
  if (typeof window === 'undefined') return
  window.sessionStorage.setItem(WIZARD_PROGRESS_KEY, JSON.stringify(progress))
}

export function clearWizardProgress() {
  if (typeof window === 'undefined') return
  window.sessionStorage.removeItem(WIZARD_PROGRESS_KEY)
}

export function safeBookingReturnTo() {
  if (typeof window === 'undefined') return '/book'
  const destination = new URLSearchParams(window.location.search).get('returnTo')
  if (!destination || !destination.startsWith('/') || destination.startsWith('//') || destination.includes('\\')) {
    return '/book'
  }
  return destination
}