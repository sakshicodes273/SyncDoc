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

const workspaceName = 'Workflow'
const workspaceType = 'COMPANY_TEAM'
const demoMembers: Array<{ fullName: string; email: string; role: Exclude<WorkspaceRole, 'OWNER'> }> = [
  { fullName: 'Alex Morgan', email: 'alex.morgan@example.com', role: 'ADMIN' },
  { fullName: 'Jamie Rivera', email: 'jamie.rivera@example.com', role: 'EDITOR' },
  { fullName: 'Taylor Quinn', email: 'taylor.quinn@example.com', role: 'EDITOR' },
  { fullName: 'Casey Brooks', email: 'casey.brooks@example.com', role: 'VIEWER' },
]

const demoDocuments = [
  {
    slug: 'project-planning',
    title: 'Project Planning',
    paragraphs: [
      'Goal: deliver a clear, incremental workflow for planning, building, and reviewing team projects.',
      'Milestones: align on requirements, review the prototype, complete a pilot, and prepare the team rollout.',
      'Risks: confirm decision owners early and reserve time for accessibility, integration, and user feedback.',
    ],
  },
  {
    slug: 'product-requirements',
    title: 'Product Requirements Document',
    paragraphs: [
      'Problem: teams need one shared place to turn project goals into reviewed, actionable requirements.',
      'The first release will support web-based document editing, revision history, comments, and workspace roles.',
      'Success criteria: contributors can review changes, understand ownership, and retrieve the latest approved requirements.',
    ],
  },
  {
    slug: 'team-meeting-notes',
    title: 'Team Meeting Notes',
    paragraphs: [
      'Discussion: the team reviewed the project milestones, open product questions, and the upcoming pilot.',
      'Decision: keep the first pilot focused on planning documents and collect feedback before expanding its scope.',
      'Action items: each workstream owner will add a status update and raise blockers before the next check-in.',
    ],
  },
  {
    slug: 'technical-architecture',
    title: 'Technical Architecture',
    paragraphs: [
      'The frontend uses React and Vite, with the existing Express API providing authenticated workspace operations.',
      'MongoDB stores users, workspaces, documents, immutable revisions, activity, comments, and suggestions.',
      'Tiptap and ProseMirror represent document content as validated JSON; revision writes preserve a recoverable history.',
    ],
  },
  {
    slug: 'sprint-progress',
    title: 'Sprint Progress Report',
    paragraphs: [
      'Completed: workspace setup, document editing, revision history, and the initial review workflow.',
      'In progress: validating the team experience with realistic documents, member roles, comments, and suggestions.',
      'Next: review feedback, resolve outstanding integration questions, and agree on the next sprint scope.',
    ],
  },
] as const

type DemoDocument = typeof demoDocuments[number]

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function assertSafeDevelopmentDatabase(uri: string | undefined): void {
  const nodeEnvironment = process.env.NODE_ENV ?? 'development'
  if (nodeEnvironment !== 'development') {
    throw new Error('The Workflow demo seed can only run when NODE_ENV is development.')
  }
  if (!uri) throw new Error('MONGODB_URI must be configured for a local development database.')

  const authority = uri.match(/^mongodb(?:\+srv)?:\/\/(?:[^@/]+@)?(\[[^\]]+\]|[^/:?]+)/)?.[1]
  if (!authority || !['localhost', '127.0.0.1', '::1'].includes(authority.replace(/^\[|\]$/g, ''))) {
    throw new Error('The Workflow demo seed only writes to localhost MongoDB.')
  }
}

async function findOwner(existingOwnerId?: Types.ObjectId) {
  const ownerEmail = process.env.WORKFLOW_OWNER_EMAIL?.trim().toLowerCase()
  if (ownerEmail) {
    const owner = await User.findOne({ email: ownerEmail })
    if (!owner) throw new Error('WORKFLOW_OWNER_EMAIL does not match an existing account.')
    if (existingOwnerId && owner.id !== existingOwnerId.toString()) {
      throw new Error('WORKFLOW_OWNER_EMAIL does not match the existing Workflow owner.')
    }
    return owner
  }

  if (existingOwnerId) {
    const owner = await User.findById(existingOwnerId)
    if (!owner) throw new Error('The existing Workflow owner account no longer exists.')
    return owner
  }

  const users = await User.find().select('_id').limit(2)
  if (users.length !== 1) {
    throw new Error('Set WORKFLOW_OWNER_EMAIL to the existing authenticated user account before seeding.')
  }
  return users[0]!
}

async function ensureDemoUser(member: typeof demoMembers[number]) {
  const existing = await User.findOne({ email: member.email })
  if (existing) return { user: existing, created: false }

  const passwordHash = await bcrypt.hash(randomBytes(32).toString('hex'), 12)
  const user = await User.create({ fullName: member.fullName, email: member.email, passwordHash })
  return { user, created: true }
}

function documentContent(document: DemoDocument): Record<string, unknown> {
  return {
    type: 'doc',
    content: [
      {
        type: 'heading',
        attrs: { id: `workflow-${document.slug}-title`, level: 1 },
        content: [{ type: 'text', text: document.title }],
      },
      ...document.paragraphs.map((text, index) => ({
        type: 'paragraph',
        attrs: { id: `workflow-${document.slug}-p${index + 1}` },
        content: [{ type: 'text', text }],
      })),
    ],
  }
}

async function ensureWorkflowWorkspace(ownerId: Types.ObjectId, users: Array<{ userId: Types.ObjectId; role: Exclude<WorkspaceRole, 'OWNER'> }>) {
  const matches = await Workspace.find({ workspaceName: { $regex: /^Workflow$/i } })
  if (matches.length > 1) {
    throw new Error('Multiple Workflow workspaces exist; refusing to choose or modify one.')
  }

  let workspace = matches[0]
  let created = false
  if (workspace) {
    if (workspace.ownerId.toString() !== ownerId.toString()) {
      throw new Error('The existing Workflow workspace belongs to a different owner; refusing to change it.')
    }
    if (workspace.workspaceType !== workspaceType) {
      throw new Error('The existing Workflow workspace has a different type; refusing to change it.')
    }
  } else {
    workspace = await Workspace.create({
      workspaceName,
      companyName: 'Workflow Technologies',
      industry: 'Software Development',
      workspaceType,
      visibility: 'PRIVATE',
      description: 'Collaborative document management and team productivity.',
      ownerId,
      members: [{ userId: ownerId, role: 'OWNER', joinedAt: new Date() }],
    })
    created = true
  }

  if (!workspace.companyName.trim()) workspace.companyName = 'Workflow Technologies'
  if (!workspace.industry.trim()) workspace.industry = 'Software Development'
  if (
    !workspace.description.trim()
    || workspace.description === 'Company / team workspace for local development demos.'
  ) {
    workspace.description = 'Collaborative document management and team productivity.'
  }
  if (workspace.visibility !== 'PRIVATE') workspace.visibility = 'PRIVATE'

  const ownerMembership = workspace.members.find((member) => member.userId.toString() === ownerId.toString())
  if (!ownerMembership) {
    workspace.members.push({ userId: ownerId, role: 'OWNER', joinedAt: new Date() })
  } else if (ownerMembership.role !== 'OWNER') {
    throw new Error('The Workflow owner membership has a conflicting role; refusing to change it.')
  }

  let addedMembers = 0
  for (const member of users) {
    const existing = workspace.members.find((entry) => entry.userId.toString() === member.userId.toString())
    if (existing) {
      if (existing.role !== member.role) {
        throw new Error('A Workflow demo account already has a different member role; refusing to change it.')
      }
      continue
    }
    workspace.members.push({ userId: member.userId, role: member.role, joinedAt: new Date() })
    addedMembers += 1
  }
  if (
    workspace.isModified('companyName')
    || workspace.isModified('industry')
    || workspace.isModified('workspaceType')
    || workspace.isModified('visibility')
    || workspace.isModified('description')
    || workspace.isModified('members')
  ) {
    await workspace.save()
  }
  return { workspace, created, addedMembers }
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
      && block.attrs.id === `workflow-${definition.slug}-title`,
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
  const exists = await DocumentRevision.exists({ documentId: document._id, revision: document.revision })
  if (exists) return false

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
        metadata: { title: document.title, reason: 'content-update', changeSummary: 'Workflow demo baseline' },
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
  const exists = await Activity.exists({
    workspaceId: input.workspaceId,
    'metadata.seedKey': input.key,
  })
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

async function seedWorkflowDemo(): Promise<void> {
  assertSafeDevelopmentDatabase(process.env.MONGODB_URI)
  const existingWorkspaces = await Workspace.find({ workspaceName: { $regex: /^Workflow$/i } })
  if (existingWorkspaces.length > 1) throw new Error('Multiple Workflow workspaces exist; refusing to seed.')
  const existingWorkspace = existingWorkspaces[0]
  const owner = await findOwner(existingWorkspace?.ownerId)
  if (existingWorkspace && existingWorkspace.ownerId.toString() !== owner.id) {
    throw new Error('The existing Workflow workspace belongs to a different owner; refusing to seed.')
  }

  const demoUsers = []
  for (const definition of demoMembers) {
    const result = await ensureDemoUser(definition)
    demoUsers.push({ userId: result.user._id, role: definition.role })
  }

  const workspaceResult = await ensureWorkflowWorkspace(owner._id, demoUsers)
  const workspace = workspaceResult.workspace
  const workspaceId = workspace._id
  const documentResults = new Map<string, Awaited<ReturnType<typeof ensureDocument>>>()
  let createdDocuments = 0
  let createdRevisions = 0

  for (const definition of demoDocuments) {
    const result = await ensureDocument(workspaceId, owner._id, definition)
    documentResults.set(definition.slug, result)
    if (result.created) createdDocuments += 1
    if (result.isSeeded && await ensureRevision(result.document, workspaceId, owner._id)) createdRevisions += 1
  }

  const projectPlanningResult = documentResults.get('project-planning')!
  const productRequirementsResult = documentResults.get('product-requirements')!
  const meetingNotesResult = documentResults.get('team-meeting-notes')!
  const technicalArchitectureResult = documentResults.get('technical-architecture')!
  const sprintProgressResult = documentResults.get('sprint-progress')!
  const projectPlanning = projectPlanningResult.document
  const productRequirements = productRequirementsResult.document
  const meetingNotes = meetingNotesResult.document
  const technicalArchitecture = technicalArchitectureResult.document
  const sprintProgress = sprintProgressResult.document
  const editorOneId = demoUsers[1]!.userId
  const editorTwoId = demoUsers[2]!.userId
  const adminId = demoUsers[0]!.userId

  const comments: Array<{ commentId: Types.ObjectId; created: boolean }> = []
  let meetingComment: Types.ObjectId | undefined
  if (projectPlanningResult.isSeeded) {
    comments.push(await ensureComment({
      documentId: projectPlanning._id,
      workspaceId,
      authorId: adminId,
      content: 'Can we confirm the milestone owner before we baseline the schedule?',
    }))
  }
  if (meetingNotesResult.isSeeded) {
    const result = await ensureComment({
      documentId: meetingNotes._id,
      workspaceId,
      authorId: editorOneId,
      content: 'I will add the workstream status updates before the next check-in.',
    })
    comments.push(result)
    meetingComment = result.commentId
  }
  if (technicalArchitectureResult.isSeeded) {
    comments.push(await ensureComment({
      documentId: technicalArchitecture._id,
      workspaceId,
      authorId: editorTwoId,
      content: 'Please include the data retention target in the next architecture review.',
    }))
  }

  const suggestion = productRequirementsResult.isSeeded
    ? await ensureSuggestion({
      documentId: productRequirements._id,
      workspaceId,
      authorId: editorTwoId,
      anchor: { nodeId: 'workflow-product-requirements-p2', documentRevision: productRequirements.revision },
      originalContent: demoDocuments[1].paragraphs[1],
      proposedContent: 'The first release will support web-based document editing, revision history, comments, suggestions, and workspace roles.',
    })
    : undefined

  const revision = sprintProgressResult.isSeeded
    ? await DocumentRevision.findOne({
      documentId: sprintProgress._id,
      revision: sprintProgress.revision,
    }).select('_id')
    : null
  if (sprintProgressResult.isSeeded && !revision) {
    throw new Error('Sprint Progress Report revision is missing after ensuring its snapshot.')
  }

  const activityRows: Array<Parameters<typeof ensureActivity>[0]> = []
  if (projectPlanningResult.isSeeded) {
    activityRows.push({ key: 'document-created-project-planning', actorId: owner._id, workspaceId, resourceType: 'document', resourceId: projectPlanning._id, action: 'DOCUMENT_CREATED', metadata: { title: projectPlanning.title }, ageMs: 5 * 60 * 60 * 1000 })
  }
  if (productRequirementsResult.isSeeded) {
    activityRows.push({ key: 'document-updated-product-requirements', actorId: adminId, workspaceId, resourceType: 'document', resourceId: productRequirements._id, action: 'DOCUMENT_UPDATED', metadata: { title: productRequirements.title }, ageMs: 4 * 60 * 60 * 1000 })
  }
  activityRows.push({ key: 'member-invited-workflow-admin', actorId: owner._id, workspaceId, resourceType: 'member', resourceId: adminId, action: 'MEMBER_INVITED', metadata: { role: 'ADMIN', demo: true }, ageMs: 3 * 60 * 60 * 1000 })
  if (meetingComment) {
    activityRows.push({ key: 'comment-added-workflow-meeting', actorId: editorOneId, workspaceId, resourceType: 'comment', resourceId: meetingComment, action: 'COMMENT_ADDED', metadata: { documentId: meetingNotes.id }, ageMs: 2 * 60 * 60 * 1000 })
  }
  if (revision) {
    activityRows.push({ key: 'revision-saved-workflow-sprint', actorId: editorTwoId, workspaceId, resourceType: 'revision', resourceId: revision._id, action: 'DOCUMENT_REVISION_SAVED', metadata: { documentId: sprintProgress.id, revision: sprintProgress.revision }, ageMs: 60 * 60 * 1000 })
  }
  if (suggestion) {
    activityRows.push({ key: 'suggestion-created-workflow-prd', actorId: editorTwoId, workspaceId, resourceType: 'suggestion', resourceId: suggestion.suggestionId, action: 'SUGGESTION_CREATED', metadata: { documentId: productRequirements.id }, ageMs: 30 * 60 * 1000 })
  }
  let createdActivities = 0
  for (const row of activityRows) {
    if (await ensureActivity(row)) createdActivities += 1
  }

  console.log(JSON.stringify({
    workspace: workspace.workspaceName,
    workspaceCreated: workspaceResult.created,
    membersAdded: workspaceResult.addedMembers,
    documentsCreated: createdDocuments,
    revisionsCreated: createdRevisions,
    commentsAdded: comments.filter((comment) => comment.created).length,
    suggestionsAdded: Number(suggestion?.created ?? false),
    activitiesAdded: createdActivities,
  }, null, 2))
}

try {
  assertSafeDevelopmentDatabase(process.env.MONGODB_URI)
  await mongoose.connect(process.env.MONGODB_URI!, { serverSelectionTimeoutMS: 5000 })
  await seedWorkflowDemo()
} finally {
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect()
}
