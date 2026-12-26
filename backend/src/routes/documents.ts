import { Router } from 'express'
import { Types } from 'mongoose'
import { z } from 'zod'
import { authenticate } from '../middleware/authenticate.js'
import { requireDatabase } from '../middleware/require-database.js'
import { requireWorkspacePermission } from '../middleware/require-workspace-permission.js'
import { validateBody } from '../middleware/validate-request.js'
import { emptyDocumentJson, isDocumentJson, normalizeDocumentJson } from '../lib/document-json.js'
import { saveDocumentWithRevision } from '../lib/document-revision-write.js'
import { Document, DocumentRevision } from '../models/Document.js'
import { recordActivity, recordAudit } from '../services/tracking.js'
import { createNotification } from '../services/notifications.js'
import { Workspace } from '../models/Workspace.js'

const documentJsonSchema = z.custom<Record<string, unknown>>(isDocumentJson, 'Invalid ProseMirror document JSON.')

const createDocumentSchema = z.object({
  title: z.string().trim().min(1).max(200),
  content: documentJsonSchema.optional(),
})

const updateDocumentSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  content: documentJsonSchema.optional(),
  expectedRevision: z.number().int().min(1),
}).refine((values) => values.title !== undefined || values.content !== undefined, 'At least one document field is required.')

function documentResponse(document: {
  id: string
  workspaceId: Types.ObjectId
  title: string
  content: Record<string, unknown>
  schemaVersion: number
  revision: number
  updatedBy: Types.ObjectId
  createdAt: Date
  updatedAt: Date
}) {
  return {
    id: document.id,
    workspaceId: document.workspaceId.toString(),
    title: document.title,
    content: document.content,
    schemaVersion: document.schemaVersion,
    revision: document.revision,
    updatedBy: document.updatedBy.toString(),
    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
  }
}

function workspaceIdFrom(params: unknown): string {
  return (params as { workspaceId: string }).workspaceId
}

export const documentsRouter = Router({ mergeParams: true })

documentsRouter.use(authenticate, requireDatabase)

documentsRouter.post(
  '/',
  requireWorkspacePermission('documents:write'),
  validateBody(createDocumentSchema),
  async (request, response, next) => {
    try {
      const workspaceId = new Types.ObjectId(workspaceIdFrom(request.params))
      const updatedBy = new Types.ObjectId(request.authUser!.id)
      const content = normalizeDocumentJson(request.body.content ?? emptyDocumentJson())
      const document = await Document.create({
        workspaceId,
        title: request.body.title,
        content,
        schemaVersion: 1,
        revision: 1,
        updatedBy,
      })
      await DocumentRevision.create({
        documentId: document._id,
        workspaceId,
        revision: 1,
        content,
        schemaVersion: 1,
        updatedBy,
        metadata: { title: document.title, reason: 'content-update' },
      })
      await recordActivity({
        actorId: updatedBy,
        workspaceId,
        resourceType: 'document',
        resourceId: document._id,
        action: 'DOCUMENT_CREATED',
        metadata: { title: document.title },
      })
      await recordAudit({
        actorId: updatedBy,
        workspaceId,
        action: 'DOCUMENT_CREATED',
        targetType: 'document',
        targetId: document._id,
        metadata: { title: document.title },
      })
      const workspace = await Workspace.findById(workspaceId).select('members')
      for (const member of workspace?.members ?? []) {
        await createNotification({
          recipientId: member.userId,
          actorId: updatedBy,
          workspaceId,
          documentId: document._id,
          type: 'DOCUMENT_CREATED',
          eventKey: `document:${document.id}:created`,
          title: 'Document created',
          description: `${document.title} was created.`,
          resource: { type: 'document', id: document._id },
        })
      }
      response.status(201).json({ document: documentResponse(document) })
    } catch (error) {
      next(error)
    }
  },
)

documentsRouter.get(
  '/',
  requireWorkspacePermission('documents:read'),
  async (request, response, next) => {
    try {
      const documents = await Document.find({ workspaceId: workspaceIdFrom(request.params) })
        .sort({ updatedAt: -1 })
        .select('workspaceId title content schemaVersion revision updatedBy createdAt updatedAt')
      response.json({ documents: documents.map(documentResponse) })
    } catch (error) {
      next(error)
    }
  },
)

documentsRouter.get(
  '/:documentId',
  requireWorkspacePermission('documents:read'),
  async (request, response, next) => {
    try {
      const document = await Document.findOne({
        _id: request.params.documentId,
        workspaceId: workspaceIdFrom(request.params),
      })
      if (!document) {
        response.status(404).json({ error: { message: 'Document not found.' } })
        return
      }
      response.json({ document: documentResponse(document) })
    } catch (error) {
      next(error)
    }
  },
)

documentsRouter.patch(
  '/:documentId',
  requireWorkspacePermission('documents:write'),
  validateBody(updateDocumentSchema),
  async (request, response, next) => {
    try {
      const { title, content, expectedRevision } = request.body as z.infer<typeof updateDocumentSchema>
      const current = await Document.findOne({
        _id: request.params.documentId,
        workspaceId: workspaceIdFrom(request.params),
      })
      if (!current) {
        response.status(404).json({ error: { message: 'Document not found.' } })
        return
      }
      if (current.revision !== expectedRevision) {
        response.status(409).json({
          error: {
            message: 'This document changed elsewhere. Reload it before saving.',
            currentRevision: current.revision,
          },
        })
        return
      }

      const normalizedCurrentContent = normalizeDocumentJson(current.content)
      const normalizedContent = content !== undefined ? normalizeDocumentJson(content) : normalizedCurrentContent
      const contentChanged = normalizedContent !== undefined
        && JSON.stringify(normalizedContent) !== JSON.stringify(normalizedCurrentContent)
      const nextTitle = title ?? current.title
      if (!contentChanged && nextTitle === current.title) {
        response.json({ document: documentResponse(current) })
        return
      }

      const updatedBy = new Types.ObjectId(request.authUser!.id)
      if (contentChanged) {
        const updated = await saveDocumentWithRevision({
          documentId: current._id,
          workspaceId: current.workspaceId,
          expectedRevision: expectedRevision,
          content: normalizedContent,
          title: nextTitle,
          schemaVersion: current.schemaVersion,
          updatedBy,
          previousUpdatedBy: current.updatedBy,
          previousContent: current.content,
          previousTitle: current.title,
          changeSummary: 'Document content updated',
          reason: 'content-update',
        })
        if (!updated) {
          response.status(409).json({
            error: {
              message: 'This document changed elsewhere. Reload it before saving.',
              currentRevision: current.revision,
            },
          })
          return
        }
        await recordActivity({
          actorId: updatedBy,
          workspaceId: current.workspaceId,
          resourceType: 'document',
          resourceId: current._id,
          action: 'DOCUMENT_EDITED',
          metadata: { revision: updated.revision },
        })
        await recordAudit({
          actorId: updatedBy,
          workspaceId: current.workspaceId,
          action: 'DOCUMENT_UPDATED',
          targetType: 'document',
          targetId: current._id,
          metadata: { revision: updated.revision },
        })
        const workspace = await Workspace.findById(current.workspaceId).select('members')
        for (const member of workspace?.members ?? []) {
          await createNotification({
            recipientId: member.userId,
            actorId: updatedBy,
            workspaceId: current.workspaceId,
            documentId: current._id,
            type: 'DOCUMENT_UPDATED',
            eventKey: `document:${current.id}:updated:${updated.revision}`,
            title: 'Document updated',
            description: `${updated.title} was updated.`,
            resource: { type: 'document', id: current._id },
          })
        }
        response.json({ document: documentResponse(updated) })
        return
      }

      const updated = await Document.findOneAndUpdate(
        {
          _id: current._id,
          workspaceId: current.workspaceId,
          revision: expectedRevision,
        },
        {
          $set: {
            title: nextTitle,
            content: normalizedCurrentContent,
            updatedBy,
          },
        },
        { new: true, runValidators: true },
      )
      if (!updated) {
        response.status(409).json({
          error: {
            message: 'This document changed elsewhere. Reload it before saving.',
            currentRevision: current.revision,
          },
        })
        return
      }
      await recordActivity({
        actorId: updatedBy,
        workspaceId: current.workspaceId,
        resourceType: 'document',
        resourceId: current._id,
        action: 'DOCUMENT_RENAMED',
        metadata: { previousTitle: current.title, title: nextTitle },
      })
      await recordAudit({
        actorId: updatedBy,
        workspaceId: current.workspaceId,
        action: 'DOCUMENT_RENAMED',
        targetType: 'document',
        targetId: current._id,
        metadata: { title: nextTitle },
      })
      response.json({ document: documentResponse(updated) })
    } catch (error) {
      next(error)
    }
  },
)
