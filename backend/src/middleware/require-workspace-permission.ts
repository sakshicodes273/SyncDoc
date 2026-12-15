import type { RequestHandler } from 'express'
import { Types } from 'mongoose'
import { Workspace, type WorkspaceRole } from '../models/Workspace.js'

export type WorkspacePermission = 'workspace:read' | 'workspace:manage' | 'members:manage' | 'documents:read' | 'documents:write'

const permissions: Record<WorkspaceRole, WorkspacePermission[]> = {
  OWNER: ['workspace:read', 'workspace:manage', 'members:manage', 'documents:read', 'documents:write'],
  ADMIN: ['workspace:read', 'workspace:manage', 'members:manage', 'documents:read', 'documents:write'],
  EDITOR: ['workspace:read', 'documents:read', 'documents:write'],
  VIEWER: ['workspace:read', 'documents:read'],
}

export function roleHasWorkspacePermission(role: WorkspaceRole, permission: WorkspacePermission): boolean {
  return permissions[role].includes(permission)
}

export function requireWorkspacePermission(permission: WorkspacePermission): RequestHandler {
  return async (request, response, next) => {
    const userId = request.authUser?.id
    const rawWorkspaceId = request.params.workspaceId
    const workspaceId = typeof rawWorkspaceId === 'string' ? rawWorkspaceId : undefined
    if (!userId || !workspaceId || !Types.ObjectId.isValid(workspaceId)) {
      response.status(404).json({ error: { message: 'Workspace not found.' } })
      return
    }

    try {
      const workspace = await Workspace.findOne({
        _id: workspaceId,
        'members.userId': userId,
      })
      if (!workspace) {
        response.status(404).json({ error: { message: 'Workspace not found.' } })
        return
      }

      const member = workspace.members.find((entry) => entry.userId.toString() === userId)
      if (!member || !roleHasWorkspacePermission(member.role as WorkspaceRole, permission)) {
        response.status(403).json({ error: { message: 'You do not have permission to perform this action.' } })
        return
      }

      response.locals.workspace = workspace
      response.locals.workspaceRole = member.role
      next()
    } catch (error) {
      next(error)
    }
  }
}
