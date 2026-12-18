'use client'

import { useEffect, useRef, type RefObject } from 'react'
import { Eye, EyeOff, LogIn, X } from 'lucide-react'
import { PickleballLoader } from '@/components/ui/pickleball-loader'
import { useBookingWizard } from './use-booking-wizard'
import { BookingSheetHandle } from './booking-sheet-handle'

type Wizard = ReturnType<typeof useBookingWizard>

export function LoginDialog({ wizard, triggerRef }: { wizard: Wizard; triggerRef: RefObject<HTMLElement | null> }) {
  const { loginOpen, setLoginOpen, loginLoading, loginEmail, setLoginEmail, loginPassword, setLoginPassword, showLoginPassword, setShowLoginPassword, loginError, setLoginError, loginNotice, setLoginNotice, submitLogin, sendPasswordReset, resetLoading } = wizard
  const panelRef = useRef<HTMLElement>(null)

  useEffect(() => {
    if (!loginOpen) return
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const dialogTrigger = triggerRef.current
    const panel = panelRef.current
    const focusables = () => panel?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),a[href],[tabindex]:not([tabindex="-1"])') ?? []
    focusables()[0]?.focus()

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setLoginOpen(false)
        return
      }
      if (event.key !== 'Tab') return
      const items = Array.from(focusables())
      if (items.length === 0) return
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
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      const returnTarget = dialogTrigger ?? previousFocus
      window.requestAnimationFrame(() => returnTarget?.focus())
    }
  }, [loginOpen, setLoginOpen, triggerRef])

  if (!loginOpen) return null

  return (
    <div className="booking-auth-backdrop" role="presentation" onMouseDown={(event) => {
      if (!loginLoading && event.target === event.currentTarget) setLoginOpen(false)
    }}>
      <section ref={panelRef} className="booking-auth-panel" role="dialog" aria-modal="true" aria-labelledby="booking-login-title" tabIndex={-1}>
        <BookingSheetHandle onDismiss={() => setLoginOpen(false)} />
        <div className="booking-auth-heading">
          <div><div className="section-kicker">MEMBER ACCESS</div><h2 id="booking-login-title">Log in to your account</h2><p>Unlock the booking rate assigned to your account.</p></div>
          <button type="button" className="modal-close" aria-label="Close sign-in dialog" onClick={() => setLoginOpen(false)}><X aria-hidden="true" /></button>
        </div>
        <form className="booking-auth-form" onSubmit={(event) => void submitLogin(event)}>
          <label>Email address<input required type="email" autoComplete="email" inputMode="email" value={loginEmail} onChange={(event) => setLoginEmail(event.target.value)} /></label>
          <label>Password<div className="booking-password-control"><input required type={showLoginPassword ? 'text' : 'password'} autoComplete="current-password" value={loginPassword} onChange={(event) => setLoginPassword(event.target.value)} /><button type="button" className="booking-password-toggle" onClick={() => setShowLoginPassword((visible) => !visible)} aria-label={showLoginPassword ? 'Hide password' : 'Show password'} aria-pressed={showLoginPassword}>{showLoginPassword ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}</button></div></label>
          {loginError && <p className="availability-error" role="alert">{loginError}</p>}
          {loginNotice && <p className="availability-notice" role="status">{loginNotice}</p>}
          <button type="submit" className="button button-primary" disabled={loginLoading}>{loginLoading ? <><PickleballLoader variant="inline" message="Signing in…" /> Signing in…</> : <><LogIn aria-hidden="true" /> Log in</>}</button>
          <button type="button" className="booking-password-reset" onClick={() => void sendPasswordReset()} disabled={resetLoading}>{resetLoading ? 'Sending reset link…' : 'Forgot password? Send a reset link'}</button>
        </form>
      </section>
    </div>
  )
}
