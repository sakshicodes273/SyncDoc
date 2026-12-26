import { Schema, model, Types } from 'mongoose'
import {
  normalizeDocumentJson,
  traceBlockRelationships,
  validateAst,
  validateAstBulkOperations,
  validateAstDocuments,
  validateAstUpdate,
} from '../lib/document-json.js'

export interface DocumentRecord {
  workspaceId: Types.ObjectId
  title: string
  content: Record<string, unknown>
  schemaVersion: number
  revision: number
  updatedBy: Types.ObjectId
  createdAt: Date
  updatedAt: Date
}

export interface DocumentRevisionRecord {
  documentId: Types.ObjectId
  workspaceId: Types.ObjectId
  revision: number
  content: Record<string, unknown>
  schemaVersion: number
  updatedBy: Types.ObjectId
  metadata: {
    title: string
    reason: 'content-update' | 'restore' | 'merge'
    changeSummary?: string
    mergeParticipants?: Types.ObjectId[]
    baseRevisionId?: Types.ObjectId
    sourceRevisionIds?: Types.ObjectId[]
    mergedAt?: Date
  }
  createdAt: Date
}

const astUpdateOperations: Array<
  'findOneAndUpdate' | 'findOneAndReplace' | 'updateOne' | 'updateMany' | 'replaceOne'
> = [
  'findOneAndUpdate',
  'findOneAndReplace',
  'updateOne',
  'updateMany',
  'replaceOne',
]

function addAstValidation(schema: Schema) {
  schema.pre('save', function validateAstBeforeSave() {
    if (!validateAst(this.content)) {
      throw new Error('Invalid ProseMirror document JSON.')
    }
    this.content = normalizeDocumentJson(this.content)
    traceBlockRelationships(this.content)
  })

  schema.pre(astUpdateOperations, function validateAstBeforeQueryUpdate() {
    validateAstUpdate(this.getUpdate())
  })

  schema.pre('insertMany', function validateAstBeforeInsertMany(documents) {
    validateAstDocuments(documents)
  })

  schema.pre('bulkWrite', function validateAstBeforeBulkWrite(operations) {
    validateAstBulkOperations(operations)
  })
}

const documentSchema = new Schema({
  workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
  title: { type: String, required: true, trim: true, maxlength: 200 },
  content: { type: Schema.Types.Mixed, required: true },
  schemaVersion: { type: Number, required: true, default: 1 },
  revision: { type: Number, required: true, default: 1, min: 1 },
  updatedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: true })

addAstValidation(documentSchema)

documentSchema.index({ workspaceId: 1, updatedAt: -1 })

const documentRevisionSchema = new Schema({
  documentId: { type: Schema.Types.ObjectId, ref: 'Document', required: true, index: true },
  workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
  revision: { type: Number, required: true, min: 1 },
  content: { type: Schema.Types.Mixed, required: true },
  schemaVersion: { type: Number, required: true, default: 1 },
  updatedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  metadata: {
    title: { type: String, required: true, maxlength: 200 },
    reason: { type: String, enum: ['content-update', 'restore', 'merge'], required: true },
    changeSummary: { type: String, trim: true, maxlength: 500 },
    mergeParticipants: [{ type: Schema.Types.ObjectId, ref: 'User' }],
    baseRevisionId: { type: Schema.Types.ObjectId, ref: 'DocumentRevision' },
    sourceRevisionIds: [{ type: Schema.Types.ObjectId, ref: 'DocumentRevision' }],
    mergedAt: { type: Date },
  },
  createdAt: { type: Date, required: true, default: Date.now },
}, { versionKey: false })

addAstValidation(documentRevisionSchema)

documentRevisionSchema.index({ documentId: 1, revision: 1 }, { unique: true })
documentRevisionSchema.index({ documentId: 1, createdAt: -1 })

export const Document = model<DocumentRecord>('Document', documentSchema)
export const DocumentRevision = model<DocumentRevisionRecord>('DocumentRevision', documentRevisionSchema)
