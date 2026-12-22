import { Router } from 'express'
import { Types } from 'mongoose'
import { authenticate } from '../middleware/authenticate.js'
import { requireDatabase } from '../middleware/require-database.js'
import { requireDocumentPermission } from '../middleware/require-document-permission.js'
import { requireWorkspacePermission } from '../middleware/require-workspace-permission.js'
import { Activity } from '../models/Activity.js'

function pagination(request: Parameters<Router['get']>[1] extends never ? never : any) {
  return { page: 1, limit: 20 }
}

function activityResponse(activity: any) {
  return {
    id: activity.id,
    actorId: activity.actorId.toString(),
    workspaceId: activity.workspaceId.toString(),
    resourceType: activity.resourceType,
    resourceId: activity.resourceId.toString(),
    action: activity.action,
    metadata: activity.metadata ?? {},
    createdAt: activity.createdAt,
  }
}

export const activitiesRouter = Router()

function buildFilter(request: any) {
  const filter: Record<string, unknown> = {}
  if (typeof request.query.action === 'string' && request.query.action.trim()) {
    filter.action = { $regex: request.query.action.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' }
  }
  if (typeof request.query.from === 'string' || typeof request.query.to === 'string') {
    const createdAt: Record<string, Date> = {}
    if (typeof request.query.from === 'string' && !Number.isNaN(Date.parse(request.query.from))) {
      createdAt.$gte = new Date(request.query.from)
    }
    if (typeof request.query.to === 'string' && !Number.isNaN(Date.parse(request.query.to))) {
      createdAt.$lte = new Date(request.query.to)
    }
    if (Object.keys(createdAt).length) filter.createdAt = createdAt
  }
  return filter
}

activitiesRouter.get('/activities/me', authenticate, requireDatabase, async (request, response, next) => {
  try {
    const page = Math.max(1, Number(request.query.page ?? 1) || 1)
    const limit = Math.min(100, Math.max(1, Number(request.query.limit ?? 20) || 20))
    const filter = { ...buildFilter(request), actorId: request.authUser!.id }
    const [activities, total] = await Promise.all([
      Activity.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit),
      Activity.countDocuments(filter),
    ])
    response.json({
      activities: activities.map(activityResponse),
      pagination: { page, limit, total, pageCount: Math.ceil(total / limit) },
    })
  } catch (error) {
    next(error)
  }
})

activitiesRouter.get(
  '/workspaces/:workspaceId/activities',
  authenticate,
  requireDatabase,
  requireWorkspacePermission('workspace:read'),
  async (request, response, next) => {
    try {
      const page = Math.max(1, Number(request.query.page ?? 1) || 1)
      const limit = Math.min(100, Math.max(1, Number(request.query.limit ?? 20) || 20))
      const filter = {
        ...buildFilter(request),
        workspaceId: response.locals.workspace._id,
      }
      const [activities, total] = await Promise.all([
        Activity.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit),
        Activity.countDocuments(filter),
      ])
      response.json({
        activities: activities.map(activityResponse),
        pagination: { page, limit, total, pageCount: Math.ceil(total / limit) },
      })
    } catch (error) {
      next(error)
    }
  },
)

activitiesRouter.get(
  '/documents/:documentId/activities',
  authenticate,
  requireDatabase,
  requireDocumentPermission('documents:read'),
  async (request, response, next) => {
    try {
      const page = Math.max(1, Number(request.query.page ?? 1) || 1)
      const limit = Math.min(100, Math.max(1, Number(request.query.limit ?? 20) || 20))
      const document = response.locals.document
      const filter: any = {
        ...buildFilter(request),
        workspaceId: document.workspaceId,
        $or: [
          { resourceType: 'document', resourceId: document._id },
          { 'metadata.documentId': document.id },
        ],
      }
      const [activities, total] = await Promise.all([
        Activity.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit),
        Activity.countDocuments(filter),
      ])
      response.json({
        activities: activities.map(activityResponse),
        pagination: { page, limit, total, pageCount: Math.ceil(total / limit) },
      })
    } catch (error) {
      next(error)
    }
  },
)
