import { Circle, RefreshCw, Users, Wifi, WifiOff, X } from 'lucide-react'
import type {
  CollaborationError,
  ConnectionStatus,
  PresenceUser,
} from '../../lib/collaboration'

function formatActivity(value: string): string {
  const timestamp = Date.parse(value)
  if (Number.isNaN(timestamp)) return 'Active now'
  const elapsedSeconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000))
  if (elapsedSeconds < 20) return 'Active now'
  if (elapsedSeconds < 60) return `${elapsedSeconds}s ago`
  if (elapsedSeconds < 3600) return `${Math.floor(elapsedSeconds / 60)}m ago`
  return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(timestamp)
}

function groupedPresence(presence: PresenceUser[]) {
  const users = new Map<string, PresenceUser[]>()
  presence.forEach((entry) => {
    const current = users.get(entry.userId) ?? []
    current.push(entry)
    users.set(entry.userId, current)
  })
  return Array.from(users.entries())
}

export function CollaboratorAvatarGroup({
  presence,
  currentUserId,
}: {
  presence: PresenceUser[]
  currentUserId: string
}) {
  const users = groupedPresence(presence)
  const visible = users.slice(0, 4)
  return (
    <div className="collaborator-avatar-group" aria-label={`${users.length} online collaborators`}>
      {visible.map(([userId, entries]) => {
        const user = entries[0]!
        return (
          <span
            className={`collaborator-avatar${userId === currentUserId ? ' collaborator-avatar-current' : ''}`}
            key={userId}
            style={{ background: user.color }}
            title={`${user.name}${entries.length > 1 ? ` · ${entries.length} tabs` : ''}`}
          >
            {user.initials}
          </span>
        )
      })}
      {users.length > visible.length && (
        <span className="collaborator-avatar collaborator-avatar-more">+{users.length - visible.length}</span>
      )}
    </div>
  )
}

export function ConnectionIndicator({ status }: { status: ConnectionStatus }) {
  const label = status === 'connected'
    ? 'Live'
    : status === 'reconnecting'
      ? 'Reconnecting'
      : status === 'connecting'
        ? 'Connecting'
        : status === 'error'
          ? 'Connection error'
          : 'Offline'
  const Icon = status === 'connected'
    ? Wifi
    : status === 'reconnecting' || status === 'connecting'
      ? RefreshCw
      : WifiOff
  return (
    <span className={`connection-indicator connection-${status}`} role="status">
      <Icon />
      <span>{label}</span>
    </span>
  )
}

export function CollaborationPanel({
  presence,
  currentUserId,
  documentTitle,
  status,
  error,
  onClearError,
}: {
  presence: PresenceUser[]
  currentUserId: string
  documentTitle: string
  status: ConnectionStatus
  error?: CollaborationError
  onClearError: () => void
}) {
  const users = groupedPresence(presence)
  return (
    <aside className="collaboration-panel" aria-label="Document collaborators">
      <div className="collaboration-panel-heading">
        <div>
          <span className="collaboration-eyebrow">LIVE PRESENCE</span>
          <h2><Users /> {users.length} online</h2>
        </div>
        <ConnectionIndicator status={status} />
      </div>

      {error && (
        <div className="collaboration-error" role="alert">
          <span>{error.message}</span>
          <button type="button" aria-label="Dismiss collaboration error" onClick={onClearError}>
            <X />
          </button>
        </div>
      )}

      <div className="presence-list">
        {users.map(([userId, entries]) => {
          const user = entries[0]!
          return (
            <div className="presence-user" key={userId}>
              <span className="presence-avatar" style={{ background: user.color }}>
                {user.initials}
                <Circle className="presence-online-dot" />
              </span>
              <div className="presence-copy">
                <strong>{user.name}{userId === currentUserId ? ' (you)' : ''}</strong>
                <span>
                  {user.status === 'editing' ? 'Editing' : 'Viewing'} · {user.activeDocument || documentTitle}
                </span>
                <small>
                  {formatActivity(user.lastActivity)}
                  {entries.length > 1 ? ` · ${entries.length} tabs` : ''}
                </small>
              </div>
            </div>
          )
        })}
        {users.length === 0 && (
          <p className="presence-empty">Waiting for collaboration status…</p>
        )}
      </div>
    </aside>
  )
}
