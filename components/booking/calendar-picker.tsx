'use client'

import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, CalendarDays, X } from 'lucide-react'
import { dateFromKey, dateKey, formatDateKey, todayKey } from './booking-utils'
import { BookingSheetHandle } from './booking-sheet-handle'

export function CalendarPicker({
  date,
  blockedDates,
  onSelect,
}: {
  date: string
  blockedDates: Set<string>
  onSelect: (date: string) => void
}) {
  const [calendarOpen, setCalendarOpen] = useState(false)
  const [visibleMonth, setVisibleMonth] = useState(() => {
    const today = dateFromKey(todayKey())
    return new Date(today.getFullYear(), today.getMonth(), 1, 12)
  })
  const monthPanelRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const selected = dateFromKey(date)
  const currentMonth = dateFromKey(todayKey())
  const monthStart = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth(), 1, 12)
  const firstWeekday = monthStart.getDay()
  const daysInMonth = new Date(monthStart.getFullYear(), monthStart.getMonth() + 1, 0).getDate()
  const monthLabel = formatDateKey(dateKey(monthStart), { month: 'long', year: 'numeric' })
  const today = todayKey()
  const dates = Array.from({ length: 14 }, (_, index) => {
    const value = dateFromKey(today)
    value.setDate(value.getDate() + index)
    return dateKey(value)
  })

  useEffect(() => {
    if (!calendarOpen) return
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const calendarTrigger = triggerRef.current
    const focusables = () => monthPanelRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled)') ?? []
    focusables()[0]?.focus()
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setCalendarOpen(false)
      } else if (event.key === 'Tab') {
        const items = Array.from(focusables())
        if (!items.length) return
        const first = items[0]
        const last = items[items.length - 1]
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault()
          last.focus()
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault()
          first.focus()
        }
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      const returnTarget = calendarTrigger ?? previousFocus
      window.requestAnimationFrame(() => returnTarget?.focus())
    }
  }, [calendarOpen])

  const chooseDate = (value: string) => {
    onSelect(value)
    const chosen = dateFromKey(value)
    setVisibleMonth(new Date(chosen.getFullYear(), chosen.getMonth(), 1, 12))
    setCalendarOpen(false)
  }

  return (
    <>
      <div className="calendar-date-strip" role="group" aria-label="Choose a date in the next 14 days">
        {dates.map((value) => {
          const item = dateFromKey(value)
          const unavailable = value < today || blockedDates.has(value)
          return (
            <button type="button" className={`calendar-date-chip ${date === value ? 'day-selected' : ''} ${unavailable ? 'is-unavailable' : ''}`} key={value} disabled={unavailable} onClick={() => chooseDate(value)} aria-pressed={date === value} aria-label={`${formatDateKey(value, { weekday: 'long', month: 'long', day: 'numeric' })}${blockedDates.has(value) ? ', unavailable' : ''}`}>
              <span>{formatDateKey(value, { weekday: 'short' })}</span><strong>{item.getDate()}</strong>
            </button>
          )
        })}
        <button ref={triggerRef} type="button" className="calendar-more-dates" onClick={() => {
          const selectedMonth = new Date(selected.getFullYear(), selected.getMonth(), 1, 12)
          setVisibleMonth(selectedMonth < new Date(currentMonth.getFullYear(), currentMonth.getMonth(), 1, 12) ? new Date(currentMonth.getFullYear(), currentMonth.getMonth(), 1, 12) : selectedMonth)
          setCalendarOpen(true)
        }}><CalendarDays aria-hidden="true" /> More dates</button>
      </div>
      <div className="calendar-card calendar-month-desktop">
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
      {calendarOpen && <div className="booking-calendar-backdrop" role="presentation" onMouseDown={(event) => {
        if (event.target === event.currentTarget) setCalendarOpen(false)
      }}>
        <div ref={monthPanelRef} className="booking-calendar-sheet" role="dialog" aria-modal="true" aria-labelledby="booking-calendar-title" tabIndex={-1}>
          <BookingSheetHandle onDismiss={() => setCalendarOpen(false)} />
          <div className="calendar-sheet-heading"><h2 id="booking-calendar-title">Choose a date</h2><button type="button" className="modal-close" aria-label="Close calendar" onClick={() => setCalendarOpen(false)}><X aria-hidden="true" /></button></div>
          <div className="calendar-heading">
            <div><CalendarDays aria-hidden="true" /><strong>{monthLabel}</strong></div>
            <div className="calendar-nav">
              <button type="button" onClick={() => setVisibleMonth((value) => new Date(value.getFullYear(), value.getMonth() - 1, 1, 12))} disabled={monthStart.getFullYear() === currentMonth.getFullYear() && monthStart.getMonth() <= currentMonth.getMonth()} aria-label="Previous month"><ArrowLeft /></button>
              <button type="button" onClick={() => setVisibleMonth((value) => new Date(value.getFullYear(), value.getMonth() + 1, 1, 12))} aria-label="Next month"><ArrowRight /></button>
            </div>
          </div>
          <div className="calendar-weekdays" aria-hidden="true">{['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((day) => <span key={day}>{day}</span>)}</div>
          <div className="calendar-grid" role="group" aria-label={`Choose a date in ${monthLabel}`}>
            {Array.from({ length: firstWeekday }, (_, index) => <span className="calendar-blank" key={`sheet-blank-${index}`} />)}
            {Array.from({ length: daysInMonth }, (_, index) => {
              const value = dateKey(new Date(monthStart.getFullYear(), monthStart.getMonth(), index + 1, 12))
              const unavailable = value < today || blockedDates.has(value)
              return <button type="button" key={value} disabled={unavailable} onClick={() => chooseDate(value)} className={`${value === date ? 'day-selected' : ''} ${value === today ? 'day-today' : ''}`} aria-pressed={value === date} aria-label={`${formatDateKey(value, { weekday: 'long', month: 'long', day: 'numeric' })}${blockedDates.has(value) ? ', unavailable' : ''}`}>{index + 1}</button>
            })}
          </div>
        </div>
      </div>}
    </>
  )
}
