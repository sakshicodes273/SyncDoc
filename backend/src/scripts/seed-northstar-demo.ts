import { randomBytes } from 'node:crypto'
import { config } from 'dotenv'
import bcrypt from 'bcryptjs'
import mongoose, { Types } from 'mongoose'
import { Activity } from '../models/Activity.js'
import { Document, DocumentRevision } from '../models/Document.js'
import { Comment, Suggestion } from '../models/Review.js'
import { User } from '../models/User.js'
import { Workspace, type WorkspaceRole } from '../models/Workspace.js'

config()

const workspaceName = 'Northstar Demo Works'
const demoMembers: Array<{ fullName: string; email: string; role: Exclude<WorkspaceRole, 'OWNER'> }> = [
  { fullName: 'Devon Park', email: 'devon.park@example.com', role: 'ADMIN' },
  { fullName: 'Ari Kim', email: 'ari.kim@example.com', role: 'EDITOR' },
  { fullName: 'Rowan Blake', email: 'rowan.blake@example.com', role: 'EDITOR' },
  { fullName: 'Skyler Reed', email: 'skyler.reed@example.com', role: 'VIEWER' },
]

const demoDocuments = [
  {
    slug: 'company-overview',
    title: 'Company Overview',
    paragraphs: [
      'Northstar Demo Works is a fictional product studio helping small teams coordinate customer-facing projects.',
      'The company brings product, engineering, and customer operations together around clear ownership and shared decisions.',
      'This workspace contains fictional planning material for local development and product demonstrations.',
    ],
  },
  {
    slug: 'product-roadmap',
    title: 'Product Roadmap',
    paragraphs: [
      'Focus: make project status, decisions, and document changes easy for every team member to follow.',
      'Near-term outcomes include a guided team workspace, dependable revision history, and a smoother review process.',
      'Roadmap decisions should be reviewed with customer operations before each release milestone.',
    ],
  },
  {
    slug: 'customer-operations',
    title: 'Customer Operations Playbook',
    paragraphs: [
      'Triage new requests by customer impact, urgency, and whether a safe workaround is available.',
      'Route product questions to the product lead and reproducible technical issues to the engineering on-call.',
      'Record the resolution and follow-up owner so the customer receives a clear, timely update.',
    ],
  },
  {
    slug: 'project-delivery-plan',
    title: 'Project Delivery Plan',
    paragraphs: [
      'Start each project with a named sponsor, measurable outcome, delivery owner, and review date.',
      'Break delivery into small milestones and publish scope changes with the reason and decision owner.',
      'Close the project with a short handoff covering support, documentation, and remaining risks.',
    ],
  },
  {
    slug: 'team-meeting-notes',
    title: 'Team Meeting Notes',
    paragraphs: [
      'The team reviewed the roadmap, the customer request queue, and progress on the next release.',
      'Decision: keep the current release focused and move lower-priority requests into the next planning cycle.',
      'Action: each workstream lead will post a short update before the next weekly review.',
    ],
  },
] as const

type DemoDocument = typeof demoDocuments[number]

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function assertSafeDevelopmentDatabase(uri: string | undefined): void {
  if ((process.env.NODE_ENV ?? 'development') !== 'development') {
    throw new Error('The Northstar demo seed can only run when NODE_ENV is development.')
  }
  if (!uri) throw new Error('MONGODB_URI must be configured for a local development database.')

  const authority = uri.match(/^mongodb(?:\+srv)?:\/\/(?:[^@/]+@)?(\[[^\]]+\]|[^/:?]+)/)?.[1]
  if (!authority || !['localhost', '127.0.0.1', '::1'].includes(authority.replace(/^\[|\]$/g, ''))) {
    throw new Error('The Northstar demo seed only writes to localhost MongoDB.')
  }
}

async function findOwner() {
  const workflows = await Workspace.find({ workspaceName: { $regex: /^Workflow$/i } }).select('ownerId')
  if (workflows.length !== 1) {
    throw new Error('Exactly one existing Workflow workspace is required to identify the current owner.')
  }
  const workflow = workflows[0]!
  const owner = await User.findById(workflow.ownerId)
  if (!owner) throw new Error('The Workflow owner account no longer exists.')
  return owner
}

async function ensureDemoUser(member: typeof demoMembers[number]) {
  const existing = await User.findOne({ email: member.email })
  if (existing) return existing

  const passwordHash = await bcrypt.hash(randomBytes(32).toString('hex'), 12)
  return User.create({ fullName: member.fullName, email: member.email, passwordHash })
}

function documentContent(document: DemoDocument): Record<string, unknown> {
  return {
    type: 'doc',
    content: [
      {
        type: 'heading',
        attrs: { id: `northstar-${document.slug}-title`, level: 1 },
        content: [{ type: 'text', text: document.title }],
      },
      ...document.paragraphs.map((text, index) => ({
        type: 'paragraph',
        attrs: { id: `northstar-${document.slug}-p${index + 1}` },
        content: [{ type: 'text', text }],
      })),
    ],
  }
}

async function ensureWorkspace(ownerId: Types.ObjectId, users: Array<{ userId: Types.ObjectId; role: Exclude<WorkspaceRole, 'OWNER'> }>) {
  const matches = await Workspace.find({ workspaceName: { $regex: /^Northstar Demo Works$/i } })
  if (matches.length > 1) throw new Error('Multiple Northstar Demo Works workspaces exist; refusing to choose one.')

  let workspace = matches[0]
  let created = false
  if (workspace) {
    if (workspace.ownerId.toString() !== ownerId.toString()) {
      throw new Error('The existing Northstar workspace has a different owner; refusing to change it.')
    }
    if (workspace.workspaceType !== 'COMPANY_TEAM') {
      throw new Error('The existing Northstar workspace has a different type; refusing to change it.')
    }
  } else {
    workspace = await Workspace.create({
      workspaceName,
      workspaceType: 'COMPANY_TEAM',
      description: 'Fictional company workspace for local product and team demonstrations.',
      ownerId,
      members: [{ userId: ownerId, role: 'OWNER', joinedAt: new Date() }],
    })
    created = true
  }

  if (!workspace.description.trim()) {
    workspace.description = 'Fictional company workspace for local product and team demonstrations.'
  }
  const ownerMember = workspace.members.find((member) => member.userId.toString() === ownerId.toString())
  if (!ownerMember) {
    workspace.members.push({ userId: ownerId, role: 'OWNER', joinedAt: new Date() })
  } else if (ownerMember.role !== 'OWNER') {
    throw new Error('The Northstar owner membership has a conflicting role; refusing to change it.')
  }

  let membersAdded = 0
  for (const member of users) {
    const existing = workspace.members.find((entry) => entry.userId.toString() === member.userId.toString())
    if (existing) {
      if (existing.role !== member.role) {
        throw new Error('A Northstar demo account has a conflicting role; refusing to change it.')
      }
      continue
    }
    workspace.members.push({ userId: member.userId, role: member.role, joinedAt: new Date() })
    membersAdded += 1
  }

  if (workspace.isModified('description') || workspace.isModified('members')) await workspace.save()
  return { workspace, created, membersAdded }
}

async function ensureDocument(workspaceId: Types.ObjectId, ownerId: Types.ObjectId, definition: DemoDocument) {
  const existing = await Document.findOne({
    workspaceId,
    title: { $regex: new RegExp(`^${definition.title}$`, 'i') },
  })
  if (existing) {
    const blocks = existing.content.content
    const isSeeded = Array.isArray(blocks) && blocks.some((block) =>
      isRecord(block)
      && isRecord(block.attrs)
      && block.attrs.id === `northstar-${definition.slug}-title`,
    )
    return { document: existing, created: false, isSeeded }
  }

  const document = await Document.create({
    workspaceId,
    title: definition.title,
    content: documentContent(definition),
    schemaVersion: 1,
    revision: 1,
    updatedBy: ownerId,
  })
  return { document, created: true, isSeeded: true }
}

async function ensureRevision(document: Awaited<ReturnType<typeof ensureDocument>>['document'], workspaceId: Types.ObjectId, actorId: Types.ObjectId) {
  if (await DocumentRevision.exists({ documentId: document._id, revision: document.revision })) return false

  const revision = await DocumentRevision.findOneAndUpdate(
    { documentId: document._id, revision: document.revision },
    {
      $setOnInsert: {
        documentId: document._id,
        workspaceId,
        revision: document.revision,
        content: document.content,
        schemaVersion: document.schemaVersion,
        updatedBy: actorId,
        metadata: { title: document.title, reason: 'content-update', changeSummary: 'Northstar demo baseline' },
      },
    },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
  )
  if (!revision) throw new Error(`Could not create the initial revision for "${document.title}".`)
  return true
}

async function ensureComment(input: {
  documentId: Types.ObjectId
  workspaceId: Types.ObjectId
  authorId: Types.ObjectId
  content: string
}) {
  const existing = await Comment.findOne(input).select('_id')
  if (existing) return { commentId: existing._id, created: false }
  const comment = await Comment.create({ ...input, mentions: [], status: 'OPEN' })
  return { commentId: comment._id, created: true }
}

async function ensureSuggestion(input: {
  documentId: Types.ObjectId
  workspaceId: Types.ObjectId
  authorId: Types.ObjectId
  anchor: { nodeId: string; documentRevision: number }
  originalContent: string
  proposedContent: string
}) {
  const existing = await Suggestion.findOne({
    documentId: input.documentId,
    authorId: input.authorId,
    'anchor.nodeId': input.anchor.nodeId,
    originalContent: input.originalContent,
    proposedContent: input.proposedContent,
  }).select('_id')
  if (existing) return { suggestionId: existing._id, created: false }
  const suggestion = await Suggestion.create({ ...input, status: 'PENDING' })
  return { suggestionId: suggestion._id, created: true }
}

async function ensureActivity(input: {
  key: string
  actorId: Types.ObjectId
  workspaceId: Types.ObjectId
  resourceType: 'document' | 'revision' | 'comment' | 'suggestion' | 'member'
  resourceId: Types.ObjectId
  action: string
  metadata: Record<string, unknown>
  ageMs: number
}) {
  const exists = await Activity.exists({ workspaceId: input.workspaceId, 'metadata.seedKey': input.key })
  if (exists) return false
  await Activity.create({
    actorId: input.actorId,
    workspaceId: input.workspaceId,
    resourceType: input.resourceType,
    resourceId: input.resourceId,
    action: input.action,
    metadata: { ...input.metadata, seedKey: input.key },
    createdAt: new Date(Date.now() - input.ageMs),
  })
  return true
}

async function seedNorthstarDemo(): Promise<void> {
  assertSafeDevelopmentDatabase(process.env.MONGODB_URI)
  const workspaces = await Workspace.find({ workspaceName: { $regex: /^Northstar Demo Works$/i } }).select('_id ownerId workspaceType')
  if (workspaces.length > 1) throw new Error('Multiple Northstar Demo Works workspaces exist; refusing to choose one.')
  const owner = await findOwner()
  const existingWorkspace = workspaces[0]
  if (existingWorkspace) {
    if (existingWorkspace.ownerId.toString() !== owner.id) {
      throw new Error('The existing Northstar workspace does not belong to the Workflow owner.')
    }
    if (existingWorkspace.workspaceType !== 'COMPANY_TEAM') {
      throw new Error('The existing Northstar workspace has a different type; refusing to change it.')
    }
  }

  const users = []
  for (const definition of demoMembers) {
    const user = await ensureDemoUser(definition)
    users.push({ userId: user._id, role: definition.role })
  }

  const workspaceResult = await ensureWorkspace(owner._id, users)
  const workspace = workspaceResult.workspace
  const workspaceId = workspace._id
  const editorOneId = users[1]!.userId
  const editorTwoId = users[2]!.userId
  const adminId = users[0]!.userId
  const documentResults = new Map<string, Awaited<ReturnType<typeof ensureDocument>>>()
  let documentsCreated = 0
  let revisionsCreated = 0

  for (const definition of demoDocuments) {
    const result = await ensureDocument(workspaceId, owner._id, definition)
    documentResults.set(definition.slug, result)
    if (result.created) documentsCreated += 1
    if (result.isSeeded && await ensureRevision(result.document, workspaceId, owner._id)) revisionsCreated += 1
  }

  const overviewResult = documentResults.get('company-overview')!
  const roadmapResult = documentResults.get('product-roadmap')!
  const operationsResult = documentResults.get('customer-operations')!
  const deliveryResult = documentResults.get('project-delivery-plan')!
  const meetingResult = documentResults.get('team-meeting-notes')!
  let comment
  if (roadmapResult.isSeeded) {
    comment = await ensureComment({
      documentId: roadmapResult.document._id,
      workspaceId,
      authorId: editorOneId,
      content: 'Let’s confirm the customer operations review date before this milestone is marked ready.',
    })
  }

  let suggestion
  if (roadmapResult.isSeeded) {
    suggestion = await ensureSuggestion({
      documentId: roadmapResult.document._id,
      workspaceId,
      authorId: editorTwoId,
      anchor: { nodeId: 'northstar-product-roadmap-p2', documentRevision: roadmapResult.document.revision },
      originalContent: demoDocuments[1].paragraphs[1],
      proposedContent: 'Near-term outcomes include a guided team workspace, dependable revision history, a smoother review process, and documented customer feedback.',
    })
  }

  const operationsRevision = operationsResult.isSeeded
    ? await DocumentRevision.findOne({
      documentId: operationsResult.document._id,
      revision: operationsResult.document.revision,
    }).select('_id')
    : null
  if (operationsResult.isSeeded && !operationsRevision) {
    throw new Error('Customer Operations Playbook revision is missing after ensuring its snapshot.')
  }

  const activityRows: Array<Parameters<typeof ensureActivity>[0]> = []
  if (overviewResult.isSeeded) {
    activityRows.push({
      key: 'northstar-company-overview-created',
      actorId: owner._id,
      workspaceId,
      resourceType: 'document',
      resourceId: overviewResult.document._id,
      action: 'DOCUMENT_CREATED',
      metadata: { title: overviewResult.document.title },
      ageMs: 5 * 60 * 60 * 1000,
    })
  }
  if (roadmapResult.isSeeded) {
    activityRows.push({
      key: 'northstar-roadmap-updated',
      actorId: adminId,
      workspaceId,
      resourceType: 'document',
      resourceId: roadmapResult.document._id,
      action: 'DOCUMENT_UPDATED',
      metadata: { title: roadmapResult.document.title },
      ageMs: 4 * 60 * 60 * 1000,
    })
  }
  activityRows.push({
    key: 'northstar-admin-invited',
    actorId: owner._id,
    workspaceId,
    resourceType: 'member',
    resourceId: adminId,
    action: 'MEMBER_INVITED',
    metadata: { role: 'ADMIN', demo: true },
    ageMs: 3 * 60 * 60 * 1000,
  })
  if (comment) {
    activityRows.push({
      key: 'northstar-roadmap-comment-added',
      actorId: editorOneId,
      workspaceId,
      resourceType: 'comment',
      resourceId: comment.commentId,
      action: 'COMMENT_ADDED',
      metadata: { documentId: roadmapResult.document.id },
      ageMs: 2 * 60 * 60 * 1000,
    })
  }
  if (operationsRevision) {
    activityRows.push({
      key: 'northstar-operations-revision-saved',
      actorId: editorTwoId,
      workspaceId,
      resourceType: 'revision',
      resourceId: operationsRevision._id,
      action: 'DOCUMENT_REVISION_SAVED',
      metadata: { documentId: operationsResult.document.id, revision: operationsResult.document.revision },
      ageMs: 60 * 60 * 1000,
    })
  }
  if (suggestion) {
    activityRows.push({
      key: 'northstar-roadmap-suggestion-created',
      actorId: editorTwoId,
      workspaceId,
      resourceType: 'suggestion',
      resourceId: suggestion.suggestionId,
      action: 'SUGGESTION_CREATED',
      metadata: { documentId: roadmapResult.document.id },
      ageMs: 30 * 60 * 1000,
    })
  }

  let activitiesAdded = 0
  for (const row of activityRows) {
    if (await ensureActivity(row)) activitiesAdded += 1
  }

  console.log(JSON.stringify({
    workspace: workspace.workspaceName,
    workspaceCreated: workspaceResult.created,
    membersAdded: workspaceResult.membersAdded,
    documentsCreated,
    revisionsCreated,
    commentAdded: Number(comment?.created ?? false),
    suggestionAdded: Number(suggestion?.created ?? false),
    activitiesAdded,
    projectDeliveryIncluded: deliveryResult.isSeeded,
    meetingNotesIncluded: meetingResult.isSeeded,
  }, null, 2))
}

try {
  assertSafeDevelopmentDatabase(process.env.MONGODB_URI)
  await mongoose.connect(process.env.MONGODB_URI!, { serverSelectionTimeoutMS: 5000 })
  await seedNorthstarDemo()
} finally {
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect()
}
