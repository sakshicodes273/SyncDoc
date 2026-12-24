const supportedTypes = new Set([
  'doc',
  'paragraph',
  'heading',
  'text',
  'bulletList',
  'orderedList',
  'listItem',
  'blockquote',
  'codeBlock',
  'horizontalRule',
  'hardBreak',
  'table',
  'tableRow',
  'tableCell',
  'tableHeader',
  'image',
])

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function validateAst(value: unknown): boolean {
  if (!isRecord(value) || value.type !== 'doc') return false

  function visit(node: unknown, depth: number): boolean {
    if (depth > 100 || !isRecord(node) || typeof node.type !== 'string') return false
    if (!supportedTypes.has(node.type)) return false
    if (node.attrs !== undefined && !isRecord(node.attrs)) return false
    if (node.marks !== undefined) {
      if (!Array.isArray(node.marks)) return false
      if (!node.marks.every((mark) => isRecord(mark) && typeof mark.type === 'string')) return false
    }
    if (node.text !== undefined && typeof node.text !== 'string') return false
    if (node.content !== undefined) {
      if (!Array.isArray(node.content)) return false
      if (!node.content.every((child) => visit(child, depth + 1))) return false
    }
    return true
  }

  return visit(value, 0)
}

export function isDocumentJson(value: unknown): boolean {
  return validateAst(value)
}

export function emptyDocumentJson(): Record<string, unknown> {
  return { type: 'doc', content: [{ type: 'paragraph' }] }
}
