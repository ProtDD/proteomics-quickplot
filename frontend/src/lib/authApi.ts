const TOKEN_KEY = 'qp_access_token'

export type AuthUser = {
  id: number
  username: string
  is_admin: boolean
  email?: string | null
  phone?: string | null
  organization?: string | null
  real_name?: string | null
  job_title?: string | null
}

export type LoginResponse = {
  access_token: string
  token_type: string
  user: AuthUser
}

export type RegisterPayload = {
  username: string
  email: string
  password: string
  phone: string
  organization: string
  real_name?: string
  job_title?: string
}

function apiBase(): string {
  return (import.meta.env.VITE_API_BASE as string | undefined)?.replace(/\/$/, '') ?? ''
}

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY)
}

export function setStoredToken(token: string | null) {
  if (token) localStorage.setItem(TOKEN_KEY, token)
  else localStorage.removeItem(TOKEN_KEY)
}

async function parseJson(res: Response): Promise<unknown> {
  const t = await res.text()
  try {
    return t ? JSON.parse(t) : {}
  } catch {
    return {}
  }
}

function detailMessage(detail: unknown): string {
  if (typeof detail === 'string') return detail
  if (Array.isArray(detail)) return detail.map((x) => JSON.stringify(x)).join('; ')
  if (detail && typeof detail === 'object' && 'msg' in detail) return String((detail as { msg: unknown }).msg)
  return JSON.stringify(detail)
}

/** 账号为「用户名」或「注册邮箱」 */
export async function authLogin(login: string, password: string): Promise<LoginResponse> {
  const res = await fetch(`${apiBase()}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ login: login.trim(), password }),
  })
  const data = (await parseJson(res)) as { detail?: unknown } & Partial<LoginResponse>
  if (!res.ok) throw new Error(detailMessage(data.detail) || `登录失败 (${res.status})`)
  return data as LoginResponse
}

export async function authRegister(payload: RegisterPayload): Promise<LoginResponse> {
  const res = await fetch(`${apiBase()}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: payload.username.trim(),
      email: payload.email.trim(),
      password: payload.password,
      phone: payload.phone.trim(),
      organization: payload.organization.trim(),
      real_name: (payload.real_name ?? '').trim(),
      job_title: (payload.job_title ?? '').trim(),
    }),
  })
  const data = (await parseJson(res)) as { detail?: unknown } & Partial<LoginResponse>
  if (!res.ok) throw new Error(detailMessage(data.detail) || `注册失败 (${res.status})`)
  return data as LoginResponse
}

export async function authMe(token: string): Promise<AuthUser> {
  const res = await fetch(`${apiBase()}/api/auth/me`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  const data = (await parseJson(res)) as { detail?: unknown } & Partial<AuthUser>
  if (!res.ok) throw new Error(detailMessage(data.detail) || '会话无效')
  return data as AuthUser
}

export type TaskSummary = {
  id: string
  kind: string
  created_at: string
  username?: string
  expression_filename?: string
  groups_filename?: string
  engine?: string
  reference_group?: string
  comparison_group?: string
}

export async function fetchTaskList(token: string, adminAll: boolean): Promise<TaskSummary[]> {
  const path = adminAll ? '/api/admin/tasks' : '/api/tasks'
  const res = await fetch(`${apiBase()}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  const data = (await parseJson(res)) as { detail?: unknown } | TaskSummary[]
  if (!res.ok) throw new Error(detailMessage((data as { detail?: unknown }).detail) || '加载任务失败')
  return data as TaskSummary[]
}

export type TaskDetail = {
  id: string
  kind: string
  created_at: string
  owner_id: number
  owner_username?: string
  params: Record<string, unknown>
  result: { table: unknown; meta: unknown }
}

export async function fetchTaskDetail(token: string, taskId: string): Promise<TaskDetail> {
  const res = await fetch(`${apiBase()}/api/tasks/${encodeURIComponent(taskId)}`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  const data = (await parseJson(res)) as { detail?: unknown } & Partial<TaskDetail>
  if (!res.ok) throw new Error(detailMessage(data.detail) || '加载任务详情失败')
  return data as TaskDetail
}

export type AdminUserRow = {
  id: number
  username: string
  is_admin: boolean
  email?: string | null
  phone?: string | null
  organization?: string | null
  real_name?: string | null
  job_title?: string | null
  created_at: string
}

export type AdminUserListResponse = {
  items: AdminUserRow[]
  total: number
}

export async function adminFetchUsers(
  token: string,
  opts: { limit?: number; offset?: number; q?: string },
): Promise<AdminUserListResponse> {
  const sp = new URLSearchParams()
  if (opts.limit != null) sp.set('limit', String(opts.limit))
  if (opts.offset != null) sp.set('offset', String(opts.offset))
  if (opts.q?.trim()) sp.set('q', opts.q.trim())
  const res = await fetch(`${apiBase()}/api/admin/users?${sp}`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  const data = (await parseJson(res)) as { detail?: unknown } & Partial<AdminUserListResponse>
  if (!res.ok) throw new Error(detailMessage((data as { detail?: unknown }).detail) || '加载用户列表失败')
  return data as AdminUserListResponse
}

export type AdminUserPatchPayload = Partial<
  Pick<AdminUserRow, 'username' | 'email' | 'phone' | 'organization' | 'real_name' | 'job_title' | 'is_admin'>
>

export async function adminPatchUser(
  token: string,
  userId: number,
  patch: AdminUserPatchPayload,
): Promise<AdminUserRow> {
  const res = await fetch(`${apiBase()}/api/admin/users/${userId}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  })
  const data = (await parseJson(res)) as { detail?: unknown } & Partial<AdminUserRow>
  if (!res.ok) throw new Error(detailMessage(data.detail) || '更新用户失败')
  return data as AdminUserRow
}

export async function adminResetUserPassword(
  token: string,
  userId: number,
  password: string,
): Promise<AdminUserRow> {
  const res = await fetch(`${apiBase()}/api/admin/users/${userId}/reset-password`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  })
  const data = (await parseJson(res)) as { detail?: unknown } & Partial<AdminUserRow>
  if (!res.ok) throw new Error(detailMessage(data.detail) || '重置密码失败')
  return data as AdminUserRow
}

export async function adminDeleteUser(token: string, userId: number): Promise<void> {
  const res = await fetch(`${apiBase()}/api/admin/users/${userId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  })
  const data = (await parseJson(res)) as { detail?: unknown }
  if (!res.ok) throw new Error(detailMessage(data.detail) || '删除用户失败')
}
