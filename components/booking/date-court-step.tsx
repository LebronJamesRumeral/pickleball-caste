'use client'

import { ArrowLeft, ArrowRight, Check, Clock3, Moon, X, Hourglass } from 'lucide-react'
import { PickleballLoader } from '@/components/ui/pickleball-loader'
import { useBookingWizard } from './use-booking-wizard'
import { COURTS, formatDateKey, timeLabel } from './booking-utils'
import { CalendarPicker } from './calendar-picker'

type Wizard = ReturnType<typeof useBookingWizard>

function freeCourtsLabel(courts: number[]) {
  const ranges: string[] = []
  for (let index = 0; index < courts.length;) {
    const start = courts[index]
    let end = start
    while (courts[index + 1] === end + 1) {
      end = courts[index + 1]
      index += 1
    }
    ranges.push(start === end ? String(start) : `${start}-${end}`)
    index += 1
  }
  return `Courts ${ranges.join(', ')} free`
}

export function DateCourtStep({ wizard }: { wizard: Wizard }) {
  const { date, setDate, blockedDates, courtPreference, setCourtPreference, setSelectedHour, selectedHours, openingHour, closingHour, durationHours, availabilityLoading, connectionMessage, error, setError, slots, statusForHour, availableCourtsFor, selectedHour, manilaNow, realtimeConnected, setStep, availableCourtFor, nearestAlternativeHour } = wizard

  return (
    <div className="wizard-step step-content">
      <div className="step-title"><span>02 / DATE &amp; COURT</span><h2>Find your time.</h2><p>Pick an open date and the court you want.</p></div>
      <div className="court-picker">
        <div className="court-picker-label-row"><span className="court-picker-label">CHOOSE A COURT</span><small>{courtPreference === null ? 'Any available court' : `Court ${courtPreference}`}</small></div>
        <div className="court-picker-options" role="group" aria-label="Choose a court">
          <button type="button" className={`court-pill ${courtPreference === null ? 'selected' : ''}`} onClick={() => { setCourtPreference(null); setSelectedHour(null) }} aria-pressed={courtPreference === null}>Any court</button>
          {COURTS.map((court) => <button type="button" className={`court-pill ${courtPreference === court ? 'selected' : ''}`} onClick={() => { setCourtPreference(court); setSelectedHour(null) }} key={court} aria-pressed={courtPreference === court}>Court {court}</button>)}
        </div>
      </div>
      <CalendarPicker date={date} blockedDates={blockedDates} onSelect={(value) => { setDate(value); setSelectedHour(null); setError('') }} />
      <div className="slot-heading">
        <div><span className="mini-label">OPENING HOURS</span><strong>{selectedHours && !selectedHours.is_closed ? `${timeLabel(openingHour)} — ${timeLabel(closingHour)}` : 'Closed'}</strong></div>
        <span className="slot-legend"><i className="available-dot" /> Available <i className="pending-dot" /> Pending <i className="booked-dot" /> Booked</span>
      </div>
      <p className="availability-caption">Start times for {durationHours} {durationHours === 1 ? 'hour' : 'hours'} on {formatDateKey(date, { month: 'short', day: 'numeric' })}. Free courts are listed below each time.</p>
      {connectionMessage && <p className="availability-warning" role="status">{connectionMessage}</p>}
      {error && <p className="availability-error" role="alert">{error}</p>}
      {error.toLowerCase().includes('taken') && !error.toLowerCase().includes('nearest') && nearestAlternativeHour !== null && <p className="availability-notice" role="status">Nearest available start time: {timeLabel(nearestAlternativeHour)}.</p>}
      {!selectedHours || selectedHours.is_closed || blockedDates.has(date)
        ? <div className="availability-state">{!selectedHours ? 'Business hours are unavailable for this date.' : blockedDates.has(date) ? 'This date is blocked. Please choose another date.' : 'No bookings are available on this date.'}</div>
        : slots.length === 0
          ? <div className="availability-state">No time slots are available.</div>
          : availabilityLoading
            ? <>
              <div className="booking-slot-loading" role="status" aria-label="Loading live availability"><span aria-hidden="true"><PickleballLoader variant="inline" message="Loading live availability…" /></span><span aria-hidden="true">Loading live availability…</span></div>
              <div className="booking-slot-skeletons" aria-hidden="true">{Array.from({ length: 9 }, (_, index) => <i key={index} />)}</div>
            </>
            : <div className="slots-grid" role="group" aria-label="Court start times" aria-live="polite">
              {slots.map((hour) => {
                const status = statusForHour(hour)
                const availableCourts = availableCourtsFor(hour)
                const closing = hour + durationHours > closingHour
                const past = date < manilaNow.date || (date === manilaNow.date && hour <= manilaNow.hour)
                const disabled = closing || past || status !== 'available'
                const availabilityLabel = closing
                  ? 'Outside hours'
                  : past
                    ? 'Past time'
                    : availableCourts.length > 0
                      ? freeCourtsLabel(availableCourts)
                      : status === 'pending' ? 'Pending' : 'Booked'
                const StateIcon = closing || past ? Clock3 : status === 'available' ? Check : status === 'pending' ? Hourglass : X
                const title = closing
                  ? 'This session would run past closing time.'
                  : past
                    ? 'This start time has passed in Manila time.'
                    : status === 'pending'
                      ? 'A request is awaiting confirmation.'
                      : status === 'booked'
                        ? 'This time is booked.'
                        : `Available on ${availableCourts.map((court) => `Court ${court}`).join(', ')}${hour >= 18 ? ' for night play' : ''}`
                return (
                  <button key={hour} type="button" className={`${selectedHour === hour ? 'slot-selected' : ''} ${status !== 'available' ? `slot-${status}` : ''} ${closing || past ? 'slot-time-unavailable' : ''} ${hour >= 18 ? 'night-slot' : ''}`} onClick={() => { setSelectedHour(hour); setError('') }} disabled={disabled} title={title} aria-label={`${timeLabel(hour)} start, ${availabilityLabel}`} aria-pressed={selectedHour === hour}>
                    {hour >= 18 && <span className="night-play" aria-label="Night play"><Moon aria-hidden="true" /></span>}
                    <span>{timeLabel(hour)}</span>
                    <small className="slot-availability"><StateIcon aria-hidden="true" /> {availabilityLabel}</small>
                  </button>
                )
              })}
            </div>}
      <p className="availability-caption">Pending bookings hold the same court for all selected hours. If declined, the court opens again.</p>
      <p className="closing-note"><Clock3 aria-hidden="true" /> We close at <strong>{timeLabel(closingHour)}.</strong></p>
      <span className={`availability-connection ${realtimeConnected ? 'is-connected' : ''}`} role="status"><i aria-hidden="true" /> {realtimeConnected ? 'Live availability connected' : 'Live connection unavailable; latest loaded status shown'}</span>
      <div className="wizard-actions">
        <button type="button" className="button button-outline" onClick={() => setStep(1)}><ArrowLeft aria-hidden="true" /> Back</button>
        <button type="button" className="button button-primary" onClick={() => setStep(3)} disabled={selectedHour === null || (!realtimeConnected && availabilityLoading)}>Your details <ArrowRight aria-hidden="true" /></button>
      </div>
      <span className="visually-hidden">Currently available court: {selectedHour === null ? 'not selected' : availableCourtFor(selectedHour) ?? 'none'}</span>
    </div>
  )
}
