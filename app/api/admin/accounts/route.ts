import { createClient, type SupabaseClient } from '@supabase/supabase-js'

type JsonRecord = Record<string, unknown>
type Action = 'create' | 'update' | 'password_reset' | 'password_update'
type AdminClient = SupabaseClient<any>
type SupabaseClientFactory = (
  url: string,
  key: string,
  options: { auth: { persistSession: false; autoRefreshToken: false } },
) => AdminClient

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function jsonResponse(status: number, body: JsonRecord) {
  return Response.json(body, { status })
}

function normalizeMobile(value: unknown) {
  return typeof value === 'string' ? value.trim().replace(/[\s-]/g, '') : ''
}

function isValidMobile(value: string) {
  return /^(09\d{9}|\+639\d{9})$/.test(value)
}

function isValidEmail(value: string) {
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
}

function isValidUuid(value: unknown): value is string {
  return typeof value === 'string'
    && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
}

function isDuplicateEmail(message: string) {
  return /already (been )?(registered|exists)|user already exists|duplicate/i.test(message)
}

async function getActiveRole(
  supabase: AdminClient,
  roleKey: string,
) {
  const { data: role, error: roleError } = await supabase
    .from('roles')
    .select('key,is_active,service_id')
    .eq('key', roleKey)
    .maybeSingle()

  if (roleError) return { active: false, error: 'The selected role could not be verified.' }
  if (!role) return { active: false, error: null }

  if (role.service_id) {
    const { data: service, error: serviceError } = await supabase
      .from('services')
      .select('is_active')
      .eq('id', role.service_id)
      .maybeSingle()

    if (serviceError) return { active: false, error: 'The linked booking service could not be verified.' }
    return { active: service?.is_active === true, error: null }
  }

  return { active: role.is_active === true, error: null }
}

async function writeAccountAudit(
  supabase: AdminClient,
  values: {
    actorId: string
    targetId: string
    action: string
    roleBefore: string | null
    roleAfter: string
  },
) {
  const { error } = await supabase.from('audit_logs').insert({
    actor_id: values.actorId,
    actor_type: 'admin',
    entity_type: 'account',
    entity_id: values.targetId,
    action: values.action,
    details: {
      role_before: values.roleBefore,
      role_after: values.roleAfter,
    },
  })

  return error
}

async function addRoleDetailsToLatestAudit(
  supabase: AdminClient,
  values: {
    actorId: string
    targetId: string
    action: string
    roleBefore: string | null
    roleAfter: string
  },
) {
  const { data: entry, error: loadError } = await supabase
    .from('audit_logs')
    .select('id,details')
    .eq('actor_id', values.actorId)
    .eq('entity_type', 'account')
    .eq('entity_id', values.targetId)
    .eq('action', values.action)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (loadError) return loadError
  if (!entry) return writeAccountAudit(supabase, values)

  const details = isRecord(entry.details) ? entry.details : {}
  const { error } = await supabase
    .from('audit_logs')
    .update({
      details: {
        ...details,
        role_before: values.roleBefore,
        role_after: values.roleAfter,
      },
    })
    .eq('id', entry.id)

  return error
}

export async function handleAccountRequest(
  request: Request,
  clientFactory: SupabaseClientFactory = createClient<any>,
) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY

  if (!serviceRoleKey) {
    return jsonResponse(500, { error: 'Server configuration error: SUPABASE_SERVICE_ROLE_KEY is missing.' })
  }
  if (!supabaseUrl) {
    return jsonResponse(500, { error: 'Server configuration error: NEXT_PUBLIC_SUPABASE_URL is missing.' })
  }

  const authorization = request.headers.get('Authorization')
  const tokenMatch = authorization?.match(/^Bearer\s+(\S+)$/i)
  if (!tokenMatch) return jsonResponse(401, { error: 'Sign in with an administrator account.' })

  try {
    const supabase = clientFactory(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
    const { data: userData, error: authError } = await supabase.auth.getUser(tokenMatch[1])
    if (authError || !userData.user) {
      return jsonResponse(401, { error: 'Your session is invalid. Sign in again.' })
    }

    const actorId = userData.user.id
    const { data: actor, error: actorError } = await supabase
      .from('profiles')
      .select('role,is_active,must_change_password')
      .eq('id', actorId)
      .maybeSingle()

    if (actorError) return jsonResponse(500, { error: 'Administrator access could not be verified.' })
    if (actor?.role !== 'admin' || !actor.is_active || actor.must_change_password) {
      return jsonResponse(403, { error: 'Administrator access is required.' })
    }

    let body: unknown
    try {
      body = await request.json()
    } catch {
      return jsonResponse(400, { error: 'A valid account action is required.' })
    }

    if (!isRecord(body) || !['create', 'update', 'password_reset', 'password_update'].includes(String(body.action))) {
      return jsonResponse(400, { error: 'A valid account action is required.' })
    }

    const action = body.action as Action
    const userId = body.userId
    if (action !== 'create' && !isValidUuid(userId)) {
      return jsonResponse(400, { error: 'A valid target account is required.' })
    }

    if (action === 'create') {
      const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : ''
      const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
      const mobile = normalizeMobile(body.mobile)
      const role = typeof body.role === 'string' ? body.role : ''
      const method = body.method
      const password = typeof body.password === 'string' ? body.password : ''

      if (fullName.length < 2 || fullName.length > 80) {
        return jsonResponse(400, { error: 'Enter a name between 2 and 80 characters.' })
      }
      if (!isValidEmail(email)) return jsonResponse(400, { error: 'Enter a valid email address.' })
      if (!isValidMobile(mobile)) return jsonResponse(400, { error: 'Enter a valid Philippine mobile number.' })
      if (method !== 'invite' && method !== 'password') {
        return jsonResponse(400, { error: 'Choose an invite email or set a password.' })
      }
      if (method === 'password' && (password.length < 12 || password.length > 72)) {
        return jsonResponse(400, { error: 'Passwords must be between 12 and 72 characters.' })
      }

      const roleResult = await getActiveRole(supabase, role)
      if (roleResult.error) return jsonResponse(500, { error: roleResult.error })
      if (!roleResult.active) return jsonResponse(400, { error: 'Choose an active role.' })

      const metadata = {
        full_name: fullName,
        mobile,
        must_change_password: false,
        created_by: actorId,
      }
      const siteUrl = process.env.SITE_URL?.replace(/\/+$/, '')
      const createResult = method === 'invite'
        ? await supabase.auth.admin.inviteUserByEmail(email, {
            data: metadata,
            ...(siteUrl ? { redirectTo: `${siteUrl}/book` } : {}),
          })
        : await supabase.auth.admin.createUser({
            email,
            password,
            email_confirm: true,
            user_metadata: metadata,
          })

      if (createResult.error || !createResult.data.user) {
        const message = createResult.error?.message ?? 'The account could not be created.'
        return jsonResponse(isDuplicateEmail(message) ? 409 : 400, {
          error: isDuplicateEmail(message) ? 'An account with this email already exists.' : message,
        })
      }

      const createdUserId = createResult.data.user.id
      const { error: profileError } = await supabase.rpc('admin_manage_account', {
        p_actor_id: actorId,
        p_target_id: createdUserId,
        p_full_name: fullName,
        p_mobile: mobile,
        p_role: role,
        p_is_active: true,
        p_action: 'create',
        p_must_change_password: false,
      })

      if (profileError) {
        const { error: cleanupError } = await supabase.auth.admin.deleteUser(createdUserId)
        return jsonResponse(500, {
          error: cleanupError
            ? 'The account was created but its profile could not be configured or rolled back. Contact support.'
            : `The profile could not be configured: ${profileError.message}`,
        })
      }

      const auditError = await addRoleDetailsToLatestAudit(supabase, {
        actorId,
        targetId: createdUserId,
        action: 'account_created',
        roleBefore: null,
        roleAfter: role,
      })
      if (auditError) {
        const { error: cleanupError } = await supabase.auth.admin.deleteUser(createdUserId)
        return jsonResponse(500, {
          error: cleanupError
            ? 'The account could not be fully configured or rolled back. Contact support.'
            : 'The account could not be audited and was rolled back.',
        })
      }

      return jsonResponse(201, {
        userId: createdUserId,
        inviteSent: method === 'invite',
        mustChangePassword: false,
      })
    }

    const targetId = userId as string
    const { data: target, error: targetError } = await supabase
      .from('profiles')
      .select('id,email,full_name,mobile,role,is_active,must_change_password')
      .eq('id', targetId)
      .maybeSingle()

    if (targetError) return jsonResponse(500, { error: 'The target account could not be loaded.' })
    if (!target) return jsonResponse(404, { error: 'The target account was not found.' })

    if (action === 'password_update') {
      const password = typeof body.password === 'string' ? body.password : ''
      if (password.length < 12 || password.length > 72) {
        return jsonResponse(400, { error: 'Passwords must be between 12 and 72 characters.' })
      }

      const { error: passwordError } = await supabase.auth.admin.updateUserById(targetId, { password })
      if (passwordError) {
        return jsonResponse(500, { error: 'The password could not be updated. Please try again.' })
      }

      const auditError = await writeAccountAudit(supabase, {
        actorId,
        targetId,
        action: 'password_changed',
        roleBefore: target.role,
        roleAfter: target.role,
      })
      if (auditError) {
        return jsonResponse(500, { error: 'The password was updated, but its audit record could not be saved.' })
      }

      return jsonResponse(200, { userId: targetId, passwordUpdated: true })
    }

    if (action === 'password_reset') {
      if (!target.email) return jsonResponse(400, { error: 'This account does not have an email address.' })

      const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
      if (!supabaseAnonKey) {
        return jsonResponse(500, { error: 'Password resets are not configured on the server.' })
      }

      const mailClient = createClient<any>(supabaseUrl, supabaseAnonKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      })
      const siteUrl = process.env.SITE_URL?.replace(/\/+$/, '')
      const { error: resetError } = await mailClient.auth.resetPasswordForEmail(
        target.email,
        siteUrl ? { redirectTo: `${siteUrl}/book` } : undefined,
      )
      if (resetError) {
        return jsonResponse(502, { error: `Password reset email could not be sent: ${resetError.message}` })
      }

      const { error: profileError } = await supabase.rpc('admin_manage_account', {
        p_actor_id: actorId,
        p_target_id: targetId,
        p_full_name: target.full_name,
        p_mobile: target.mobile,
        p_role: target.role,
        p_is_active: target.is_active,
        p_action: 'password_reset',
        p_must_change_password: true,
      })
      if (profileError) {
        return jsonResponse(500, { error: 'The reset email was sent, but the account profile could not be updated.' })
      }

      const auditError = await addRoleDetailsToLatestAudit(supabase, {
        actorId,
        targetId,
        action: 'password_reset_requested',
        roleBefore: target.role,
        roleAfter: target.role,
      })
      if (auditError) {
        return jsonResponse(500, { error: 'The reset email was sent, but its audit record could not be saved.' })
      }
      return jsonResponse(200, { resetSent: true })
    }

    const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : ''
    if (typeof body.mobile !== 'string') {
      return jsonResponse(400, { error: 'Enter a valid Philippine mobile number.' })
    }
    const mobile = normalizeMobile(body.mobile)
    const role = typeof body.role === 'string' ? body.role : ''
    const isActive = body.isActive

    if (fullName.length < 2 || fullName.length > 80) {
      return jsonResponse(400, { error: 'Enter a name between 2 and 80 characters.' })
    }
    if (mobile && !isValidMobile(mobile)) {
      return jsonResponse(400, { error: 'Enter a valid Philippine mobile number.' })
    }
    if (typeof isActive !== 'boolean') {
      return jsonResponse(400, { error: 'A valid account status is required.' })
    }

    const roleResult = await getActiveRole(supabase, role)
    if (roleResult.error) return jsonResponse(500, { error: roleResult.error })
    if (!roleResult.active) return jsonResponse(400, { error: 'Choose an active role.' })

    if (targetId === actorId && (target.role !== role || !isActive)) {
      return jsonResponse(403, { error: 'Administrators cannot change their own role or status.' })
    }

    if (target.role === 'admin' && target.is_active && (role !== 'admin' || !isActive)) {
      const { count, error: countError } = await supabase
        .from('profiles')
        .select('id', { count: 'exact', head: true })
        .eq('role', 'admin')
        .eq('is_active', true)

      if (countError) {
        return jsonResponse(500, { error: 'The active administrator count could not be verified.' })
      }
      if ((count ?? 0) <= 1) {
        return jsonResponse(409, { error: 'The last active administrator cannot be demoted or disabled.' })
      }
    }

    const authStatusChanged = target.is_active !== isActive
    if (authStatusChanged) {
      const { error: authUpdateError } = await supabase.auth.admin.updateUserById(targetId, {
        ban_duration: isActive ? 'none' : '876000h',
      })
      if (authUpdateError) {
        return jsonResponse(500, { error: `Account status could not be updated: ${authUpdateError.message}` })
      }
    }

    const { error: updateError } = await supabase.rpc('admin_manage_account', {
      p_actor_id: actorId,
      p_target_id: targetId,
      p_full_name: fullName,
      p_mobile: mobile,
      p_role: role,
      p_is_active: isActive,
      p_action: 'update',
      p_must_change_password: target.must_change_password,
    })

    if (updateError) {
      let rollbackFailed = false
      if (authStatusChanged) {
        const { error: rollbackError } = await supabase.auth.admin.updateUserById(targetId, {
          ban_duration: target.is_active ? 'none' : '876000h',
        })
        rollbackFailed = Boolean(rollbackError)
      }

      const status = updateError.code === '23514' ? 409 : updateError.code === '42501' ? 403 : 400
      return jsonResponse(status, {
        error: rollbackFailed
          ? 'The account profile could not be updated, and its authentication status could not be rolled back.'
          : updateError.code === '23514'
            ? 'The last active administrator cannot be demoted or disabled.'
            : updateError.code === '42501'
              ? 'Administrator access is required, and administrators cannot change their own role or status.'
              : 'The account could not be updated. Check the account details and try again.',
      })
    }

    const changed = target.full_name !== fullName
      || target.mobile !== mobile
      || target.role !== role
      || target.is_active !== isActive
    if (!changed) {
      const auditError = await writeAccountAudit(supabase, {
        actorId,
        targetId,
        action: 'account_updated',
        roleBefore: target.role,
        roleAfter: role,
      })
      if (auditError) {
        return jsonResponse(500, { error: 'The account was updated, but its audit record could not be saved.' })
      }
    }

    return jsonResponse(200, { userId: targetId, isActive })
  } catch {
    return jsonResponse(500, { error: 'The account service encountered an unexpected error. Please try again.' })
  }
}

export async function POST(request: Request) {
  return handleAccountRequest(request)
}
