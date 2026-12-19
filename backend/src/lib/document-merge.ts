import {
  detectDocumentConflicts,
  type ConflictDetectionResult,
  type DocumentConflict,
} from './document-conflicts.js'
import { isDocumentJson } from './document-json.js'

export interface MergeResolution {
  conflictId: string
  choice: 'userA' | 'userB' | 'manual'
  manualValue?: unknown
}

export interface MergeResult extends ConflictDetectionResult {
  document: Record<string, unknown>
  hasUnresolvedConflicts: boolean
}

interface FlatNode {
  node: Record<string, unknown>
  nodeId?: string
  parentId?: string
  path: number[]
}

interface MergeContext {
  conflicts: DocumentConflict[]
  resolutions: Map<string, unknown>
  conflictById: Map<string, DocumentConflict>
  baseMap: Map<string, FlatNode>
  aMap: Map<string, FlatNode>
  bMap: Map<string, FlatNode>
}

const stableBlockTypes = new Set([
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

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function nodeId(node: Record<string, unknown>): string | undefined {
  const attrs = node.attrs
  if (!isRecord(attrs) || typeof attrs.id !== 'string' || attrs.id.length === 0) return undefined
  return attrs.id
}

function nodeAttrs(node: Record<string, unknown>): Record<string, unknown> {
  if (!isRecord(node.attrs)) return {}
  return Object.fromEntries(Object.entries(node.attrs).filter(([key]) => key !== 'id'))
}

function nodeText(node: Record<string, unknown>): string {
  if (typeof node.text === 'string') return node.text
  if (!Array.isArray(node.content)) return ''
  return node.content
    .filter(isRecord)
    .map((child) => nodeText(child))
    .join('')
}

function textSignature(node: Record<string, unknown>): string {
  return JSON.stringify({ text: nodeText(node), marks: node.marks ?? null })
}

function flatten(document: Record<string, unknown>): FlatNode[] {
  const nodes: FlatNode[] = []

  function visit(
    node: Record<string, unknown>,
    path: number[],
    parentId?: string,
  ): void {
    nodes.push({ node, nodeId: nodeId(node), parentId, path })
    const content = node.content
    if (!Array.isArray(content)) return
    const currentId = nodeId(node)
    content.forEach((child, index) => {
      if (isRecord(child)) visit(child, [...path, index], currentId)
    })
  }

  visit(document, [])
  return nodes
}

function stableNodeMap(document: Record<string, unknown>): Map<string, FlatNode> {
  const map = new Map<string, FlatNode>()
  flatten(document).forEach((entry) => {
    if (entry.nodeId && stableBlockTypes.has(entry.node.type as string)) {
      map.set(entry.nodeId, entry)
    }
  })
  return map
}

function childStableNodes(node: Record<string, unknown>): FlatNode[] {
  if (!Array.isArray(node.content)) return []
  return node.content
    .filter(isRecord)
    .map((child, index) => ({
      node: child,
      nodeId: nodeId(child),
      parentId: nodeId(node),
      path: [index],
    }))
    .filter((entry) => entry.nodeId && stableBlockTypes.has(entry.node.type as string))
}

function hasStableChildren(node: Record<string, unknown>): boolean {
  return childStableNodes(node).length > 0
}

function selectedResolution(
  conflict: DocumentConflict,
  resolution: MergeResolution,
): unknown {
  if (resolution.choice === 'manual') return resolution.manualValue
  return resolution.choice === 'userA' ? conflict.userAValue : conflict.userBValue
}

function buildContext(
  conflicts: DocumentConflict[],
  resolutions: MergeResolution[],
  baseMap: Map<string, FlatNode>,
  aMap: Map<string, FlatNode>,
  bMap: Map<string, FlatNode>,
): MergeContext {
  const conflictById = new Map(conflicts.map((conflict) => [conflict.id, conflict]))
  const resolutionMap = new Map<string, unknown>()
  resolutions.forEach((resolution) => {
    const conflict = conflictById.get(resolution.conflictId)
    if (conflict) resolutionMap.set(conflict.id, selectedResolution(conflict, resolution))
  })
  return { conflicts, resolutions: resolutionMap, conflictById, baseMap, aMap, bMap }
}

function conflictFor(
  context: MergeContext,
  nodeIdValue: string,
  type: DocumentConflict['conflictType'],
): DocumentConflict | undefined {
  return context.conflictById.get(`${nodeIdValue}:${type}`)
}

function sanitizeMovedChildren(
  node: Record<string, unknown>,
  context: MergeContext,
): Record<string, unknown> {
  const result = clone(node)
  if (!Array.isArray(result.content)) return result
  const parentId = nodeId(result)
  result.content = result.content.filter((child) => {
    if (!isRecord(child)) return true
    const childId = nodeId(child)
    if (!childId) return true
    const moveConflict = conflictFor(context, childId, 'move')
    if (moveConflict) {
      if (!context.resolutions.has(moveConflict.id)) return false
      const selected = context.resolutions.get(moveConflict.id) as { parentId?: string }
      return selected.parentId === parentId
    }
    const deleteConflict = conflictFor(context, childId, 'delete-update')
    if (!deleteConflict) return true
    if (!context.resolutions.has(deleteConflict.id)) return false
    const selected = context.resolutions.get(deleteConflict.id)
    if (!isRecord(selected)) return false
    const aEntry = context.aMap.get(childId)
    const bEntry = context.bMap.get(childId)
    const selectedA = aEntry && JSON.stringify(aEntry.node) === JSON.stringify(selected)
    const selectedB = bEntry && JSON.stringify(bEntry.node) === JSON.stringify(selected)
    if (selectedA) return aEntry.parentId === parentId
    if (selectedB) return bEntry.parentId === parentId
    return true
  })
  return result
}

function mergeAttrs(
  base: Record<string, unknown>,
  a: Record<string, unknown>,
  b: Record<string, unknown>,
): Record<string, unknown> {
  const baseAttrs = nodeAttrs(base)
  const aAttrs = nodeAttrs(a)
  const bAttrs = nodeAttrs(b)
  const keys = [...new Set([...Object.keys(baseAttrs), ...Object.keys(aAttrs), ...Object.keys(bAttrs)])]
  const merged: Record<string, unknown> = {}

  keys.forEach((key) => {
    const baseValue = baseAttrs[key]
    const aValue = aAttrs[key]
    const bValue = bAttrs[key]
    const aChanged = JSON.stringify(baseValue) !== JSON.stringify(aValue)
    const bChanged = JSON.stringify(baseValue) !== JSON.stringify(bValue)
    if (aChanged && bChanged && JSON.stringify(aValue) !== JSON.stringify(bValue)) {
      merged[key] = clone(baseValue)
    } else if (aChanged) {
      merged[key] = clone(aValue)
    } else if (bChanged) {
      merged[key] = clone(bValue)
    } else {
      merged[key] = clone(baseValue)
    }
  })
  return merged
}

function textContent(text: string): Record<string, unknown>[] {
  return text.length > 0
    ? [{ type: 'text', text }]
    : []
}

function mergeNode(
  base: Record<string, unknown> | undefined,
  a: Record<string, unknown> | undefined,
  b: Record<string, unknown> | undefined,
  context: MergeContext,
): Record<string, unknown> | null {
  const id = base ? nodeId(base) : a ? nodeId(a) : b ? nodeId(b) : undefined
  if (!base) {
    if (!a && !b) return null
    if (id) {
      const moveConflict = conflictFor(context, id, 'move')
      if (moveConflict && context.resolutions.has(moveConflict.id)) {
        const selected = context.resolutions.get(moveConflict.id) as { parentId?: string }
        const aEntry = context.aMap.get(id)
        const bEntry = context.bMap.get(id)
        if (aEntry && aEntry.parentId === selected.parentId) {
          return sanitizeMovedChildren(aEntry.node, context)
        }
        if (bEntry && bEntry.parentId === selected.parentId) {
          return sanitizeMovedChildren(bEntry.node, context)
        }
        return null
      }
    }
    if (a && !b) return sanitizeMovedChildren(a, context)
    if (!a && b) return sanitizeMovedChildren(b, context)
    if (a && b && JSON.stringify(a) === JSON.stringify(b)) {
      return sanitizeMovedChildren(a, context)
    }
    if (id) {
      const conflict = conflictFor(context, id, 'inserted-node')
      const resolved = conflict ? context.resolutions.get(conflict.id) : undefined
      if (conflict && resolved !== undefined) {
        return resolved === null
          ? null
          : sanitizeMovedChildren(resolved as Record<string, unknown>, context)
      }
    }
    return null
  }

  if (!a || !b) {
    const present = a ?? b
    if (!present) return null
    if (id) {
      const conflict = conflictFor(context, id, 'delete-update')
      if (conflict) {
        const resolved = context.resolutions.get(conflict.id)
        if (resolved !== undefined) {
          if (isRecord(resolved) && id) {
            const baseEntry = context.baseMap.get(id)
            const aEntry = context.aMap.get(id)
            const bEntry = context.bMap.get(id)
            const selectedA = aEntry && JSON.stringify(aEntry.node) === JSON.stringify(resolved)
            const selectedB = bEntry && JSON.stringify(bEntry.node) === JSON.stringify(resolved)
            if (baseEntry && ((aEntry && selectedA && aEntry.parentId !== baseEntry.parentId)
              || (bEntry && selectedB && bEntry.parentId !== baseEntry.parentId))) {
              return null
            }
          }
          return resolved === null ? null : clone(resolved as Record<string, unknown>)
        }
        return clone(base)
      }
    }
    const changed = JSON.stringify(base) !== JSON.stringify(present)
    return changed ? clone(base) : null
  }

  if (id) {
    const deleteConflict = conflictFor(context, id, 'delete-update')
    if (deleteConflict && context.resolutions.has(deleteConflict.id)) {
      const resolved = context.resolutions.get(deleteConflict.id)
      return resolved === null ? null : clone(resolved as Record<string, unknown>)
    }
  }

  const result = clone(base)
  const idValue = nodeId(result)

  if (idValue) {
    const attrConflict = conflictFor(context, idValue, 'attribute')
    if (attrConflict && context.resolutions.has(attrConflict.id)) {
      const selected = context.resolutions.get(attrConflict.id)
      if (isRecord(selected)) {
        const merged = mergeAttrs(base, a, b)
        result.attrs = { ...merged, ...selected, id: idValue }
      }
    } else {
      const attrs = mergeAttrs(base, a, b)
      result.attrs = { ...attrs, id: idValue }
    }
  }

  if (hasStableChildren(base)) {
    result.content = mergeChildList(base, a, b, context)
  } else {
    const baseTextSignature = textSignature(base)
    const aTextSignature = textSignature(a)
    const bTextSignature = textSignature(b)
    const aChanged = baseTextSignature !== aTextSignature
    const bChanged = baseTextSignature !== bTextSignature
    let selected: Record<string, unknown> | undefined
    if (aChanged && bChanged && aTextSignature !== bTextSignature) {
      if (idValue) {
        const textConflict = conflictFor(context, idValue, 'text')
        const resolved = textConflict ? context.resolutions.get(textConflict.id) : undefined
        if (textConflict && resolved !== undefined) {
          selected = { type: 'text', text: String(resolved) }
        }
      }
    } else if (aChanged) {
      selected = a
    } else if (bChanged) {
      selected = b
    } else {
      selected = base
    }

    if (selected) {
      const selectedContent = selected.content
      result.content = Array.isArray(selectedContent)
        ? clone(selectedContent as Record<string, unknown>[])
        : textContent(nodeText(selected))
    } else {
      result.content = clone(base.content as Record<string, unknown>[] ?? [])
    }
  }

  return result
}

function moveNodeToIndex(ids: string[], id: string, index: number): void {
  const current = ids.indexOf(id)
  if (current < 0) return
  ids.splice(current, 1)
  const target = Math.max(0, Math.min(index, ids.length))
  ids.splice(target, 0, id)
}

function insertAtBranchIndex(
  ids: string[],
  branchIds: string[],
  id: string,
): void {
  const branchIndex = branchIds.indexOf(id)
  const preceding = branchIds.slice(0, branchIndex)
    .filter((entry) => ids.includes(entry))
  const anchor = preceding[preceding.length - 1]
  const target = anchor ? ids.indexOf(anchor) + 1 : 0
  ids.splice(target, 0, id)
}

function mergeChildList(
  baseNode: Record<string, unknown>,
  aNode: Record<string, unknown>,
  bNode: Record<string, unknown>,
  context: MergeContext,
): Record<string, unknown>[] {
  const baseMap = stableNodeMap(baseNode)
  const aMap = stableNodeMap(aNode)
  const bMap = stableNodeMap(bNode)
  const baseIds = childStableNodes(baseNode).map((entry) => entry.nodeId!)
  const aIds = childStableNodes(aNode).map((entry) => entry.nodeId!)
  const bIds = childStableNodes(bNode).map((entry) => entry.nodeId!)
  const mergedById = new Map<string, Record<string, unknown>>()

  baseIds.forEach((id) => {
    const baseEntry = baseMap.get(id)
    const aEntry = aMap.get(id)
    const bEntry = bMap.get(id)
    if (!baseEntry) return
    const merged = mergeNode(
      baseEntry.node,
      aEntry?.node,
      bEntry?.node,
      context,
    )
    if (merged) mergedById.set(id, merged)
  })

  const insertedIds = new Set([
    ...aIds.filter((id) => !baseMap.has(id)),
    ...bIds.filter((id) => !baseMap.has(id)),
  ])
  insertedIds.forEach((id) => {
    const aEntry = aMap.get(id)
    const bEntry = bMap.get(id)
    const merged = mergeNode(undefined, aEntry?.node, bEntry?.node, context)
    if (merged) mergedById.set(id, merged)
  })

  const finalIds = [...baseIds]
  baseIds.forEach((id) => {
    const baseEntry = baseMap.get(id)
    const aEntry = aMap.get(id)
    const bEntry = bMap.get(id)
    if (!baseEntry || !aEntry || !bEntry) return
    const aIndex = aIds.indexOf(id)
    const bIndex = bIds.indexOf(id)
    const baseIndex = baseIds.indexOf(id)
    const aMoved = aIndex !== baseIndex
    const bMoved = bIndex !== baseIndex
    if (aMoved && bMoved && aIndex !== bIndex) {
      const conflict = conflictFor(context, id, 'move')
      if (!conflict || !context.resolutions.has(conflict.id)) return
      const selected = context.resolutions.get(conflict.id) as { path?: number[] }
      const selectedIndex = selected.path?.at(-1) ?? baseIndex
      moveNodeToIndex(finalIds, id, selectedIndex)
    } else if (aMoved) {
      moveNodeToIndex(finalIds, id, aIndex)
    } else if (bMoved) {
      moveNodeToIndex(finalIds, id, bIndex)
    }
  })

  insertedIds.forEach((id) => {
    if (aIds.includes(id) && !bIds.includes(id)) {
      insertAtBranchIndex(finalIds, aIds, id)
    } else if (!aIds.includes(id) && bIds.includes(id)) {
      insertAtBranchIndex(finalIds, bIds, id)
    } else {
      insertAtBranchIndex(finalIds, aIds, id)
    }
  })

  const result = finalIds
    .map((id) => mergedById.get(id))
    .filter((node): node is Record<string, unknown> => Boolean(node))
  const baseNoId = Array.isArray(baseNode.content)
    ? baseNode.content.filter(isRecord).filter((node) => !nodeId(node))
    : []
  return [...baseNoId.map(clone), ...result]
}

export function mergeDocumentJson(
  baseDocument: unknown,
  userADocument: unknown,
  userBDocument: unknown,
  resolutions: MergeResolution[] = [],
): MergeResult {
  if (!isDocumentJson(baseDocument)
    || !isDocumentJson(userADocument)
    || !isDocumentJson(userBDocument)) {
    throw new Error('Base, User A and User B documents must be valid ProseMirror JSON.')
  }

  const detection = detectDocumentConflicts(baseDocument, userADocument, userBDocument)
  const base = baseDocument as Record<string, unknown>
  const a = userADocument as Record<string, unknown>
  const b = userBDocument as Record<string, unknown>
  const context = buildContext(
    detection.conflicts,
    resolutions,
    stableNodeMap(base),
    stableNodeMap(a),
    stableNodeMap(b),
  )
  const merged = clone(base)
  merged.content = mergeChildList(base, a, b, context)

  const resolvedIds = new Set(resolutions.map((resolution) => resolution.conflictId))
  const conflicts = detection.conflicts.map((conflict) => ({
    ...conflict,
    resolutionStatus: resolvedIds.has(conflict.id)
      ? 'resolved' as const
      : 'unresolved' as const,
  }))

  return {
    document: merged,
    conflicts,
    independentChanges: detection.independentChanges,
    hasUnresolvedConflicts: conflicts.some((conflict) => conflict.resolutionStatus === 'unresolved'),
  }
}
