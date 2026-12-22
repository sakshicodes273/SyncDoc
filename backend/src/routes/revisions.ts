import { Router } from 'express'
import mongoose, { Types, type HydratedDocument } from 'mongoose'
import { z } from 'zod'
import { authenticate } from '../middleware/authenticate.js'
import { requireDatabase } from '../middleware/require-database.js'
import { requireDocumentPermission } from '../middleware/require-document-permission.js'
import { validateBody } from '../middleware/validate-request.js'
import { compareDocumentJson } from '../lib/document-comparison.js'
import { mergeDocumentJson, type MergeResolution } from '../lib/document-merge.js'
import { saveDocumentWithRevision } from '../lib/document-revision-write.js'
import { Document, DocumentRevision, type DocumentRecord, type DocumentRevisionRecord } from '../models/Document.js'
import { User } from '../models/User.js'
import { recordActivity, recordAudit } from '../services/tracking.js'
import { createNotification } from '../services/notifications.js'
import { Workspace } from '../models/Workspace.js'

const listSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
})

const compareSchema = z.object({
  previousRevisionId: z.string().refine(Types.ObjectId.isValid, 'Invalid previous revision ID.'),
  currentRevisionId: z.string().refine(Types.ObjectId.isValid, 'Invalid current revision ID.'),
})

const restoreSchema = z.object({
  expectedRevision: z.number().int().min(1),
})

const mergeRevisionIdsSchema = z.object({
  baseRevisionId: z.string().refine(Types.ObjectId.isValid, 'Invalid base revision ID.'),
  userARevisionId: z.string().refine(Types.ObjectId.isValid, 'Invalid User A revision ID.'),
  userBRevisionId: z.string().refine(Types.ObjectId.isValid, 'Invalid User B revision ID.'),
})

const mergePreviewSchema = mergeRevisionIdsSchema

const mergeResolveSchema = mergeRevisionIdsSchema.extend({
  expectedRevision: z.number().int().min(1),
  resolutions: z.array(z.object({
    conflictId: z.string().min(1),
    choice: z.enum(['userA', 'userB', 'manual']),
    manualValue: z.unknown().optional(),
  })).max(500),
})

function revisionResponse(
  revision: DocumentRevisionRecord & { _id: Types.ObjectId },
  editorName: string,
) {
  return {
    id: revision._id.toString(),
    documentId: revision.documentId.toString(),
    workspaceId: revision.workspaceId.toString(),
    revision: revision.revision,
    content: revision.content,
    schemaVersion: revision.schemaVersion,
    updatedBy: revision.updatedBy.toString(),
    editorName,
    changeSummary: revision.metadata.changeSummary,
    metadata: revision.metadata,
    createdAt: revision.createdAt,
  }
}

function documentResponse(document: HydratedDocument<DocumentRecord>) {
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

async function editorNames(revisions: Array<DocumentRevisionRecord & { _id: Types.ObjectId }>) {
  const ids = [...new Set(revisions.map((revision) => revision.updatedBy.toString()))]
  const users = await User.find({ _id: { $in: ids } }).select('fullName')
  const names = new Map(users.map((user) => [user.id, user.fullName]))
  return revisions.map((revision) => names.get(revision.updatedBy.toString()) ?? 'Unknown editor')
}

async function revisionsForDocument(
  document: HydratedDocument<DocumentRecord>,
  ids: { baseRevisionId: string; userARevisionId: string; userBRevisionId: string },
) {
  const revisionIds = [ids.baseRevisionId, ids.userARevisionId, ids.userBRevisionId]
  const revisions = await DocumentRevision.find({
    documentId: document._id,
    _id: { $in: revisionIds },
  }).lean()
  const byId = new Map(revisions.map((revision) => [revision._id.toString(), revision]))
  const base = byId.get(ids.baseRevisionId)
  const userA = byId.get(ids.userARevisionId)
  const userB = byId.get(ids.userBRevisionId)
  if (!base || !userA || !userB) return null
  return { base, userA, userB }
}

export const revisionsRouter = Router({ mergeParams: true })

revisionsRouter.use(authenticate, requireDatabase)

revisionsRouter.get(
  '/:documentId/revisions',
  requireDocumentPermission('documents:read'),
  async (request, response, next) => {
    try {
      const parsed = listSchema.safeParse(request.query)
      if (!parsed.success) {
        response.status(400).json({ error: { message: 'Invalid pagination parameters.' } })
        return
      }
      const document = response.locals.document as HydratedDocument<DocumentRecord>
      const { page, limit } = parsed.data
      const [revisions, total] = await Promise.all([
        DocumentRevision.find({ documentId: document._id })
          .sort({ revision: -1 })
          .skip((page - 1) * limit)
          .limit(limit)
          .lean(),
        DocumentRevision.countDocuments({ documentId: document._id }),
      ])
      const names = await editorNames(revisions as Array<DocumentRevisionRecord & { _id: Types.ObjectId }>)
      response.json({
        revisions: revisions.map((revision, index) =>
          revisionResponse(revision as DocumentRevisionRecord & { _id: Types.ObjectId }, names[index]!)),
        pagination: {
          page,
          limit,
          total,
          pageCount: Math.ceil(total / limit),
        },
      })
    } catch (error) {
      next(error)
    }
  },
)

revisionsRouter.post(
  '/:documentId/revisions/compare',
  requireDocumentPermission('documents:read'),
  validateBody(compareSchema),
  async (request, response, next) => {
    try {
      const document = response.locals.document as HydratedDocument<DocumentRecord>
      const { previousRevisionId, currentRevisionId } = request.body as z.infer<typeof compareSchema>
      const revisions = await DocumentRevision.find({
        documentId: document._id,
        _id: { $in: [previousRevisionId, currentRevisionId] },
      }).lean()
      const previous = revisions.find((revision) => revision._id.toString() === previousRevisionId)
      const current = revisions.find((revision) => revision._id.toString() === currentRevisionId)
      if (!previous || !current) {
        response.status(404).json({ error: { message: 'Revision not found.' } })
        return
      }
      const comparison = compareDocumentJson(previous.content, current.content)
      response.json({ comparison })
    } catch (error) {
      next(error)
    }
  },
)

revisionsRouter.get(
  '/:documentId/conflicts',
  requireDocumentPermission('documents:read'),
  async (request, response, next) => {
    try {
      const parsed = mergeRevisionIdsSchema.safeParse(request.query)
      if (!parsed.success) {
        response.status(400).json({ error: { message: 'Invalid merge revision IDs.' } })
        return
      }
      const document = response.locals.document as HydratedDocument<DocumentRecord>
      const revisions = await revisionsForDocument(document, parsed.data)
      if (!revisions) {
        response.status(404).json({ error: { message: 'Revision not found.' } })
        return
      }
      const result = mergeDocumentJson(
        revisions.base.content,
        revisions.userA.content,
        revisions.userB.content,
      )
      response.json({
        conflicts: result.conflicts,
        independentChanges: result.independentChanges,
        hasUnresolvedConflicts: result.hasUnresolvedConflicts,
      })
    } catch (error) {
      next(error)
    }
  },
)

revisionsRouter.post(
  '/:documentId/merge/preview',
  requireDocumentPermission('documents:read'),
  validateBody(mergePreviewSchema),
  async (request, response, next) => {
    try {
      const document = response.locals.document as HydratedDocument<DocumentRecord>
      const revisions = await revisionsForDocument(document, request.body)
      if (!revisions) {
        response.status(404).json({ error: { message: 'Revision not found.' } })
        return
      }
      const result = mergeDocumentJson(
        revisions.base.content,
        revisions.userA.content,
        revisions.userB.content,
      )
      response.json(result)
    } catch (error) {
      next(error)
    }
  },
)

revisionsRouter.post(
  '/:documentId/merge/resolve',
  requireDocumentPermission('documents:write'),
  validateBody(mergeResolveSchema),
  async (request, response, next) => {
    try {
      const document = response.locals.document as HydratedDocument<DocumentRecord>
      const body = request.body as z.infer<typeof mergeResolveSchema>
      if (document.revision !== body.expectedRevision) {
        response.status(409).json({
          error: {
            message: 'This document changed elsewhere. Reload it before merging.',
            currentRevision: document.revision,
          },
        })
        return
      }

      const revisions = await revisionsForDocument(document, body)
      if (!revisions) {
        response.status(404).json({ error: { message: 'Revision not found.' } })
        return
      }
      const result = mergeDocumentJson(
        revisions.base.content,
        revisions.userA.content,
        revisions.userB.content,
        body.resolutions as MergeResolution[],
      )
      if (result.hasUnresolvedConflicts) {
        response.status(409).json({
          error: {
            message: 'Resolve every conflict before applying the merge.',
            conflicts: result.conflicts,
          },
        })
        return
      }

      const updatedBy = new Types.ObjectId(request.authUser!.id)
      const sourceRevisionIds = [revisions.userA._id, revisions.userB._id]
      const updated = await saveDocumentWithRevision({
        documentId: document._id,
        workspaceId: document.workspaceId,
        expectedRevision: body.expectedRevision,
        content: result.document,
        title: document.title,
        schemaVersion: document.schemaVersion,
        updatedBy,
        previousUpdatedBy: document.updatedBy,
        previousContent: document.content,
        previousTitle: document.title,
        changeSummary: 'Merged document revisions',
        reason: 'merge',
        mergeMetadata: {
          mergeParticipants: [
            revisions.userA.updatedBy,
            revisions.userB.updatedBy,
            updatedBy,
          ],
          baseRevisionId: revisions.base._id,
          sourceRevisionIds,
          mergedAt: new Date(),
        },
      })
      if (!updated) {
        response.status(409).json({
          error: {
            message: 'This document changed elsewhere. Reload it before merging.',
            currentRevision: document.revision,
          },
        })
        return
      }
      const actorId = new Types.ObjectId(request.authUser!.id)
      await recordActivity({
        actorId,
        workspaceId: document.workspaceId,
        resourceType: 'document',
        resourceId: document._id,
        action: 'MERGE_COMPLETED',
        metadata: { revision: updated.revision },
      })
      await recordAudit({
        actorId,
        workspaceId: document.workspaceId,
        action: 'MERGE_COMPLETED',
        targetType: 'document',
        targetId: document._id,
        metadata: { revision: updated.revision },
      })
      if (mongoose.connection.readyState === 1 && mongoose.connection.db) {
        const workspace = await Workspace.findById(document.workspaceId).select('members')
        for (const member of workspace?.members ?? []) {
          await createNotification({
            recipientId: member.userId,
            actorId,
            workspaceId: document.workspaceId,
            documentId: document._id,
            type: 'MERGE_COMPLETED',
            eventKey: `document:${document.id}:merge:${updated.revision}`,
            title: 'Merge completed',
            description: `A merge was completed in ${document.title}.`,
            resource: { type: 'document', id: document._id },
          })
        }
      }

      const revision = await DocumentRevision.findOne({
        documentId: document._id,
        revision: updated.revision,
      }).lean()
      response.json({
        document: documentResponse(updated),
        revision: revision ? revisionResponse(
          revision as DocumentRevisionRecord & { _id: Types.ObjectId },
          request.authUser!.fullName,
        ) : undefined,
        conflicts: result.conflicts,
        independentChanges: result.independentChanges,
      })
    } catch (error) {
      next(error)
    }
  },
)

revisionsRouter.get(
  '/:documentId/revisions/:revisionId',
  requireDocumentPermission('documents:read'),
  async (request, response, next) => {
    try {
      const document = response.locals.document as HydratedDocument<DocumentRecord>
      const revisionId = request.params.revisionId
      if (typeof revisionId !== 'string' || !Types.ObjectId.isValid(revisionId)) {
        response.status(404).json({ error: { message: 'Revision not found.' } })
        return
      }
      const revision = await DocumentRevision.findOne({
        _id: revisionId,
        documentId: document._id,
      }).lean()
      if (!revision) {
        response.status(404).json({ error: { message: 'Revision not found.' } })
        return
      }
      const names = await editorNames([revision as DocumentRevisionRecord & { _id: Types.ObjectId }])
      response.json({
        revision: revisionResponse(revision as DocumentRevisionRecord & { _id: Types.ObjectId }, names[0]!),
      })
    } catch (error) {
      next(error)
    }
  },
)

revisionsRouter.post(
  '/:documentId/revisions/:revisionId/restore',
  requireDocumentPermission('documents:write'),
  validateBody(restoreSchema),
  async (request, response, next) => {
    try {
      const document = response.locals.document as HydratedDocument<DocumentRecord>
      const revisionId = request.params.revisionId
      if (typeof revisionId !== 'string' || !Types.ObjectId.isValid(revisionId)) {
        response.status(404).json({ error: { message: 'Revision not found.' } })
        return
      }
      const selected = await DocumentRevision.findOne({
        _id: revisionId,
        documentId: document._id,
      }).lean()
      if (!selected) {
        response.status(404).json({ error: { message: 'Revision not found.' } })
        return
      }

      const { expectedRevision } = request.body as z.infer<typeof restoreSchema>
      if (document.revision !== expectedRevision) {
        response.status(409).json({
          error: {
            message: 'This document changed elsewhere. Reload it before restoring.',
            currentRevision: document.revision,
          },
        })
        return
      }

      const updated = await saveDocumentWithRevision({
        documentId: document._id,
        workspaceId: document.workspaceId,
        expectedRevision,
        content: selected.content,
        title: document.title,
        schemaVersion: document.schemaVersion,
        updatedBy: new Types.ObjectId(request.authUser!.id),
        previousUpdatedBy: document.updatedBy,
        previousContent: document.content,
        previousTitle: document.title,
        changeSummary: `Restored revision ${selected.revision}`,
        reason: 'restore',
      })
      if (!updated) {
        response.status(409).json({
          error: {
            message: 'This document changed elsewhere. Reload it before restoring.',
            currentRevision: document.revision,
          },
        })
        return
      }
      const actorId = new Types.ObjectId(request.authUser!.id)
      await recordActivity({
        actorId,
        workspaceId: document.workspaceId,
        resourceType: 'revision',
        resourceId: selected._id,
        action: 'REVISION_RESTORED',
        metadata: { documentId: document.id, restoredRevision: selected.revision, revision: updated.revision },
      })
      await recordAudit({
        actorId,
        workspaceId: document.workspaceId,
        action: 'DOCUMENT_RESTORED',
        targetType: 'document',
        targetId: document._id,
        metadata: { restoredRevision: selected.revision, revision: updated.revision },
      })
      if (mongoose.connection.readyState === 1 && mongoose.connection.db) {
        const workspace = await Workspace.findById(document.workspaceId).select('members')
        for (const member of workspace?.members ?? []) {
          await createNotification({
            recipientId: member.userId,
            actorId,
            workspaceId: document.workspaceId,
            documentId: document._id,
            type: 'DOCUMENT_RESTORED',
            eventKey: `document:${document.id}:restore:${updated.revision}`,
            title: 'Document restored',
            description: `${document.title} was restored to revision ${selected.revision}.`,
            resource: { type: 'document', id: document._id },
          })
        }
      }

      const revision = await DocumentRevision.findOne({
        documentId: document._id,
        revision: updated.revision,
      }).lean()
      response.json({
        document: documentResponse(updated),
        revision: revision ? revisionResponse(
          revision as DocumentRevisionRecord & { _id: Types.ObjectId },
          request.authUser!.fullName,
        ) : undefined,
      })
    } catch (error) {
      next(error)
    }
  },
)
