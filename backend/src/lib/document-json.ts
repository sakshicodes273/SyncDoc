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

const blockTypes = new Set([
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const invalidAstMessage = 'Invalid ProseMirror document JSON.'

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

function validateAstUpdatePath(path: string, value: unknown): void {
  if (path === 'content') {
    if (!validateAst(value)) throw new Error(invalidAstMessage)
    return
  }
  if (path.startsWith('content.')) throw new Error(invalidAstMessage)
}

export function validateAstUpdate(update: unknown): void {
  if (Array.isArray(update)) throw new Error(invalidAstMessage)
  if (!isRecord(update)) return

  for (const [operator, values] of Object.entries(update)) {
    if (!operator.startsWith('$')) {
      validateAstUpdatePath(operator, values)
      continue
    }
    if (!isRecord(values)) {
      continue
    }

    for (const [path, value] of Object.entries(values)) {
      validateAstUpdatePath(path, value)
      if (operator === '$rename' && typeof value === 'string') {
        validateAstUpdatePath(value, undefined)
      }
    }
  }
}

export function validateAstDocuments(documents: unknown): void {
  const entries = Array.isArray(documents) ? documents : [documents]
  for (const entry of entries) {
    if (!isRecord(entry) || !validateAst(entry.content)) {
      throw new Error(invalidAstMessage)
    }
  }
}

export function validateAstBulkOperations(operations: unknown): void {
  if (!Array.isArray(operations)) throw new Error(invalidAstMessage)

  for (const operation of operations) {
    if (!isRecord(operation)) throw new Error(invalidAstMessage)
    if (isRecord(operation.insertOne)) {
      validateAstDocuments(operation.insertOne.document)
    } else if (isRecord(operation.replaceOne)) {
      validateAstDocuments(operation.replaceOne.replacement)
    } else if (isRecord(operation.updateOne)) {
      validateAstUpdate(operation.updateOne.update)
    } else if (isRecord(operation.updateMany)) {
      validateAstUpdate(operation.updateMany.update)
    }
  }
}

export function isDocumentJson(value: unknown): boolean {
  return validateAst(value)
}

export function emptyDocumentJson(): Record<string, unknown> {
  return { type: 'doc', content: [{ type: 'paragraph' }] }
}

function hashString(value: string): string {
  let hash = 2166136261
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(36)
}

function nodeSignature(node: Record<string, unknown>): string {
  const attrs = isRecord(node.attrs)
    ? Object.fromEntries(Object.entries(node.attrs).filter(([key]) => key !== 'id'))
    : undefined
  return JSON.stringify({
    type: node.type,
    attrs,
    text: node.text,
    marks: node.marks,
  })
}

export function normalizeDocumentJson(value: unknown): Record<string, unknown> {
  if (!isDocumentJson(value)) return emptyDocumentJson()

  const document = JSON.parse(JSON.stringify(value)) as Record<string, unknown>
  const usedIds = new Set<string>()

  function visit(node: Record<string, unknown>, path: number[]): void {
    if (blockTypes.has(String(node.type))) {
      const attrs = isRecord(node.attrs) ? node.attrs : {}
      const existingId = typeof attrs.id === 'string' ? attrs.id : ''
      let id = existingId
      if (!id || usedIds.has(id)) {
        const baseId = `sync-${String(node.type)}-${hashString(`${String(node.type)}|${path.join('.')}|${nodeSignature(node)}`)}`
        id = baseId
        let suffix = 1
        while (usedIds.has(id)) {
          id = `${baseId}-${suffix}`
          suffix += 1
        }
      }
      usedIds.add(id)
      node.attrs = { ...attrs, id }
    }

    if (Array.isArray(node.content)) {
      node.content.forEach((child, index) => {
        if (isRecord(child)) visit(child, [...path, index])
      })
    }
  }

  visit(document, [])
  return document
}

export function countMissingBlockIds(value: unknown): number {
  if (!isDocumentJson(value)) return 0

  let count = 0
  function visit(node: Record<string, unknown>): void {
    if (blockTypes.has(String(node.type))) {
      const attrs = isRecord(node.attrs) ? node.attrs : {}
      if (typeof attrs.id !== 'string' || attrs.id.length === 0) count += 1
    }
    if (Array.isArray(node.content)) {
      node.content.forEach((child) => {
        if (isRecord(child)) visit(child)
      })
    }
  }

  if (isRecord(value)) visit(value)
  return count
}

export interface BlockRelationship {
  nodeId: string
  parentId?: string
  childIds: string[]
  order: number
  path: number[]
  type: string
}

export function traceBlockRelationships(value: unknown): BlockRelationship[] {
  if (!isDocumentJson(value)) return []

  const relationships: BlockRelationship[] = []

  function visit(
    node: Record<string, unknown>,
    path: number[],
    parentId?: string,
  ): void {
    if (!blockTypes.has(String(node.type))) {
      if (Array.isArray(node.content)) {
        node.content.forEach((child, index) => {
          if (isRecord(child)) visit(child, [...path, index], parentId)
        })
      }
      return
    }

    const attrs = isRecord(node.attrs) ? node.attrs : {}
    const nodeId = typeof attrs.id === 'string' && attrs.id.length > 0
      ? attrs.id
      : undefined
    if (!nodeId) return

    const childIds: string[] = []
    const content = Array.isArray(node.content) ? node.content : []
    content.forEach((child) => {
      if (!isRecord(child) || !blockTypes.has(String(child.type))) return
      const childAttrs = isRecord(child.attrs) ? child.attrs : {}
      if (typeof childAttrs.id === 'string' && childAttrs.id.length > 0) {
        childIds.push(childAttrs.id)
      }
    })

    relationships.push({
      nodeId,
      ...(parentId ? { parentId } : {}),
      childIds,
      order: path.at(-1) ?? 0,
      path,
      type: String(node.type),
    })

    content.forEach((child, index) => {
      if (isRecord(child)) visit(child, [...path, index], nodeId)
    })
  }

  if (isRecord(value) && Array.isArray(value.content)) {
    value.content.forEach((child, index) => {
      if (isRecord(child)) visit(child, [index])
    })
  }

  return relationships
}
