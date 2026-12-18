import { isDocumentJson } from './document-json.js'

export type DocumentChangeType = 'inserted' | 'deleted' | 'modified' | 'moved' | 'ambiguous'

export interface DocumentChange {
  changeType: DocumentChangeType
  nodeType: string
  nodeId?: string
  oldPath?: number[]
  newPath?: number[]
  oldParentId?: string
  newParentId?: string
  field?: 'text' | 'attrs' | 'marks'
  oldValue?: unknown
  newValue?: unknown
  candidates?: Array<{ nodeId?: string; path: number[] }>
}

interface FlatNode {
  node: Record<string, unknown>
  path: number[]
  parentId?: string
  parentPath: string
  nodeId?: string
  signature: string
}

interface NodeMatch {
  oldNode: FlatNode
  newNode: FlatNode
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function nodeId(node: Record<string, unknown>): string | undefined {
  const attrs = node.attrs
  if (!isRecord(attrs) || typeof attrs.id !== 'string' || attrs.id.length === 0) return undefined
  return attrs.id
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

function flatten(document: Record<string, unknown>): FlatNode[] {
  const nodes: FlatNode[] = []

  function visit(
    node: Record<string, unknown>,
    path: number[],
    parentId?: string,
    parentPath = 'doc',
  ): void {
    nodes.push({
      node,
      path,
      parentId,
      parentPath,
      nodeId: nodeId(node),
      signature: nodeSignature(node),
    })

    const content = node.content
    if (!Array.isArray(content)) return
    const currentId = nodeId(node)
    content.forEach((child, index) => {
      if (isRecord(child)) {
        visit(child, [...path, index], currentId, currentId ?? path.join('.'))
      }
    })
  }

  visit(document, [])
  return nodes
}

function pathKey(path: number[]): string {
  return path.join('.')
}

function parentKey(node: FlatNode): string {
  return node.parentId ?? node.parentPath
}

function compareNodeFields(oldNode: FlatNode, newNode: FlatNode): DocumentChange[] {
  const changes: DocumentChange[] = []
  const common = {
    nodeType: newNode.node.type as string,
    nodeId: newNode.nodeId ?? newNode.parentId,
    oldPath: oldNode.path,
    newPath: newNode.path,
  }

  const oldAttrs = isRecord(oldNode.node.attrs)
    ? Object.fromEntries(Object.entries(oldNode.node.attrs).filter(([key]) => key !== 'id'))
    : undefined
  const newAttrs = isRecord(newNode.node.attrs)
    ? Object.fromEntries(Object.entries(newNode.node.attrs).filter(([key]) => key !== 'id'))
    : undefined
  if (JSON.stringify(oldAttrs) !== JSON.stringify(newAttrs)) {
    changes.push({
      ...common,
      changeType: 'modified',
      field: 'attrs',
      oldValue: oldAttrs,
      newValue: newAttrs,
    })
  }

  if (oldNode.node.text !== newNode.node.text) {
    changes.push({
      ...common,
      changeType: 'modified',
      field: 'text',
      oldValue: oldNode.node.text,
      newValue: newNode.node.text,
    })
  }

  if (JSON.stringify(oldNode.node.marks) !== JSON.stringify(newNode.node.marks)) {
    changes.push({
      ...common,
      changeType: 'modified',
      field: 'marks',
      oldValue: oldNode.node.marks,
      newValue: newNode.node.marks,
    })
  }

  return changes
}

function addAmbiguous(
  changes: DocumentChange[],
  oldNode: FlatNode,
  candidates: FlatNode[],
): void {
  changes.push({
    changeType: 'ambiguous',
    nodeType: oldNode.node.type as string,
    nodeId: oldNode.nodeId,
    oldPath: oldNode.path,
    candidates: candidates.map((candidate) => ({
      nodeId: candidate.nodeId,
      path: candidate.path,
    })),
  })
}

export function compareDocumentJson(
  oldDocument: unknown,
  newDocument: unknown,
): { changes: DocumentChange[]; ambiguousMatches: number } {
  if (!isDocumentJson(oldDocument) || !isDocumentJson(newDocument)) {
    throw new Error('Both documents must be valid ProseMirror JSON.')
  }

  const oldNodes = flatten(oldDocument as Record<string, unknown>)
  const newNodes = flatten(newDocument as Record<string, unknown>)
  const matches: NodeMatch[] = []
  const matchedOld = new Set<FlatNode>()
  const matchedNew = new Set<FlatNode>()
  const changes: DocumentChange[] = []

  const oldById = new Map<string, FlatNode[]>()
  const newById = new Map<string, FlatNode[]>()
  oldNodes.forEach((node) => {
    if (node.nodeId) oldById.set(node.nodeId, [...(oldById.get(node.nodeId) ?? []), node])
  })
  newNodes.forEach((node) => {
    if (node.nodeId) newById.set(node.nodeId, [...(newById.get(node.nodeId) ?? []), node])
  })

  oldById.forEach((oldCandidates, id) => {
    const newCandidates = newById.get(id) ?? []
    if (oldCandidates.length === 1 && newCandidates.length === 1) {
      matches.push({ oldNode: oldCandidates[0]!, newNode: newCandidates[0]! })
      matchedOld.add(oldCandidates[0]!)
      matchedNew.add(newCandidates[0]!)
    } else if (oldCandidates.length > 1 || newCandidates.length > 1) {
      const candidates = [...oldCandidates, ...newCandidates]
      const first = oldCandidates[0] ?? newCandidates[0]!
      addAmbiguous(changes, first, candidates)
    }
  })

  const unmatchedOld = oldNodes.filter((node) => !matchedOld.has(node))
  const unmatchedNew = newNodes.filter((node) => !matchedNew.has(node))

  const fallbackGroups = new Map<string, { oldNodes: FlatNode[]; newNodes: FlatNode[] }>()
  unmatchedOld.filter((node) => !node.nodeId).forEach((node) => {
    const key = `${parentKey(node)}|${node.node.type}|${node.signature}`
    const group = fallbackGroups.get(key) ?? { oldNodes: [], newNodes: [] }
    group.oldNodes.push(node)
    fallbackGroups.set(key, group)
  })
  unmatchedNew.filter((node) => !node.nodeId).forEach((node) => {
    const key = `${parentKey(node)}|${node.node.type}|${node.signature}`
    const group = fallbackGroups.get(key) ?? { oldNodes: [], newNodes: [] }
    group.newNodes.push(node)
    fallbackGroups.set(key, group)
  })

  fallbackGroups.forEach(({ oldNodes: oldCandidates, newNodes: newCandidates }) => {
    if (oldCandidates.length === 1 && newCandidates.length === 1) {
      const oldNode = oldCandidates[0]!
      const newNode = newCandidates[0]!
      matches.push({ oldNode, newNode })
      matchedOld.add(oldNode)
      matchedNew.add(newNode)
    } else if (oldCandidates.length > 1 || newCandidates.length > 1) {
      const first = oldCandidates[0] ?? newCandidates[0]!
      addAmbiguous(changes, first, [...oldCandidates, ...newCandidates])
    }
  })

  const positionalGroups = new Map<string, { oldNodes: FlatNode[]; newNodes: FlatNode[] }>()
  unmatchedOld.filter((node) => !node.nodeId && !matchedOld.has(node)).forEach((node) => {
    const key = `${parentKey(node)}|${node.node.type}|${pathKey(node.path)}`
    const group = positionalGroups.get(key) ?? { oldNodes: [], newNodes: [] }
    group.oldNodes.push(node)
    positionalGroups.set(key, group)
  })
  unmatchedNew.filter((node) => !node.nodeId && !matchedNew.has(node)).forEach((node) => {
    const key = `${parentKey(node)}|${node.node.type}|${pathKey(node.path)}`
    const group = positionalGroups.get(key) ?? { oldNodes: [], newNodes: [] }
    group.newNodes.push(node)
    positionalGroups.set(key, group)
  })

  positionalGroups.forEach(({ oldNodes: oldCandidates, newNodes: newCandidates }) => {
    if (oldCandidates.length === 1 && newCandidates.length === 1) {
      const oldNode = oldCandidates[0]!
      const newNode = newCandidates[0]!
      matches.push({ oldNode, newNode })
      matchedOld.add(oldNode)
      matchedNew.add(newNode)
    } else if (oldCandidates.length > 1 || newCandidates.length > 1) {
      const first = oldCandidates[0] ?? newCandidates[0]!
      addAmbiguous(changes, first, [...oldCandidates, ...newCandidates])
    }
  })

  matches.forEach(({ oldNode, newNode }) => {
    changes.push(...compareNodeFields(oldNode, newNode))
    if (oldNode.parentId !== newNode.parentId || pathKey(oldNode.path) !== pathKey(newNode.path)) {
      changes.push({
        changeType: 'moved',
        nodeType: newNode.node.type as string,
        nodeId: newNode.nodeId,
        oldPath: oldNode.path,
        newPath: newNode.path,
        oldParentId: oldNode.parentId,
        newParentId: newNode.parentId,
      })
    }
  })

  oldNodes.filter((node) => !matchedOld.has(node)).forEach((node) => {
    changes.push({
      changeType: 'deleted',
      nodeType: node.node.type as string,
      nodeId: node.nodeId,
      oldPath: node.path,
      oldValue: node.node,
    })
  })
  newNodes.filter((node) => !matchedNew.has(node)).forEach((node) => {
    changes.push({
      changeType: 'inserted',
      nodeType: node.node.type as string,
      nodeId: node.nodeId,
      newPath: node.path,
      newValue: node.node,
    })
  })

  return {
    changes,
    ambiguousMatches: changes.filter((change) => change.changeType === 'ambiguous').length,
  }
}
