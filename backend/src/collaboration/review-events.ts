import { EventEmitter } from 'node:events'

export interface ReviewRealtimePayload {
  workspaceId: string
  documentId: string
  type: 'comment-added' | 'comment-updated' | 'comment-deleted' | 'comment-resolved'
    | 'suggestion-added' | 'suggestion-reviewed'
  entityId?: string
}

export interface NotificationRealtimePayload {
  recipientId: string
  notificationId: string
  type: string
  documentId?: string
  commentId?: string
  suggestionId?: string
}

class ReviewEventBus extends EventEmitter {
  review(payload: ReviewRealtimePayload): void {
    this.emit('review', payload)
  }

  notification(payload: NotificationRealtimePayload): void {
    this.emit('notification', payload)
  }
}

export const reviewEvents = new ReviewEventBus()
