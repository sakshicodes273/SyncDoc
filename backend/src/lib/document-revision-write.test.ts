import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Types } from 'mongoose'

const mocks = vi.hoisted(() => ({
  documentFindOneAndUpdate: vi.fn(),
  revisionFindOneAndUpdate: vi.fn(),
  withTransaction: vi.fn(),
  endSession: vi.fn(),
}))

vi.mock('mongoose', () => ({
  default: {
    startSession: vi.fn(async () => ({
      withTransaction: mocks.withTransaction,
      endSession: mocks.endSession,
    })),
  },
}))

vi.mock('../models/Document.js', () => ({
  Document: { findOneAndUpdate: mocks.documentFindOneAndUpdate },
  DocumentRevision: { findOneAndUpdate: mocks.revisionFindOneAndUpdate },
}))

import { saveDocumentWithRevision } from './document-revision-write.js'
import { normalizeDocumentJson } from './document-json.js'

const documentId = { toString: () => 'document-id' } as unknown as Types.ObjectId
const workspaceId = { toString: () => 'workspace-id' } as unknown as Types.ObjectId
const updatedBy = { toString: () => 'user-id' } as unknown as Types.ObjectId

function input(reason: 'content-update' | 'restore' = 'content-update') {
  return {
    documentId,
    workspaceId,
    expectedRevision: 4,
    content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Saved' }] }] },
    title: 'Document',
    schemaVersion: 1,
    updatedBy,
    previousUpdatedBy: updatedBy,
    previousContent: { type: 'doc', content: [{ type: 'paragraph' }] },
    previousTitle: 'Document',
    changeSummary: reason === 'restore' ? 'Restored revision 2' : 'Document content updated',
    reason,
  }
}

describe('document revision writes', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.withTransaction.mockImplementation(async (callback: () => Promise<void>) => callback())
    mocks.documentFindOneAndUpdate.mockResolvedValue({
      id: 'document-id',
      revision: 5,
      content: input().content,
    })
    mocks.revisionFindOneAndUpdate.mockResolvedValue({ revision: 5 })
  })

  it('creates a snapshot only after the document update succeeds', async () => {
    await saveDocumentWithRevision(input())

    expect(mocks.documentFindOneAndUpdate).toHaveBeenCalledTimes(1)
    expect(mocks.revisionFindOneAndUpdate).toHaveBeenCalledTimes(1)
    expect(mocks.documentFindOneAndUpdate.mock.invocationCallOrder[0])
      .toBeLessThan(mocks.revisionFindOneAndUpdate.mock.invocationCallOrder[0]!)
  })

  it('uses a unique revision number and set-on-insert snapshot semantics', async () => {
    await saveDocumentWithRevision(input())

    const [filter, update, options] = mocks.revisionFindOneAndUpdate.mock.calls[0]!
    expect(filter).toEqual({ documentId, revision: 5 })
    expect(update.$setOnInsert.revision).toBe(5)
    expect(update.$setOnInsert.content).toEqual(normalizeDocumentJson(input().content))
    expect(options).toMatchObject({ upsert: true })
  })

  it('does not create a snapshot when the expected revision is stale', async () => {
    mocks.documentFindOneAndUpdate.mockResolvedValue(null)

    await expect(saveDocumentWithRevision(input())).resolves.toBeNull()
    expect(mocks.revisionFindOneAndUpdate).not.toHaveBeenCalled()
  })

  it('creates a new revision for restore without deleting older revisions', async () => {
    await saveDocumentWithRevision(input('restore'))

    expect(mocks.revisionFindOneAndUpdate.mock.calls[0]![1].$setOnInsert).toMatchObject({
      revision: 5,
      metadata: {
        reason: 'restore',
        changeSummary: 'Restored revision 2',
      },
    })
  })
})
