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

export interface DocumentRecord {
  id: string
  workspaceId: string
  title: string
  content: Record<string, unknown>
  schemaVersion: number
  revision: number
  updatedBy: string
  createdAt: string
  updatedAt: string
}

export interface DocumentRevisionRecord {
  id: string
  documentId: string
  workspaceId: string
  revision: number
  content: Record<string, unknown>
  schemaVersion: number
  updatedBy: string
  editorName: string
  changeSummary?: string
  metadata: {
    title: string
    reason: 'content-update' | 'restore'
    changeSummary?: string
  }
  createdAt: string
}

export type DocumentChangeType = 'inserted' | 'deleted' | 'modified' | 'moved' | 'ambiguous'

export interface DocumentChange {
  changeType: DocumentChangeType
  nodeType: string
  nodeId?: string
  oldPath?: number[]
  newPath?: number[]
  oldParentId?: string
  newParentId?: string
  field?: 'text' | 'attrs' | 'marks'
  oldValue?: unknown
  newValue?: unknown
  candidates?: Array<{ nodeId?: string; path: number[] }>
}

export class ApiError extends Error {
  readonly status: number
  readonly currentRevision?: number

  constructor(message: string, status: number, currentRevision?: number) {
    super(message)
    this.status = status
    this.name = 'ApiError'
    this.currentRevision = currentRevision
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
    const currentRevision = typeof result === 'object' && result !== null
      && 'error' in result && typeof result.error === 'object' && result.error !== null
      && 'currentRevision' in result.error && typeof result.error.currentRevision === 'number'
      ? result.error.currentRevision
      : undefined
    throw new ApiError(message, response.status, currentRevision)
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

export const documentApi = {
  create: (workspaceId: string, input: { title: string; content?: Record<string, unknown> }) =>
    request<{ document: DocumentRecord }>(`/api/workspaces/${workspaceId}/documents`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  get: (workspaceId: string, documentId: string) =>
    request<{ document: DocumentRecord }>(`/api/workspaces/${workspaceId}/documents/${documentId}`),
  update: (
    workspaceId: string,
    documentId: string,
    input: { title?: string; content?: Record<string, unknown>; expectedRevision: number },
  ) =>
    request<{ document: DocumentRecord }>(`/api/workspaces/${workspaceId}/documents/${documentId}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),
}

export const revisionApi = {
  list: (documentId: string, page = 1, limit = 20) =>
    request<{
      revisions: DocumentRevisionRecord[]
      pagination: { page: number; limit: number; total: number; pageCount: number }
    }>(`/api/documents/${documentId}/revisions?page=${page}&limit=${limit}`),
  get: (documentId: string, revisionId: string) =>
    request<{ revision: DocumentRevisionRecord }>(`/api/documents/${documentId}/revisions/${revisionId}`),
  compare: (
    documentId: string,
    input: { previousRevisionId: string; currentRevisionId: string },
  ) =>
    request<{ comparison: { changes: DocumentChange[]; ambiguousMatches: number } }>(
      `/api/documents/${documentId}/revisions/compare`,
      { method: 'POST', body: JSON.stringify(input) },
    ),
  restore: (
    documentId: string,
    revisionId: string,
    input: { expectedRevision: number },
  ) =>
    request<{ document: DocumentRecord; revision?: DocumentRevisionRecord }>(
      `/api/documents/${documentId}/revisions/${revisionId}/restore`,
      { method: 'POST', body: JSON.stringify(input) },
    ),
}

export const authQueryKey = ['auth', 'me'] as const
export const workspacesQueryKey = ['workspaces'] as const
