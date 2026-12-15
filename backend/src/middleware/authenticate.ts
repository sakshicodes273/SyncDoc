import type { RequestHandler } from 'express'
import jwt, { TokenExpiredError } from 'jsonwebtoken'
import { env } from '../config/env.js'
import { User } from '../models/User.js'
import { isDatabaseAvailable } from './require-database.js'

export const sessionCookieName = 'syncdoc_session'

export interface AuthenticatedUser {
  id: string
  fullName: string
  email: string
}

declare global {
  namespace Express {
    interface Request {
      authUser?: AuthenticatedUser
    }
  }
}

export function issueSessionToken(userId: string, authVersion: number): string {
  return jwt.sign({ av: authVersion }, env.JWT_SECRET, {
    subject: userId,
    expiresIn: env.JWT_EXPIRES_IN_SECONDS,
  })
}

export const authenticate: RequestHandler = async (request, response, next) => {
  const token = request.cookies?.[sessionCookieName]
  if (typeof token !== 'string') {
    response.status(401).json({ error: { message: 'Authentication required.' } })
    return
  }

  let payload: jwt.JwtPayload
  try {
    const verified = jwt.verify(token, env.JWT_SECRET)
    if (typeof verified !== 'object' || !verified.sub || !Number.isInteger(verified.av)) {
      response.status(401).json({ error: { message: 'Authentication required.' } })
      return
    }
    payload = verified
  } catch (error) {
    response.status(401).json({
      error: {
        message: error instanceof TokenExpiredError ? 'Session expired. Please sign in again.' : 'Authentication required.',
      },
    })
    return
  }

  if (!isDatabaseAvailable()) {
    response.status(503).json({ error: { message: 'Database connectivity is required to authenticate this session.' } })
    return
  }

  try {
    const user = await User.findById(payload.sub).select('fullName email +authVersion')
    if (!user || user.authVersion !== payload.av) {
      response.status(401).json({ error: { message: 'Authentication required.' } })
      return
    }

    request.authUser = {
      id: user.id,
      fullName: user.fullName,
      email: user.email,
    }
    next()
  } catch (error) {
    next(error)
  }
}

export function setSessionCookie(response: Parameters<RequestHandler>[1], token: string): void {
  response.cookie(sessionCookieName, token, {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'strict',
    maxAge: env.JWT_EXPIRES_IN_SECONDS * 1000,
    path: '/api',
  })
}

export function clearSessionCookie(response: Parameters<RequestHandler>[1]): void {
  response.clearCookie(sessionCookieName, {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/api',
  })
}
