import { compare, hash } from 'bcryptjs'
import { Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import jwt from 'jsonwebtoken'
import { Types } from 'mongoose'
import { z } from 'zod'
import { env } from '../config/env.js'
import { authenticate, clearSessionCookie, issueSessionToken, sessionCookieName, setSessionCookie } from '../middleware/authenticate.js'
import { isDatabaseAvailable, requireDatabase } from '../middleware/require-database.js'
import { validateBody } from '../middleware/validate-request.js'
import { User } from '../models/User.js'
import { recordAudit } from '../services/tracking.js'

const passwordField = z.string()
  .min(8, 'Password must be at least 8 characters.')
  .max(128, 'Password must be 128 characters or fewer.')
  .refine((value) => Buffer.byteLength(value, 'utf8') <= 72, 'Password must not exceed 72 UTF-8 bytes.')

const registerSchema = z.object({
  fullName: z.string().trim().min(2).max(80),
  email: z.string().trim().email().max(254).transform((email) => email.toLowerCase()),
  password: passwordField,
})

const loginSchema = z.object({
  email: z.string().trim().email().max(254).transform((email) => email.toLowerCase()),
  password: z.string().min(1).max(128)
    .refine((value) => Buffer.byteLength(value, 'utf8') <= 72, 'Password must not exceed 72 UTF-8 bytes.'),
})

const limiterOptions = {
  windowMs: 15 * 60 * 1000,
  limit: env.NODE_ENV === 'test' ? 1000 : 5,
  standardHeaders: 'draft-8' as const,
  legacyHeaders: false,
  message: { error: { message: 'Too many authentication attempts. Try again later.' } },
}

function isDuplicateEmailError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 11000
}

function safeUser(user: { id: string; fullName: string; email: string }) {
  return { id: user.id, fullName: user.fullName, email: user.email }
}

export const authRouter = Router()
const loginLimiter = rateLimit(limiterOptions)
const registrationLimiter = rateLimit({
  ...limiterOptions,
  limit: env.NODE_ENV === 'test' ? 1000 : 10,
})

authRouter.post('/register', registrationLimiter, validateBody(registerSchema), requireDatabase, async (request, response, next) => {
  try {
    const { fullName, email, password } = request.body as z.infer<typeof registerSchema>
    const existing = await User.findOne({ email }).select('_id')
    if (existing) {
      response.status(409).json({ error: { message: 'An account with this email already exists.' } })
      return
    }

    const user = await User.create({
      fullName,
      email,
      passwordHash: await hash(password, 12),
      authVersion: 0,
    })

    setSessionCookie(response, issueSessionToken(user.id, user.authVersion))
    await recordAudit({
      actorId: new Types.ObjectId(user.id),
      action: 'USER_REGISTERED',
      targetType: 'auth',
      metadata: {},
    })
    response.status(201).json({ user: safeUser(user) })
  } catch (error) {
    if (isDuplicateEmailError(error)) {
      response.status(409).json({ error: { message: 'An account with this email already exists.' } })
      return
    }
    next(error)
  }
})

authRouter.post('/login', loginLimiter, validateBody(loginSchema), requireDatabase, async (request, response, next) => {
  try {
    const { email, password } = request.body as z.infer<typeof loginSchema>
    const user = await User.findOne({ email }).select('+passwordHash +authVersion fullName email')
    if (!user || !(await compare(password, user.passwordHash))) {
      response.status(401).json({ error: { message: 'Invalid email or password.' } })
      return
    }

    setSessionCookie(response, issueSessionToken(user.id, user.authVersion))
    await recordAudit({
      actorId: new Types.ObjectId(user.id),
      action: 'USER_LOGIN',
      targetType: 'auth',
      metadata: {},
    })
    response.status(200).json({ user: safeUser(user) })
  } catch (error) {
    next(error)
  }
})

authRouter.get('/me', authenticate, (request, response) => {
  response.json({ user: request.authUser })
})

authRouter.post('/logout', (request, response, next) => {
  const token = request.cookies?.[sessionCookieName]
  clearSessionCookie(response)

  if (typeof token !== 'string') {
    response.status(204).end()
    return
  }

  let payload: jwt.JwtPayload
  try {
    const verified = jwt.verify(token, env.JWT_SECRET)
    if (typeof verified !== 'object' || !verified.sub || !Number.isInteger(verified.av)) {
      response.status(204).end()
      return
    }
    payload = verified
  } catch (error) {
    if (error instanceof jwt.TokenExpiredError || error instanceof jwt.JsonWebTokenError) {
      response.status(204).end()
      return
    }
    next(error)
    return
  }

  if (!isDatabaseAvailable()) {
    response.status(503).json({ error: { message: 'Database connectivity is required to invalidate this session.' } })
    return
  }

  User.updateOne({ _id: payload.sub, authVersion: payload.av }, { $inc: { authVersion: 1 } })
    .then(() => response.status(204).end())
    .catch(next)
})

