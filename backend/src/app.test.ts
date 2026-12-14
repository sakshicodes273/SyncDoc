import { describe, expect, it } from 'vitest'
import request from 'supertest'
import { app } from './app.js'

describe('health endpoint', () => {
  it('reports the API and database configuration without requiring MongoDB', async () => {
    const response = await request(app).get('/api/health')

    expect(response.status).toBe(200)
    expect(response.body).toMatchObject({
      status: 'ok',
      service: 'syncdoc-api',
      database: 'not_configured',
    })
    expect(Number.isNaN(Date.parse(response.body.timestamp))).toBe(false)
  })

  it('returns a structured 404 response for unknown API routes', async () => {
    const response = await request(app).get('/api/not-a-route')

    expect(response.status).toBe(404)
    expect(response.body.error.message).toMatch(/Route not found/)
  })
})
