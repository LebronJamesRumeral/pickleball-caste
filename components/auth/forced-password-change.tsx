'use client'

import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { getSupabaseClient } from '@/lib/supabase'
import { useToast } from '@/components/ui/toast-provider'

export function ForcedPasswordChange() {
  const supabase = getSupabaseClient()
  const toast = useToast()
  const [required, setRequired] = useState(false)
  const [checking, setChecking] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')

  const checkUser = useCallback(async (userId?: string) => {
    if (!supabase || !userId) {
      setRequired(false)
      setChecking(false)
      return
    }
    setChecking(true)
    const { data, error: profileError } = await supabase
      .from('profiles')
      .select('must_change_password')
      .eq('id', userId)
      .maybeSingle()
    setChecking(false)
    if (profileError) {
      console.error('Could not check the password status:', profileError)
      setError('Your account status could not be checked. Please try again.')
      toast('error', 'Your account status could not be checked. Please try again.')
      return
    }
    setError('')
    setRequired(data?.must_change_password === true)
  }, [supabase, toast])

  useEffect(() => {
    if (!supabase) return
    let active = true
    const check = async (userId?: string) => {
      if (!active) return
      await checkUser(userId)
    }
    const checkCurrentSession = async () => {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
      if (!active) return
      if (sessionError) {
        console.error('Could not check the sign-in status:', sessionError)
        setRequired(false)
        setError('')
        toast('error', 'Your sign-in status could not be checked. Please try again.')
        return
      }
      if (!sessionData.session) {
        setRequired(false)
        setChecking(false)
        setError('')
        return
      }
      const { data, error: userError } = await supabase.auth.getUser()
      if (!active) return
      if (userError || !data.user) {
        if (userError?.name === 'AuthSessionMissingError') {
          setRequired(false)
          setChecking(false)
          setError('')
          return
        }
        console.error('Could not verify the signed-in user:', userError)
        setRequired(false)
        setChecking(false)
        setError('')
        toast('error', 'Your sign-in status could not be checked. Please try again.')
        return
      }
      void check(data.user.id)
    }
    void checkCurrentSession()
    const { data: authListener } = supabase.auth.onAuthStateChange((_event, session) => {
      window.setTimeout(() => {
        if (!active) return
        if (!session) {
          setRequired(false)
          setChecking(false)
          setError('')
          return
        }
        setError('')
        void check(session.user.id)
      }, 0)
    })
    return () => {
      active = false
      authListener.subscription.unsubscribe()
    }
  }, [supabase, checkUser, toast])

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!supabase) return
    if (password.length < 12 || password.length > 72) {
      setError('Choose a password between 12 and 72 characters.')
      return
    }
    if (password !== confirmation) {
      setError('The passwords do not match.')
      return
    }
    setSaving(true)
    setError('')
    const { error: passwordError } = await supabase.auth.updateUser({ password })
    if (passwordError) {
      setSaving(false)
      console.error('Could not change the password:', passwordError)
      setError('Your password could not be changed. Please try again.')
      return
    }
    const { error: completionError } = await supabase.rpc('complete_forced_password_change')
    setSaving(false)
    if (completionError) {
      console.error('Could not update access after changing the password:', completionError)
      setError('Your password changed, but access could not be updated. Please contact support.')
      return
    }
    setPassword('')
    setConfirmation('')
    setRequired(false)
  }

  const retryCheck = async () => {
    if (!supabase) return
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
    if (sessionError) {
      console.error('Could not check the sign-in status:', sessionError)
      setRequired(false)
      setError('')
      toast('error', 'Your sign-in status could not be checked. Please try again.')
      return
    }
    if (!sessionData.session) {
      setRequired(false)
      setError('')
      return
    }
    const { data, error: userError } = await supabase.auth.getUser()
    if (userError) {
      console.error('Could not check the sign-in status:', userError)
      if (userError.name === 'AuthSessionMissingError') {
        setRequired(false)
        setError('')
        return
      }
      setRequired(false)
      setError('')
      toast('error', 'Your sign-in status could not be checked. Please try again.')
      return
    }
    setError('')
    await checkUser(data.user?.id)
  }

  const signOut = async () => {
    if (!supabase) return
    const { error: signOutError } = await supabase.auth.signOut()
    if (signOutError) {
      console.error('Could not sign out:', signOutError)
      setError('Could not sign out. Please try again.')
      toast('error', 'Could not sign out. Please try again.')
    }
    else {
      setRequired(false)
      setError('')
    }
  }

  if (!required) return null

  return (
    <div className="force-password-backdrop">
      <section className="force-password-dialog" role="dialog" aria-modal="true" aria-labelledby="force-password-title">
        <div className="section-kicker">ACCOUNT SECURITY</div>
        <h2 id="force-password-title">Change your password</h2>
        <p>{checking ? 'Checking your account…' : 'Set a new password before continuing to RALLY 7.'}</p>
        {error && <p className="availability-error" role="alert">{error}</p>}
        {required && (
          <form onSubmit={(event) => void submit(event)}>
            <label>New password<input required type="password" minLength={12} maxLength={72} autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} /></label>
            <label>Confirm new password<input required type="password" minLength={12} maxLength={72} autoComplete="new-password" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} /></label>
            <button type="submit" className="button button-primary" disabled={saving || checking}>{saving ? 'Saving password…' : 'Change password'}</button>
          </form>
        )}
        {error && !required && <div className="force-password-actions"><button type="button" className="button button-outline" onClick={() => void retryCheck()}>Retry</button><button type="button" className="button button-primary" onClick={() => void signOut()}>Sign out</button></div>}
      </section>
    </div>
  )
}
