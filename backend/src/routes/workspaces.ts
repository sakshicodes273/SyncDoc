import { Router } from 'express'
import { Types, type HydratedDocument } from 'mongoose'
import { z } from 'zod'
import { authenticate } from '../middleware/authenticate.js'
import { requireDatabase } from '../middleware/require-database.js'
import { requireWorkspacePermission } from '../middleware/require-workspace-permission.js'
import { validateBody } from '../middleware/validate-request.js'
import { User } from '../models/User.js'
import { Workspace, type WorkspaceRecord } from '../models/Workspace.js'

const createWorkspaceSchema = z.object({
  workspaceName: z.string().trim().min(1).max(80),
  description: z.string().trim().max(500).default(''),
})

const updateWorkspaceSchema = z.object({
  workspaceName: z.string().trim().min(1).max(80).optional(),
  description: z.string().trim().max(500).optional(),
}).refine((values) => Object.keys(values).length > 0, 'At least one workspace field is required.')

const invitationSchema = z.object({
  email: z.string().trim().email().max(254).transform((email) => email.toLowerCase()),
  role: z.enum(['ADMIN', 'EDITOR', 'VIEWER']),
})

function workspaceResponse(workspace: WorkspaceRecord & { id: string; createdAt: Date; updatedAt: Date }) {
  return {
    id: workspace.id,
    workspaceName: workspace.workspaceName,
    description: workspace.description,
    ownerId: workspace.ownerId.toString(),
    members: workspace.members.map((member) => ({
      userId: member.userId.toString(),
      role: member.role,
      joinedAt: member.joinedAt,
    })),
    createdAt: workspace.createdAt,
    updatedAt: workspace.updatedAt,
  }
}

export const workspacesRouter = Router()

workspacesRouter.use(authenticate, requireDatabase)

workspacesRouter.post('/', validateBody(createWorkspaceSchema), async (request, response, next) => {
  try {
    const { workspaceName, description } = request.body as z.infer<typeof createWorkspaceSchema>
    const ownerId = new Types.ObjectId(request.authUser!.id)
    const workspace = await Workspace.create({
      workspaceName,
      description,
      ownerId,
      members: [{ userId: ownerId, role: 'OWNER' }],
    })
    response.status(201).json({ workspace: workspaceResponse(workspace) })
  } catch (error) {
    next(error)
  }
})

workspacesRouter.get('/', async (request, response, next) => {
  try {
    const workspaces = await Workspace.find({ 'members.userId': request.authUser!.id })
      .sort({ updatedAt: -1 })
      .select('workspaceName description ownerId members createdAt updatedAt')
    response.json({ workspaces: workspaces.map(workspaceResponse) })
  } catch (error) {
    next(error)
  }
})

workspacesRouter.get('/:workspaceId', requireWorkspacePermission('workspace:read'), (request, response) => {
  response.json({ workspace: workspaceResponse(response.locals.workspace) })
})

workspacesRouter.patch(
  '/:workspaceId',
  requireWorkspacePermission('workspace:manage'),
  validateBody(updateWorkspaceSchema),
  async (request, response, next) => {
    try {
      const workspace = response.locals.workspace as HydratedDocument<WorkspaceRecord>
      Object.assign(workspace, request.body)
      await workspace.save()
      response.json({ workspace: workspaceResponse(workspace) })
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
      response.status(201).json({
        invitation: { email: invitation.email, role: invitation.role, status: 'pending', createdAt: invitation.createdAt },
      })
    } catch (error) {
      next(error)
    }
  },
)
