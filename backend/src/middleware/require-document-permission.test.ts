import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  findDocument: vi.fn(),
  findWorkspace: vi.fn(),
}))

vi.mock('mongoose', () => ({
  Types: {
    ObjectId: {
      isValid: () => true,
    },
  },
}))

vi.mock('../models/Document.js', () => ({
  Document: { findById: mocks.findDocument },
}))

vi.mock('../models/Workspace.js', () => ({
  Workspace: { findOne: mocks.findWorkspace },
}))

import { requireDocumentPermission } from './require-document-permission.js'

function invoke(permission: 'documents:read' | 'documents:write') {
  const request = {
    authUser: { id: 'user-id' },
    params: { documentId: 'document-id' },
  }
  const response = {
    locals: {} as Record<string, unknown>,
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
  }
  const next = vi.fn()
  const handler = requireDocumentPermission(permission)
  return { handler, request, response, next }
}

describe('requireDocumentPermission', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.findDocument.mockResolvedValue({
      _id: { toString: () => 'document-id' },
      workspaceId: { toString: () => 'workspace-id' },
    })
  })

  it('prevents cross-workspace document access', async () => {
    mocks.findWorkspace.mockResolvedValue(null)
    const { handler, request, response, next } = invoke('documents:read')

    await handler(request as never, response as never, next)

    expect(response.status).toHaveBeenCalledWith(404)
    expect(next).not.toHaveBeenCalled()
  })

  it('rejects workspace members without write permission', async () => {
    mocks.findWorkspace.mockResolvedValue({
      members: [{ userId: { toString: () => 'user-id' }, role: 'VIEWER' }],
    })
    const { handler, request, response, next } = invoke('documents:write')

    await handler(request as never, response as never, next)

    expect(response.status).toHaveBeenCalledWith(403)
    expect(next).not.toHaveBeenCalled()
  })

  it('allows an editor to read a document in their workspace', async () => {
    mocks.findWorkspace.mockResolvedValue({
      members: [{ userId: { toString: () => 'user-id' }, role: 'EDITOR' }],
    })
    const { handler, request, response, next } = invoke('documents:read')

    await handler(request as never, response as never, next)

    expect(next).toHaveBeenCalledTimes(1)
    expect(response.locals.workspaceRole).toBe('EDITOR')
  })
})
