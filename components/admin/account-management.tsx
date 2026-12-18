'use client'

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import { ChevronLeft, ChevronRight, KeyRound, LockKeyhole, Pencil, Plus, Search, ShieldCheck, SlidersHorizontal, UserRound, UserRoundPlus, X } from 'lucide-react'
import { AdminShell } from '@/components/admin/admin-shell'
import { RoleManagement } from '@/components/admin/role-management'
import { PickleballLoader } from '@/components/ui/pickleball-loader'
import { useToast } from '@/components/ui/toast-provider'
import { getSupabaseClient } from '@/lib/supabase'

type Account = {
  id: string
  email: string | null
  full_name: string
  mobile: string
  role: string
  is_active: boolean
  must_change_password: boolean
  created_at: string
}
type RoleOption = { key: string; display_name: string; is_active: boolean; service_id: string | null }
type FormMode = { kind: 'create' } | { kind: 'edit'; account: Account } | null
type CreateMethod = 'invite' | 'password'

const pageSize = 10
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
const normalizeMobile = (value: string) => value.trim().replace(/[\s-]/g, '')
const validMobile = (value: string) => /^(09\d{9}|\+639\d{9})$/.test(normalizeMobile(value))
const formatDate = (value: string) => new Date(value).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' })

export function AccountManagement() {
  const router = useRouter()
  const supabase = getSupabaseClient()
  const toast = useToast()
  const [authorized, setAuthorized] = useState(false)
  const [currentUserId, setCurrentUserId] = useState('')
  const [accounts, setAccounts] = useState<Account[]>([])
  const [roles, setRoles] = useState<RoleOption[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [retryAction, setRetryAction] = useState<(() => Promise<void>) | null>(null)
  const [notice, setNotice] = useState('')
  const [search, setSearch] = useState('')
  const [roleFilter, setRoleFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')
  const [currentPage, setCurrentPage] = useState(1)
  const [formMode, setFormMode] = useState<FormMode>(null)
  const [passwordAccount, setPasswordAccount] = useState<Account | null>(null)
  const [passwordForm, setPasswordForm] = useState({ password: '', confirmation: '' })
  const [passwordError, setPasswordError] = useState('')
  const [createMethod, setCreateMethod] = useState<CreateMethod>('password')
  const [createForm, setCreateForm] = useState({ fullName: '', email: '', mobile: '', role: 'customer', password: '' })
  const [editForm, setEditForm] = useState({ fullName: '', mobile: '', role: '' })
  const [mobileError, setMobileError] = useState('')

  const loadAccounts = useCallback(async () => {
    if (!supabase) return
    const { data, error: loadError } = await supabase
      .from('profiles')
      .select('id,email,full_name,mobile,role,is_active,must_change_password,created_at')
      .order('created_at', { ascending: false })
    if (loadError) {
      console.error('Could not load accounts:', loadError)
      const message = 'Accounts could not be loaded. Please try again.'
      setError(message)
      toast('error', message)
      setLoading(false)
      return
    }
    setAccounts((data ?? []) as Account[])
    setError('')
    setLoading(false)
  }, [supabase, toast])

  const loadRoles = useCallback(async () => {
    if (!supabase) return
    const { data, error: roleError } = await supabase
      .from('roles')
      .select('key,display_name,is_active,service_id')
      .order('sort_order')
      .order('key')
    if (roleError) {
      console.error('Could not load roles:', roleError)
      setError('Roles could not be loaded. Please try again.')
      return
    }
    const rows = data ?? []
    const serviceIds = rows.flatMap((role) => role.service_id ? [role.service_id] : [])
    const serviceResult = serviceIds.length
      ? await supabase.from('services').select('id,name,is_active').in('id', serviceIds)
      : { data: [], error: null }
    if (serviceResult.error) {
      console.error('Could not load linked services:', serviceResult.error)
      setError('Linked services could not be loaded. Please try again.')
      return
    }
    const serviceById = new Map((serviceResult.data ?? []).map((service) => [service.id, service]))
    setRoles(rows.map((role) => {
      const service = role.service_id ? serviceById.get(role.service_id) : null
      return {
        key: role.key,
        service_id: role.service_id,
        display_name: service?.name ?? role.display_name ?? role.key,
        is_active: service?.is_active ?? role.is_active ?? true,
      }
    }) as RoleOption[])
  }, [supabase])

  const focusLinkedServiceEditor = (roleKey: string) => {
    const editor = document.getElementById(`role-service-${roleKey}`)
    if (!editor) {
      toast('error', `The linked service editor for ${roleKey} could not be found.`)
      return
    }
    editor.scrollIntoView({ behavior: 'smooth', block: 'center' })
    editor.querySelector<HTMLInputElement>('input[type="text"]')?.focus({ preventScroll: true })
  }

  useEffect(() => {
    if (!supabase) {
      setError('Account management is temporarily unavailable. Please try again later.')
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
      const { data: profile, error: profileError } = await supabase
        .from('profiles')
        .select('role,is_active,must_change_password')
        .eq('id', userData.user.id)
        .maybeSingle()
      if (!active) return
      if (profileError || profile?.role !== 'admin' || !profile.is_active || profile.must_change_password) {
        if (profileError) console.error('Could not verify administrator access:', profileError)
        setError(profileError
          ? 'Administrator access could not be verified. Please sign in again.'
          : 'This account does not have administrator access.')
        setLoading(false)
        await supabase.auth.signOut()
        return
      }
      setCurrentUserId(userData.user.id)
      setAuthorized(true)
      await Promise.all([loadAccounts(), loadRoles()])
    }
    void authorize()
    const channel = supabase.channel('admin-account-profiles')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, () => { void loadAccounts() })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'roles' }, () => { void loadRoles() })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'services' }, () => { void loadRoles() })
      .subscribe()
    return () => {
      active = false
      void supabase.removeChannel(channel)
    }
  }, [supabase, router, loadAccounts, loadRoles])

  const filteredAccounts = useMemo(() => {
    const query = search.trim().toLowerCase()
    return accounts.filter((account) =>
      (!query || `${account.full_name} ${account.email ?? ''} ${account.mobile}`.toLowerCase().includes(query))
      && (roleFilter === 'all' || account.role === roleFilter)
      && (statusFilter === 'all' || (statusFilter === 'active' ? account.is_active : !account.is_active)),
    )
  }, [accounts, search, roleFilter, statusFilter])
  const totalPages = Math.max(1, Math.ceil(filteredAccounts.length / pageSize))
  const pagedAccounts = filteredAccounts.slice((currentPage - 1) * pageSize, currentPage * pageSize)
  const activeAdminCount = accounts.filter((account) => account.role === 'admin' && account.is_active).length
  const activeRoles = roles.filter((role) => role.is_active)

  useEffect(() => {
    setCurrentPage((page) => Math.min(page, totalPages))
  }, [totalPages])

  const invokeAccountFunction = async (body: Record<string, unknown>) => {
    if (!supabase) {
      return { data: null, error: 'Account actions are temporarily unavailable. Please try again later.', networkError: false }
    }

    const { data: sessionData } = await supabase.auth.getSession()
    const accessToken = sessionData.session?.access_token
    if (!accessToken) {
      return { data: null, error: 'Your session is invalid. Sign in again.', networkError: false }
    }

    let response: Response
    try {
      response = await fetch('/api/admin/accounts', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      })
    } catch {
      return { data: null, error: 'Could not reach the server, please retry', networkError: true }
    }

    let payload: unknown
    try {
      payload = await response.json()
    } catch {
      payload = null
    }

    if (!response.ok) {
      const statusMessages: Record<number, string> = {
        400: 'The account details are invalid. Please check and try again.',
        401: 'Your session is invalid. Sign in again.',
        403: 'Administrator access is required.',
        409: 'An account with this email already exists.',
      }
      const message = isRecord(payload) && typeof payload.error === 'string'
        ? payload.error
        : statusMessages[response.status] ?? `The account service returned an error (${response.status}). Please try again.`
      return { data: null, error: message, networkError: false }
    }

    return { data: payload, error: null, networkError: false }
  }

  const executeAccountAction = async (
    body: Record<string, unknown>,
    onSuccess: () => Promise<void>,
  ) => {
    setSaving(true)
    setError('')
    setNotice('')
    setRetryAction(null)

    const result = await invokeAccountFunction(body)
    setSaving(false)
    if (result.networkError) {
      setError('Could not reach the server, please retry')
      setRetryAction(() => () => executeAccountAction(body, onSuccess))
      return
    }
    if (result.error) {
      setError(result.error)
      toast('error', result.error)
      return
    }

    await onSuccess()
  }

  const openCreate = () => {
    setCreateForm({ fullName: '', email: '', mobile: '', role: activeRoles[0]?.key ?? 'customer', password: '' })
    setCreateMethod('password')
    setMobileError('')
    setFormMode({ kind: 'create' })
  }

  const openEdit = (account: Account) => {
    setEditForm({ fullName: account.full_name, mobile: account.mobile, role: account.role })
    setMobileError('')
    setFormMode({ kind: 'edit', account })
  }

  const openPasswordEditor = (account: Account) => {
    setPasswordForm({ password: '', confirmation: '' })
    setPasswordError('')
    setError('')
    setRetryAction(null)
    setPasswordAccount(account)
  }

  const closePasswordEditor = () => {
    if (saving) return
    setPasswordAccount(null)
    setPasswordForm({ password: '', confirmation: '' })
    setPasswordError('')
    setError('')
    setRetryAction(null)
  }

  const updateAccountPassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!passwordAccount) return
    if (passwordForm.password.length < 12 || passwordForm.password.length > 72) {
      setPasswordError('Choose a password between 12 and 72 characters.')
      return
    }
    if (passwordForm.password !== passwordForm.confirmation) {
      setPasswordError('The passwords do not match.')
      return
    }

    setPasswordError('')
    await executeAccountAction({
      action: 'password_update',
      userId: passwordAccount.id,
      password: passwordForm.password,
    }, async () => {
      const accountName = passwordAccount.full_name || passwordAccount.email || 'Account'
      setPasswordAccount(null)
      setPasswordForm({ password: '', confirmation: '' })
      setNotice(`Password updated for ${accountName}.`)
      toast('success', 'Account password updated.')
      await loadAccounts()
    })
  }

  const createAccount = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!validMobile(createForm.mobile)) {
      setMobileError('Enter a valid Philippine mobile number, such as 09171234567.')
      return
    }
    setMobileError('')
    await executeAccountAction({
      action: 'create',
      fullName: createForm.fullName.trim(),
      email: createForm.email.trim(),
      mobile: normalizeMobile(createForm.mobile),
      role: createForm.role,
      method: createMethod,
      password: createMethod === 'password' ? createForm.password : undefined,
    }, async () => {
      setFormMode(null)
      setCreateForm((current) => ({ ...current, password: '' }))
      setNotice(createMethod === 'invite' ? 'Account created. An invitation email has been sent.' : 'Account created. Share the password with the user securely so they can sign in.')
      toast('success', 'User account created.')
      await loadAccounts()
    })
  }

  const updateAccount = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (formMode?.kind !== 'edit') return
    if (editForm.mobile.trim() && !validMobile(editForm.mobile)) {
      setMobileError('Enter a valid Philippine mobile number, such as 09171234567.')
      return
    }
    setMobileError('')
    await executeAccountAction({
      action: 'update',
      userId: formMode.account.id,
      fullName: editForm.fullName.trim(),
      mobile: normalizeMobile(editForm.mobile),
      role: editForm.role,
      isActive: formMode.account.is_active,
    }, async () => {
      setFormMode(null)
      setNotice('Account details saved.')
      toast('success', 'Account updated.')
      await loadAccounts()
    })
  }

  const setAccountStatus = async (account: Account, isActive: boolean) => {
    if (account.id === currentUserId && !isActive) {
      const message = 'You cannot disable your own administrator account.'
      setError(message)
      toast('error', message)
      return
    }
    if (!isActive && account.role === 'admin' && activeAdminCount <= 1) {
      const message = 'The last active administrator cannot be disabled.'
      setError(message)
      toast('error', message)
      return
    }
    const accountLabel = account.full_name || account.email || 'this account'
    const message = isActive
      ? `Enable ${accountLabel}?`
      : `Disable ${accountLabel}? They will lose access immediately.`
    if (!window.confirm(message)) return

    await executeAccountAction({
      action: 'update',
      userId: account.id,
      fullName: account.full_name,
      mobile: normalizeMobile(account.mobile),
      role: account.role,
      isActive,
    }, async () => {
      setNotice(`${account.full_name || account.email} ${isActive ? 'enabled' : 'disabled'}.`)
      toast('success', `Account ${isActive ? 'enabled' : 'disabled'}.`)
      await loadAccounts()
    })
  }

  const sendPasswordReset = async (account: Account) => {
    if (!window.confirm(`Send a password reset email to ${account.email}?`)) return
    await executeAccountAction({ action: 'password_reset', userId: account.id }, async () => {
      setNotice(`Password reset email sent to ${account.email}.`)
      toast('success', 'Password reset email sent.')
      await loadAccounts()
    })
  }

  const signOut = async () => {
    await supabase?.auth.signOut()
    router.replace('/admin-login')
  }

  if (!authorized) {
    return <main className="admin-page"><section className="admin-content">{loading ? <PickleballLoader variant="section" message="Checking administrator access…" /> : <div className="admin-empty">{error}</div>}</section></main>
  }

  return (
    <AdminShell activeNav="accounts" subtitle="Accounts and roles" statusLabel="LIVE" onSignOut={signOut}>
      <div className="admin-content">
        <div className="admin-heading">
          <div><div className="section-kicker">ACCESS & PRICING</div><h1>Account <em>management.</em></h1><p>Create user accounts, manage roles, and configure role-based rates.</p></div>
          <button type="button" className="button button-primary" onClick={openCreate}><UserRoundPlus aria-hidden="true" /> Create account</button>
        </div>
        {error && <p className="availability-error" role="alert">{error}</p>}
        {retryAction && <button type="button" className="button button-outline" disabled={saving} onClick={() => void retryAction()}>Retry</button>}
        {notice && <p className="availability-notice" role="status">{notice}</p>}

        <RoleManagement allowActivation allowRoleDetailsEditing allowCreateDelete />

        <section className="admin-table-card account-table-card" aria-labelledby="accounts-title">
          <div className="table-heading account-table-heading">
            <div><div className="section-kicker">USER DIRECTORY</div><h2 id="accounts-title">Accounts <span>{filteredAccounts.length}</span></h2></div>
            <div className="table-filter-tools">
              <div className="table-filters">
                <label className="search-box"><Search aria-hidden="true" /><span className="sr-only">Search accounts</span><input type="search" placeholder="Search name, email, or mobile…" value={search} onChange={(event) => { setSearch(event.target.value); setCurrentPage(1) }} /></label>
                <label><span className="sr-only">Filter by role</span><select aria-label="Filter by role" value={roleFilter} onChange={(event) => { setRoleFilter(event.target.value); setCurrentPage(1) }}><option value="all">All roles</option>{roles.map((role) => <option key={role.key} value={role.key}>{role.display_name}{!role.is_active ? ' (inactive)' : ''}</option>)}</select></label>
                <label><span className="sr-only">Filter by account status</span><select aria-label="Filter by account status" value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setCurrentPage(1) }}><option value="all">All statuses</option><option value="active">Active</option><option value="disabled">Disabled</option></select></label>
              </div>
            </div>
          </div>
          {loading ? <PickleballLoader variant="section" message="Loading accounts…" /> : filteredAccounts.length === 0 ? (
            <div className="admin-empty"><UserRound aria-hidden="true" /><strong>No accounts found</strong><span>Try adjusting the search or filters.</span></div>
          ) : (
            <div className="table-scroll"><table>
              <caption className="sr-only">User accounts and administrator actions</caption>
              <thead><tr><th scope="col">ACCOUNT</th><th scope="col">ROLE</th><th scope="col">STATUS</th><th scope="col">CREATED</th><th scope="col">ACTIONS</th></tr></thead>
              <tbody>{pagedAccounts.map((account) => {
                const isSelf = account.id === currentUserId
                const accountRole = roles.find((role) => role.key === account.role)
                const roleName = accountRole?.display_name ?? account.role
                const isLastAdmin = account.role === 'admin' && activeAdminCount <= 1
                return (
                  <tr key={account.id}>
                    <td data-mobile-label="ACCOUNT"><span className="customer-cell">{account.full_name || 'Name not set'}{isSelf && <small className="account-self-label">You</small>}</span><small>{account.email ?? 'No email'} · {account.mobile || 'No mobile'}</small></td>
                    <td data-mobile-label="ROLE"><span className="account-role-chip">{roleName}</span></td>
                    <td data-mobile-label="STATUS"><span className={`status-badge ${account.is_active ? 'status-approved' : 'status-cancelled'}`}>{account.is_active ? 'Active' : 'Disabled'}{account.must_change_password && <small> · password change required</small>}</span></td>
                    <td data-mobile-label="CREATED">{formatDate(account.created_at)}</td>
                    <td data-mobile-label="ACTIONS"><div className="row-actions account-row-actions">
                      <button type="button" title="Edit name, mobile, and role" aria-label={`Edit ${account.full_name || account.email}`} disabled={saving} onClick={() => openEdit(account)}><Pencil aria-hidden="true" /></button>
                      {accountRole?.service_id && <button type="button" title={`Edit linked service for ${roleName}`} aria-label={`Edit linked service for ${account.full_name || account.email}: ${roleName}`} onClick={() => focusLinkedServiceEditor(account.role)}><SlidersHorizontal aria-hidden="true" /></button>}
                      <button type="button" title="Set password" aria-label={`Set password for ${account.full_name || account.email}`} disabled={saving} onClick={() => openPasswordEditor(account)}><LockKeyhole aria-hidden="true" /></button>
                      <button type="button" title="Send password reset" aria-label={`Send password reset to ${account.email}`} disabled={saving || !account.email} onClick={() => void sendPasswordReset(account)}><KeyRound aria-hidden="true" /></button>
                      <button
                        type="button"
                        title={account.is_active ? (isSelf ? 'You cannot disable your own account' : isLastAdmin ? 'Cannot disable the last administrator' : 'Disable account') : 'Enable account'}
                        aria-label={`${account.is_active ? 'Disable' : 'Enable'} ${account.full_name || account.email}`}
                        disabled={saving || (account.is_active && (isSelf || isLastAdmin))}
                        onClick={() => void setAccountStatus(account, !account.is_active)}
                      >{account.is_active ? <X aria-hidden="true" /> : <ShieldCheck aria-hidden="true" />}</button>
                    </div></td>
                  </tr>
                )
              })}</tbody>
            </table></div>
          )}
        </section>
        {filteredAccounts.length > 0 && (
          <nav className="admin-pagination" aria-label="Account pagination">
            <p>Showing {(currentPage - 1) * pageSize + 1}–{Math.min(currentPage * pageSize, filteredAccounts.length)} of {filteredAccounts.length}</p>
            <div>
              <button type="button" onClick={() => setCurrentPage((page) => Math.max(1, page - 1))} disabled={currentPage <= 1} aria-label="Previous page"><ChevronLeft aria-hidden="true" /> Previous</button>
              <span>Page {currentPage} of {totalPages}</span>
              <button type="button" onClick={() => setCurrentPage((page) => Math.min(totalPages, page + 1))} disabled={currentPage >= totalPages} aria-label="Next page">Next <ChevronRight aria-hidden="true" /></button>
            </div>
          </nav>
        )}
        <p className="admin-footnote"><ShieldCheck aria-hidden="true" /> Account changes are checked before they are saved.</p>
      </div>

      {formMode && (
        <div className="booking-review-backdrop account-dialog-backdrop" onMouseDown={(event) => {
          if (!saving && event.target === event.currentTarget) setFormMode(null)
        }}>
          <section className="booking-review-modal account-dialog" role="dialog" aria-modal="true" aria-labelledby="account-dialog-title" tabIndex={-1}>
            <div className="booking-review-head">
              <div><div className="section-kicker">{formMode.kind === 'create' ? 'NEW USER' : 'ACCOUNT DETAILS'}</div><h2 id="account-dialog-title">{formMode.kind === 'create' ? 'Create account' : 'Edit account'}</h2></div>
              <button type="button" className="modal-close" aria-label="Close dialog" onClick={() => !saving && setFormMode(null)} disabled={saving}><X aria-hidden="true" /></button>
            </div>
            {formMode.kind === 'create' ? (
              <form className="account-form" onSubmit={(event) => void createAccount(event)}>
                <label>Full name<input required minLength={2} maxLength={80} autoComplete="name" value={createForm.fullName} onChange={(event) => setCreateForm((current) => ({ ...current, fullName: event.target.value }))} /></label>
                <label>Email<input required type="email" maxLength={254} autoComplete="email" value={createForm.email} onChange={(event) => setCreateForm((current) => ({ ...current, email: event.target.value }))} /></label>
                <label>Mobile<input required type="tel" autoComplete="tel" placeholder="09171234567 or +639171234567" value={createForm.mobile} onChange={(event) => setCreateForm((current) => ({ ...current, mobile: event.target.value }))} /></label>
                {mobileError && <p className="availability-error" role="alert">{mobileError}</p>}
                <label>Role<select required value={createForm.role} onChange={(event) => setCreateForm((current) => ({ ...current, role: event.target.value }))}>{activeRoles.map((role) => <option key={role.key} value={role.key}>{role.display_name}</option>)}</select></label>
                <fieldset className="account-method-options">
                  <legend>Account setup</legend>
                  <label><input type="radio" name="create-method" checked={createMethod === 'invite'} onChange={() => setCreateMethod('invite')} /> Send an invite email</label>
                  <label><input type="radio" name="create-method" checked={createMethod === 'password'} onChange={() => setCreateMethod('password')} /> Set a password</label>
                </fieldset>
                {createMethod === 'password' && <label>Password<input required type="password" minLength={12} maxLength={72} autoComplete="new-password" value={createForm.password} onChange={(event) => setCreateForm((current) => ({ ...current, password: event.target.value }))} /><small>They can use this password to sign in immediately.</small></label>}
                <div className="account-dialog-actions"><button type="button" className="button button-outline" onClick={() => setFormMode(null)} disabled={saving}>Cancel</button><button type="submit" className="button button-primary" disabled={saving || activeRoles.length === 0}>{saving ? <><PickleballLoader variant="inline" message="Creating account…" /> Creating…</> : <><Plus aria-hidden="true" /> Create account</>}</button></div>
              </form>
            ) : (
              <form className="account-form" onSubmit={(event) => void updateAccount(event)}>
                <p className="account-edit-email">{formMode.account.email}</p>
                <label>Full name<input required minLength={2} maxLength={80} autoComplete="name" value={editForm.fullName} onChange={(event) => setEditForm((current) => ({ ...current, fullName: event.target.value }))} /></label>
                <label>Mobile<input type="tel" autoComplete="tel" placeholder="09171234567 or +639171234567" value={editForm.mobile} onChange={(event) => setEditForm((current) => ({ ...current, mobile: event.target.value }))} /></label>
                {mobileError && <p className="availability-error" role="alert">{mobileError}</p>}
                <label>Role<select required disabled={formMode.account.id === currentUserId} value={editForm.role} onChange={(event) => setEditForm((current) => ({ ...current, role: event.target.value }))}>{roles.filter((role) => role.is_active || role.key === formMode.account.role).map((role) => <option key={role.key} value={role.key}>{role.display_name}{!role.is_active ? ' (inactive)' : ''}</option>)}</select></label>
                {formMode.account.id === currentUserId && <small>Your own administrator role cannot be changed here.</small>}
                <div className="account-dialog-actions"><button type="button" className="button button-outline" onClick={() => setFormMode(null)} disabled={saving}>Cancel</button><button type="submit" className="button button-primary" disabled={saving}>{saving ? <><PickleballLoader variant="inline" message="Saving account…" /> Saving…</> : 'Save changes'}</button></div>
              </form>
            )}
          </section>
        </div>
      )}
      {passwordAccount && (
        <div className="booking-review-backdrop account-dialog-backdrop" onMouseDown={(event) => {
          if (!saving && event.target === event.currentTarget) closePasswordEditor()
        }}>
          <section className="booking-review-modal account-dialog" role="dialog" aria-modal="true" aria-labelledby="account-password-title" tabIndex={-1}>
            <div className="booking-review-head">
              <div><div className="section-kicker">PASSWORD MANAGEMENT</div><h2 id="account-password-title">Set password</h2></div>
              <button type="button" className="modal-close" aria-label="Close dialog" onClick={closePasswordEditor} disabled={saving}><X aria-hidden="true" /></button>
            </div>
            <form className="account-form" onSubmit={(event) => void updateAccountPassword(event)}>
              <p className="account-edit-email">
                {passwordAccount.full_name || 'Name not set'} · {passwordAccount.email ?? 'No email'}
                {passwordAccount.id === currentUserId && ' · You'}
              </p>
              <label>New password<input required type="password" minLength={12} maxLength={72} autoComplete="new-password" value={passwordForm.password} onChange={(event) => setPasswordForm((current) => ({ ...current, password: event.target.value }))} /></label>
              <label>Confirm new password<input required type="password" minLength={12} maxLength={72} autoComplete="new-password" value={passwordForm.confirmation} onChange={(event) => setPasswordForm((current) => ({ ...current, confirmation: event.target.value }))} /></label>
              {passwordError && <p className="availability-error" role="alert">{passwordError}</p>}
              {error && <p className="availability-error" role="alert">{error}</p>}
              {retryAction && <button type="button" className="button button-outline" disabled={saving} onClick={() => void retryAction()}>Retry</button>}
              <div className="account-dialog-actions">
                <button type="button" className="button button-outline" onClick={closePasswordEditor} disabled={saving}>Cancel</button>
                <button type="submit" className="button button-primary" disabled={saving}>
                  {saving ? <><PickleballLoader variant="inline" message="Saving password…" /> Saving…</> : 'Save password'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </AdminShell>
  )
}
