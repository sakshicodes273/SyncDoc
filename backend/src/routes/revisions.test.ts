import express from 'express'
import request from 'supertest'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  findRevisions: vi.fn(),
  countRevisions: vi.fn(),
  findUsers: vi.fn(),
}))

vi.mock('../middleware/authenticate.js', () => ({
  authenticate: (_request: unknown, _response: unknown, next: () => void) => next(),
}))

vi.mock('../middleware/require-database.js', () => ({
  requireDatabase: (_request: unknown, _response: unknown, next: () => void) => next(),
}))

vi.mock('../middleware/require-document-permission.js', () => ({
  requireDocumentPermission: () => (
    _request: unknown,
    response: { locals: Record<string, unknown> },
    next: () => void,
  ) => {
    response.locals.document = { _id: { toString: () => 'document-id' } }
    next()
  },
}))

vi.mock('../models/Document.js', () => ({
  Document: {},
  DocumentRevision: {
    find: mocks.findRevisions,
    countDocuments: mocks.countRevisions,
  },
}))

vi.mock('../models/User.js', () => ({
  User: { find: mocks.findUsers },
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

describe('revision history API', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    const query = {
      sort: vi.fn().mockReturnThis(),
      skip: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      lean: vi.fn().mockResolvedValue([{
        _id: { toString: () => 'revision-id' },
        documentId: { toString: () => 'document-id' },
        workspaceId: { toString: () => 'workspace-id' },
        revision: 3,
        content: { type: 'doc', content: [{ type: 'paragraph' }] },
        schemaVersion: 1,
        updatedBy: { toString: () => 'user-id' },
        metadata: {
          title: 'Document',
          reason: 'content-update',
          changeSummary: 'Document content updated',
        },
        createdAt: new Date('2026-01-01T00:00:00Z'),
      }]),
    }
    mocks.findRevisions.mockReturnValue(query)
    mocks.countRevisions.mockResolvedValue(1)
    mocks.findUsers.mockReturnValue({
      select: vi.fn().mockResolvedValue([{ id: 'user-id', fullName: 'Test Editor' }]),
    })
  })

  it('returns paginated revision history with editor names', async () => {
    const response = await request(createApp())
      .get('/api/documents/document-id/revisions?page=1&limit=20')

    expect(response.status).toBe(200)
    expect(response.body.revisions).toHaveLength(1)
    expect(response.body.revisions[0]).toMatchObject({
      id: 'revision-id',
      revision: 3,
      editorName: 'Test Editor',
      changeSummary: 'Document content updated',
    })
    expect(response.body.pagination).toEqual({
      page: 1,
      limit: 20,
      total: 1,
      pageCount: 1,
    })
  })
})
