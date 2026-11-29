import { initialBookings, type MockBooking } from '@/lib/mock-data'

export const BOOKINGS_KEY = 'rally7-bookings'
export const BOOKINGS_EVENT = 'rally7-bookings-changed'

export function readBookings(): MockBooking[] {
  if (typeof window === 'undefined') return initialBookings
  try {
    const stored = window.localStorage.getItem(BOOKINGS_KEY)
    if (!stored) return initialBookings
    const parsed = JSON.parse(stored) as unknown
    return Array.isArray(parsed) ? parsed as MockBooking[] : initialBookings
  } catch {
    return initialBookings
  }
}

export function saveBookings(bookings: MockBooking[]) {
  window.localStorage.setItem(BOOKINGS_KEY, JSON.stringify(bookings))
  window.dispatchEvent(new Event(BOOKINGS_EVENT))
}

export function parseBookingHours(booking: MockBooking) {
  if (booking.startHour !== undefined && booking.endHour !== undefined) {
    return { startHour: booking.startHour, endHour: booking.endHour }
  }
  const parts = booking.time.split('–').map((part) => part.trim())
  if (parts.length !== 2) return null
  const parseHour = (value: string) => {
    const match = value.match(/^(\d{1,2}):\d{2}\s*(AM|PM|MN)$/i)
    if (!match) return null
    const hour = Number(match[1])
    const suffix = match[2].toUpperCase()
    if (suffix === 'MN') return 24
    if (suffix === 'AM') return hour === 12 ? 0 : hour
    return hour === 12 ? 12 : hour + 12
  }
  const startHour = parseHour(parts[0])
  const endHour = parseHour(parts[1])
  return startHour === null || endHour === null ? null : { startHour, endHour }
}

export function isActiveBooking(booking: MockBooking, now = new Date()) {
  if (booking.status !== 'Paid') return false
  const hours = parseBookingHours(booking)
  if (!hours) return false
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  if (booking.date > today) return true
  if (booking.date < today) return false
  return hours.endHour > now.getHours() + now.getMinutes() / 60
}
