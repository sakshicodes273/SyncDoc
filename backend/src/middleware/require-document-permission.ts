import type { RequestHandler } from 'express'
import { Types } from 'mongoose'
import { Document } from '../models/Document.js'
import { Workspace, type WorkspaceRole } from '../models/Workspace.js'
import { roleHasWorkspacePermission, type WorkspacePermission } from './require-workspace-permission.js'

export function requireDocumentPermission(permission: WorkspacePermission): RequestHandler {
  return async (request, response, next) => {
    const userId = request.authUser?.id
    const rawDocumentId = request.params.documentId
    if (!userId || typeof rawDocumentId !== 'string' || !Types.ObjectId.isValid(rawDocumentId)) {
      response.status(404).json({ error: { message: 'Document not found.' } })
      return
    }

    try {
      const document = await Document.findById(rawDocumentId)
      if (!document) {
        response.status(404).json({ error: { message: 'Document not found.' } })
        return
      }

      const workspace = await Workspace.findOne({
        _id: document.workspaceId,
        'members.userId': userId,
      })
      if (!workspace) {
        response.status(404).json({ error: { message: 'Document not found.' } })
        return
      }

      const member = workspace.members.find((entry) => entry.userId.toString() === userId)
      if (!member || !roleHasWorkspacePermission(member.role as WorkspaceRole, permission)) {
        response.status(403).json({ error: { message: 'You do not have permission to perform this action.' } })
        return
      }

      response.locals.document = document
      response.locals.workspaceRole = member.role
      next()
    } catch (error) {
      next(error)
    }
  }
}
