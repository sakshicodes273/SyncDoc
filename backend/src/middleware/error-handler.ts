import type { ErrorRequestHandler, RequestHandler } from 'express'
import { ZodError } from 'zod'

export const notFoundHandler: RequestHandler = (request, _response, next) => {
  const error = new Error(`Route not found: ${request.method} ${request.path}`)
  Object.assign(error, { status: 404 })
  next(error)
}

export const errorHandler: ErrorRequestHandler = (error: unknown, _request, response, _next) => {
  if (error instanceof ZodError) {
    response.status(400).json({
      error: {
        message: 'Request validation failed.',
        issues: error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      },
    })
    return
  }

  const status = typeof error === 'object' && error !== null && 'status' in error
    && typeof error.status === 'number' && error.status >= 400 && error.status < 600
    ? error.status
    : 500
  const message = error instanceof Error ? error.message : 'An unexpected server error occurred.'

  if (status >= 500) {
    console.error(error)
  }

  response.status(status).json({
    error: { message: status >= 500 ? 'An unexpected server error occurred.' : message },
  })
}
