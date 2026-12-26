import mongoose, { Types, type HydratedDocument } from 'mongoose'
import { Document, DocumentRevision, type DocumentRecord } from '../models/Document.js'
import { normalizeDocumentJson } from './document-json.js'

interface RevisionWriteInput {
  documentId: Types.ObjectId
  workspaceId: Types.ObjectId
  expectedRevision: number
  content: Record<string, unknown>
  title: string
  schemaVersion: number
  updatedBy: Types.ObjectId
  previousUpdatedBy: Types.ObjectId
  previousContent: Record<string, unknown>
  previousTitle: string
  changeSummary: string
  reason: 'content-update' | 'restore' | 'merge'
  mergeMetadata?: {
    mergeParticipants: Types.ObjectId[]
    baseRevisionId: Types.ObjectId
    sourceRevisionIds: Types.ObjectId[]
    mergedAt: Date
  }
}

class DocumentStaleError extends Error {}

function transactionUnsupported(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const code = 'code' in error ? error.code : undefined
  const codeName = 'codeName' in error ? error.codeName : undefined
  const message = error instanceof Error ? error.message : ''
  return code === 20
    || codeName === 'IllegalOperation'
    || message.includes('Transaction numbers are only allowed')
}

function revisionSetOnInsert(input: RevisionWriteInput) {
  return {
    documentId: input.documentId,
    workspaceId: input.workspaceId,
    revision: input.expectedRevision + 1,
    content: normalizeDocumentJson(input.content),
    schemaVersion: input.schemaVersion,
    updatedBy: input.updatedBy,
    metadata: {
      title: input.title,
      reason: input.reason,
      changeSummary: input.changeSummary,
      ...(input.mergeMetadata ?? {}),
    },
  }
}

export async function saveDocumentWithRevision(
  input: RevisionWriteInput,
): Promise<HydratedDocument<DocumentRecord> | null> {
  const normalizedContent = normalizeDocumentJson(input.content)
  const normalizedPreviousContent = normalizeDocumentJson(input.previousContent)
  const filter = {
    _id: input.documentId,
    workspaceId: input.workspaceId,
    revision: input.expectedRevision,
  }
  const update = {
    $set: {
      title: input.title,
      content: normalizedContent,
      updatedBy: input.updatedBy,
    },
    $inc: { revision: 1 },
  }
  const options = { new: true, runValidators: true }

  const session = await mongoose.startSession()
  try {
    let updated: HydratedDocument<DocumentRecord> | null = null
    try {
      await session.withTransaction(async () => {
        updated = await Document.findOneAndUpdate(filter, update, { ...options, session })
        if (!updated) throw new DocumentStaleError()
        await DocumentRevision.findOneAndUpdate(
          { documentId: input.documentId, revision: input.expectedRevision + 1 },
          { $setOnInsert: revisionSetOnInsert(input) },
          { upsert: true, setDefaultsOnInsert: true, session },
        )
      })
      return updated
    } catch (error) {
      if (error instanceof DocumentStaleError) return null
      if (!transactionUnsupported(error)) throw error
    }

    updated = await Document.findOneAndUpdate(filter, update, options)
    if (!updated) return null

    try {
      await DocumentRevision.findOneAndUpdate(
        { documentId: input.documentId, revision: input.expectedRevision + 1 },
        { $setOnInsert: revisionSetOnInsert(input) },
        { upsert: true, setDefaultsOnInsert: true },
      )
    } catch (error) {
      await Document.findOneAndUpdate(
        {
          _id: input.documentId,
          workspaceId: input.workspaceId,
          revision: input.expectedRevision + 1,
          updatedBy: input.updatedBy,
        },
        {
          $set: {
            content: normalizedPreviousContent,
            title: input.previousTitle,
            updatedBy: input.previousUpdatedBy,
          },
          $inc: { revision: -1 },
        },
      )
      throw error
    }
    return updated
  } finally {
    await session.endSession()
  }
}
