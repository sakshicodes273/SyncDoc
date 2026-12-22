import { Router } from 'express'
import { Types } from 'mongoose'
import { z } from 'zod'
import { authenticate } from '../middleware/authenticate.js'
import { requireDatabase } from '../middleware/require-database.js'
import { validateBody } from '../middleware/validate-request.js'
import { Notification, type NotificationRecord, type NotificationType } from '../models/Review.js'
import { NotificationPreference } from '../models/NotificationPreference.js'

const notificationTypes: NotificationType[] = [
  'COMMENT_ADDED', 'COMMENT_REPLY', 'USER_MENTIONED', 'SUGGESTION_CREATED',
  'SUGGESTION_ACCEPTED', 'SUGGESTION_REJECTED', 'DOCUMENT_CREATED',
  'DOCUMENT_UPDATED', 'DOCUMENT_SHARED', 'MEMBER_INVITED', 'MEMBER_JOINED',
  'DOCUMENT_RESTORED', 'MERGE_COMPLETED',
]

const preferenceSchema = z.object({
  comments: z.boolean(),
  replies: z.boolean(),
  mentions: z.boolean(),
  documentUpdates: z.boolean(),
  workspaceInvitations: z.boolean(),
  suggestions: z.boolean(),
  collaboration: z.boolean(),
})

function notificationResponse(notification: NotificationRecord & { id: string }) {
  return {
    id: notification.id,
    recipientId: notification.recipientId.toString(),
    actorId: notification.actorId?.toString(),
    workspaceId: notification.workspaceId.toString(),
    documentId: notification.documentId?.toString(),
    commentId: notification.commentId?.toString(),
    suggestionId: notification.suggestionId?.toString(),
    type: notification.type,
    title: notification.title,
    description: notification.description,
    resource: notification.resource
      ? { type: notification.resource.type, id: notification.resource.id?.toString() }
      : undefined,
    readAt: notification.readAt,
    createdAt: notification.createdAt,
  }
}

export const notificationsRouter = Router()
notificationsRouter.use(authenticate, requireDatabase)

notificationsRouter.get('/', async (request, response, next) => {
  try {
    const page = Math.max(1, Number(request.query.page ?? 1) || 1)
    const limit = Math.min(100, Math.max(1, Number(request.query.limit ?? 20) || 20))
    const type = typeof request.query.type === 'string' ? request.query.type : undefined
    const read = typeof request.query.read === 'string' ? request.query.read : undefined
    if (type && !notificationTypes.includes(type as NotificationType)) {
      response.status(400).json({ error: { message: 'Invalid notification type.' } })
      return
    }
    if (read && !['all', 'read', 'unread'].includes(read)) {
      response.status(400).json({ error: { message: 'Invalid read filter.' } })
      return
    }
    const filter: Record<string, unknown> = { recipientId: request.authUser!.id }
    if (type) filter.type = type
    if (read === 'read') filter.readAt = { $exists: true }
    if (read === 'unread') filter.readAt = { $exists: false }
    const [notifications, total, unreadCount] = await Promise.all([
      Notification.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit),
      Notification.countDocuments(filter),
      Notification.countDocuments({ recipientId: request.authUser!.id, readAt: { $exists: false } }),
    ])
    response.json({
      notifications: notifications.map(notificationResponse),
      unreadCount,
      pagination: { page, limit, total, pageCount: Math.ceil(total / limit) },
    })
  } catch (error) {
    next(error)
  }
})

notificationsRouter.get('/unread-count', async (request, response, next) => {
  try {
    const unreadCount = await Notification.countDocuments({
      recipientId: request.authUser!.id,
      readAt: { $exists: false },
    })
    response.json({ unreadCount })
  } catch (error) {
    next(error)
  }
})

notificationsRouter.patch('/read-all', async (request, response, next) => {
  try {
    await Notification.updateMany(
      { recipientId: request.authUser!.id, readAt: { $exists: false } },
      { $set: { readAt: new Date() } },
    )
    response.json({ unreadCount: 0 })
  } catch (error) {
    next(error)
  }
})

notificationsRouter.patch('/:notificationId/read', async (request, response, next) => {
  try {
    if (!Types.ObjectId.isValid(request.params.notificationId)) {
      response.status(404).json({ error: { message: 'Notification not found.' } })
      return
    }
    const notification = await Notification.findOneAndUpdate(
      { _id: request.params.notificationId, recipientId: request.authUser!.id },
      { $set: { readAt: new Date() } },
      { new: true },
    )
    if (!notification) {
      response.status(404).json({ error: { message: 'Notification not found.' } })
      return
    }
    const unreadCount = await Notification.countDocuments({
      recipientId: request.authUser!.id,
      readAt: { $exists: false },
    })
    response.json({ notification: notificationResponse(notification), unreadCount })
  } catch (error) {
    next(error)
  }
})

notificationsRouter.delete('/:notificationId', async (request, response, next) => {
  try {
    if (!Types.ObjectId.isValid(request.params.notificationId)) {
      response.status(404).json({ error: { message: 'Notification not found.' } })
      return
    }
    const deleted = await Notification.findOneAndDelete({
      _id: request.params.notificationId,
      recipientId: request.authUser!.id,
    })
    if (!deleted) {
      response.status(404).json({ error: { message: 'Notification not found.' } })
      return
    }
    response.status(204).end()
  } catch (error) {
    next(error)
  }
})

notificationsRouter.get('/preferences', async (request, response, next) => {
  try {
    let preferences = await NotificationPreference.findOne({ userId: request.authUser!.id })
    if (!preferences) preferences = await NotificationPreference.create({ userId: request.authUser!.id })
    response.json({ preferences: {
      comments: preferences.comments,
      replies: preferences.replies,
      mentions: preferences.mentions,
      documentUpdates: preferences.documentUpdates,
      workspaceInvitations: preferences.workspaceInvitations,
      suggestions: preferences.suggestions,
      collaboration: preferences.collaboration,
    } })
  } catch (error) {
    next(error)
  }
})

notificationsRouter.put('/preferences', validateBody(preferenceSchema), async (request, response, next) => {
  try {
    const preferences = await NotificationPreference.findOneAndUpdate(
      { userId: request.authUser!.id },
      { $set: request.body },
      { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true },
    )
    response.json({ preferences: {
      comments: preferences.comments,
      replies: preferences.replies,
      mentions: preferences.mentions,
      documentUpdates: preferences.documentUpdates,
      workspaceInvitations: preferences.workspaceInvitations,
      suggestions: preferences.suggestions,
      collaboration: preferences.collaboration,
    } })
  } catch (error) {
    next(error)
  }
})
