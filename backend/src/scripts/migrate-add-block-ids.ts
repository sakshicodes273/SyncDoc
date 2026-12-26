import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { config } from 'dotenv'
import mongoose, { Types } from 'mongoose'
import { countMissingBlockIds, normalizeDocumentJson } from '../lib/document-json.js'
import { Document, DocumentRevision } from '../models/Document.js'

config()

export interface BlockIdMigrationRecord {
  id: string
  content: Record<string, unknown>
}

export interface BlockIdMigrationPlanItem {
  id: string
  missingBefore: number
  content: Record<string, unknown>
}

export interface BlockIdMigrationPlan {
  documents: BlockIdMigrationPlanItem[]
  revisions: BlockIdMigrationPlanItem[]
  missingBlockIds: number
  changedRecords: number
}

export function buildBlockIdMigrationPlan(
  documents: BlockIdMigrationRecord[],
  revisions: BlockIdMigrationRecord[],
): BlockIdMigrationPlan {
  const planItems = (records: BlockIdMigrationRecord[]) => records.flatMap((record) => {
    const missingBefore = countMissingBlockIds(record.content)
    if (missingBefore === 0) return []
    return [{
      id: record.id,
      missingBefore,
      content: normalizeDocumentJson(record.content),
    }]
  })

  const documentPlan = planItems(documents)
  const revisionPlan = planItems(revisions)
  return {
    documents: documentPlan,
    revisions: revisionPlan,
    missingBlockIds: [...documentPlan, ...revisionPlan]
      .reduce((total, item) => total + item.missingBefore, 0),
    changedRecords: documentPlan.length + revisionPlan.length,
  }
}

export async function runBlockIdMigration(dryRun: boolean): Promise<BlockIdMigrationPlan> {
  const documentRecords = await Document.find({})
    .select('_id content')
    .lean()
  const revisionRecords = await DocumentRevision.find({})
    .select('_id content')
    .lean()

  const documents = documentRecords.map((record) => ({
    id: record._id.toString(),
    content: record.content,
  }))
  const revisions = revisionRecords.map((record) => ({
    id: record._id.toString(),
    content: record.content,
  }))
  const plan = buildBlockIdMigrationPlan(documents, revisions)

  if (!dryRun) {
    for (const item of plan.documents) {
      await Document.updateOne(
        { _id: new Types.ObjectId(item.id) },
        { $set: { content: item.content } },
      )
    }
    for (const item of plan.revisions) {
      await DocumentRevision.updateOne(
        { _id: new Types.ObjectId(item.id) },
        { $set: { content: item.content } },
      )
    }
  }

  return plan
}

function parseMode(): boolean {
  const args = process.argv.slice(2)
  const dryRun = args.includes('--dry-run')
  const apply = args.includes('--apply')
  if (dryRun && apply) throw new Error('Use either --dry-run or --apply, not both.')
  if (args.length > 0 && !dryRun && !apply) {
    throw new Error('Usage: migrate:add-block-ids [--dry-run | --apply]')
  }
  return !apply
}

const isDirectRun = process.argv[1]
  ? pathToFileURL(resolve(process.argv[1])).href === import.meta.url
  : false

if (isDirectRun) {
  try {
    const dryRun = parseMode()
    const uri = process.env.MONGODB_URI
    if (!uri) throw new Error('MONGODB_URI must be configured.')
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 })
    const plan = await runBlockIdMigration(dryRun)
    console.info(JSON.stringify({
      mode: dryRun ? 'dry-run' : 'apply',
      changedRecords: plan.changedRecords,
      missingBlockIds: plan.missingBlockIds,
      documents: plan.documents.map((item) => ({
        id: item.id,
        missingBlockIds: item.missingBefore,
      })),
      revisions: plan.revisions.map((item) => ({
        id: item.id,
        missingBlockIds: item.missingBefore,
      })),
    }, null, 2))
  } finally {
    if (mongoose.connection.readyState !== 0) await mongoose.disconnect()
  }
}
