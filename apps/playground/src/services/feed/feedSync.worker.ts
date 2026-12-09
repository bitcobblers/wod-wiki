/**
 * feedSync.worker — off-main-thread seed sync & priority-scheduled lazy hydration.
 *
 * Schedules sync work across 4 priority lanes:
 *   P0: Interactive lazy Note body hydration (`p0-hydrate`)
 *   P1: Visible / targeted notebook indexes & overrides
 *   P2: Background delta & sharded page updates
 *   P3: Idle background offline-full chunk imports
 *
 * The worker owns ONLY the feedSyncCore / headless engine path (no localStorage,
 * no app caches — the core module's hard boundary). It opens its own
 * IndexedDBStorage against the same database the tab uses; the driver on
 * the main thread owns every side effect (activity, content caches,
 * registries, catalog-update snapshot, check timestamps).
 */
import { IndexedDBStorage } from '@bitcobblers/wod-wiki-storage/idb';
import {
  HttpFeedTree,
  materializeCachedRemoteRecord,
  previewRemoteRecord,
  type FeedOfflinePolicy,
  type SeedRecordRef,
} from '@bitcobblers/wod-wiki-engine';
import type { SeedPrecedenceTier } from '@/types/seed';
import type { FeedImportProgress } from './FeedImporter';
import { HttpFeedSource } from './HttpFeedSource';
import { IndexedDBFeedImportStorage, type FeedImportStorage } from './FeedImportStorage';
import {
  runSourceSyncCore,
  safeSyncErrorMessage,
  type FeedSyncOutcome,
  type SourceSyncCoreResult,
} from './feedSyncCore';

export type SyncPriorityLane = 'P0' | 'P1' | 'P2' | 'P3';

export const PRIORITY_LANE_ORDER: readonly SyncPriorityLane[] = ['P0', 'P1', 'P2', 'P3'];

export const PRIORITY_RANK: Record<SyncPriorityLane, number> = {
  P0: 0,
  P1: 1,
  P2: 2,
  P3: 3,
};

export interface WorkerSourceSpec {
  id: string;
  label: string;
  url: string;
  /** Precedence tier stamped on the checkpoint (built-in corpus vs user library). */
  tier?: SeedPrecedenceTier;
  embeddedVersion: number;
  autoSyncOn: boolean;
  notebookIds?: string[];
  granularRecords?: boolean;
  offlinePolicy?: FeedOfflinePolicy;
  offlineNotebookIds?: string[] | null;
  priority?: SyncPriorityLane;
}

export interface RunMessage {
  type: 'run';
  requestId?: string;
  priority?: SyncPriorityLane;
  dbName: string;
  userId: string | null;
  owner: string;
  force?: boolean;
  probeManifests?: boolean;
  background: boolean;
  sources: WorkerSourceSpec[];
}

export interface P0HydrateMessage {
  type: 'p0-hydrate';
  requestId: string;
  priority?: SyncPriorityLane;
  dbName: string;
  userId: string | null;
  noteId: string;
  feedId: string;
  feedUrl: string;
  notebookSlug?: string;
  record?: SeedRecordRef;
  recordPath?: string;
  rawUrl?: string;
  path?: string;
  version?: number;
  title?: string;
  date?: number;
}

export type FeedMainToWorker = RunMessage | P0HydrateMessage;

export type FeedWorkerToMain =
  | { type: 'checking'; sourceId: string; requestId?: string }
  | { type: 'progress'; sourceId: string; progress: FeedImportProgress; requestId?: string }
  | { type: 'first-paint'; sourceId: string; requestId?: string }
  | { type: 'source-result'; sourceId: string; result: SourceSyncCoreResult; requestId?: string }
  | { type: 'done'; outcomes: FeedSyncOutcome[]; requestId?: string }
  | { type: 'p0-hydrated'; requestId: string; noteId: string; ok: boolean; error?: string };

export interface ScheduledSyncTask<T = unknown> {
  id: string;
  lane: SyncPriorityLane;
  label?: string;
  run: () => Promise<T>;
}

interface QueuedTaskEntry<T = unknown> {
  task: ScheduledSyncTask<T>;
  resolve: (value: T) => void;
  reject: (err: unknown) => void;
}

/**
 * Strict 4-lane priority FIFO scheduler (`P0 > P1 > P2 > P3`).
 * Executes one task at a time and re-evaluates the highest non-empty lane
 * after every task completes, so a newly arrived `P0` task preempts queued
 * `P1`/`P2`/`P3` work immediately after the current step yields.
 */
export class PriorityLaneScheduler {
  private readonly queues: Record<SyncPriorityLane, QueuedTaskEntry[]> = {
    P0: [],
    P1: [],
    P2: [],
    P3: [],
  };
  private running = false;
  private idleWaiters: Array<() => void> = [];

  enqueue<T>(task: ScheduledSyncTask<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.queues[task.lane].push({
        task,
        resolve: resolve as (value: unknown) => void,
        reject,
      });
      this.startPump();
    });
  }

  enqueueMany<T>(tasks: ReadonlyArray<ScheduledSyncTask<T>>): Promise<T[]> {
    const promises = tasks.map(
      (task) =>
        new Promise<T>((resolve, reject) => {
          this.queues[task.lane].push({
            task,
            resolve: resolve as (value: unknown) => void,
            reject,
          });
        }),
    );
    this.startPump();
    return Promise.all(promises);
  }

  pendingCount(): number {
    return (
      this.queues.P0.length +
      this.queues.P1.length +
      this.queues.P2.length +
      this.queues.P3.length
    );
  }

  pendingByLane(): Record<SyncPriorityLane, number> {
    return {
      P0: this.queues.P0.length,
      P1: this.queues.P1.length,
      P2: this.queues.P2.length,
      P3: this.queues.P3.length,
    };
  }

  isRunning(): boolean {
    return this.running;
  }

  onIdle(): Promise<void> {
    if (!this.running && this.pendingCount() === 0) {
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      this.idleWaiters.push(resolve);
    });
  }

  private dequeueNext(): QueuedTaskEntry | undefined {
    for (const lane of PRIORITY_LANE_ORDER) {
      const next = this.queues[lane].shift();
      if (next) return next;
    }
    return undefined;
  }

  private startPump(): void {
    if (this.running) return;
    this.running = true;
    void this.pump();
  }

  private async pump(): Promise<void> {
    try {
      while (true) {
        const entry = this.dequeueNext();
        if (!entry) break;
        try {
          const value = await entry.task.run();
          entry.resolve(value);
        } catch (err) {
          entry.reject(err);
        }
      }
    } finally {
      this.running = false;
      if (this.pendingCount() > 0) {
        this.startPump();
      } else {
        const waiters = this.idleWaiters.splice(0);
        for (const notify of waiters) notify();
      }
    }
  }
}

export function resolveSourcePriority(
  spec: Pick<WorkerSourceSpec, 'id' | 'priority' | 'offlinePolicy'>,
  options: { background: boolean; defaultPriority?: SyncPriorityLane },
): SyncPriorityLane {
  if (spec.priority) return spec.priority;
  if (options.defaultPriority) return options.defaultPriority;
  if (spec.id === 'core') return options.background ? 'P2' : 'P1';
  if (options.background) {
    return spec.offlinePolicy === 'offline-full' ? 'P3' : 'P2';
  }
  return spec.offlinePolicy === 'offline-full' ? 'P2' : 'P1';
}

export interface FeedWorkerDeps {
  runSourceSync?: typeof runSourceSyncCore;
  openStorage?: (dbName: string, userId: string | null) => IndexedDBFeedImportStorage;
  hydrateRecord?: (
    storage: IndexedDBFeedImportStorage,
    msg: P0HydrateMessage,
  ) => Promise<void>;
  scheduler?: PriorityLaneScheduler;
}

async function defaultHydrateRecord(
  storage: IndexedDBFeedImportStorage,
  msg: P0HydrateMessage,
): Promise<void> {
  const targetVersion = msg.version ?? 1;
  const record: SeedRecordRef = msg.record ?? {
    uuid: msg.noteId,
    path:
      msg.path ??
      msg.recordPath ??
      msg.rawUrl ??
      `markdown/notebooks/${msg.notebookSlug ?? 'workouts'}/${msg.noteId}.md`,
    recordPath: msg.recordPath ?? `records/${msg.noteId}@v${targetVersion}.json`,
    ...(msg.rawUrl ? { rawUrl: msg.rawUrl } : {}),
    commit: '',
    version: targetVersion,
    sha256: '',
    ...(msg.title ? { title: msg.title } : {}),
    ...(msg.date !== undefined ? { date: msg.date } : {}),
  };
  const tree = new HttpFeedTree(msg.feedUrl);
  const seedRow = await previewRemoteRecord(tree, record);
  const hydratedVersion = seedRow.version ?? record.version ?? 1;
  await materializeCachedRemoteRecord(storage.storageInstance, {
    feedId: msg.feedId,
    ...(msg.notebookSlug ? { notebookSlug: msg.notebookSlug } : {}),
    record: { ...record, version: hydratedVersion },
    seedRow,
    retention: 'cached',
    upstreamStatus: 'live',
  });
}

function defaultOpenStorage(dbName: string, userId: string | null): IndexedDBFeedImportStorage {
  return new IndexedDBFeedImportStorage(
    new IndexedDBStorage({
      dbName,
      // Identity is snapshotted on the main thread at kickoff; rows written
      // here carry the same stamp a main-thread sync would write.
      ...(userId ? { getUserId: (): string => userId } : {}),
    }),
  );
}

export function createFeedWorkerMessageHandler(
  postMessage: (message: FeedWorkerToMain) => void,
  deps: FeedWorkerDeps = {},
): (event: MessageEvent<FeedMainToWorker>) => void {
  const scheduler = deps.scheduler ?? new PriorityLaneScheduler();
  const runSync = deps.runSourceSync ?? runSourceSyncCore;
  const openStorage = deps.openStorage ?? defaultOpenStorage;
  const hydrateRecord = deps.hydrateRecord ?? defaultHydrateRecord;

  const storagePool = new Map<string, IndexedDBFeedImportStorage>();
  let activeRequests = 0;

  const acquireStorage = (dbName: string, userId: string | null): IndexedDBFeedImportStorage => {
    const key = `${dbName}::${userId ?? ''}`;
    let existing = storagePool.get(key);
    if (!existing) {
      existing = openStorage(dbName, userId);
      storagePool.set(key, existing);
    }
    return existing;
  };

  const releaseAllStoragesIfIdle = async (): Promise<void> => {
    if (activeRequests > 0 || scheduler.pendingCount() > 0) return;
    const handles = [...storagePool.values()];
    storagePool.clear();
    await Promise.all(
      handles.map((s) => s.storageInstance?.close?.().catch(() => undefined) ?? Promise.resolve()),
    );
  };

  return (event: MessageEvent<FeedMainToWorker>): void => {
    const data = event.data;
    if (!data) return;

    if (data.type === 'p0-hydrate') {
      activeRequests += 1;
      const lane = data.priority ?? 'P0';
      void scheduler
        .enqueue({
          id: `p0:${data.requestId}:${data.noteId}`,
          lane,
          label: data.noteId,
          run: async () => {
            const storage = acquireStorage(data.dbName, data.userId);
            await hydrateRecord(storage, data);
          },
        })
        .then(
          async () => {
            activeRequests = Math.max(0, activeRequests - 1);
            await releaseAllStoragesIfIdle();
            postMessage({
              type: 'p0-hydrated',
              requestId: data.requestId,
              noteId: data.noteId,
              ok: true,
            });
          },
          async (err) => {
            activeRequests = Math.max(0, activeRequests - 1);
            await releaseAllStoragesIfIdle();
            postMessage({
              type: 'p0-hydrated',
              requestId: data.requestId,
              noteId: data.noteId,
              ok: false,
              error: safeSyncErrorMessage(err),
            });
          },
        );
      return;
    }

    if (data.type !== 'run') return;

    const msg = data;
    const reqTag = msg.requestId ? { requestId: msg.requestId } : {};
    activeRequests += 1;

    const tasks: ScheduledSyncTask<FeedSyncOutcome>[] = msg.sources.map((spec, idx) => ({
      id: `run:${msg.requestId ?? 'default'}:${spec.id}:${idx}`,
      lane: resolveSourcePriority(spec, {
        background: msg.background,
        defaultPriority: msg.priority,
      }),
      label: spec.label,
      run: async (): Promise<FeedSyncOutcome> => {
        const storage: FeedImportStorage = acquireStorage(msg.dbName, msg.userId);
        postMessage({ type: 'checking', sourceId: spec.id, ...reqTag });
        const result = await runSync(
          {
            id: spec.id,
            label: spec.label,
            source: new HttpFeedSource(spec.url),
            embeddedVersion: spec.embeddedVersion,
            autoSyncOn: spec.autoSyncOn,
            ...(spec.tier ? { tier: spec.tier } : {}),
            notebookIds: spec.notebookIds,
            granularRecords: spec.granularRecords ?? true,
            ...(spec.offlinePolicy ? { offlinePolicy: spec.offlinePolicy } : {}),
            ...(spec.offlineNotebookIds !== undefined
              ? { offlineNotebookIds: spec.offlineNotebookIds }
              : {}),
          },
          {
            storage,
            owner: msg.owner,
            now: Date.now,
            force: msg.force,
            probeManifests: msg.probeManifests,
            background: msg.background,
          },
          {
            onProgress: (progress) =>
              postMessage({ type: 'progress', sourceId: spec.id, progress, ...reqTag }),
            onFirstPaint: () =>
              postMessage({ type: 'first-paint', sourceId: spec.id, ...reqTag }),
          },
        );
        postMessage({ type: 'source-result', sourceId: spec.id, result, ...reqTag });
        return result.outcome;
      },
    }));

    void scheduler
      .enqueueMany(tasks)
      .then(async (outcomes) => {
        activeRequests = Math.max(0, activeRequests - 1);
        await releaseAllStoragesIfIdle();
        postMessage({ type: 'done', outcomes, ...reqTag });
      })
      .catch(async () => {
        activeRequests = Math.max(0, activeRequests - 1);
        await releaseAllStoragesIfIdle();
        postMessage({ type: 'done', outcomes: ['error'], ...reqTag });
      });
  };
}

// Only attach global `self.onmessage` inside a real Web Worker (where `window` is undefined).
const ctx =
  typeof window === 'undefined' &&
  typeof self !== 'undefined' &&
  typeof (self as unknown as { postMessage?: unknown }).postMessage === 'function'
    ? (self as unknown as {
        onmessage: ((event: MessageEvent<FeedMainToWorker>) => void) | null;
        postMessage: (message: FeedWorkerToMain) => void;
      })
    : undefined;

if (ctx) {
  ctx.onmessage = createFeedWorkerMessageHandler((message) => ctx.postMessage(message));
}
