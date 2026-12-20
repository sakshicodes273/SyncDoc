import { useEffect, useMemo, useState } from 'react'
import {
  SocketCollaborationProvider,
  type CollaborationError,
  type CollaborationStatus,
  type ConnectionStatus,
  type PresenceUser,
} from './collaboration'

interface UseCollaborationOptions {
  workspaceId?: string
  documentId?: string
  userId: string
  userName: string
}

export function useCollaboration(options: UseCollaborationOptions) {
  const provider = useMemo(() => {
    if (!options.workspaceId || !options.documentId) return undefined
    return new SocketCollaborationProvider({
      workspaceId: options.workspaceId,
      documentId: options.documentId,
      userId: options.userId,
      userName: options.userName,
    })
  }, [options.documentId, options.userId, options.userName, options.workspaceId])

  const [status, setStatus] = useState<ConnectionStatus>('disconnected')
  const [presence, setPresence] = useState<PresenceUser[]>([])
  const [error, setError] = useState<CollaborationError>()
  const [revision, setRevision] = useState<number>()
  const [updatedAt, setUpdatedAt] = useState<string>()

  useEffect(() => {
    if (!provider) {
      setStatus('disconnected')
      setPresence([])
      setError(undefined)
      return
    }
    const unsubscribers = [
      provider.onStatus(setStatus),
      provider.onPresence(setPresence),
      provider.onSync((payload) => {
        setRevision(payload.revision)
        setUpdatedAt(payload.updatedAt)
        setError(undefined)
      }),
      provider.onPersisted((payload) => {
        setRevision(payload.revision)
        setUpdatedAt(payload.updatedAt)
      }),
      provider.onError(setError),
    ]
    provider.connect()
    return () => {
      unsubscribers.forEach((unsubscribe) => unsubscribe())
      provider.destroy()
    }
  }, [provider])

  return {
    provider,
    status,
    presence,
    error,
    revision,
    updatedAt,
    clearError: () => setError(undefined),
    updatePresence: (value: CollaborationStatus) => provider?.updatePresence(value),
  }
}
