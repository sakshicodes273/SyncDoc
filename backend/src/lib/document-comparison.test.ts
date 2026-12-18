import { describe, expect, it } from 'vitest'
import { compareDocumentJson } from './document-comparison.js'

function paragraph(id: string, text: string, level = 1) {
  return {
    type: 'paragraph',
    attrs: { id, level },
    content: [{ type: 'text', text }],
  }
}

describe('document comparison', () => {
  it('validates both ProseMirror documents', () => {
    expect(() => compareDocumentJson({ type: 'paragraph' }, { type: 'doc' })).toThrow(
      'Both documents must be valid',
    )
  })

  it('compares nested nodes with stable IDs', () => {
    const oldDocument = {
      type: 'doc',
      content: [{
        type: 'blockquote',
        attrs: { id: 'quote-1' },
        content: [paragraph('p-1', 'Old text')],
      }],
    }
    const newDocument = {
      type: 'doc',
      content: [{
        type: 'blockquote',
        attrs: { id: 'quote-1' },
        content: [paragraph('p-1', 'New text')],
      }],
    }

    const result = compareDocumentJson(oldDocument, newDocument)

    expect(result.changes).toContainEqual(expect.objectContaining({
      changeType: 'modified',
      nodeId: 'p-1',
      field: 'text',
      oldValue: 'Old text',
      newValue: 'New text',
    }))
    expect(result.changes.some((change) => change.changeType === 'deleted')).toBe(false)
    expect(result.changes.some((change) => change.changeType === 'inserted')).toBe(false)
  })

  it('detects inserted, deleted and attribute-modified nodes', () => {
    const oldDocument = {
      type: 'doc',
      content: [paragraph('p-1', 'Same', 1), paragraph('p-2', 'Delete')],
    }
    const newDocument = {
      type: 'doc',
      content: [paragraph('p-1', 'Same', 2), paragraph('p-3', 'Added')],
    }

    const result = compareDocumentJson(oldDocument, newDocument)

    expect(result.changes).toContainEqual(expect.objectContaining({
      changeType: 'deleted',
      nodeId: 'p-2',
    }))
    expect(result.changes).toContainEqual(expect.objectContaining({
      changeType: 'inserted',
      nodeId: 'p-3',
    }))
    expect(result.changes).toContainEqual(expect.objectContaining({
      changeType: 'modified',
      nodeId: 'p-1',
      field: 'attrs',
    }))
  })

  it('reports moved nodes when stable parent identity changes', () => {
    const oldDocument = {
      type: 'doc',
      content: [{
        type: 'blockquote',
        attrs: { id: 'old-parent' },
        content: [paragraph('p-1', 'Move')],
      }],
    }
    const newDocument = {
      type: 'doc',
      content: [{
        type: 'blockquote',
        attrs: { id: 'new-parent' },
        content: [paragraph('p-1', 'Move')],
      }],
    }

    const result = compareDocumentJson(oldDocument, newDocument)
    expect(result.changes).toContainEqual(expect.objectContaining({
      changeType: 'moved',
      nodeId: 'p-1',
      oldParentId: 'old-parent',
      newParentId: 'new-parent',
    }))
  })

  it('reports ambiguous structural matches instead of guessing', () => {
    const oldDocument = {
      type: 'doc',
      content: [paragraph('p-1', 'Same'), paragraph('p-1', 'Same')],
    }
    const newDocument = {
      type: 'doc',
      content: [paragraph('p-1', 'Same'), paragraph('p-1', 'Same')],
    }

    const result = compareDocumentJson(oldDocument, newDocument)
    expect(result.ambiguousMatches).toBeGreaterThan(0)
    expect(result.changes.some((change) => change.changeType === 'ambiguous')).toBe(true)
  })
})
