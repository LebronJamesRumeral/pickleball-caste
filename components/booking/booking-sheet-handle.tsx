'use client'

import { useRef, type PointerEvent } from 'react'

export function BookingSheetHandle({ onDismiss }: { onDismiss: () => void }) {
  const startY = useRef<number | null>(null)

  const startDrag = (event: PointerEvent<HTMLSpanElement>) => {
    startY.current = event.clientY
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  const finishDrag = (event: PointerEvent<HTMLSpanElement>) => {
    if (startY.current !== null && event.clientY - startY.current > 64) onDismiss()
    startY.current = null
  }

  return <span className="booking-sheet-handle" aria-hidden="true" onPointerDown={startDrag} onPointerUp={finishDrag} onPointerCancel={() => { startY.current = null }} />
}
