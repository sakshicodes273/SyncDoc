import { Router } from 'express'
import { authenticate } from '../middleware/authenticate.js'
import { requireDatabase } from '../middleware/require-database.js'
import { requireWorkspacePermission } from '../middleware/require-workspace-permission.js'
import { AuditLog } from '../models/AuditLog.js'

export const auditRouter = Router()
auditRouter.use(authenticate, requireDatabase)

auditRouter.get(
  '/workspaces/:workspaceId/audit-logs',
  requireWorkspacePermission('workspace:manage'),
  async (request, response, next) => {
    try {
      const page = Math.max(1, Number(request.query.page ?? 1) || 1)
      const limit = Math.min(100, Math.max(1, Number(request.query.limit ?? 20) || 20))
      const filter: Record<string, unknown> = { workspaceId: response.locals.workspace._id }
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
      const [logs, total] = await Promise.all([
        AuditLog.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit),
        AuditLog.countDocuments(filter),
      ])
      response.json({
        logs: logs.map((log) => ({
          id: log.id,
          actorId: log.actorId.toString(),
          workspaceId: log.workspaceId?.toString(),
          action: log.action,
          targetType: log.targetType,
          targetId: log.targetId?.toString(),
          metadata: log.metadata,
          createdAt: log.createdAt,
        })),
        pagination: { page, limit, total, pageCount: Math.ceil(total / limit) },
      })
    } catch (error) {
      next(error)
    }
  },
)
