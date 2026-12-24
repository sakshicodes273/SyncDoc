import { Router } from 'express'
import { Types, type HydratedDocument } from 'mongoose'
import { z } from 'zod'
import { authenticate } from '../middleware/authenticate.js'
import { requireDatabase } from '../middleware/require-database.js'
import { requireWorkspacePermission } from '../middleware/require-workspace-permission.js'
import { validateBody } from '../middleware/validate-request.js'
import { User } from '../models/User.js'
import { Workspace, type WorkspaceRecord } from '../models/Workspace.js'
import { recordActivity, recordAudit } from '../services/tracking.js'
import { createNotification } from '../services/notifications.js'

const createWorkspaceSchema = z.object({
  workspaceName: z.string().trim().min(1).max(80),
  companyName: z.string().trim().max(120).default(''),
  industry: z.string().trim().max(120).default(''),
  visibility: z.literal('PRIVATE').default('PRIVATE'),
  description: z.string().trim().max(500).default(''),
})

const updateWorkspaceSchema = z.object({
  workspaceName: z.string().trim().min(1).max(80).optional(),
  companyName: z.string().trim().min(1).max(120).optional(),
  industry: z.string().trim().max(120).optional(),
  visibility: z.literal('PRIVATE').optional(),
  description: z.string().trim().max(500).optional(),
}).refine((values) => Object.keys(values).length > 0, 'At least one workspace field is required.')

const invitationSchema = z.object({
  email: z.string().trim().email().max(254).transform((email) => email.toLowerCase()),
  role: z.enum(['ADMIN', 'EDITOR', 'VIEWER']),
})

const memberRoleSchema = z.object({
  role: z.enum(['ADMIN', 'EDITOR', 'VIEWER']),
})

async function workspaceResponse(workspace: WorkspaceRecord & { id: string; createdAt: Date; updatedAt: Date }) {
  const users = await User.find({ _id: { $in: workspace.members.map((member) => member.userId) } })
    .select('_id fullName email')
  const profiles = new Map(users.map((user) => [user.id, { fullName: user.fullName, email: user.email }]))

  return {
    id: workspace.id,
    workspaceName: workspace.workspaceName,
    companyName: workspace.companyName,
    industry: workspace.industry,
    workspaceType: workspace.workspaceType,
    visibility: workspace.visibility,
    description: workspace.description,
    ownerId: workspace.ownerId.toString(),
    members: workspace.members.map((member) => ({
      userId: member.userId.toString(),
      fullName: profiles.get(member.userId.toString())?.fullName ?? null,
      email: profiles.get(member.userId.toString())?.email ?? null,
      role: member.role,
      joinedAt: member.joinedAt,
    })),
    createdAt: workspace.createdAt,
    updatedAt: workspace.updatedAt,
  }
}

function workspaceObjectId(workspace: HydratedDocument<WorkspaceRecord>): Types.ObjectId {
  return workspace._id ?? new Types.ObjectId(workspace.id)
}

export const workspacesRouter = Router()

workspacesRouter.use(authenticate, requireDatabase)

workspacesRouter.post('/', validateBody(createWorkspaceSchema), async (request, response, next) => {
  try {
    const { workspaceName, companyName, industry, visibility, description } = request.body as z.infer<typeof createWorkspaceSchema>
    const ownerId = new Types.ObjectId(request.authUser!.id)
    const workspace = await Workspace.create({
      workspaceName,
      companyName,
      industry,
      visibility,
      description,
      ownerId,
      members: [{ userId: ownerId, role: 'OWNER' }],
    })
    response.status(201).json({ workspace: await workspaceResponse(workspace) })
  } catch (error) {
    next(error)
  }
})

workspacesRouter.get('/', async (request, response, next) => {
  try {
    const workspaces = await Workspace.find({ 'members.userId': request.authUser!.id })
      .sort({ updatedAt: -1 })
      .select('workspaceName companyName industry workspaceType visibility description ownerId members createdAt updatedAt')
    response.json({ workspaces: await Promise.all(workspaces.map(workspaceResponse)) })
  } catch (error) {
    next(error)
  }
})

workspacesRouter.get('/:workspaceId', requireWorkspacePermission('workspace:read'), async (request, response, next) => {
  try {
    response.json({ workspace: await workspaceResponse(response.locals.workspace) })
  } catch (error) {
    next(error)
  }
})

workspacesRouter.get(
  '/:workspaceId/invitations',
  requireWorkspacePermission('members:manage'),
  (request, response) => {
    const workspace = response.locals.workspace as HydratedDocument<WorkspaceRecord>
    response.json({
      invitations: workspace.invitations.map(({ email, role, createdAt }) => ({
        email,
        role,
        status: 'pending',
        createdAt,
      })),
    })
  },
)

workspacesRouter.patch(
  '/:workspaceId',
  requireWorkspacePermission('workspace:manage'),
  validateBody(updateWorkspaceSchema),
  async (request, response, next) => {
    try {
      const workspace = response.locals.workspace as HydratedDocument<WorkspaceRecord>
      const previousName = workspace.workspaceName
      const previousDescription = workspace.description
      Object.assign(workspace, request.body)
      await workspace.save()
      await recordActivity({
        actorId: new Types.ObjectId(request.authUser!.id),
        workspaceId: workspaceObjectId(workspace),
        resourceType: 'workspace',
        resourceId: workspaceObjectId(workspace),
        action: 'WORKSPACE_SETTINGS_CHANGED',
        metadata: { previousName, previousDescription },
      })
      await recordAudit({
        actorId: new Types.ObjectId(request.authUser!.id),
        workspaceId: workspaceObjectId(workspace),
        action: 'WORKSPACE_SETTINGS_CHANGED',
        targetType: 'workspace',
        targetId: workspaceObjectId(workspace),
        metadata: { workspaceName: workspace.workspaceName },
      })
      response.json({ workspace: await workspaceResponse(workspace) })
    } catch (error) {
      next(error)
    }
  },
)

workspacesRouter.post(
  '/:workspaceId/invitations',
  requireWorkspacePermission('members:manage'),
  validateBody(invitationSchema),
  async (request, response, next) => {
    try {
      const { email, role } = request.body as z.infer<typeof invitationSchema>
      const workspace = response.locals.workspace as HydratedDocument<WorkspaceRecord>
      const member = await User.findOne({ email }).select('_id')
      if (member && workspace.members.some((entry) => entry.userId.toString() === member.id)) {
        response.status(409).json({ error: { message: 'This user is already a workspace member.' } })
        return
      }
      if (workspace.invitations.some((invitation) => invitation.email === email)) {
        response.status(409).json({ error: { message: 'A pending invitation already exists for this email.' } })
        return
      }

      const invitation = {
        email,
        role,
        invitedBy: new Types.ObjectId(request.authUser!.id),
        createdAt: new Date(),
      }
      workspace.invitations.push(invitation)
      await workspace.save()
      const actorId = new Types.ObjectId(request.authUser!.id)
      await recordActivity({
        actorId,
        workspaceId: workspaceObjectId(workspace),
        resourceType: 'member',
        resourceId: workspaceObjectId(workspace),
        action: 'MEMBER_INVITED',
        metadata: { email, role },
      })
      await recordAudit({
        actorId,
        workspaceId: workspaceObjectId(workspace),
        action: 'MEMBER_INVITED',
        targetType: 'member',
        metadata: { email, role },
      })
      if (member) {
        await createNotification({
          recipientId: member._id,
          actorId,
          workspaceId: workspaceObjectId(workspace),
          type: 'MEMBER_INVITED',
          eventKey: `invitation:${workspace.id}:${email}`,
          title: 'Workspace invitation',
          description: `You were invited to ${workspace.workspaceName}.`,
          resource: { type: 'workspace', id: workspaceObjectId(workspace) },
        })
      }
      response.status(201).json({
        invitation: { email: invitation.email, role: invitation.role, status: 'pending', createdAt: invitation.createdAt },
      })
    } catch (error) {
      next(error)
    }
  },
)

workspacesRouter.post(
  '/:workspaceId/invitations/accept',
  async (request, response, next) => {
    try {
      const rawWorkspaceId = request.params.workspaceId
      if (typeof rawWorkspaceId !== 'string' || !Types.ObjectId.isValid(rawWorkspaceId)) {
        response.status(404).json({ error: { message: 'Workspace not found.' } })
        return
      }
      const workspace = await Workspace.findById(rawWorkspaceId)
      if (!workspace) {
        response.status(404).json({ error: { message: 'Workspace not found.' } })
        return
      }
      const email = request.authUser!.email.toLowerCase()
      const invitationIndex = workspace.invitations.findIndex((invitation) => invitation.email === email)
      if (invitationIndex === -1) {
        response.status(404).json({ error: { message: 'Invitation not found.' } })
        return
      }
      const invitation = workspace.invitations[invitationIndex]!
      if (workspace.members.some((member) => member.userId.toString() === request.authUser!.id)) {
        response.status(409).json({ error: { message: 'You are already a workspace member.' } })
        return
      }
      const userId = new Types.ObjectId(request.authUser!.id)
      workspace.members.push({ userId, role: invitation.role, joinedAt: new Date() })
      workspace.invitations.splice(invitationIndex, 1)
      await workspace.save()
      await recordActivity({
        actorId: userId,
        workspaceId: workspaceObjectId(workspace),
        resourceType: 'member',
        resourceId: userId,
        action: 'MEMBER_JOINED',
        metadata: { role: invitation.role },
      })
      await recordAudit({
        actorId: userId,
        workspaceId: workspaceObjectId(workspace),
        action: 'MEMBER_JOINED',
        targetType: 'member',
        targetId: userId,
        metadata: { role: invitation.role },
      })
      for (const member of workspace.members) {
        await createNotification({
          recipientId: member.userId,
          actorId: userId,
          workspaceId: workspaceObjectId(workspace),
          type: 'MEMBER_JOINED',
          eventKey: `workspace:${workspace.id}:member:${userId.toString()}:joined`,
          title: 'Member joined',
          description: `${request.authUser!.fullName} joined ${workspace.workspaceName}.`,
          resource: { type: 'member', id: userId },
        })
      }
      response.status(200).json({ workspace: await workspaceResponse(workspace) })
    } catch (error) {
      next(error)
    }
  },
)

workspacesRouter.patch(
  '/:workspaceId/members/:memberId',
  requireWorkspacePermission('members:manage'),
  validateBody(memberRoleSchema),
  async (request, response, next) => {
    try {
      const workspace = response.locals.workspace as HydratedDocument<WorkspaceRecord>
      const rawMemberId = request.params.memberId
      const memberId = typeof rawMemberId === 'string' ? rawMemberId : undefined
      const member = memberId
        ? workspace.members.find((entry) => entry.userId.toString() === memberId)
        : undefined
      if (!member) {
        response.status(404).json({ error: { message: 'Workspace member not found.' } })
        return
      }

      const role = request.body.role as z.infer<typeof memberRoleSchema>['role']
      const actorRole = response.locals.workspaceRole as string
      if (member.role === 'OWNER' || (actorRole === 'ADMIN' && (member.role === 'ADMIN' || role === 'ADMIN'))) {
        response.status(403).json({ error: { message: 'You do not have permission to change this member role.' } })
        return
      }

      member.role = role
      await workspace.save()
      response.json({ member: { userId: member.userId.toString(), role: member.role, joinedAt: member.joinedAt } })
    } catch (error) {
      next(error)
    }
  },
)

workspacesRouter.delete(
  '/:workspaceId/members/:memberId',
  requireWorkspacePermission('members:manage'),
  async (request, response, next) => {
    try {
      const workspace = response.locals.workspace as HydratedDocument<WorkspaceRecord>
      const rawMemberId = request.params.memberId
      const memberId = typeof rawMemberId === 'string' ? rawMemberId : undefined
      const memberIndex = memberId
        ? workspace.members.findIndex((entry) => entry.userId.toString() === memberId)
        : -1
      if (memberIndex === -1) {
        response.status(404).json({ error: { message: 'Workspace member not found.' } })
        return
      }

      const actorRole = response.locals.workspaceRole as string
      const member = workspace.members[memberIndex]!
      if (member.role === 'OWNER' || (actorRole === 'ADMIN' && member.role === 'ADMIN')) {
        response.status(403).json({ error: { message: 'You do not have permission to remove this member.' } })
        return
      }

      workspace.members.splice(memberIndex, 1)
      await workspace.save()
      const actorId = new Types.ObjectId(request.authUser!.id)
      await recordActivity({
        actorId,
        workspaceId: workspaceObjectId(workspace),
        resourceType: 'member',
        resourceId: member.userId ?? new Types.ObjectId(memberId!),
        action: 'MEMBER_REMOVED',
        metadata: { role: member.role },
      })
      await recordAudit({
        actorId,
        workspaceId: workspaceObjectId(workspace),
        action: 'MEMBER_REMOVED',
        targetType: 'member',
        targetId: member.userId ?? new Types.ObjectId(memberId!),
        metadata: { role: member.role },
      })
      response.status(204).end()
    } catch (error) {
      next(error)
    }
  },
)
