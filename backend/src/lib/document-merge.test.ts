import { describe, expect, it } from 'vitest'
import { detectDocumentConflicts } from './document-conflicts.js'
import { mergeDocumentJson } from './document-merge.js'

function paragraph(id: string, text: string, attrs: Record<string, unknown> = {}) {
  return {
    type: 'paragraph',
    attrs: { id, ...attrs },
    content: [{ type: 'text', text }],
  }
}

function document(...content: Record<string, unknown>[]) {
  return { type: 'doc', content }
}

describe('document conflict detection and merge', () => {
  it('automatically merges independent text and attribute changes', () => {
    const base = document(paragraph('p-1', 'Original', { align: 'left' }))
    const a = document(paragraph('p-1', 'User A', { align: 'left' }))
    const b = document(paragraph('p-1', 'Original', { align: 'right' }))

    const result = mergeDocumentJson(base, a, b)

    expect(result.conflicts).toHaveLength(0)
    expect(result.document).toEqual(document(
      paragraph('p-1', 'User A', { align: 'right' }),
    ))
    expect(result.independentChanges).toEqual(expect.arrayContaining([
      expect.objectContaining({ nodeId: 'p-1', field: 'text', source: 'userA' }),
      expect.objectContaining({ nodeId: 'p-1', field: 'attributes', source: 'userB' }),
    ]))
  })

  it('detects same-node text conflicts without silently applying either branch', () => {
    const base = document(paragraph('p-1', 'Original'))
    const a = document(paragraph('p-1', 'User A'))
    const b = document(paragraph('p-1', 'User B'))

    const result = mergeDocumentJson(base, a, b)

    expect(result.conflicts).toContainEqual(expect.objectContaining({
      nodeId: 'p-1',
      conflictType: 'text',
      resolutionStatus: 'unresolved',
    }))
    expect(result.hasUnresolvedConflicts).toBe(true)
    expect(result.document).toEqual(base)
  })

  it('detects attribute conflicts and preserves stable node IDs', () => {
    const base = document(paragraph('p-1', 'Same', { level: 1 }))
    const a = document(paragraph('p-1', 'Same', { level: 2 }))
    const b = document(paragraph('p-1', 'Same', { level: 3 }))

    const result = mergeDocumentJson(base, a, b)

    expect(result.conflicts).toContainEqual(expect.objectContaining({
      nodeId: 'p-1',
      conflictType: 'attribute',
      conflictingKeys: ['level'],
    }))
    expect(result.document).toEqual(base)
    expect((result.document.content as Record<string, unknown>[])[0]!.attrs)
      .toMatchObject({ id: 'p-1', level: 1 })
  })

  it('detects delete-update conflicts', () => {
    const base = document(paragraph('p-1', 'Original'))
    const a = document()
    const b = document(paragraph('p-1', 'Updated'))

    const result = mergeDocumentJson(base, a, b)

    expect(result.conflicts).toContainEqual(expect.objectContaining({
      nodeId: 'p-1',
      conflictType: 'delete-update',
    }))
    expect(result.document).toEqual(base)
  })

  it('handles nested nodes and merges independent nested changes', () => {
    const base = document({
      type: 'blockquote',
      attrs: { id: 'quote-1' },
      content: [paragraph('p-1', 'Original'), paragraph('p-2', 'Second')],
    })
    const a = document({
      type: 'blockquote',
      attrs: { id: 'quote-1' },
      content: [paragraph('p-1', 'User A'), paragraph('p-2', 'Second')],
    })
    const b = document({
      type: 'blockquote',
      attrs: { id: 'quote-1' },
      content: [paragraph('p-1', 'Original'), paragraph('p-2', 'User B')],
    })

    const result = mergeDocumentJson(base, a, b)

    expect(result.conflicts).toHaveLength(0)
    expect(result.document).toEqual(document({
      type: 'blockquote',
      attrs: { id: 'quote-1' },
      content: [paragraph('p-1', 'User A'), paragraph('p-2', 'User B')],
    }))
  })

  it('requires resolution before a conflict can be applied', () => {
    const base = document(paragraph('p-1', 'Original'))
    const a = document(paragraph('p-1', 'User A'))
    const b = document(paragraph('p-1', 'User B'))

    const unresolved = mergeDocumentJson(base, a, b)
    const resolved = mergeDocumentJson(base, a, b, [{
      conflictId: 'p-1:text',
      choice: 'manual',
      manualValue: 'Manual edit',
    }])

    expect(unresolved.hasUnresolvedConflicts).toBe(true)
    expect(resolved.hasUnresolvedConflicts).toBe(false)
    expect(resolved.document).toEqual(document(paragraph('p-1', 'Manual edit')))
  })

  it('detects conflicting moves and applies a selected move without duplicates', () => {
    const base = document({
      type: 'blockquote',
      attrs: { id: 'quote-1' },
      content: [paragraph('p-1', 'Move')],
    })
    const a = document({
      type: 'blockquote',
      attrs: { id: 'quote-2' },
      content: [paragraph('p-1', 'Move')],
    })
    const b = document({
      type: 'blockquote',
      attrs: { id: 'quote-3' },
      content: [paragraph('p-1', 'Move')],
    })

    const unresolved = mergeDocumentJson(base, a, b)
    const resolved = mergeDocumentJson(base, a, b, [{
      conflictId: 'p-1:move',
      choice: 'userA',
    }])

    expect(unresolved.conflicts).toContainEqual(expect.objectContaining({
      nodeId: 'p-1',
      conflictType: 'move',
    }))
    expect(resolved.hasUnresolvedConflicts).toBe(false)
    const ids = JSON.stringify(resolved.document).match(/"id":"p-1"/g) ?? []
    expect(ids).toHaveLength(1)
  })

  it('validates all three inputs', () => {
    expect(() => detectDocumentConflicts(
      { type: 'paragraph' },
      document(),
      document(),
    )).toThrow('valid ProseMirror JSON')
  })
})
