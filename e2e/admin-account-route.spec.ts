import { expect, test } from '@playwright/test'
import { handleAccountRequest } from '../app/api/admin/accounts/route'

process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://supabase.example.test'
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-key'

const adminId = '11111111-1111-4111-8111-111111111111'
const createdUserId = '22222222-2222-4222-8222-222222222222'

class FakeQuery {
  private readonly filters = new Map<string, unknown>()

  constructor(private readonly client: FakeSupabase, private readonly table: string) {}

  select() {
    return this
  }

  eq(column: string, value: unknown) {
    this.filters.set(column, value)
    return this
  }

  order() {
    return this
  }

  limit() {
    return this
  }

  async maybeSingle() {
    if (this.table === 'profiles') {
      if (this.filters.get('id') === adminId) {
        return { data: this.client.actor, error: null }
      }
      return { data: null, error: null }
    }
    if (this.table === 'roles') {
      return { data: { key: 'customer', is_active: true, service_id: null }, error: null }
    }
    return { data: null, error: null }
  }

  async insert(value: Record<string, unknown>) {
    this.client.auditRows.push(value)
    return { error: null }
  }

  async update(value: Record<string, unknown>) {
    this.client.auditRows.push(value)
    return { error: null }
  }
}

class FakeSupabase {
  actor: Record<string, unknown> = {
    id: adminId,
    email: 'admin@example.test',
    full_name: 'Test Admin',
    mobile: '09171234567',
    role: 'admin',
    is_active: true,
    must_change_password: false,
  }
  auditRows: Record<string, unknown>[] = []
  createdAccount: { email: string; password: string; id: string } | null = null
  duplicateEmail = false
  readonly updatedUsers: { id: string; password: string }[] = []
  readonly rpcCalls: Record<string, unknown>[] = []

  readonly auth = {
    getUser: async (token: string) => ({
      data: { user: token === 'valid-token' ? { id: adminId } : null },
      error: token === 'valid-token' ? null : { message: 'Invalid token' },
    }),
    admin: {
      createUser: async (input: { email: string; password: string }) => {
        if (this.duplicateEmail) {
          return { data: { user: null }, error: { message: 'User already registered' } }
        }
        this.createdAccount = { email: input.email, password: input.password, id: createdUserId }
        return { data: { user: { id: createdUserId } }, error: null }
      },
      inviteUserByEmail: async () => ({ data: { user: null }, error: null }),
      deleteUser: async () => ({ data: { user: null }, error: null }),
      updateUserById: async (id: string, input: { password: string }) => {
        this.updatedUsers.push({ id, password: input.password })
        return { data: { user: { id } }, error: null }
      },
    },
    signInWithPassword: async (credentials: { email: string; password: string }) => ({
      data: {
        user: this.createdAccount
          && credentials.email === this.createdAccount.email
          && credentials.password === this.createdAccount.password
          ? { id: this.createdAccount.id }
          : null,
      },
      error: this.createdAccount
        && credentials.email === this.createdAccount.email
        && credentials.password === this.createdAccount.password
        ? null
        : { message: 'Invalid credentials' },
    }),
  }

  from(table: string) {
    return new FakeQuery(this, table)
  }

  async rpc(_name: string, args: Record<string, unknown>) {
    this.rpcCalls.push(args)
    return { error: null }
  }
}

function request(body: unknown, authorization?: string) {
  return new Request('http://localhost/api/admin/accounts', {
    method: 'POST',
    headers: {
      ...(authorization ? { Authorization: authorization } : {}),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  })
}

function invokeRoute(client: FakeSupabase, body: unknown, authorization?: string) {
  const factory = (() => client) as unknown as Parameters<typeof handleAccountRequest>[1]
  return handleAccountRequest(request(body, authorization), factory)
}

function validCreateBody(overrides: Record<string, unknown> = {}) {
  return {
    action: 'create',
    fullName: 'Test Account',
    email: 'new-account@example.test',
    mobile: '09171234567',
    role: 'customer',
    method: 'password',
    password: 'a-secure-password',
    ...overrides,
  }
}

test('rejects unauthenticated requests', async () => {
  const response = await invokeRoute(new FakeSupabase(), validCreateBody())
  expect(response.status).toBe(401)
  expect(await response.json()).toEqual({ error: 'Sign in with an administrator account.' })
})

test('rejects callers without an active admin profile', async () => {
  const client = new FakeSupabase()
  client.actor.role = 'staff'
  const response = await invokeRoute(client, validCreateBody(), 'Bearer valid-token')
  expect(response.status).toBe(403)
})

test('rejects invalid input before creating an auth user', async () => {
  const client = new FakeSupabase()
  const response = await invokeRoute(
    client,
    validCreateBody({ fullName: 'x' }),
    'Bearer valid-token',
  )
  expect(response.status).toBe(400)
  expect(client.createdAccount).toBeNull()
})

test('returns conflict for a duplicate email', async () => {
  const client = new FakeSupabase()
  client.duplicateEmail = true
  const response = await invokeRoute(client, validCreateBody(), 'Bearer valid-token')
  expect(response.status).toBe(409)
  expect(await response.json()).toEqual({ error: 'An account with this email already exists.' })
})

test('creates a password account that can sign in', async () => {
  const client = new FakeSupabase()
  const response = await invokeRoute(client, validCreateBody(), 'Bearer valid-token')
  expect(response.status).toBe(201)
  expect(await response.json()).toEqual({
    userId: createdUserId,
    inviteSent: false,
    mustChangePassword: false,
  })
  expect(client.rpcCalls[0]).toMatchObject({
    p_actor_id: adminId,
    p_target_id: createdUserId,
    p_role: 'customer',
    p_action: 'create',
  })
  expect(client.auditRows[0]).toMatchObject({
    actor_id: adminId,
    entity_id: createdUserId,
    action: 'account_created',
    details: { role_before: null, role_after: 'customer' },
  })

  const signInResult = await client.auth.signInWithPassword({
    email: 'new-account@example.test',
    password: 'a-secure-password',
  })
  expect(signInResult.error).toBeNull()
  expect(signInResult.data.user?.id).toBe(createdUserId)
})

test('allows an admin to set their own password', async () => {
  const client = new FakeSupabase()
  const response = await invokeRoute(client, {
    action: 'password_update',
    userId: adminId,
    password: 'a-new-secure-password',
  }, 'Bearer valid-token')

  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ userId: adminId, passwordUpdated: true })
  expect(client.updatedUsers).toEqual([{ id: adminId, password: 'a-new-secure-password' }])
  expect(client.auditRows[0]).toMatchObject({
    actor_id: adminId,
    entity_id: adminId,
    action: 'password_changed',
    details: { role_before: 'admin', role_after: 'admin' },
  })
})
