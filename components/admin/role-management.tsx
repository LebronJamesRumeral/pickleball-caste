'use client'

import Link from 'next/link'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Check, Plus, Save, ShieldCheck, Trash2, X } from 'lucide-react'
import { PickleballLoader } from '@/components/ui/pickleball-loader'
import { useToast } from '@/components/ui/toast-provider'
import { getSupabaseClient } from '@/lib/supabase'

type Service = {
  id: string
  name: string
  description: string
  price: number
  is_active: boolean
}
type Role = {
  id: string
  key: string
  display_name: string | null
  description: string | null
  is_active: boolean | null
  sort_order: number
  service_id: string | null
  service: Service | null
}
type RoleDraft = { name: string; description: string; price: string; is_active: boolean }
type NewRoleDraft = RoleDraft & { createService: boolean }

const reservedRoleKeys = new Set(['customer', 'admin', 'staff'])
const roleKeyFromName = (name: string) => {
  const slug = name.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  return slug && !/^[a-z]/.test(slug) ? `role-${slug}` : slug
}

export function RoleManagement({
  allowActivation = false,
  allowRoleDetailsEditing = false,
  allowCreateDelete = false,
}: {
  allowActivation?: boolean
  allowRoleDetailsEditing?: boolean
  allowCreateDelete?: boolean
}) {
  const supabase = getSupabaseClient()
  const toast = useToast()
  const [roles, setRoles] = useState<Role[]>([])
  const [drafts, setDrafts] = useState<Record<string, RoleDraft>>({})
  const [loading, setLoading] = useState(true)
  const [savingId, setSavingId] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [showCreateForm, setShowCreateForm] = useState(false)
  const [newRole, setNewRole] = useState<NewRoleDraft>({
    name: '',
    description: '',
    price: '0',
    is_active: true,
    createService: true,
  })
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const loadRoles = useCallback(async () => {
    if (!supabase) {
      setError('Role management is temporarily unavailable. Please try again later.')
      setLoading(false)
      return
    }
    const { data, error: roleError } = await supabase
      .from('roles')
      .select('id,key,display_name,description,is_active,sort_order,service_id')
      .order('sort_order')
      .order('key')
    if (roleError) {
      console.error('Could not load roles:', roleError)
      setError('Roles could not be loaded. Please try again.')
      setLoading(false)
      return
    }

    const rows = data ?? []
    const serviceIds = rows.flatMap((role) => role.service_id ? [role.service_id] : [])
    const serviceResult = serviceIds.length
      ? await supabase.from('services').select('id,name,description,price,is_active').in('id', serviceIds)
      : { data: [], error: null }
    if (serviceResult.error) {
      console.error('Could not load booking services:', serviceResult.error)
      setError('Booking services could not be loaded. Please try again.')
      setLoading(false)
      return
    }
    const services = new Map((serviceResult.data ?? []).map((service) => [service.id, service as Service]))
    const nextRoles = rows.map((role) => ({
      ...role,
      service: role.service_id ? services.get(role.service_id) ?? null : null,
    })) as Role[]
    setRoles(nextRoles)
    setDrafts(Object.fromEntries(nextRoles.map((role) => [role.id, {
      name: role.service?.name ?? role.display_name ?? role.key,
      description: role.service?.description ?? role.description ?? '',
      price: role.service ? String(role.service.price) : '',
      is_active: role.service?.is_active ?? role.is_active ?? true,
    }])))
    setError('')
    setLoading(false)
  }, [supabase])

  useEffect(() => {
    void loadRoles()
    if (!supabase) return
    const channel = supabase.channel('admin-role-services')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'roles' }, () => { void loadRoles() })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'services' }, () => { void loadRoles() })
      .subscribe()
    return () => { void supabase.removeChannel(channel) }
  }, [supabase, loadRoles])

  const saveRole = async (role: Role) => {
    if (!supabase) return
    const draft = drafts[role.id]
    const name = allowRoleDetailsEditing ? draft.name.trim() : role.service?.name ?? role.display_name ?? role.key
    const description = allowRoleDetailsEditing ? draft.description.trim() : role.service?.description ?? role.description ?? ''
    const isActive = allowActivation ? draft.is_active : role.service?.is_active ?? role.is_active ?? true
    const price = role.service ? Number(role.service.price) : Number(draft.price)
    if (allowRoleDetailsEditing && (name.length < 2 || name.length > 80)) {
      const message = 'Names must be between 2 and 80 characters.'
      setError(message)
      toast('error', message)
      return
    }
    if (description.length > 500) {
      const message = 'Descriptions must be 500 characters or fewer.'
      setError(message)
      toast('error', message)
      return
    }
    setSavingId(role.id)
    setError('')
    setNotice('')
    const result = role.service
      ? await supabase.rpc('update_role_service', {
        p_role_id: role.id,
        p_service_id: null,
        p_name: name,
        p_description: description,
        p_price: price,
        p_is_active: isActive,
      })
      : await supabase.rpc('admin_update_unlinked_role', {
        p_role_id: role.id,
        p_name: name,
        p_description: description,
        p_is_active: isActive,
      })
    setSavingId(null)
    if (result.error) {
      console.error(`Could not update the ${name} role:`, result.error)
      const message = `Could not save ${name}. Please try again.`
      setError(message)
      toast('error', message)
      return
    }
    setNotice(`${name} saved.`)
    toast('success', `${name} saved.`)
    await loadRoles()
  }

  const createRole = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!supabase) return
    const name = newRole.name.trim()
    const description = newRole.description.trim()
    const key = roleKeyFromName(name)
    const price = Number(newRole.price)
    if (name.length < 2 || name.length > 80 || !key) {
      const message = 'Enter a role name between 2 and 80 characters.'
      setError(message)
      toast('error', message)
      return
    }
    if (description.length > 500) {
      const message = 'Descriptions must be 500 characters or fewer.'
      setError(message)
      toast('error', message)
      return
    }
    if (newRole.createService && (newRole.price.trim() === '' || !Number.isFinite(price) || price < 0)) {
      const message = 'Enter a valid non-negative hourly price.'
      setError(message)
      toast('error', message)
      return
    }

    setCreating(true)
    setError('')
    setNotice('')
    const { error: createError } = await supabase.rpc('admin_create_role', {
      p_key: key,
      p_name: name,
      p_description: description,
      p_create_service: newRole.createService,
      p_price: newRole.createService ? price : null,
      p_is_active: newRole.is_active,
      p_sort_order: Math.max(0, ...roles.map((role) => role.sort_order)) + 1,
    })
    setCreating(false)
    if (createError) {
      const message = createError.code === '23505'
        ? `A role or service named "${name}" already exists. Choose a different name.`
        : `Could not add ${name}. Please check the details and try again.`
      if (createError.code !== '23505') console.error(`Could not create the ${name} role:`, createError)
      setError(message)
      toast('error', message)
      return
    }
    setNewRole({ name: '', description: '', price: '0', is_active: true, createService: true })
    setShowCreateForm(false)
    setNotice(`${name} role added.`)
    toast('success', `${name} role added.`)
    await loadRoles()
  }

  const deleteRole = async (role: Role) => {
    if (!supabase) return
    if (reservedRoleKeys.has(role.key)) {
      const message = 'Built-in roles cannot be deleted.'
      setError(message)
      toast('error', message)
      return
    }

    let serviceAction = 'unlink'
    if (role.service) {
      const choice = window.prompt(
        `What should happen to "${role.service.name}"? Enter keep it without this role, deactivate, or delete. Deleting is only possible when no past bookings use it.`,
        'keep',
      )?.trim().toLowerCase()
      if (!choice) return
      const keepService = choice === 'keep' || choice === 'keep it without this role'
      if (!keepService && !['deactivate', 'delete'].includes(choice)) {
        const message = 'Choose keep it without this role, deactivate, or delete.'
        setError(message)
        toast('error', message)
        return
      }
      serviceAction = keepService ? 'unlink' : choice
    } else if (!window.confirm(`Delete the ${role.display_name ?? 'selected'} role? This cannot be undone.`)) {
      return
    }

    setDeletingId(role.id)
    setError('')
    setNotice('')
    const { count, error: accountCountError } = await supabase
      .from('profiles')
      .select('id', { count: 'exact', head: true })
      .eq('role', role.key)
    if (accountCountError) {
      setDeletingId(null)
      console.error(`Could not check accounts assigned to ${role.key}:`, accountCountError)
      const message = 'Could not check whether any accounts use this role. Please try again.'
      setError(message)
      toast('error', message)
      return
    }
    if ((count ?? 0) > 0) {
      setDeletingId(null)
      const roleName = role.service?.name ?? role.display_name ?? 'this role'
      const message = `Reassign the ${count} account${count === 1 ? '' : 's'} using ${roleName} before deleting this role.`
      setError(message)
      toast('error', message)
      return
    }
    const { error: deleteError } = await supabase.rpc('admin_delete_custom_role', {
      p_role_id: role.id,
      p_service_action: serviceAction,
    })
    setDeletingId(null)
    if (deleteError) {
      const message = deleteError.code === '23503' && serviceAction === 'delete'
        ? `Past bookings use ${role.service?.name ?? 'this service'}, so it cannot be deleted. Choose to keep or deactivate it instead.`
        : 'Could not delete this role. Please try again.'
      if (!(deleteError.code === '23503' && serviceAction === 'delete')) console.error(`Could not delete the ${role.key} role:`, deleteError)
      setError(message)
      toast('error', message)
      return
    }
    setNotice(`${role.service?.name ?? role.display_name ?? role.key} role deleted.`)
    toast('success', 'Role deleted.')
    await loadRoles()
  }

  return (
    <section className="admin-table-card pricing-admin-card role-admin-card" aria-labelledby="role-pricing-title">
      <div className="table-heading">
        <div><div className="section-kicker">ACCOUNT RATES</div><h2 id="role-pricing-title">Roles and booking services</h2></div>
        <div className="role-admin-header-actions">
          {allowCreateDelete && <button type="button" className="button button-outline role-add-button" onClick={() => setShowCreateForm((open) => !open)}><Plus aria-hidden="true" /> Add role</button>}
          <span className="admin-footnote"><ShieldCheck aria-hidden="true" /> Administrator access</span>
        </div>
      </div>
      <p className="role-management-intro">Manage role names, descriptions, booking rates, and availability. Roles automatically link to an unassigned service with the same name.</p>
      {allowCreateDelete && showCreateForm && (
        <form className="role-create-form" onSubmit={(event) => void createRole(event)}>
          <div className="role-create-heading"><strong>Add a role</strong><button type="button" aria-label="Close add role form" onClick={() => setShowCreateForm(false)} disabled={creating}><X aria-hidden="true" /></button></div>
          <div className="role-create-fields">
            <label className="role-edit-field"><span>Role name</span><input required minLength={2} maxLength={80} value={newRole.name} onChange={(event) => setNewRole((current) => ({ ...current, name: event.target.value }))} /></label>
            <label className="role-edit-field"><span>Description</span><input maxLength={500} value={newRole.description} onChange={(event) => setNewRole((current) => ({ ...current, description: event.target.value }))} /></label>
            <label className="role-active-toggle"><input type="checkbox" checked={newRole.createService} onChange={(event) => setNewRole((current) => ({ ...current, createService: event.target.checked }))} /><span>Create or match a linked service by name</span></label>
            {newRole.createService && <>
              <label className="role-edit-discount"><span>Price per hour</span><div><b>₱</b><input required type="number" min="0" step="0.01" value={newRole.price} onChange={(event) => setNewRole((current) => ({ ...current, price: event.target.value }))} /></div></label>
              <label className="role-active-toggle"><input type="checkbox" checked={newRole.is_active} onChange={(event) => setNewRole((current) => ({ ...current, is_active: event.target.checked }))} /><span>Active</span></label>
            </>}
            <button type="submit" className="button button-primary" disabled={creating}>{creating ? 'Adding role…' : <><Plus aria-hidden="true" /> Add role</>}</button>
          </div>
          <p className="role-key-hint">Role names are shown to staff and customers when they choose a booking rate.</p>
        </form>
      )}
      {error && <p className="availability-error role-management-message" role="alert">{error}</p>}
      {notice && <p className="availability-notice role-management-message" role="status">{notice}</p>}
      {loading ? <PickleballLoader variant="section" message="Loading roles and services…" /> : roles.length === 0 ? (
        <div className="availability-state">No roles found.</div>
      ) : (
        <div className="role-edit-list">
          {roles.map((role) => {
            const draft = drafts[role.id]
            const name = role.service?.name ?? role.display_name ?? role.key
            const description = role.service?.description ?? role.description ?? ''
            const isActive = role.service?.is_active ?? role.is_active ?? true
            const changed = (allowRoleDetailsEditing && (draft.name !== name || draft.description !== description))
              || (allowActivation && draft.is_active !== isActive)
            return (
              <article className="role-edit-row" id={`role-service-${role.key}`} key={role.id} tabIndex={-1}>
                <div className="role-edit-identity">
                  {allowActivation ? (
                    <label className="role-active-toggle">
                      <input type="checkbox" checked={draft.is_active} onChange={(event) => setDrafts((current) => ({
                        ...current,
                        [role.id]: { ...current[role.id], is_active: event.target.checked },
                      }))} />
                      <span>{draft.is_active ? 'Active' : 'Inactive'}</span>
                    </label>
                  ) : <span className={`status-badge ${isActive ? 'status-approved' : 'status-cancelled'}`}>{isActive ? 'Active' : 'Inactive'}</span>}
                  {role.service
                    ? <Link className="role-linked-service" href="/admin/pricing">Booking service: {role.service.name}</Link>
                    : <span className="role-linked-service role-unlinked-service">No booking rate</span>}
                </div>
                {allowRoleDetailsEditing ? (
                  <>
                    <label className="role-edit-field">
                      <span>{role.service ? 'Display name' : 'Role name'}</span>
                      <input type="text" maxLength={80} value={draft.name} onChange={(event) => setDrafts((current) => ({
                        ...current,
                        [role.id]: { ...current[role.id], name: event.target.value },
                      }))} />
                    </label>
                    <label className="role-edit-field role-description-field">
                      <span>Description</span>
                      <input type="text" maxLength={500} value={draft.description} onChange={(event) => setDrafts((current) => ({
                        ...current,
                        [role.id]: { ...current[role.id], description: event.target.value },
                      }))} />
                    </label>
                  </>
                ) : (
                  <>
                    <div className="role-edit-field role-readonly-field"><span>Name</span><strong>{name}</strong></div>
                    <div className="role-edit-field role-readonly-field"><span>Description</span><strong>{description || 'No description'}</strong></div>
                  </>
                )}
                {role.service ? (
                  <div className="role-edit-field role-readonly-field"><span>Price per hour</span><strong>₱{Number(role.service.price).toLocaleString('en-PH')}</strong></div>
                ) : <div className="role-edit-field role-readonly-field"><span>Booking rate</span><strong>Not linked</strong></div>}
                <div className="role-edit-actions">
                  <button type="button" className="button button-primary role-save-button" onClick={() => void saveRole(role)} disabled={!changed || savingId === role.id || deletingId === role.id}>
                    {savingId === role.id
                      ? <><PickleballLoader variant="inline" message="Saving role…" /> Saving…</>
                      : changed
                        ? <><Save aria-hidden="true" /> Save changes</>
                        : <><Check aria-hidden="true" /> Saved</>}
                  </button>
                  {allowCreateDelete && <button type="button" className="button button-outline role-delete-button" onClick={() => void deleteRole(role)} disabled={reservedRoleKeys.has(role.key) || savingId === role.id || deletingId === role.id || creating} title={reservedRoleKeys.has(role.key) ? 'Built-in roles cannot be deleted' : 'Delete role'} aria-label={reservedRoleKeys.has(role.key) ? `${name} is a built-in role and cannot be deleted` : `Delete ${name} role`}>
                    {deletingId === role.id ? <PickleballLoader variant="inline" message="Deleting role…" /> : <Trash2 aria-hidden="true" />}
                  </button>}
                </div>
              </article>
            )
          })}
        </div>
      )}
    </section>
  )
}
