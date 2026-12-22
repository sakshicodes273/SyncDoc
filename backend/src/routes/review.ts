import { Router, type NextFunction, type Request, type Response } from 'express'
import { Types, type HydratedDocument } from 'mongoose'
import { z } from 'zod'
import { reviewEvents } from '../collaboration/review-events.js'
import { saveDocumentWithRevision } from '../lib/document-revision-write.js'
import { plainText, replaceNodeText, uniqueObjectIds } from '../lib/review-content.js'
import { authenticate } from '../middleware/authenticate.js'
import { requireDatabase } from '../middleware/require-database.js'
import { requireWorkspacePermission } from '../middleware/require-workspace-permission.js'
import { validateBody } from '../middleware/validate-request.js'
import { Document, type DocumentRecord } from '../models/Document.js'
import {
  Comment,
  Notification,
  Suggestion,
  type CommentRecord,
  type NotificationRecord,
  type NotificationType,
  type SuggestionRecord,
} from '../models/Review.js'
import { User } from '../models/User.js'
import { Workspace, type WorkspaceRecord, type WorkspaceRole } from '../models/Workspace.js'
import { createNotification } from '../services/notifications.js'
import { recordActivity, recordAudit } from '../services/tracking.js'

const commentSchema = z.object({
  content: z.string().trim().min(1).max(5000),
  anchor: z.object({
    nodeId: z.string().min(1).max(120),
    from: z.number().int().min(0),
    to: z.number().int().min(0),
    text: z.string().max(5000),
    documentRevision: z.number().int().min(1),
  }).optional(),
  parentCommentId: z.string().min(1).optional(),
  mentions: z.array(z.string().min(1)).max(20).optional(),
})

const commentEditSchema = z.object({
  content: z.string().trim().min(1).max(5000).optional(),
  mentions: z.array(z.string().min(1)).max(20).optional(),
}).refine((value) => value.content !== undefined || value.mentions !== undefined, 'At least one field is required.')

const suggestionSchema = z.object({
  anchor: z.object({
    nodeId: z.string().min(1).max(120),
    documentRevision: z.number().int().min(1),
  }),
  originalContent: z.string().max(5000),
  proposedContent: z.string().max(5000),
  expectedRevision: z.number().int().min(1),
})

const statusSchema = z.object({
  status: z.enum(['OPEN', 'RESOLVED']),
})

interface CommentResponse extends CommentRecord {
  id: string
  authorName: string
  replies: CommentResponse[]
}

function commentResponse(
  comment: CommentRecord & { id: string },
  authorName: string,
  replies: CommentResponse[] = [],
): CommentResponse {
  return {
    ...comment,
    id: comment.id,
    documentId: comment.documentId,
    workspaceId: comment.workspaceId,
    authorId: comment.authorId,
    authorName,
    mentions: comment.mentions,
    replies,
  }
}

function suggestionResponse(suggestion: SuggestionRecord & { id: string }) {
  return {
    id: suggestion.id,
    documentId: suggestion.documentId.toString(),
    workspaceId: suggestion.workspaceId.toString(),
    authorId: suggestion.authorId.toString(),
    anchor: suggestion.anchor,
    originalContent: suggestion.originalContent,
    proposedContent: suggestion.proposedContent,
    status: suggestion.status,
    reviewedBy: suggestion.reviewedBy?.toString(),
    reviewedAt: suggestion.reviewedAt,
    createdAt: suggestion.createdAt,
    updatedAt: suggestion.updatedAt,
  }
}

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

function stringParam(value: string | string[] | undefined): string | undefined {
  return typeof value === 'string' ? value : undefined
}

async function authorizedMentionIds(workspaceId: string, ids: string[]): Promise<Types.ObjectId[]> {
  const validIds = ids.filter((id) => Types.ObjectId.isValid(id)).map((id) => new Types.ObjectId(id))
  if (validIds.length === 0) return []
  const workspace = await Workspace.findById(workspaceId).select('members')
  const memberIds = new Set(workspace?.members.map((member) => member.userId.toString()) ?? [])
  return uniqueObjectIds(validIds.filter((id) => memberIds.has(id.toString())))
}

async function commentAuthorNames(comments: Array<CommentRecord & { id: string }>) {
  const ids = Array.from(new Set(comments.map((comment) => comment.authorId.toString())))
  const users = await User.find({ _id: { $in: ids } }).select('fullName')
  const names = new Map(users.map((user) => [user.id, user.fullName]))
  return names
}

async function loadCommentPermission(
  commentId: string,
  userId: string,
): Promise<{
  comment: HydratedDocument<CommentRecord>
  document: HydratedDocument<DocumentRecord>
  role: WorkspaceRole
} | null> {
  if (!Types.ObjectId.isValid(commentId)) return null
  const comment = await Comment.findById(commentId)
  if (!comment) return null
  const document = await Document.findById(comment.documentId)
  if (!document) return null
  const workspace = await Workspace.findOne({
    _id: document.workspaceId,
    'members.userId': userId,
  })
  const member = workspace?.members.find((entry) => entry.userId.toString() === userId)
  if (!workspace || !member) return null
  return { comment, document, role: member.role }
}

export const reviewRouter = Router()
reviewRouter.use(
  [
    '/workspaces/:workspaceId/members/search',
    '/documents/:documentId/comments',
    '/documents/:documentId/suggestions',
    '/comments',
    '/suggestions',
  ],
  authenticate,
  requireDatabase,
)

reviewRouter.get(
  '/workspaces/:workspaceId/members/search',
  requireWorkspacePermission('workspace:read'),
  async (request, response, next) => {
    try {
      const workspace = response.locals.workspace as HydratedDocument<WorkspaceRecord>
      const query = typeof request.query.q === 'string' ? request.query.q.trim() : ''
      const memberIds = workspace.members.map((member) => member.userId)
      const filter: Record<string, unknown> = { _id: { $in: memberIds } }
      if (query) {
        filter.$or = [
          { fullName: { $regex: query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' } },
          { email: { $regex: query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' } },
        ]
      }
      const users = await User.find(filter).select('fullName email').sort({ fullName: 1 }).limit(10)
      response.json({
        members: users.map((user) => ({
          id: user.id,
          fullName: user.fullName,
          email: user.email,
        })),
      })
    } catch (error) {
      next(error)
    }
  },
)

reviewRouter.get(
  '/documents/:documentId/comments',
  async (request, response, next) => {
    try {
      const documentId = stringParam(request.params.documentId)
      if (!documentId) {
        response.status(404).json({ error: { message: 'Document not found.' } })
        return
      }
      if (!Types.ObjectId.isValid(documentId)) {
        response.status(404).json({ error: { message: 'Document not found.' } })
        return
      }
      const document = await Document.findById(documentId)
      if (!document) {
        response.status(404).json({ error: { message: 'Document not found.' } })
        return
      }
      const workspace = await Workspace.findOne({
        _id: document.workspaceId,
        'members.userId': request.authUser!.id,
      })
      const member = workspace?.members.find((entry) => entry.userId.toString() === request.authUser!.id)
      if (!workspace || !member) {
        response.status(404).json({ error: { message: 'Document not found.' } })
        return
      }
      const filter: Record<string, unknown> = request.query.status === 'OPEN' || request.query.status === 'RESOLVED'
        ? { documentId, status: request.query.status }
        : { documentId, parentCommentId: { $exists: false } }
      const comments = await Comment.find(filter).sort({ createdAt: 1 })
      const replies = await Comment.find({
        documentId,
        parentCommentId: { $in: comments.map((comment) => comment.id) },
      }).sort({ createdAt: 1 })
      const all = [...comments, ...replies] as Array<CommentRecord & { id: string }>
      const names = await commentAuthorNames(all)
      const replyMap = new Map<string, CommentResponse[]>()
      replies.forEach((reply) => {
        const parentId = reply.parentCommentId!.toString()
        const items = replyMap.get(parentId) ?? []
        items.push(commentResponse(reply, names.get(reply.authorId.toString()) ?? 'Unknown user'))
        replyMap.set(parentId, items)
      })
      response.json({
        comments: comments.map((comment) => commentResponse(
          comment,
          names.get(comment.authorId.toString()) ?? 'Unknown user',
          replyMap.get(comment.id) ?? [],
        )),
      })
    } catch (error) {
      next(error)
    }
  },
)

reviewRouter.post(
  '/documents/:documentId/comments',
  async (request, response, next) => {
    try {
      const documentId = stringParam(request.params.documentId)
      if (!documentId) {
        response.status(404).json({ error: { message: 'Document not found.' } })
        return
      }
      if (!Types.ObjectId.isValid(documentId)) {
        response.status(404).json({ error: { message: 'Document not found.' } })
        return
      }
      const document = await Document.findById(documentId)
      if (!document) {
        response.status(404).json({ error: { message: 'Document not found.' } })
        return
      }
      const workspace = await Workspace.findOne({
        _id: document.workspaceId,
        'members.userId': request.authUser!.id,
      })
      const member = workspace?.members.find((entry) => entry.userId.toString() === request.authUser!.id)
      if (!workspace || !member || !['OWNER', 'ADMIN', 'EDITOR'].includes(member.role)) {
        response.status(403).json({ error: { message: 'You do not have permission to add comments.' } })
        return
      }
      const body = commentSchema.parse(request.body)
      const content = plainText(body.content)
      if (!content) {
        response.status(400).json({ error: { message: 'Comment content is required.' } })
        return
      }
      let parentCommentId: Types.ObjectId | undefined
      if (body.parentCommentId) {
        if (!Types.ObjectId.isValid(body.parentCommentId)) {
          response.status(400).json({ error: { message: 'Invalid parent comment.' } })
          return
        }
        const parent = await Comment.findOne({
          _id: body.parentCommentId,
          documentId,
          parentCommentId: { $exists: false },
        })
        if (!parent) {
          response.status(400).json({ error: { message: 'The parent comment is invalid.' } })
          return
        }
        parentCommentId = parent._id
      }
      const mentions = await authorizedMentionIds(document.workspaceId.toString(), body.mentions ?? [])
      const comment = await Comment.create({
        documentId,
        workspaceId: document.workspaceId,
        authorId: request.authUser!.id,
        content,
        anchor: body.anchor,
        parentCommentId,
        mentions,
      })
      await recordActivity({
        actorId: comment.authorId,
        workspaceId: document.workspaceId,
        resourceType: 'comment',
        resourceId: comment._id,
        action: parentCommentId ? 'COMMENT_REPLY' : 'COMMENT_ADDED',
        metadata: { documentId: document.id },
      })
      const author = request.authUser!.fullName
      const eventType = parentCommentId ? 'comment-updated' : 'comment-added'
      reviewEvents.review({
        workspaceId: document.workspaceId.toString(),
        documentId,
        type: eventType,
        entityId: comment.id,
      })
      if (parentCommentId) {
        const parent = await Comment.findById(parentCommentId)
        if (parent) {
          await createNotification({
            recipientId: parent.authorId,
            actorId: comment.authorId,
            workspaceId: document.workspaceId,
            documentId: document._id,
            commentId: comment._id,
            type: 'COMMENT_REPLY',
            eventKey: `reply:${comment.id}`,
          })
        }
      } else {
        await createNotification({
          recipientId: document.updatedBy,
          actorId: comment.authorId,
          workspaceId: document.workspaceId,
          documentId: document._id,
          commentId: comment._id,
          type: 'COMMENT_ADDED',
          eventKey: `comment:${comment.id}`,
        })
      }
      for (const mentionId of mentions) {
        await createNotification({
          recipientId: mentionId,
          actorId: comment.authorId,
          workspaceId: document.workspaceId,
          documentId: document._id,
          commentId: comment._id,
          type: 'USER_MENTIONED',
          eventKey: `mention:${comment.id}:${mentionId.toString()}`,
        })
      }
      response.status(201).json({
        comment: commentResponse(comment, author),
      })
    } catch (error) {
      next(error)
    }
  },
)

reviewRouter.patch(
  '/comments/:commentId',
  validateBody(commentEditSchema),
  async (request, response, next) => {
    try {
      const commentId = stringParam(request.params.commentId)
      if (!commentId) {
        response.status(404).json({ error: { message: 'Comment not found.' } })
        return
      }
      const loaded = await loadCommentPermission(commentId, request.authUser!.id)
      if (!loaded) {
        response.status(404).json({ error: { message: 'Comment not found.' } })
        return
      }
      if (loaded.comment.authorId.toString() !== request.authUser!.id) {
        response.status(403).json({ error: { message: 'You can only edit your own comments.' } })
        return
      }
      const body = request.body as z.infer<typeof commentEditSchema>
      if (body.content !== undefined) loaded.comment.content = plainText(body.content)
      if (body.mentions !== undefined) {
        loaded.comment.mentions = await authorizedMentionIds(
          loaded.document.workspaceId.toString(),
          body.mentions,
        )
      }
      await loaded.comment.save()
      await recordActivity({
        actorId: new Types.ObjectId(request.authUser!.id),
        workspaceId: loaded.document.workspaceId,
        resourceType: 'comment',
        resourceId: loaded.comment._id,
        action: status === 'RESOLVED' ? 'COMMENT_RESOLVED' : 'COMMENT_REOPENED',
        metadata: { documentId: loaded.document.id, status },
      })
      await recordAudit({
        actorId: new Types.ObjectId(request.authUser!.id),
        workspaceId: loaded.document.workspaceId,
        action: status === 'RESOLVED' ? 'COMMENT_RESOLVED' : 'COMMENT_REOPENED',
        targetType: 'comment',
        targetId: loaded.comment._id,
        metadata: { status },
      })
      reviewEvents.review({
        workspaceId: loaded.document.workspaceId.toString(),
        documentId: loaded.document.id,
        type: 'comment-updated',
        entityId: loaded.comment.id,
      })
      response.json({ comment: commentResponse(loaded.comment, request.authUser!.fullName) })
    } catch (error) {
      next(error)
    }
  },
)

reviewRouter.delete(
  '/comments/:commentId',
  async (request, response, next) => {
    try {
      const commentId = stringParam(request.params.commentId)
      if (!commentId) {
        response.status(404).json({ error: { message: 'Comment not found.' } })
        return
      }
      const loaded = await loadCommentPermission(commentId, request.authUser!.id)
      if (!loaded) {
        response.status(404).json({ error: { message: 'Comment not found.' } })
        return
      }
      const own = loaded.comment.authorId.toString() === request.authUser!.id
      const canModerate = loaded.role === 'OWNER' || loaded.role === 'ADMIN'
      if (!own && !canModerate) {
        response.status(403).json({ error: { message: 'You cannot delete this comment.' } })
        return
      }
      await Comment.deleteMany({
        $or: [{ _id: loaded.comment._id }, { parentCommentId: loaded.comment._id }],
      })
      reviewEvents.review({
        workspaceId: loaded.document.workspaceId.toString(),
        documentId: loaded.document.id,
        type: 'comment-deleted',
        entityId: loaded.comment.id,
      })
      response.status(204).end()
    } catch (error) {
      next(error)
    }
  },
)

reviewRouter.patch(
  '/comments/:commentId/resolve',
  validateBody(statusSchema),
  async (request, response, next) => {
    try {
      const commentId = stringParam(request.params.commentId)
      if (!commentId) {
        response.status(404).json({ error: { message: 'Comment not found.' } })
        return
      }
      const loaded = await loadCommentPermission(commentId, request.authUser!.id)
      if (!loaded) {
        response.status(404).json({ error: { message: 'Comment not found.' } })
        return
      }
      if (!['OWNER', 'ADMIN', 'EDITOR'].includes(loaded.role)) {
        response.status(403).json({ error: { message: 'You cannot change comment status.' } })
        return
      }
      const status = request.body.status as z.infer<typeof statusSchema>['status']
      loaded.comment.status = status
      loaded.comment.resolvedBy = status === 'RESOLVED' ? new Types.ObjectId(request.authUser!.id) : undefined
      loaded.comment.resolvedAt = status === 'RESOLVED' ? new Date() : undefined
      await loaded.comment.save()
      reviewEvents.review({
        workspaceId: loaded.document.workspaceId.toString(),
        documentId: loaded.document.id,
        type: 'comment-resolved',
        entityId: loaded.comment.id,
      })
      response.json({ comment: commentResponse(loaded.comment, request.authUser!.fullName) })
    } catch (error) {
      next(error)
    }
  },
)

reviewRouter.get(
  '/documents/:documentId/suggestions',
  async (request, response, next) => {
    try {
      const documentId = stringParam(request.params.documentId)
      if (!documentId) {
        response.status(404).json({ error: { message: 'Document not found.' } })
        return
      }
      if (!Types.ObjectId.isValid(documentId)) {
        response.status(404).json({ error: { message: 'Document not found.' } })
        return
      }
      const document = await Document.findById(documentId)
      if (!document) {
        response.status(404).json({ error: { message: 'Document not found.' } })
        return
      }
      const workspace = await Workspace.findOne({
        _id: document.workspaceId,
        'members.userId': request.authUser!.id,
      })
      if (!workspace) {
        response.status(404).json({ error: { message: 'Document not found.' } })
        return
      }
      const status = request.query.status
      const filter: Record<string, unknown> = { documentId }
      if (status === 'PENDING' || status === 'ACCEPTED' || status === 'REJECTED') {
        filter.status = status
      }
      const suggestions = await Suggestion.find(filter).sort({ createdAt: -1 })
      response.json({ suggestions: suggestions.map(suggestionResponse) })
    } catch (error) {
      next(error)
    }
  },
)

reviewRouter.post(
  '/documents/:documentId/suggestions',
  validateBody(suggestionSchema),
  async (request, response, next) => {
    try {
      const documentId = stringParam(request.params.documentId)
      if (!documentId) {
        response.status(404).json({ error: { message: 'Document not found.' } })
        return
      }
      if (!Types.ObjectId.isValid(documentId)) {
        response.status(404).json({ error: { message: 'Document not found.' } })
        return
      }
      const document = await Document.findById(documentId)
      if (!document) {
        response.status(404).json({ error: { message: 'Document not found.' } })
        return
      }
      const workspace = await Workspace.findOne({
        _id: document.workspaceId,
        'members.userId': request.authUser!.id,
      })
      const member = workspace?.members.find((entry) => entry.userId.toString() === request.authUser!.id)
      if (!workspace || !member || !['OWNER', 'ADMIN', 'EDITOR'].includes(member.role)) {
        response.status(403).json({ error: { message: 'You cannot create suggestions.' } })
        return
      }
      const body = request.body as z.infer<typeof suggestionSchema>
      if (document.revision !== body.expectedRevision) {
        response.status(409).json({
          error: {
            message: 'This document changed elsewhere. Reload it before creating a suggestion.',
            currentRevision: document.revision,
          },
        })
        return
      }
      if (!replaceNodeText(document.content, body.anchor.nodeId, body.originalContent, body.originalContent)) {
        response.status(400).json({ error: { message: 'The suggestion anchor no longer matches this document.' } })
        return
      }
      const suggestion = await Suggestion.create({
        documentId,
        workspaceId: document.workspaceId,
        authorId: request.authUser!.id,
        anchor: body.anchor,
        originalContent: body.originalContent,
        proposedContent: body.proposedContent,
      })
      reviewEvents.review({
        workspaceId: document.workspaceId.toString(),
        documentId,
        type: 'suggestion-added',
        entityId: suggestion.id,
      })
      await recordActivity({
        actorId: suggestion.authorId,
        workspaceId: document.workspaceId,
        resourceType: 'suggestion',
        resourceId: suggestion._id,
        action: 'SUGGESTION_CREATED',
        metadata: { documentId: document.id },
      })
      await recordAudit({
        actorId: suggestion.authorId,
        workspaceId: document.workspaceId,
        action: 'SUGGESTION_CREATED',
        targetType: 'suggestion',
        targetId: suggestion._id,
        metadata: {},
      })
      await createNotification({
        recipientId: document.updatedBy,
        actorId: suggestion.authorId,
        workspaceId: document.workspaceId,
        documentId: document._id,
        suggestionId: suggestion._id,
        type: 'SUGGESTION_CREATED',
        eventKey: `suggestion:${suggestion.id}:created`,
      })
      response.status(201).json({ suggestion: suggestionResponse(suggestion) })
    } catch (error) {
      next(error)
    }
  },
)

async function reviewSuggestion(
  request: Request,
  response: Response,
  next: NextFunction,
  status: 'ACCEPTED' | 'REJECTED',
) {
  try {
    const suggestionId = stringParam(request.params.suggestionId)
    if (!suggestionId) {
      response.status(404).json({ error: { message: 'Suggestion not found.' } })
      return
    }
    if (!Types.ObjectId.isValid(suggestionId)) {
      response.status(404).json({ error: { message: 'Suggestion not found.' } })
      return
    }
    const suggestion = await Suggestion.findById(suggestionId)
    if (!suggestion) {
      response.status(404).json({ error: { message: 'Suggestion not found.' } })
      return
    }
    const document = await Document.findById(suggestion.documentId)
    if (!document) {
      response.status(404).json({ error: { message: 'Suggestion not found.' } })
      return
    }
    const workspace = await Workspace.findOne({
      _id: document.workspaceId,
      'members.userId': request.authUser!.id,
    })
    const member = workspace?.members.find((entry) => entry.userId.toString() === request.authUser!.id)
    if (!workspace || !member || !['OWNER', 'ADMIN', 'EDITOR'].includes(member.role)) {
      response.status(403).json({ error: { message: 'You cannot review suggestions.' } })
      return
    }
    if (suggestion.status !== 'PENDING') {
      response.status(409).json({ error: { message: 'This suggestion has already been reviewed.' } })
      return
    }
    if (status === 'ACCEPTED') {
      if (document.revision !== suggestion.anchor.documentRevision) {
        response.status(409).json({
          error: {
            message: 'This suggestion is stale. Reload the document before accepting it.',
            currentRevision: document.revision,
          },
        })
        return
      }
      const content = replaceNodeText(
        document.content,
        suggestion.anchor.nodeId,
        suggestion.originalContent,
        suggestion.proposedContent,
      )
      if (!content) {
        response.status(409).json({ error: { message: 'The suggestion anchor no longer matches this document.' } })
        return
      }
      const updated = await saveDocumentWithRevision({
        documentId: document._id,
        workspaceId: document.workspaceId,
        expectedRevision: document.revision,
        content,
        title: document.title,
        schemaVersion: document.schemaVersion,
        updatedBy: new Types.ObjectId(request.authUser!.id),
        previousUpdatedBy: document.updatedBy,
        previousContent: document.content,
        previousTitle: document.title,
        changeSummary: 'Accepted review suggestion',
        reason: 'content-update',
      })
      if (!updated) {
        response.status(409).json({ error: { message: 'The document changed while the suggestion was reviewed.' } })
        return
      }
    }
    suggestion.status = status
    suggestion.reviewedBy = new Types.ObjectId(request.authUser!.id)
    suggestion.reviewedAt = new Date()
    await suggestion.save()
    await recordActivity({
      actorId: new Types.ObjectId(request.authUser!.id),
      workspaceId: document.workspaceId,
      resourceType: 'suggestion',
      resourceId: suggestion._id,
      action: status === 'ACCEPTED' ? 'SUGGESTION_ACCEPTED' : 'SUGGESTION_REJECTED',
      metadata: { documentId: document.id },
    })
    await recordAudit({
      actorId: new Types.ObjectId(request.authUser!.id),
      workspaceId: document.workspaceId,
      action: status === 'ACCEPTED' ? 'SUGGESTION_ACCEPTED' : 'SUGGESTION_REJECTED',
      targetType: 'suggestion',
      targetId: suggestion._id,
      metadata: { status },
    })
    reviewEvents.review({
      workspaceId: document.workspaceId.toString(),
      documentId: document.id,
      type: 'suggestion-reviewed',
      entityId: suggestion.id,
    })
    await createNotification({
      recipientId: suggestion.authorId,
      actorId: new Types.ObjectId(request.authUser!.id),
      workspaceId: document.workspaceId,
      documentId: document._id,
      suggestionId: suggestion._id,
      type: status === 'ACCEPTED' ? 'SUGGESTION_ACCEPTED' : 'SUGGESTION_REJECTED',
      eventKey: `suggestion:${suggestion.id}:${status.toLowerCase()}`,
    })
    response.json({ suggestion: suggestionResponse(suggestion) })
  } catch (error) {
    next(error)
  }
}

reviewRouter.patch('/suggestions/:suggestionId/accept', async (request, response, next) => {
  await reviewSuggestion(request, response, next, 'ACCEPTED')
})

reviewRouter.patch('/suggestions/:suggestionId/reject', async (request, response, next) => {
  await reviewSuggestion(request, response, next, 'REJECTED')
})

reviewRouter.get('/notifications', async (request, response, next) => {
  try {
    const notifications = await Notification.find({ recipientId: request.authUser!.id })
      .sort({ createdAt: -1 })
      .limit(50)
    const unreadCount = await Notification.countDocuments({
      recipientId: request.authUser!.id,
      readAt: { $exists: false },
    })
    response.json({
      notifications: notifications.map(notificationResponse),
      unreadCount,
    })
  } catch (error) {
    next(error)
  }
})

reviewRouter.patch('/notifications/read-all', async (request, response, next) => {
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

reviewRouter.patch('/notifications/:notificationId/read', async (request, response, next) => {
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
    response.json({ notification: notificationResponse(notification) })
  } catch (error) {
    next(error)
  }
})
