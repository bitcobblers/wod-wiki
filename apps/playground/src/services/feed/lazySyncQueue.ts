/**
 * lazySyncQueue — persistent offline queue for deferred lazy Note body downloads.
 *
 * Stores deduplicated `{ noteId, feedId?, notebookSlug?, version?, queuedAt }`
 * requests in `meta['feed:lazy-sync-queue']`, drains them through
 * `resolveRemoteWorkout` when connectivity is available, and installs an
 * idempotent `window` `'online'` listener so queued requests fulfill
 * automatically upon reconnect.
 */
import type { IStorage } from '@/services/storage/IStorage';
import { storageService } from '@/services/storage';
import {
  resolveRemoteWorkout,
  type RemoteWorkoutLocator,
  type ResolveRemoteWorkoutOptions,
  type ResolvedRemoteWorkout,
} from './feedCatalog';

export const LAZY_SYNC_QUEUE_META_KEY = 'feed:lazy-sync-queue';

export interface LazyBodySyncEntry {
  noteId: string;
  feedId?: string;
  notebookSlug?: string;
  version?: number;
  queuedAt: number;
}

export type EnqueueLazyBodySyncInput = Omit<LazyBodySyncEntry, 'queuedAt'> & {
  queuedAt?: number;
};

interface LazySyncQueueMetaRecord {
  key: string;
  entries: LazyBodySyncEntry[];
  updatedAt: number;
}

export interface LazySyncQueueStorageOptions {
  storage?: IStorage;
}

export interface DrainLazyBodySyncQueueOptions extends LazySyncQueueStorageOptions {
  resolveRemote?: (
    locatorOrNoteId: string | RemoteWorkoutLocator,
    options?: ResolveRemoteWorkoutOptions,
  ) => Promise<ResolvedRemoteWorkout | undefined>;
  fetchImpl?: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
  isOnline?: () => boolean;
  now?: () => number;
  onHydrated?: (entry: LazyBodySyncEntry, resolved: ResolvedRemoteWorkout) => void;
}

export interface DrainLazyBodySyncQueueResult {
  attempted: number;
  fulfilled: string[];
  failed: string[];
  remaining: LazyBodySyncEntry[];
  skippedOffline: boolean;
}

function resolveQueueStorage(explicit?: IStorage): IStorage {
  return explicit ?? storageService.storage;
}

function defaultIsOnline(): boolean {
  if (typeof navigator !== 'undefined' && 'onLine' in navigator) {
    return navigator.onLine !== false;
  }
  return true;
}

function normalizeEntry(raw: unknown): LazyBodySyncEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Record<string, unknown>;
  const noteId = typeof candidate.noteId === 'string' ? candidate.noteId.trim() : '';
  if (!noteId) return null;
  const feedId =
    typeof candidate.feedId === 'string' && candidate.feedId.trim()
      ? candidate.feedId.trim()
      : undefined;
  const notebookSlug =
    typeof candidate.notebookSlug === 'string' && candidate.notebookSlug.trim()
      ? candidate.notebookSlug.trim()
      : undefined;
  const version =
    typeof candidate.version === 'number' && Number.isFinite(candidate.version)
      ? candidate.version
      : undefined;
  const queuedAt =
    typeof candidate.queuedAt === 'number' && Number.isFinite(candidate.queuedAt)
      ? candidate.queuedAt
      : 0;
  return {
    noteId,
    ...(feedId ? { feedId } : {}),
    ...(notebookSlug ? { notebookSlug } : {}),
    ...(version !== undefined ? { version } : {}),
    queuedAt,
  };
}

function readEntriesFromMeta(raw: unknown): LazyBodySyncEntry[] {
  if (!raw || typeof raw !== 'object') return [];
  const rec = raw as { entries?: unknown };
  if (!Array.isArray(rec.entries)) return [];
  const byId = new Map<string, LazyBodySyncEntry>();
  for (const item of rec.entries) {
    const normalized = normalizeEntry(item);
    if (!normalized) continue;
    byId.set(normalized.noteId, normalized);
  }
  return [...byId.values()];
}

export async function listQueuedLazyBodySyncs(
  opts?: LazySyncQueueStorageOptions,
): Promise<LazyBodySyncEntry[]> {
  const db = resolveQueueStorage(opts?.storage);
  try {
    const raw = await db.readonly('meta').get(LAZY_SYNC_QUEUE_META_KEY);
    return readEntriesFromMeta(raw);
  } catch {
    return [];
  }
}

export async function enqueueLazyBodySync(
  entry: EnqueueLazyBodySyncInput,
  opts?: LazySyncQueueStorageOptions,
): Promise<LazyBodySyncEntry[]> {
  const db = resolveQueueStorage(opts?.storage);
  const noteId = entry.noteId.trim();
  if (!noteId) {
    return listQueuedLazyBodySyncs({ storage: db });
  }
  const now = Date.now();
  const cleanFeedId = entry.feedId?.trim() || undefined;
  const cleanSlug = entry.notebookSlug?.trim() || undefined;
  const cleanVersion =
    typeof entry.version === 'number' && Number.isFinite(entry.version)
      ? entry.version
      : undefined;

  return db.transaction(['meta'], 'readwrite', async (tx) => {
    const metaStore = tx.readwrite('meta');
    const existingRaw = await metaStore.get(LAZY_SYNC_QUEUE_META_KEY).catch(() => undefined);
    const current = readEntriesFromMeta(existingRaw);
    const existingIdx = current.findIndex((item) => item.noteId === noteId);

    const nextEntries = [...current];
    if (existingIdx >= 0) {
      const prev = nextEntries[existingIdx]!;
      const mergedFeedId = cleanFeedId ?? prev.feedId;
      const mergedSlug = cleanSlug ?? prev.notebookSlug;
      const mergedVersion = cleanVersion ?? prev.version;
      nextEntries[existingIdx] = {
        noteId,
        ...(mergedFeedId ? { feedId: mergedFeedId } : {}),
        ...(mergedSlug ? { notebookSlug: mergedSlug } : {}),
        ...(mergedVersion !== undefined ? { version: mergedVersion } : {}),
        queuedAt:
          typeof entry.queuedAt === 'number' && Number.isFinite(entry.queuedAt)
            ? entry.queuedAt
            : prev.queuedAt || now,
      };
    } else {
      nextEntries.push({
        noteId,
        ...(cleanFeedId ? { feedId: cleanFeedId } : {}),
        ...(cleanSlug ? { notebookSlug: cleanSlug } : {}),
        ...(cleanVersion !== undefined ? { version: cleanVersion } : {}),
        queuedAt:
          typeof entry.queuedAt === 'number' && Number.isFinite(entry.queuedAt)
            ? entry.queuedAt
            : now,
      });
    }

    const record: LazySyncQueueMetaRecord = {
      key: LAZY_SYNC_QUEUE_META_KEY,
      entries: nextEntries,
      updatedAt: now,
    };
    await metaStore.put(record);
    return nextEntries;
  });
}

export async function removeQueuedLazyBodySync(
  noteId: string,
  opts?: LazySyncQueueStorageOptions,
): Promise<LazyBodySyncEntry[]> {
  const db = resolveQueueStorage(opts?.storage);
  const cleanId = noteId.trim();
  if (!cleanId) {
    return listQueuedLazyBodySyncs({ storage: db });
  }
  return db.transaction(['meta'], 'readwrite', async (tx) => {
    const metaStore = tx.readwrite('meta');
    const existingRaw = await metaStore.get(LAZY_SYNC_QUEUE_META_KEY).catch(() => undefined);
    const current = readEntriesFromMeta(existingRaw);
    const nextEntries = current.filter((item) => item.noteId !== cleanId);
    if (nextEntries.length !== current.length) {
      const record: LazySyncQueueMetaRecord = {
        key: LAZY_SYNC_QUEUE_META_KEY,
        entries: nextEntries,
        updatedAt: Date.now(),
      };
      await metaStore.put(record);
    }
    return nextEntries;
  });
}

const inFlightDrains = new WeakMap<IStorage, Promise<DrainLazyBodySyncQueueResult>>();

async function executeDrain(
  db: IStorage,
  opts: DrainLazyBodySyncQueueOptions,
): Promise<DrainLazyBodySyncQueueResult> {
  const isOnline = opts.isOnline ?? defaultIsOnline;
  if (!isOnline()) {
    const remaining = await listQueuedLazyBodySyncs({ storage: db });
    return {
      attempted: 0,
      fulfilled: [],
      failed: [],
      remaining,
      skippedOffline: true,
    };
  }

  const queued = await listQueuedLazyBodySyncs({ storage: db });
  if (queued.length === 0) {
    return {
      attempted: 0,
      fulfilled: [],
      failed: [],
      remaining: [],
      skippedOffline: false,
    };
  }

  const resolver = opts.resolveRemote ?? resolveRemoteWorkout;
  const fulfilled: string[] = [];
  const failed: string[] = [];
  const fulfilledQueuedAt = new Map<string, number>();

  for (const entry of queued) {
    if (!isOnline()) {
      failed.push(entry.noteId);
      continue;
    }
    try {
      const locator: RemoteWorkoutLocator = {
        noteId: entry.noteId,
        ...(entry.feedId ? { feedId: entry.feedId } : {}),
        ...(entry.notebookSlug ? { notebookSlug: entry.notebookSlug } : {}),
        ...(entry.version !== undefined ? { version: entry.version } : {}),
      };
      const resolved = await resolver(locator, {
        storage: db,
        ...(opts.fetchImpl ? { fetchImpl: opts.fetchImpl } : {}),
      });
      if (resolved) {
        fulfilled.push(entry.noteId);
        fulfilledQueuedAt.set(entry.noteId, entry.queuedAt);
        opts.onHydrated?.(entry, resolved);
      } else {
        failed.push(entry.noteId);
      }
    } catch {
      failed.push(entry.noteId);
    }
  }

  let remaining = queued;
  if (fulfilled.length > 0) {
    const now = (opts.now ?? Date.now)();
    remaining = await db.transaction(['meta'], 'readwrite', async (tx) => {
      const metaStore = tx.readwrite('meta');
      const latestRaw = await metaStore.get(LAZY_SYNC_QUEUE_META_KEY).catch(() => undefined);
      const latest = readEntriesFromMeta(latestRaw);
      const nextEntries = latest.filter((item) => {
        const fulfilledAt = fulfilledQueuedAt.get(item.noteId);
        if (fulfilledAt === undefined) return true;
        // Keep items re-enqueued after this drain snapshot started.
        return item.queuedAt > fulfilledAt;
      });
      const record: LazySyncQueueMetaRecord = {
        key: LAZY_SYNC_QUEUE_META_KEY,
        entries: nextEntries,
        updatedAt: now,
      };
      await metaStore.put(record);
      return nextEntries;
    });
  }

  return {
    attempted: queued.length,
    fulfilled,
    failed,
    remaining,
    skippedOffline: false,
  };
}

export async function drainLazyBodySyncQueue(
  opts: DrainLazyBodySyncQueueOptions = {},
): Promise<DrainLazyBodySyncQueueResult> {
  const db = resolveQueueStorage(opts.storage);
  const active = inFlightDrains.get(db);
  if (active) {
    return active;
  }
  const promise = executeDrain(db, opts).finally(() => {
    if (inFlightDrains.get(db) === promise) {
      inFlightDrains.delete(db);
    }
  });
  inFlightDrains.set(db, promise);
  return promise;
}

let installedOnlineHandler: (() => void) | null = null;
let installedOnlineOptions: DrainLazyBodySyncQueueOptions | undefined;
let installedUninstall: (() => void) | null = null;

export function installOnlineLazySyncDrain(
  opts?: DrainLazyBodySyncQueueOptions,
): () => void {
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
    return () => {};
  }
  if (opts !== undefined) {
    installedOnlineOptions = opts;
  }
  if (installedOnlineHandler && installedUninstall) {
    return installedUninstall;
  }
  installedOnlineHandler = () => {
    void drainLazyBodySyncQueue(installedOnlineOptions).catch(() => undefined);
  };
  window.addEventListener('online', installedOnlineHandler);
  installedUninstall = () => {
    if (
      installedOnlineHandler &&
      typeof window !== 'undefined' &&
      typeof window.removeEventListener === 'function'
    ) {
      window.removeEventListener('online', installedOnlineHandler);
    }
    installedOnlineHandler = null;
    installedOnlineOptions = undefined;
    installedUninstall = null;
  };
  return installedUninstall;
}

export function resetLazySyncQueueForTest(): void {
  installedUninstall?.();
  installedOnlineOptions = undefined;
}
