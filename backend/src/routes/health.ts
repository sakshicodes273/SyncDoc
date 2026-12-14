import { Router } from 'express'
import mongoose from 'mongoose'
import { env } from '../config/env.js'

export const healthRouter = Router()

healthRouter.get('/', (_request, response) => {
  const isDatabaseConnected = mongoose.connection.readyState === 1
  const database = !env.MONGODB_URI
    ? 'not_configured'
    : isDatabaseConnected ? 'connected' : 'disconnected'

  response.status(env.MONGODB_URI && !isDatabaseConnected ? 503 : 200).json({
    status: env.MONGODB_URI && !isDatabaseConnected ? 'degraded' : 'ok',
    service: 'syncdoc-api',
    database,
    timestamp: new Date().toISOString(),
  })
})
