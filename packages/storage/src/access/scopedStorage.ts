import {
  DEFAULT_PRINCIPAL_ID,
  SYSTEM_PRINCIPAL_ID,
  actorPrincipalIds,
  parseScopedNotebookId,
  resolveRecordOwnerId,
  resolveResourceVisibility,
  type AccessCapability,
  type AccessGrant,
  type AccessResourceRef,
  type ActorContext,
  type IAccessPolicy,
  type ReadAccessScope,
} from '@bitcobblers/wod-wiki-core';
import type {
  IReadOnlyStore,
  IReadWriteStore,
  IStorage,
  IStorageTransaction,
  StoreName,
  StoreType,
} from '../contract';
import type { DomainQuery, DomainQueryResult } from '../domain';
import { STORE_DEFS, type StoreDef } from '../schema';
import { USER_OWNED_STORES, stampUserOwned } from '../membership';
import { keyFromValue } from '../wire';
import { StorageError } from '../sql/errors';

const DEF_BY_STORE: Record<StoreName, StoreDef> = Object.fromEntries(
  STORE_DEFS.map((d) => [d.name, d]),
) as Record<StoreName, StoreDef>;

const SYSTEM_READABLE_STORES: ReadonlySet<StoreName> = new Set([
  'efforts',
  'equipment',
  'tags',
  'tag_types',
  'meta',
]);

function rowString(row: Record<string, unknown>, key: string): string | undefined {
  const value = row[key];
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

function rowStringArray(row: Record<string, unknown>, key: string): string[] {
  const value = row[key];
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}

function extractRowCivilDate(store: StoreName, row: Record<string, unknown>): string | undefined {
  if (store === 'schedule_items') return rowString(row, 'date');
  if (store === 'sessions') {
    const explicit = rowString(row, 'sessionDate');
    if (explicit) return explicit;
    const ts = typeof row.startTime === 'number' ? row.startTime : typeof row.createdAt === 'number' ? row.createdAt : undefined;
    if (ts !== undefined && Number.isFinite(ts)) return new Date(ts).toISOString().slice(0, 10);
  }
  if (store === 'events') {
    const keys = rowStringArray(row, 'metricDateKeys');
    if (keys[0]) return keys[0].replace(/^d:/, '');
    if (typeof row.timestamp === 'number' && Number.isFinite(row.timestamp)) {
      return new Date(row.timestamp).toISOString().slice(0, 10);
    }
  }
  if (store === 'page') return rowString(row, 'date');
  if (store === 'notes') {
    const ts = typeof row.date === 'number' ? row.date : typeof row.createdAt === 'number' ? row.createdAt : undefined;
    if (ts !== undefined && Number.isFinite(ts)) return new Date(ts).toISOString().slice(0, 10);
  }
  return undefined;
}

function extractRowNotebooks(store: StoreName, row: Record<string, unknown>): string[] {
  const out = new Set<string>();
  const single = rowString(row, 'notebookId') ?? rowString(row, 'sourceNotebookId');
  if (single) out.add(single);
  for (const nb of rowStringArray(row, 'notebookIds')) out.add(nb);
  if (store === 'notes') {
    const id = rowString(row, 'id');
    if (id && (id.startsWith('notebook/') || id.startsWith('nb:'))) out.add(id);
    const prov = row.provenance as Record<string, unknown> | undefined;
    const provNb = prov ? rowString(prov, 'sourceNotebookId') : undefined;
    if (provNb) out.add(provNb);
  }
  return [...out];
}

function writeCapabilityForStore(store: StoreName, row: Record<string, unknown>): AccessCapability {
  switch (store) {
    case 'schedule_items':
    case 'page':
    case 'page_notes':
      return 'schedule:write';
    case 'sessions':
    case 'events':
      return 'session:write';
    case 'notebook_links':
    case 'property_overrides':
      return 'notebook:write';
    case 'notes': {
      const id = rowString(row, 'id');
      const nbId = rowString(row, 'notebookId');
      if (id && nbId && id === nbId) return 'notebook:write';
      return 'note:write';
    }
    default:
      return 'note:write';
  }
}

function isNotebookSharedWithScope(nb: string, scope: ReadAccessScope): boolean {
  if (scope.readableNotebookIds.has(nb)) return true;
  const parsed = parseScopedNotebookId(nb);
  return Boolean(parsed.ownerId && scope.fullOwnerIds.has(parsed.ownerId));
}

function matchesDelegatedGrant(
  store: StoreName,
  row: Record<string, unknown>,
  grant: AccessGrant,
  readScope: ReadAccessScope,
): boolean {
  if (grant.target.kind !== 'principal-data') return false;
  const subjectId = rowString(row, 'subjectId') ?? resolveRecordOwnerId(row as never);
  if (subjectId !== grant.target.subjectId) return false;

  const caps = grant.capabilities;
  const scope = grant.target.scope;
  const rowDate = extractRowCivilDate(store, row);
  if (scope?.fromDate && rowDate && rowDate < scope.fromDate) return false;
  if (scope?.toDate && rowDate && rowDate > scope.toDate) return false;

  if (store === 'sessions') {
    if (!caps.includes('session:read') && !caps.includes('analytics:query')) return false;
    const nbs = extractRowNotebooks(store, row);
    if (scope?.notebookIds?.length && !nbs.some((nb) => scope.notebookIds!.includes(nb))) {
      return false;
    }
    if (scope?.onlySharedNotebookActivity && !nbs.some((nb) => isNotebookSharedWithScope(nb, readScope))) {
      return false;
    }
    return true;
  }

  if (store === 'events') {
    if (!caps.includes('session:read') && !caps.includes('analytics:query')) return false;
    const level = scope?.telemetryLevel ?? 'full';
    if (level === 'none') return false;
    if (level === 'summary' && row.grain !== 'summary') return false;
    return true;
  }

  if (store === 'schedule_items' || store === 'page' || store === 'page_notes') {
    if (!caps.includes('schedule:read') && !caps.includes('schedule:write')) return false;
    if (store === 'schedule_items' && scope?.onlySharedNotebookActivity) {
      const nbs = extractRowNotebooks(store, row);
      if (!nbs.some((nb) => isNotebookSharedWithScope(nb, readScope))) return false;
    }
    return true;
  }

  if (store === 'notes') {
    if (!caps.includes('note:read')) return false;
    if (scope?.onlySharedNotebookActivity) {
      const nbs = extractRowNotebooks(store, row);
      if (!nbs.some((nb) => isNotebookSharedWithScope(nb, readScope))) return false;
    }
    if (scope?.noteKinds?.length) {
      const kind = rowString(row, 'type') ?? 'note';
      if (!scope.noteKinds.includes(kind)) return false;
    }
    return true;
  }

  return false;
}

function isRowReadable(
  store: StoreName,
  rawRow: unknown,
  actor: ActorContext,
  scope: ReadAccessScope,
): boolean {
  if (rawRow === null || typeof rawRow !== 'object') return true;
  const row = rawRow as Record<string, unknown>;

  if (store === 'memberships') {
    const id = rowString(row, 'id');
    return !id || id === actor.actorId || id === DEFAULT_PRINCIPAL_ID || scope.fullOwnerIds.has(id);
  }

  if (store === 'access_grants') {
    const principals = new Set(actorPrincipalIds(actor));
    const grantor = rowString(row, 'grantorId');
    const grantee = rowString(row, 'granteeId');
    return Boolean((grantor && principals.has(grantor)) || (grantee && principals.has(grantee)));
  }

  if (store === 'principal_meta') {
    const owner = rowString(row, 'ownerId');
    return Boolean(owner && scope.fullOwnerIds.has(owner));
  }

  if (store === 'meta') {
    return true;
  }

  // Bundled system reference definitions stay readable
  if (SYSTEM_READABLE_STORES.has(store)) {
    if (row.registrySource === 'bundled' || row.seedOrigin === 'seed') {
      return true;
    }
    if ((store === 'tags' || store === 'tag_types') && !rowString(row, 'ownerId') && !rowString(row, 'userId')) {
      return true;
    }
  }

  // Static seed block projections stay readable across authenticated principals
  if (
    row.isStatic === true &&
    (store === 'block_index' || store === 'block_efforts' || store === 'block_equipment')
  ) {
    return true;
  }

  const ownerId = resolveRecordOwnerId(row as never);
  if (scope.fullOwnerIds.has(ownerId)) return true;

  // Public visibility
  if (scope.includePublic && resolveResourceVisibility(row as never) === 'public') {
    return true;
  }

  // Direct shared note IDs
  const id = rowString(row, 'id');
  const noteId = store === 'notes' ? id : rowString(row, 'noteId');
  if (noteId && scope.readableNoteIds.has(noteId)) return true;

  // Shared notebook membership (notes, notebook_links, property_overrides, block_index)
  if (scope.readableNotebookIds.size > 0) {
    const nbs = extractRowNotebooks(store, row);
    if (nbs.some((nb) => scope.readableNotebookIds.has(nb))) return true;
  }

  // Delegated principal-data grants (e.g., Coach reading Athlete sessions/events/schedules)
  for (const grant of scope.delegatedDataGrants) {
    if (matchesDelegatedGrant(store, row, grant, scope)) return true;
  }

  return false;
}

function buildResourceRef(store: StoreName, row: Record<string, unknown>): AccessResourceRef {
  const ownerId = resolveRecordOwnerId(row as never);
  const subjectId = rowString(row, 'subjectId');
  const id = rowString(row, 'id') ?? rowString(row, 'noteId');
  const notebookId = rowString(row, 'notebookId') ?? rowString(row, 'sourceNotebookId');
  const notebookIds = rowStringArray(row, 'notebookIds');
  const civilDate = extractRowCivilDate(store, row);
  const kind = rowString(row, 'type') ?? rowString(row, 'grain');
  return {
    store,
    ...(id ? { id } : {}),
    ownerId,
    ...(subjectId ? { subjectId } : {}),
    ...(notebookId ? { notebookId } : {}),
    ...(notebookIds.length ? { notebookIds } : {}),
    visibility: resolveResourceVisibility(row as never),
    ...(kind ? { kind } : {}),
    ...(civilDate ? { civilDate } : {}),
  };
}

class ScopedStoreView<T> implements IReadWriteStore<T> {
  constructor(
    private readonly storeName: StoreName,
    private readonly inner: IReadWriteStore<T> | IReadOnlyStore<T>,
    private readonly mutable: boolean,
    private readonly actor: ActorContext,
    private readonly policy: IAccessPolicy,
  ) {}

  private async scope(): Promise<ReadAccessScope> {
    return this.policy.resolveReadScope(this.actor, this.storeName);
  }

  private assertMutable(): IReadWriteStore<T> {
    if (!this.mutable) {
      throw new StorageError(403, `${this.storeName} is opened read-only`, 'read_only_view');
    }
    return this.inner as IReadWriteStore<T>;
  }

  private async prepareAndAuthorizeWrite(value: T): Promise<T> {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      return value;
    }
    const raw = value as Record<string, unknown>;

    // memberships: actors may only mutate their own membership row
    if (this.storeName === 'memberships') {
      const rowId = rowString(raw, 'id');
      if (
        this.actor.actorId !== DEFAULT_PRINCIPAL_ID &&
        rowId &&
        rowId !== this.actor.actorId
      ) {
        throw new StorageError(403, `Forbidden write to membership '${rowId}'`, 'forbidden');
      }
      return { ...raw, id: rowId ?? this.actor.actorId } as T;
    }

    // principal_meta must belong to actor
    if (this.storeName === 'principal_meta') {
      const targetOwner = rowString(raw, 'ownerId') ?? this.actor.actorId;
      if (targetOwner !== this.actor.actorId) {
        throw new StorageError(403, `Forbidden write to principal_meta for '${targetOwner}'`, 'forbidden');
      }
      return { ...raw, ownerId: targetOwner } as T;
    }

    // access_grants may be written by grantor (or updated by grantee to accept/revoke)
    if (this.storeName === 'access_grants') {
      const principals = new Set(actorPrincipalIds(this.actor));
      const grantorId = rowString(raw, 'grantorId');
      const granteeId = rowString(raw, 'granteeId');
      const existing = raw.id
        ? ((await this.inner.get(raw.id as IDBValidKey)) as Record<string, unknown> | undefined)
        : undefined;
      const isGrantor = Boolean(grantorId && principals.has(grantorId));
      const isGranteeOnExisting = Boolean(
        existing && granteeId && principals.has(granteeId) && existing.granteeId === granteeId,
      );
      if (!isGrantor && !isGranteeOnExisting) {
        throw new StorageError(403, 'Forbidden AccessGrant mutation', 'forbidden');
      }
      return value;
    }

    // Seed/system rows cannot be overwritten by ordinary non-default actors
    if (raw.seedOrigin === 'seed' && this.actor.actorId !== DEFAULT_PRINCIPAL_ID && this.actor.actorId !== SYSTEM_PRINCIPAL_ID) {
      throw new StorageError(403, 'Cannot mutate bundled system/seed row', 'forbidden');
    }

    const stamped = stampUserOwned(this.storeName, value, this.actor.actorId) as Record<string, unknown>;
    const def = DEF_BY_STORE[this.storeName];
    const key = keyFromValue(def, stamped);

    // Check existing row ownership if updating an existing record
    const existing = (await this.inner.get(key as IDBValidKey)) as Record<string, unknown> | undefined;
    const targetRow = existing ?? stamped;
    const targetOwner = resolveRecordOwnerId(targetRow as never);

    if (targetOwner !== this.actor.actorId && this.actor.actorId !== DEFAULT_PRINCIPAL_ID) {
      const cap = writeCapabilityForStore(this.storeName, targetRow);
      const resource = buildResourceRef(this.storeName, targetRow);
      const allowed = await this.policy.can(this.actor, cap, resource);
      if (!allowed) {
        throw new StorageError(
          403,
          `Actor '${this.actor.actorId}' lacks '${cap}' on ${this.storeName} owned by '${targetOwner}'`,
          'forbidden',
        );
      }
    }

    // Also verify delegated target ownership on new rows (e.g. Coach writing ScheduleItem with ownerId = athleteId)
    const stampedOwner = resolveRecordOwnerId(stamped as never);
    if (!existing && stampedOwner !== this.actor.actorId && this.actor.actorId !== DEFAULT_PRINCIPAL_ID) {
      const cap = writeCapabilityForStore(this.storeName, stamped);
      const resource = buildResourceRef(this.storeName, stamped);
      const allowed = await this.policy.can(this.actor, cap, resource);
      if (!allowed) {
        throw new StorageError(
          403,
          `Actor '${this.actor.actorId}' lacks '${cap}' to create ${this.storeName} for '${stampedOwner}'`,
          'forbidden',
        );
      }
    }

    return stamped as T;
  }

  async get(key: IDBValidKey): Promise<T | undefined> {
    const row = await this.inner.get(key);
    if (row === undefined) return undefined;
    const scope = await this.scope();
    return isRowReadable(this.storeName, row, this.actor, scope) ? row : undefined;
  }

  async getMany(keys: IDBValidKey[]): Promise<(T | undefined)[]> {
    const rows = await this.inner.getMany(keys);
    const scope = await this.scope();
    return rows.map((row) =>
      row !== undefined && isRowReadable(this.storeName, row, this.actor, scope) ? row : undefined,
    );
  }

  async getAll(query?: IDBValidKey | IDBKeyRange, count?: number): Promise<T[]> {
    const rows = await this.inner.getAll(query);
    const scope = await this.scope();
    const visible = rows.filter((row) => isRowReadable(this.storeName, row, this.actor, scope));
    return count !== undefined ? visible.slice(0, count) : visible;
  }

  async getAllFromIndex(indexName: string, query?: IDBValidKey | IDBKeyRange, count?: number): Promise<T[]> {
    const rows = await this.inner.getAllFromIndex(indexName, query);
    const scope = await this.scope();
    const visible = rows.filter((row) => isRowReadable(this.storeName, row, this.actor, scope));
    return count !== undefined ? visible.slice(0, count) : visible;
  }

  async getAllFromIndexMany(indexName: string, keys: IDBValidKey[]): Promise<T[][]> {
    const batches = await this.inner.getAllFromIndexMany(indexName, keys);
    const scope = await this.scope();
    return batches.map((rows) =>
      rows.filter((row) => isRowReadable(this.storeName, row, this.actor, scope)),
    );
  }

  async count(query?: IDBValidKey | IDBKeyRange): Promise<number> {
    return (await this.getAll(query)).length;
  }

  async countFromIndex(indexName: string, query?: IDBValidKey | IDBKeyRange): Promise<number> {
    return (await this.getAllFromIndex(indexName, query)).length;
  }

  async put(value: T, key?: IDBValidKey): Promise<IDBValidKey> {
    const writer = this.assertMutable();
    const checked = await this.prepareAndAuthorizeWrite(value);
    return writer.put(checked, key);
  }

  async putMany(values: T[], keys?: IDBValidKey[]): Promise<IDBValidKey[]> {
    const writer = this.assertMutable();
    const checked: T[] = [];
    for (const v of values) {
      checked.push(await this.prepareAndAuthorizeWrite(v));
    }
    return writer.putMany(checked, keys);
  }

  async delete(key: IDBValidKey | IDBKeyRange): Promise<void> {
    const writer = this.assertMutable();
    const isRangeObj =
      typeof key === 'object' &&
      key !== null &&
      !Array.isArray(key) &&
      ('lower' in key || 'upper' in key || 'only' in key);
    if (isRangeObj) {
      const candidates = await this.inner.getAll(key);
      const def = DEF_BY_STORE[this.storeName];
      for (const row of candidates) {
        await this.assertCanDeleteRow(row as Record<string, unknown>);
        await writer.delete(keyFromValue(def, row) as IDBValidKey);
      }
      return;
    }
    const existing = (await this.inner.get(key)) as Record<string, unknown> | undefined;
    if (!existing) return;
    await this.assertCanDeleteRow(existing);
    await writer.delete(key);
  }

  private async assertCanDeleteRow(existing: Record<string, unknown>): Promise<void> {
    if (this.actor.actorId === DEFAULT_PRINCIPAL_ID) return;
    if (this.storeName === 'access_grants') {
      const principals = new Set(actorPrincipalIds(this.actor));
      const grantor = rowString(existing, 'grantorId');
      const grantee = rowString(existing, 'granteeId');
      if ((grantor && principals.has(grantor)) || (grantee && principals.has(grantee))) return;
      throw new StorageError(403, 'Forbidden AccessGrant delete', 'forbidden');
    }
    const ownerId = resolveRecordOwnerId(existing as never);
    if (ownerId === this.actor.actorId) return;
    const cap = writeCapabilityForStore(this.storeName, existing);
    const allowed = await this.policy.can(this.actor, cap, buildResourceRef(this.storeName, existing));
    if (!allowed) {
      throw new StorageError(
        403,
        `Actor '${this.actor.actorId}' cannot delete ${this.storeName} owned by '${ownerId}'`,
        'forbidden',
      );
    }
  }

  async clear(): Promise<void> {
    const writer = this.assertMutable();
    if (this.actor.actorId === DEFAULT_PRINCIPAL_ID) {
      await writer.clear();
      return;
    }
    // Multi-user safety: clear() deletes ONLY rows owned by actorId, never other tenants!
    const def = DEF_BY_STORE[this.storeName];
    const allRows = await this.inner.getAll();
    for (const row of allRows) {
      if (row !== null && typeof row === 'object') {
        const ownerId = resolveRecordOwnerId(row as never);
        if (ownerId === this.actor.actorId) {
          await writer.delete(keyFromValue(def, row) as IDBValidKey);
        }
      }
    }
  }
}

/**
 * Authorization-enforcing `IStorage` decorator (ADR 0015).
 *
 * Wraps any `IStorage` backend with `(actor, policy)` so every engine service,
 * WQL `QueryService`, HTTP route, and MCP/WebMCP tool enforces multi-user
 * tenant isolation and directional `AccessGrant` scopes transparently.
 */
export class ScopedStorage implements IStorage {
  constructor(
    private readonly inner: IStorage,
    public readonly actor: ActorContext,
    public readonly policy: IAccessPolicy,
  ) {}

  readonly<K extends StoreName>(store: K): IReadOnlyStore<StoreType<K>> {
    return new ScopedStoreView(store, this.inner.readonly(store), false, this.actor, this.policy);
  }

  readwrite<K extends StoreName>(store: K): IReadWriteStore<StoreType<K>> {
    return new ScopedStoreView(store, this.inner.readwrite(store), true, this.actor, this.policy);
  }

  async queryDomain(query: DomainQuery): Promise<DomainQueryResult | undefined> {
    if (!this.inner.queryDomain) return undefined;
    const targetStore: StoreName = query.plan === 'blocks' ? 'block_index' : 'notes';
    const scope = await this.policy.resolveReadScope(this.actor, targetStore);
    const result = await this.inner.queryDomain(query, scope);
    if (!result) return undefined;

    // Defense-in-depth residual filter for fine-grained AccessDataScope rules
    if (result.plan === 'notes') {
      const rows = result.rows.filter((row) => isRowReadable('notes', row, this.actor, scope));
      return { ...result, rows, matchedCount: Math.min(result.matchedCount, rows.length), selectedCount: Math.max(result.selectedCount, rows.length) };
    }
    if (result.plan === 'blocks') {
      const rows = result.rows.filter((row) => isRowReadable('block_index', row, this.actor, scope));
      return { ...result, rows, matchedCount: Math.min(result.matchedCount, rows.length), selectedCount: Math.max(result.selectedCount, rows.length) };
    }
    const rows = result.rows.filter((detail) => isRowReadable('notes', detail.note, this.actor, scope));
    return { ...result, rows, matchedCount: Math.min(result.matchedCount, rows.length), selectedCount: Math.max(result.selectedCount, rows.length) };
  }

  async transaction<K extends StoreName, R>(
    stores: K[],
    mode: 'readonly' | 'readwrite',
    fn: (tx: IStorageTransaction) => Promise<R>,
  ): Promise<R> {
    // Snapshot policy BEFORE opening the underlying transaction so serialized
    // single-connection stores (SQLite/libsql) never deadlock on re-entrant reads.
    const txPolicy = (await this.policy.snapshotForActor?.(this.actor)) ?? this.policy;
    return this.inner.transaction(stores, mode, (innerTx) => {
      const scopedTx: IStorageTransaction = {
        readonly: <S extends StoreName>(store: S) =>
          new ScopedStoreView(store, innerTx.readonly(store), false, this.actor, txPolicy),
        readwrite: <S extends StoreName>(store: S) =>
          new ScopedStoreView(store, innerTx.readwrite(store), true, this.actor, txPolicy),
      };
      return fn(scopedTx);
    });
  }

  async wipe(): Promise<void> {
    if (this.actor.actorId === DEFAULT_PRINCIPAL_ID) {
      await this.inner.wipe();
      return;
    }
    // Multi-user safety: wipe only deletes rows owned by actorId across mutable stores
    const storesToClear = USER_OWNED_STORES.filter(
      (s) => s !== 'block_revisions' && s !== 'note_revisions',
    );
    await this.transaction([...storesToClear, 'principal_meta'], 'readwrite', async (tx) => {
      for (const storeName of [...storesToClear, 'principal_meta' as const]) {
        await tx.readwrite(storeName).clear();
      }
    });
  }

  async close(): Promise<void> {
    await this.inner.close();
  }
}
