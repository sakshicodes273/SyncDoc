# Initial data model plan

This is a design note, not a claim that the models or persistence flows exist. Day 1
connects Mongoose when `MONGODB_URI` is supplied; it deliberately creates no
application collections before authentication and workspace ownership are defined.

## Planned collections

| Entity | Ownership and key fields | Notes |
| --- | --- | --- |
| **User** | `email` (normalized, unique), display name, password hash, verification state, timestamps | Store only a one-way password hash; never persist plaintext credentials. Add account recovery and session policy before enabling sign-in. |
| **Workspace** | name, owner user ID, plan/status, timestamps | Workspace is the tenant boundary for documents and collaboration. |
| **WorkspaceMember** | workspace ID, user ID, role, invitation/status, timestamps | Unique `(workspaceId, userId)`; define role permissions and invitation lifecycle before collaboration features. |
| **Document** | workspace ID, creator ID, title, structured content, schema version, revision, timestamps, archive state | Store validated ProseMirror-compatible JSON, not only rendered HTML. Index workspace and update time for listing. |

## Document versioning direction

Documents will belong to a workspace and keep a monotonically increasing revision
for optimistic concurrency. A separate immutable version/history collection is a
likely fit for snapshots, author, parent/base revision, and merge metadata; retention,
granularity, and restore semantics remain open product decisions. Avoid unbounded
embedded version arrays in the document record.

Before creating schemas, specify authorization boundaries, deletion/retention rules,
revision concurrency behavior, and index requirements. Workspace-scoped reads and
writes must be enforced server-side, not inferred from client UI state.
