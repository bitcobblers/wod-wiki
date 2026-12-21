# ADR 0015: Domain-Neutral Principals, Directional Access Grants, Scoped Storage, and Workspace Package Extraction

**Status:** Accepted
**Date:** 2026-12-20
**Amends:** [ADR 0005](0005-portable-data-and-distributed-feeds.md), [ADR 0006](0006-content-lifecycle-notebook-membership-and-scoped-overrides.md), [ADR 0009](0009-schedule-items-session-overlay-and-note-versioning.md), [ADR 0010](0010-unified-notebook-workspace-and-three-plane-publishing.md)

## Context

WOD Wiki's data model already separates authored workout content (`Note`, `NoteRevision`, `BlockRevision`), calendar placement (`ScheduleItem`), execution telemetry (`Session`, `EventRecord`), many-to-many container membership (`NotebookLink`), and layered property overrides (`ScopedPropertyOverride`). However, five single-tenant assumptions prevented multi-user hosting and downstream commercial/team products (such as gym coaching platforms) from inheriting WOD Wiki cleanly without forking:

1. **Single Local Identity (`default`)**: `Membership` and `stampUserOwned()` stamped an untyped `userId` onto 17 stores, while `by-user` indexes were write-only and never enforced on reads, `queryDomain`, or feed publication.
2. **Global Primary Key & Unique Index Collisions**: Built-in and user Notebook landings used global `'notebook/<slug>'` IDs; `page.by-date`, `page.by-slug`, `tags.by-label`, and `tag_types.by-name` were globally unique; `principal_meta` did not exist (`notebook:rule-precedence` and `publish:local-feed` lived in singleton `meta`); and `domain_note` / `query_block` SQL projections lacked `owner_id`.
3. **Binary Public/Private Visibility**: `Note.public` and `Session.public` could not represent targeted, non-public sharing between principals or groups.
4. **Unscoped Server & Agent Boundaries**: `/api/v1/*`, `/api/mcp`, and `/@<handle>/feed/*` lacked pluggable per-request authentication and authorization hooks; WQL `owner:` encoded provenance (`user`/`feed`/`default`) rather than principal/subject identity.
5. **Non-Published Workspace UI**: High-level interactive shells (workout timer, CodeMirror note editor, notebook Wiki/Calendar streams, and WQL dashboards) lived inside private `apps/playground` rather than a reusable npm workspace package.

Crucially, core `wod-wiki` MUST remain **domain-neutral**: specific application roles (such as Coach, Athlete, Gym, Roster, or Class) belong in downstream projects that inherit `@bitcobblers/wod-wiki-*`, never hardcoded in core.

## Decision

1. **Domain-Neutral Principals & Actor Context (`@bitcobblers/wod-wiki-core`)**:
   - Introduce `PrincipalId` (`'default'` for single-user local-first mode, `'system'` for bundled assets, opaque IDs for multi-user principals), `PrincipalRef` (`kind: 'user' | 'group' | 'service' | (string & {})`), and `ActorContext` (`actorId`, `memberOf`, optional `actingOnBehalfOf` and `claims`).
   - Promote typed `ownerId?: PrincipalId` across all persisted domain entities, plus `visibility?: 'private' | 'shared' | 'public'` on `Note`/`Session`, `subjectId?: PrincipalId` and `recordedById?: PrincipalId` on `Session`/`EventRecord`, `assignedById?: PrincipalId` on `ScheduleItem`, and `createdById?: PrincipalId` on `Note`.
   - Support owner-qualified Notebook IDs (`nb:<ownerId>:<slug>` alongside backward-compatible `'notebook/<slug>'` for `'default'`/`'system'`) and extend `NoteOwnershipKind` with `'shared'` and `PublicationVisibility` with `'Shared'`.

2. **Directional Capability Grants (`AccessGrant`) & Pluggable `IAccessPolicy` SPI**:
   - Model sharing as directional, revocable `AccessGrant` records (`grantorId -> granteeId`) granting typed `AccessCapability` sets over either a resource (`notebook` or `note`) or a scoped principal training-data slice (`principal-data` with `AccessDataScope`: `notebookIds`, `noteKinds`, `fromDate`/`toDate`, `telemetryLevel`, `onlySharedNotebookActivity`).
   - Define `IAccessPolicy` (`can()` + `resolveReadScope()`) with two built-in core implementations: `SingleUserAccessPolicy` (zero-overhead pass-through for `'default'`) and `GrantBasedAccessPolicy` (evaluating persisted `access_grants`). Downstream projects plug in custom policies (e.g. translating organization/roster/consent tables) without modifying core.

3. **V37 Owner-Scoped Storage & `ScopedStorage` Decorator (`@bitcobblers/wod-wiki-storage`)**:
   - Bump `DB_VERSION` to `37`: add `principal_meta` (`['ownerId', 'key']`) and `access_grants` stores; add `ownerId` indexes across all user-owned stores (including `note_revisions`, `block_revisions`, and `field_*`); add `by-subject` / `by-subject-date` (`sessions`) and `by-subject` / `by-subject-timestamp` (`events`); scope personal unique constraints to owner (`page`, `tags`, `tag_types`, notebook landing `by-owner-slug`); and add `owner_id` / `visibility` columns + `ReadAccessScope` SQL pushdown to `domain_note` and `query_block`.
   - Partition `_wodwiki_sync_ops` and `_wodwiki_sync_state` by `owner_id`.
   - Enforce `IAccessPolicy` centrally via `ScopedStorage implements IStorage` so every engine service, WQL query, HTTP route, and MCP/WebMCP tool inherits strict tenant isolation automatically.

4. **Multi-Principal Engine, WQL & Pluggable Server Auth (`engine`, `wql`, `tools`)**:
   - Allow executing `'shared'` Notes in shared storage by pinning `Session` directly to `(noteId, blockId, blockVersion, noteSourceRevision)` without cloning, while preserving `ensurePinnedExternalWorkout` for remote/offline feeds.
   - Extend WQL vocabulary with `owner:shared`, `subject:`, `author:`, and virtual grouping dimension `by {subject}` (plus `'principal'` `EntityScopeKind`).
   - Add `wod_access_manage` (`DOMAIN_AGENT_TOOLS` + CLI `wod access`) and `actor` / `accessPolicy` on `AgentDomainContext`.
   - Add pluggable `authenticate`, `accessPolicy`, `resolveFeedTree`, and `mountRoutes` hooks to `createHandler()` in `@bitcobblers/wod-wiki-tools/server`, preserving unauthenticated single-user local `wod server` when `authenticate` is omitted.

5. **Published `@bitcobblers/wod-wiki-workspace` Package (`packages/workspace`)**:
   - Extract storage-injected interactive workspace building blocks (`WorkspaceProvider`, timer/editor/stream/analytics subpaths) into a public `@bitcobblers/wod-wiki-workspace` package consumed by both `apps/playground` and downstream applications.

## Domain models

```yaml
model: Principal
source: packages/core/src/types/access.ts
fields:
  id:          { type: PrincipalId, rule: "'default' (local), 'system' (bundled), or opaque principal ID" }
  kind:        { type: "'user' | 'group' | 'service' | (string & {})" }
  handle:      { type: "string?" }
  displayName: { type: "string?" }
depends_on: [Membership]
lifecycle:
  produced_by: [Host auth adapter, ProfileService, Downstream tenant directory]
  consumed_by: [ActorContext, AccessGrant, ScopedStorage, QueryService]
```

```yaml
model: AccessGrant
source: packages/core/src/types/access.ts
store: access_grants (schema v37)
fields:
  id:           { type: string }
  grantorId:    { type: PrincipalId }
  granteeId:    { type: PrincipalId }
  target:       { type: "notebook | note | principal-data (with AccessDataScope)" }
  capabilities: { type: "AccessCapability[]" }
  relationKind: { type: "string?", rule: "Opaque downstream relationship tag; never branched on by core" }
  status:       { type: "'pending' | 'active' | 'revoked' | 'expired'" }
  createdAt:    { type: number }
  expiresAt:    { type: "number?" }
  revokedAt:    { type: "number?" }
depends_on: [Principal, Notebook, Note, Session]
lifecycle:
  produced_by: [createAccessGrant, acceptAccessGrant, revokeAccessGrant, Downstream IAccessPolicy]
  consumed_by: [GrantBasedAccessPolicy, ScopedStorage, wod_access_manage]
```

```yaml
model: ScopedStorage
source: packages/storage/src/access/scopedStorage.ts
implements: IStorage
fields:
  actor:  { type: ActorContext }
  policy: { type: IAccessPolicy }
depends_on: [IStorage, ActorContext, IAccessPolicy, ReadAccessScope]
lifecycle:
  produced_by: [createHandler per-request auth boundary, AgentDomainContext]
  consumed_by: [QueryService, NotebookMembership, ScheduleService, SessionIntake, FeedPublisher, MCP/WebMCP tools]
```

## Consequences

- Single-user local-first IndexedDB and self-hosted `wod server` workflows continue working with zero breaking changes (`ownerId: 'default'`, `SingleUserAccessPolicy`).
- Downstream multi-user applications (e.g., Coach ↔ Athlete gym platforms) inherit `@bitcobblers/wod-wiki-*` via versioned npm packages and plug in their own OIDC/OAuth authenticator and `IAccessPolicy` without forking core.
- Tenant isolation and `AccessDataScope` enforcement are centralized in `ScopedStorage` and `handleDomainQuery()`, backed by parameterized storage conformance and PostgreSQL Testcontainer security suites.
