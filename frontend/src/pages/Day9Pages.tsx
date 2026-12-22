import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bell, CheckCheck, Clock3, Filter, Search, Settings2, Trash2 } from 'lucide-react'
import { useOutletContext } from 'react-router-dom'
import { useState } from 'react'
import {
  activityApi,
  auditApi,
  notificationApi,
  type NotificationPreferences,
  type NotificationRecord,
  type ActivityRecord,
  type AuditLogRecord,
} from '../lib/api'
import type { Workspace } from '../lib/api'

interface Day9OutletContext {
  currentWorkspace?: Workspace
}

interface ActivityListResponse {
  activities: ActivityRecord[]
  pagination: { page: number; limit: number; total: number; pageCount: number }
}

interface AuditListResponse {
  logs: AuditLogRecord[]
  pagination: { page: number; limit: number; total: number; pageCount: number }
}

interface NotificationListResponse {
  notifications: NotificationRecord[]
  unreadCount: number
  pagination: { page: number; limit: number; total: number; pageCount: number }
}

function Pagination({
  page,
  pageCount,
  onPage,
}: {
  page: number
  pageCount: number
  onPage: (page: number) => void
}) {
  if (pageCount <= 1) return null
  return (
    <div className="day9-pagination">
      <button type="button" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
      <span>Page {page} of {pageCount}</span>
      <button type="button" disabled={page >= pageCount} onClick={() => onPage(page + 1)}>Next</button>
    </div>
  )
}

export function NotificationsPage() {
  const [page, setPage] = useState(1)
  const [read, setRead] = useState<'all' | 'read' | 'unread'>('all')
  const [type, setType] = useState('')
  const queryClient = useQueryClient()
  const query = useQuery<NotificationListResponse>({
    queryKey: ['notifications', page, read, type],
    queryFn: () => notificationApi.list({ page, limit: 20, read, type: type || undefined }),
  })
  const markRead = useMutation({
    mutationFn: notificationApi.markRead,
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['notifications'] }),
  })
  const markAll = useMutation({
    mutationFn: notificationApi.markAllRead,
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['notifications'] }),
  })
  const remove = useMutation({
    mutationFn: notificationApi.delete,
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['notifications'] }),
  })

  return (
    <div className="day9-page">
      <div className="day9-heading">
        <div><span className="auth-eyebrow">INBOX</span><h1>Notifications</h1></div>
        <button className="button button-secondary" type="button" disabled={markAll.isPending} onClick={() => void markAll.mutateAsync()}>
          <CheckCheck size={15} /> Mark all as read
        </button>
      </div>
      <div className="day9-toolbar">
        <label><Filter size={14} /><select value={read} onChange={(event) => { setRead(event.target.value as typeof read); setPage(1) }}>
          <option value="all">All notifications</option><option value="unread">Unread</option><option value="read">Read</option>
        </select></label>
        <label><Search size={14} /><select value={type} onChange={(event) => { setType(event.target.value); setPage(1) }}>
          <option value="">All types</option>
          <option value="COMMENT_ADDED">Comments</option>
          <option value="COMMENT_REPLY">Replies</option>
          <option value="USER_MENTIONED">Mentions</option>
          <option value="DOCUMENT_UPDATED">Document updates</option>
          <option value="SUGGESTION_CREATED">Suggestions</option>
          <option value="MEMBER_INVITED">Invitations</option>
          <option value="MERGE_COMPLETED">Merges</option>
        </select></label>
      </div>
      {query.isPending && <div className="day9-state">Loading notifications…</div>}
      {query.isError && <div className="day9-state day9-error">Unable to load notifications.</div>}
      {query.isSuccess && query.data.notifications.length === 0 && (
        <div className="day9-empty"><Bell size={22} /><h2>You’re all caught up</h2><p>No notifications match this view.</p></div>
      )}
      {query.isSuccess && query.data.notifications.length > 0 && (
        <div className="day9-list">
          {query.data.notifications.map((notification: NotificationRecord) => (
            <article className={`day9-notification ${notification.readAt ? '' : 'day9-notification-unread'}`} key={notification.id}>
              <div className="day9-notification-icon"><Bell size={16} /></div>
              <div className="day9-notification-copy">
                <strong>{notification.title}</strong>
                <p>{notification.description}</p>
                <small><Clock3 size={12} /> {new Date(notification.createdAt).toLocaleString()}</small>
              </div>
              <div className="day9-row-actions">
                {!notification.readAt && <button type="button" onClick={() => void markRead.mutateAsync(notification.id)}>Mark read</button>}
                <button type="button" aria-label="Delete notification" onClick={() => void remove.mutateAsync(notification.id)}><Trash2 size={15} /></button>
              </div>
            </article>
          ))}
        </div>
      )}
      {query.isSuccess && (
        <Pagination page={query.data.pagination.page} pageCount={query.data.pagination.pageCount} onPage={setPage} />
      )}
    </div>
  )
}

export function NotificationSettingsPage() {
  const query = useQuery<{ preferences: NotificationPreferences }>({
    queryKey: ['notification-preferences'],
    queryFn: notificationApi.getPreferences,
  })
  const queryClient = useQueryClient()
  const mutation = useMutation({
    mutationFn: notificationApi.updatePreferences,
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['notification-preferences'] }),
  })
  const preferences = query.data?.preferences
  const setPreference = (key: keyof NotificationPreferences, value: boolean) => {
    if (!preferences) return
    void mutation.mutateAsync({ ...preferences, [key]: value })
  }
  const options: Array<{ key: keyof NotificationPreferences; label: string; description: string }> = [
    { key: 'comments', label: 'Comments', description: 'Notifications for comments added to documents.' },
    { key: 'replies', label: 'Replies', description: 'Notifications when someone replies to your comments.' },
    { key: 'mentions', label: 'Mentions', description: 'Notifications when you are mentioned.' },
    { key: 'documentUpdates', label: 'Document updates', description: 'Creates, edits, restores and merge activity.' },
    { key: 'workspaceInvitations', label: 'Workspace invitations', description: 'Membership invitations and join activity.' },
    { key: 'suggestions', label: 'Suggestions', description: 'Suggestion creation and review results.' },
    { key: 'collaboration', label: 'Collaboration activity', description: 'Shared documents and merge notifications.' },
  ]
  return (
    <div className="day9-page">
      <div className="day9-heading"><div><span className="auth-eyebrow">PREFERENCES</span><h1>Notification settings</h1></div></div>
      {query.isPending && <div className="day9-state">Loading preferences…</div>}
      {query.isError && <div className="day9-state day9-error">Unable to load notification preferences.</div>}
      {preferences && (
        <>
          <div className="day9-preference-note"><Settings2 size={17} /> In-app delivery is active. Email delivery is not configured.</div>
          <div className="day9-preferences">
            {options.map((option) => (
              <label className="day9-preference" key={option.key}>
                <span><strong>{option.label}</strong><small>{option.description}</small></span>
                <input type="checkbox" checked={preferences[option.key]} onChange={(event) => setPreference(option.key, event.target.checked)} />
              </label>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

export function ActivityPage({ audit = false }: { audit?: boolean }) {
  const { currentWorkspace } = useOutletContext<Day9OutletContext>()
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const workspaceId = currentWorkspace?.id
  const query = useQuery<ActivityListResponse | AuditListResponse>({
    queryKey: [audit ? 'audit-logs' : 'activities', workspaceId, page, search, from, to],
    queryFn: () => audit
      ? auditApi.list(workspaceId!, { page, limit: 20, action: search || undefined, from: from || undefined, to: to || undefined })
      : activityApi.workspace(workspaceId!, { page, limit: 20, action: search || undefined, from: from || undefined, to: to || undefined }),
    enabled: Boolean(workspaceId),
  })
  const data = query.data
  const rows = audit
    ? (data && 'logs' in data ? data.logs : [])
    : (data && 'activities' in data ? data.activities : [])
  return (
    <div className="day9-page">
      <div className="day9-heading"><div><span className="auth-eyebrow">{audit ? 'SECURITY' : 'WORKSPACE'}</span><h1>{audit ? 'Audit logs' : 'Activity timeline'}</h1></div></div>
      <div className="day9-toolbar day9-toolbar-wide">
        <label><Search size={14} /><input value={search} onChange={(event) => { setSearch(event.target.value); setPage(1) }} placeholder="Search action" /></label>
        <label>From<input type="date" value={from} onChange={(event) => { setFrom(event.target.value); setPage(1) }} /></label>
        <label>To<input type="date" value={to} onChange={(event) => { setTo(event.target.value); setPage(1) }} /></label>
      </div>
      {query.isPending && <div className="day9-state">Loading {audit ? 'audit logs' : 'activity'}…</div>}
      {query.isError && <div className="day9-state day9-error">Access denied or unable to load this view.</div>}
      {query.isSuccess && rows.length === 0 && <div className="day9-empty"><Clock3 size={22} /><h2>No records found</h2></div>}
      {query.isSuccess && rows.length > 0 && (
        <div className="day9-timeline">
          {rows.map((row) => (
            <article key={row.id}>
              <span className="day9-timeline-dot" />
              <div><strong>{row.action.replaceAll('_', ' ')}</strong><small>{new Date(row.createdAt).toLocaleString()} · {row.actorId}</small></div>
            </article>
          ))}
        </div>
      )}
      {query.isSuccess && data && (
        <Pagination page={data.pagination.page} pageCount={data.pagination.pageCount} onPage={setPage} />
      )}
    </div>
  )
}
