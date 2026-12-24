export interface AuthUser {
  id: string
  fullName: string
  email: string
}

export type WorkspaceRole = 'OWNER' | 'ADMIN' | 'EDITOR' | 'VIEWER'
export type WorkspaceVisibility = 'PRIVATE'

export interface Workspace {
  id: string
  workspaceName: string
  companyName: string
  industry: string
  workspaceType?: 'COMPANY_TEAM' | 'PERSONAL'
  visibility: WorkspaceVisibility
  description: string
  ownerId: string
  members: Array<{
    userId: string
    fullName: string | null
    email: string | null
    role: WorkspaceRole
    joinedAt: string
  }>
  createdAt: string
  updatedAt: string
}

export interface WorkspaceInvitation {
  email: string
  role: Exclude<WorkspaceRole, 'OWNER'>
  status: 'pending'
  createdAt: string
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

export interface CommentAnchor {
    nodeId: string
    from: number
    to: number
    text: string
    documentRevision: number
}

export interface CommentRecord {
    id: string
    documentId: string
    workspaceId: string
    authorId: string
    authorName: string
    content: string
    anchor?: CommentAnchor
    parentCommentId?: string
    mentions: string[]
    status: 'OPEN' | 'RESOLVED'
    createdAt: string
    updatedAt: string
    replies: CommentRecord[]
}

export interface SuggestionRecord {
    id: string
    documentId: string
    workspaceId: string
    authorId: string
    anchor: { nodeId: string; documentRevision: number }
    originalContent: string
    proposedContent: string
    status: 'PENDING' | 'ACCEPTED' | 'REJECTED'
    reviewedBy?: string
    reviewedAt?: string
    createdAt: string
    updatedAt: string
}

export interface NotificationRecord {
    id: string
    recipientId: string
    actorId?: string
    workspaceId: string
    documentId?: string
    commentId?: string
    suggestionId?: string
    type: string
    title: string
    description: string
    resource?: { type: string; id?: string }
    readAt?: string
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

export type MergeConflictType =
  | 'text'
  | 'attribute'
  | 'delete-update'
  | 'move'
  | 'inserted-node'
  | 'ambiguous'

export interface MergeConflict {
  id: string
  nodeId: string
  conflictType: MergeConflictType
  baseValue: unknown
  userAValue: unknown
  userBValue: unknown
  resolutionStatus: 'unresolved' | 'resolved'
  conflictingKeys?: string[]
}

export interface IndependentChange {
  nodeId: string
  field: 'text' | 'attributes' | 'delete' | 'insert' | 'move'
  source: 'userA' | 'userB' | 'both'
}

export interface MergePreview {
  document: Record<string, unknown>
  conflicts: MergeConflict[]
  independentChanges: IndependentChange[]
  hasUnresolvedConflicts: boolean
}

export interface MergeResolution {
  conflictId: string
  choice: 'userA' | 'userB' | 'manual'
  manualValue?: unknown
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
  get: (workspaceId: string) =>
    request<{ workspace: Workspace }>(`/api/workspaces/${workspaceId}`),
  create: (input: { workspaceName: string; description: string; companyName?: string; industry?: string }) =>
    request<{ workspace: Workspace }>('/api/workspaces', { method: 'POST', body: JSON.stringify(input) }),
  update: (workspaceId: string, input: {
    workspaceName?: string
    companyName?: string
    industry?: string
    description?: string
  }) =>
    request<{ workspace: Workspace }>(`/api/workspaces/${workspaceId}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),
  invitations: (workspaceId: string) =>
    request<{ invitations: WorkspaceInvitation[] }>(`/api/workspaces/${workspaceId}/invitations`),
  invite: (workspaceId: string, input: { email: string; role: Exclude<WorkspaceRole, 'OWNER'> }) =>
    request<{ invitation: { email: string; role: WorkspaceRole; status: string; createdAt: string } }>(
      `/api/workspaces/${workspaceId}/invitations`,
      { method: 'POST', body: JSON.stringify(input) },
    ),
  updateMember: (workspaceId: string, memberId: string, role: Exclude<WorkspaceRole, 'OWNER'>) =>
    request<{ member: { userId: string; role: WorkspaceRole; joinedAt: string } }>(
      `/api/workspaces/${workspaceId}/members/${memberId}`,
      { method: 'PATCH', body: JSON.stringify({ role }) },
    ),
  removeMember: (workspaceId: string, memberId: string) =>
    request<void>(`/api/workspaces/${workspaceId}/members/${memberId}`, { method: 'DELETE' }),
}

export const documentApi = {
  list: (workspaceId: string) =>
    request<{ documents: DocumentRecord[] }>(`/api/workspaces/${workspaceId}/documents`),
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

export const reviewApi = {
  comments: (documentId: string, status: 'OPEN' | 'RESOLVED' | 'ALL' = 'ALL') =>
    request<{ comments: CommentRecord[] }>(
      `/api/documents/${documentId}/comments${status === 'ALL' ? '' : `?status=${status}`}`,
    ),
  addComment: (
    documentId: string,
    input: {
      content: string
      anchor?: CommentAnchor
      parentCommentId?: string
      mentions?: string[]
    },
  ) => request<{ comment: CommentRecord }>(`/api/documents/${documentId}/comments`, {
    method: 'POST',
    body: JSON.stringify(input),
  }),
  editComment: (commentId: string, input: { content?: string; mentions?: string[] }) =>
    request<{ comment: CommentRecord }>(`/api/comments/${commentId}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),
  deleteComment: (commentId: string) =>
    request<void>(`/api/comments/${commentId}`, { method: 'DELETE' }),
  resolveComment: (commentId: string, status: 'OPEN' | 'RESOLVED') =>
    request<{ comment: CommentRecord }>(`/api/comments/${commentId}/resolve`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),
  suggestions: (documentId: string, status: 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'ALL' = 'ALL') =>
    request<{ suggestions: SuggestionRecord[] }>(
      `/api/documents/${documentId}/suggestions${status === 'ALL' ? '' : `?status=${status}`}`,
    ),
  addSuggestion: (
    documentId: string,
    input: {
      anchor: { nodeId: string; documentRevision: number }
      originalContent: string
      proposedContent: string
      expectedRevision: number
    },
  ) => request<{ suggestion: SuggestionRecord }>(`/api/documents/${documentId}/suggestions`, {
    method: 'POST',
    body: JSON.stringify(input),
  }),
  acceptSuggestion: (suggestionId: string) =>
    request<{ suggestion: SuggestionRecord }>(`/api/suggestions/${suggestionId}/accept`, {
      method: 'PATCH',
    }),
  rejectSuggestion: (suggestionId: string) =>
    request<{ suggestion: SuggestionRecord }>(`/api/suggestions/${suggestionId}/reject`, {
      method: 'PATCH',
    }),
  searchMembers: (workspaceId: string, query: string) =>
    request<{ members: Array<{ id: string; fullName: string; email: string }> }>(
      `/api/workspaces/${workspaceId}/members/search?q=${encodeURIComponent(query)}`,
    ),
  notifications: () =>
    request<{ notifications: NotificationRecord[]; unreadCount: number }>('/api/notifications'),
  markNotificationRead: (notificationId: string) =>
    request<{ notification: NotificationRecord }>(`/api/notifications/${notificationId}/read`, {
      method: 'PATCH',
    }),
  markAllNotificationsRead: () =>
    request<{ unreadCount: number }>('/api/notifications/read-all', { method: 'PATCH' }),
}

export interface NotificationPreferences {
  comments: boolean
  replies: boolean
  mentions: boolean
  documentUpdates: boolean
  workspaceInvitations: boolean
  suggestions: boolean
  collaboration: boolean
}

export interface ActivityRecord {
  id: string
  actorId: string
  workspaceId: string
  resourceType: string
  resourceId: string
  action: string
  metadata: Record<string, unknown>
  createdAt: string
}

export interface AuditLogRecord {
  id: string
  actorId: string
  workspaceId?: string
  action: string
  targetType: string
  targetId?: string
  metadata: Record<string, unknown>
  createdAt: string
}

export const notificationApi = {
  list: (params: { page?: number; limit?: number; type?: string; read?: 'all' | 'read' | 'unread' } = {}) => {
    const search = new URLSearchParams()
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined) search.set(key, String(value))
    })
    return request<{
      notifications: NotificationRecord[]
      unreadCount: number
      pagination: { page: number; limit: number; total: number; pageCount: number }
    }>(`/api/notifications${search.size ? `?${search.toString()}` : ''}`)
  },
  unreadCount: () => request<{ unreadCount: number }>('/api/notifications/unread-count'),
  markRead: (notificationId: string) =>
    request<{ notification: NotificationRecord; unreadCount: number }>(`/api/notifications/${notificationId}/read`, { method: 'PATCH' }),
  markAllRead: () =>
    request<{ unreadCount: number }>('/api/notifications/read-all', { method: 'PATCH' }),
  delete: (notificationId: string) =>
    request<void>(`/api/notifications/${notificationId}`, { method: 'DELETE' }),
  getPreferences: () =>
    request<{ preferences: NotificationPreferences }>('/api/notifications/preferences'),
  updatePreferences: (preferences: NotificationPreferences) =>
    request<{ preferences: NotificationPreferences }>('/api/notifications/preferences', {
      method: 'PUT',
      body: JSON.stringify(preferences),
    }),
}

export const activityApi = {
  workspace: (workspaceId: string, params: { page?: number; limit?: number; action?: string; from?: string; to?: string } = {}) => {
    const search = new URLSearchParams()
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined) search.set(key, String(value))
    })
    return request<{ activities: ActivityRecord[]; pagination: { page: number; limit: number; total: number; pageCount: number } }>(
      `/api/workspaces/${workspaceId}/activities${search.size ? `?${search.toString()}` : ''}`,
    )
  },
  document: (documentId: string, params: { page?: number; limit?: number; action?: string; from?: string; to?: string } = {}) => {
    const search = new URLSearchParams()
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined) search.set(key, String(value))
    })
    return request<{ activities: ActivityRecord[]; pagination: { page: number; limit: number; total: number; pageCount: number } }>(
      `/api/documents/${documentId}/activities${search.size ? `?${search.toString()}` : ''}`,
    )
  },
  mine: (params: { page?: number; limit?: number; action?: string; from?: string; to?: string } = {}) => {
    const search = new URLSearchParams()
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined) search.set(key, String(value))
    })
    return request<{ activities: ActivityRecord[]; pagination: { page: number; limit: number; total: number; pageCount: number } }>(
      `/api/activities/me${search.size ? `?${search.toString()}` : ''}`,
    )
  },
}

export const auditApi = {
  list: (workspaceId: string, params: { page?: number; limit?: number; action?: string; from?: string; to?: string } = {}) => {
    const search = new URLSearchParams()
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined) search.set(key, String(value))
    })
    return request<{ logs: AuditLogRecord[]; pagination: { page: number; limit: number; total: number; pageCount: number } }>(
      `/api/workspaces/${workspaceId}/audit-logs${search.size ? `?${search.toString()}` : ''}`,
    )
  },
}

export const mergeApi = {
  conflicts: (
    documentId: string,
    input: { baseRevisionId: string; userARevisionId: string; userBRevisionId: string },
  ) => request<{
    conflicts: MergeConflict[]
    independentChanges: IndependentChange[]
    hasUnresolvedConflicts: boolean
  }>(
    `/api/documents/${documentId}/conflicts?baseRevisionId=${input.baseRevisionId}`
      + `&userARevisionId=${input.userARevisionId}&userBRevisionId=${input.userBRevisionId}`,
  ),
  preview: (
    documentId: string,
    input: { baseRevisionId: string; userARevisionId: string; userBRevisionId: string },
  ) => request<MergePreview>(`/api/documents/${documentId}/merge/preview`, {
    method: 'POST',
    body: JSON.stringify(input),
  }),
  resolve: (
    documentId: string,
    input: {
      baseRevisionId: string
      userARevisionId: string
      userBRevisionId: string
      expectedRevision: number
      resolutions: MergeResolution[]
    },
  ) => request<{
    document: DocumentRecord
    revision?: DocumentRevisionRecord
    conflicts: MergeConflict[]
    independentChanges: IndependentChange[]
  }>(`/api/documents/${documentId}/merge/resolve`, {
    method: 'POST',
    body: JSON.stringify(input),
  }),
}

export const authQueryKey = ['auth', 'me'] as const
export const workspacesQueryKey = ['workspaces'] as const
