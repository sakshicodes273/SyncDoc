import mongoose, { Types } from 'mongoose'
import { Activity } from '../models/Activity.js'
import { AuditLog } from '../models/AuditLog.js'

export async function recordActivity(input: {
  actorId: Types.ObjectId
  workspaceId: Types.ObjectId
  resourceType: 'document' | 'revision' | 'comment' | 'suggestion' | 'member' | 'workspace'
  resourceId: Types.ObjectId
  action: string
  metadata?: Record<string, unknown>
}) {
  if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) return null
  return Activity.create({
    ...input,
    metadata: input.metadata ?? {},
  })
}

export async function recordAudit(input: {
  actorId: Types.ObjectId
  workspaceId?: Types.ObjectId
  action: string
  targetType: 'auth' | 'workspace' | 'document' | 'member' | 'comment' | 'suggestion'
  targetId?: Types.ObjectId
  metadata?: Record<string, unknown>
}) {
  if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) return null
  return AuditLog.create({
    ...input,
    metadata: input.metadata ?? {},
  })
}
