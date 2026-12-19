import { isDocumentJson } from './document-json.js'

export type ConflictType =
  | 'text'
  | 'attribute'
  | 'delete-update'
  | 'move'
  | 'inserted-node'
  | 'ambiguous'

export type ConflictResolutionStatus = 'unresolved' | 'resolved'

export interface DocumentConflict {
  id: string
  nodeId: string
  conflictType: ConflictType
  baseValue: unknown
  userAValue: unknown
  userBValue: unknown
  resolutionStatus: ConflictResolutionStatus
  conflictingKeys?: string[]
}

export interface IndependentChange {
  nodeId: string
  field: 'text' | 'attributes' | 'delete' | 'insert' | 'move'
  source: 'userA' | 'userB' | 'both'
}

export interface ConflictDetectionResult {
  conflicts: DocumentConflict[]
  independentChanges: IndependentChange[]
}

interface FlatNode {
  node: Record<string, unknown>
  nodeId?: string
  parentId?: string
  path: number[]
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

function nodeId(node: Record<string, unknown>): string | undefined {
  const attrs = node.attrs
  if (!isRecord(attrs) || typeof attrs.id !== 'string' || attrs.id.length === 0) return undefined
  return attrs.id
}

function clone(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value))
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

function stableNodes(document: Record<string, unknown>): FlatNode[] {
  return flatten(document).filter((entry) =>
    stableBlockTypes.has(entry.node.type as string))
}

function stableNodeMap(document: Record<string, unknown>): Map<string, FlatNode> {
  const map = new Map<string, FlatNode>()
  stableNodes(document).forEach((entry) => {
    if (entry.nodeId) map.set(entry.nodeId, entry)
  })
  return map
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

function nodeTextSignature(node: Record<string, unknown>): string {
  return JSON.stringify({
    text: nodeText(node),
    marks: node.marks ?? null,
  })
}

function hasStableChildren(node: Record<string, unknown>): boolean {
  if (!Array.isArray(node.content)) return false
  return node.content.some((child) =>
    isRecord(child)
    && stableBlockTypes.has(child.type as string)
    && typeof (isRecord(child.attrs) ? child.attrs.id : undefined) === 'string')
}

function nodeTypeChanged(base: Record<string, unknown>, branch: Record<string, unknown>): boolean {
  return base.type !== branch.type
}

function changedField(
  base: Record<string, unknown>,
  branch: Record<string, unknown>,
  field: 'text' | 'attrs',
): boolean {
  if (field === 'text') {
    return nodeTextSignature(base) !== nodeTextSignature(branch)
  }
  return JSON.stringify(nodeAttrs(base)) !== JSON.stringify(nodeAttrs(branch))
}

function nodeChanged(
  base: Record<string, unknown>,
  branch: Record<string, unknown>,
): boolean {
  return changedField(base, branch, 'text')
    || changedField(base, branch, 'attrs')
    || nodeTypeChanged(base, branch)
}

function conflictId(nodeId: string, type: ConflictType): string {
  return `${nodeId}:${type}`
}

function addConflict(
  conflicts: DocumentConflict[],
  conflict: Omit<DocumentConflict, 'id' | 'resolutionStatus'>,
): void {
  const id = conflictId(conflict.nodeId, conflict.conflictType)
  if (conflicts.some((entry) => entry.id === id)) return
  conflicts.push({
    ...conflict,
    id,
    resolutionStatus: 'unresolved',
  })
}

function changedAttributeKeys(
  base: Record<string, unknown>,
  branch: Record<string, unknown>,
): string[] {
  const baseAttrs = nodeAttrs(base)
  const branchAttrs = nodeAttrs(branch)
  return [...new Set([...Object.keys(baseAttrs), ...Object.keys(branchAttrs)])]
    .filter((key) => JSON.stringify(baseAttrs[key]) !== JSON.stringify(branchAttrs[key]))
}

function attrConflictKeys(
  base: Record<string, unknown>,
  a: Record<string, unknown>,
  b: Record<string, unknown>,
): string[] {
  const baseAttrs = nodeAttrs(base)
  const aAttrs = nodeAttrs(a)
  const bAttrs = nodeAttrs(b)
  return [...new Set([...Object.keys(baseAttrs), ...Object.keys(aAttrs), ...Object.keys(bAttrs)])]
    .filter((key) => {
      const aChanged = JSON.stringify(baseAttrs[key]) !== JSON.stringify(aAttrs[key])
      const bChanged = JSON.stringify(baseAttrs[key]) !== JSON.stringify(bAttrs[key])
      return aChanged && bChanged
        && JSON.stringify(aAttrs[key]) !== JSON.stringify(bAttrs[key])
    })
}

function moveChanged(
  base: FlatNode,
  branch: FlatNode,
): boolean {
  return base.parentId !== branch.parentId
}

function moveValue(entry: FlatNode): { parentId?: string; path: number[] } {
  return { parentId: entry.parentId, path: entry.path }
}

export function detectDocumentConflicts(
  baseDocument: unknown,
  userADocument: unknown,
  userBDocument: unknown,
): ConflictDetectionResult {
  if (!isDocumentJson(baseDocument)
    || !isDocumentJson(userADocument)
    || !isDocumentJson(userBDocument)) {
    throw new Error('Base, User A and User B documents must be valid ProseMirror JSON.')
  }

  const base = baseDocument as Record<string, unknown>
  const a = userADocument as Record<string, unknown>
  const b = userBDocument as Record<string, unknown>
  const baseMap = stableNodeMap(base)
  const aMap = stableNodeMap(a)
  const bMap = stableNodeMap(b)
  const conflicts: DocumentConflict[] = []
  const independentChanges: IndependentChange[] = []

  const duplicateIds = (document: Record<string, unknown>): string[] => {
    const counts = new Map<string, number>()
    stableNodes(document).forEach((entry) => {
      if (entry.nodeId) counts.set(entry.nodeId, (counts.get(entry.nodeId) ?? 0) + 1)
    })
    return [...counts.entries()].filter(([, count]) => count > 1).map(([id]) => id)
  }
  ;[...new Set([...duplicateIds(base), ...duplicateIds(a), ...duplicateIds(b)])]
    .forEach((nodeId) => addConflict(conflicts, {
      nodeId,
      conflictType: 'ambiguous',
      baseValue: baseMap.get(nodeId)?.node ?? null,
      userAValue: aMap.get(nodeId)?.node ?? null,
      userBValue: bMap.get(nodeId)?.node ?? null,
    }))

  const missingStableIds = (document: Record<string, unknown>): string[] =>
    stableNodes(document).filter((entry) => !entry.nodeId).map((entry) => entry.node.type as string)
  ;[...new Set([...missingStableIds(base), ...missingStableIds(a), ...missingStableIds(b)])]
    .forEach((nodeType) => addConflict(conflicts, {
      nodeId: `missing-id:${nodeType}`,
      conflictType: 'ambiguous',
      baseValue: null,
      userAValue: null,
      userBValue: null,
    }))

  baseMap.forEach((baseEntry, id) => {
    const aEntry = aMap.get(id)
    const bEntry = bMap.get(id)
    const baseNode = baseEntry.node

    if (!aEntry || !bEntry) {
      const missingA = !aEntry
      const missingB = !bEntry
      const presentEntry = missingA ? bEntry : aEntry
      const presentNode = presentEntry?.node
      if (missingA && missingB) return
      if (presentNode && nodeChanged(baseNode, presentNode)) {
        addConflict(conflicts, {
          nodeId: id,
          conflictType: 'delete-update',
          baseValue: clone(baseNode),
          userAValue: aEntry ? clone(aEntry.node) : null,
          userBValue: bEntry ? clone(bEntry.node) : null,
        })
      } else {
        independentChanges.push({
          nodeId: id,
          field: 'delete',
          source: missingA ? 'userB' : 'userA',
        })
      }
      return
    }

    const aNode = aEntry.node
    const bNode = bEntry.node
    if (!hasStableChildren(baseNode)) {
      const aTextChanged = changedField(baseNode, aNode, 'text')
      const bTextChanged = changedField(baseNode, bNode, 'text')
      if (aTextChanged && bTextChanged
        && nodeTextSignature(aNode) !== nodeTextSignature(bNode)) {
        addConflict(conflicts, {
          nodeId: id,
          conflictType: 'text',
          baseValue: nodeText(baseNode),
          userAValue: nodeText(aNode),
          userBValue: nodeText(bNode),
        })
      } else if (aTextChanged || bTextChanged) {
        independentChanges.push({
          nodeId: id,
          field: 'text',
          source: aTextChanged && bTextChanged ? 'both' : aTextChanged ? 'userA' : 'userB',
        })
      }
    }

    const keys = attrConflictKeys(baseNode, aNode, bNode)
    if (keys.length > 0) {
      const baseAttrs = nodeAttrs(baseNode)
      const aAttrs = nodeAttrs(aNode)
      const bAttrs = nodeAttrs(bNode)
      addConflict(conflicts, {
        nodeId: id,
        conflictType: 'attribute',
        baseValue: Object.fromEntries(keys.map((key) => [key, baseAttrs[key]])),
        userAValue: Object.fromEntries(keys.map((key) => [key, aAttrs[key]])),
        userBValue: Object.fromEntries(keys.map((key) => [key, bAttrs[key]])),
        conflictingKeys: keys,
      })
    } else {
      const aKeys = changedAttributeKeys(baseNode, aNode)
      const bKeys = changedAttributeKeys(baseNode, bNode)
      if (aKeys.length > 0 || bKeys.length > 0) {
        independentChanges.push({
          nodeId: id,
          field: 'attributes',
          source: aKeys.length > 0 && bKeys.length > 0 ? 'both' : aKeys.length > 0 ? 'userA' : 'userB',
        })
      }
    }

    if (nodeTypeChanged(baseNode, aNode) || nodeTypeChanged(baseNode, bNode)) {
      addConflict(conflicts, {
        nodeId: id,
        conflictType: 'attribute',
        baseValue: baseNode.type,
        userAValue: aNode.type,
        userBValue: bNode.type,
      })
    }

    const aMoved = moveChanged(baseEntry, aEntry)
    const bMoved = moveChanged(baseEntry, bEntry)
    if (aMoved && bMoved && aEntry.parentId !== bEntry.parentId) {
      addConflict(conflicts, {
        nodeId: id,
        conflictType: 'move',
        baseValue: moveValue(baseEntry),
        userAValue: moveValue(aEntry),
        userBValue: moveValue(bEntry),
      })
    } else if (aMoved || bMoved) {
      independentChanges.push({
        nodeId: id,
        field: 'move',
        source: aMoved && bMoved ? 'both' : aMoved ? 'userA' : 'userB',
      })
    }
  })

  const insertedIds = new Set([
    ...[...aMap.keys()].filter((id) => !baseMap.has(id)),
    ...[...bMap.keys()].filter((id) => !baseMap.has(id)),
  ])
  insertedIds.forEach((id) => {
    const aEntry = aMap.get(id)
    const bEntry = bMap.get(id)
    if (aEntry && !bEntry) {
      independentChanges.push({ nodeId: id, field: 'insert', source: 'userA' })
    } else if (!aEntry && bEntry) {
      independentChanges.push({ nodeId: id, field: 'insert', source: 'userB' })
    } else if (aEntry && bEntry) {
      if (JSON.stringify(aEntry.node) === JSON.stringify(bEntry.node)) {
        independentChanges.push({ nodeId: id, field: 'insert', source: 'both' })
      } else {
        addConflict(conflicts, {
          nodeId: id,
          conflictType: 'inserted-node',
          baseValue: null,
          userAValue: clone(aEntry.node),
          userBValue: clone(bEntry.node),
        })
      }
    }
  })

  return { conflicts, independentChanges }
}
