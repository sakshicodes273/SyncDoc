import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { MessageSquareText, Send, Sparkles } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import type { DashboardOutletContext } from '../components/layout/DashboardLayout'
import { documentApi, reviewApi, type CommentRecord, type SuggestionRecord } from '../lib/api'

export function ReviewPage() {
  const { currentWorkspace } = useOutletContext<DashboardOutletContext>()
  const queryClient = useQueryClient()
  const [documentId, setDocumentId] = useState('')
  const [commentText, setCommentText] = useState('')
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({})
  const workspaceId = currentWorkspace?.id
  const documentsQuery = useQuery({
    queryKey: ['workspace-documents', workspaceId],
    queryFn: () => documentApi.list(workspaceId!),
    enabled: Boolean(workspaceId),
  })
  const documents = documentsQuery.data?.documents ?? []
  const selectedDocumentId = documents.some((document) => document.id === documentId)
    ? documentId
    : documents[0]?.id ?? ''
  const selectedDocument = documents.find((document) => document.id === selectedDocumentId)
  const commentsQuery = useQuery({
    queryKey: ['document-comments', selectedDocumentId],
    queryFn: () => reviewApi.comments(selectedDocumentId),
    enabled: Boolean(selectedDocumentId),
  })
  const suggestionsQuery = useQuery({
    queryKey: ['document-suggestions', selectedDocumentId],
    queryFn: () => reviewApi.suggestions(selectedDocumentId),
    enabled: Boolean(selectedDocumentId),
  })
  const refresh = () => Promise.all([
    queryClient.invalidateQueries({ queryKey: ['document-comments', selectedDocumentId] }),
    queryClient.invalidateQueries({ queryKey: ['document-suggestions', selectedDocumentId] }),
  ])
  const addComment = useMutation({
    mutationFn: () => reviewApi.addComment(selectedDocumentId, { content: commentText }),
    onSuccess: async () => { setCommentText(''); await refresh() },
  })
  const reply = useMutation({
    mutationFn: ({ parentCommentId, content }: { parentCommentId: string; content: string }) =>
      reviewApi.addComment(selectedDocumentId, { content, parentCommentId }),
    onSuccess: async (_result, variables) => {
      setReplyDrafts((drafts) => ({ ...drafts, [variables.parentCommentId]: '' }))
      await refresh()
    },
  })
  const resolve = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'OPEN' | 'RESOLVED' }) => reviewApi.resolveComment(id, status),
    onSuccess: refresh,
  })
  const accept = useMutation({ mutationFn: reviewApi.acceptSuggestion, onSuccess: refresh })
  const reject = useMutation({ mutationFn: reviewApi.rejectSuggestion, onSuccess: refresh })

  function submitComment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    addComment.mutate()
  }

  function submitReply(event: FormEvent<HTMLFormElement>, comment: CommentRecord) {
    event.preventDefault()
    const content = replyDrafts[comment.id]?.trim()
    if (content) reply.mutate({ parentCommentId: comment.id, content })
  }

  const comments = commentsQuery.data?.comments ?? []
  const suggestions = suggestionsQuery.data?.suggestions ?? []

  return (
    <div className="day9-page">
      <div className="day9-heading">
        <div><span className="auth-eyebrow">COLLABORATION</span><h1>Comments &amp; suggestions</h1></div>
      </div>
      {!workspaceId ? <ReviewEmpty title="Choose a workspace" message="Select a workspace to see document discussions." /> : (
        <>
          {documentsQuery.isPending && <div className="day9-state">Loading workspace documents…</div>}
          {documentsQuery.isError && <div className="day9-state day9-error" role="alert">{documentsQuery.error.message}</div>}
          {documentsQuery.isSuccess && documents.length === 0 && <ReviewEmpty title="No documents yet" message="Create a document before starting a discussion." />}
          {documents.length > 0 && (
            <>
              <div className="review-document-picker">
                <label htmlFor="review-document">Document</label>
                <select id="review-document" value={selectedDocumentId} onChange={(event) => setDocumentId(event.target.value)}>
                  {documents.map((document) => <option value={document.id} key={document.id}>{document.title}</option>)}
                </select>
                {selectedDocument && <Link to={`/workspace/documents/${selectedDocument.id}`}>Open editor</Link>}
              </div>

              <section className="workspace-management-card review-compose-card">
                <div className="workspace-card-heading"><span className="workspace-card-icon"><MessageSquareText size={18} /></span><div><h2>Start a discussion</h2><p>Add a comment to this document. To create a text suggestion, select text in the editor.</p></div></div>
                <form className="review-compose-form" onSubmit={submitComment}>
                  <textarea value={commentText} maxLength={5000} required onChange={(event) => setCommentText(event.target.value)} placeholder="Write a comment…" />
                  <button className="button button-primary" type="submit" disabled={addComment.isPending || !commentText.trim()}><Send size={15} />{addComment.isPending ? 'Posting…' : 'Post comment'}</button>
                </form>
                {addComment.isError && <p className="workspace-form-error" role="alert">{addComment.error.message}</p>}
              </section>

              <section className="review-section">
                <div className="review-section-heading"><h2>Comments</h2><span>{comments.length}</span></div>
                {commentsQuery.isPending && <div className="day9-state">Loading comments…</div>}
                {commentsQuery.isError && <div className="day9-state day9-error" role="alert">{commentsQuery.error.message}</div>}
                {commentsQuery.isSuccess && comments.length === 0 && <ReviewEmpty title="No comments yet" message="Comments from your team will appear here." />}
                <div className="review-thread-list">
                  {comments.map((comment) => (
                    <CommentThread
                      comment={comment}
                      replyText={replyDrafts[comment.id] ?? ''}
                      onReplyText={(value) => setReplyDrafts((drafts) => ({ ...drafts, [comment.id]: value }))}
                      onReply={(event) => submitReply(event, comment)}
                      onResolve={() => resolve.mutate({ id: comment.id, status: comment.status === 'OPEN' ? 'RESOLVED' : 'OPEN' })}
                      replyPending={reply.isPending}
                      resolvePending={resolve.isPending}
                      key={comment.id}
                    />
                  ))}
                </div>
                {reply.isError && <p className="workspace-form-error" role="alert">{reply.error.message}</p>}
                {resolve.isError && <p className="workspace-form-error" role="alert">{resolve.error.message}</p>}
              </section>

              <section className="review-section">
                <div className="review-section-heading"><h2>Suggestions</h2><span>{suggestions.length}</span></div>
                {suggestionsQuery.isPending && <div className="day9-state">Loading suggestions…</div>}
                {suggestionsQuery.isError && <div className="day9-state day9-error" role="alert">{suggestionsQuery.error.message}</div>}
                {suggestionsQuery.isSuccess && suggestions.length === 0 && <ReviewEmpty title="No suggestions yet" message="Select text in the editor to propose a change." />}
                <div className="review-suggestion-list">
                  {suggestions.map((suggestion) => (
                    <SuggestionCard
                      suggestion={suggestion}
                      onAccept={() => accept.mutate(suggestion.id)}
                      onReject={() => reject.mutate(suggestion.id)}
                      busy={accept.isPending || reject.isPending}
                      key={suggestion.id}
                    />
                  ))}
                </div>
                {(accept.isError || reject.isError) && <p className="workspace-form-error" role="alert">{accept.error?.message ?? reject.error?.message}</p>}
              </section>
            </>
          )}
        </>
      )}
    </div>
  )
}

function CommentThread({
  comment,
  replyText,
  onReplyText,
  onReply,
  onResolve,
  replyPending,
  resolvePending,
}: {
  comment: CommentRecord
  replyText: string
  onReplyText: (value: string) => void
  onReply: (event: FormEvent<HTMLFormElement>) => void
  onResolve: () => void
  replyPending: boolean
  resolvePending: boolean
}) {
  return (
    <article className="review-comment-card">
      <div className="review-comment-heading"><div><strong>{comment.authorName}</strong><time>{new Date(comment.createdAt).toLocaleString()}</time></div><span className={`review-status review-status-${comment.status.toLowerCase()}`}>{comment.status.toLowerCase()}</span></div>
      {comment.anchor && <blockquote className="review-quote">{comment.anchor.text}</blockquote>}
      <p className="review-comment-text">{comment.content}</p>
      {comment.replies.map((item) => <div className="review-reply" key={item.id}><strong>{item.authorName}</strong><time>{new Date(item.createdAt).toLocaleString()}</time><p>{item.content}</p></div>)}
      <form className="review-reply-form" onSubmit={onReply}>
        <input value={replyText} maxLength={5000} onChange={(event) => onReplyText(event.target.value)} placeholder="Reply to this thread" aria-label="Reply to comment" />
        <button type="submit" disabled={replyPending || !replyText.trim()} aria-label="Send reply"><Send size={15} /></button>
      </form>
      <button className="review-resolve-button" type="button" disabled={resolvePending} onClick={onResolve}>{comment.status === 'OPEN' ? 'Resolve thread' : 'Reopen thread'}</button>
    </article>
  )
}

function SuggestionCard({ suggestion, onAccept, onReject, busy }: { suggestion: SuggestionRecord; onAccept: () => void; onReject: () => void; busy: boolean }) {
  return (
    <article className="review-suggestion-card">
      <div className="review-comment-heading"><div><Sparkles size={15} /><strong>Proposed edit</strong><time>{new Date(suggestion.createdAt).toLocaleString()}</time></div><span className={`review-status review-status-${suggestion.status.toLowerCase()}`}>{suggestion.status.toLowerCase()}</span></div>
      <div className="review-suggestion-values">
        <div><small>Original</small><p>{suggestion.originalContent || 'Empty text'}</p></div>
        <div><small>Suggested</small><p>{suggestion.proposedContent || 'Empty text'}</p></div>
      </div>
      {suggestion.status === 'PENDING' && <div className="review-suggestion-actions"><button className="button button-secondary" type="button" disabled={busy} onClick={onReject}>Reject</button><button className="button button-primary" type="button" disabled={busy} onClick={onAccept}>Accept suggestion</button></div>}
    </article>
  )
}

function ReviewEmpty({ title, message }: { title: string; message: string }) {
  return <div className="day9-empty"><MessageSquareText size={22} /><h2>{title}</h2><p>{message}</p></div>
}
