export const brandColors = {
  background: '#0A0618',
  surface: '#140B2E',
  border: '#2E1B5E',
  violet: '#8B5CF6',
  pink: '#E83FA8',
  pinkHover: '#FF5CBF',
  green: '#3FA97C',
  greenHover: '#52C494',
  text: '#F6F1FF',
  muted: '#A89BC9',
  disabled: '#4A4066',
} as const

export const business = {
  name: 'RALLY 7 Castillejos Pickleball Court',
  fullName: 'RALLY 7 Castillejos Pickleball Court',
  address: 'Castillejos, Zambales',
  hours: '6:00 AM to 12:00 MN daily',
  courts: 7,
  openHour: 6,
  closeHour: 24,
  racketPlayName: 'Pickleball',
  bookingTypes: [
    { id: 'club', name: 'Club / Tenant / Hotel Guest', shortName: 'Club & Guest', price: 500, note: 'Your home court, any day of the week' },
    { id: 'staff', name: 'Staff Rate', shortName: 'Staff', price: 250, note: 'ID must be presented' },
    { id: 'pingpong', name: 'Table / Racket Play', shortName: 'Racket Play', price: 250, note: 'Includes 2 paddles and 1 ball' },
    { id: 'walkin', name: 'Walk-in', shortName: 'Walk-in', price: 600, note: 'Subject to court availability' },
  ],
  paddlePrice: 100,
  ballPrice: 80,
}
export type BookingStatus = 'Pending' | 'Paid' | 'Cancelled'
export type MockBooking = {
  reference: string
  customer: string
  phone: string
  type: string
  date: string
  time: string
  court: number
  amount: number
  status: BookingStatus
  startHour?: number
  endHour?: number
  email?: string
  proofName?: string
  receiptSent?: boolean
}
export const initialBookings: MockBooking[] = [
  { reference: 'RL7-20261122-0042', customer: 'Mia Santos', phone: '+63 917 123 4567', type: 'Club / Tenant', date: '2026-11-22', time: '6:00 AM – 8:00 AM', court: 1, amount: 1400, status: 'Paid' },
  { reference: 'RL7-20261122-0041', customer: 'Luis Reyes', phone: '0918 234 5678', email: 'luis.reyes@example.com', proofName: 'gcash-payment-luis.jpg', type: 'Staff Rate', date: '2026-11-22', time: '7:00 AM – 9:00 AM', court: 2, amount: 700, status: 'Pending' },
  { reference: 'RL7-20261122-0040', customer: 'Ana Cruz', phone: '+63 919 345 6789', email: 'ana.cruz@example.com', type: 'Table / Racket Play', date: '2026-11-22', time: '8:00 AM – 9:00 AM', court: 3, amount: 330, status: 'Paid' },
  { reference: 'RL7-20261122-0039', customer: 'Marco Lim', phone: '0920 456 7890', email: 'marco.lim@example.com', proofName: 'maya-receipt-marco.png', type: 'Walk-in', date: '2026-11-22', time: '9:00 AM – 11:00 AM', court: 4, amount: 1400, status: 'Pending' },
  { reference: 'RL7-20261121-0038', customer: 'Ella Garcia', phone: '+63 905 567 8901', type: 'Club / Tenant', date: '2026-11-21', time: '10:00 AM – 12:00 PM', court: 5, amount: 1200, status: 'Paid' },
  { reference: 'RL7-20261121-0037', customer: 'Noah Flores', phone: '0906 678 9012', type: 'Staff Rate', date: '2026-11-21', time: '11:00 AM – 1:00 PM', court: 6, amount: 500, status: 'Cancelled' },
  { reference: 'RL7-20261121-0036', customer: 'Sofia Tan', phone: '+63 917 789 0123', type: 'Table / Racket Play', date: '2026-11-21', time: '1:00 PM – 3:00 PM', court: 7, amount: 660, status: 'Paid' },
  { reference: 'RL7-20261120-0035', customer: 'Ethan Dela Rosa', phone: '0918 890 1234', email: 'ethan.delarosa@example.com', proofName: 'qrph-payment-ethan.jpg', type: 'Club / Tenant', date: '2026-11-20', time: '3:00 PM – 5:00 PM', court: 1, amount: 1400, status: 'Pending' },
  { reference: 'RL7-20261120-0034', customer: 'Lia Mendoza', phone: '+63 919 901 2345', type: 'Walk-in', date: '2026-11-20', time: '5:00 PM – 6:00 PM', court: 2, amount: 600, status: 'Paid' },
  { reference: 'RL7-20261119-0033', customer: 'Gabriel Uy', phone: '0920 012 3456', type: 'Club / Tenant', date: '2026-11-19', time: '8:00 PM – 11:00 PM', court: 3, amount: 1800, status: 'Paid' },
  { reference: 'RL7-20261119-0032', customer: 'Isabel Ong', phone: '+63 905 123 4567', email: 'isabel.ong@example.com', proofName: 'payment-proof-isabel.pdf', type: 'Staff Rate', date: '2026-11-19', time: '10:00 PM – 12:00 MN', court: 4, amount: 700, status: 'Pending' },
  { reference: 'RL7-20261118-0031', customer: 'Andre Bautista', phone: '0906 234 5678', type: 'Table / Racket Play', date: '2026-11-18', time: '11:00 PM – 12:00 MN', court: 7, amount: 250, status: 'Cancelled' },
]

// API swap point: query the selected court and date for occupied hourly ranges.
export function getAvailability(date: string, courtId: number): Set<number> {
  const seed = [...date].reduce((sum, char) => sum + char.charCodeAt(0), courtId * 37)
  const occupied = new Set<number>()
  for (let index = 0; index < 3; index += 1) {
    const start = business.openHour + ((seed + index * 11) % 17)
    const duration = 1 + ((seed + index) % 2)
    for (let hour = start; hour < Math.min(start + duration, business.closeHour); hour += 1) occupied.add(hour)
  }
  if (typeof window !== 'undefined') {
    try {
      const stored = window.localStorage.getItem('rally7-bookings')
      if (stored) {
        const bookings = JSON.parse(stored) as Array<MockBooking>
        const now = new Date()
        const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
        for (const booking of bookings) {
          if (booking.date !== date || booking.court !== courtId || booking.status !== 'Paid') continue
          const parts = booking.time.split('–').map((part) => part.trim())
          if (parts.length !== 2) continue
          const parseHour = (value: string) => {
            const match = value.match(/^(\d{1,2}):\d{2}\s*(AM|PM|MN)$/i)
            if (!match) return null
            const hour = Number(match[1]), suffix = match[2].toUpperCase()
            if (suffix === 'MN') return 24
            if (suffix === 'AM') return hour === 12 ? 0 : hour
            return hour === 12 ? 12 : hour + 12
          }
          const startHour = parseHour(parts[0]), endHour = parseHour(parts[1])
          const active = date > today || (date === today && endHour !== null && endHour > now.getHours() + now.getMinutes() / 60)
          if (startHour === null || endHour === null || !active) continue
          for (let hour = startHour; hour < Math.min(endHour, business.closeHour); hour += 1) occupied.add(hour)
        }
      }
    } catch {
      // Availability falls back to the generated demo schedule if stored data is invalid.
    }
  }
  return occupied
}
