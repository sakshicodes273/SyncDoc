import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, ChevronLeft, ChevronRight, GitCompareArrows, Sparkles } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link as RouterLink, useOutletContext, useParams } from 'react-router-dom'
import type { DashboardOutletContext } from '../../components/layout/DashboardLayout'
import {
  documentApi,
  mergeApi,
  revisionApi,
  type MergeConflict,
  type MergeResolution,
} from '../../lib/api'

type ResolutionChoice = MergeResolution['choice']

function formatValue(value: unknown): string {
  if (value === undefined || value === null) return 'Not present'
  if (typeof value === 'string') return value
  return JSON.stringify(value, null, 2)
}

function ValuePanel({
  label,
  value,
  compare,
}: {
  label: string
  value: unknown
  compare: unknown
}) {
  const text = formatValue(value)
  const comparison = formatValue(compare)
  const differs = text !== comparison
  return (
    <section className="conflict-value-panel">
      <small>{label}</small>
      <pre>{differs ? <mark>{text}</mark> : text}</pre>
    </section>
  )
}

export function ConflictResolutionCenterPage() {
  const { documentId } = useParams<{ documentId?: string }>()
  const { currentWorkspace } = useOutletContext<DashboardOutletContext>()
  const queryClient = useQueryClient()
  const workspaceId = currentWorkspace?.id
  const [baseRevisionId, setBaseRevisionId] = useState('')
  const [userARevisionId, setUserARevisionId] = useState('')
  const [userBRevisionId, setUserBRevisionId] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const [resolutionChoices, setResolutionChoices] = useState<Record<string, ResolutionChoice>>({})
  const [manualValues, setManualValues] = useState<Record<string, string>>({})
  const [manualError, setManualError] = useState('')

  const documentQuery = useQuery({
    queryKey: ['document', workspaceId, documentId],
    queryFn: () => documentApi.get(workspaceId!, documentId!),
    enabled: Boolean(workspaceId && documentId),
  })

  const revisionsQuery = useQuery({
    queryKey: ['document-revisions', documentId],
    queryFn: () => revisionApi.list(documentId!, 1, 100),
    enabled: Boolean(documentId),
  })

  useEffect(() => {
    const revisions = revisionsQuery.data?.revisions ?? []
    if (revisions.length === 0) return
    const current = revisions.find((revision) => revision.revision === documentQuery.data?.document.revision)
    const previous = revisions
      .filter((revision) => revision.revision < (current?.revision ?? 0))
      .sort((a, b) => b.revision - a.revision)[0]
    if (!baseRevisionId) setBaseRevisionId(previous?.id ?? revisions.at(-1)?.id ?? '')
    if (!userARevisionId) setUserARevisionId(current?.id ?? revisions[0]?.id ?? '')
    if (!userBRevisionId) setUserBRevisionId(previous?.id ?? revisions.at(-1)?.id ?? '')
  }, [baseRevisionId, documentQuery.data?.document.revision, revisionsQuery.data?.revisions, userARevisionId, userBRevisionId])

  const previewMutation = useMutation({
    mutationFn: () => mergeApi.preview(documentId!, {
      baseRevisionId,
      userARevisionId,
      userBRevisionId,
    }),
    onSuccess: () => {
      setActiveIndex(0)
      setResolutionChoices({})
      setManualValues({})
      setManualError('')
    },
  })

  const resolveMutation = useMutation({
    mutationFn: (resolutions: MergeResolution[]) => mergeApi.resolve(documentId!, {
      baseRevisionId,
      userARevisionId,
      userBRevisionId,
      expectedRevision: documentQuery.data!.document.revision,
      resolutions,
    }),
    onSuccess: ({ document }) => {
      queryClient.setQueryData(['document', workspaceId, documentId], { document })
      queryClient.invalidateQueries({ queryKey: ['document-revisions', documentId] })
    },
  })

  const conflicts = useMemo(
    () => previewMutation.data?.conflicts ?? [],
    [previewMutation.data?.conflicts],
  )
  const activeConflict = conflicts[activeIndex]
  const resolvedCount = conflicts.filter((conflict) =>
    Boolean(resolutionChoices[conflict.id])).length
  const allResolved = conflicts.every((conflict) => Boolean(resolutionChoices[conflict.id]))

  const revisions = revisionsQuery.data?.revisions ?? []
  const documentTitle = documentQuery.data?.document.title ?? 'Document'
  const previewReady = Boolean(baseRevisionId && userARevisionId && userBRevisionId)
  const errorMessage = previewMutation.isError
    ? previewMutation.error.message
    : resolveMutation.isError
      ? resolveMutation.error.message
      : ''

  const resolutions = useMemo(() => conflicts.flatMap((conflict): MergeResolution[] => {
    const choice = resolutionChoices[conflict.id]
    if (!choice) return []
    if (choice !== 'manual') return [{ conflictId: conflict.id, choice }]
    const raw = manualValues[conflict.id] ?? ''
    if (conflict.conflictType === 'text') {
      return [{ conflictId: conflict.id, choice, manualValue: raw }]
    }
    try {
      return [{ conflictId: conflict.id, choice, manualValue: JSON.parse(raw) }]
    } catch {
      return []
    }
  }), [conflicts, manualValues, resolutionChoices])

  function setChoice(conflict: MergeConflict, choice: ResolutionChoice) {
    setResolutionChoices((current) => ({ ...current, [conflict.id]: choice }))
    if (choice === 'manual' && manualValues[conflict.id] === undefined) {
      setManualValues((current) => ({
        ...current,
        [conflict.id]: conflict.conflictType === 'text'
          ? formatValue(conflict.baseValue)
          : formatValue(conflict.baseValue),
      }))
    }
  }

  function confirmMerge() {
    if (!allResolved) return
    if (resolutions.length !== conflicts.length) {
      setManualError('Manual resolutions must contain valid JSON, except text edits.')
      return
    }
    setManualError('')
    resolveMutation.mutate(resolutions)
  }

  if (!workspaceId || !documentId) {
    return <div className="conflict-center-loading">Loading workspace…</div>
  }

  if (documentQuery.isPending || revisionsQuery.isPending) {
    return <div className="conflict-center-loading">Loading merge revisions…</div>
  }

  if (documentQuery.isError || revisionsQuery.isError) {
    return (
      <div className="conflict-center-error" role="alert">
        <p>{documentQuery.error?.message ?? revisionsQuery.error?.message}</p>
        <button type="button" onClick={() => {
          void documentQuery.refetch()
          void revisionsQuery.refetch()
        }}>Try again</button>
      </div>
    )
  }

  return (
    <main className="conflict-center">
      <header className="conflict-center-header">
        <RouterLink to={`/workspace/documents/${documentId}`} className="conflict-center-back">
          <ArrowLeft /> Back to document
        </RouterLink>
        <div>
          <small>Conflict Resolution Center</small>
          <h1>{documentTitle}</h1>
          <p>{conflicts.length} conflict{conflicts.length === 1 ? '' : 's'} found</p>
        </div>
      </header>

      <section className="conflict-source-controls">
        <label>Common base
          <select value={baseRevisionId} onChange={(event) => setBaseRevisionId(event.target.value)}>
            {revisions.map((revision) => (
              <option key={revision.id} value={revision.id}>Revision {revision.revision}</option>
            ))}
          </select>
        </label>
        <label>User A
          <select value={userARevisionId} onChange={(event) => setUserARevisionId(event.target.value)}>
            {revisions.map((revision) => (
              <option key={revision.id} value={revision.id}>Revision {revision.revision}</option>
            ))}
          </select>
        </label>
        <label>User B
          <select value={userBRevisionId} onChange={(event) => setUserBRevisionId(event.target.value)}>
            {revisions.map((revision) => (
              <option key={revision.id} value={revision.id}>Revision {revision.revision}</option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="button button-primary"
          disabled={!previewReady || previewMutation.isPending}
          onClick={() => previewMutation.mutate()}
        >
          <GitCompareArrows /> {previewMutation.isPending ? 'Building preview…' : 'Build merge preview'}
        </button>
      </section>

      {errorMessage && <div className="conflict-center-error" role="alert">{errorMessage}</div>}
      {manualError && <div className="conflict-center-error" role="alert">{manualError}</div>}

      {!previewMutation.data && !previewMutation.isPending && (
        <div className="conflict-center-empty">
          <Sparkles />
          <h2>Choose three revisions to begin</h2>
          <p>SyncDoc compares both branches against the same base and only stops for genuine conflicts.</p>
        </div>
      )}

      {previewMutation.isPending && <div className="conflict-center-loading">Comparing revisions…</div>}

      {previewMutation.data && conflicts.length === 0 && (
        <div className="conflict-center-empty conflict-center-success">
          <Sparkles />
          <h2>No conflicts found</h2>
          <p>All independent changes can be merged automatically.</p>
          <button
            type="button"
            className="button button-primary"
            disabled={resolveMutation.isPending}
            onClick={() => resolveMutation.mutate([])}
          >
            Confirm merge
          </button>
        </div>
      )}

      {previewMutation.data && activeConflict && (
        <section className="conflict-resolution-layout">
          <div className="conflict-navigation">
            <button
              type="button"
              disabled={activeIndex === 0}
              onClick={() => setActiveIndex((index) => index - 1)}
            >
              <ChevronLeft /> Previous
            </button>
            <span>{activeIndex + 1} of {conflicts.length}</span>
            <button
              type="button"
              disabled={activeIndex === conflicts.length - 1}
              onClick={() => setActiveIndex((index) => index + 1)}
            >
              Next <ChevronRight />
            </button>
          </div>

          <article className="conflict-card">
            <div className="conflict-card-heading">
              <div>
                <small>{activeConflict.conflictType.replace('-', ' ')}</small>
                <h2>Node {activeConflict.nodeId}</h2>
              </div>
              <span>{resolutionChoices[activeConflict.id] ? 'Resolved' : 'Needs resolution'}</span>
            </div>

            <div className="conflict-values">
              <ValuePanel label="Base content" value={activeConflict.baseValue} compare={activeConflict.baseValue} />
              <ValuePanel label="User A change" value={activeConflict.userAValue} compare={activeConflict.baseValue} />
              <ValuePanel label="User B change" value={activeConflict.userBValue} compare={activeConflict.baseValue} />
            </div>

            <div className="conflict-resolution-actions">
              <button type="button" onClick={() => setChoice(activeConflict, 'userA')}>
                Use User A
              </button>
              <button type="button" onClick={() => setChoice(activeConflict, 'userB')}>
                Use User B
              </button>
              <button type="button" onClick={() => setChoice(activeConflict, 'manual')}>
                Manual edit
              </button>
            </div>

            {resolutionChoices[activeConflict.id] === 'manual' && (
              <label className="conflict-manual-edit">
                Manual value
                <textarea
                  value={manualValues[activeConflict.id] ?? ''}
                  onChange={(event) => setManualValues((current) => ({
                    ...current,
                    [activeConflict.id]: event.target.value,
                  }))}
                />
                {activeConflict.conflictType !== 'text' && (
                  <small>Enter valid JSON for this non-text conflict.</small>
                )}
              </label>
            )}
          </article>
        </section>
      )}

      {previewMutation.data && (
        <section className="conflict-preview">
          <div>
            <h2>Merge preview</h2>
            <p>{previewMutation.data.independentChanges.length} automatically merged change(s)</p>
          </div>
          <div className="conflict-auto-changes">
            {previewMutation.data.independentChanges.map((change, index) => (
              <span key={`${change.nodeId}-${change.field}-${index}`}>
                {change.source}: {change.field} on {change.nodeId}
              </span>
            ))}
          </div>
          <pre>{JSON.stringify(previewMutation.data.document, null, 2)}</pre>
          <div className="conflict-confirm">
            <span>{resolvedCount} of {conflicts.length} resolved</span>
            <button
              type="button"
              className="button button-primary"
              disabled={!allResolved || resolveMutation.isPending}
              onClick={confirmMerge}
            >
              {resolveMutation.isPending ? 'Applying merge…' : 'Confirm merge'}
            </button>
          </div>
        </section>
      )}

      {resolveMutation.isSuccess && (
        <div className="conflict-center-success" role="status">
          Merge applied as revision {resolveMutation.data.revision?.revision ?? 'new'}.
        </div>
      )}
    </main>
  )
}
