# SyncDoc

**Collaborative Document Engine with AST Conflict Resolution**

SyncDoc is a planned collaborative document management platform. It aims to help
teams create and edit structured documents together, compare document revisions,
surface semantic conflicts, resolve them transparently, and maintain an auditable
history.

> **Day 4 status:** Registration, login, signed JWT sessions, logout invalidation,
> workspace creation/listing/switching, membership authorization, role management,
> and pending invitations remain connected to MongoDB APIs. A workspace-authorized
> rich-text editor now persists validated ProseMirror JSON, stable block-node IDs,
> and immutable content revisions with compare-and-swap saves. Real-time editing
> uses Yjs over the authenticated Socket.IO connection, with edits recorded as
> document revisions. AST conflict resolution is still **not implemented**.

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
| Editor/collaboration | Tiptap/ProseMirror, Yjs, Socket.IO; optional Redis is not configured |
| Testing | Vitest; Supertest for the health API |

## Architecture

The `frontend/` and `backend/` packages are separate npm workspaces. Vite proxies
`/api` to the local Express service. The API validates environment configuration,
sets secure HTTP headers, exposes `/api/health`, and connects to MongoDB when a
connection string is configured. Authentication and workspace routes require a live
MongoDB connection; health checks remain available without one.

The future AST design and limitations are documented in
[docs/ast-conflict-resolution.md](docs/ast-conflict-resolution.md). The initial
entity and ownership plan is in [docs/database-model-plan.md](docs/database-model-plan.md).

## Real-time document synchronization

The editor uses the existing Socket.IO transport and HttpOnly session cookie; it
does not expose JWTs to the browser or introduce a separate Yjs WebSocket server.
The backend authenticates the cookie during the Socket.IO handshake, then checks
workspace membership and document read/write permissions for collaboration events.

On join, the backend converts the saved ProseMirror JSON into a Yjs document.
The client initiates Yjs sync-step messages over the authenticated Socket.IO
room; state vectors let both sides exchange only missing state. Tiptap's
Collaboration extension binds the editor to the client Y.Doc. Incremental Yjs
updates travel over `document:update`, are applied and broadcast by the server,
and are persisted through the normal revision-history write path. Presence and
cursors remain on the existing Socket.IO events. Yjs handles concurrent updates;
the event version is informational, not a conflict-resolution mechanism.

## Repository structure

```text
SyncDoc/
  frontend/
    src/
      components/common/       # Shared form controls
      components/layout/       # Workspace navigation and shell
      components/ui/           # Reusable design-system primitives
      lib/api.ts               # Typed credential and workspace API services
      pages/auth/              # Connected login/registration; recovery is not available
      pages/dashboard/         # Account-aware shell and labeled sample document preview
      App.tsx
      main.tsx
      index.css
  backend/
    src/
      config/                  # Environment and MongoDB connection
      middleware/              # Validation, session, CSRF/origin, and role checks
      models/                  # User and Workspace Mongoose models
      routes/                  # Health, authentication, and workspace APIs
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

Set a unique `JWT_SECRET` (at least 32 characters) and `MONGODB_URI` in `.env`.
Generate a secret with:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

The API can start without MongoDB and reports `database: "not_configured"` for
health checks, but account and workspace operations return `503` until MongoDB is
available. Never commit `.env` or credentials.

## Development

Run each service in its own terminal:

```powershell
npm run dev:frontend
npm run dev:backend
```

The frontend is served at `http://localhost:5173`; the API listens on
`http://localhost:4000`. Check `GET http://localhost:4000/api/health`.

To populate a local development database with the idempotent Workflow demo
workspace, run this from `backend/`:

```powershell
npm run seed:workflow-demo
```

The seed command refuses production and non-local MongoDB targets. It uses the
only existing user as owner when there is exactly one account; otherwise set
`WORKFLOW_OWNER_EMAIL` to an existing local account. Demo teammate accounts use
reserved `example.com` addresses and receive random, undisclosed password hashes.
Existing workspace members and documents are retained and not overwritten.

To create a separate fictional Northstar company workspace using the existing
Workflow owner, run `npm run seed:northstar-demo` from `backend/`. This command
has the same local-development-only and idempotency protections.

## Day 2 API

All request bodies are Zod-validated. Authenticated browser requests use the
HttpOnly `syncdoc_session` cookie; the JWT is never returned to JavaScript or stored
in browser storage. State-changing `/api` requests must include the configured
`CORS_ORIGIN`.

| Method and path | Behavior |
| --- | --- |
| `POST /api/auth/register` | Create account, hash password with bcrypt, and sign in |
| `POST /api/auth/login` | Verify credentials and issue a signed session cookie |
| `GET /api/auth/me` | Return the authenticated user's safe profile |
| `POST /api/auth/logout` | Clear the cookie and increment the user's auth version |
| `POST /api/workspaces` | Create a workspace; creator receives OWNER |
| `GET /api/workspaces` | List only workspaces where caller is a member |
| `GET /api/workspaces/:workspaceId` | Read workspace details as a member |
| `PATCH /api/workspaces/:workspaceId` | Update settings as OWNER or ADMIN |
| `POST /api/workspaces/:workspaceId/invitations` | Persist a pending invitation as OWNER or ADMIN |
| `PATCH /api/workspaces/:workspaceId/members/:memberId` | Change a permitted member's role |
| `DELETE /api/workspaces/:workspaceId/members/:memberId` | Remove a permitted member |

OWNER and ADMIN can manage workspace settings and members (admins cannot manage
owners or other admins). EDITOR can read and write document permissions; VIEWER can
read only. No document API exists yet. Workspace detail/list responses omit pending
invitation records. Invitations are stored as pending only: no email is sent and no
acceptance flow exists. Password reset is also not implemented.

Sessions expire after 15 minutes by default (configurable up to 24 hours). Logout
increments `authVersion`, invalidating previously issued sessions for that account.
Login is rate-limited to five attempts per 15 minutes; registration is capped at ten.
Cookies are HttpOnly, SameSite=Strict, scoped to `/api`, and Secure in production.
The API strictly checks the configured origin on state-changing methods as an
additional CSRF safeguard.

## Build, tests, and lint

```powershell
npm run build
npm test
npm run lint
```

`npm run lint` runs Oxlint for the frontend and TypeScript checking for the API.

## Implemented and planned modules

**Implemented:** responsive workspace shell and sample overview, connected
registration/login/session/logout, User and Workspace persistence models, workspace
creation/listing/switching, membership-checked details/settings/member operations,
role authorization, pending invitations, login/registration rate limiting, strict
origin validation, environment validation, optional MongoDB startup connection,
centralized API errors, and health check.

**Planned:** password recovery, invitation delivery and acceptance, Redis adapter,
and semantic AST conflict resolution. See the [data model plan](docs/database-model-plan.md) and
[AST architecture plan](docs/ast-conflict-resolution.md).

## Security and data handling

No real credentials or JWT secrets are included in source. Password hashes are
excluded from default User queries and are never returned by APIs. MongoDB is
optional for health checks but required for account/workspace persistence. Auth
tests stub model persistence; exercising production persistence requires a locally
configured MongoDB instance. Document-level authorization, CSRF token lifecycle
beyond strict SameSite and Origin checks, account recovery, invitation acceptance,
audit/version policies, and tenant-isolation tests for future document APIs remain
future work.
