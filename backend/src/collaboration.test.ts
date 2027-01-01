import { createServer, type Server as HttpServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import jwt from 'jsonwebtoken'
import mongoose, { Types } from 'mongoose'
import { io as createClient, type Socket } from 'socket.io-client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as decoding from 'lib0/decoding'
import * as encoding from 'lib0/encoding'
import * as syncProtocol from 'y-protocols/sync'
import * as Y from 'yjs'
import { yXmlFragmentToProsemirrorJSON } from 'y-prosemirror'
import { env } from './config/env.js'
import { sessionCookieName } from './middleware/authenticate.js'
import { User } from './models/User.js'
import { Document } from './models/Document.js'
import { Workspace, type WorkspaceRole } from './models/Workspace.js'
import { saveDocumentWithRevision } from './lib/document-revision-write.js'
import { attachCollaborationServer } from './collaboration/socket-server.js'

vi.mock('./lib/document-revision-write.js', () => ({
  saveDocumentWithRevision: vi.fn(),
}))

const userA = '507f1f77bcf86cd799439011'
const userB = '507f1f77bcf86cd799439012'
const workspaceId = '507f1f77bcf86cd799439013'
const documentId = '507f1f77bcf86cd799439014'

interface TestDocument {
  _id: Types.ObjectId
  id: string
  workspaceId: Types.ObjectId
  title: string
  content: Record<string, unknown>
  schemaVersion: number
  revision: number
  updatedBy: Types.ObjectId
  createdAt: Date
  updatedAt: Date
}

let httpServer: HttpServer
let ioServer: ReturnType<typeof attachCollaborationServer>
let url: string
let clients: Socket[] = []
let role: WorkspaceRole = 'EDITOR'

function sessionCookie(userId: string): string {
  return `${sessionCookieName}=${jwt.sign(
    { av: 0 },
    env.JWT_SECRET,
    { subject: userId, expiresIn: '15m' },
  )}`
}

function mockUser(userId: string) {
  return {
    id: userId,
    fullName: userId === userA ? 'Jordan Davis' : 'Morgan Lee',
    email: userId === userA ? 'jordan@example.com' : 'morgan@example.com',
    authVersion: 0,
  }
}

function testDocument(revision = 1): TestDocument {
  return {
    _id: new Types.ObjectId(documentId),
    id: documentId,
    workspaceId: new Types.ObjectId(workspaceId),
    title: 'Collaborative notes',
    content: {
      type: 'doc',
      content: [{ type: 'paragraph', attrs: { id: 'paragraph-1' }, content: [{ type: 'text', text: 'Hello' }] }],
    },
    schemaVersion: 1,
    revision,
    updatedBy: new Types.ObjectId(userA),
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
  }
}

function workspace(roleForUserA: WorkspaceRole = role) {
  return {
    id: workspaceId,
    workspaceName: 'Product',
    ownerId: new Types.ObjectId(userA),
    members: [
      { userId: new Types.ObjectId(userA), role: roleForUserA, joinedAt: new Date() },
      { userId: new Types.ObjectId(userB), role: 'EDITOR', joinedAt: new Date() },
    ],
  }
}

async function connectClient(userId?: string): Promise<Socket> {
  const client = createClient(url, {
    autoConnect: false,
    transports: ['websocket'],
    reconnection: false,
    extraHeaders: userId ? { Cookie: sessionCookie(userId) } : undefined,
  })
  clients.push(client)
  await new Promise<void>((resolve, reject) => {
    client.once('connect', resolve)
    client.once('connect_error', reject)
    client.connect()
  })
  return client
}

function joinDocument(client: Socket, workspace = workspaceId, document = documentId) {
  return new Promise<{
    ok: boolean
    sync?: {
      documentId: string
      version: number
      revision: number
      updatedAt: string
      presence: Array<{ userId: string }>
    }
    error?: { code: string; message: string }
  }>((resolve) => {
    client.emit('document:join', { workspaceId: workspace, documentId: document }, resolve)
  })
}

function synchronizeDocument(client: Socket, documentId: string, ydoc: Y.Doc): Promise<void> {
  return new Promise((resolve, reject) => {
    let receivedStep1 = false
    let receivedStep2 = false
    const onSync = (payload: {
      documentId: string
      message: Uint8Array
    }) => {
      if (payload.documentId !== documentId) return
      try {
        const decoder = decoding.createDecoder(payload.message)
        const messageType = syncProtocol.readSyncMessage(
          decoder,
          encoding.createEncoder(),
          ydoc,
          'socket',
        )
        if (decoding.hasContent(decoder)) {
          throw new Error('Unexpected trailing data in Yjs sync message.')
        }
        if (messageType === syncProtocol.messageYjsSyncStep1) {
          const response = encoding.createEncoder()
          syncProtocol.writeSyncStep2(response, ydoc)
          client.emit('document:sync', {
            documentId,
            message: encoding.toUint8Array(response),
          })
          receivedStep1 = true
        } else if (messageType === syncProtocol.messageYjsSyncStep2) {
          receivedStep2 = true
        }
        if (receivedStep1 && receivedStep2) {
          client.off('document:sync', onSync)
          resolve()
        }
      } catch (error) {
        client.off('document:sync', onSync)
        reject(error)
      }
    }

    client.on('document:sync', onSync)
    const request = encoding.createEncoder()
    syncProtocol.writeSyncStep1(request, ydoc)
    client.emit('document:sync', {
      documentId,
      message: encoding.toUint8Array(request),
    })
  })
}

function waitForEvent<T>(client: Socket, event: string): Promise<T> {
  return new Promise((resolve) => client.once(event, resolve))
}

beforeEach(async () => {
  Reflect.set(mongoose.connection, 'readyState', 1)
  role = 'EDITOR'
  vi.spyOn(User, 'findById').mockImplementation((userId) => ({
    select: vi.fn().mockResolvedValue(mockUser(userId.toString())),
  }) as never)
  vi.spyOn(Document, 'findOne').mockResolvedValue(testDocument() as never)
  vi.spyOn(Document, 'findById').mockResolvedValue(testDocument() as never)
  vi.spyOn(Workspace, 'findOne').mockResolvedValue(workspace() as never)
  vi.mocked(saveDocumentWithRevision).mockResolvedValue({
    ...testDocument(2),
    updatedAt: new Date('2026-01-01T00:01:00Z'),
  } as never)

  httpServer = createServer()
  ioServer = attachCollaborationServer(httpServer)
  await new Promise<void>((resolve, reject) => {
    httpServer.once('error', reject)
    httpServer.listen(0, '127.0.0.1', resolve)
  })
  const address = httpServer.address() as AddressInfo
  url = `http://127.0.0.1:${address.port}`
})

afterEach(async () => {
  clients.forEach((client) => client.disconnect())
  clients = []
  await new Promise<void>((resolve) => ioServer.close(() => resolve()))
  vi.restoreAllMocks()
  Reflect.set(mongoose.connection, 'readyState', 0)
})

describe('Socket.IO collaboration', () => {
  it('rejects unauthenticated sockets', async () => {
    const client = createClient(url, {
      autoConnect: false,
      transports: ['websocket'],
      reconnection: false,
    })
    clients.push(client)
    const error = await new Promise<Error>((resolve) => {
      client.once('connect_error', resolve)
      client.connect()
    })
    expect(error.message).toMatch(/Authentication/)
  })

  it('allows authenticated users to join authorized documents', async () => {
    const client = await connectClient(userA)
    const response = await joinDocument(client)
    expect(response.ok).toBe(true)
    expect(response.sync?.documentId).toBe(documentId)
    expect(response.sync?.presence).toHaveLength(1)
    expect(response.sync).not.toHaveProperty('state')
  })

  it('seeds the Yjs document with saved ProseMirror content', async () => {
    const client = await connectClient(userA)
    const response = await joinDocument(client)
    expect(response.ok).toBe(true)

    const ydoc = new Y.Doc()
    await synchronizeDocument(client, documentId, ydoc)
    expect(yXmlFragmentToProsemirrorJSON(ydoc.getXmlFragment('default'))).toEqual(
      testDocument().content,
    )
    ydoc.destroy()
  })

  it('refreshes joined Yjs documents from the latest persisted revision', async () => {
    const client = await connectClient(userA)
    await joinDocument(client)
    const ydoc = new Y.Doc()
    await synchronizeDocument(client, documentId, ydoc)

    const restoredDocument = {
      ...testDocument(2),
      content: {
        type: 'doc',
        content: [{
          type: 'paragraph',
          attrs: { id: 'paragraph-restored' },
          content: [{ type: 'text', text: 'Restored revision' }],
        }],
      },
    }
    vi.mocked(Document.findOne).mockResolvedValue(restoredDocument as never)

    const refresh = waitForEvent<{ message: Uint8Array }>(client, 'document:sync')
    client.emit('document:refresh', { documentId })
    const payload = await refresh
    const decoder = decoding.createDecoder(payload.message)
    const messageType = syncProtocol.readSyncMessage(
      decoder,
      encoding.createEncoder(),
      ydoc,
      'socket',
    )

    expect(messageType).toBe(syncProtocol.messageYjsSyncStep2)
    expect(yXmlFragmentToProsemirrorJSON(ydoc.getXmlFragment('default'))).toEqual(
      restoredDocument.content,
    )
    ydoc.destroy()
  })

  it('creates independent Yjs documents for separately joined documents', async () => {
    const client = await connectClient(userA)
    const firstJoin = await joinDocument(client)
    const secondDocumentId = '507f1f77bcf86cd799439015'
    const secondDocument = {
      ...testDocument(),
      _id: new Types.ObjectId(secondDocumentId),
      id: secondDocumentId,
      content: {
        type: 'doc',
        content: [{
          type: 'paragraph',
          attrs: { id: 'paragraph-2' },
          content: [{ type: 'text', text: 'Different document' }],
        }],
      },
    }
    vi.mocked(Document.findOne).mockResolvedValue(secondDocument as never)
    const firstYdoc = new Y.Doc()
    await synchronizeDocument(client, documentId, firstYdoc)
    const secondJoin = await joinDocument(client, workspaceId, secondDocumentId)
    const secondYdoc = new Y.Doc()
    await synchronizeDocument(client, secondDocumentId, secondYdoc)

    expect(firstJoin.ok).toBe(true)
    expect(secondJoin.ok).toBe(true)
    expect(yXmlFragmentToProsemirrorJSON(firstYdoc.getXmlFragment('default'))).not.toEqual(
      yXmlFragmentToProsemirrorJSON(secondYdoc.getXmlFragment('default')),
    )
    expect(yXmlFragmentToProsemirrorJSON(secondYdoc.getXmlFragment('default'))).toEqual(
      secondDocument.content,
    )
    firstYdoc.destroy()
    secondYdoc.destroy()
  })

  it('rejects unauthorized document room joins', async () => {
    vi.spyOn(Workspace, 'findOne').mockResolvedValue(null as never)
    const client = await connectClient(userA)
    const response = await joinDocument(client)
    expect(response.ok).toBe(false)
    expect(response.error?.code).toBe('FORBIDDEN')
  })

  it('synchronizes changes across multiple users', async () => {
    const first = await connectClient(userA)
    const second = await connectClient(userB)
    const firstJoin = await joinDocument(first)
    const secondJoin = await joinDocument(second)
    expect(firstJoin.ok).toBe(true)
    expect(secondJoin.ok).toBe(true)
    const firstYdoc = new Y.Doc()
    await synchronizeDocument(first, documentId, firstYdoc)
    const secondYdoc = new Y.Doc()
    await synchronizeDocument(second, documentId, secondYdoc)

    const changed = waitForEvent<{ update: Uint8Array; version: number }>(second, 'document:update')
    const collaborationError = waitForEvent<{ code: string; message: string }>(second, 'collaboration:error')
    const replacement = new Y.Doc()
    const fragment = replacement.getXmlFragment('default')
    const paragraph = new Y.XmlElement('paragraph')
    const text = new Y.XmlText()
    text.insert(0, 'Collaborative edit')
    paragraph.insert(0, [text])
    fragment.insert(0, [paragraph])
    const update = Y.encodeStateAsUpdate(replacement)
    first.emit('document:update', {
      documentId,
      update,
    })

    const payload = await Promise.race([
      changed,
      collaborationError.then((error) => {
        throw new Error(`${error.code}: ${error.message}`)
      }),
    ])
    expect(payload.version).toBe(1)
    expect(payload.update.length).toBeGreaterThan(0)
    replacement.destroy()
    firstYdoc.destroy()
    secondYdoc.destroy()
  })

  it('broadcasts presence and cursor updates', async () => {
    const first = await connectClient(userA)
    const second = await connectClient(userB)
    await joinDocument(first)
    await joinDocument(second)

    const presence = waitForEvent<{ presence: Array<{ userId: string; status: string }> }>(second, 'presence:update')
    first.emit('presence:update', { documentId, status: 'editing' })
    const presencePayload = await presence
    expect(presencePayload.presence).toHaveLength(2)
    expect(presencePayload.presence.find((entry) => entry.userId === userA)?.status).toBe('editing')

    const cursor = waitForEvent<{ clientId: number; user: { name: string } }>(second, 'cursor:update')
    first.emit('cursor:update', {
      documentId,
      clientId: 123,
      cursor: {
        anchor: { tname: 'default', assoc: 0 },
        head: { tname: 'default', assoc: 0 },
      },
    })
    const cursorPayload = await cursor
    expect(cursorPayload.clientId).toBe(123)
    expect(cursorPayload.user.name).toBe('Jordan Davis')
  })

  it('cleans up presence on disconnection and supports multiple tabs', async () => {
    const first = await connectClient(userA)
    const second = await connectClient(userA)
    await joinDocument(first)
    await joinDocument(second)

    const firstPresence = await joinDocument(first)
    expect(firstPresence.sync?.presence).toHaveLength(2)
    expect(firstPresence.sync?.presence.every((entry) => entry.userId === userA)).toBe(true)

    const cleanup = waitForEvent<{ presence: Array<{ userId: string }> }>(second, 'presence:update')
    first.disconnect()
    const payload = await cleanup
    expect(payload.presence).toHaveLength(1)
  })

  it('enforces editor permissions and supports reconnection state sync', async () => {
    role = 'VIEWER'
    vi.spyOn(Workspace, 'findOne').mockResolvedValue(workspace('VIEWER') as never)
    const viewer = await connectClient(userA)
    const join = await joinDocument(viewer)
    expect(join.ok).toBe(true)

    const error = waitForEvent<{ code: string }>(viewer, 'collaboration:error')
    viewer.emit('document:update', {
      documentId,
      update: Uint8Array.of(0),
    })
    expect((await error).code).toBe('FORBIDDEN')

    const reconnect = createClient(url, {
      extraHeaders: { Cookie: sessionCookie(userA) },
      transports: ['websocket'],
      reconnection: true,
    })
    clients.push(reconnect)
    await new Promise<void>((resolve) => {
      reconnect.once('connect', resolve)
      reconnect.connect()
    })
    const response = await joinDocument(reconnect)
    expect(response.ok).toBe(true)
    const reconnectedYdoc = new Y.Doc()
    await synchronizeDocument(reconnect, documentId, reconnectedYdoc)
    expect(yXmlFragmentToProsemirrorJSON(reconnectedYdoc.getXmlFragment('default'))).toEqual(
      testDocument().content,
    )
    reconnectedYdoc.destroy()
  })

  it('persists collaborative edits through revision history writes', async () => {
    const client = await connectClient(userA)
    await joinDocument(client)
    const ydoc = new Y.Doc()
    await synchronizeDocument(client, documentId, ydoc)
    const fragment = ydoc.getXmlFragment('default')
    fragment.delete(0, fragment.length)
    const paragraph = new Y.XmlElement('paragraph')
    const text = new Y.XmlText()
    text.insert(0, 'Persisted collaborative edit')
    paragraph.insert(0, [text])
    fragment.insert(0, [paragraph])
    const update = Y.encodeStateAsUpdate(ydoc)
    const persisted = waitForEvent<{ revision: number }>(client, 'document:persisted')
    client.emit('document:update', {
      documentId,
      update,
    })

    expect((await persisted).revision).toBe(2)
    expect(saveDocumentWithRevision).toHaveBeenCalled()
    ydoc.destroy()
  })
})
