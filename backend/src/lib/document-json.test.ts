import { describe, expect, it } from 'vitest'
import { emptyDocumentJson, isDocumentJson, normalizeDocumentJson, validateAst } from './document-json.js'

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
})
