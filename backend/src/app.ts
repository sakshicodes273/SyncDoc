import cors from 'cors'
import cookieParser from 'cookie-parser'
import express from 'express'
import helmet from 'helmet'
import { env } from './config/env.js'
import { errorHandler, notFoundHandler } from './middleware/error-handler.js'
import { requireSameOrigin } from './middleware/require-same-origin.js'
import { authRouter } from './routes/auth.js'
import { documentsRouter } from './routes/documents.js'
import { healthRouter } from './routes/health.js'
import { revisionsRouter } from './routes/revisions.js'
import { reviewRouter } from './routes/review.js'
import { workspacesRouter } from './routes/workspaces.js'
import { notificationsRouter } from './routes/notifications.js'
import { activitiesRouter } from './routes/activities.js'
import { auditRouter } from './routes/audit.js'

export const app = express()

app.disable('x-powered-by')
app.use(helmet())
app.use(cors({ origin: env.CORS_ORIGIN, credentials: true }))
app.use(express.json({ limit: '1mb' }))
app.use(cookieParser())
app.use('/api', requireSameOrigin)
app.use('/api/health', healthRouter)
app.use('/api/auth', authRouter)
app.use('/api/workspaces/:workspaceId/documents', documentsRouter)
app.use('/api/documents', revisionsRouter)
app.use('/api/notifications', notificationsRouter)
app.use('/api', reviewRouter)
app.use('/api/workspaces', workspacesRouter)
app.use('/api', activitiesRouter)
app.use('/api', auditRouter)
app.use(notFoundHandler)
app.use(errorHandler)
