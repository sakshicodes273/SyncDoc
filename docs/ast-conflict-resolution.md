# Planned AST conflict resolution architecture

**Status: Day 4 foundation only.** SyncDoc now has a validated ProseMirror JSON
editor, workspace-authorized document persistence, stable block-node IDs, and
revision-aware compare-and-swap saves. AST parsing, semantic merge, conflict UI,
and real-time collaboration remain planned.

## Responsibilities and boundaries

The future editor will use Tiptap/ProseMirror as the authoring and structured-content
layer. Its validated JSON document representation is the input contract for a
separate semantic merge service. Socket.IO (and optionally Redis for multi-instance
fan-out) is a real-time transport/presence layer; it distributes collaboration
updates and awareness, but is not the semantic AST merge algorithm. These systems
must have explicit coordination and revision boundaries rather than competing to
silently overwrite document state.

## Proposed merge pipeline

1. **Parse and validate:** accept a ProseMirror JSON document plus its schema/version;
   reject malformed nodes and unsupported schema versions.
2. **Normalize:** canonicalize attribute ordering, default values, marks, and node
   representation while preserving meaningful content and positions.
3. **Identify nodes:** retain editor-provided stable IDs where their lifecycle is
   well-defined; derive deterministic identities only where safe. Do not equate
   unstable positional paths with identity across edits.
4. **Select common base:** compare both branches against an explicit shared base
   revision (or an agreed ancestor), and record all three revision identifiers.
5. **Compute operations:** produce typed insert, update, delete, and move operations
   with node identity, parent/context, and changed attributes/content.
6. **Detect conflicts:** flag incompatible edits to the same node/attribute, delete
   versus edit, competing moves, schema-invalid combinations, and overlapping
   structural changes. Preserve independent edits as candidates for automatic merge.
7. **Apply safe rules:** merge disjoint changes and narrowly specified compatible
   operations. Rules must be deterministic, schema-aware, and explainable; ambiguous
   changes remain unresolved rather than selecting the newest write.
8. **Resolve in UI:** present unresolved changes with context and provenance so a
   user can choose, edit, or combine alternatives. Clearly distinguish auto-merged
   and user-resolved changes.
9. **Persist atomically:** validate the resolved tree, compare-and-swap against the
   expected current revision, then save the new document revision and merge history
   (base, branches, operations, decisions, participants, and algorithm version).

## Editor and persistence contract

The editor emits schema-versioned ProseMirror JSON and revision-aware transactions.
The API persists canonical validated snapshots and immutable revision metadata.
The merge component consumes base/left/right snapshots (or a future stable operation
log), returns a candidate tree, typed operations, and unresolved conflict records.
On save, the API verifies workspace authorization and expected revision; a stale
revision triggers a fresh comparison, not a silent overwrite. Socket collaboration
may help deliver transactions promptly, while persisted revisions remain the
auditable source for later comparison and recovery.

## Day 4 node identity strategy

Relevant block nodes receive a `data-node-id` attribute through the editor schema.
The JSON utility preserves a valid existing ID, repairs duplicate IDs, and assigns
deterministic IDs to nodes that do not yet have one. The editor plugin repeats this
check for newly inserted nodes so copied nodes cannot silently retain a duplicate
ID. Deterministic IDs are derived from node type, document position, and text
content; they are not regenerated when an existing node keeps its ID.

This strategy is intentionally a lifecycle foundation, not a complete AST identity
model. Split, join, move, copy/paste, and reparenting behavior still needs dedicated
tests and future identity rules. Positional paths are not used as durable identity
across edits.

## Limitations and decisions to validate

- Stable identity through split, join, copy/paste, and reparenting needs explicit
  editor conventions and empirical validation.
- ProseMirror steps and document snapshots have different merge properties; choose
  an operation-log strategy only after retention and compatibility requirements are
  known.
- Rich-text marks, tables, lists, and schema evolution create edge cases that simple
  JSON diffs cannot resolve safely.
- Large documents need bounded CPU/memory, cancellation, and payload limits.
- Offline edits, permission changes during collaboration, deleted workspaces, and
  retries require defined behavior.

## Planned verification

Build fixture-based unit tests for each operation and conflict category; property
tests for deterministic output, schema validity, and preservation of non-overlapping
edits; permutation tests for independent operations; and regression fixtures for
split/join, nested structures, tables, marks, and schema upgrades. Add API-level tests
for stale-revision compare-and-swap and authorization, then multi-client Socket.IO
integration tests for delivery and disconnect/reconnect separately from semantic
merge tests. Test merge histories and restored revisions end to end before claiming
the feature is production-ready.
