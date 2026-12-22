import { Types } from 'mongoose'
import mongoose from 'mongoose'
import { reviewEvents } from '../collaboration/review-events.js'
import { Notification, type NotificationType } from '../models/Review.js'
import { NotificationPreference } from '../models/NotificationPreference.js'
import { Workspace } from '../models/Workspace.js'

const preferenceKeys: Partial<Record<NotificationType, keyof NotificationPreferenceRecord>> = {
  COMMENT_ADDED: 'comments',
  COMMENT_REPLY: 'replies',
  USER_MENTIONED: 'mentions',
  DOCUMENT_CREATED: 'documentUpdates',
  DOCUMENT_UPDATED: 'documentUpdates',
  DOCUMENT_RESTORED: 'documentUpdates',
  DOCUMENT_SHARED: 'collaboration',
  MEMBER_INVITED: 'workspaceInvitations',
  MEMBER_JOINED: 'workspaceInvitations',
  SUGGESTION_CREATED: 'suggestions',
  SUGGESTION_ACCEPTED: 'suggestions',
  SUGGESTION_REJECTED: 'suggestions',
  MERGE_COMPLETED: 'collaboration',
}

type NotificationPreferenceRecord = {
  comments: boolean
  replies: boolean
  mentions: boolean
  documentUpdates: boolean
  workspaceInvitations: boolean
  suggestions: boolean
  collaboration: boolean
}

export async function createNotification(input: {
  recipientId: Types.ObjectId
  actorId?: Types.ObjectId
  workspaceId: Types.ObjectId
  documentId?: Types.ObjectId
  commentId?: Types.ObjectId
  suggestionId?: Types.ObjectId
  type: NotificationType
  eventKey: string
  title?: string
  description?: string
  resource?: {
    type: 'document' | 'comment' | 'suggestion' | 'workspace' | 'member'
    id?: Types.ObjectId
  }
}): Promise<NotificationPreferenceRecord | null> {
  if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) return null
  if (input.actorId && input.actorId.toString() === input.recipientId.toString()) return null

  const workspace = await Workspace.findById(input.workspaceId).select('members')
  if (!workspace || !workspace.members.some((member) => member.userId.toString() === input.recipientId.toString())) {
    return null
  }

  const preferenceKey = preferenceKeys[input.type]
  if (preferenceKey) {
    let preferences = await NotificationPreference.findOne({ userId: input.recipientId })
    if (!preferences) {
      preferences = await NotificationPreference.create({ userId: input.recipientId })
    }
    if (!preferences[preferenceKey]) return null
  }

  const title = input.title ?? input.type.replaceAll('_', ' ').toLowerCase()
    .replace(/\b\w/g, (character) => character.toUpperCase())
  const description = input.description ?? 'A new workspace activity needs your attention.'
  const record = { ...input, title, description }

  const result = await Notification.updateOne(
    { eventKey: input.eventKey },
    { $setOnInsert: record },
    { upsert: true },
  )
  if (result.upsertedCount !== 1) return null

  const notification = await Notification.findOne({ eventKey: input.eventKey })
  if (!notification) return null
  reviewEvents.notification({
    recipientId: input.recipientId.toString(),
    notificationId: notification.id,
    type: input.type,
    documentId: input.documentId?.toString() ?? '',
    commentId: input.commentId?.toString(),
    suggestionId: input.suggestionId?.toString(),
  })
  return null
}
