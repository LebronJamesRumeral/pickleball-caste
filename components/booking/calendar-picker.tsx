'use client'

import { useState } from 'react'
import { ArrowLeft, ArrowRight, CalendarDays } from 'lucide-react'
import { dateFromKey, dateKey, formatDateKey, todayKey } from './booking-utils'

export function CalendarPicker({
  date,
  blockedDates,
  onSelect,
}: {
  date: string
  blockedDates: Set<string>
  onSelect: (date: string) => void
}) {
  const [visibleMonth, setVisibleMonth] = useState(() => {
    const today = dateFromKey(todayKey())
    const selected = dateFromKey(date)
    const currentMonthStart = new Date(today.getFullYear(), today.getMonth(), 1, 12)
    const initialMonth = selected < currentMonthStart ? today : selected
    return new Date(initialMonth.getFullYear(), initialMonth.getMonth(), 1, 12)
  })
  const currentMonth = dateFromKey(todayKey())
  const monthStart = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth(), 1, 12)
  const firstWeekday = monthStart.getDay()
  const daysInMonth = new Date(monthStart.getFullYear(), monthStart.getMonth() + 1, 0).getDate()
  const monthLabel = formatDateKey(dateKey(monthStart), { month: 'long', year: 'numeric' })
  const today = todayKey()
  const chooseDate = (value: string) => {
    onSelect(value)
    const chosen = dateFromKey(value)
    setVisibleMonth(new Date(chosen.getFullYear(), chosen.getMonth(), 1, 12))
  }

  return (
    <div className="calendar-card calendar-month-picker">
      <div className="calendar-heading">
        <div><CalendarDays aria-hidden="true" /><strong>{monthLabel}</strong></div>
        <div className="calendar-nav">
          <button type="button" onClick={() => setVisibleMonth((value) => new Date(value.getFullYear(), value.getMonth() - 1, 1, 12))} disabled={monthStart.getFullYear() === currentMonth.getFullYear() && monthStart.getMonth() <= currentMonth.getMonth()} aria-label="Previous month"><ArrowLeft /></button>
          <button type="button" onClick={() => setVisibleMonth((value) => new Date(value.getFullYear(), value.getMonth() + 1, 1, 12))} aria-label="Next month"><ArrowRight /></button>
        </div>
      </div>
      <div className="calendar-weekdays" aria-hidden="true">{['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((day) => <span key={day}>{day}</span>)}</div>
      <div className="calendar-grid" role="group" aria-label={`Choose a date in ${monthLabel}`}>
        {Array.from({ length: firstWeekday }, (_, index) => <span className="calendar-blank" key={`blank-${index}`} />)}
        {Array.from({ length: daysInMonth }, (_, index) => {
          const value = dateKey(new Date(monthStart.getFullYear(), monthStart.getMonth(), index + 1, 12))
          const unavailable = value < today || blockedDates.has(value)
          return (
            <button type="button" key={value} disabled={unavailable} onClick={() => chooseDate(value)}
              className={`${value === date ? 'day-selected' : ''} ${value === today ? 'day-today' : ''}`}
              aria-pressed={value === date}
              aria-label={`${formatDateKey(value, { weekday: 'long', month: 'long', day: 'numeric' })}${blockedDates.has(value) ? ', unavailable' : ''}`}>
              {index + 1}
            </button>
          )
        })}
      </div>
    </div>
  )
}
