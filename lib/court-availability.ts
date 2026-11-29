export const COURT_AVAILABILITY_KEY = 'rally7-court-availability'
export const COURT_AVAILABILITY_EVENT = 'rally7-court-availability-changed'

export type CourtAvailability = Record<number, boolean>

export const defaultCourtAvailability = (): CourtAvailability =>
  Object.fromEntries(Array.from({ length: 7 }, (_, index) => [index + 1, true]))

export function readCourtAvailability(): CourtAvailability {
  if (typeof window === 'undefined') return defaultCourtAvailability()
  try {
    const stored = window.localStorage.getItem(COURT_AVAILABILITY_KEY)
    if (!stored) return defaultCourtAvailability()
    const parsed = JSON.parse(stored) as Record<string, unknown>
    return Object.fromEntries(
      Array.from({ length: 7 }, (_, index) => {
        const courtId = index + 1
        return [courtId, parsed[courtId] !== false]
      }),
    )
  } catch {
    return defaultCourtAvailability()
  }
}

export function saveCourtAvailability(availability: CourtAvailability) {
  window.localStorage.setItem(COURT_AVAILABILITY_KEY, JSON.stringify(availability))
  window.dispatchEvent(new Event(COURT_AVAILABILITY_EVENT))
}
