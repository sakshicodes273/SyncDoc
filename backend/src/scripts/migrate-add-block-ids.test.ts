import { describe, expect, it } from 'vitest'
import { buildBlockIdMigrationPlan } from './migrate-add-block-ids.js'

describe('add block IDs migration', () => {
  it('plans nested missing IDs for documents and revisions', () => {
    const document = {
      type: 'doc',
      content: [{
        type: 'blockquote',
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'A' }] },
          { type: 'paragraph', attrs: { id: 'kept-id' }, content: [{ type: 'text', text: 'B' }] },
        ],
      }],
    }

    const plan = buildBlockIdMigrationPlan(
      [{ id: 'document-1', content: document }],
      [{ id: 'revision-1', content: document }],
    )

    expect(plan.changedRecords).toBe(2)
    expect(plan.missingBlockIds).toBeGreaterThanOrEqual(4)
    expect(plan.documents[0]?.content).not.toEqual(document)
    expect(plan.revisions[0]?.content).not.toEqual(document)
  })

  it('creates an empty plan when every block already has an ID', () => {
    const document = {
      type: 'doc',
      content: [{
        type: 'paragraph',
        attrs: { id: 'paragraph-1' },
        content: [{ type: 'text', text: 'Complete' }],
      }],
    }

    const plan = buildBlockIdMigrationPlan(
      [{ id: 'document-1', content: document }],
      [],
    )

    expect(plan.changedRecords).toBe(0)
    expect(plan.missingBlockIds).toBe(0)
    expect(plan.documents).toEqual([])
  })
})
