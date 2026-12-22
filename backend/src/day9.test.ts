import request from 'supertest'
import { describe, expect, it } from 'vitest'
import { app } from './app.js'

describe('Day 9 API security', () => {
  it('requires authentication for notifications', async () => {
    const response = await request(app).get('/api/notifications')
    expect(response.status).toBe(401)
  })

  it('requires authentication for unread counts', async () => {
    const response = await request(app).get('/api/notifications/unread-count')
    expect(response.status).toBe(401)
  })

  it('requires authentication for notification preferences', async () => {
    const response = await request(app).get('/api/notifications/preferences')
    expect(response.status).toBe(401)
  })

  it('requires authentication for workspace activities', async () => {
    const response = await request(app).get('/api/workspaces/507f1f77bcf86cd799439011/activities')
    expect(response.status).toBe(401)
  })

  it('requires authentication for audit logs', async () => {
    const response = await request(app).get('/api/workspaces/507f1f77bcf86cd799439011/audit-logs')
    expect(response.status).toBe(401)
  })
})
