import type { RequestHandler } from 'express'
import { env } from '../config/env.js'

const safeMethods = new Set(['GET', 'HEAD', 'OPTIONS'])

export const requireSameOrigin: RequestHandler = (request, response, next) => {
  if (safeMethods.has(request.method)) {
    next()
    return
  }

  if (request.get('origin') !== env.CORS_ORIGIN) {
    response.status(403).json({ error: { message: 'Request origin is not allowed.' } })
    return
  }

  next()
}
