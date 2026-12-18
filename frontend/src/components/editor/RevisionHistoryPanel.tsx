import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, GitCompareArrows, History, RotateCcw, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import {
  ApiError,
  revisionApi,
  type DocumentChange,
  type DocumentRecord,
  type DocumentRevisionRecord,
} from '../../lib/api'
import { extractDocumentText, normalizeDocumentJson } from '../../lib/document-json'

interface RevisionHistoryPanelProps {
  documentId: string
  currentRevision: number
  onClose: () => void
  onRestored: (document: DocumentRecord) => void
}

type PanelMode = 'history' | 'view' | 'compare'

function formatDate(value: string): string {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value))
}

function formatValue(value: unknown): string {
  if (value === undefined) return 'Not present'
  if (typeof value === 'string') return value
  return JSON.stringify(value, null, 2)
}

function RevisionPreview({ revision }: { revision: DocumentRevisionRecord }) {
  const text = extractDocumentText(normalizeDocumentJson(revision.content))
  return (
    <div className="revision-preview">
      <div className="revision-preview-heading">
        <span>Revision {revision.revision}</span>
        <small>{revision.editorName} · {formatDate(revision.createdAt)}</small>
      </div>
      <pre>{text || '(Empty document)'}</pre>
    </div>
  )
}

function ChangeGroup({
  title,
  tone,
  changes,
}: {
  title: string
  tone: string
  changes: DocumentChange[]
}) {
  if (changes.length === 0) return null
  return (
    <section className={`revision-change-group revision-change-${tone}`}>
      <h4>{title} ({changes.length})</h4>
      {changes.map((change, index) => (
        <article key={`${change.changeType}-${change.nodeId ?? ''}-${change.field ?? ''}-${index}`}>
          <div className="revision-change-meta">
            <strong>{change.nodeType}</strong>
            {change.nodeId && <code>{change.nodeId}</code>}
            {change.field && <span>{change.field}</span>}
          </div>
          {change.changeType === 'modified' && (
            <div className="revision-change-values">
              <div><small>Previous</small><pre>{formatValue(change.oldValue)}</pre></div>
              <div><small>Current</small><pre>{formatValue(change.newValue)}</pre></div>
            </div>
          )}
          {change.changeType === 'inserted' && (
            <pre>{formatValue(change.newValue)}</pre>
          )}
          {change.changeType === 'deleted' && (
            <pre>{formatValue(change.oldValue)}</pre>
          )}
          {change.changeType === 'moved' && (
            <p>
              {change.oldPath?.join(' / ')} → {change.newPath?.join(' / ')}
            </p>
          )}
          {change.changeType === 'ambiguous' && (
            <p>
              {change.candidates?.length ?? 0} possible matches. Review the source document before applying changes.
            </p>
          )}
        </article>
      ))}
    </section>
  )
}

function ComparisonView({
  changes,
  ambiguousMatches,
}: {
  changes: DocumentChange[]
  ambiguousMatches: number
}) {
  const groups = useMemo(() => ({
    inserted: changes.filter((change) => change.changeType === 'inserted'),
    deleted: changes.filter((change) => change.changeType === 'deleted'),
    modified: changes.filter((change) => change.changeType === 'modified'),
    moved: changes.filter((change) => change.changeType === 'moved'),
    ambiguous: changes.filter((change) => change.changeType === 'ambiguous'),
  }), [changes])

  return (
    <div className="revision-comparison">
      <div className="revision-comparison-labels">
        <span>Previous version</span>
        <span>Current or selected version</span>
      </div>
      {ambiguousMatches > 0 && (
        <div className="revision-comparison-warning" role="alert">
          {ambiguousMatches} ambiguous match{ambiguousMatches === 1 ? '' : 'es'} found. No confident match was invented.
        </div>
      )}
      {changes.length === 0 && <div className="revision-empty">The selected revisions contain the same structure.</div>}
      <ChangeGroup title="Added content" tone="added" changes={groups.inserted} />
      <ChangeGroup title="Deleted content" tone="deleted" changes={groups.deleted} />
      <ChangeGroup title="Modified content" tone="modified" changes={groups.modified} />
      <ChangeGroup title="Moved content" tone="moved" changes={groups.moved} />
      <ChangeGroup title="Ambiguous matches" tone="ambiguous" changes={groups.ambiguous} />
    </div>
  )
}

export function RevisionHistoryPanel({
  documentId,
  currentRevision,
  onClose,
  onRestored,
}: RevisionHistoryPanelProps) {
  const queryClient = useQueryClient()
  const [mode, setMode] = useState<PanelMode>('history')
  const [previousRevisionId, setPreviousRevisionId] = useState('')
  const [currentRevisionId, setCurrentRevisionId] = useState('')

  const historyQuery = useQuery({
    queryKey: ['document-revisions', documentId],
    queryFn: () => revisionApi.list(documentId, 1, 100),
  })

  const viewMutation = useMutation({
    mutationFn: (revisionId: string) => revisionApi.get(documentId, revisionId),
    onSuccess: () => setMode('view'),
  })

  const compareMutation = useMutation({
    mutationFn: () => revisionApi.compare(documentId, {
      previousRevisionId,
      currentRevisionId,
    }),
  })

  const restoreMutation = useMutation({
    mutationFn: (revisionId: string) => revisionApi.restore(documentId, revisionId, {
      expectedRevision: currentRevision,
    }),
    onSuccess: ({ document }) => {
      queryClient.invalidateQueries({ queryKey: ['document-revisions', documentId] })
      queryClient.invalidateQueries({ queryKey: ['document'] })
      onRestored(document)
    },
  })

  const revisions = historyQuery.data?.revisions ?? []

  function openCompare(revision?: DocumentRevisionRecord) {
    const current = revision ?? revisions.find((entry) => entry.revision === currentRevision)
    const previous = revisions
      .filter((entry) => entry.revision < (current?.revision ?? currentRevision))
      .sort((a, b) => b.revision - a.revision)[0]
    setPreviousRevisionId(previous?.id ?? '')
    setCurrentRevisionId(current?.id ?? '')
    setMode('compare')
  }

  function restore(revision: DocumentRevisionRecord) {
    if (!window.confirm(`Restore revision ${revision.revision}? A new revision will be created.`)) return
    restoreMutation.mutate(revision.id)
  }

  return (
    <aside className="revision-history-panel" aria-label="Document revision history">
      <header>
        <div>
          {mode !== 'history' && (
            <button type="button" className="revision-back" onClick={() => setMode('history')}>
              <ArrowLeft /> Back
            </button>
          )}
          <h2><History /> Version history</h2>
        </div>
        <button type="button" className="revision-close" aria-label="Close version history" onClick={onClose}>
          <X />
        </button>
      </header>

      {mode === 'history' && (
        <div className="revision-history-content">
          {historyQuery.isPending && <div className="revision-loading">Loading revisions…</div>}
          {historyQuery.isError && (
            <div className="revision-error" role="alert">
              <p>{historyQuery.error.message}</p>
              <button type="button" onClick={() => void historyQuery.refetch()}>Try again</button>
            </div>
          )}
          {!historyQuery.isPending && !historyQuery.isError && revisions.length === 0 && (
            <div className="revision-empty">No revisions have been saved yet.</div>
          )}
          {!historyQuery.isPending && revisions.map((revision) => (
            <article className="revision-card" key={revision.id}>
              <div className="revision-card-heading">
                <strong>Revision {revision.revision}</strong>
                {revision.revision === currentRevision && <span>Current</span>}
              </div>
              <p>{revision.editorName}</p>
              <time dateTime={revision.createdAt}>{formatDate(revision.createdAt)}</time>
              {revision.changeSummary && <small>{revision.changeSummary}</small>}
              <div className="revision-card-actions">
                <button type="button" onClick={() => viewMutation.mutate(revision.id)}>View</button>
                <button type="button" onClick={() => openCompare(revision)}>
                  <GitCompareArrows /> Compare
                </button>
                <button
                  type="button"
                  disabled={revision.revision === currentRevision || restoreMutation.isPending}
                  onClick={() => restore(revision)}
                >
                  <RotateCcw /> Restore
                </button>
              </div>
            </article>
          ))}
          {restoreMutation.isError && (
            <div className="revision-error" role="alert">
              {restoreMutation.error instanceof ApiError
                ? restoreMutation.error.message
                : 'The revision could not be restored.'}
            </div>
          )}
          {restoreMutation.isSuccess && (
            <div className="revision-success" role="status">Revision restored successfully.</div>
          )}
        </div>
      )}

      {mode === 'view' && (
        <div className="revision-history-content">
          {viewMutation.isPending && <div className="revision-loading">Loading version…</div>}
          {viewMutation.isError && <div className="revision-error" role="alert">{viewMutation.error.message}</div>}
          {viewMutation.data && <RevisionPreview revision={viewMutation.data.revision} />}
        </div>
      )}

      {mode === 'compare' && (
        <div className="revision-history-content">
          <div className="revision-compare-controls">
            <label>
              Previous version
              <select value={previousRevisionId} onChange={(event) => setPreviousRevisionId(event.target.value)}>
                <option value="">Select revision</option>
                {revisions.map((revision) => (
                  <option key={revision.id} value={revision.id}>Revision {revision.revision}</option>
                ))}
              </select>
            </label>
            <label>
              Current or selected version
              <select value={currentRevisionId} onChange={(event) => setCurrentRevisionId(event.target.value)}>
                <option value="">Select revision</option>
                {revisions.map((revision) => (
                  <option key={revision.id} value={revision.id}>Revision {revision.revision}</option>
                ))}
              </select>
            </label>
            <button
              type="button"
              disabled={!previousRevisionId || !currentRevisionId || compareMutation.isPending}
              onClick={() => compareMutation.mutate()}
            >
              <GitCompareArrows /> Compare versions
            </button>
          </div>
          {compareMutation.isPending && <div className="revision-loading">Comparing revisions…</div>}
          {compareMutation.isError && (
            <div className="revision-error" role="alert">{compareMutation.error.message}</div>
          )}
          {compareMutation.data && (
            <ComparisonView
              changes={compareMutation.data.comparison.changes}
              ambiguousMatches={compareMutation.data.comparison.ambiguousMatches}
            />
          )}
        </div>
      )}
    </aside>
  )
}
