import CharacterCount from '@tiptap/extension-character-count'
import Collaboration from '@tiptap/extension-collaboration'
import CollaborationCursor from '@tiptap/extension-collaboration-cursor'
import Color from '@tiptap/extension-color'
import Highlight from '@tiptap/extension-highlight'
import Image from '@tiptap/extension-image'
import Link from '@tiptap/extension-link'
import { Table } from '@tiptap/extension-table'
import TableCell from '@tiptap/extension-table-cell'
import TableHeader from '@tiptap/extension-table-header'
import TableRow from '@tiptap/extension-table-row'
import TextAlign from '@tiptap/extension-text-align'
import { TextStyle } from '@tiptap/extension-text-style'
import Underline from '@tiptap/extension-underline'
import { EditorContent, useEditor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, ChevronDown, Download, GitCompareArrows, History, MessageSquareText, MoreHorizontal, RefreshCw } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link as RouterLink, useNavigate, useOutletContext, useParams } from 'react-router-dom'
import { EditorToolbar } from '../../components/editor/EditorToolbar'
import {
  CollaborationPanel,
  CollaboratorAvatarGroup,
  ConnectionIndicator,
} from '../../components/editor/CollaborationPanel'
import { DocumentReviewPanel } from '../../components/editor/DocumentReviewPanel'
import { NodeIdentity } from '../../components/editor/NodeIdentity'
import { RevisionHistoryPanel } from '../../components/editor/RevisionHistoryPanel'
import type { DashboardOutletContext } from '../../components/layout/DashboardLayout'
import {
  ApiError,
  documentApi,
  type DocumentRecord,
} from '../../lib/api'
import {
  emptyDocumentJson,
  normalizeDocumentJson,
  serializeDocumentJson,
  validateDocumentJson,
  type DocumentNode,
} from '../../lib/document-json'
import { buildDocumentHtml } from '../../lib/document-export'
import { useCollaboration } from '../../lib/useCollaboration'

type SaveStatus = 'unsaved' | 'saving' | 'saved' | 'failed' | 'stale'

function formatSavedTime(value?: string): string {
  if (!value) return 'Not saved yet'
  return `Saved ${new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(value))}`
}

function colorForUser(userId: string): string {
  const palette = ['#4263eb', '#9b51e0', '#d97706', '#059669', '#db2777', '#0284c7']
  let hash = 0
  for (let index = 0; index < userId.length; index += 1) {
    hash = ((hash << 5) - hash + userId.charCodeAt(index)) | 0
  }
  return palette[Math.abs(hash) % palette.length] ?? palette[0]!
}

export function DocumentEditorPage() {
  const { documentId } = useParams<{ documentId?: string }>()
  const { user, currentWorkspace } = useOutletContext<DashboardOutletContext>()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const workspaceId = currentWorkspace?.id
  const collaboration = useCollaboration({
    workspaceId,
    documentId,
    userId: user.id,
    userName: user.fullName,
  })
  const provider = collaboration.provider
  const [title, setTitle] = useState('Untitled document')
  const [draft, setDraft] = useState<DocumentNode>(emptyDocumentJson())
  const [dirty, setDirty] = useState(false)
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('unsaved')
  const [saveError, setSaveError] = useState('')
  const [lastSaved, setLastSaved] = useState<string>()
  const [revision, setRevision] = useState(1)
  const [moreOpen, setMoreOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [reviewOpen, setReviewOpen] = useState(false)
  const [toolbarError, setToolbarError] = useState('')
  const draftRef = useRef<DocumentNode>(emptyDocumentJson())
  const titleRef = useRef('Untitled document')
  const revisionRef = useRef(1)
  const dirtyRef = useRef(false)
  const savingRef = useRef(false)
  const loadingRef = useRef(false)
  const initializedRef = useRef(false)
  const createStartedRef = useRef(false)

  const extensions = useMemo(() => [
    StarterKit,
    Underline,
    Link.configure({
      openOnClick: false,
      autolink: true,
      HTMLAttributes: { rel: 'noopener noreferrer', target: '_blank' },
    }),
    TextStyle,
    Color,
    Highlight.configure({ multicolor: true }),
    TextAlign.configure({ types: ['heading', 'paragraph'] }),
    Table.configure({ resizable: true }),
    TableRow,
    TableHeader,
    TableCell,
    Image.configure({ allowBase64: true }),
    CharacterCount,
    NodeIdentity,
    ...(provider
      ? [
          Collaboration.configure({ document: provider.ydoc, field: 'default' }),
          CollaborationCursor.configure({
            provider,
            user: {
              name: user.fullName,
              color: colorForUser(user.id),
            },
          }),
        ]
      : []),
  ], [provider, user.fullName, user.id])

  const editor = useEditor({
    immediatelyRender: false,
    extensions,
    content: emptyDocumentJson(),
    shouldRerenderOnTransaction: true,
    editorProps: {
      attributes: {
        class: 'document-editor',
        'aria-label': 'Document editor',
      },
    },
    onUpdate: ({ editor: updatedEditor }) => {
      if (loadingRef.current) return
      const result = validateDocumentJson(updatedEditor.getJSON())
      if (!result.valid) return
      const normalized = normalizeDocumentJson(result.document)
      draftRef.current = normalized
      setDraft(normalized)
      dirtyRef.current = true
      setDirty(true)
      setSaveStatus('unsaved')
      provider?.updatePresence('editing')
    },
  }, [extensions])

  const documentQuery = useQuery({
    queryKey: ['document', workspaceId, documentId],
    queryFn: () => documentApi.get(workspaceId!, documentId!),
    enabled: Boolean(workspaceId && documentId),
  })

  const createMutation = useMutation({
    mutationFn: () => documentApi.create(workspaceId!, { title: 'Untitled document' }),
  })

  useEffect(() => {
    if (!workspaceId || documentId || createStartedRef.current) return
    createStartedRef.current = true
    void createMutation.mutateAsync().then(({ document }) => {
      navigate(`/workspace/documents/${document.id}`, { replace: true })
    })
  }, [createMutation, documentId, navigate, workspaceId])

  useEffect(() => {
    initializedRef.current = false
    dirtyRef.current = false
  }, [documentId])

  useEffect(() => {
    if (!editor || !documentQuery.data || initializedRef.current) return
    const record = documentQuery.data.document
    if (!provider) {
      const normalized = normalizeDocumentJson(record.content)
      loadingRef.current = true
      editor.commands.setContent(normalized)
      loadingRef.current = false
      draftRef.current = normalized
      setDraft(normalized)
    }
    titleRef.current = record.title
    setTitle(record.title)
    revisionRef.current = record.revision
    setRevision(record.revision)
    setLastSaved(record.updatedAt)
    setSaveStatus('saved')
    initializedRef.current = true
  }, [documentQuery.data, editor, provider])

  useEffect(() => {
    if (!provider) return
    const unsubscribeSyncStart = provider.onSyncStart(() => {
      loadingRef.current = true
    })
    const unsubscribeSync = provider.onSync((payload) => {
      loadingRef.current = false
      revisionRef.current = payload.revision
      setRevision(payload.revision)
      setLastSaved(payload.updatedAt)
      dirtyRef.current = false
      setDirty(false)
      setSaveStatus('saved')
    })
    const unsubscribePersisted = provider.onPersisted((payload) => {
      revisionRef.current = payload.revision
      setRevision(payload.revision)
      setLastSaved(payload.updatedAt)
      dirtyRef.current = false
      setDirty(false)
      setSaveStatus('saved')
    })
    return () => {
      unsubscribeSyncStart()
      unsubscribeSync()
      unsubscribePersisted()
    }
  }, [provider])

  useEffect(() => {
    if (!editor || !provider) return
    const handleFocus = () => provider.updatePresence('editing')
    const handleBlur = () => provider.updatePresence('viewing')
    editor.on('focus', handleFocus)
    editor.on('blur', handleBlur)
    return () => {
      editor.off('focus', handleFocus)
      editor.off('blur', handleBlur)
    }
  }, [editor, provider])

  const saveDraft = useCallback(async () => {
    if (provider || !workspaceId || !documentId || savingRef.current || !dirtyRef.current) return
    savingRef.current = true
    setSaveStatus('saving')
    setSaveError('')
    const snapshot = draftRef.current
    const snapshotTitle = titleRef.current
    const expectedRevision = revisionRef.current

    try {
      const { document } = await documentApi.update(workspaceId, documentId, {
        title: snapshotTitle,
        content: snapshot,
        expectedRevision,
      })
      revisionRef.current = document.revision
      setRevision(document.revision)
      queryClient.setQueryData<{ document: DocumentRecord }>(
        ['document', workspaceId, documentId],
        { document },
      )
      const stillCurrent = JSON.stringify(draftRef.current) === JSON.stringify(snapshot)
        && titleRef.current === snapshotTitle
      if (stillCurrent) {
        dirtyRef.current = false
        setDirty(false)
        setSaveStatus('saved')
        setLastSaved(document.updatedAt)
      } else {
        setSaveStatus('unsaved')
      }
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        setSaveStatus('stale')
        setSaveError('This document changed elsewhere. Reload before saving again.')
      } else {
        setSaveStatus('failed')
        setSaveError(error instanceof ApiError ? error.message : 'The document could not be saved.')
      }
    } finally {
      savingRef.current = false
    }
  }, [documentId, provider, queryClient, workspaceId])

  useEffect(() => {
    if (provider || !dirty || saveStatus === 'saving') return
    const timer = window.setTimeout(() => void saveDraft(), 900)
    return () => window.clearTimeout(timer)
  }, [dirty, draft, provider, saveDraft, saveStatus, title])

  function handleTitleChange(value: string) {
    titleRef.current = value
    setTitle(value)
    dirtyRef.current = true
    setDirty(true)
    setSaveStatus('unsaved')
  }

  function downloadJson() {
    const blob = new Blob([serializeDocumentJson(draftRef.current)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const anchor = window.document.createElement('a')
    anchor.href = url
    anchor.download = `${titleRef.current || 'document'}.json`
    anchor.click()
    URL.revokeObjectURL(url)
  }

  function downloadHtml() {
    if (!editor) return
    const blob = new Blob([buildDocumentHtml(titleRef.current, editor.getHTML())], { type: 'text/html;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = window.document.createElement('a')
    anchor.href = url
    anchor.download = `${titleRef.current || 'document'}.html`
    anchor.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    setMoreOpen(false)
  }

  function printPdf() {
    if (!editor) return
    const printWindow = window.open('', '_blank')
    if (!printWindow) {
      setToolbarError('Allow pop-ups to print or save this document as a PDF.')
      return
    }
    printWindow.document.open()
    printWindow.document.write(buildDocumentHtml(titleRef.current, editor.getHTML()))
    printWindow.document.close()
    printWindow.addEventListener('load', () => printWindow.print(), { once: true })
    setMoreOpen(false)
  }

  const handleRestored = useCallback((document: DocumentRecord) => {
    if (!editor) return
    if (provider) {
      provider.refreshDocument()
    } else {
      const normalized = normalizeDocumentJson(document.content)
      loadingRef.current = true
      editor.commands.setContent(normalized)
      loadingRef.current = false
      draftRef.current = normalized
      setDraft(normalized)
    }
    titleRef.current = document.title
    setTitle(document.title)
    revisionRef.current = document.revision
    setRevision(document.revision)
    dirtyRef.current = false
    setDirty(false)
    setSaveStatus('saved')
    setLastSaved(document.updatedAt)
    setHistoryOpen(false)
    queryClient.setQueryData<{ document: DocumentRecord }>(
      ['document', workspaceId, documentId],
      { document },
    )
  }, [documentId, editor, provider, queryClient, workspaceId])

  const text = editor?.getText() ?? ''
  const wordCount = text.trim() ? text.trim().split(/\s+/).length : 0
  const characterCount = text.length
  const statusLabel = saveStatus === 'saving'
    ? 'Saving…'
    : saveStatus === 'saved'
      ? 'Saved'
      : saveStatus === 'failed'
        ? 'Save failed'
        : saveStatus === 'stale'
          ? 'Changed elsewhere'
          : 'Unsaved changes'

  if (!workspaceId) {
    return <div className="editor-loading">Loading workspace…</div>
  }

  if (documentId && documentQuery.isPending) {
    return <div className="editor-loading">Loading document…</div>
  }

  if (documentId && documentQuery.isError) {
    return (
      <div className="editor-error" role="alert">
        <p>{documentQuery.error.message}</p>
        <button type="button" className="button button-secondary" onClick={() => void documentQuery.refetch()}>
          Try again
        </button>
      </div>
    )
  }

  if (!documentId && createMutation.isError) {
    return (
      <div className="editor-error" role="alert">
        <p>{createMutation.error.message}</p>
        <button type="button" className="button button-secondary" onClick={() => {
          createStartedRef.current = false
          void createMutation.mutateAsync().then(({ document }) => {
            navigate(`/workspace/documents/${document.id}`, { replace: true })
          })
        }}>
          Try again
        </button>
      </div>
    )
  }

  return (
    <div className="editor-page">
      <header className="editor-topbar">
        <RouterLink className="editor-back" to="/dashboard" aria-label="Back to workspace">
          <ArrowLeft />
          <span>Workspace</span>
        </RouterLink>
        <input
          className="editor-title"
          value={title}
          maxLength={200}
          aria-label="Document title"
          onChange={(event) => handleTitleChange(event.target.value)}
        />
        <CollaboratorAvatarGroup
          presence={collaboration.presence}
          currentUserId={user.id}
        />
        <ConnectionIndicator status={collaboration.status} />
        <div className={`save-state save-state-${saveStatus}`} role="status">
          <span className="save-state-dot" />
          <span>{statusLabel}</span>
          <small>{formatSavedTime(lastSaved)}</small>
        </div>
        {documentId && (
          <RouterLink
            className="editor-history-button"
            to={`/workspace/documents/${documentId}/conflicts`}
          >
            <GitCompareArrows />
            <span>Merge</span>
          </RouterLink>
        )}
        {documentId && (
          <button
            type="button"
            className="editor-history-button"
            aria-expanded={reviewOpen}
            onClick={() => setReviewOpen((open) => !open)}
          >
            <MessageSquareText />
            <span>Review</span>
          </button>
        )}
        <button
          type="button"
          className="editor-history-button"
          aria-label="Open version history"
          onClick={() => setHistoryOpen(true)}
        >
          <History />
          <span>History</span>
        </button>
        <div className="editor-more">
          <button type="button" className="editor-more-button" aria-expanded={moreOpen} onClick={() => setMoreOpen((open) => !open)}>
            <MoreHorizontal />
            <ChevronDown />
          </button>
          {moreOpen && (
            <div className="editor-more-menu">
              <button type="button" onClick={downloadJson}><Download /> Download JSON</button>
              <button type="button" onClick={downloadHtml}><Download /> Export HTML</button>
              <button type="button" onClick={printPdf}><Download /> Print / Save as PDF</button>
              {saveStatus === 'stale' && (
                <button type="button" onClick={() => window.location.reload()}><RefreshCw /> Reload document</button>
              )}
            </div>
          )}
        </div>
      </header>

      <EditorToolbar editor={editor} onError={setToolbarError} />
      {toolbarError && (
        <div className="editor-toolbar-error" role="alert">
          {toolbarError}
          <button type="button" onClick={() => setToolbarError('')}>Dismiss</button>
        </div>
      )}
      {saveStatus === 'failed' && (
        <div className="editor-save-error" role="alert">
          <span>{saveError}</span>
          <button type="button" onClick={() => void saveDraft()}>Retry save</button>
        </div>
      )}

      <main className="editor-canvas">
        <div className="editor-layout">
          <div className="editor-page-sheet">
            <EditorContent editor={editor} />
          </div>
          {reviewOpen && documentId
            ? <DocumentReviewPanel documentId={documentId} revision={revision} editor={editor} onClose={() => setReviewOpen(false)} />
            : (
              <CollaborationPanel
                presence={collaboration.presence}
                currentUserId={user.id}
                documentTitle={title}
                status={collaboration.status}
                error={collaboration.error}
                onClearError={collaboration.clearError}
              />
            )}
        </div>
      </main>

      <footer className="editor-footer">
        <span>{wordCount} words</span>
        <span>{characterCount} characters</span>
        <span>Revision {revision}</span>
      </footer>

      {historyOpen && documentId && (
        <RevisionHistoryPanel
          documentId={documentId}
          currentRevision={revision}
          onClose={() => setHistoryOpen(false)}
          onRestored={handleRestored}
        />
      )}
    </div>
  )
}
