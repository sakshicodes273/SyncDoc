import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { MessageSquareText, Send, Sparkles, X } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import type { Editor } from '@tiptap/core'
import { reviewApi, type CommentRecord, type SuggestionRecord } from '../../lib/api'

interface DocumentReviewPanelProps {
  documentId: string
  revision: number
  editor: Editor | null
  onClose: () => void
}

interface SelectedText {
  text: string
  nodeId: string
}

export function DocumentReviewPanel({ documentId, revision, editor, onClose }: DocumentReviewPanelProps) {
  const queryClient = useQueryClient()
  const [commentText, setCommentText] = useState('')
  const [suggestedText, setSuggestedText] = useState('')
  const [selection, setSelection] = useState<SelectedText>()
  const query = useQuery({
    queryKey: ['document-review-panel', documentId],
    queryFn: async () => {
      const [comments, suggestions] = await Promise.all([
        reviewApi.comments(documentId),
        reviewApi.suggestions(documentId),
      ])
      return { comments: comments.comments, suggestions: suggestions.suggestions }
    },
  })
  const refresh = () => Promise.all([
    queryClient.invalidateQueries({ queryKey: ['document-review-panel', documentId] }),
    queryClient.invalidateQueries({ queryKey: ['document-comments', documentId] }),
    queryClient.invalidateQueries({ queryKey: ['document-suggestions', documentId] }),
  ])
  const addComment = useMutation({
    mutationFn: () => reviewApi.addComment(documentId, { content: commentText }),
    onSuccess: async () => { setCommentText(''); await refresh() },
  })
  const addSuggestion = useMutation({
    mutationFn: () => reviewApi.addSuggestion(documentId, {
      anchor: { nodeId: selection!.nodeId, documentRevision: revision },
      originalContent: selection!.text,
      proposedContent: suggestedText,
      expectedRevision: revision,
    }),
    onSuccess: async () => { setSuggestedText(''); await refresh() },
  })
  const acceptSuggestion = useMutation({ mutationFn: reviewApi.acceptSuggestion, onSuccess: refresh })
  const rejectSuggestion = useMutation({ mutationFn: reviewApi.rejectSuggestion, onSuccess: refresh })

  useEffect(() => {
    if (!editor) return
    const updateSelection = () => {
      const { from, to, empty } = editor.state.selection
      if (empty) {
        setSelection(undefined)
        return
      }
      const text = editor.state.doc.textBetween(from, to, '\n').slice(0, 5000)
      let nodeId = ''
      for (let depth = editor.state.selection.$from.depth; depth > 0; depth -= 1) {
        const id = editor.state.selection.$from.node(depth).attrs.id
        if (typeof id === 'string' && id) {
          nodeId = id
          break
        }
      }
      setSelection(text && nodeId ? { text, nodeId } : undefined)
    }
    editor.on('selectionUpdate', updateSelection)
    updateSelection()
    return () => { editor.off('selectionUpdate', updateSelection) }
  }, [editor])

  function submitComment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    addComment.mutate()
  }

  function submitSuggestion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    addSuggestion.mutate()
  }

  const comments = query.data?.comments ?? []
  const suggestions = query.data?.suggestions ?? []

  return (
    <aside className="document-review-panel" aria-label="Document comments and suggestions">
      <header className="document-review-heading">
        <div><span className="collaboration-eyebrow">DOCUMENT REVIEW</span><h2><MessageSquareText size={17} /> Review</h2></div>
        <button type="button" className="revision-close" aria-label="Close document review" onClick={onClose}><X /></button>
      </header>

      <section className="document-review-compose">
        <h3>Add a comment</h3>
        <form onSubmit={submitComment}>
          <textarea value={commentText} maxLength={5000} required onChange={(event) => setCommentText(event.target.value)} placeholder="Share a thought…" />
          <button className="button button-primary" type="submit" disabled={addComment.isPending || !commentText.trim()}><Send size={14} /> Post comment</button>
        </form>
        {addComment.isError && <p className="workspace-form-error" role="alert">{addComment.error.message}</p>}
      </section>

      <section className="document-review-compose">
        <h3><Sparkles size={15} /> Suggest an edit</h3>
        {selection ? (
          <>
            <blockquote className="review-quote">{selection.text}</blockquote>
            <form onSubmit={submitSuggestion}>
              <textarea value={suggestedText} maxLength={5000} required onChange={(event) => setSuggestedText(event.target.value)} placeholder="Write the suggested replacement…" />
              <button className="button button-primary" type="submit" disabled={addSuggestion.isPending || !suggestedText.trim()}>{addSuggestion.isPending ? 'Sending…' : 'Submit suggestion'}</button>
            </form>
            {addSuggestion.isError && <p className="workspace-form-error" role="alert">{addSuggestion.error.message}</p>}
          </>
        ) : <p className="document-review-hint">Select text in the document to propose a replacement.</p>}
      </section>

      {query.isPending && <div className="revision-loading">Loading discussion…</div>}
      {query.isError && <div className="revision-error" role="alert"><p>{query.error.message}</p><button type="button" onClick={() => void query.refetch()}>Try again</button></div>}
      {query.isSuccess && (
        <>
          <section className="document-review-section">
            <h3>Comments <span>{comments.length}</span></h3>
            {comments.length === 0 && <p className="document-review-hint">No comments yet.</p>}
            {comments.map((comment) => <CompactComment key={comment.id} comment={comment} />)}
          </section>
          <section className="document-review-section">
            <h3>Suggestions <span>{suggestions.length}</span></h3>
            {suggestions.length === 0 && <p className="document-review-hint">No suggestions yet.</p>}
            {suggestions.map((suggestion) => (
              <CompactSuggestion
                key={suggestion.id}
                suggestion={suggestion}
                onAccept={() => acceptSuggestion.mutate(suggestion.id)}
                onReject={() => rejectSuggestion.mutate(suggestion.id)}
                disabled={acceptSuggestion.isPending || rejectSuggestion.isPending}
              />
            ))}
            {(acceptSuggestion.isError || rejectSuggestion.isError) && <p className="workspace-form-error" role="alert">{acceptSuggestion.error?.message ?? rejectSuggestion.error?.message}</p>}
          </section>
        </>
      )}
    </aside>
  )
}

function CompactComment({ comment }: { comment: CommentRecord }) {
  return (
    <article className="document-review-item">
      <div><strong>{comment.authorName}</strong><time>{new Date(comment.createdAt).toLocaleDateString()}</time></div>
      <p>{comment.content}</p>
      {comment.replies.length > 0 && <small>{comment.replies.length} repl{comment.replies.length === 1 ? 'y' : 'ies'}</small>}
    </article>
  )
}

function CompactSuggestion({ suggestion, onAccept, onReject, disabled }: { suggestion: SuggestionRecord; onAccept: () => void; onReject: () => void; disabled: boolean }) {
  return (
    <article className="document-review-item">
      <div><strong>Suggested edit</strong><span className={`review-status review-status-${suggestion.status.toLowerCase()}`}>{suggestion.status.toLowerCase()}</span></div>
      <del>{suggestion.originalContent || 'Empty text'}</del><ins>{suggestion.proposedContent || 'Empty text'}</ins>
      {suggestion.status === 'PENDING' && <div className="document-review-actions"><button type="button" disabled={disabled} onClick={onReject}>Reject</button><button type="button" disabled={disabled} onClick={onAccept}>Accept</button></div>}
    </article>
  )
}
