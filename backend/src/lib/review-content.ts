import type { Types } from 'mongoose'

export function plainText(value: string): string {
  return value
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim()
}

export function uniqueObjectIds(values: Types.ObjectId[]): Types.ObjectId[] {
  const unique = new Map<string, Types.ObjectId>()
  values.forEach((value) => unique.set(value.toString(), value))
  return Array.from(unique.values())
}

export function replaceNodeText(
  document: Record<string, unknown>,
  nodeId: string,
  originalText: string,
  proposedText: string,
): Record<string, unknown> | null {
  let found = false
  let matchesOriginal = false

  function visit(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(visit)
    if (!value || typeof value !== 'object') return value
    const node = value as Record<string, unknown>
    if (node.attrs && typeof node.attrs === 'object'
      && (node.attrs as Record<string, unknown>).id === nodeId) {
      found = true
      const currentText = collectText(node)
      matchesOriginal = currentText === originalText
      if (matchesOriginal) {
        return {
          ...node,
          content: proposedText
            ? [{ type: 'text', text: proposedText }]
            : [],
        }
      }
    }
    if (Array.isArray(node.content)) {
      return { ...node, content: node.content.map(visit) }
    }
    return node
  }

  const next = visit(document) as Record<string, unknown>
  return found && matchesOriginal ? next : null
}

function collectText(node: Record<string, unknown>): string {
  if (node.type === 'text' && typeof node.text === 'string') return node.text
  if (!Array.isArray(node.content)) return ''
  return node.content.map((entry) => {
    if (!entry || typeof entry !== 'object') return ''
    return collectText(entry as Record<string, unknown>)
  }).join('')
}
