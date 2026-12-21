/**
 * Domain-neutral multi-user Principal, ActorContext, AccessGrant, and
 * IAccessPolicy contracts (ADR 0015).
 *
 * Core WOD Wiki never hardcodes downstream application roles (such as coach,
 * athlete, gym, or class). Instead, these primitives model opaque Principals,
 * directional capability grants over Notebooks, Notes, or scoped Principal
 * training-data slices, and a pluggable IAccessPolicy boundary enforced by
 * ScopedStorage.
 */

export type PrincipalId = string;

/** System principal owning read-only bundled assets (`notebook/defaults`, seed libraries). */
export const SYSTEM_PRINCIPAL_ID: PrincipalId = 'system';

/** Default local principal used in single-user IndexedDB / local CLI mode. */
export const DEFAULT_PRINCIPAL_ID: PrincipalId = 'default';

/** Open principal classification; downstream apps may introduce custom kinds (e.g. 'org', 'team'). */
export type PrincipalKind = 'user' | 'group' | 'service' | (string & {});

export interface PrincipalRef {
  id: PrincipalId;
  kind: PrincipalKind;
  /** Optional namespace-safe handle (compatible with `/@<handle>/feed/`). */
  handle?: string;
  displayName?: string;
}

/** Authenticated runtime caller evaluated by an `IAccessPolicy` on reads and writes. */
export interface ActorContext {
  /** Primary authenticated principal executing the operation. */
  actorId: PrincipalId;
  /** Resolved group/workspace/team principal IDs this actor belongs to. */
  memberOf?: readonly PrincipalId[];
  /** Optional subject principal when explicitly acting on behalf of another principal. */
  actingOnBehalfOf?: PrincipalId;
  /** Optional opaque claims supplied by host/downstream auth adapters. */
  claims?: Readonly<Record<string, unknown>>;
}

/** Three-tier resource visibility generalizing binary `public?: boolean`. */
export type ResourceVisibility = 'private' | 'shared' | 'public';

/** Fine-grained directional capabilities granted by an `AccessGrant`. */
export type AccessCapability =
  | 'notebook:read'
  | 'notebook:write'
  | 'notebook:subscribe'
  | 'note:read'
  | 'note:write'
  | 'note:fork'
  | 'session:read'
  | 'session:write'
  | 'schedule:read'
  | 'schedule:write'
  | 'analytics:query';

export const ALL_ACCESS_CAPABILITIES: readonly AccessCapability[] = [
  'notebook:read',
  'notebook:write',
  'notebook:subscribe',
  'note:read',
  'note:write',
  'note:fork',
  'session:read',
  'session:write',
  'schedule:read',
  'schedule:write',
  'analytics:query',
] as const;

export type TelemetryAccessLevel = 'none' | 'summary' | 'full';

/** Optional privacy/scoping fence on a `'principal-data'` AccessGrant. */
export interface AccessDataScope {
  /** Restrict visible Sessions/Schedules to those linked to or derived from these Notebooks. */
  notebookIds?: readonly string[];
  /** Restrict visible Notes to specific NoteKinds (e.g. excluding scratchpad 'playground' notes). */
  noteKinds?: readonly string[];
  /** Inclusive lower civil-date bound (`YYYY-MM-DD`). */
  fromDate?: string;
  /** Inclusive upper civil-date bound (`YYYY-MM-DD`). */
  toDate?: string;
  /** Granularity of performance telemetry (`'none'` hides EventRecords, `'summary'` exposes summary grain only, `'full'` exposes all EventRecords). */
  telemetryLevel?: TelemetryAccessLevel;
  /** When true, private unshared personal Notes stay hidden; only Sessions/Schedules pinned to shared Notebooks are visible. */
  onlySharedNotebookActivity?: boolean;
}

export type AccessTarget =
  | { kind: 'notebook'; notebookId: string; ownerId: PrincipalId }
  | { kind: 'note'; noteId: string; ownerId: PrincipalId }
  | { kind: 'principal-data'; subjectId: PrincipalId; scope?: AccessDataScope };

export type AccessGrantStatus = 'pending' | 'active' | 'revoked' | 'expired';

/** Directional, revocable capability grant from `grantorId` to `granteeId`. */
export interface AccessGrant {
  id: string;
  grantorId: PrincipalId;
  granteeId: PrincipalId;
  target: AccessTarget;
  capabilities: readonly AccessCapability[];
  /** Optional opaque relationship label supplied by downstream apps; core never branches on it. */
  relationKind?: string;
  status: AccessGrantStatus;
  createdAt: number;
  updatedAt?: number;
  expiresAt?: number;
  revokedAt?: number;
}

/** Resource metadata passed to `IAccessPolicy.can(...)` for point authorization checks. */
export interface AccessResourceRef {
  store: string;
  id?: string;
  ownerId?: PrincipalId;
  subjectId?: PrincipalId;
  notebookId?: string;
  notebookIds?: readonly string[];
  visibility?: ResourceVisibility;
  /** Optional note kind or event grain for scope-level checks. */
  kind?: string;
  /** Optional civil date (`YYYY-MM-DD`) for date-windowed scope checks. */
  civilDate?: string;
}

/** Compiled per-actor visibility scope enabling SQL/index pushdown without N+1 checks. */
export interface ReadAccessScope {
  /** Principals whose entire owned rows in the target store are readable (typically includes `actorId` and `'system'`). */
  fullOwnerIds: ReadonlySet<PrincipalId>;
  /** Shared Notebook IDs readable by the actor. */
  readableNotebookIds: ReadonlySet<string>;
  /** Directly shared Note IDs readable by the actor. */
  readableNoteIds: ReadonlySet<string>;
  /** Active principal-data grants requiring row-level `AccessDataScope` evaluation. */
  delegatedDataGrants: readonly AccessGrant[];
  /** True when the actor may read rows with `visibility === 'public'` (or `public === true`). */
  includePublic: boolean;
}

/** Pluggable authorization SPI implemented by core policies and downstream apps. */
export interface IAccessPolicy {
  can(
    actor: ActorContext,
    capability: AccessCapability,
    resource: AccessResourceRef,
  ): Promise<boolean>;

  resolveReadScope(
    actor: ActorContext,
    store: string,
  ): Promise<ReadAccessScope>;

  /**
   * Optional transaction-safe snapshot of this policy for a single actor.
   * Called by `ScopedStorage.transaction()` before opening the underlying
   * transaction so serialized single-connection stores (SQLite/libsql) never
   * deadlock on re-entrant authorization reads.
   */
  snapshotForActor?(actor: ActorContext): Promise<IAccessPolicy>;
}

/** Per-principal key-value metadata row (`principal_meta` store, schema V37). */
export interface PrincipalMetaRecord {
  ownerId: PrincipalId;
  key: string;
  value: unknown;
  updatedAt?: number;
}

/** Returns all principal IDs an actor acts as (`[actorId, ...memberOf]`, deduplicated). */
export function actorPrincipalIds(actor: ActorContext): readonly PrincipalId[] {
  if (!actor.memberOf?.length) return [actor.actorId];
  const seen = new Set<PrincipalId>([actor.actorId]);
  for (const groupId of actor.memberOf) {
    if (groupId) seen.add(groupId);
  }
  return [...seen];
}

/** True when an `AccessGrant` is currently active and not past `expiresAt`. */
export function isAccessGrantActive(grant: AccessGrant, now: number = Date.now()): boolean {
  if (grant.status !== 'active') return false;
  if (grant.revokedAt !== undefined && grant.revokedAt <= now) return false;
  if (grant.expiresAt !== undefined && grant.expiresAt <= now) return false;
  return true;
}

/** Normalize legacy `public?: boolean` + `visibility?: ResourceVisibility` to a single visibility tier. */
export function resolveResourceVisibility(resource: {
  visibility?: ResourceVisibility;
  public?: boolean;
}): ResourceVisibility {
  if (resource.visibility) return resource.visibility;
  return resource.public === true ? 'public' : 'private';
}

/** Resolve the effective owner ID of a stored row (preferring `ownerId`, falling back to legacy `userId` or provenance). */
export function resolveRecordOwnerId(record: {
  ownerId?: PrincipalId;
  userId?: string;
  seedOrigin?: string | null;
  feedOrigin?: string | null;
}): PrincipalId {
  if (record.ownerId?.trim()) return record.ownerId.trim();
  if (record.userId?.trim()) return record.userId.trim();
  if (record.seedOrigin === 'seed' || record.feedOrigin === 'feed') return SYSTEM_PRINCIPAL_ID;
  return DEFAULT_PRINCIPAL_ID;
}
