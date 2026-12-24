import { Types } from 'mongoose'
import { describe, expect, it } from 'vitest'
import { Document } from './Document.js'

describe('Document model AST validation', () => {
  it('rejects invalid AST content before saving', async () => {
    const document = new Document({
      workspaceId: new Types.ObjectId(),
      title: 'Invalid document',
      content: { type: 'doc', content: [{ type: 'unsupported' }] },
      updatedBy: new Types.ObjectId(),
    })

    await expect(document.save()).rejects.toThrow('Invalid ProseMirror document JSON.')
  })
})
