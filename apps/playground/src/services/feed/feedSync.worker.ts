/**
 * feedSync.worker — off-main-thread seed sync. The boot load check and
 * manual syncs run here so manifest fetches, chunk JSON parsing, row
 * validation, and IndexedDB writes never block the UI.
 *
 * The worker owns ONLY the feedSyncCore path (no localStorage, no app
 * caches — the core module's hard boundary). It opens its own
 * IndexedDBStorage against the same database the tab uses; the driver on
 * the main thread owns every side effect (activity, content caches,
 * registries, catalog-update snapshot, check timestamps).
 */
import { IndexedDBStorage } from '@bitcobblers/wod-wiki-storage/idb';
import type { FeedImportProgress } from './FeedImporter';
import { HttpFeedSource } from './HttpFeedSource';
import type { FeedOfflinePolicy } from '@bitcobblers/wod-wiki-engine';
import type { SeedPrecedenceTier } from '@/types/seed';
import { IndexedDBFeedImportStorage } from './FeedImportStorage';
import { runSourceSyncCore, type FeedSyncOutcome, type SourceSyncCoreResult } from './feedSyncCore';

interface WorkerSourceSpec {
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
}

interface RunMessage {
  type: 'run';
  dbName: string;
  userId: string | null;
  owner: string;
  force?: boolean;
  probeManifests?: boolean;
  background: boolean;
  sources: WorkerSourceSpec[];
}

export type FeedWorkerToMain =
  | { type: 'checking'; sourceId: string }
  | { type: 'progress'; sourceId: string; progress: FeedImportProgress }
  | { type: 'first-paint'; sourceId: string }
  | { type: 'source-result'; sourceId: string; result: SourceSyncCoreResult }
  | { type: 'done'; outcomes: FeedSyncOutcome[] };

// DOM lib types `self` as Window; a module worker only needs these two.
const ctx = self as unknown as {
  onmessage: ((event: MessageEvent<RunMessage>) => void) | null;
  postMessage: (message: FeedWorkerToMain) => void;
};

ctx.onmessage = (event: MessageEvent<RunMessage>): void => {
  if (event.data.type !== 'run') return;
  const msg = event.data;
  void (async (): Promise<void> => {
    const storage = new IndexedDBFeedImportStorage(new IndexedDBStorage({
      dbName: msg.dbName,
      // Identity is snapshotted on the main thread at kickoff; rows written
      // here carry the same stamp a main-thread sync would write.
      ...(msg.userId ? { getUserId: (): string => msg.userId as string } : {}),
    }));
    const outcomes: FeedSyncOutcome[] = [];
    try {
      for (const spec of msg.sources) {
        ctx.postMessage({ type: 'checking', sourceId: spec.id });
        const result = await runSourceSyncCore(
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
            ...(spec.offlineNotebookIds !== undefined ? { offlineNotebookIds: spec.offlineNotebookIds } : {}),
          },
          { storage, owner: msg.owner, now: Date.now, force: msg.force, probeManifests: msg.probeManifests, background: msg.background },
          {
            onProgress: (progress) => ctx.postMessage({ type: 'progress', sourceId: spec.id, progress }),
            onFirstPaint: () => ctx.postMessage({ type: 'first-paint', sourceId: spec.id }),
          },
        );
        ctx.postMessage({ type: 'source-result', sourceId: spec.id, result });
        outcomes.push(result.outcome);
      }
    } finally {
      // Close the worker's IndexedDB handle before signaling completion so
      // main-thread worker.terminate() never severs a pending commit.
      await storage.storageInstance.close().catch(() => undefined);
    }
    ctx.postMessage({ type: 'done', outcomes });
  })();
};
