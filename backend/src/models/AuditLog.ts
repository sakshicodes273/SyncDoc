import { Schema, model, Types } from 'mongoose'

export interface AuditLogRecord {
  actorId: Types.ObjectId
  workspaceId?: Types.ObjectId
  action: string
  targetType: 'auth' | 'workspace' | 'document' | 'member' | 'comment' | 'suggestion'
  targetId?: Types.ObjectId
  metadata: Record<string, unknown>
  createdAt: Date
  updatedAt: Date
}

const auditLogSchema = new Schema<AuditLogRecord>({
  actorId: { type: Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', immutable: true },
  action: { type: String, required: true, maxlength: 80, immutable: true },
  targetType: {
    type: String,
    enum: ['auth', 'workspace', 'document', 'member', 'comment', 'suggestion'],
    required: true,
    immutable: true,
  },
  targetId: { type: Schema.Types.ObjectId, immutable: true },
  metadata: { type: Schema.Types.Mixed, default: {}, immutable: true },
}, { timestamps: true, versionKey: false })

auditLogSchema.index({ workspaceId: 1, createdAt: -1 })
auditLogSchema.index({ actorId: 1, createdAt: -1 })
auditLogSchema.index({ action: 1, createdAt: -1 })

export const AuditLog = model<AuditLogRecord>('AuditLog', auditLogSchema)
