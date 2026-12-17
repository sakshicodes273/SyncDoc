import { describe, expect, it } from 'vitest'
import {
  deserializeDocumentJson,
  extractDocumentText,
  normalizeDocumentJson,
  serializeDocumentJson,
  validateDocumentJson,
  type DocumentNode,
} from './document-json'

describe('document JSON utilities', () => {
  it('validates and round-trips structured content', () => {
    const document: DocumentNode = {
      type: 'doc',
      content: [{
        type: 'paragraph',
        content: [{ type: 'text', text: 'Hello', marks: [{ type: 'bold' }] }],
      }],
    }
    expect(validateDocumentJson(document).valid).toBe(true)
    expect(deserializeDocumentJson(serializeDocumentJson(document)).valid).toBe(true)
  })

  it('extracts text without flattening node structure', () => {
    const document = normalizeDocumentJson({
      type: 'doc',
      content: [{
        type: 'paragraph',
        content: [{ type: 'text', text: 'Hello' }, { type: 'hardBreak' }, { type: 'text', text: 'world' }],
      }],
    })
    expect(extractDocumentText(document)).toBe('Hello\nworld')
    expect(document.content?.[0]?.content?.[0]?.type).toBe('text')
  })

  it('preserves existing IDs and repairs duplicates deterministically', () => {
    const first = normalizeDocumentJson({
      type: 'doc',
      content: [
        { type: 'paragraph', attrs: { id: 'kept-id' }, content: [{ type: 'text', text: 'A' }] },
        { type: 'paragraph', attrs: { id: 'kept-id' }, content: [{ type: 'text', text: 'B' }] },
      ],
    })
    const second = normalizeDocumentJson({
      type: 'doc',
      content: [
        { type: 'paragraph', attrs: { id: 'kept-id' }, content: [{ type: 'text', text: 'A' }] },
        { type: 'paragraph', attrs: { id: 'kept-id' }, content: [{ type: 'text', text: 'B' }] },
      ],
    })
    expect(first.content?.[0]?.attrs?.id).toBe('kept-id')
    expect(first.content?.[1]?.attrs?.id).not.toBe('kept-id')
    expect(second).toEqual(first)
  })

  it('handles malformed JSON safely', () => {
    expect(deserializeDocumentJson('{broken').valid).toBe(false)
    expect(normalizeDocumentJson({ type: 'paragraph' }).type).toBe('doc')
  })
})
