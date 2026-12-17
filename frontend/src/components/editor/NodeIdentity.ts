import { Extension } from '@tiptap/core'
import { Plugin } from '@tiptap/pm/state'

const identityTypes = [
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
] as const

function hash(value: string): string {
  let result = 2166136261
  for (let index = 0; index < value.length; index += 1) {
    result ^= value.charCodeAt(index)
    result = Math.imul(result, 16777619)
  }
  return (result >>> 0).toString(36)
}

function createId(type: string, position: number, text: string): string {
  return `sync-${type}-${hash(`${type}|${position}|${text}`)}`
}

export const NodeIdentity = Extension.create({
  name: 'nodeIdentity',

  addGlobalAttributes() {
    return [{
      types: [...identityTypes],
      attributes: {
        id: {
          default: null,
          parseHTML: (element) => element.getAttribute('data-node-id'),
          renderHTML: (attributes) => attributes.id
            ? { 'data-node-id': attributes.id }
            : {},
        },
      },
    }]
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        appendTransaction(transactions, _oldState, newState) {
          if (!transactions.some((transaction) => transaction.docChanged)) return null

          const usedIds = new Set<string>()
          const changes: Array<{ position: number; attrs: Record<string, unknown> }> = []
          newState.doc.nodesBetween(0, newState.doc.content.size, (node, position) => {
            if (!identityTypes.includes(node.type.name as typeof identityTypes[number])) return
            const existingId = typeof node.attrs.id === 'string' ? node.attrs.id : ''
            let id = existingId
            if (!id || usedIds.has(id)) {
              id = createId(node.type.name, position, node.textContent)
              let suffix = 1
              while (usedIds.has(id)) {
                id = `${createId(node.type.name, position, node.textContent)}-${suffix}`
                suffix += 1
              }
            }
            usedIds.add(id)
            if (id !== existingId) changes.push({ position, attrs: { ...node.attrs, id } })
          })

          if (changes.length === 0) return null
          const transaction = newState.tr
          changes.forEach(({ position, attrs }) => {
            transaction.setNodeMarkup(position, undefined, attrs)
          })
          return transaction
        },
      }),
    ]
  },
})
