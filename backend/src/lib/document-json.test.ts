import { describe, expect, it } from 'vitest'
import { emptyDocumentJson, isDocumentJson } from './document-json.js'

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
})
