import { Schema, model, Types } from 'mongoose'

export const workspaceRoles = ['OWNER', 'ADMIN', 'EDITOR', 'VIEWER'] as const
export type WorkspaceRole = typeof workspaceRoles[number]
export const workspaceTypes = ['COMPANY_TEAM', 'PERSONAL'] as const
export type WorkspaceType = typeof workspaceTypes[number]
export const workspaceVisibilities = ['PRIVATE'] as const
export type WorkspaceVisibility = typeof workspaceVisibilities[number]

const memberSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  role: { type: String, enum: workspaceRoles, required: true },
  joinedAt: { type: Date, required: true, default: Date.now },
}, { _id: false })

const invitationSchema = new Schema({
  email: { type: String, required: true, lowercase: true, trim: true },
  role: { type: String, enum: ['ADMIN', 'EDITOR', 'VIEWER'], required: true },
  invitedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  createdAt: { type: Date, required: true, default: Date.now },
}, { _id: false })

const workspaceSchema = new Schema({
  workspaceName: { type: String, required: true, trim: true, maxlength: 80 },
  companyName: { type: String, trim: true, maxlength: 120, default: '' },
  industry: { type: String, trim: true, maxlength: 120, default: '' },
  workspaceType: { type: String, enum: workspaceTypes, required: true, default: 'COMPANY_TEAM' },
  visibility: { type: String, enum: workspaceVisibilities, required: true, default: 'PRIVATE' },
  description: { type: String, trim: true, maxlength: 500, default: '' },
  ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  members: { type: [memberSchema], required: true, default: [] },
  invitations: { type: [invitationSchema], required: true, default: [] },
}, { timestamps: true })

workspaceSchema.index({ 'members.userId': 1, updatedAt: -1 })

export interface WorkspaceMemberRecord {
  userId: Types.ObjectId
  role: WorkspaceRole
  joinedAt: Date
}

export interface WorkspaceRecord {
  workspaceName: string
  companyName: string
  industry: string
  workspaceType: WorkspaceType
  visibility: WorkspaceVisibility
  description: string
  ownerId: Types.ObjectId
  members: WorkspaceMemberRecord[]
  createdAt: Date
  updatedAt: Date
  invitations: Array<{
    email: string
    role: Exclude<WorkspaceRole, 'OWNER'>
    invitedBy: Types.ObjectId
    createdAt: Date
  }>
}

export const Workspace = model<WorkspaceRecord>('Workspace', workspaceSchema)
