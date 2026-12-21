import {
  DEFAULT_PRINCIPAL_ID,
  SYSTEM_PRINCIPAL_ID,
  actorPrincipalIds,
  isAccessGrantActive,
  type AccessCapability,
  type AccessGrant,
  type AccessResourceRef,
  type ActorContext,
  type IAccessPolicy,
  type PrincipalId,
  type ReadAccessScope,
} from '@bitcobblers/wod-wiki-core';
import type { IStorage } from '../contract';

/**
 * Single-user local-first access policy (`actorId === 'default'`).
 * Allows all local operations with zero overhead, preserving legacy
 * IndexedDB and unauthenticated local `wod server` behavior.
 */
export class SingleUserAccessPolicy implements IAccessPolicy {
  async can(
    actor: ActorContext,
    _capability: AccessCapability,
    resource: AccessResourceRef,
  ): Promise<boolean> {
    if (actor.actorId === DEFAULT_PRINCIPAL_ID) return true;
    return !resource.ownerId || resource.ownerId === actor.actorId;
  }

  async resolveReadScope(actor: ActorContext, _store: string): Promise<ReadAccessScope> {
    return {
      fullOwnerIds: new Set<PrincipalId>([
        actor.actorId,
        DEFAULT_PRINCIPAL_ID,
        SYSTEM_PRINCIPAL_ID,
        ...(actor.memberOf ?? []),
      ]),
      readableNotebookIds: new Set<string>(),
      readableNoteIds: new Set<string>(),
      delegatedDataGrants: [],
      includePublic: true,
    };
  }

  async snapshotForActor(_actor: ActorContext): Promise<IAccessPolicy> {
    return this;
  }
}

function grantMatchesResource(
  grant: AccessGrant,
  capability: AccessCapability,
  resource: AccessResourceRef,
): boolean {
  if (!grant.capabilities.includes(capability)) return false;

  if (grant.target.kind === 'notebook') {
    if (resource.id && resource.id === grant.target.notebookId) return true;
    if (resource.notebookId && resource.notebookId === grant.target.notebookId) return true;
    if (resource.notebookIds?.includes(grant.target.notebookId)) return true;
    return false;
  }

  if (grant.target.kind === 'note') {
    return Boolean(resource.id && resource.id === grant.target.noteId);
  }

  if (grant.target.kind === 'principal-data') {
    const subject = resource.subjectId ?? resource.ownerId;
    if (!subject || subject !== grant.target.subjectId) return false;
    const scope = grant.target.scope;
    if (!scope) return true;

    if (scope.fromDate && resource.civilDate && resource.civilDate < scope.fromDate) return false;
    if (scope.toDate && resource.civilDate && resource.civilDate > scope.toDate) return false;

    if (scope.noteKinds?.length && resource.store === 'notes' && resource.kind) {
      if (!scope.noteKinds.includes(resource.kind)) return false;
    }

    if (scope.notebookIds?.length) {
      const resourceNbs = [
        ...(resource.notebookId ? [resource.notebookId] : []),
        ...(resource.notebookIds ?? []),
      ];
      if (resourceNbs.length > 0 && !resourceNbs.some((nb) => scope.notebookIds!.includes(nb))) {
        return false;
      }
    }

    return true;
  }

  return false;
}

/**
 * Default multi-user access policy backed by the `access_grants` store in `IStorage`.
 * Evaluates ownership (`actorId` + `memberOf`), active non-expired grants, and
 * public visibility cleanly without hardcoding downstream domain roles.
 */
export class GrantBasedAccessPolicy implements IAccessPolicy {
  constructor(
    private readonly storage: IStorage,
    private readonly now: () => number = () => Date.now(),
  ) {}

  private async listActiveGrantsForActor(actor: ActorContext): Promise<AccessGrant[]> {
    const principalIds = actorPrincipalIds(actor);
    const store = this.storage.readonly('access_grants');
    let all: AccessGrant[];
    try {
      const batches = await store.getAllFromIndexMany('by-grantee', [...principalIds]);
      all = batches.flat();
    } catch {
      const rows = await store.getAll().catch(() => [] as AccessGrant[]);
      const set = new Set(principalIds);
      all = rows.filter((g) => set.has(g.granteeId));
    }
    const ts = this.now();
    const deduped = new Map<string, AccessGrant>();
    for (const grant of all) {
      if (isAccessGrantActive(grant, ts)) {
        deduped.set(grant.id, grant);
      }
    }
    return [...deduped.values()];
  }

  async snapshotForActor(actor: ActorContext): Promise<IAccessPolicy> {
    const activeGrants = await this.listActiveGrantsForActor(actor);
    return new StaticGrantsAccessPolicy(activeGrants);
  }

  async can(
    actor: ActorContext,
    capability: AccessCapability,
    resource: AccessResourceRef,
  ): Promise<boolean> {
    return evaluateCanWithGrants(actor, capability, resource, () => this.listActiveGrantsForActor(actor));
  }

  async resolveReadScope(actor: ActorContext, store: string): Promise<ReadAccessScope> {
    const activeGrants = await this.listActiveGrantsForActor(actor);
    return buildReadScopeFromGrants(actor, store, activeGrants);
  }
}

async function evaluateCanWithGrants(
  actor: ActorContext,
  capability: AccessCapability,
  resource: AccessResourceRef,
  getActiveGrants: () => Promise<AccessGrant[]> | AccessGrant[],
): Promise<boolean> {
  const principals = new Set(actorPrincipalIds(actor));

  // Owner always has full authority over their own records (and group members
  // acting on a group-owned resource rely on explicit grants unless direct owner).
  if (resource.ownerId && resource.ownerId === actor.actorId) return true;
  if (!resource.ownerId && resource.store !== 'access_grants') return true;

  // Public read access for published notes/notebooks
  if (
    resource.visibility === 'public' &&
    (capability === 'note:read' || capability === 'notebook:read' || capability === 'notebook:subscribe' || capability === 'note:fork')
  ) {
    return true;
  }

  // System bundled content is readable/forkable by everyone, never writable
  if (
    resource.ownerId === SYSTEM_PRINCIPAL_ID &&
    (capability === 'note:read' || capability === 'notebook:read' || capability === 'note:fork')
  ) {
    return true;
  }

  // AccessGrant mutations: grantor may create/revoke; grantee may accept/revoke
  if (resource.store === 'access_grants') {
    return Boolean(resource.ownerId && principals.has(resource.ownerId));
  }

  const activeGrants = await getActiveGrants();
  return activeGrants.some((grant) => grantMatchesResource(grant, capability, resource));
}

function buildReadScopeFromGrants(
  actor: ActorContext,
  store: string,
  activeGrants: readonly AccessGrant[],
): ReadAccessScope {
  const fullOwnerIds = new Set<PrincipalId>([actor.actorId, SYSTEM_PRINCIPAL_ID]);
  const readableNotebookIds = new Set<string>();
  const readableNoteIds = new Set<string>();
  const delegatedDataGrants: AccessGrant[] = [];

  for (const grant of activeGrants) {
    if (grant.target.kind === 'notebook') {
      if (
        grant.capabilities.includes('notebook:read') ||
        grant.capabilities.includes('notebook:write') ||
        grant.capabilities.includes('notebook:subscribe') ||
        grant.capabilities.includes('note:read')
      ) {
        readableNotebookIds.add(grant.target.notebookId);
      }
    } else if (grant.target.kind === 'note') {
      if (grant.capabilities.includes('note:read') || grant.capabilities.includes('note:write')) {
        readableNoteIds.add(grant.target.noteId);
      }
    } else if (grant.target.kind === 'principal-data') {
      delegatedDataGrants.push(grant);
    }
  }

  const includePublic =
    store === 'notes' ||
    store === 'block_index' ||
    store === 'block_efforts' ||
    store === 'block_equipment' ||
    store === 'block_revisions' ||
    store === 'note_revisions' ||
    store === 'notebook_links' ||
    store === 'property_overrides' ||
    store === 'sessions' ||
    store === 'events';

  return {
    fullOwnerIds,
    readableNotebookIds,
    readableNoteIds,
    delegatedDataGrants,
    includePublic,
  };
}

class StaticGrantsAccessPolicy implements IAccessPolicy {
  constructor(private readonly activeGrants: readonly AccessGrant[]) {}

  async can(
    actor: ActorContext,
    capability: AccessCapability,
    resource: AccessResourceRef,
  ): Promise<boolean> {
    return evaluateCanWithGrants(actor, capability, resource, () => [...this.activeGrants]);
  }

  async resolveReadScope(actor: ActorContext, store: string): Promise<ReadAccessScope> {
    return buildReadScopeFromGrants(actor, store, this.activeGrants);
  }

  async snapshotForActor(_actor: ActorContext): Promise<IAccessPolicy> {
    return this;
  }
}
