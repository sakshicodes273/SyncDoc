import { Schema, model, Types } from 'mongoose'

export type CommentStatus = 'OPEN' | 'RESOLVED'
export type SuggestionStatus = 'PENDING' | 'ACCEPTED' | 'REJECTED'
export type NotificationType =
  | 'COMMENT_ADDED'
  | 'COMMENT_REPLY'
  | 'USER_MENTIONED'
  | 'SUGGESTION_CREATED'
  | 'SUGGESTION_ACCEPTED'
  | 'SUGGESTION_REJECTED'
  | 'DOCUMENT_CREATED'
  | 'DOCUMENT_UPDATED'
  | 'DOCUMENT_SHARED'
  | 'MEMBER_INVITED'
  | 'MEMBER_JOINED'
  | 'DOCUMENT_RESTORED'
  | 'MERGE_COMPLETED'

export interface CommentAnchor {
  nodeId: string
  from: number
  to: number
  text: string
  documentRevision: number
}

export interface CommentRecord {
  documentId: Types.ObjectId
  workspaceId: Types.ObjectId
  authorId: Types.ObjectId
  content: string
  anchor?: CommentAnchor
  parentCommentId?: Types.ObjectId
  mentions: Types.ObjectId[]
  status: CommentStatus
  resolvedBy?: Types.ObjectId
  resolvedAt?: Date
  createdAt: Date
  updatedAt: Date
}

export interface SuggestionRecord {
  documentId: Types.ObjectId
  workspaceId: Types.ObjectId
  authorId: Types.ObjectId
  anchor: {
    nodeId: string
    documentRevision: number
  }
  originalContent: string
  proposedContent: string
  status: SuggestionStatus
  reviewedBy?: Types.ObjectId
  reviewedAt?: Date
  createdAt: Date
  updatedAt: Date
}

export interface NotificationRecord {
  recipientId: Types.ObjectId
  actorId?: Types.ObjectId
  workspaceId: Types.ObjectId
  documentId?: Types.ObjectId
  commentId?: Types.ObjectId
  suggestionId?: Types.ObjectId
  type: NotificationType
  eventKey: string
  title: string
  description: string
  resource?: {
    type: 'document' | 'comment' | 'suggestion' | 'workspace' | 'member'
    id?: Types.ObjectId
  }
  readAt?: Date
  createdAt: Date
  updatedAt: Date
}

const anchorSchema = new Schema({
  nodeId: { type: String, required: true, maxlength: 120 },
  from: { type: Number, required: true, min: 0 },
  to: { type: Number, required: true, min: 0 },
  text: { type: String, required: true, maxlength: 5000 },
  documentRevision: { type: Number, required: true, min: 1 },
}, { _id: false })

const commentSchema = new Schema({
  documentId: { type: Schema.Types.ObjectId, ref: 'Document', required: true, index: true },
  workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
  authorId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  content: { type: String, required: true, trim: true, minlength: 1, maxlength: 5000 },
  anchor: { type: anchorSchema },
  parentCommentId: { type: Schema.Types.ObjectId, ref: 'Comment' },
  mentions: [{ type: Schema.Types.ObjectId, ref: 'User' }],
  status: { type: String, enum: ['OPEN', 'RESOLVED'], required: true, default: 'OPEN' },
  resolvedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  resolvedAt: { type: Date },
}, { timestamps: true })

commentSchema.index({ documentId: 1, parentCommentId: 1, createdAt: 1 })
commentSchema.index({ documentId: 1, status: 1, createdAt: -1 })

const suggestionSchema = new Schema({
  documentId: { type: Schema.Types.ObjectId, ref: 'Document', required: true, index: true },
  workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
  authorId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  anchor: {
    nodeId: { type: String, required: true, maxlength: 120 },
    documentRevision: { type: Number, required: true, min: 1 },
  },
  originalContent: { type: String, required: true, maxlength: 5000 },
  proposedContent: { type: String, required: true, maxlength: 5000 },
  status: { type: String, enum: ['PENDING', 'ACCEPTED', 'REJECTED'], required: true, default: 'PENDING' },
  reviewedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  reviewedAt: { type: Date },
}, { timestamps: true })

suggestionSchema.index({ documentId: 1, status: 1, createdAt: -1 })

const notificationSchema = new Schema({
  recipientId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  actorId: { type: Schema.Types.ObjectId, ref: 'User' },
  workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true },
  documentId: { type: Schema.Types.ObjectId, ref: 'Document' },
  commentId: { type: Schema.Types.ObjectId, ref: 'Comment' },
  suggestionId: { type: Schema.Types.ObjectId, ref: 'Suggestion' },
  type: {
    type: String,
    enum: [
      'COMMENT_ADDED', 'COMMENT_REPLY', 'USER_MENTIONED', 'SUGGESTION_CREATED',
      'SUGGESTION_ACCEPTED', 'SUGGESTION_REJECTED', 'DOCUMENT_CREATED',
      'DOCUMENT_UPDATED', 'DOCUMENT_SHARED', 'MEMBER_INVITED', 'MEMBER_JOINED',
      'DOCUMENT_RESTORED', 'MERGE_COMPLETED',
    ],
    required: true,
  },
  eventKey: { type: String, required: true, maxlength: 160 },
  title: { type: String, required: true, trim: true, maxlength: 200 },
  description: { type: String, required: true, trim: true, maxlength: 1000 },
  resource: {
    type: { type: String, enum: ['document', 'comment', 'suggestion', 'workspace', 'member'] },
    id: { type: Schema.Types.ObjectId },
  },
  readAt: { type: Date },
}, { timestamps: true })

notificationSchema.index({ recipientId: 1, readAt: 1, createdAt: -1 })
notificationSchema.index({ eventKey: 1 }, { unique: true })

export const Comment = model<CommentRecord>('Comment', commentSchema)
export const Suggestion = model<SuggestionRecord>('Suggestion', suggestionSchema)
export const Notification = model<NotificationRecord>('Notification', notificationSchema)
