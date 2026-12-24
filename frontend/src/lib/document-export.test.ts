import { describe, expect, it } from 'vitest'
import { buildDocumentHtml } from './document-export'

describe('buildDocumentHtml', () => {
  it('escapes the title and retains editor markup in the exported document', () => {
    const result = buildDocumentHtml('<Roadmap & notes>', '<p><strong>Draft</strong></p>')

    expect(result).toContain('<title>&lt;Roadmap &amp; notes&gt;</title>')
    expect(result).toContain('<h1>&lt;Roadmap &amp; notes&gt;</h1>')
    expect(result).toContain('<p><strong>Draft</strong></p>')
  })
})
