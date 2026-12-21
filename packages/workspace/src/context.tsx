import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  DEFAULT_PRINCIPAL_ID,
  actorPrincipalIds,
  resolveNoteOwnership,
  resolveRecordOwnerId,
  resolveResourceVisibility,
  type AccessCapability,
  type AccessGrant,
  type AccessTarget,
  type ActorContext,
  type IAccessPolicy,
  type Note,
  type PrincipalId,
  type ResolvedNoteOwnership,
  type ResourceVisibility,
} from '@bitcobblers/wod-wiki-core';
import type { IStorage } from '@bitcobblers/wod-wiki-storage';
import {
  QueryService,
  acceptAccessGrant,
  buildQueryServiceStoresFromStorage,
  createAccessGrant,
  listGrantsByGrantor,
  listGrantsForGrantee,
  revokeAccessGrant,
  setResourceVisibility,
} from '@bitcobblers/wod-wiki-engine';
import { notebookOfItem, notebookOriginOfItem } from '@bitcobblers/wod-wiki-wql';

export interface WorkspaceShareTarget {
  kind: 'notebook' | 'note';
  id: string;
  title?: string;
}

export interface WorkspaceContextValue {
  storage: IStorage;
  queryService: QueryService;
  actor: ActorContext;
  accessPolicy?: IAccessPolicy;
  navigate?: (to: string) => void;
  resolvePrincipalLabel: (principalId: PrincipalId) => string;
  onOpenShare?: (target: WorkspaceShareTarget) => void;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export interface WorkspaceProviderProps {
  storage: IStorage;
  actor?: ActorContext;
  accessPolicy?: IAccessPolicy;
  queryService?: QueryService;
  navigate?: (to: string) => void;
  resolvePrincipalLabel?: (principalId: PrincipalId) => string | undefined;
  onOpenShare?: (target: WorkspaceShareTarget) => void;
  children: React.ReactNode;
}

const DEFAULT_ACTOR: ActorContext = { actorId: DEFAULT_PRINCIPAL_ID, memberOf: [] };

export function WorkspaceProvider({
  storage,
  actor,
  accessPolicy,
  queryService,
  navigate,
  resolvePrincipalLabel,
  onOpenShare,
  children,
}: WorkspaceProviderProps): React.ReactElement {
  const effectiveActor = actor ?? DEFAULT_ACTOR;

  const effectiveQueryService = useMemo(
    () => queryService ?? new QueryService(buildQueryServiceStoresFromStorage(storage)),
    [queryService, storage],
  );

  const labelResolver = useCallback(
    (principalId: PrincipalId): string => resolvePrincipalLabel?.(principalId) ?? principalId,
    [resolvePrincipalLabel],
  );

  const value = useMemo<WorkspaceContextValue>(
    () => ({
      storage,
      queryService: effectiveQueryService,
      actor: effectiveActor,
      accessPolicy,
      navigate,
      resolvePrincipalLabel: labelResolver,
      onOpenShare,
    }),
    [storage, effectiveQueryService, effectiveActor, accessPolicy, navigate, labelResolver, onOpenShare],
  );

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useOptionalWorkspace(): WorkspaceContextValue | null {
  return useContext(WorkspaceContext);
}

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error('useWorkspace must be used within a <WorkspaceProvider>.');
  }
  return ctx;
}

export interface WorkspaceNoteItem {
  note: Note;
  ownerId: PrincipalId;
  visibility: ResourceVisibility;
  ownership: ResolvedNoteOwnership;
}

export interface UseWorkspaceNotesOptions {
  notebookId?: string;
  ownerId?: PrincipalId;
  visibility?: ResourceVisibility;
  search?: string;
}

export interface UseWorkspaceNotesResult {
  notes: WorkspaceNoteItem[];
  loading: boolean;
  error: Error | null;
  refresh: () => Promise<void>;
}

export function useWorkspaceNotes(options: UseWorkspaceNotesOptions = {}): UseWorkspaceNotesResult {
  const { storage, actor } = useWorkspace();
  const [notes, setNotes] = useState<WorkspaceNoteItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<Error | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const all = await storage.readonly('notes').getAll();
      const needle = options.search?.trim().toLowerCase();
      const filtered: WorkspaceNoteItem[] = [];
      for (const note of all) {
        if (options.notebookId) {
          const matchesNb =
            note.notebookId === options.notebookId ||
            note.notebookIds?.includes(options.notebookId) ||
            note.id === options.notebookId;
          if (!matchesNb) continue;
        }
        const ownerId = resolveRecordOwnerId(note);
        if (options.ownerId && ownerId !== options.ownerId) continue;
        const visibility = resolveResourceVisibility(note);
        if (options.visibility && visibility !== options.visibility) continue;
        if (needle) {
          const hay = `${note.title}\n${note.rawContent}`.toLowerCase();
          if (!hay.includes(needle)) continue;
        }
        const ownership = resolveNoteOwnership(
          note,
          notebookOriginOfItem(note),
          notebookOfItem(note),
          { actorId: actor.actorId },
        );
        filtered.push({ note, ownerId, visibility, ownership });
      }
      filtered.sort((a, b) => (b.note.date ?? b.note.createdAt) - (a.note.date ?? a.note.createdAt));
      setNotes(filtered);
    } catch (err) {
      setError(err instanceof Error ? err : new Error(String(err)));
    } finally {
      setLoading(false);
    }
  }, [storage, actor.actorId, options.notebookId, options.ownerId, options.visibility, options.search]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { notes, loading, error, refresh };
}

export interface GrantActionInput {
  granteeId: PrincipalId;
  target: AccessTarget;
  capabilities: AccessCapability[];
  relationKind?: string;
  expiresAt?: number;
}

export interface UseWorkspaceAccessGrantsResult {
  grantedByMe: AccessGrant[];
  grantedToMe: AccessGrant[];
  loading: boolean;
  error: Error | null;
  grant: (input: GrantActionInput) => Promise<AccessGrant>;
  accept: (grantId: string) => Promise<AccessGrant>;
  revoke: (grantId: string) => Promise<AccessGrant>;
  setVisibility: (store: 'notes' | 'sessions', id: string, visibility: ResourceVisibility) => Promise<void>;
  refresh: () => Promise<void>;
}

export function useWorkspaceAccessGrants(): UseWorkspaceAccessGrantsResult {
  const { storage, actor } = useWorkspace();
  const [grantedByMe, setGrantedByMe] = useState<AccessGrant[]>([]);
  const [grantedToMe, setGrantedToMe] = useState<AccessGrant[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<Error | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [byMe, toMe] = await Promise.all([
        listGrantsByGrantor(storage, actor.actorId),
        listGrantsForGrantee(storage, actorPrincipalIds(actor)),
      ]);
      setGrantedByMe(byMe);
      setGrantedToMe(toMe);
    } catch (err) {
      setError(err instanceof Error ? err : new Error(String(err)));
    } finally {
      setLoading(false);
    }
  }, [storage, actor]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const grant = useCallback(
    async (input: GrantActionInput) => {
      const created = await createAccessGrant(storage, {
        grantorId: actor.actorId,
        granteeId: input.granteeId,
        target: input.target,
        capabilities: input.capabilities,
        relationKind: input.relationKind,
        expiresAt: input.expiresAt,
      });
      await refresh();
      return created;
    },
    [storage, actor.actorId, refresh],
  );

  const accept = useCallback(
    async (grantId: string) => {
      const updated = await acceptAccessGrant(storage, grantId);
      await refresh();
      return updated;
    },
    [storage, refresh],
  );

  const revoke = useCallback(
    async (grantId: string) => {
      const updated = await revokeAccessGrant(storage, grantId);
      await refresh();
      return updated;
    },
    [storage, refresh],
  );

  const setVisibility = useCallback(
    async (store: 'notes' | 'sessions', id: string, visibility: ResourceVisibility) => {
      await setResourceVisibility(storage, { store, id, visibility });
    },
    [storage],
  );

  return { grantedByMe, grantedToMe, loading, error, grant, accept, revoke, setVisibility, refresh };
}

export interface WorkspaceVisibilityBadgeProps {
  visibility: ResourceVisibility;
  className?: string;
}

const VISIBILITY_STYLES: Record<ResourceVisibility, { label: string; classes: string }> = {
  private: { label: 'Private', classes: 'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300' },
  shared: { label: 'Shared', classes: 'bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-200' },
  public: { label: 'Public', classes: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200' },
};

export function WorkspaceVisibilityBadge({
  visibility,
  className = '',
}: WorkspaceVisibilityBadgeProps): React.ReactElement {
  const meta = VISIBILITY_STYLES[visibility];
  return (
    <span
      data-visibility={visibility}
      className={`ww-workspace-badge ${meta.classes} ${className}`.trim()}
    >
      {meta.label}
    </span>
  );
}

export interface AccessGrantListProps {
  grants: readonly AccessGrant[];
  direction: 'outgoing' | 'incoming';
  onAccept?: (grantId: string) => void;
  onRevoke?: (grantId: string) => void;
  emptyLabel?: string;
}

function describeGrantTarget(target: AccessTarget): string {
  if (target.kind === 'notebook') return `Notebook ${target.notebookId}`;
  if (target.kind === 'note') return `Note ${target.noteId}`;
  return `Principal data (${target.subjectId})`;
}

export function AccessGrantList({
  grants,
  direction,
  onAccept,
  onRevoke,
  emptyLabel = 'No access grants.',
}: AccessGrantListProps): React.ReactElement {
  const { resolvePrincipalLabel } = useWorkspace();

  if (grants.length === 0) {
    return <p className="text-sm text-zinc-500">{emptyLabel}</p>;
  }

  return (
    <ul className="divide-y divide-zinc-200 dark:divide-zinc-800" role="list">
      {grants.map((grant) => {
        const peerId = direction === 'outgoing' ? grant.granteeId : grant.grantorId;
        return (
          <li key={grant.id} className="flex items-center justify-between gap-3 py-2.5">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-medium text-sm truncate">
                  {resolvePrincipalLabel(peerId)}
                </span>
                <span className="text-xs px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300">
                  {grant.status}
                </span>
              </div>
              <div className="text-xs text-zinc-500 truncate">
                {describeGrantTarget(grant.target)} · {grant.capabilities.join(', ')}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {direction === 'incoming' && grant.status === 'pending' && onAccept && (
                <button
                  type="button"
                  onClick={() => onAccept(grant.id)}
                  className="rounded-md bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-700"
                >
                  Accept
                </button>
              )}
              {grant.status !== 'revoked' && onRevoke && (
                <button
                  type="button"
                  onClick={() => onRevoke(grant.id)}
                  className="rounded-md border border-zinc-300 dark:border-zinc-700 px-2.5 py-1 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                >
                  Revoke
                </button>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
