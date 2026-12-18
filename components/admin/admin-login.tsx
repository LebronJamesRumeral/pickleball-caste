'use client'

import { FormEvent, useState } from 'react'
import { useRouter } from 'next/navigation'
import { CalendarCheck, Eye, EyeOff, LockKeyhole, Mail, ShieldCheck, Users } from 'lucide-react'
import { PickleballLoader } from '@/components/ui/pickleball-loader'
import { useToast } from '@/components/ui/toast-provider'
import { getSupabaseClient } from '@/lib/supabase'

export function AdminLogin() {
  const router = useRouter()
  const toast = useToast()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const supabase = getSupabaseClient()
    if (!supabase) {
      setError('Staff sign-in is temporarily unavailable. Please try again later.')
      toast('error', 'Staff sign-in is temporarily unavailable. Please try again later.')
      return
    }
    setLoading(true)
    setError('')
    const { error: signInError } = await supabase.auth.signInWithPassword({ email, password })
    setLoading(false)
    if (signInError) {
      console.error('Staff sign-in failed:', signInError)
      setError('Could not sign in with those details. Check your email and password.')
      toast('error', 'Could not sign in with those details. Check your email and password.')
      return
    }
    const { data: userData, error: userError } = await supabase.auth.getUser()
    if (userError || !userData.user) {
      if (userError) console.error('Could not verify the staff account:', userError)
      await supabase.auth.signOut()
      setError('This account does not have administrator access.')
      toast('error', 'This account does not have administrator access.')
      return
    }
    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', userData.user.id)
      .maybeSingle()
    if (profileError || profile?.role !== 'admin') {
      if (profileError) console.error('Could not check staff access:', profileError)
      await supabase.auth.signOut()
      setError('This account does not have administrator access.')
      toast('error', 'This account does not have administrator access.')
      return
    }
    router.replace('/admin')
  }

  return (
    <main className="admin-login-split">
      <section className="admin-login-showcase">
        <div className="admin-login-brand">
          <span className="brand-mark" aria-hidden="true"><svg viewBox="0 0 52 52" role="presentation"><defs><linearGradient id="staff-login-gradient" x1="0" y1="0" x2="1" y2="1"><stop stopColor="var(--brand-pink)"/><stop offset="1" stopColor="var(--brand-violet)"/></linearGradient></defs><g fill="none" stroke="url(#staff-login-gradient)" strokeWidth="3.2" strokeLinecap="round"><path d="M10 12c-4 4-4 10 0 14s10 4 14 0L10 12Z"/><path d="m12 27 13 14"/><path d="M42 12c4 4 4 10 0 14s-10 4-14 0l14-14Z"/><path d="M40 27 27 41"/></g><circle cx="26" cy="19" r="8" fill="url(#staff-login-gradient)"/><g fill="var(--brand-background)"><circle cx="23" cy="17" r="1.1"/><circle cx="29" cy="17" r="1.1"/><circle cx="26" cy="22" r="1.1"/></g></svg></span>
          <span><strong>RALLY <i>7</i></strong><small>COURT ADMINISTRATION</small></span>
        </div>

        <div className="admin-login-intro">
          <div className="section-kicker">STAFF OPERATIONS</div>
          <h1>A smarter way to manage <em>every match.</em></h1>
          <p>Review reservations, verify payment proof, and keep every court organized in one connected dashboard.</p>
        </div>

        <div className="admin-login-features">
          <article><span><CalendarCheck aria-hidden="true"/></span><div><strong>COURT SCHEDULE</strong><small>Track bookings and court assignments</small></div></article>
          <article><span><ShieldCheck aria-hidden="true"/></span><div><strong>PAYMENT REVIEW</strong><small>Verify proof and confirm reservations</small></div></article>
          <article><span><Users aria-hidden="true"/></span><div><strong>STAFF OPERATIONS</strong><small>Keep players and court activity organized</small></div></article>
        </div>
      </section>

      <section className="admin-login-panel">
        <div className="admin-login-card">
          <div className="admin-login-heading">
            <div className="section-kicker">WELCOME BACK</div>
            <h2>Sign in</h2>
            <p>Enter your staff account details.</p>
          </div>

          <form onSubmit={handleSubmit}>
            <label htmlFor="staff-email">Email</label>
            <div className="admin-login-field"><Mail aria-hidden="true"/><input id="staff-email" type="email" autoComplete="username" placeholder="staff@rally7.ph" value={email} onChange={(event) => setEmail(event.target.value)} required /></div>

            <label htmlFor="staff-password">Password</label>
            <div className="admin-login-field"><LockKeyhole aria-hidden="true"/><input id="staff-password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" placeholder="Enter your password" value={password} onChange={(event) => setPassword(event.target.value)} required /><button type="button" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword((value) => !value)}>{showPassword ? <EyeOff aria-hidden="true"/> : <Eye aria-hidden="true"/>}</button></div>

            {error&&<p className="availability-error" role="alert">{error}</p>}
            <button className="admin-login-submit" type="submit" disabled={loading}>{loading ? <><PickleballLoader variant="inline" message="Signing in…" /> Signing in…</> : 'Login'} <span aria-hidden="true">→</span></button>
          </form>

          <div className="admin-login-footer"><small>© 2026 RALLY 7 · Court Administration</small><span><ShieldCheck aria-hidden="true"/> Secure staff access</span></div>
        </div>
      </section>
    </main>
  )
}
