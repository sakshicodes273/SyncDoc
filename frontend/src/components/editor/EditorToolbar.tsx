import { useRef, type ChangeEvent } from 'react'
import type { Editor } from '@tiptap/core'
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  Code2,
  Heading1,
  Heading2,
  Heading3,
  Highlighter,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListOrdered,
  Quote,
  Redo2,
  RemoveFormatting,
  Strikethrough,
  Table2,
  Underline,
  Undo2,
} from 'lucide-react'

interface EditorToolbarProps {
  editor: Editor | null
  onError: (message: string) => void
}

function ToolbarButton({
  label,
  active,
  disabled,
  onClick,
  children,
}: {
  label: string
  active?: boolean
  disabled?: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      className={`editor-tool ${active ? 'editor-tool-active' : ''}`}
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  )
}

export function EditorToolbar({ editor, onError }: EditorToolbarProps) {
  const imageInputRef = useRef<HTMLInputElement>(null)
  if (!editor) return null
  const activeEditor = editor

  function setLink() {
    const currentHref = activeEditor.getAttributes('link').href as string | undefined
    const href = window.prompt('Enter a link URL', currentHref ?? '')
    if (href === null) return
    if (!href) {
      activeEditor.chain().focus().unsetLink().run()
      return
    }
    try {
      const url = new URL(href)
      if (!['http:', 'https:'].includes(url.protocol)) throw new Error()
      activeEditor.chain().focus().extendMarkRange('link').setLink({ href: url.toString() }).run()
    } catch {
      onError('Links must use http:// or https://.')
    }
  }

  function handleImage(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (!['image/jpeg', 'image/png', 'image/gif', 'image/webp'].includes(file.type)) {
      onError('Images must be JPEG, PNG, GIF, or WebP.')
      return
    }
    if (file.size > 5 * 1024 * 1024) {
      onError('Images must be 5 MB or smaller.')
      return
    }
    const reader = new FileReader()
    reader.onerror = () => onError('The image could not be read.')
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        activeEditor.chain().focus().setImage({ src: reader.result, alt: file.name }).run()
      }
    }
    reader.readAsDataURL(file)
  }

  return (
    <div className="format-toolbar" aria-label="Formatting toolbar">
      <select
        className="editor-select"
        aria-label="Text style"
        value={editor.isActive('heading', { level: 1 }) ? 'h1' : editor.isActive('heading', { level: 2 }) ? 'h2' : editor.isActive('heading', { level: 3 }) ? 'h3' : 'paragraph'}
        onChange={(event) => {
          const value = event.target.value
          if (value === 'paragraph') editor.chain().focus().setParagraph().run()
          else editor.chain().focus().toggleHeading({ level: Number(value.slice(1)) as 1 | 2 | 3 }).run()
        }}
      >
        <option value="paragraph">Paragraph</option>
        <option value="h1">Heading 1</option>
        <option value="h2">Heading 2</option>
        <option value="h3">Heading 3</option>
      </select>

      <span className="toolbar-divider" />
      <ToolbarButton label="Bold" active={editor.isActive('bold')} onClick={() => editor.chain().focus().toggleBold().run()}><Bold /></ToolbarButton>
      <ToolbarButton label="Italic" active={editor.isActive('italic')} onClick={() => editor.chain().focus().toggleItalic().run()}><Italic /></ToolbarButton>
      <ToolbarButton label="Underline" active={editor.isActive('underline')} onClick={() => editor.chain().focus().toggleUnderline().run()}><Underline /></ToolbarButton>
      <ToolbarButton label="Strikethrough" active={editor.isActive('strike')} onClick={() => editor.chain().focus().toggleStrike().run()}><Strikethrough /></ToolbarButton>
      <label className="editor-color" title="Text color">
        <span className="sr-only">Text color</span>
        <input type="color" defaultValue="#172033" onChange={(event) => editor.chain().focus().setColor(event.target.value).run()} />
      </label>
      <ToolbarButton label="Highlight" active={editor.isActive('highlight')} onClick={() => editor.chain().focus().toggleHighlight().run()}><Highlighter /></ToolbarButton>

      <span className="toolbar-divider" />
      <ToolbarButton label="Bullet list" active={editor.isActive('bulletList')} onClick={() => editor.chain().focus().toggleBulletList().run()}><List /></ToolbarButton>
      <ToolbarButton label="Numbered list" active={editor.isActive('orderedList')} onClick={() => editor.chain().focus().toggleOrderedList().run()}><ListOrdered /></ToolbarButton>
      <ToolbarButton label="Blockquote" active={editor.isActive('blockquote')} onClick={() => editor.chain().focus().toggleBlockquote().run()}><Quote /></ToolbarButton>
      <ToolbarButton label="Code block" active={editor.isActive('codeBlock')} onClick={() => editor.chain().focus().toggleCodeBlock().run()}><Code2 /></ToolbarButton>
      <ToolbarButton label="Horizontal divider" onClick={() => editor.chain().focus().setHorizontalRule().run()}><RemoveFormatting /></ToolbarButton>

      <span className="toolbar-divider" />
      <ToolbarButton label="Align left" active={editor.isActive({ textAlign: 'left' })} onClick={() => editor.chain().focus().setTextAlign('left').run()}><AlignLeft /></ToolbarButton>
      <ToolbarButton label="Align center" active={editor.isActive({ textAlign: 'center' })} onClick={() => editor.chain().focus().setTextAlign('center').run()}><AlignCenter /></ToolbarButton>
      <ToolbarButton label="Align right" active={editor.isActive({ textAlign: 'right' })} onClick={() => editor.chain().focus().setTextAlign('right').run()}><AlignRight /></ToolbarButton>
      <ToolbarButton label="Align justify" active={editor.isActive({ textAlign: 'justify' })} onClick={() => editor.chain().focus().setTextAlign('justify').run()}><AlignJustify /></ToolbarButton>

      <span className="toolbar-divider" />
      <ToolbarButton label="Add link" active={editor.isActive('link')} onClick={setLink}><Link2 /></ToolbarButton>
      <ToolbarButton label="Insert table" onClick={() => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}><Table2 /></ToolbarButton>
      <ToolbarButton label="Insert image" onClick={() => imageInputRef.current?.click()}><ImagePlus /></ToolbarButton>
      <input ref={imageInputRef} className="sr-only" type="file" accept="image/jpeg,image/png,image/gif,image/webp" onChange={handleImage} />

      <span className="toolbar-divider" />
      <ToolbarButton label="Undo" disabled={!editor.can().undo()} onClick={() => editor.chain().focus().undo().run()}><Undo2 /></ToolbarButton>
      <ToolbarButton label="Redo" disabled={!editor.can().redo()} onClick={() => editor.chain().focus().redo().run()}><Redo2 /></ToolbarButton>

      <span className="toolbar-divider" />
      <ToolbarButton label="Heading 1" active={editor.isActive('heading', { level: 1 })} onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}><Heading1 /></ToolbarButton>
      <ToolbarButton label="Heading 2" active={editor.isActive('heading', { level: 2 })} onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}><Heading2 /></ToolbarButton>
      <ToolbarButton label="Heading 3" active={editor.isActive('heading', { level: 3 })} onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}><Heading3 /></ToolbarButton>
    </div>
  )
}
