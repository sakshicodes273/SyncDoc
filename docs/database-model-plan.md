# Initial data model plan

This plan describes the current foundation and follow-on data work. The User and
Workspace schemas and authentication/workspace persistence flows are implemented;
documents and collaboration are not.

## Planned collections

| Entity | Ownership and key fields | Notes |
| --- | --- | --- |
| **User** | `email` (normalized, unique), full name, password hash, auth version, timestamps | Implemented. Password hashes are bcrypt and excluded from default queries; auth version supports logout invalidation. |
| **Workspace** | name, description, owner user ID, embedded members/invitations, timestamps | Implemented. Workspace is the tenant boundary; membership and permissions are checked server-side. |
| **WorkspaceMember** | embedded user ID, role, joined timestamp | Implemented inside Workspace with OWNER, ADMIN, EDITOR, and VIEWER roles. A separate collection may be warranted if membership grows significantly. |
| **WorkspaceInvitation** | embedded email, role, inviter ID, creation timestamp | Pending invitations persist; delivery and acceptance lifecycle are not implemented. |
| **Document** | workspace ID, creator ID, title, structured content, schema version, revision, timestamps, archive state | Store validated ProseMirror-compatible JSON, not only rendered HTML. Index workspace and update time for listing. |

## Document versioning direction

Documents will belong to a workspace and keep a monotonically increasing revision
for optimistic concurrency. A separate immutable version/history collection is a
likely fit for snapshots, author, parent/base revision, and merge metadata; retention,
granularity, and restore semantics remain open product decisions. Avoid unbounded
embedded version arrays in the document record.

Workspace membership has a compound lookup index on member ID and updated time.
Before adding document schemas, specify deletion/retention rules, revision
concurrency behavior, audit requirements, and indexes. Workspace-scoped document
reads and writes must be enforced server-side, not inferred from client UI state.
