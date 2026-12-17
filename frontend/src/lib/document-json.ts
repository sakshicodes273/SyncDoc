export type SupportedDocumentNodeType =
  | 'doc'
  | 'paragraph'
  | 'heading'
  | 'text'
  | 'bulletList'
  | 'orderedList'
  | 'listItem'
  | 'blockquote'
  | 'codeBlock'
  | 'horizontalRule'
  | 'hardBreak'
  | 'table'
  | 'tableRow'
  | 'tableCell'
  | 'tableHeader'
  | 'image'

export interface DocumentMark {
  type: string
  attrs?: Record<string, unknown>
}

export interface DocumentNode extends Record<string, unknown> {
  type: SupportedDocumentNodeType
  attrs?: Record<string, unknown>
  marks?: DocumentMark[]
  text?: string
  content?: DocumentNode[]
}

export interface DocumentJsonResult {
  valid: boolean
  document: DocumentNode
  errors: string[]
}

const supportedTypes = new Set<SupportedDocumentNodeType>([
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

const blockTypes = new Set<SupportedDocumentNodeType>([
  'paragraph',
  'heading',
  'blockquote',
  'codeBlock',
  'bulletList',
  'orderedList',
  'listItem',
  'horizontalRule',
  'table',
  'tableRow',
  'tableCell',
  'tableHeader',
  'image',
])

export const emptyDocumentJson = (): DocumentNode => ({
  type: 'doc',
  content: [{ type: 'paragraph' }],
})

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function validateNode(value: unknown, path: string, errors: string[]): DocumentNode | null {
  if (!isRecord(value) || typeof value.type !== 'string') {
    errors.push(`${path}: node must be an object with a type.`)
    return null
  }
  if (!supportedTypes.has(value.type as SupportedDocumentNodeType)) {
    errors.push(`${path}: unsupported node type "${value.type}".`)
    return null
  }

  const type = value.type as SupportedDocumentNodeType
  const node: DocumentNode = { type }
  if (value.attrs !== undefined) {
    if (!isRecord(value.attrs)) {
      errors.push(`${path}.attrs: attributes must be an object.`)
    } else {
      node.attrs = value.attrs
    }
  }
  if (value.marks !== undefined) {
    if (!Array.isArray(value.marks)) {
      errors.push(`${path}.marks: marks must be an array.`)
    } else {
      node.marks = value.marks.flatMap((mark, index) => {
        if (!isRecord(mark) || typeof mark.type !== 'string') {
          errors.push(`${path}.marks[${index}]: mark must have a type.`)
          return []
        }
        return [{
          type: mark.type,
          ...(isRecord(mark.attrs) ? { attrs: mark.attrs } : {}),
        }]
      })
    }
  }
  if (value.text !== undefined) {
    if (typeof value.text !== 'string') {
      errors.push(`${path}.text: text must be a string.`)
    } else {
      node.text = value.text
    }
  }
  if (value.content !== undefined) {
    if (!Array.isArray(value.content)) {
      errors.push(`${path}.content: content must be an array.`)
    } else {
      node.content = value.content.flatMap((child, index) => {
        const parsed = validateNode(child, `${path}.content[${index}]`, errors)
        return parsed ? [parsed] : []
      })
    }
  }
  return node
}

export function validateDocumentJson(value: unknown): DocumentJsonResult {
  const errors: string[] = []
  const document = validateNode(value, 'document', errors)
  if (!document || document.type !== 'doc') {
    errors.push('document: root node must have type "doc".')
    return { valid: false, document: emptyDocumentJson(), errors }
  }
  return { valid: errors.length === 0, document, errors }
}

function hashString(value: string): string {
  let hash = 2166136261
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(36)
}

function stableNodeId(type: string, path: number[], content: string): string {
  return `sync-${type}-${hashString(`${type}|${path.join('.')}|${content}`)}`
}

function nodeSignature(node: DocumentNode): string {
  return JSON.stringify({
    type: node.type,
    attrs: node.attrs,
    text: node.text,
    content: node.content,
  })
}

export function normalizeDocumentJson(value: unknown): DocumentNode {
  const validation = validateDocumentJson(value)
  const document = validation.valid ? validation.document : emptyDocumentJson()
  const usedIds = new Set<string>()

  function visit(node: DocumentNode, path: number[]): void {
    if (blockTypes.has(node.type)) {
      const existingId = node.attrs?.id
      let id = typeof existingId === 'string' && existingId.length > 0 ? existingId : ''
      if (!id || usedIds.has(id)) {
        id = stableNodeId(node.type, path, nodeSignature(node))
        let suffix = 1
        while (usedIds.has(id)) {
          id = `${stableNodeId(node.type, path, nodeSignature(node))}-${suffix}`
          suffix += 1
        }
      }
      usedIds.add(id)
      node.attrs = { ...node.attrs, id }
    }
    node.content?.forEach((child, index) => visit(child, [...path, index]))
  }

  visit(document, [])
  return document
}

export function serializeDocumentJson(document: DocumentNode): string {
  return JSON.stringify(document)
}

export function deserializeDocumentJson(value: string): DocumentJsonResult {
  try {
    return validateDocumentJson(JSON.parse(value))
  } catch {
    return {
      valid: false,
      document: emptyDocumentJson(),
      errors: ['document: serialized JSON is malformed.'],
    }
  }
}

export function traverseDocument(
  document: DocumentNode,
  visitor: (node: DocumentNode, path: number[]) => void,
): void {
  function visit(node: DocumentNode, path: number[]): void {
    visitor(node, path)
    node.content?.forEach((child, index) => visit(child, [...path, index]))
  }
  visit(document, [])
}

export function extractDocumentText(document: DocumentNode): string {
  const parts: string[] = []
  traverseDocument(document, (node) => {
    if (node.type === 'text' && node.text) parts.push(node.text)
    if (node.type === 'hardBreak') parts.push('\n')
  })
  return parts.join('')
}
