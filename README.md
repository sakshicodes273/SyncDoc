# SyncDoc

**Collaborative Document Engine with AST Conflict Resolution**

SyncDoc is a planned collaborative document management platform. It aims to help
teams create and edit structured documents together, compare document revisions,
surface semantic conflicts, resolve them transparently, and maintain an auditable
history.

> **Day 1 status:** The frontend preview, client-side authentication form validation,
> Express API foundation, optional MongoDB connection, and architecture notes are
> in place. Sign-in, registration, password reset, real document data, real-time
> collaboration, and AST conflict resolution are **not implemented**. Dashboard
> content is labeled sample data.

## Problem and objectives

Concurrent document changes can conflict in ways that a plain last-write-wins
strategy hides. SyncDoc's objective is to make structured edits, ownership,
revision history, and conflict decisions explicit. The first milestone establishes
a maintainable application foundation without pretending those product capabilities
already exist.

## Technology stack

| Area | Foundation |
| --- | --- |
| Frontend | React 19, Vite, TypeScript, Tailwind CSS, shadcn/ui-style composable primitives, React Router |
| Client data/forms | TanStack Query foundation, React Hook Form, Zod |
| Backend | Node.js, Express 5, TypeScript, REST-ready routing, Zod validation |
| Database | MongoDB/Mongoose connection foundation; no application schemas yet |
| Future editor/collaboration | Tiptap/ProseMirror, Socket.IO, optional Redis |
| Testing | Vitest; Supertest for the health API |

## Architecture

The `frontend/` and `backend/` packages are separate npm workspaces. Vite proxies
`/api` to the local Express service. The API validates environment configuration,
sets secure HTTP headers, exposes `/api/health`, and connects to MongoDB only when a
connection string is configured. No authentication or document routes imply working
features yet.

The future AST design and limitations are documented in
[docs/ast-conflict-resolution.md](docs/ast-conflict-resolution.md). The initial
entity and ownership plan is in [docs/database-model-plan.md](docs/database-model-plan.md).

## Repository structure

```text
SyncDoc/
  frontend/
    src/
      components/common/       # Shared form controls
      components/layout/       # Workspace navigation and shell
      components/ui/           # Reusable design-system primitives
      pages/auth/              # Login, registration, password-reset UI and validation
      pages/dashboard/         # Sample workspace preview
      App.tsx
      main.tsx
      index.css
  backend/
    src/
      config/                  # Environment and MongoDB connection
      middleware/              # Request validation and centralized errors
      routes/                  # Health endpoint
      app.ts
      server.ts
  docs/
    ast-conflict-resolution.md
    database-model-plan.md
  .env.example
  package.json
```

## Requirements

- Node.js 24 LTS (or a compatible current LTS release)
- npm 11
- MongoDB is optional for the Day 1 health endpoint; configure it to test connectivity.

## Installation

From the repository root:

```powershell
npm install
Copy-Item .env.example .env
```

Set `MONGODB_URI` in `.env` only if a MongoDB instance is available. The API can
start without it and reports `database: "not_configured"` rather than pretending
to persist data. Never commit `.env` or credentials.

## Development

Run each service in its own terminal:

```powershell
npm run dev:frontend
npm run dev:backend
```

The frontend is served at `http://localhost:5173`; the API listens on
`http://localhost:4000`. Check `GET http://localhost:4000/api/health`.

## Build, tests, and lint

```powershell
npm run build
npm test
npm run lint
```

`npm run lint` runs Oxlint for the frontend and TypeScript checking for the API.

## Implemented and planned modules

**Implemented:** responsive workspace shell, overview preview, placeholder states
for planned navigation, login/registration/forgot-password screens with client-side
validation and an explicit not-connected message, environment validation, optional
MongoDB startup connection, centralized API errors, and health check.

**Planned:** real identity/session lifecycle, authorization, workspace membership,
document CRUD and versions, comments/invitations, Tiptap editor, Socket.IO
collaboration, Redis adapter, notifications, and semantic AST conflict resolution.
See the [data model plan](docs/database-model-plan.md) and
[AST architecture plan](docs/ast-conflict-resolution.md).

## Security and data handling

No credentials are included in source. Authentication screens do not transmit or
store entered credentials. MongoDB is optional until configured. Before persistence
or collaboration is enabled, implement server-side authorization, password hashing,
session/CSRF policy, input and document-schema validation, audit/version policies,
and tenant-isolation tests.
