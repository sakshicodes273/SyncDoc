import type { AuthenticatedUser } from '../middleware/authenticate.js'

export type CollaborationStatus = 'viewing' | 'editing'

export interface PresenceUser {
  userId: string
  name: string
  initials: string
  color: string
  status: CollaborationStatus
  activeDocumentId: string
  activeDocument: string
  lastActivity: string
  socketId: string
}

export interface CursorPosition {
  anchor: Record<string, unknown>
  head: Record<string, unknown>
}

export interface CollaborationErrorPayload {
  code: 'AUTH_REQUIRED' | 'FORBIDDEN' | 'INVALID_PAYLOAD' | 'STALE_UPDATE' | 'DOCUMENT_UNAVAILABLE'
  message: string
  documentId?: string
}

export interface DocumentSyncPayload {
  documentId: string
  state: number[]
  version: number
  revision: number
  updatedAt: string
  presence: PresenceUser[]
}

export interface DocumentJoinResponse {
  ok: boolean
  sync?: DocumentSyncPayload
  error?: CollaborationErrorPayload
}

export interface ServerToClientEvents {
  'document:sync': (payload: DocumentSyncPayload) => void
  'document:change': (payload: {
    documentId: string
    update: number[]
    version: number
  }) => void
  'document:persisted': (payload: {
    documentId: string
    revision: number
    updatedAt: string
  }) => void
  'presence:update': (payload: {
    documentId: string
    presence: PresenceUser[]
  }) => void
  'cursor:update': (payload: {
    documentId: string
    clientId: number
    cursor: CursorPosition | null
    user: {
      userId: string
      name: string
      initials: string
      color: string
    }
  }) => void
  'collaboration:error': (payload: CollaborationErrorPayload) => void
  'review:update': (payload: {
    workspaceId: string
    documentId: string
    type: 'comment-added' | 'comment-updated' | 'comment-deleted' | 'comment-resolved'
      | 'suggestion-added' | 'suggestion-reviewed'
    entityId?: string
  }) => void
  'notification:new': (payload: {
    notificationId: string
    type: string
    documentId?: string
    commentId?: string
    suggestionId?: string
  }) => void
  'notification:unread-count': (payload: { unreadCount: number }) => void
}

export interface ClientToServerEvents {
  'document:join': (
    payload: { workspaceId: string; documentId: string },
    acknowledge: (response: DocumentJoinResponse) => void,
  ) => void
  'document:leave': (payload: { documentId: string }) => void
  'document:sync': (
    payload: { documentId: string },
    acknowledge: (response: DocumentJoinResponse) => void,
  ) => void
  'document:change': (payload: {
    documentId: string
    update: number[]
    version: number
  }) => void
  'presence:update': (payload: {
    documentId: string
    status: CollaborationStatus
  }) => void
  'cursor:update': (payload: {
    documentId: string
    clientId: number
    cursor: CursorPosition | null
  }) => void
}

export interface CollaborationSocketData {
  authUser?: AuthenticatedUser
  workspaceId?: string
  documentId?: string
  role?: 'OWNER' | 'ADMIN' | 'EDITOR' | 'VIEWER'
  canWrite?: boolean
  status?: CollaborationStatus
}
