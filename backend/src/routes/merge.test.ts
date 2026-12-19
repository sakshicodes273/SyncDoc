import express from 'express'
import request from 'supertest'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  permissionMode: 'allow' as 'allow' | 'deny',
  findRevisions: vi.fn(),
  findRevision: vi.fn(),
  saveDocumentWithRevision: vi.fn(),
}))

vi.mock('../middleware/authenticate.js', () => ({
  authenticate: (request: { authUser?: unknown }, _response: unknown, next: () => void) => {
    request.authUser = { id: 'aaaaaaaaaaaaaaaaaaaaaaaa', fullName: 'Merge Editor' }
    next()
  },
}))

vi.mock('../middleware/require-database.js', () => ({
  requireDatabase: (_request: unknown, _response: unknown, next: () => void) => next(),
}))

vi.mock('../middleware/require-document-permission.js', () => ({
  requireDocumentPermission: () => (
    _request: unknown,
    response: { locals: Record<string, unknown>; status: (status: number) => { json: (body: unknown) => void } },
    next: () => void,
  ) => {
    if (mocks.permissionMode === 'deny') {
      response.status(403).json({ error: { message: 'Forbidden.' } })
      return
    }
    response.locals.document = {
      _id: { toString: () => 'bbbbbbbbbbbbbbbbbbbbbbbb' },
      workspaceId: { toString: () => 'cccccccccccccccccccccccc' },
      id: 'bbbbbbbbbbbbbbbbbbbbbbbb',
      title: 'Merge document',
      content: { type: 'doc', content: [{ type: 'paragraph' }] },
      schemaVersion: 1,
      revision: 4,
      updatedBy: { toString: () => 'aaaaaaaaaaaaaaaaaaaaaaaa' },
      createdAt: new Date('2026-01-01T00:00:00Z'),
      updatedAt: new Date('2026-01-01T00:00:00Z'),
    }
    next()
  },
}))

vi.mock('../models/Document.js', () => ({
  Document: {},
  DocumentRevision: {
    find: mocks.findRevisions,
    findOne: mocks.findRevision,
  },
}))

vi.mock('../models/User.js', () => ({
  User: {},
}))

vi.mock('../lib/document-revision-write.js', () => ({
  saveDocumentWithRevision: mocks.saveDocumentWithRevision,
}))

import { errorHandler } from '../middleware/error-handler.js'
import { revisionsRouter } from './revisions.js'

function createApp() {
  const app = express()
  app.use(express.json())
  app.use('/api/documents', revisionsRouter)
  app.use(errorHandler)
  return app
}

const baseRevisionId = '100000000000000000000001'
const userARevisionId = '100000000000000000000002'
const userBRevisionId = '100000000000000000000003'

function revision(id: string, content: Record<string, unknown>, updatedBy: string) {
  return {
    _id: { toString: () => id },
    documentId: { toString: () => 'bbbbbbbbbbbbbbbbbbbbbbbb' },
    workspaceId: { toString: () => 'cccccccccccccccccccccccc' },
    revision: 1,
    content,
    schemaVersion: 1,
    updatedBy: { toString: () => updatedBy },
    metadata: { title: 'Merge document', reason: 'content-update' },
    createdAt: new Date('2026-01-01T00:00:00Z'),
  }
}

describe('merge APIs', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.permissionMode = 'allow'
    const base = revision(baseRevisionId, {
      type: 'doc',
      content: [{ type: 'paragraph', attrs: { id: 'p-1' }, content: [{ type: 'text', text: 'Original' }] }],
    }, 'dddddddddddddddddddddddd')
    const userA = revision(userARevisionId, {
      type: 'doc',
      content: [{ type: 'paragraph', attrs: { id: 'p-1' }, content: [{ type: 'text', text: 'User A' }] }],
    }, 'eeeeeeeeeeeeeeeeeeeeeeee')
    const userB = revision(userBRevisionId, {
      type: 'doc',
      content: [{ type: 'paragraph', attrs: { id: 'p-1' }, content: [{ type: 'text', text: 'Original' }] }],
    }, 'ffffffffffffffffffffffff')
    mocks.findRevisions.mockReturnValue({
      lean: vi.fn().mockResolvedValue([base, userA, userB]),
    })
    mocks.findRevision.mockReturnValue({
      lean: vi.fn().mockResolvedValue(null),
    })
    mocks.saveDocumentWithRevision.mockResolvedValue({
      id: 'bbbbbbbbbbbbbbbbbbbbbbbb',
      workspaceId: { toString: () => 'cccccccccccccccccccccccc' },
      title: 'Merge document',
      content: userA.content,
      schemaVersion: 1,
      revision: 5,
      updatedBy: { toString: () => 'aaaaaaaaaaaaaaaaaaaaaaaa' },
      createdAt: new Date('2026-01-01T00:00:00Z'),
      updatedAt: new Date('2026-01-02T00:00:00Z'),
    })
  })

  it('creates a new immutable revision for a resolved merge', async () => {
    const response = await request(createApp())
      .post('/api/documents/bbbbbbbbbbbbbbbbbbbbbbbb/merge/resolve')
      .send({
        baseRevisionId,
        userARevisionId,
        userBRevisionId,
        expectedRevision: 4,
        resolutions: [],
      })

    expect(response.status).toBe(200)
    expect(response.body.document.revision).toBe(5)
    expect(mocks.saveDocumentWithRevision).toHaveBeenCalledWith(expect.objectContaining({
      expectedRevision: 4,
      reason: 'merge',
      mergeMetadata: expect.objectContaining({
        baseRevisionId: expect.any(Object),
        sourceRevisionIds: expect.any(Array),
      }),
    }))
  })

  it('rejects stale merge requests', async () => {
    const response = await request(createApp())
      .post('/api/documents/bbbbbbbbbbbbbbbbbbbbbbbb/merge/resolve')
      .send({
        baseRevisionId,
        userARevisionId,
        userBRevisionId,
        expectedRevision: 3,
        resolutions: [],
      })

    expect(response.status).toBe(409)
    expect(response.body.error.currentRevision).toBe(4)
    expect(mocks.saveDocumentWithRevision).not.toHaveBeenCalled()
  })

  it('blocks unauthorized users from merging', async () => {
    mocks.permissionMode = 'deny'

    const response = await request(createApp())
      .post('/api/documents/bbbbbbbbbbbbbbbbbbbbbbbb/merge/resolve')
      .send({
        baseRevisionId,
        userARevisionId,
        userBRevisionId,
        expectedRevision: 4,
        resolutions: [],
      })

    expect(response.status).toBe(403)
    expect(mocks.saveDocumentWithRevision).not.toHaveBeenCalled()
  })
})
