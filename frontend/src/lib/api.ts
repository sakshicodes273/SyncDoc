export interface AuthUser {
  id: string
  fullName: string
  email: string
}

export type WorkspaceRole = 'OWNER' | 'ADMIN' | 'EDITOR' | 'VIEWER'

export interface Workspace {
  id: string
  workspaceName: string
  description: string
  ownerId: string
  members: Array<{ userId: string; role: WorkspaceRole; joinedAt: string }>
  createdAt: string
  updatedAt: string
}

export class ApiError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.status = status
    this.name = 'ApiError'
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)
  if (init.body) headers.set('Content-Type', 'application/json')

  const response = await fetch(path, {
    ...init,
    headers,
    credentials: 'include',
  })

  if (response.status === 204) return undefined as T

  let result: unknown
  try {
    result = await response.json()
  } catch {
    throw new ApiError('The server returned an unreadable response.', response.status)
  }

  if (!response.ok) {
    const message = typeof result === 'object' && result !== null
      && 'error' in result && typeof result.error === 'object' && result.error !== null
      && 'message' in result.error && typeof result.error.message === 'string'
      ? result.error.message
      : 'The request could not be completed.'
    throw new ApiError(message, response.status)
  }

  return result as T
}

export const authApi = {
  register: (input: { fullName: string; email: string; password: string }) =>
    request<{ user: AuthUser }>('/api/auth/register', { method: 'POST', body: JSON.stringify(input) }),
  login: (input: { email: string; password: string }) =>
    request<{ user: AuthUser }>('/api/auth/login', { method: 'POST', body: JSON.stringify(input) }),
  me: () => request<{ user: AuthUser }>('/api/auth/me'),
  logout: () => request<void>('/api/auth/logout', { method: 'POST' }),
}

export const workspaceApi = {
  list: () => request<{ workspaces: Workspace[] }>('/api/workspaces'),
  create: (input: { workspaceName: string; description: string }) =>
    request<{ workspace: Workspace }>('/api/workspaces', { method: 'POST', body: JSON.stringify(input) }),
}

export const authQueryKey = ['auth', 'me'] as const
export const workspacesQueryKey = ['workspaces'] as const
