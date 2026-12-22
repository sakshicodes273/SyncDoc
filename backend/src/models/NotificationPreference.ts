import { Schema, model, Types } from 'mongoose'

export interface NotificationPreferenceRecord {
  userId: Types.ObjectId
  comments: boolean
  replies: boolean
  mentions: boolean
  documentUpdates: boolean
  workspaceInvitations: boolean
  suggestions: boolean
  collaboration: boolean
  createdAt: Date
  updatedAt: Date
}

const notificationPreferenceSchema = new Schema<NotificationPreferenceRecord>({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true, index: true },
  comments: { type: Boolean, default: true },
  replies: { type: Boolean, default: true },
  mentions: { type: Boolean, default: true },
  documentUpdates: { type: Boolean, default: true },
  workspaceInvitations: { type: Boolean, default: true },
  suggestions: { type: Boolean, default: true },
  collaboration: { type: Boolean, default: true },
}, { timestamps: true })

export const NotificationPreference = model<NotificationPreferenceRecord>(
  'NotificationPreference',
  notificationPreferenceSchema,
)
