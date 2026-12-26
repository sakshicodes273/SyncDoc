import { describe, expect, it } from 'vitest'
import {
  countMissingBlockIds,
  emptyDocumentJson,
  isDocumentJson,
  normalizeDocumentJson,
  traceBlockRelationships,
  validateAst,
} from './document-json.js'

describe('backend document JSON validation', () => {
  it('accepts structured ProseMirror JSON', () => {
    expect(isDocumentJson({
      type: 'doc',
      content: [{
        type: 'paragraph',
        content: [{ type: 'text', text: 'Hello', marks: [{ type: 'bold' }] }],
      }],
    })).toBe(true)
  })

  it('rejects unsupported and malformed structures', () => {
    expect(isDocumentJson({ type: 'paragraph' })).toBe(false)
    expect(isDocumentJson({ type: 'doc', content: [{ type: 'unknown' }] })).toBe(false)
    expect(isDocumentJson({ type: 'doc', content: 'not-an-array' })).toBe(false)
  })

  it('creates a valid empty document', () => {
    expect(isDocumentJson(emptyDocumentJson())).toBe(true)
  })

  it('validates nested AST nodes recursively', () => {
    expect(validateAst({
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'unsupported' }] }],
    })).toBe(false)
  })

  it('repairs missing and duplicate block IDs deterministically', () => {
    const document = {
      type: 'doc',
      content: [
        { type: 'paragraph', attrs: { id: 'copied-id' }, content: [{ type: 'text', text: 'Pasted' }] },
        { type: 'paragraph', attrs: { id: 'copied-id' }, content: [{ type: 'text', text: 'Pasted' }] },
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Heading' }] },
      ],
    }

    const first = normalizeDocumentJson(document)
    const second = normalizeDocumentJson(document)
    const content = first.content as Record<string, unknown>[]
    const ids = content.map((node) => (node.attrs as Record<string, unknown>).id)

    expect(second).toEqual(first)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.every((id) => typeof id === 'string' && id.length > 0)).toBe(true)
  })

  it('counts missing block IDs recursively', () => {
    const document = {
      type: 'doc',
      content: [{
        type: 'blockquote',
        attrs: { id: 'quote-1' },
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'Missing' }] },
          { type: 'bulletList', attrs: { id: 'list-1' }, content: [{
            type: 'listItem',
            attrs: { id: 'item-1' },
            content: [{ type: 'paragraph', attrs: { id: 'nested-1' } }],
          }] },
        ],
      }],
    }

    expect(countMissingBlockIds(document)).toBe(1)
  })

  it('traces parent, child, and sibling order relationships recursively', () => {
    const document = normalizeDocumentJson({
      type: 'doc',
      content: [{
        type: 'blockquote',
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'Child one' }] },
          { type: 'bulletList', content: [{
            type: 'listItem',
            content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Nested child' }] }],
          }] },
        ],
      }],
    })

    const relationships = traceBlockRelationships(document)
    const blockquote = relationships.find((entry) => entry.type === 'blockquote')!
    const paragraph = relationships.find((entry) =>
      entry.type === 'paragraph' && entry.path.join('.') === '0.0')!
    const bulletList = relationships.find((entry) => entry.type === 'bulletList')!
    const listItem = relationships.find((entry) => entry.type === 'listItem')!
    const nestedParagraph = relationships.find((entry) =>
      entry.type === 'paragraph' && entry.path.join('.') === '0.1.0.0')

    expect(blockquote.parentId).toBeUndefined()
    expect(blockquote.order).toBe(0)
    expect(blockquote.childIds).toHaveLength(2)
    expect(paragraph.parentId).toBe(blockquote.nodeId)
    expect(paragraph.order).toBe(0)
    expect(bulletList.parentId).toBe(blockquote.nodeId)
    expect(bulletList.order).toBe(1)
    expect(listItem.parentId).toBe(bulletList.nodeId)
    expect(nestedParagraph?.parentId).toBe(listItem.nodeId)
  })
})
