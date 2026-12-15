import type { RequestHandler } from 'express'
import mongoose from 'mongoose'

export function isDatabaseAvailable(): boolean {
  return mongoose.connection.readyState === 1
}

export const requireDatabase: RequestHandler = (_request, _response, next) => {
  if (!isDatabaseAvailable()) {
    const error = new Error('Database connectivity is required for this operation.')
    Object.assign(error, { status: 503 })
    next(error)
    return
  }

  next()
}
