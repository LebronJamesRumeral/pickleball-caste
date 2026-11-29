'use client'
import { createContext, useContext, useMemo, useState, type ReactNode } from 'react'
import { calculateTotal } from '@/lib/pricing'
type BookingState = { typeId: string; hours: number; paddles: number; balls: number; date: string; time: number | null; courtPreference: number | null; name: string; email: string; phone: string; notes: string }
type BookingContextValue = { booking: BookingState; update: (patch: Partial<BookingState>) => void; reset: () => void; totals: ReturnType<typeof calculateTotal> }
const localDateKey = () => { const date = new Date(); return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}` }
const empty: BookingState = { typeId: '', hours: 1, paddles: 0, balls: 0, date: localDateKey(), time: null, courtPreference: null, name: '', email: '', phone: '', notes: '' }
const BookingContext = createContext<BookingContextValue | null>(null)
export function BookingProvider({ children }: { children: ReactNode }) {
 const [booking, setBooking] = useState(empty)
 const value = useMemo(() => ({ booking, update: (patch: Partial<BookingState>) => setBooking((current) => ({ ...current, ...patch })), reset: () => setBooking({ ...empty, date: localDateKey() }), totals: calculateTotal(booking) }), [booking])
 return <BookingContext.Provider value={value}>{children}</BookingContext.Provider>
}
export function useBooking() { const value = useContext(BookingContext); if (!value) throw new Error('useBooking must be used inside BookingProvider'); return value }
