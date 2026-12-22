import { Schema, model, Types } from 'mongoose'

export interface ActivityRecord {
  actorId: Types.ObjectId
  workspaceId: Types.ObjectId
  resourceType: 'document' | 'revision' | 'comment' | 'suggestion' | 'member' | 'workspace'
  resourceId: Types.ObjectId
  action: string
  metadata: Record<string, unknown>
  createdAt: Date
  updatedAt: Date
}

const activitySchema = new Schema<ActivityRecord>({
  actorId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
  resourceType: {
    type: String,
    enum: ['document', 'revision', 'comment', 'suggestion', 'member', 'workspace'],
    required: true,
  },
  resourceId: { type: Schema.Types.ObjectId, required: true },
  action: { type: String, required: true, trim: true, maxlength: 80 },
  metadata: { type: Schema.Types.Mixed, default: {} },
}, { timestamps: true })

activitySchema.index({ workspaceId: 1, createdAt: -1 })
activitySchema.index({ resourceType: 1, resourceId: 1, createdAt: -1 })
activitySchema.index({ actorId: 1, createdAt: -1 })

export const Activity = model<ActivityRecord>('Activity', activitySchema)
