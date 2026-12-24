import { Types } from 'mongoose'
import { describe, expect, it } from 'vitest'
import { Document, DocumentRevision } from './Document.js'

const invalidContent = { type: 'doc', content: [{ type: 'unsupported' }] }

describe('Document model AST validation', () => {
  it('rejects invalid AST content before saving', async () => {
    const document = new Document({
      workspaceId: new Types.ObjectId(),
      title: 'Invalid document',
      content: invalidContent,
      updatedBy: new Types.ObjectId(),
    })

    await expect(document.save()).rejects.toThrow('Invalid ProseMirror document JSON.')
  })

  it('rejects invalid AST content in findOneAndUpdate', async () => {
    await expect(Document.findOneAndUpdate(
      { _id: new Types.ObjectId() },
      { $set: { content: invalidContent } },
    ).exec()).rejects.toThrow('Invalid ProseMirror document JSON.')
  })

  it('rejects partial AST updates that cannot be validated as a complete tree', async () => {
    await expect(Document.updateOne(
      { _id: new Types.ObjectId() },
      { $set: { 'content.content': [] } },
    ).exec()).rejects.toThrow('Invalid ProseMirror document JSON.')
  })

  it('validates revision snapshots written with findOneAndUpdate', async () => {
    await expect(DocumentRevision.findOneAndUpdate(
      { documentId: new Types.ObjectId(), revision: 2 },
      { $setOnInsert: { content: invalidContent } },
      { upsert: true },
    ).exec()).rejects.toThrow('Invalid ProseMirror document JSON.')
  })

  it('validates bulk document writes', async () => {
    await expect(Document.bulkWrite([{
      updateOne: {
        filter: { _id: new Types.ObjectId() },
        update: { $set: { content: invalidContent } },
      },
    }])).rejects.toThrow('Invalid ProseMirror document JSON.')
  })

  it('rejects invalid AST content in insertMany', async () => {
    await expect(Document.insertMany([{
      workspaceId: new Types.ObjectId(),
      title: 'Invalid document',
      content: invalidContent,
      updatedBy: new Types.ObjectId(),
    }])).rejects.toThrow('Invalid ProseMirror document JSON.')
  })
})
