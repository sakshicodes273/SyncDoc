import { Router } from 'express'
import { Types, type HydratedDocument } from 'mongoose'
import { z } from 'zod'
import { authenticate } from '../middleware/authenticate.js'
import { requireDatabase } from '../middleware/require-database.js'
import { requireDocumentPermission } from '../middleware/require-document-permission.js'
import { validateBody } from '../middleware/validate-request.js'
import { compareDocumentJson } from '../lib/document-comparison.js'
import { saveDocumentWithRevision } from '../lib/document-revision-write.js'
import { Document, DocumentRevision, type DocumentRecord, type DocumentRevisionRecord } from '../models/Document.js'
import { User } from '../models/User.js'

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
