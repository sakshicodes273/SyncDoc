import { compare, hash } from 'bcryptjs'
import jwt from 'jsonwebtoken'
import mongoose, { Types } from 'mongoose'
import request from 'supertest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { app } from './app.js'
import { env } from './config/env.js'
import { sessionCookieName } from './middleware/authenticate.js'
import { roleHasWorkspacePermission } from './middleware/require-workspace-permission.js'
import { User } from './models/User.js'
import { Workspace } from './models/Workspace.js'

const userId = '507f1f77bcf86cd799439011'
const workspaceId = '507f1f77bcf86cd799439012'
const origin = 'http://localhost:5173'

function mockQueryResult<T>(value: T) {
  return { select: vi.fn().mockResolvedValue(value) }
}

function mockSessionUser(overrides: Record<string, unknown> = {}) {
  return {
    id: userId,
    fullName: 'Jordan Davis',
    email: 'jordan@example.com',
    authVersion: 0,
    ...overrides,
  }
}

function sessionCookie(authVersion = 0, expiresIn: jwt.SignOptions['expiresIn'] = '15m'): string {
  const options: jwt.SignOptions = { subject: userId, expiresIn }
  return `${sessionCookieName}=${jwt.sign({ av: authVersion }, env.JWT_SECRET, options)}`
}

beforeEach(() => {
  Reflect.set(mongoose.connection, 'readyState', 1)
})

afterEach(() => {
  vi.restoreAllMocks()
  Reflect.set(mongoose.connection, 'readyState', 0)
})

describe('authentication API', () => {
  it('registers a user with a bcrypt hash and returns only safe user fields', async () => {
    const user = mockSessionUser({ passwordHash: await hash('correct-horse-battery', 4) })
    vi.spyOn(User, 'findOne').mockReturnValue(mockQueryResult(null) as never)
    const create = vi.spyOn(User, 'create').mockResolvedValue(user as never)

    const response = await request(app)
      .post('/api/auth/register')
      .set('Origin', origin)
      .send({ fullName: 'Jordan Davis', email: 'JORDAN@example.com', password: 'correct-horse-battery' })

    expect(response.status).toBe(201)
    expect(response.body.user).toEqual({ id: userId, fullName: 'Jordan Davis', email: 'jordan@example.com' })
    expect(response.body.user.passwordHash).toBeUndefined()
    expect(response.headers['set-cookie']?.[0] ?? '').toContain('HttpOnly')
    const storedHash = create.mock.calls[0]?.[0]?.passwordHash
    if (typeof storedHash !== 'string') throw new Error('Expected a stored password hash.')
    expect(storedHash).not.toBe('correct-horse-battery')
    expect(await compare('correct-horse-battery', storedHash)).toBe(true)
  })

  it('rejects duplicate email and invalid registration bodies', async () => {
    vi.spyOn(User, 'findOne').mockReturnValue(mockQueryResult({ _id: userId }) as never)
    const duplicate = await request(app)
      .post('/api/auth/register')
      .set('Origin', origin)
      .send({ fullName: 'Jordan Davis', email: 'jordan@example.com', password: 'correct-horse-battery' })
    expect(duplicate.status).toBe(409)

    const invalid = await request(app)
      .post('/api/auth/register')
      .set('Origin', origin)
      .send({ fullName: 'J', email: 'not-an-email', password: 'short' })
    expect(invalid.status).toBe(400)

    const overlongPassword = await request(app)
      .post('/api/auth/login')
      .set('Origin', origin)
      .send({ email: 'jordan@example.com', password: 'a'.repeat(73) })
    expect(overlongPassword.status).toBe(400)
  })

  it('logs in only for a matching password and uses a generic credential error', async () => {
    const user = mockSessionUser({ passwordHash: await hash('correct-horse-battery', 4) })
    vi.spyOn(User, 'findOne').mockReturnValue(mockQueryResult(user) as never)

    const success = await request(app)
      .post('/api/auth/login')
      .set('Origin', origin)
      .send({ email: 'jordan@example.com', password: 'correct-horse-battery' })
    expect(success.status).toBe(200)
    expect(success.body.user.passwordHash).toBeUndefined()
    expect(success.headers['set-cookie']?.[0] ?? '').toContain('HttpOnly')

    const failure = await request(app)
      .post('/api/auth/login')
      .set('Origin', origin)
      .send({ email: 'jordan@example.com', password: 'incorrect-password' })
    expect(failure.status).toBe(401)
    expect(failure.body.error.message).toBe('Invalid email or password.')
  })

  it('rejects missing, invalid, expired, and revoked sessions', async () => {
    const missing = await request(app).get('/api/auth/me')
    expect(missing.status).toBe(401)

    const invalid = await request(app).get('/api/auth/me').set('Cookie', `${sessionCookieName}=not-a-jwt`)
    expect(invalid.status).toBe(401)

    const expired = await request(app).get('/api/auth/me').set('Cookie', sessionCookie(0, '-1s'))
    expect(expired.status).toBe(401)
    expect(expired.body.error.message).toContain('expired')

    vi.spyOn(User, 'findById').mockReturnValue(mockQueryResult(null) as never)
    const revoked = await request(app).get('/api/auth/me').set('Cookie', sessionCookie(1))
    expect(revoked.status).toBe(401)
  })

  it('clears the session cookie and advances the stored auth version on logout', async () => {
    vi.spyOn(User, 'updateOne').mockResolvedValue({ acknowledged: true, modifiedCount: 1 } as never)
    const response = await request(app)
      .post('/api/auth/logout')
      .set('Origin', origin)
      .set('Cookie', sessionCookie())

    expect(response.status).toBe(204)
    expect(response.headers['set-cookie']?.[0] ?? '').toContain('syncdoc_session=;')
    expect(User.updateOne).toHaveBeenCalledWith(
      { _id: userId, authVersion: 0 },
      { $inc: { authVersion: 1 } },
    )
  })
})

describe('workspace API authorization', () => {
  it('requires authentication and creates a workspace with the caller as OWNER', async () => {
    const anonymous = await request(app)
      .post('/api/workspaces')
      .set('Origin', origin)
      .send({ workspaceName: 'Product' })
    expect(anonymous.status).toBe(401)

    const user = mockSessionUser()
    vi.spyOn(User, 'findById').mockReturnValue(mockQueryResult(user) as never)
    const workspace = {
      id: workspaceId,
      workspaceName: 'Product',
      companyName: 'Product Co.',
      industry: 'Software',
      workspaceType: 'COMPANY_TEAM',
      visibility: 'PRIVATE',
      description: '',
      ownerId: new Types.ObjectId(userId),
      members: [{ userId: new Types.ObjectId(userId), role: 'OWNER', joinedAt: new Date() }],
      createdAt: new Date(),
      updatedAt: new Date(),
    }
    vi.spyOn(Workspace, 'create').mockResolvedValue(workspace as never)
    vi.spyOn(User, 'find').mockReturnValue(mockQueryResult([user]) as never)

    const response = await request(app)
      .post('/api/workspaces')
      .set('Origin', origin)
      .set('Cookie', sessionCookie())
      .send({ workspaceName: 'Product', companyName: 'Product Co.', industry: 'Software' })
    expect(response.status).toBe(201)
    expect(response.body.workspace.members[0].role).toBe('OWNER')
    expect(response.body.workspace).toMatchObject({
      companyName: 'Product Co.',
      industry: 'Software',
      visibility: 'PRIVATE',
    })
    expect(response.body.workspace.members[0]).toMatchObject({
      fullName: 'Jordan Davis',
      email: 'jordan@example.com',
    })
  })

  it('lists only workspaces belonging to the authenticated user', async () => {
    const user = mockSessionUser()
    vi.spyOn(User, 'findById').mockReturnValue(mockQueryResult(user) as never)
    const result = {
      sort: vi.fn().mockReturnThis(),
      select: vi.fn().mockResolvedValue([]),
    }
    const find = vi.spyOn(Workspace, 'find').mockReturnValue(result as never)

    const response = await request(app).get('/api/workspaces').set('Cookie', sessionCookie())

    expect(response.status).toBe(200)
    expect(response.body.workspaces).toEqual([])
    expect(find).toHaveBeenCalledWith({ 'members.userId': userId })
  })

  it('allows viewer reads but denies workspace edits and hides cross-workspace access', async () => {
    const user = mockSessionUser()
    vi.spyOn(User, 'findById').mockReturnValue(mockQueryResult(user) as never)
    const workspace = {
      id: workspaceId,
      workspaceName: 'Product',
      companyName: 'Product Co.',
      industry: 'Software',
      workspaceType: 'COMPANY_TEAM',
      visibility: 'PRIVATE',
      description: '',
      ownerId: new Types.ObjectId(userId),
      members: [{ userId: new Types.ObjectId(userId), role: 'VIEWER', joinedAt: new Date() }],
      createdAt: new Date(),
      updatedAt: new Date(),
      invitations: [],
    }
    const findOne = vi.spyOn(Workspace, 'findOne').mockResolvedValue(workspace as never)
    vi.spyOn(User, 'find').mockReturnValue(mockQueryResult([user]) as never)

    const read = await request(app).get(`/api/workspaces/${workspaceId}`).set('Cookie', sessionCookie())
    expect(read.status).toBe(200)
    expect(read.body.workspace.members[0]).toMatchObject({
      fullName: 'Jordan Davis',
      email: 'jordan@example.com',
    })

    const denied = await request(app)
      .patch(`/api/workspaces/${workspaceId}`)
      .set('Origin', origin)
      .set('Cookie', sessionCookie())
      .send({ workspaceName: 'Renamed' })
    expect(denied.status).toBe(403)

    findOne.mockResolvedValueOnce(null as never)
    const crossWorkspace = await request(app).get(`/api/workspaces/${workspaceId}`).set('Cookie', sessionCookie())
    expect(crossWorkspace.status).toBe(404)
  })

  it('updates company metadata and keeps workspace visibility private', async () => {
    const user = mockSessionUser()
    vi.spyOn(User, 'findById').mockReturnValue(mockQueryResult(user) as never)
    vi.spyOn(User, 'find').mockReturnValue(mockQueryResult([user]) as never)
    const workspace = {
      id: workspaceId,
      workspaceName: 'Workflow',
      companyName: 'Workflow Technologies',
      industry: 'Software Development',
      workspaceType: 'COMPANY_TEAM',
      visibility: 'PRIVATE',
      description: 'Old description',
      ownerId: new Types.ObjectId(userId),
      members: [{ userId: new Types.ObjectId(userId), role: 'OWNER', joinedAt: new Date() }],
      save: vi.fn().mockResolvedValue(undefined),
    }
    vi.spyOn(Workspace, 'findOne').mockResolvedValue(workspace as never)

    const updated = await request(app)
      .patch(`/api/workspaces/${workspaceId}`)
      .set('Origin', origin)
      .set('Cookie', sessionCookie())
      .send({
        companyName: 'Workflow Technologies',
        industry: 'Software Development',
        description: 'Collaborative document management and team productivity.',
      })

    expect(updated.status).toBe(200)
    expect(updated.body.workspace).toMatchObject({
      companyName: 'Workflow Technologies',
      industry: 'Software Development',
      visibility: 'PRIVATE',
      description: 'Collaborative document management and team productivity.',
    })
    expect(workspace.save).toHaveBeenCalled()

    const visibilityChange = await request(app)
      .patch(`/api/workspaces/${workspaceId}`)
      .set('Origin', origin)
      .set('Cookie', sessionCookie())
      .send({ visibility: 'PUBLIC' })
    expect(visibilityChange.status).toBe(400)
  })

  it('prevents viewers from inviting and lets owners create pending invitations', async () => {
    const user = mockSessionUser()
    vi.spyOn(User, 'findById').mockReturnValue(mockQueryResult(user) as never)
    const workspace = {
      id: workspaceId,
      workspaceName: 'Product',
      description: '',
      ownerId: new Types.ObjectId(userId),
      members: [{ userId: new Types.ObjectId(userId), role: 'VIEWER', joinedAt: new Date() }],
      invitations: [],
      save: vi.fn().mockResolvedValue(undefined),
    }
    vi.spyOn(Workspace, 'findOne').mockResolvedValue(workspace as never)

    const denied = await request(app)
      .post(`/api/workspaces/${workspaceId}/invitations`)
      .set('Origin', origin)
      .set('Cookie', sessionCookie())
      .send({ email: 'new@example.com', role: 'EDITOR' })
    expect(denied.status).toBe(403)

    workspace.members[0]!.role = 'OWNER'
    vi.spyOn(User, 'findOne').mockReturnValue(mockQueryResult(null) as never)
    const invited = await request(app)
      .post(`/api/workspaces/${workspaceId}/invitations`)
      .set('Origin', origin)
      .set('Cookie', sessionCookie())
      .send({ email: 'new@example.com', role: 'EDITOR' })
    expect(invited.status).toBe(201)
    expect(invited.body.invitation).toMatchObject({ email: 'new@example.com', role: 'EDITOR', status: 'pending' })
    expect(workspace.save).toHaveBeenCalled()
  })

  it('lists pending invitations only for members with management permission', async () => {
    const user = mockSessionUser()
    vi.spyOn(User, 'findById').mockReturnValue(mockQueryResult(user) as never)
    const workspace = {
      id: workspaceId,
      workspaceName: 'Product',
      ownerId: new Types.ObjectId(userId),
      members: [{ userId: new Types.ObjectId(userId), role: 'OWNER', joinedAt: new Date() }],
      invitations: [{ email: 'invitee@example.com', role: 'EDITOR', createdAt: new Date() }],
    }
    vi.spyOn(Workspace, 'findOne').mockResolvedValue(workspace as never)

    const allowed = await request(app)
      .get(`/api/workspaces/${workspaceId}/invitations`)
      .set('Cookie', sessionCookie())
    expect(allowed.status).toBe(200)
    expect(allowed.body.invitations).toMatchObject([{ email: 'invitee@example.com', role: 'EDITOR', status: 'pending' }])

    workspace.members[0]!.role = 'VIEWER'
    const denied = await request(app)
      .get(`/api/workspaces/${workspaceId}/invitations`)
      .set('Cookie', sessionCookie())
    expect(denied.status).toBe(403)
  })

  it('allows owners to update and remove non-owner members', async () => {
    const user = mockSessionUser()
    vi.spyOn(User, 'findById').mockReturnValue(mockQueryResult(user) as never)
    const memberId = '507f1f77bcf86cd799439013'
    const workspace = {
      id: workspaceId,
      workspaceName: 'Product',
      description: '',
      ownerId: new Types.ObjectId(userId),
      members: [
        { userId: new Types.ObjectId(userId), role: 'OWNER', joinedAt: new Date() },
        { userId: new Types.ObjectId(memberId), role: 'EDITOR', joinedAt: new Date() },
      ],
      invitations: [],
      save: vi.fn().mockResolvedValue(undefined),
    }
    vi.spyOn(Workspace, 'findOne').mockResolvedValue(workspace as never)

    const updated = await request(app)
      .patch(`/api/workspaces/${workspaceId}/members/${memberId}`)
      .set('Origin', origin)
      .set('Cookie', sessionCookie())
      .send({ role: 'VIEWER' })
    expect(updated.status).toBe(200)
    expect(updated.body.member.role).toBe('VIEWER')

    const removed = await request(app)
      .delete(`/api/workspaces/${workspaceId}/members/${memberId}`)
      .set('Origin', origin)
      .set('Cookie', sessionCookie())
    expect(removed.status).toBe(204)
    expect(workspace.members).toHaveLength(1)
  })

  it('enforces the OWNER, ADMIN, EDITOR, and VIEWER permission matrix', () => {
    expect(roleHasWorkspacePermission('OWNER', 'members:manage')).toBe(true)
    expect(roleHasWorkspacePermission('ADMIN', 'workspace:manage')).toBe(true)
    expect(roleHasWorkspacePermission('EDITOR', 'documents:write')).toBe(true)
    expect(roleHasWorkspacePermission('VIEWER', 'documents:read')).toBe(true)
    expect(roleHasWorkspacePermission('VIEWER', 'documents:write')).toBe(false)
    expect(roleHasWorkspacePermission('EDITOR', 'members:manage')).toBe(false)
  })
})
