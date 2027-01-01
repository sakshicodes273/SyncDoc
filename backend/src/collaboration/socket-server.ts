import type { Server as HttpServer } from 'node:http'
import jwt from 'jsonwebtoken'
import { Types } from 'mongoose'
import { Server, type Socket } from 'socket.io'
import { z } from 'zod'
import * as decoding from 'lib0/decoding'
import * as encoding from 'lib0/encoding'
import * as syncProtocol from 'y-protocols/sync'
import * as Y from 'yjs'
import { prosemirrorJSONToYDoc, yXmlFragmentToProsemirrorJSON } from 'y-prosemirror'
import { env } from '../config/env.js'
import { saveDocumentWithRevision } from '../lib/document-revision-write.js'
import {
  sessionCookieName,
  type AuthenticatedUser,
} from '../middleware/authenticate.js'
import { isDatabaseAvailable } from '../middleware/require-database.js'
import { roleHasWorkspacePermission } from '../middleware/require-workspace-permission.js'
import { Document, type DocumentRecord } from '../models/Document.js'
import { User } from '../models/User.js'
import { Workspace, type WorkspaceRole } from '../models/Workspace.js'
import { Notification } from '../models/Review.js'
import {
  type CollaborationErrorPayload,
  type CollaborationSocketData,
  type ClientToServerEvents,
  type CollaborationStatus,
  type CursorPosition,
  type DocumentJoinResponse,
  type DocumentSyncMetadata,
  type PresenceUser,
  type ServerToClientEvents,
} from './events.js'
import { reviewEvents } from './review-events.js'
import { collaborationSchema } from './schema.js'

type CollaborationSocket = Socket<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<string, never>,
  CollaborationSocketData
>

interface CollaborationDocumentState {
  documentId: string
  workspaceId: string
  title: string
  ydoc: Y.Doc
  version: number
  revision: number
  updatedAt: string
  updatedBy: string
  persistenceTimer?: NodeJS.Timeout
  persistenceInFlight: boolean
  persistenceQueued: boolean
}

interface DocumentModelRecord extends DocumentRecord {
  id: string
  _id: Types.ObjectId
}

interface CollaborationUpdateOrigin {
  socketId: string
  userId: string
}

const joinPayloadSchema = z.object({
  workspaceId: z.string().min(1),
  documentId: z.string().min(1),
})

const documentPayloadSchema = z.object({
  documentId: z.string().min(1),
})

const syncMessagePayloadSchema = z.object({
  documentId: z.string().min(1),
  message: z.instanceof(Uint8Array).refine((message) => message.byteLength <= 2_000_000),
})

const updatePayloadSchema = z.object({
  documentId: z.string().min(1),
  update: z.instanceof(Uint8Array).refine((update) => update.byteLength <= 2_000_000),
})

const presencePayloadSchema = z.object({
  documentId: z.string().min(1),
  status: z.enum(['viewing', 'editing']),
})

const cursorPayloadSchema = z.object({
  documentId: z.string().min(1),
  clientId: z.number().int().min(1),
  cursor: z.object({
    anchor: z.record(z.string(), z.unknown()),
    head: z.record(z.string(), z.unknown()),
  }).nullable(),
})

function parseCookies(header?: string): Record<string, string> {
  if (!header) return {}
  const result: Record<string, string> = {}
  for (const part of header.split(';')) {
    const separator = part.indexOf('=')
    if (separator < 0) continue
    const key = part.slice(0, separator).trim()
    const value = part.slice(separator + 1).trim()
    if (!key) continue
    try {
      result[key] = decodeURIComponent(value)
    } catch {
      result[key] = value
    }
  }
  return result
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] ?? '')
    .join('')
    .toUpperCase()
}

function colorForUser(userId: string): string {
  const palette = ['#4263eb', '#9b51e0', '#d97706', '#059669', '#db2777', '#0284c7']
  let hash = 0
  for (let index = 0; index < userId.length; index += 1) {
    hash = ((hash << 5) - hash + userId.charCodeAt(index)) | 0
  }
  return palette[Math.abs(hash) % palette.length] ?? palette[0]!
}

function roomName(documentId: string): string {
  return `document:${documentId}`
}

function userRoomName(userId: string): string {
  return `user:${userId}`
}

function errorPayload(
  code: CollaborationErrorPayload['code'],
  message: string,
  documentId?: string,
): CollaborationErrorPayload {
  return { code, message, ...(documentId ? { documentId } : {}) }
}

function sendError(
  socket: CollaborationSocket,
  code: CollaborationErrorPayload['code'],
  message: string,
  documentId?: string,
): void {
  socket.emit('collaboration:error', errorPayload(code, message, documentId))
}

function acknowledgeError(
  acknowledge: (response: DocumentJoinResponse) => void,
  code: CollaborationErrorPayload['code'],
  message: string,
  documentId?: string,
): void {
  acknowledge({
    ok: false,
    error: errorPayload(code, message, documentId),
  })
}

function isDocumentModelRecord(value: unknown): value is DocumentModelRecord {
  return Boolean(
    value
    && typeof value === 'object'
    && '_id' in value
    && 'workspaceId' in value
    && 'content' in value
    && 'revision' in value
    && 'updatedAt' in value
    && 'updatedBy' in value,
  )
}

export function attachCollaborationServer(httpServer: HttpServer): Server<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<string, never>,
  CollaborationSocketData
> {
  const io = new Server<
    ClientToServerEvents,
    ServerToClientEvents,
    Record<string, never>,
    CollaborationSocketData
  >(httpServer, {
    cors: {
      origin: env.CORS_ORIGIN,
      credentials: true,
    },
  })

  const documentStates = new Map<string, CollaborationDocumentState>()
  const presenceByDocument = new Map<string, Map<string, PresenceUser>>()

  const onReview = (payload: Parameters<typeof reviewEvents.review>[0]) => {
    io.to(roomName(payload.documentId)).emit('review:update', payload)
  }
  const onNotification = (payload: Parameters<typeof reviewEvents.notification>[0]) => {
    io.to(userRoomName(payload.recipientId)).emit('notification:new', {
      notificationId: payload.notificationId,
      type: payload.type,
      documentId: payload.documentId,
      commentId: payload.commentId,
      suggestionId: payload.suggestionId,
    })
    void Notification.countDocuments({
      recipientId: payload.recipientId,
      readAt: { $exists: false },
    }).then((unreadCount) => {
      io.to(userRoomName(payload.recipientId)).emit('notification:unread-count', { unreadCount })
    }).catch(() => undefined)
  }
  reviewEvents.on('review', onReview)
  reviewEvents.on('notification', onNotification)
  io.on('close', () => {
    reviewEvents.off('review', onReview)
    reviewEvents.off('notification', onNotification)
  })

  io.use(async (socket, next) => {
    const cookies = parseCookies(socket.handshake.headers.cookie)
    const token = cookies[sessionCookieName]
    if (!token) {
      next(new Error('Authentication required.'))
      return
    }

    let payload: jwt.JwtPayload
    try {
      const verified = jwt.verify(token, env.JWT_SECRET)
      if (typeof verified !== 'object' || !verified.sub || !Number.isInteger(verified.av)) {
        next(new Error('Authentication required.'))
        return
      }
      payload = verified
    } catch {
      next(new Error('Authentication required.'))
      return
    }

    if (!isDatabaseAvailable()) {
      next(new Error('Database connectivity is required.'))
      return
    }

    try {
      const user = await User.findById(payload.sub).select('fullName email +authVersion')
      if (!user || user.authVersion !== payload.av) {
        next(new Error('Authentication required.'))
        return
      }
      socket.data.authUser = {
        id: user.id,
        fullName: user.fullName,
        email: user.email,
      }
      next()
    } catch {
      next(new Error('Authentication required.'))
    }
  })

  function presenceFor(documentId: string): PresenceUser[] {
    return Array.from(presenceByDocument.get(documentId)?.values() ?? [])
  }

  function emitPresence(documentId: string): void {
    io.to(roomName(documentId)).emit('presence:update', {
      documentId,
      presence: presenceFor(documentId),
    })
  }

  function syncPayload(state: CollaborationDocumentState): DocumentSyncMetadata {
    return {
      documentId: state.documentId,
      version: state.version,
      revision: state.revision,
      updatedAt: state.updatedAt,
      presence: presenceFor(state.documentId),
    }
  }

  function sendSyncMessage(
    socket: CollaborationSocket,
    state: CollaborationDocumentState,
    message: Uint8Array,
  ): void {
    socket.emit('document:sync', {
      ...syncPayload(state),
      message,
    })
  }

  function createDocumentState(document: DocumentModelRecord): CollaborationDocumentState {
    const ydoc = prosemirrorJSONToYDoc(
      collaborationSchema,
      document.content,
      'default',
    )
    const state: CollaborationDocumentState = {
      documentId: document._id.toString(),
      workspaceId: document.workspaceId.toString(),
      title: document.title,
      ydoc,
      version: 0,
      revision: document.revision,
      updatedAt: document.updatedAt.toISOString(),
      updatedBy: document.updatedBy.toString(),
      persistenceInFlight: false,
      persistenceQueued: false,
    }

    ydoc.on('update', (_update, origin) => {
      if (origin === 'server-reload') return
      schedulePersistence(state)
      if (!origin || typeof origin !== 'object' || !('socketId' in origin) || !('userId' in origin)) {
        return
      }
      const updateOrigin = origin as CollaborationUpdateOrigin
      state.version += 1
      state.updatedBy = updateOrigin.userId
      io.to(roomName(state.documentId)).except(updateOrigin.socketId).emit('document:update', {
        documentId: state.documentId,
        update: _update,
        version: state.version,
      })
    })

    documentStates.set(state.documentId, state)
    return state
  }

  function replaceDocumentState(
    state: CollaborationDocumentState,
    document: DocumentModelRecord,
  ): void {
    const replacement = prosemirrorJSONToYDoc(
      collaborationSchema,
      document.content,
      'default',
    )
    const fragment = state.ydoc.getXmlFragment('default')
    state.ydoc.transact(() => {
      fragment.delete(0, fragment.length)
    }, 'server-reload')
    Y.applyUpdate(
      state.ydoc,
      Y.encodeStateAsUpdate(replacement),
      'server-reload',
    )
    replacement.destroy()
    state.title = document.title
    state.revision = document.revision
    state.updatedAt = document.updatedAt.toISOString()
    state.updatedBy = document.updatedBy.toString()
    state.version += 1
    const encoder = encoding.createEncoder()
    syncProtocol.writeSyncStep2(encoder, state.ydoc)
    io.to(roomName(state.documentId)).emit('document:sync', {
      ...syncPayload(state),
      message: encoding.toUint8Array(encoder),
    })
  }

  async function persistState(state: CollaborationDocumentState): Promise<void> {
    if (state.persistenceInFlight) {
      state.persistenceQueued = true
      return
    }
    state.persistenceInFlight = true
    try {
      const current = await Document.findById(state.documentId)
      if (!isDocumentModelRecord(current)) {
        return
      }
      if (current.revision !== state.revision) {
        replaceDocumentState(state, current)
        return
      }

      const content = yXmlFragmentToProsemirrorJSON(
        state.ydoc.getXmlFragment('default'),
      )
      const updated = await saveDocumentWithRevision({
        documentId: current._id,
        workspaceId: current.workspaceId,
        expectedRevision: state.revision,
        content,
        title: state.title,
        schemaVersion: current.schemaVersion,
        updatedBy: new Types.ObjectId(state.updatedBy),
        previousUpdatedBy: current.updatedBy,
        previousContent: current.content,
        previousTitle: current.title,
        changeSummary: 'Collaborative document update',
        reason: 'content-update',
      })

      if (!updated) {
        const refreshed = await Document.findById(state.documentId)
        if (isDocumentModelRecord(refreshed)) {
          replaceDocumentState(state, refreshed)
        }
        return
      }

      state.revision = updated.revision
      state.updatedAt = updated.updatedAt.toISOString()
      state.updatedBy = updated.updatedBy.toString()
      io.to(roomName(state.documentId)).emit('document:persisted', {
        documentId: state.documentId,
        revision: updated.revision,
        updatedAt: state.updatedAt,
      })
    } catch (error) {
      console.error('Unable to persist collaborative document.', error)
      io.to(roomName(state.documentId)).emit(
        'collaboration:error',
        errorPayload(
          'DOCUMENT_UNAVAILABLE',
          'The collaborative document could not be saved.',
          state.documentId,
        ),
      )
    } finally {
      state.persistenceInFlight = false
      if (state.persistenceQueued) {
        state.persistenceQueued = false
        schedulePersistence(state)
      }
    }
  }

  function schedulePersistence(state: CollaborationDocumentState): void {
    if (state.persistenceTimer) clearTimeout(state.persistenceTimer)
    state.persistenceTimer = setTimeout(() => {
      state.persistenceTimer = undefined
      void persistState(state)
    }, 750)
  }

  async function getOrCreateState(
    document: DocumentModelRecord,
  ): Promise<CollaborationDocumentState> {
    const existing = documentStates.get(document._id.toString())
    if (!existing) return createDocumentState(document)
    if (existing.revision !== document.revision) {
      replaceDocumentState(existing, document)
    }
    return existing
  }

  function removePresence(socket: CollaborationSocket): void {
    const documentId = socket.data.documentId
    if (!documentId) return
    const entries = presenceByDocument.get(documentId)
    entries?.delete(socket.id)
    if (entries?.size === 0) presenceByDocument.delete(documentId)
    socket.leave(roomName(documentId))
    emitPresence(documentId)
  }

  function leaveCurrentDocument(socket: CollaborationSocket): void {
    const documentId = socket.data.documentId
    if (!documentId) return
    removePresence(socket)
    socket.data.documentId = undefined
    socket.data.workspaceId = undefined
    socket.data.role = undefined
    socket.data.canWrite = undefined
    socket.data.status = undefined
  }

  io.on('connection', (socket: CollaborationSocket) => {
    if (socket.data.authUser) {
      const userId = socket.data.authUser.id
      socket.join(userRoomName(userId))
      void Notification.find({ recipientId: userId, readAt: { $exists: false } })
        .sort({ createdAt: -1 })
        .limit(50)
        .then(async (notifications) => {
          const unreadCount = await Notification.countDocuments({ recipientId: userId, readAt: { $exists: false } })
          socket.emit('notification:unread-count', { unreadCount })
          notifications.forEach((notification) => {
            socket.emit('notification:new', {
              notificationId: notification.id,
              type: notification.type,
              documentId: notification.documentId?.toString(),
              commentId: notification.commentId?.toString(),
              suggestionId: notification.suggestionId?.toString(),
            })
          })
        })
        .catch(() => undefined)
    }
    socket.on('document:join', async (payload, acknowledge) => {
      const parsed = joinPayloadSchema.safeParse(payload)
      if (!parsed.success) {
        acknowledgeError(acknowledge, 'INVALID_PAYLOAD', 'Invalid document join request.')
        return
      }
      const { workspaceId, documentId } = parsed.data
      if (!Types.ObjectId.isValid(workspaceId) || !Types.ObjectId.isValid(documentId)) {
        acknowledgeError(acknowledge, 'FORBIDDEN', 'Document not found.', documentId)
        return
      }

      try {
        const document = await Document.findOne({
          _id: documentId,
          workspaceId,
        })
        if (!isDocumentModelRecord(document)) {
          acknowledgeError(acknowledge, 'FORBIDDEN', 'Document not found.', documentId)
          return
        }

        const workspace = await Workspace.findOne({
          _id: workspaceId,
          'members.userId': socket.data.authUser!.id,
        })
        const member = workspace?.members.find(
          (entry) => entry.userId.toString() === socket.data.authUser!.id,
        )
        const role = member?.role as WorkspaceRole | undefined
        if (!workspace || !role || !roleHasWorkspacePermission(role, 'documents:read')) {
          acknowledgeError(acknowledge, 'FORBIDDEN', 'You do not have permission to access this document.', documentId)
          return
        }

        leaveCurrentDocument(socket)
        const state = await getOrCreateState(document)
        const room = roomName(documentId)
        socket.data.workspaceId = workspaceId
        socket.data.documentId = documentId
        socket.data.role = role
        socket.data.canWrite = roleHasWorkspacePermission(role, 'documents:write')
        socket.data.status = 'viewing'
        socket.join(room)

        const authUser = socket.data.authUser!
        const entries = presenceByDocument.get(documentId) ?? new Map<string, PresenceUser>()
        entries.set(socket.id, {
          userId: authUser.id,
          name: authUser.fullName,
          initials: initials(authUser.fullName),
          color: colorForUser(authUser.id),
          status: 'viewing',
          activeDocumentId: documentId,
          activeDocument: state.title,
          lastActivity: new Date().toISOString(),
          socketId: socket.id,
        })
        presenceByDocument.set(documentId, entries)
        emitPresence(documentId)
        acknowledge({ ok: true, sync: syncPayload(state) })
      } catch (error) {
        console.error('Unable to join collaborative document.', error)
        acknowledgeError(acknowledge, 'DOCUMENT_UNAVAILABLE', 'The document could not be opened.', documentId)
      }
    })

    socket.on('document:leave', (payload) => {
      const parsed = documentPayloadSchema.safeParse(payload)
      if (!parsed.success || parsed.data.documentId !== socket.data.documentId) {
        sendError(socket, 'INVALID_PAYLOAD', 'Invalid document leave request.', parsed.success ? parsed.data.documentId : undefined)
        return
      }
      leaveCurrentDocument(socket)
    })

    socket.on('document:refresh', async (payload) => {
      const parsed = documentPayloadSchema.safeParse(payload)
      if (
        !parsed.success
        || parsed.data.documentId !== socket.data.documentId
        || !socket.data.workspaceId
      ) {
        sendError(socket, 'INVALID_PAYLOAD', 'Invalid document refresh request.', parsed.success ? parsed.data.documentId : undefined)
        return
      }

      try {
        const document = await Document.findOne({
          _id: parsed.data.documentId,
          workspaceId: socket.data.workspaceId,
        })
        if (!isDocumentModelRecord(document)) {
          sendError(socket, 'DOCUMENT_UNAVAILABLE', 'The document could not be refreshed.', parsed.data.documentId)
          return
        }
        await getOrCreateState(document)
      } catch (error) {
        console.error('Unable to refresh collaborative document.', error)
        sendError(socket, 'DOCUMENT_UNAVAILABLE', 'The document could not be refreshed.', parsed.data.documentId)
      }
    })

    socket.on('document:sync', (payload) => {
      const parsed = syncMessagePayloadSchema.safeParse(payload)
      if (!parsed.success || parsed.data.documentId !== socket.data.documentId) {
        sendError(socket, 'INVALID_PAYLOAD', 'Invalid document sync request.', parsed.success ? parsed.data.documentId : undefined)
        return
      }
      const state = documentStates.get(parsed.data.documentId)
      if (!state) {
        sendError(socket, 'DOCUMENT_UNAVAILABLE', 'The document is not available.', parsed.data.documentId)
        return
      }
      try {
        const decoder = decoding.createDecoder(parsed.data.message)
        const messageType = decoding.peekVarUint(decoder)
        if (
          messageType !== syncProtocol.messageYjsSyncStep1
          && !socket.data.canWrite
        ) {
          sendError(socket, 'FORBIDDEN', 'You do not have permission to edit this document.', parsed.data.documentId)
          return
        }

        const encoder = encoding.createEncoder()
        syncProtocol.readSyncMessage(
          decoder,
          encoder,
          state.ydoc,
          {
            socketId: socket.id,
            userId: socket.data.authUser!.id,
          } satisfies CollaborationUpdateOrigin,
          (error) => {
            throw error
          },
        )
        if (decoding.hasContent(decoder)) {
          throw new Error('Unexpected trailing data in Yjs sync message.')
        }
        if (encoding.length(encoder) > 0) {
          sendSyncMessage(socket, state, encoding.toUint8Array(encoder))
        }
        if (messageType === syncProtocol.messageYjsSyncStep1) {
          const step1Encoder = encoding.createEncoder()
          syncProtocol.writeSyncStep1(step1Encoder, state.ydoc)
          sendSyncMessage(socket, state, encoding.toUint8Array(step1Encoder))
        }
      } catch {
        sendError(socket, 'INVALID_PAYLOAD', 'The Yjs sync message could not be applied.', parsed.data.documentId)
      }
    })

    socket.on('document:update', (payload) => {
      const parsed = updatePayloadSchema.safeParse(payload)
      if (!parsed.success) {
        sendError(socket, 'INVALID_PAYLOAD', 'Invalid document update.')
        return
      }
      const documentId = parsed.data.documentId
      if (documentId !== socket.data.documentId || !socket.data.canWrite) {
        sendError(socket, 'FORBIDDEN', 'You do not have permission to edit this document.', documentId)
        return
      }
      const state = documentStates.get(documentId)
      if (!state) {
        sendError(socket, 'DOCUMENT_UNAVAILABLE', 'The document is not available.', documentId)
        return
      }

      try {
        Y.applyUpdate(state.ydoc, parsed.data.update, {
          socketId: socket.id,
          userId: socket.data.authUser!.id,
        } satisfies CollaborationUpdateOrigin)
      } catch {
        sendError(socket, 'INVALID_PAYLOAD', 'The document update could not be applied.', documentId)
      }
    })

    socket.on('presence:update', (payload) => {
      const parsed = presencePayloadSchema.safeParse(payload)
      if (!parsed.success || parsed.data.documentId !== socket.data.documentId) {
        sendError(socket, 'INVALID_PAYLOAD', 'Invalid presence update.', parsed.success ? parsed.data.documentId : undefined)
        return
      }
      const entries = presenceByDocument.get(parsed.data.documentId)
      const presence = entries?.get(socket.id)
      if (!presence) return
      const state = documentStates.get(parsed.data.documentId)
      presence.status = parsed.data.status
      presence.activeDocument = state?.title ?? presence.activeDocument
      presence.lastActivity = new Date().toISOString()
      socket.data.status = parsed.data.status
      emitPresence(parsed.data.documentId)
    })

    socket.on('cursor:update', (payload) => {
      const parsed = cursorPayloadSchema.safeParse(payload)
      if (!parsed.success || parsed.data.documentId !== socket.data.documentId) {
        sendError(socket, 'INVALID_PAYLOAD', 'Invalid cursor update.', parsed.success ? parsed.data.documentId : undefined)
        return
      }
      const authUser = socket.data.authUser!
      socket.to(roomName(parsed.data.documentId)).emit('cursor:update', {
        documentId: parsed.data.documentId,
        clientId: parsed.data.clientId,
        cursor: parsed.data.cursor as CursorPosition | null,
        user: {
          userId: authUser.id,
          name: authUser.fullName,
          initials: initials(authUser.fullName),
          color: colorForUser(authUser.id),
        },
      })
    })

    socket.on('disconnect', () => {
      leaveCurrentDocument(socket)
    })
  })

  return io
}
