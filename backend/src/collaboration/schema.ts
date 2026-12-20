import { Schema, type MarkSpec, type NodeSpec } from '@tiptap/pm/model'

const blockAttrs = {
  id: { default: null },
}

const nodes: Record<string, NodeSpec> = {
  doc: { content: 'block+' },
  paragraph: {
    content: 'inline*',
    group: 'block',
    attrs: { ...blockAttrs, textAlign: { default: null } },
  },
  heading: {
    content: 'inline*',
    group: 'block',
    defining: true,
    attrs: {
      ...blockAttrs,
      level: { default: 1 },
      textAlign: { default: null },
    },
  },
  blockquote: {
    content: 'block+',
    group: 'block',
    defining: true,
    attrs: blockAttrs,
  },
  codeBlock: {
    content: 'text*',
    marks: '',
    group: 'block',
    code: true,
    defining: true,
    attrs: { ...blockAttrs, language: { default: null } },
  },
  bulletList: {
    content: 'listItem+',
    group: 'block',
    attrs: blockAttrs,
  },
  orderedList: {
    content: 'listItem+',
    group: 'block',
    attrs: {
      ...blockAttrs,
      start: { default: 1 },
      type: { default: null },
    },
  },
  listItem: {
    content: 'paragraph block*',
    defining: true,
    attrs: blockAttrs,
  },
  horizontalRule: {
    group: 'block',
    attrs: blockAttrs,
  },
  table: {
    content: 'tableRow+',
    tableRole: 'table',
    group: 'block',
    attrs: blockAttrs,
  },
  tableRow: {
    content: '(tableCell | tableHeader)+',
    tableRole: 'row',
    attrs: blockAttrs,
  },
  tableCell: {
    content: 'block+',
    tableRole: 'cell',
    attrs: {
      ...blockAttrs,
      colspan: { default: 1 },
      rowspan: { default: 1 },
      colwidth: { default: null },
    },
  },
  tableHeader: {
    content: 'block+',
    tableRole: 'header_cell',
    attrs: {
      ...blockAttrs,
      colspan: { default: 1 },
      rowspan: { default: 1 },
      colwidth: { default: null },
    },
  },
  image: {
    inline: true,
    group: 'inline',
    draggable: true,
    attrs: {
      ...blockAttrs,
      src: { default: null },
      alt: { default: null },
      title: { default: null },
      width: { default: null },
      height: { default: null },
    },
  },
  hardBreak: {
    inline: true,
    group: 'inline',
    selectable: false,
  },
  text: { group: 'inline' },
}

const marks: Record<string, MarkSpec> = {
  bold: {},
  italic: {},
  strike: {},
  code: {},
  underline: {},
  link: {
    attrs: {
      href: { default: null },
      target: { default: null },
      rel: { default: null },
      class: { default: null },
    },
  },
  highlight: {
    attrs: { color: { default: null } },
  },
  textStyle: {
    attrs: { color: { default: null } },
  },
}

export const collaborationSchema = new Schema({ nodes, marks })
