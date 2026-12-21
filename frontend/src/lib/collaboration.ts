import { io, type Socket } from 'socket.io-client'
import * as Y from 'yjs'

export type CollaborationStatus = 'viewing' | 'editing'
export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'disconnected' | 'error'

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

export interface CollaborationError {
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
  error?: CollaborationError
}

export interface ReviewUpdatePayload {
  workspaceId: string
  documentId: string
  type: 'comment-added' | 'comment-updated' | 'comment-deleted' | 'comment-resolved'
    | 'suggestion-added' | 'suggestion-reviewed'
  entityId?: string
}

export interface NotificationPayload {
  notificationId: string
  type: string
  documentId: string
  commentId?: string
  suggestionId?: string
}

interface ServerToClientEvents {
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
  'collaboration:error': (payload: CollaborationError) => void
  'review:update': (payload: ReviewUpdatePayload) => void
  'notification:new': (payload: NotificationPayload) => void
}

interface ClientToServerEvents {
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

type AwarenessListener = (...args: unknown[]) => void

class CollaborationAwareness {
  readonly states = new Map<number, Record<string, unknown>>()
  private readonly listeners = new Map<string, Set<AwarenessListener>>()
  private readonly localClientId: number
  private readonly onCursorChange: (cursor: CursorPosition | null) => void

  constructor(
    localClientId: number,
    onCursorChange: (cursor: CursorPosition | null) => void,
  ) {
    this.localClientId = localClientId
    this.onCursorChange = onCursorChange
    this.states.set(localClientId, {})
  }

  getStates(): Map<number, Record<string, unknown>> {
    return this.states
  }

  getLocalState(): Record<string, unknown> | undefined {
    return this.states.get(this.localClientId)
  }

  setLocalStateField(field: string, value: unknown): void {
    const state = this.states.get(this.localClientId) ?? {}
    state[field] = value
    this.states.set(this.localClientId, state)
    this.emit('change')
    this.emit('update')
    if (field === 'cursor') {
      this.onCursorChange(value as CursorPosition | null)
    }
  }

  setRemoteState(clientId: number, state: Record<string, unknown>): void {
    this.states.set(clientId, state)
    this.emit('change')
    this.emit('update')
  }

  clearRemoteStates(): void {
    const localState = this.states.get(this.localClientId)
    this.states.clear()
    this.states.set(this.localClientId, localState ?? {})
    this.emit('change')
    this.emit('update')
  }

  on(event: string, listener: AwarenessListener): void {
    const listeners = this.listeners.get(event) ?? new Set<AwarenessListener>()
    listeners.add(listener)
    this.listeners.set(event, listeners)
  }

  off(event: string, listener: AwarenessListener): void {
    this.listeners.get(event)?.delete(listener)
  }

  private emit(event: string): void {
    this.listeners.get(event)?.forEach((listener) => listener())
  }
}

export interface CollaborationProviderOptions {
  workspaceId: string
  documentId: string
  userId: string
  userName: string
}

export class SocketCollaborationProvider {
  readonly ydoc = new Y.Doc()
  readonly awareness: CollaborationAwareness
  readonly socket: Socket<ServerToClientEvents, ClientToServerEvents>
  readonly documentId: string
  readonly workspaceId: string

  private status: ConnectionStatus = 'disconnected'
  private joined = false
  private version = 0
  private presence: PresenceUser[] = []
  private pendingUpdates: number[][] = []
  private cursorTimer?: number
  private lastCursorSignature = ''
  private readonly statusListeners = new Set<(status: ConnectionStatus) => void>()
  private readonly presenceListeners = new Set<(presence: PresenceUser[]) => void>()
  private readonly syncListeners = new Set<(payload: DocumentSyncPayload) => void>()
  private readonly syncStartListeners = new Set<() => void>()
  private readonly persistedListeners = new Set<(payload: {
    documentId: string
    revision: number
    updatedAt: string
  }) => void>()
  private readonly errorListeners = new Set<(error: CollaborationError) => void>()
  private readonly reviewListeners = new Set<(payload: ReviewUpdatePayload) => void>()
  private readonly notificationListeners = new Set<(payload: NotificationPayload) => void>()

  constructor(options: CollaborationProviderOptions) {
    this.documentId = options.documentId
    this.workspaceId = options.workspaceId
    this.awareness = new CollaborationAwareness(
      this.ydoc.clientID,
      (cursor) => this.queueCursor(cursor),
    )
    this.socket = io('/', {
      autoConnect: false,
      withCredentials: true,
      reconnection: true,
    })
    this.ydoc.on('update', (update, origin) => {
      if (origin === 'socket') return
      const encoded = Array.from(update)
      if (!this.joined) {
        this.pendingUpdates.push(encoded)
        return
      }
      this.sendChange(encoded)
    })
    this.bindSocketListeners()
  }

  connect(): void {
    this.setStatus('connecting')
    this.socket.connect()
  }

  destroy(): void {
    if (this.cursorTimer) window.clearTimeout(this.cursorTimer)
    this.socket.off()
    this.socket.disconnect()
    this.ydoc.destroy()
  }

  updatePresence(status: CollaborationStatus): void {
    if (!this.joined) return
    this.socket.emit('presence:update', {
      documentId: this.documentId,
      status,
    })
  }

  requestSync(): void {
    if (!this.joined) return
    this.socket.timeout(5000).emit(
      'document:sync',
      { documentId: this.documentId },
      (error, response) => {
        if (error) {
          this.emitError({
            code: 'DOCUMENT_UNAVAILABLE',
            message: 'The document could not be synchronized.',
            documentId: this.documentId,
          })
          return
        }
        if (response.ok && response.sync) this.applySync(response.sync)
      },
    )
  }

  onStatus(listener: (status: ConnectionStatus) => void): () => void {
    this.statusListeners.add(listener)
    listener(this.status)
    return () => this.statusListeners.delete(listener)
  }

  onPresence(listener: (presence: PresenceUser[]) => void): () => void {
    this.presenceListeners.add(listener)
    listener(this.presence)
    return () => this.presenceListeners.delete(listener)
  }

  onSync(listener: (payload: DocumentSyncPayload) => void): () => void {
    this.syncListeners.add(listener)
    return () => this.syncListeners.delete(listener)
  }

  onSyncStart(listener: () => void): () => void {
    this.syncStartListeners.add(listener)
    return () => this.syncStartListeners.delete(listener)
  }

  onPersisted(listener: (payload: {
    documentId: string
    revision: number
    updatedAt: string
  }) => void): () => void {
    this.persistedListeners.add(listener)
    return () => this.persistedListeners.delete(listener)
  }

  onError(listener: (error: CollaborationError) => void): () => void {
    this.errorListeners.add(listener)
    return () => this.errorListeners.delete(listener)
  }

  onReviewUpdate(listener: (payload: ReviewUpdatePayload) => void): () => void {
    this.reviewListeners.add(listener)
    return () => this.reviewListeners.delete(listener)
  }

  onNotification(listener: (payload: NotificationPayload) => void): () => void {
    this.notificationListeners.add(listener)
    return () => this.notificationListeners.delete(listener)
  }

  private bindSocketListeners(): void {
    this.socket.on('connect', () => {
      this.setStatus('connecting')
      this.join()
    })
    this.socket.on('disconnect', (reason) => {
      this.joined = false
      this.setStatus(reason === 'io server disconnect' ? 'disconnected' : 'reconnecting')
    })
    this.socket.on('connect_error', () => {
      this.setStatus('reconnecting')
    })
    this.socket.io.on('reconnect_attempt', () => this.setStatus('reconnecting'))
    this.socket.io.on('reconnect_failed', () => this.setStatus('error'))
    this.socket.on('document:sync', (payload) => this.applySync(payload))
    this.socket.on('document:change', (payload) => {
      if (payload.documentId !== this.documentId) return
      Y.applyUpdate(this.ydoc, Uint8Array.from(payload.update), 'socket')
      this.version = payload.version
    })
    this.socket.on('document:persisted', (payload) => {
      if (payload.documentId !== this.documentId) return
      this.persistedListeners.forEach((listener) => listener(payload))
    })
    this.socket.on('presence:update', (payload) => {
      if (payload.documentId !== this.documentId) return
      this.presence = payload.presence
      this.presenceListeners.forEach((listener) => listener(payload.presence))
    })
    this.socket.on('cursor:update', (payload) => {
      if (
        payload.documentId !== this.documentId
        || payload.clientId === this.ydoc.clientID
      ) return
      this.awareness.setRemoteState(payload.clientId, {
        user: payload.user,
        cursor: payload.cursor,
      })
    })
    this.socket.on('collaboration:error', (payload) => this.emitError(payload))
    this.socket.on('review:update', (payload) => {
      if (payload.documentId !== this.documentId) return
      this.reviewListeners.forEach((listener) => listener(payload))
    })
    this.socket.on('notification:new', (payload) => {
      this.notificationListeners.forEach((listener) => listener(payload))
    })
  }

  private join(): void {
    this.socket.timeout(5000).emit(
      'document:join',
      { workspaceId: this.workspaceId, documentId: this.documentId },
      (error, response) => {
        if (error) {
          this.setStatus('error')
          this.emitError({
            code: 'DOCUMENT_UNAVAILABLE',
            message: 'The collaboration connection timed out.',
            documentId: this.documentId,
          })
          return
        }
        if (!response.ok || !response.sync) {
          this.setStatus('error')
          this.emitError(response.error ?? {
            code: 'FORBIDDEN',
            message: 'You cannot join this document.',
            documentId: this.documentId,
          })
          return
        }
        this.joined = true
        this.applySync(response.sync)
        this.setStatus('connected')
        this.pendingUpdates.forEach((update) => this.sendChange(update))
        this.pendingUpdates = []
      },
    )
  }

  private applySync(payload: DocumentSyncPayload): void {
    if (payload.documentId !== this.documentId) return
    this.syncStartListeners.forEach((listener) => listener())
    this.awareness.clearRemoteStates()
    Y.applyUpdate(this.ydoc, Uint8Array.from(payload.state), 'socket')
    this.version = payload.version
    this.presence = payload.presence
    this.presenceListeners.forEach((listener) => listener(payload.presence))
    this.syncListeners.forEach((listener) => listener(payload))
  }

  private sendChange(update: number[]): void {
    this.socket.emit('document:change', {
      documentId: this.documentId,
      update,
      version: this.version,
    })
  }

  private queueCursor(cursor: CursorPosition | null): void {
    const signature = JSON.stringify(cursor)
    if (signature === this.lastCursorSignature) return
    this.lastCursorSignature = signature
    if (this.cursorTimer) window.clearTimeout(this.cursorTimer)
    this.cursorTimer = window.setTimeout(() => {
      this.cursorTimer = undefined
      if (!this.joined) return
      this.socket.emit('cursor:update', {
        documentId: this.documentId,
        clientId: this.ydoc.clientID,
        cursor,
      })
    }, cursor ? 80 : 0)
  }

  private setStatus(status: ConnectionStatus): void {
    if (this.status === status) return
    this.status = status
    this.statusListeners.forEach((listener) => listener(status))
  }

  private emitError(error: CollaborationError): void {
    this.errorListeners.forEach((listener) => listener(error))
  }
}
