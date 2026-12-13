'use client'

import Link from 'next/link'
import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Check, Save, ShieldCheck } from 'lucide-react'
import { AdminShell } from '@/components/admin/admin-shell'
import { PickleballLoader } from '@/components/ui/pickleball-loader'
import { useToast } from '@/components/ui/toast-provider'
import { getSupabaseClient } from '@/lib/supabase'

type Service = { id: string; name: string; description: string; price: number; is_active: boolean; sort_order: number }
type Extras = { paddle_rental_price: number; pickleballs_price: number }

const formatPrice = (value: number) => `₱${Number(value).toLocaleString('en-PH')}`

export function PricingManagement() {
  const router = useRouter()
  const supabase = getSupabaseClient()
  const toast = useToast()
  const [authorized, setAuthorized] = useState(false)
  const [services, setServices] = useState<Service[]>([])
  const [prices, setPrices] = useState<Record<string, string>>({})
  const [extras, setExtras] = useState<Extras>({ paddle_rental_price: 100, pickleballs_price: 80 })
  const [extraValues, setExtraValues] = useState({ paddle_rental_price: '100', pickleballs_price: '80' })
  const [loading, setLoading] = useState(true)
  const [savingService, setSavingService] = useState<string | null>(null)
  const [savingExtras, setSavingExtras] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const loadPricing = useCallback(async () => {
    if (!supabase) return
    const [serviceResult, extrasResult] = await Promise.all([
      supabase.from('services').select('id,name,description,price,is_active,sort_order').order('sort_order').order('name'),
      supabase.from('pricing_settings').select('paddle_rental_price,pickleballs_price').eq('id', true).single(),
    ])
    if (serviceResult.error || extrasResult.error || !extrasResult.data) {
      setError(`Pricing could not be loaded: ${serviceResult.error?.message ?? extrasResult.error?.message ?? 'No pricing settings found.'}`)
      setLoading(false)
      return
    }
    const rows = serviceResult.data as Service[]
    const extrasRow = extrasResult.data as Extras
    setServices(rows)
    setPrices(Object.fromEntries(rows.map((service) => [service.id, String(service.price)])))
    setExtras(extrasRow)
    setExtraValues({
      paddle_rental_price: String(extrasRow.paddle_rental_price),
      pickleballs_price: String(extrasRow.pickleballs_price),
    })
    setError('')
    setLoading(false)
  }, [supabase])

  useEffect(() => {
    if (!supabase) {
      setError('Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY to manage pricing.')
      setLoading(false)
      return
    }
    let active = true
    const authorize = async () => {
      const { data: userData, error: userError } = await supabase.auth.getUser()
      if (!active) return
      if (userError || !userData.user) {
        router.replace('/admin-login')
        return
      }
      const { data: profile, error: profileError } = await supabase.from('profiles').select('role').eq('id', userData.user.id).single()
      if (!active) return
      if (profileError || profile?.role !== 'admin') {
        setError('This account does not have administrator access.')
        setLoading(false)
        await supabase.auth.signOut()
        return
      }
      setAuthorized(true)
      await loadPricing()
    }
    void authorize()
    return () => { active = false }
  }, [supabase, router, loadPricing])

  const saveService = async (service: Service) => {
    if (!supabase) return
    const value = Number(prices[service.id])
    if (!Number.isFinite(value) || value < 0 || prices[service.id].trim() === '') {
      setError('Enter a valid non-negative price.')
      toast('error', 'Enter a valid non-negative price.')
      return
    }
    setSavingService(service.id)
    setError('')
    setNotice('')
    const { error: saveError } = await supabase.from('services').update({ price: value }).eq('id', service.id)
    setSavingService(null)
    if (saveError) {
      setError(`Could not update ${service.name}: ${saveError.message}`)
      toast('error', `Could not update ${service.name}: ${saveError.message}`)
      return
    }
    setServices((current) => current.map((item) => item.id === service.id ? { ...item, price: value } : item))
    setNotice(`${service.name} price saved. The public pricing page updates live.`)
    toast('success', `${service.name} price saved.`)
  }

  const saveExtras = async () => {
    if (!supabase) return
    const paddle = Number(extraValues.paddle_rental_price)
    const balls = Number(extraValues.pickleballs_price)
    if (!Number.isFinite(paddle) || paddle < 0 || extraValues.paddle_rental_price.trim() === '' ||
        !Number.isFinite(balls) || balls < 0 || extraValues.pickleballs_price.trim() === '') {
      setError('Enter valid non-negative prices for both extras.')
      toast('error', 'Enter valid non-negative prices for both extras.')
      return
    }
    setSavingExtras(true)
    setError('')
    setNotice('')
    const { error: saveError } = await supabase.from('pricing_settings').update({
      paddle_rental_price: paddle,
      pickleballs_price: balls,
    }).eq('id', true)
    setSavingExtras(false)
    if (saveError) {
      setError(`Could not update add-on prices: ${saveError.message}`)
      toast('error', `Could not update add-on prices: ${saveError.message}`)
      return
    }
    setExtras({ paddle_rental_price: paddle, pickleballs_price: balls })
    setNotice('Add-on prices saved. The public pricing page updates live.')
    toast('success', 'Add-on prices saved.')
  }

  const signOut = async () => {
    await supabase?.auth.signOut()
    router.replace('/admin-login')
  }

  if (!authorized) {
    return <main className="admin-page"><section className="admin-content">{loading ? <PickleballLoader variant="section" message="Checking staff access…" /> : <div className="admin-empty">{error}</div>}</section></main>
  }

  return (
    <AdminShell activeNav="pricing" subtitle="Public price list" onSignOut={signOut}>
        <div className="admin-content">
          <div className="admin-heading"><div><div className="section-kicker">COURT OPERATIONS · PRICING</div><h1>Edit <em>pricing.</em></h1><p>Changes here update the rates displayed on the public landing page and booking flow.</p></div><Link className="button button-outline" href="/#pricing">View public pricing</Link></div>
          {error && <p className="availability-error" role="alert">{error}</p>}
          {notice && <p className="availability-notice" role="status">{notice}</p>}
          <section className="admin-table-card pricing-admin-card" aria-labelledby="service-prices-title">
            <div className="table-heading"><div><div className="section-kicker">HOURLY RATES</div><h2 id="service-prices-title">Booking services</h2></div><span className="admin-footnote"><ShieldCheck aria-hidden="true" /> Admin-only editing</span></div>
            {loading ? <PickleballLoader variant="section" message="Loading current prices…" /> : services.length === 0 ? <div className="availability-state">No services found.</div> : (
              <div className="pricing-edit-list">
                {services.map((service) => {
                  const currentPrice = Number(prices[service.id])
                  const hasUnsavedChanges = currentPrice !== Number(service.price)
                  return (
                    <article className="pricing-edit-row" key={service.id}>
                      <div className="pricing-edit-copy">
                        <strong>{service.name}</strong>
                        <small>{service.description || 'No description'}</small>
                        <span className={`status-badge ${service.is_active ? 'status-approved' : 'status-cancelled'}`}>{service.is_active ? 'Shown publicly' : 'Hidden publicly'}</span>
                        {hasUnsavedChanges && <div className="pricing-unsaved" role="status"><strong>Unsaved changes</strong><span>{formatPrice(service.price)} → {formatPrice(currentPrice)}</span></div>}
                      </div>
                      <label className="pricing-edit-input">
                        <span>Price per hour</span>
                        <div><b>₱</b><input type="number" min="0" step="0.01" inputMode="decimal" aria-label={`${service.name} hourly price`} value={prices[service.id] ?? ''} onChange={(event) => setPrices((current) => ({ ...current, [service.id]: event.target.value }))} /></div>
                      </label>
                      <div className="pricing-public-preview" aria-live="polite"><span>Public preview</span><strong>{formatPrice(currentPrice)} <small>/ hour</small></strong></div>
                      <button type="button" className="button button-primary pricing-save button-busy-stable" onClick={() => void saveService(service)} disabled={savingService === service.id || Number(prices[service.id]) === Number(service.price)}>{savingService === service.id ? <><PickleballLoader variant="inline" message="Saving price…" /> Saving…</> : <><Save aria-hidden="true" /> Save</>}</button>
                    </article>
                  )
                })}
              </div>
            )}
          </section>
          <section className="admin-table-card pricing-admin-card" aria-labelledby="extras-prices-title">
            <div className="table-heading"><div><div className="section-kicker">OPTIONAL EXTRAS</div><h2 id="extras-prices-title">Add-on pricing</h2></div></div>
            <div className="pricing-extras-grid">
              <label className="pricing-edit-input"><span>Paddle rental · each per hour</span><div><b>₱</b><input type="number" min="0" step="0.01" inputMode="decimal" aria-label="Paddle rental price per hour" value={extraValues.paddle_rental_price} onChange={(event) => setExtraValues((current) => ({ ...current, paddle_rental_price: event.target.value }))} /></div></label>
              <label className="pricing-edit-input"><span>Pickleballs to keep · each</span><div><b>₱</b><input type="number" min="0" step="0.01" inputMode="decimal" aria-label="Pickleball price each" value={extraValues.pickleballs_price} onChange={(event) => setExtraValues((current) => ({ ...current, pickleballs_price: event.target.value }))} /></div></label>
              <button type="button" className="button button-primary pricing-save button-busy-stable" onClick={() => void saveExtras()} disabled={savingExtras || (Number(extraValues.paddle_rental_price) === Number(extras.paddle_rental_price) && Number(extraValues.pickleballs_price) === Number(extras.pickleballs_price))}>{savingExtras ? <><PickleballLoader variant="inline" message="Saving add-ons…" /> Saving…</> : <><Check aria-hidden="true" /> Save add-ons</>}</button>
            </div>
          </section>
          <p className="admin-footnote"><ShieldCheck aria-hidden="true" /> All changes are saved in Supabase; only authenticated admins can change prices.</p>
        </div>
    </AdminShell>
  )
}
