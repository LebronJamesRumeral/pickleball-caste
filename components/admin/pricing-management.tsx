'use client'

import Link from 'next/link'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import { Check, Plus, Save, ShieldCheck, X } from 'lucide-react'
import { AdminShell } from '@/components/admin/admin-shell'
import { PickleballLoader } from '@/components/ui/pickleball-loader'
import { useToast } from '@/components/ui/toast-provider'
import { getSupabaseClient } from '@/lib/supabase'

type Service = {
  id: string
  name: string
  description: string
  price: number
  is_active: boolean
  sort_order: number
  role_key: string | null
  role_name: string | null
}
type RoleLink = { key: string; service_id: string | null; display_name: string | null }
type Extras = { paddle_rental_price: number; pickleballs_price: number }

const formatPrice = (value: number) => `₱${Number(value).toLocaleString('en-PH')}`
const roleKeyFromName = (name: string) => {
  const slug = name.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  return slug && !/^[a-z]/.test(slug) ? `role-${slug}` : slug
}

export function PricingManagement() {
  const router = useRouter()
  const supabase = getSupabaseClient()
  const toast = useToast()
  const [authorized, setAuthorized] = useState(false)
  const [services, setServices] = useState<Service[]>([])
  const [prices, setPrices] = useState<Record<string, string>>({})
  const [names, setNames] = useState<Record<string, string>>({})
  const [descriptions, setDescriptions] = useState<Record<string, string>>({})
  const [activeValues, setActiveValues] = useState<Record<string, boolean>>({})
  const [showCreateService, setShowCreateService] = useState(false)
  const [creatingService, setCreatingService] = useState(false)
  const [newService, setNewService] = useState({ name: '', description: '', price: '0', createRole: true })
  const [extras, setExtras] = useState<Extras>({ paddle_rental_price: 100, pickleballs_price: 80 })
  const [extraValues, setExtraValues] = useState({ paddle_rental_price: '100', pickleballs_price: '80' })
  const [loading, setLoading] = useState(true)
  const [savingService, setSavingService] = useState<string | null>(null)
  const [savingExtras, setSavingExtras] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const loadPricing = useCallback(async () => {
    if (!supabase) return
    const [serviceResult, roleResult, extrasResult] = await Promise.all([
      supabase.from('services').select('id,name,description,price,is_active,sort_order').order('sort_order').order('name'),
      supabase.from('roles').select('key,service_id,display_name').order('key'),
      supabase.from('pricing_settings').select('paddle_rental_price,pickleballs_price').eq('id', true).single(),
    ])
    if (serviceResult.error || roleResult.error || extrasResult.error || !extrasResult.data) {
      console.error('Could not load pricing:', serviceResult.error ?? roleResult.error ?? extrasResult.error)
      setError('Pricing could not be loaded. Please try again.')
      setLoading(false)
      return
    }
    const links = roleResult.data as RoleLink[]
    const rows = (serviceResult.data ?? []).map((service) => {
      const linkedRole = links.find((role) => role.service_id === service.id)
      return {
        ...service,
        role_key: linkedRole?.key ?? null,
        role_name: linkedRole ? service.name : null,
      }
    }) as Service[]
    const extrasRow = extrasResult.data as Extras
    setServices(rows)
    setPrices(Object.fromEntries(rows.map((service) => [service.id, String(service.price)])))
    setNames(Object.fromEntries(rows.map((service) => [service.id, service.name])))
    setDescriptions(Object.fromEntries(rows.map((service) => [service.id, service.description])))
    setActiveValues(Object.fromEntries(rows.map((service) => [service.id, service.is_active])))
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
      setError('Pricing management is temporarily unavailable. Please try again later.')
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
        if (profileError) console.error('Could not verify administrator access:', profileError)
        setError('This account does not have administrator access.')
        setLoading(false)
        await supabase.auth.signOut()
        return
      }
      setAuthorized(true)
      await loadPricing()
    }
    void authorize()
    const channel = supabase.channel('admin-pricing-services')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'services' }, () => { void loadPricing() })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'roles' }, () => { void loadPricing() })
      .subscribe()
    return () => {
      active = false
      void supabase.removeChannel(channel)
    }
  }, [supabase, router, loadPricing])

  const saveService = async (service: Service) => {
    if (!supabase) return
    const value = Number(prices[service.id])
    const name = service.role_key ? service.name : names[service.id]?.trim() ?? ''
    const description = service.role_key ? service.description : descriptions[service.id]?.trim() ?? ''
    if (name.length < 2 || name.length > 80) {
      setError('Enter a service name between 2 and 80 characters.')
      toast('error', 'Enter a service name between 2 and 80 characters.')
      return
    }
    if (description.length > 500) {
      setError('Service descriptions must be 500 characters or fewer.')
      toast('error', 'Service descriptions must be 500 characters or fewer.')
      return
    }
    if (!Number.isFinite(value) || value < 0 || prices[service.id].trim() === '') {
      setError('Enter a valid non-negative price.')
      toast('error', 'Enter a valid non-negative price.')
      return
    }
    setSavingService(service.id)
    setError('')
    setNotice('')
    const { error: saveError } = await supabase.rpc('update_role_service', {
      p_role_id: null,
      p_service_id: service.id,
      p_name: name,
      p_description: description,
      p_price: value,
      p_is_active: activeValues[service.id] ?? service.is_active,
    })
    setSavingService(null)
    if (saveError) {
      console.error(`Could not update the ${service.name} service:`, saveError)
      setError(`Could not save ${service.name}. Please try again.`)
      toast('error', `Could not save ${service.name}. Please try again.`)
      return
    }
    setNotice(`${name} saved. Linked roles and public pricing update live.`)
    toast('success', `${name} saved.`)
    await loadPricing()
  }

  const createService = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!supabase) return
    const name = newService.name.trim()
    const description = newService.description.trim()
    const price = Number(newService.price)
    const roleKey = roleKeyFromName(name)
    if (name.length < 2 || name.length > 80 || description.length > 500 ||
        newService.price.trim() === '' || !Number.isFinite(price) || price < 0 ||
        (newService.createRole && !roleKey)) {
      const message = 'Enter a service name, description of 500 characters or fewer, and a valid non-negative price.'
      setError(message)
      toast('error', message)
      return
    }
    setCreatingService(true)
    setError('')
    setNotice('')
    const { error: createError } = await supabase.rpc('admin_create_service', {
      p_name: name,
      p_description: description,
      p_price: price,
      p_duration_minutes: 60,
      p_create_role: newService.createRole,
      p_role_key: newService.createRole ? roleKey : null,
      p_sort_order: Math.max(0, ...services.map((service) => service.sort_order)) + 1,
    })
    setCreatingService(false)
    if (createError) {
      const message = createError.code === '23505'
        ? `A service or role named "${name}" already exists. Choose a different name.`
        : `Could not add ${name}. Please check the details and try again.`
      if (createError.code !== '23505') console.error(`Could not create the ${name} service:`, createError)
      setError(message)
      toast('error', message)
      return
    }
    setNewService({ name: '', description: '', price: '0', createRole: true })
    setShowCreateService(false)
    setNotice(`${name} service created${newService.createRole ? ' with a linked role' : ''}.`)
    toast('success', `${name} service created.`)
    await loadPricing()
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
      console.error('Could not update add-on prices:', saveError)
      setError('Could not save add-on prices. Please try again.')
      toast('error', 'Could not save add-on prices. Please try again.')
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
          <div className="admin-heading"><div><div className="section-kicker">COURT OPERATIONS · PRICING</div><h1>Edit <em>pricing.</em></h1><p>Manage hourly rates and availability for booking services.</p></div><Link className="button button-outline" href="/#pricing">View public pricing</Link></div>
          {error && <p className="availability-error" role="alert">{error}</p>}
          {notice && <p className="availability-notice" role="status">{notice}</p>}
          <section className="admin-table-card pricing-admin-card" aria-labelledby="service-prices-title">
            <div className="table-heading"><div><div className="section-kicker">HOURLY RATES</div><h2 id="service-prices-title">Booking services</h2></div><div className="role-admin-header-actions"><button type="button" className="button button-outline role-add-button" onClick={() => setShowCreateService((open) => !open)}><Plus aria-hidden="true" /> Add service</button><span className="admin-footnote"><ShieldCheck aria-hidden="true" /> Administrator access</span></div></div>
            {showCreateService && <form className="role-create-form" onSubmit={(event) => void createService(event)}>
              <div className="role-create-heading"><strong>Add a booking service</strong><button type="button" aria-label="Close add service form" onClick={() => setShowCreateService(false)} disabled={creatingService}><X aria-hidden="true" /></button></div>
              <div className="role-create-fields">
                <label className="role-edit-field"><span>Service name</span><input required minLength={2} maxLength={80} value={newService.name} onChange={(event) => setNewService((current) => ({ ...current, name: event.target.value }))} /></label>
                <label className="role-edit-field"><span>Description</span><input maxLength={500} value={newService.description} onChange={(event) => setNewService((current) => ({ ...current, description: event.target.value }))} /></label>
                <label className="role-edit-discount"><span>Price per hour</span><div><b>₱</b><input required type="number" min="0" step="0.01" value={newService.price} onChange={(event) => setNewService((current) => ({ ...current, price: event.target.value }))} /></div></label>
                <label className="role-active-toggle"><input type="checkbox" checked={newService.createRole} onChange={(event) => setNewService((current) => ({ ...current, createRole: event.target.checked }))} /><span>Create or match a linked role by name</span></label>
                <button type="submit" className="button button-primary" disabled={creatingService}>{creatingService ? 'Adding service…' : <><Plus aria-hidden="true" /> Add service</>}</button>
              </div>
            </form>}
            {loading ? <PickleballLoader variant="section" message="Loading current prices…" /> : services.length === 0 ? <div className="availability-state">No services found.</div> : (
              <div className="pricing-edit-list">
                {services.map((service) => {
                  const currentPrice = Number(prices[service.id])
                  const currentName = service.role_key ? service.name : names[service.id] ?? service.name
                  const currentDescription = service.role_key ? service.description : descriptions[service.id] ?? service.description
                  const hasUnsavedChanges =
                    currentPrice !== Number(service.price) ||
                    (!service.role_key && (currentName !== service.name || currentDescription !== service.description)) ||
                    (activeValues[service.id] ?? service.is_active) !== service.is_active
                  return (
                    <article className="pricing-edit-row" key={service.id}>
                      <div className="pricing-edit-main">
                        <div className="pricing-edit-fields">
                          <label className="pricing-edit-name">
                            <span>Service name</span>
                            {service.role_key ? (
                              <input className="pricing-readonly-value" type="text" value={service.name} readOnly aria-label={`Name for ${service.name}`} />
                            ) : (
                              <input
                                type="text"
                                value={names[service.id] ?? ''}
                                onChange={(event) => setNames((current) => ({ ...current, [service.id]: event.target.value }))}
                                aria-label={`Name for ${service.name}`}
                              />
                            )}
                          </label>
                          <label className="pricing-edit-description">
                            <span>Description</span>
                            {service.role_key ? (
                              <input className="pricing-readonly-value" type="text" value={service.description} readOnly aria-label={`Description for ${service.name}`} />
                            ) : (
                              <input
                                type="text"
                                value={descriptions[service.id] ?? ''}
                                onChange={(event) => setDescriptions((current) => ({ ...current, [service.id]: event.target.value }))}
                                aria-label={`Description for ${service.name}`}
                              />
                            )}
                          </label>
                        </div>
                        <div className="pricing-edit-meta">
                          <Link className="role-linked-service" href="/admin/accounts">{service.role_name ? `Booking rate: ${service.role_name}` : 'No booking rate'}</Link>
                          <span className="pricing-who-books"><strong>Who can book this:</strong> {service.role_key === 'customer' ? 'Everyone, including guests (Walk-in)' : service.role_name ?? 'Not available for booking'}</span>
                          <label className="role-active-toggle"><input type="checkbox" checked={activeValues[service.id] ?? service.is_active} onChange={(event) => setActiveValues((current) => ({ ...current, [service.id]: event.target.checked }))} /><span>{activeValues[service.id] ?? service.is_active ? 'Active' : 'Inactive'}</span></label>
                          {hasUnsavedChanges && <div className="pricing-unsaved" role="status"><strong>Unsaved changes</strong><span>Preview updates below</span></div>}
                        </div>
                      </div>
                      <div className="pricing-edit-controls">
                        <label className="pricing-edit-input">
                          <span>Price per hour</span>
                          <div><b>₱</b><input type="number" min="0" step="0.01" inputMode="decimal" aria-label={`${service.name} hourly price`} value={prices[service.id] ?? ''} onChange={(event) => setPrices((current) => ({ ...current, [service.id]: event.target.value }))} /></div>
                        </label>
                        <div className="pricing-public-preview" aria-live="polite"><span>Public preview</span><strong>{currentName || 'Service name'}</strong><small>{formatPrice(currentPrice)} / hour</small></div>
                        <button type="button" className="button button-primary pricing-save button-busy-stable" onClick={() => void saveService(service)} disabled={savingService === service.id || !hasUnsavedChanges}>
                          {savingService === service.id
                            ? <><PickleballLoader variant="inline" message="Saving…" /> Saving…</>
                            : hasUnsavedChanges
                              ? <><Save aria-hidden="true" /> Save changes</>
                              : <><Check aria-hidden="true" /> Saved</>}
                        </button>
                      </div>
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
          <p className="admin-footnote"><ShieldCheck aria-hidden="true" /> Only administrators can change booking prices.</p>
        </div>
    </AdminShell>
  )
}
