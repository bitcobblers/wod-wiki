/**
 * feedSync — the boot orchestrator (docs/prototypes/seed-data-unification.md
 * § Version check), multi-feed edition. Ties together per registered feed:
 * flag gate → skip-fetch fast path → multi-tab claim → manifest fetch →
 * version decision → FeedImporter (canvas chunk first, refreshing content
 * consumers for first paint) → broadcast. Sources run in registry order —
 * the core feed (playground canvas + template) before community libraries —
 * each with an independent checkpoint (`seed:<sourceId>` meta record), so
 * chunk membership and vanished-chunk sweeps never cross sources.
 */
import {
  SEED_BROADCAST_CHANNEL,
  SEED_SCHEMA,
  emptySeedMeta,
  seedMetaKey,
  type SeedManifest,
  type SeedMetaRecord,
  type SeedPrecedenceTier,
} from '@/types/seed';
import type { FeedId, OverridePropertyKind } from '@bitcobblers/wod-wiki-core';
import {
  feedIndexMetaKey,
  type FeedHeadManifest,
  type FeedOfflinePolicy,
  type SeedRecordRef,
} from '@bitcobblers/wod-wiki-engine';
import type { FeedImportProgress } from './FeedImporter';
import { HttpFeedSource } from './HttpFeedSource';
import type { FeedImportStorage } from './FeedImportStorage';
import { mainThreadFeedImportStorage } from './feedStorageDefault';
import { assertManifest, type IFeedSource } from './IFeedSource';
import { EMBEDDED_FEED_VERSIONS } from './feedVersion';
import { customFeedSources, CORE_FEED_URL, FEED_SOURCES, notebooksOfFeed, hideFeedSourceRow, hiddenFeedSourceIds, removeCustomFeedSource, safeRepositoryUrl, toAbsoluteFeedUrl } from './feedSources';
import {
  flushFeedStatePersistence,
  getFeedOfflinePolicy,
  getFeedSubscriptionMode,
  getOfflineNotebooks,
  getSubscribedNotebooks,
  hydrateFeedStateFromStorage,
  isFeedAutoSync,
  isFeedSubscribed,
  isNotebookOffline,
  isNotebookSubscribed,
  setFeedAutoSync,
  setFeedOfflinePolicy,
  setFeedSubscribed,
  setNotebookOffline,
  setNotebookSubscribed,
} from './feedSubscriptions';
import {
  getFeedCheckedAtFromStore,
  isFeedStateHydrated,
  markFeedCheckedInStore,
} from './feedRegistryStore';
import { beginSyncActivity, reportSyncResult, reportSyncError, reportSyncProgress } from '@/services/syncActivity';
import { invalidateSeedContent } from '@/services/content/seedContent';
import { hydrateAppEffortRegistry, getAppEffortRegistry } from '@/services/effortRegistry';
import { refreshTagIndex } from '@/services/tags/tagCatalogue';
import { hydrateAppEquipmentRegistry, getAppEquipmentRegistry } from '@/services/equipmentRegistry';
import { profileService, storageBackend } from '@/services/storage';
import { getActiveLocalDbName } from '@/services/storage/dataSettings';
import {
  evaluateIndexOnlyFreshness,
  feedHeadMetaKey,
  normalizeNotebookChunkId,
  runSourceSyncCore,
  tryFetchFeedHead,
  type FeedSyncOutcome,
  type SourceSyncCoreResult,
  type StoredFeedHeadMeta,
  type StoredNotebookIndexMeta,
} from './feedSyncCore';
import {
  manifestNotebookChunkIds,
  probeFeedManifest,
  readFeedCatalogManifest,
  saveFeedCatalogManifest,
} from './feedCatalog';
import {
  PRIORITY_RANK,
  resolveSourcePriority,
  type FeedWorkerToMain,
  type SyncPriorityLane,
} from './feedSync.worker';
import { installOnlineLazySyncDrain } from './lazySyncQueue';
import {
  collectSubscribableFeedIds,
  summarizeFeedSyncRun,
  type FeedSourceSyncEntry,
  type FeedSyncRunSummary,
} from './feedSyncSummary';

export { probeFeedManifest };

export { SEED_BROADCAST_CHANNEL } from '@/types/seed';
export { SEED_CLAIM_TTL_MS } from './feedSyncCore';
export type { FeedSyncOutcome } from './feedSyncCore';
export type { FeedSourceSyncEntry, FeedSyncRunStatus, FeedSyncRunSummary, FeedSyncToastDescriptor } from './feedSyncSummary';
export type { SyncPriorityLane } from './feedSync.worker';
export const FEED_IMPORT_FLAG = 'wodwiki.seedImport.enabled';

if (typeof window !== 'undefined') {
  installOnlineLazySyncDrain();
}

/** Default-on; '0' is the explicit opt-out. */
export function isFeedImportEnabled(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(FEED_IMPORT_FLAG) !== '0';
  } catch {
    return false;
  }
}

/**
 * Live per-source sync progress for the Settings sync surface. One
 * `checking` event opens each attempted source; `finished` closes every
 * attempted source — including error/busy/current/server-stale — after
 * claim release and hydration, so the UI can settle its row. Importer
 * phase events carry only successfully committed counts.
 */
export type FeedSyncProgress = {
  /** The registered feed this event belongs to. */
  sourceId: FeedId;
  /** The feed's display name. */
  sourceLabel: string;
  /** One-based position in this run's feed list. */
  sourceIndex: number;
  totalSources: number;
} & (
  | { phase: 'checking' }
  | FeedImportProgress
  | { phase: 'finished'; outcome: FeedSyncOutcome; error: string | null }
);

/** One registered feed: transport, identity, and build-stamped version. */
export interface FeedSourceSpec {
  /** The feed's id — namespaces the checkpoint (`seed:<id>`) and broadcasts. */
  id: FeedId;
  label: string;
  source: IFeedSource;
  /** The feed directory this source syncs from (status/link rendering). */
  url: string;
  /** Published Git repository link, when the source publishes one. */
  repositoryUrl?: string;
  /** `__FEED_VERSIONS__[id]` — this bundle's own build of the source's manifest. */
  embeddedVersion: number;
  /** Boot auto-import gate (default true). Non-auto feeds (user libraries,
  *  theme repos) never import on launch — default installs get playground
  *  content only; Subscribe imports them. */
  autoImport?: boolean;
  /** Checkpoint precedence tier — built-in corpus rows rank under user libraries. */
  tier?: SeedPrecedenceTier;
  /** One-line feed description (status cards). */
  description?: string;
  /** Optional priority lane override (`P0` > `P1` > `P2` > `P3`). */
  priority?: SyncPriorityLane;
}

/**
 * The default feeds, in import order. The bundled core feed carries the
 * app's own corpus (this repo's markdown/ — canvas pages, the page template,
 * and the effort/equipment/dashboards reference chunks; first paint, built at
 * build time by scripts/sync-seed.ts). Every other feed is one split content
 * repo publishing to its own GitHub Pages and syncing as an independent
 * source — subscribing imports every notebook it publishes. User-registered
 * libraries (a feed directory on any host) register the same way.
 */
export function defaultFeedSources(): FeedSourceSpec[] {
  const hidden = new Set(hiddenFeedSourceIds());
  const coreUrl = toAbsoluteFeedUrl(CORE_FEED_URL);
  return [
    {
      id: 'core',
      label: 'Core',
      source: new HttpFeedSource(coreUrl),
      url: coreUrl,
      embeddedVersion: EMBEDDED_FEED_VERSIONS['core'] ?? 0,
    },
    ...FEED_SOURCES.map((feed): FeedSourceSpec => ({
      id: feed.id,
      label: feed.label,
      source: new HttpFeedSource(feed.url),
      url: feed.url,
      ...(feed.repositoryUrl ? { repositoryUrl: feed.repositoryUrl } : {}),
      // Never bundled: embeddedVersion 0 keeps every sync off the skip-fetch
      // fast path — GitHub Pages sends no build-stamp compatibility.
      embeddedVersion: 0,
      autoImport: feed.autoImport ?? false,
      tier: feed.tier,
      ...(feed.description ? { description: feed.description } : {}),
    })),
    // User-registered libraries (/settings/sync). Never auto-import; their
    // manifests are not build-stamped, so embeddedVersion 0 keeps them
    // off the skip-fetch fast path — every sync consults the manifest.
    ...customFeedSources().map((c): FeedSourceSpec => ({
      id: c.id,
      label: c.label,
      source: new HttpFeedSource(c.url),
      url: c.url,
      repositoryUrl: c.repositoryUrl,
      embeddedVersion: EMBEDDED_FEED_VERSIONS[c.id] ?? 0,
      autoImport: false,
    })),
  ].filter((spec) => !hidden.has(spec.id));
}

export interface FeedSyncDeps {
  sources?: FeedSourceSpec[];
  storage?: FeedImportStorage;
  /** Claim owner id; defaults to a fresh random per call. */
  owner?: string;
  now?: () => number;
  broadcast?: (message: unknown) => void;
  /** Flag override for tests; defaults to the localStorage flag. */
  isEnabled?: () => boolean;
  /**
   * Manual re-sync (Settings → Data): skip the stored===embedded fast path
   * and the version-equality check so every chunk re-applies (ownership
   * rules still gate every row).
   */
  force?: boolean;
  /**
   * Background refresh (return visits): consult the remote manifest even
   * when the bundled embedded version matches the stored checkpoint.
   */
  probeManifests?: boolean;
  /**
   * 'manual' (default): every listed source imports per the version
   * decision. 'background': a load-time check — only sources whose
   * persisted auto-sync preference is on apply updates; the rest are
   * check-only and their detected updates land in the grouped
   * feed-updates snapshot instead of importing.
   */
  mode?: 'manual' | 'background';
  /**
   * Report per-source results/errors to sync activity (default true).
   * Background load checks suppress it — one grouped notification is
   * published instead of a per-source toast flood.
   */
  reportActivity?: boolean;
  /**
   * Import Once intake: `false` imports the content without subscribing —
   * a new source gets an explicit unsubscribed record so the checkpoint
   * migration cannot silently subscribe it later; an existing live
   * subscription is preserved. Absent/true keeps the established
   * manual-sync-subscribes behavior.
   */
  subscribe?: boolean;
  /** Live progress stream (Settings → Sync): checking → chunk phases → finished per source. */
  onProgress?: (progress: FeedSyncProgress) => void;
  /**
   * Fires when this source's canvas chunk commits (first paint). The boot
   * orchestrator uses it to ungate the readiness skeleton while the rest
   * of the library is still importing.
   */
  onFirstPaint?: () => void;
  notebookIds?: string[] | null;
  preserveSubscriptionState?: boolean;
  manifest?: SeedManifest;
  /** Override per-source offline caching policy for this run. */
  offlinePolicy?: FeedOfflinePolicy;
  /** Override per-notebook offline chunk list for this run. */
  offlineNotebookIds?: string[] | null;
  /** Optional fetch override for T0 `head.json` ETag checks. */
  fetchImpl?: typeof fetch;
  /** When true on readFeedStatus(), actively probe remote manifests over HTTP. */
  probe?: boolean;
  /** Priority lane for worker & main-thread scheduling (`P0`..`P3`). */
  priority?: SyncPriorityLane;
  /**
   * When true (explicit Sync All Sources), mark every succeeded non-core source
   * subscribed, clear stale update markers, and flush persisted feed state.
   */
  subscribeSucceeded?: boolean;
  /** Chunk ids already known to the caller; narrows notebook import/offline bookkeeping. */
  knownChunkIds?: readonly string[];
}

function defaultBroadcast(message: unknown): void {
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel(SEED_BROADCAST_CHANNEL);
      channel.postMessage(message);
      channel.close();
    }
  } catch {
    // Cross-tab notification is best-effort.
  }
}

/** Refresh this context's content caches and effort/equipment registries
 *  after an import — BroadcastChannel does not echo to the importing
 *  context, so every driver calls this directly. */
async function hydrateImportedContent(): Promise<void> {
  invalidateSeedContent();
  // The tag catalogue learned about the import through the broadcast; the
  // importing context does not receive its own broadcast, so it re-reads.
  await refreshTagIndex().catch(() => { /* The catalogue keeps the tags it has. */ });
  const registry = getAppEffortRegistry();
  if (registry.isInitialized()) await hydrateAppEffortRegistry(registry);
  const equipmentRegistry = getAppEquipmentRegistry();
  if (equipmentRegistry.isInitialized()) await hydrateAppEquipmentRegistry(equipmentRegistry);
}

/** Shared side effects applied to one finished source result (both drivers). */
async function applySourceResult(
  spec: FeedSourceSpec,
  result: SourceSyncCoreResult,
  deps: FeedSyncDeps,
  updates: Map<string, FeedSourceUpdate> | undefined,
): Promise<void> {
  const now = deps.now ?? Date.now;
  const broadcast = deps.broadcast ?? defaultBroadcast;
  const report = deps.reportActivity !== false;
  if (result.manifestChecked) {
    markFeedChecked(spec.id, now());
    await flushFeedStatePersistence();
  }
  if (result.manifest) {
    await saveFeedCatalogManifest(spec.id, result.manifest, deps.storage?.storageInstance).catch(() => undefined);
  }
  if (result.outcome === 'error') {
    const message = result.error ?? 'feed sync failed';
    if (deps.mode === 'background') updates?.set(spec.id, { sourceId: spec.id, label: spec.label, state: 'error' });
    if (report) reportSyncError(message);
    return;
  }
  if (result.outcome === 'imported' && result.applied) {
    broadcast({ kind: 'seed-imported', source: spec.id, version: result.importedVersion });
    await hydrateImportedContent().catch(() => undefined);
    if (report) reportSyncResult({ source: spec.label, added: result.added ?? 0, updated: result.updated ?? 0 });
    // An applied update of an already-installed catalog is part of the
    // grouped snapshot ('updated'); a first import is not an update.
    if (updates && result.hadCheckpoint) updates.set(spec.id, { sourceId: spec.id, label: spec.label, state: 'updated' });
  }
  if (updates && result.outcome === 'update-pending') {
    updates.set(spec.id, { sourceId: spec.id, label: spec.label, state: 'pending' });
  }
}

/** The worker path runs ONLY against the app's real IndexedDB database —
 *  injected storages (tests) and the API backend stay on the main thread. */
function workerSupported(): boolean {
  return typeof Worker !== 'undefined' && storageBackend !== 'api';
}

interface ActiveWorkerRunEntry {
  kind: 'run';
  sources: FeedSourceSpec[];
  deps: FeedSyncDeps;
  updates: Map<string, FeedSourceUpdate> | undefined;
  entries: FeedSourceSyncEntry[];
  pendingEffects: Promise<unknown>[];
  received: boolean;
  resolve: (value: FeedSourceSyncEntry[] | null) => void;
}

interface ActiveWorkerP0Entry {
  kind: 'p0-hydrate';
  resolve: (value: { ok: boolean; error?: string }) => void;
}

type ActiveWorkerRequest = ActiveWorkerRunEntry | ActiveWorkerP0Entry;

let sharedFeedWorker: Worker | null = null;
let workerRequestSeq = 0;
const activeWorkerRequests = new Map<string, ActiveWorkerRequest>();

function releaseFeedWorkerIfIdle(): void {
  if (activeWorkerRequests.size > 0 || !sharedFeedWorker) return;
  sharedFeedWorker.terminate();
  sharedFeedWorker = null;
}

function getOrCreateFeedWorker(): Worker | null {
  if (sharedFeedWorker) return sharedFeedWorker;
  let worker: Worker;
  try {
    worker = new Worker(new URL('./feedSync.worker.ts', import.meta.url), { type: 'module' });
  } catch (err) {
    console.warn('[feedSync] seed worker unavailable; running on main thread', err);
    return null;
  }

  worker.onerror = (event) => {
    console.warn('[feedSync] feed worker failed', event.message ?? 'unknown error');
    reportSyncProgress(null);
    const pending = [...activeWorkerRequests.entries()];
    activeWorkerRequests.clear();
    if (sharedFeedWorker === worker) {
      sharedFeedWorker = null;
    }
    worker.terminate();
    for (const [, req] of pending) {
      if (req.kind === 'p0-hydrate') {
        req.resolve({ ok: false, error: event.message ?? 'feed worker failed' });
      } else {
        req.resolve(req.received ? req.entries : null);
      }
    }
  };

  worker.onmessage = (event: MessageEvent<FeedWorkerToMain>) => {
    const msg = event.data;
    if (msg.type === 'p0-hydrated') {
      const entry = activeWorkerRequests.get(msg.requestId);
      if (entry && entry.kind === 'p0-hydrate') {
        activeWorkerRequests.delete(msg.requestId);
        releaseFeedWorkerIfIdle();
        entry.resolve({ ok: msg.ok, ...(msg.error ? { error: msg.error } : {}) });
      }
      return;
    }

    const reqEntry = msg.requestId
      ? activeWorkerRequests.get(msg.requestId)
      : [...activeWorkerRequests.values()].find((r): r is ActiveWorkerRunEntry => r.kind === 'run');
    if (!reqEntry || reqEntry.kind !== 'run') return;

    reqEntry.received = true;
    const { sources, deps, updates, entries, pendingEffects } = reqEntry;
    const totalSources = sources.length;

    if (msg.type === 'checking') {
      const index = sources.findIndex((s) => s.id === msg.sourceId);
      const spec = sources[index];
      deps.onProgress?.({
        phase: 'checking',
        sourceId: msg.sourceId,
        sourceLabel: spec?.label ?? msg.sourceId,
        sourceIndex: index >= 0 ? index + 1 : 1,
        totalSources,
      });
      return;
    }
    if (msg.type === 'progress') {
      const index = sources.findIndex((s) => s.id === msg.sourceId);
      const spec = sources[index];
      reportSyncProgress({
        sourceId: msg.sourceId,
        sourceLabel: spec?.label ?? msg.sourceId,
        chunkId: msg.progress.chunkId,
        recordId: msg.progress.recordId,
        completedRecords: msg.progress.completedRecords,
        totalRecords: msg.progress.totalRecords,
        completedChunks: msg.progress.completedChunks,
        totalChunks: msg.progress.totalChunks,
        phase: msg.progress.phase,
      });
      if (msg.progress.phase === 'committed' && (msg.progress.chunkId === 'efforts' || msg.progress.chunkId === 'equipment')) {
        pendingEffects.push(hydrateImportedContent().catch(() => undefined));
      }
      deps.onProgress?.({
        ...msg.progress,
        sourceId: msg.sourceId,
        sourceLabel: spec?.label ?? msg.sourceId,
        sourceIndex: index >= 0 ? index + 1 : 1,
        totalSources,
      });
      return;
    }
    if (msg.type === 'first-paint') {
      pendingEffects.push(hydrateImportedContent().catch(() => undefined));
      deps.onFirstPaint?.();
      return;
    }
    if (msg.type === 'source-result') {
      const index = sources.findIndex((s) => s.id === msg.sourceId);
      const spec = sources[index];
      if (!spec) return;
      entries.push({
        id: spec.id,
        label: spec.label,
        outcome: msg.result.outcome,
        ...(msg.result.error ? { error: msg.result.error } : {}),
        ...(spec.tier ? { tier: spec.tier } : {}),
      });
      pendingEffects.push(applySourceResult(spec, msg.result, deps, updates));
      deps.onProgress?.({
        phase: 'finished', outcome: msg.result.outcome, error: msg.result.error,
        sourceId: spec.id, sourceLabel: spec.label,
        sourceIndex: index + 1, totalSources,
      });
      return;
    }
    // 'done'
    void Promise.allSettled(pendingEffects).then(() => {
      if (updates) publishFeedUpdates([...updates.values()]);
      const key = msg.requestId ?? [...activeWorkerRequests.entries()].find(([, v]) => v === reqEntry)?.[0];
      if (key) activeWorkerRequests.delete(key);
      reportSyncProgress(null);
      releaseFeedWorkerIfIdle();
      const finalEntries: FeedSourceSyncEntry[] = entries.length > 0
        ? entries
        : msg.outcomes.map((outcome, idx) => {
            const spec = sources[idx];
            return {
              id: spec?.id ?? `source-${idx}`,
              label: spec?.label ?? `source-${idx}`,
              outcome,
              ...(spec?.tier ? { tier: spec.tier } : {}),
            };
          });
      reqEntry.resolve(finalEntries);
    });
  };

  sharedFeedWorker = worker;
  return worker;
}

/**
 * Dispatch an interactive `P0` lazy-body hydration into `feedSync.worker`
 * ahead of any queued `P1`/`P2`/`P3` background feed syncs.
 */
export async function hydrateLazyWorkoutViaWorker(input: {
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
}): Promise<{ ok: boolean; error?: string }> {
  if (!workerSupported()) {
    return { ok: false, error: 'worker-unavailable' };
  }
  const worker = getOrCreateFeedWorker();
  if (!worker) {
    return { ok: false, error: 'worker-unavailable' };
  }
  const requestId = `p0-${++workerRequestSeq}`;
  return new Promise<{ ok: boolean; error?: string }>((resolve) => {
    activeWorkerRequests.set(requestId, { kind: 'p0-hydrate', resolve });
    worker.postMessage({
      type: 'p0-hydrate',
      requestId,
      priority: 'P0',
      dbName: getActiveLocalDbName(),
      userId: profileService.currentSync()?.id ?? null,
      ...input,
      feedUrl: toAbsoluteFeedUrl(input.feedUrl),
    });
  });
}

/**
 * Run the whole sync inside feedSync.worker: manifest fetches, chunk JSON
 * parsing, row validation, and IndexedDB writes happen off the main thread.
 * The driver here translates messages back into the side effects the main
 * thread owns (progress, activity, content caches, registries, catalog
 * updates, check timestamps). Resolves null when the worker is unusable —
 * the caller reruns the direct path (idempotent: nothing applied before a
 * startup failure, and checkpoints/claims guard anything partial).
 */
async function runFeedSyncViaWorker(
  sources: FeedSourceSpec[],
  deps: FeedSyncDeps,
  owner: string,
): Promise<FeedSourceSyncEntry[] | null> {
  const worker = getOrCreateFeedWorker();
  if (!worker) return null;

  const requestId = `run-${++workerRequestSeq}`;
  return new Promise<FeedSourceSyncEntry[] | null>((resolve) => {
    const updates = deps.mode === 'background' ? new Map<string, FeedSourceUpdate>() : undefined;
    activeWorkerRequests.set(requestId, {
      kind: 'run',
      sources,
      deps,
      updates,
      entries: [],
      pendingEffects: [],
      received: false,
      resolve,
    });
    worker.postMessage({
      type: 'run',
      requestId,
      ...(deps.priority ? { priority: deps.priority } : {}),
      dbName: getActiveLocalDbName(),
      // Identity is a plain value over the wire (functions cannot post);
      // it already resolved once per page load on the main thread.
      userId: profileService.currentSync()?.id ?? null,
      owner,
      force: deps.force,
      probeManifests: deps.probeManifests,
      background: deps.mode === 'background',
      sources: sources.map((s) => ({
        id: s.id,
        label: s.label,
        url: toAbsoluteFeedUrl(s.url),
        ...(s.tier ? { tier: s.tier } : {}),
        embeddedVersion: s.embeddedVersion,
        autoSyncOn: isFeedAutoSync(s.id),
        notebookIds: deps.notebookIds !== undefined ? (deps.notebookIds ?? undefined) : (getFeedSubscriptionMode(s.id) === 'partial' ? (getSubscribedNotebooks(s.id) ?? undefined) : (deps.mode === 'background' && getFeedSubscriptionMode(s.id) === 'unsubscribed' ? [] : undefined)),
        granularRecords: true,
        offlinePolicy: deps.offlinePolicy ?? getFeedOfflinePolicy(s.id),
        offlineNotebookIds: deps.offlineNotebookIds !== undefined ? deps.offlineNotebookIds : getOfflineNotebooks(s.id),
        ...(s.priority ? { priority: s.priority } : {}),
      })),
    });
  });
}

// ── Grouped catalog updates (one snapshot per background load check) ───────

export type FeedUpdateState = 'pending' | 'updated' | 'error';

export interface FeedSourceUpdate {
  sourceId: string;
  label: string;
  state: FeedUpdateState;
}

export interface FeedUpdatesSnapshot {
  id: number;
  updates: FeedSourceUpdate[];
}

let feedUpdates: FeedUpdatesSnapshot | null = null;
let feedUpdateSeq = 0;
const feedUpdateListeners = new Set<() => void>();

/** Latest grouped snapshot of detected catalog updates, or null when the
 *  last background check (or manual sync) left nothing outstanding. */
export function getFeedUpdates(): FeedUpdatesSnapshot | null {
  return feedUpdates;
}

export function subscribeFeedUpdates(listener: () => void): () => void {
  feedUpdateListeners.add(listener);
  return () => {
    feedUpdateListeners.delete(listener);
  };
}

function publishFeedUpdates(updates: FeedSourceUpdate[]): void {
  feedUpdates = updates.length ? { id: ++feedUpdateSeq, updates } : null;
  for (const listener of feedUpdateListeners) listener();
}

/** Drop one source from the snapshot (manual sync applied it) and
 *  republish — an empty list clears the grouped notification. */
function clearFeedSourceUpdate(sourceId: string): void {
  if (!feedUpdates?.updates.some((u) => u.sourceId === sourceId)) return;
  publishFeedUpdates(feedUpdates.updates.filter((u) => u.sourceId !== sourceId));
}

// ── Last manifest-check timestamps ─────────────────────────────────────────

function markFeedChecked(id: string, at: number): void {
  markFeedCheckedInStore(id, at);
}

function feedCheckedAt(id: string): number | null {
  return getFeedCheckedAtFromStore(id);
}

function orderSourcesByPriority(sources: FeedSourceSpec[], deps: FeedSyncDeps): FeedSourceSpec[] {
  const hasExplicitPriority = Boolean(deps.priority) || sources.some((s) => s.priority !== undefined);
  if (!hasExplicitPriority) return sources;
  const background = deps.mode === 'background';
  return sources
    .map((spec, idx) => ({
      spec,
      idx,
      rank:
        PRIORITY_RANK[
          resolveSourcePriority(
            {
              id: spec.id,
              priority: spec.priority,
              offlinePolicy: deps.offlinePolicy ?? getFeedOfflinePolicy(spec.id),
            },
            { background, defaultPriority: deps.priority },
          )
        ],
    }))
    .sort((a, b) => a.rank - b.rank || a.idx - b.idx)
    .map((entry) => entry.spec);
}

async function applySucceededSubscriptions(entries: readonly FeedSourceSyncEntry[]): Promise<void> {
  const subscribableIds = collectSubscribableFeedIds(entries);
  if (subscribableIds.length === 0) return;
  for (const id of subscribableIds) {
    setFeedSubscribed(id, true);
    clearFeedSourceUpdate(id);
  }
  await flushFeedStatePersistence();
}

export async function runFeedSyncDetailed(deps: FeedSyncDeps = {}): Promise<FeedSyncRunSummary> {
  installOnlineLazySyncDrain();
  const entries: FeedSourceSyncEntry[] = [];
  const storage = deps.storage ?? mainThreadFeedImportStorage();
  if (storage.storageInstance && !isFeedStateHydrated()) {
    await hydrateFeedStateFromStorage(storage.storageInstance).catch(() => undefined);
  }
  // Background load checks collect per-source update states; the run ends
  // with ONE grouped snapshot — never per-source notifications.
  const updates = deps.mode === 'background' ? new Map<string, FeedSourceUpdate>() : undefined;

  if (!(deps.isEnabled ?? isFeedImportEnabled)()) {
    return summarizeFeedSyncRun([], { disabled: true });
  }

  const owner = deps.owner ?? `seed-${(deps.now ?? Date.now)()}-${Math.random().toString(36).slice(2, 8)}`;
  const sources = orderSourcesByPriority(deps.sources ?? defaultFeedSources(), deps);

  // Production runs (boot load check, manual syncs) execute inside the feed
  // worker so manifest fetches, chunk parsing, and imports never block the
  // UI. A null result means the worker is unusable (or injected deps force
  // the main thread, as in tests) — the direct path below reruns it.
  if (!deps.storage && !deps.now && workerSupported()) {
    const viaWorker = await runFeedSyncViaWorker(sources, deps, owner);
    if (viaWorker) {
      if (deps.subscribeSucceeded) {
        await applySucceededSubscriptions(viaWorker);
      }
      return summarizeFeedSyncRun(viaWorker);
    }
  }

  for (const [index, spec] of sources.entries()) {
    // A failing source emits its own finished('error'); the run continues.
    const entry = await runSourceSync(spec, deps, storage, owner, index + 1, sources.length, updates);
    console.debug(`[feedSync] ${spec.id} outcome: ${entry.outcome}`);
    entries.push(entry);
  }
  if (updates) publishFeedUpdates([...updates.values()]);
  if (deps.subscribeSucceeded) {
    await applySucceededSubscriptions(entries);
  }
  return summarizeFeedSyncRun(entries);
}

export async function runFeedSync(deps: FeedSyncDeps = {}): Promise<FeedSyncOutcome> {
  const summary = await runFeedSyncDetailed(deps);
  return summary.legacyOutcome;
}

/**
 * Boot-time feed policy (app bootstrap), layered on runFeedSync:
 *  - fresh browser (no core checkpoint): the core feed only — home ungates
 *    on the committed canvas chunk while the rest of the library imports;
 *    subscribed community libraries join from the next visit (a fresh
 *    browser has no imported checkpoints to subscribe);
 *  - returning browser (web or API storage — both honor the subscription
 *    and auto-sync choices): every consumed subscribed catalog is checked
 *    in the background, nonblocking, consulting remote manifests even when
 *    the bundled core's embedded version matches the stored checkpoint.
 *    Sources with auto-sync on apply updates; the rest are check-only and
 *    surface one grouped update snapshot instead of importing.
 */
export async function runBootFeedSync(deps: FeedSyncDeps = {}): Promise<FeedSyncOutcome> {
  installOnlineLazySyncDrain();
  const all = deps.sources ?? defaultFeedSources();
  const storage = deps.storage ?? mainThreadFeedImportStorage();
  // Retired remote Core Registry (seed:seed-core) folds into the local core
  // checkpoint before the boot decision reads it — the fold invalidates core
  // so this very run revalidates the folded records.
  await adoptLegacyCoreRegistryCheckpoint({ storage })
    .catch((err) => console.warn('[feedSync] core registry migration failed', err));
  let coreCheckpoint: SeedMetaRecord | undefined;
  try {
    coreCheckpoint = await storage.getSeedMeta(seedMetaKey('core'));
  } catch (err) {
    // Provider unreadable (offline, bad token, malformed config): nothing to
    // probe or import — the Data settings surface owns the error details.
    console.warn('[feedSync] boot provider probe failed', err);
    return 'error';
  }
  if (!coreCheckpoint || coreCheckpoint.seedVersion <= 0) {
    return runFeedSync({ ...deps, sources: all.filter((s) => s.autoImport !== false) });
  }
  const sources = all.filter((s) => s.id === 'core' || getFeedSubscriptionMode(s.id) !== 'unsubscribed');
  return runFeedSync({
    ...deps,
    sources,
    probeManifests: true,
    mode: 'background',
    reportActivity: false,
  });
}

async function runSourceSync(
  spec: FeedSourceSpec,
  deps: FeedSyncDeps,
  storage: FeedImportStorage,
  owner: string,
  sourceIndex: number,
  totalSources: number,
  updates?: Map<string, FeedSourceUpdate>,
): Promise<FeedSourceSyncEntry> {
  const now = deps.now ?? Date.now;
  const onProgress = deps.onProgress;
  // Background load checks stay silent: no activity entry, no per-source
  // completion report — their outcome is the grouped snapshot alone.
  const report = deps.reportActivity !== false;
  // `finished` closes every attempted source — after claim release and
  // first-paint hydration: a run is never complete before its commits.
  const finish = (outcome: FeedSyncOutcome, error: string | null = null): void =>
    onProgress?.({ phase: 'finished', outcome, error, sourceId: spec.id, sourceLabel: spec.label, sourceIndex, totalSources });

  onProgress?.({ phase: 'checking', sourceId: spec.id, sourceLabel: spec.label, sourceIndex, totalSources });
  const endActivity = report ? beginSyncActivity('download', spec.label) : () => {};
  try {
    // Storage/network/decision core (feedSyncCore) — the same unit the feed
    // worker executes; this direct path drives it on the main thread.
    const result = await runSourceSyncCore(
      {
        id: spec.id,
        label: spec.label,
        source: spec.source,
        url: spec.url,
        ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}),
        embeddedVersion: spec.embeddedVersion,
        autoSyncOn: isFeedAutoSync(spec.id),
        ...(spec.tier ? { tier: spec.tier } : {}),
        notebookIds: deps.notebookIds !== undefined ? (deps.notebookIds ?? undefined) : (getFeedSubscriptionMode(spec.id) === 'partial' ? (getSubscribedNotebooks(spec.id) ?? undefined) : (deps.mode === 'background' && getFeedSubscriptionMode(spec.id) === 'unsubscribed' ? [] : undefined)),
        granularRecords: true,
        offlinePolicy: deps.offlinePolicy ?? getFeedOfflinePolicy(spec.id),
        offlineNotebookIds: deps.offlineNotebookIds !== undefined ? deps.offlineNotebookIds : getOfflineNotebooks(spec.id),
      },
      { storage, owner, now, force: deps.force, probeManifests: deps.probeManifests, background: deps.mode === 'background' },
      {
        // Tag importer chunk phases with this source's identity. No
        // subscriber → no per-event allocation.
        onProgress: (progress) => {
          reportSyncProgress({
            sourceId: spec.id,
            sourceLabel: spec.label,
            chunkId: progress.chunkId,
            recordId: progress.recordId,
            completedRecords: progress.completedRecords,
            totalRecords: progress.totalRecords,
            completedChunks: progress.completedChunks,
            totalChunks: progress.totalChunks,
            phase: progress.phase,
          });
          if (progress.phase === 'committed' && (progress.chunkId === 'efforts' || progress.chunkId === 'equipment')) {
            void hydrateImportedContent();
          }
          onProgress?.({ ...progress, sourceId: spec.id, sourceLabel: spec.label, sourceIndex, totalSources });
        },
        // First paint: as soon as the canvas chunk (home page + canvas
        // routes) is committed, refresh content consumers — the home page
        // renders while the rest of the library is still importing. Sources
        // without a canvas chunk never trigger it.
        onFirstPaint: () => {
          invalidateSeedContent();
          deps.onFirstPaint?.();
        },
      },
    );
    await applySourceResult(spec, result, deps, updates);
    finish(result.outcome, result.error);
    return {
      id: spec.id,
      label: spec.label,
      outcome: result.outcome,
      ...(result.error ? { error: result.error } : {}),
      ...(spec.tier ? { tier: spec.tier } : {}),
    };
  } finally {
    reportSyncProgress(null);
    endActivity();
  }
}

// ── Status (Settings → Data) ───────────────────────────────────────────────

export interface FeedVersionInfo {
  version: number;
  schema: number;
  builtAt: string;
}

/** One notebook inside a feed's published manifest — the rows a Subscribe
 *  brings for it, and whether this device already holds them. */
export interface FeedNotebookStatus {
  /** Registry notebook id (the chunk id for a feed we have no registry entry for). */
  id: string;
  label: string;
  chunkId: string;
  /** Published rows / bytes (0 when the manifest is unreachable). */
  count: number;
  bytes: number;
  indexBytes?: number;
  chunkBytes?: number;
  /** The stored checkpoint covers this chunk. */
  imported: boolean;
  /** Full workout chunks are stored locally for offline execution. */
  offlineReady?: boolean;
  /** User explicitly marked this notebook for offline caching. */
  offlineSelected?: boolean;
  subscribed?: boolean;
  /** Scoped Property Note overrides delivered by this notebook. */
  overrideCount?: number;
  overrideCounts?: Partial<Record<OverridePropertyKind, number>>;
}

export interface FeedSourceStatus {
  /** The registered feed's id. */
  id: FeedId;
  label: string;
  /** The feed directory this source syncs from. */
  url: string;
  /** Published Git repository link — absent when the source publishes none. */
  repositoryUrl?: string;
  /** One-line registry description of what the feed delivers. */
  description?: string;
  /** False for theme/custom feeds — they never import at boot. */
  autoImport: boolean;
  /** Every notebook this feed publishes, in manifest order. */
  notebooks: FeedNotebookStatus[];
  /** The import checkpoint in Storage — null before the first import. */
  stored: (FeedVersionInfo & { importedAt: number }) | null;
  /** The published manifest — null when unreachable (offline). */
  remote: FeedVersionInfo | null;
  remoteError: string | null;
  /** Stored checkpoint (or cached notebook indexes when index-only) matches the published manifest. */
  upToDate: boolean;
  /** True when at least one index or checkpoint is synced locally. */
  indexed?: boolean;
  /** Total rows across the published manifest's chunks (0 when unreachable). */
  count: number;
  /** Total published chunk bytes (0 when unreachable). */
  bytes: number;
  indexBytes?: number;
  chunkBytes?: number;
  hasOfflineChunks?: boolean;
  offlinePolicy?: FeedOfflinePolicy;
  offlineNotebookIds?: string[] | null;
  /** Epoch ms of the last successful manifest check — null before one. */
  checkedAt: number | null;
  subscribed: boolean;
  /** Persisted per-source auto-sync choice (core defaults on, others off). */
  autoSync: boolean;
}

export interface FeedStatus {
  sources: FeedSourceStatus[];
}

/**
 * Sync one source by id (Settings → Sync per-source button, catalog
 * management, or /subscribe intake). Picks the spec from the registered
 * sources; unknown ids (e.g. a removed custom source) report 'error'. No
 * `force` default: a plain sync imports when the stored checkpoint is
 * missing or behind the manifest — manual syncs are never auto-sync-gated.
 *
 * `deps.subscribe === false` is the Import Once boundary: content imports,
 * the subscription stays untouched when one already exists, and a new
 * source gets an explicit unsubscribed record so the checkpoint-migration
 * on the next load cannot silently subscribe it.
 */
export async function syncFeedSource(id: string, deps: FeedSyncDeps = {}): Promise<FeedSyncOutcome> {
  const spec = (deps.sources ?? defaultFeedSources()).find(s => s.id === id);
  if (!spec) {
    console.warn(`[feedSync] unknown feed source: ${id}`);
    return 'error';
  }
  const outcome = await runFeedSync({ ...deps, sources: [spec] });
  if (outcome === 'imported' || outcome === 'current') {
    if (deps.subscribe === false) {
      // Import Once: pin the explicit choice, but never downgrade a live
      // subscription (the flag only ever guards NEW registrations).
      if (!isFeedSubscribed(id)) setFeedSubscribed(id, false);
    } else if (!deps.preserveSubscriptionState && !deps.notebookIds) {
      // A manual sync that restored a healthy checkpoint subscribes the
      // library for background refresh — both a fresh import and an
      // already-current library the user explicitly chose. 'busy'/'error'/
      // 'server-stale' never change a persisted choice. (Core: no-op.)
      setFeedSubscribed(id, true);
      if (deps.offlinePolicy) setFeedOfflinePolicy(id, deps.offlinePolicy);
    }
    await flushFeedStatePersistence();
    // A successful manual sync applied (or confirmed) the remote version —
    // the pending-update marker is stale and the grouped snapshot clears.
    clearFeedSourceUpdate(id);
  }
  return outcome;
}

/**
 * Index-first subscribe: sets subscription & offline policy (default
 * `'index-only'` except `'core'`) and fetches `manifest.json` + notebook
 * indexes without downloading full chunk bundles.
 */
export async function subscribeFeed(
  feedId: string,
  options: FeedSyncDeps & { offlinePolicy?: FeedOfflinePolicy; autoSync?: boolean } = {},
): Promise<FeedSyncOutcome> {
  const storage = options.storage ?? mainThreadFeedImportStorage();
  if (storage.storageInstance && !isFeedStateHydrated()) {
    await hydrateFeedStateFromStorage(storage.storageInstance).catch(() => undefined);
  }
  const wasSubscribed = isFeedSubscribed(feedId);
  const prevPolicy = getFeedOfflinePolicy(feedId);
  const prevAuto = isFeedAutoSync(feedId);
  const policy: FeedOfflinePolicy =
    options.offlinePolicy ?? (feedId === 'core' ? 'offline-full' : 'index-only');
  setFeedSubscribed(feedId, true);
  setFeedOfflinePolicy(feedId, policy);
  if (options.autoSync !== undefined) {
    setFeedAutoSync(feedId, options.autoSync);
  }
  await flushFeedStatePersistence();
  const outcome = await syncFeedSource(feedId, {
    ...options,
    offlinePolicy: policy,
    subscribe: true,
    ...(options.notebookIds ? { preserveSubscriptionState: true } : {}),
  });
  if (outcome === 'error' && !wasSubscribed) {
    setFeedSubscribed(feedId, false);
    setFeedOfflinePolicy(feedId, prevPolicy);
    if (options.autoSync !== undefined) setFeedAutoSync(feedId, prevAuto);
    await flushFeedStatePersistence();
  }
  return outcome;
}

/**
 * Explicit opt-in offline download: switches the feed's offline policy to
 * `'offline-full'` and pulls full chunks/records into local storage.
 */
export async function downloadFeedOffline(
  feedId: string,
  notebookIds?: string[],
  deps: FeedSyncDeps = {},
): Promise<FeedSyncOutcome> {
  const storage = deps.storage ?? mainThreadFeedImportStorage();
  if (storage.storageInstance && !isFeedStateHydrated()) {
    await hydrateFeedStateFromStorage(storage.storageInstance).catch(() => undefined);
  }
  setFeedOfflinePolicy(feedId, 'offline-full');
  if (!notebookIds?.length && !isFeedSubscribed(feedId)) {
    setFeedSubscribed(feedId, true);
  }
  await flushFeedStatePersistence();
  return syncFeedSource(feedId, {
    ...deps,
    offlinePolicy: 'offline-full',
    notebookIds,
    preserveSubscriptionState: Boolean(notebookIds?.length),
  });
}

/**
 * Download a single Notebook (`notebook.<slug>`) for full offline use while
 * keeping sibling notebooks in `Online index` mode.
 */
export async function downloadNotebookOffline(
  feedId: string,
  chunkId: string,
  deps: FeedSyncDeps & { knownChunkIds?: readonly string[] } = {},
): Promise<FeedSyncOutcome> {
  const storage = deps.storage ?? mainThreadFeedImportStorage();
  if (storage.storageInstance && !isFeedStateHydrated()) {
    await hydrateFeedStateFromStorage(storage.storageInstance).catch(() => undefined);
  }
  const wasNotebookSubscribed = isNotebookSubscribed(feedId, chunkId);
  if (!wasNotebookSubscribed) {
    setNotebookSubscribed(feedId, chunkId, true, deps.knownChunkIds);
  }
  setNotebookOffline(feedId, chunkId, true, deps.knownChunkIds);
  await flushFeedStatePersistence();
  const outcome = await syncFeedSource(feedId, {
    ...deps,
    offlinePolicy: 'offline-full',
    notebookIds: [chunkId],
    preserveSubscriptionState: true,
    force: true,
  });
  if (outcome === 'error') {
    setNotebookOffline(feedId, chunkId, false, deps.knownChunkIds);
    if (!wasNotebookSubscribed) {
      setNotebookSubscribed(feedId, chunkId, false, deps.knownChunkIds);
    }
    await flushFeedStatePersistence();
  }
  return outcome;
}

/**
 * Remove offline chunk cache for a single Notebook while keeping its
 * subscription, lightweight `NotebookIndex`, and `property_overrides` intact.
 */
export async function removeNotebookOffline(
  feedId: string,
  chunkId: string,
  deps: FeedSyncDeps & { knownChunkIds?: readonly string[] } = {},
): Promise<{ deleted: number; preservedPinned: number }> {
  const storage = deps.storage ?? mainThreadFeedImportStorage();
  if (storage.storageInstance && !isFeedStateHydrated()) {
    await hydrateFeedStateFromStorage(storage.storageInstance).catch(() => undefined);
  }
  setNotebookOffline(feedId, chunkId, false, deps.knownChunkIds);
  await flushFeedStatePersistence();

  const meta = await storage.getSeedMeta(seedMetaKey(feedId));
  if (!meta || !meta.chunks[chunkId]) {
    return { deleted: 0, preservedPinned: 0 };
  }
  const nextChunks = { ...meta.chunks };
  delete nextChunks[chunkId];
  const nextMeta: SeedMetaRecord = { ...meta, chunks: nextChunks, importedAt: Date.now() };
  const manifest: SeedManifest = {
    schema: SEED_SCHEMA,
    version: meta.seedVersion || 1,
    builtAt: meta.builtAt || new Date(0).toISOString(),
    chunks: [],
  };
  const res = await storage.applyChunk({
    chunkId,
    rows: [],
    manifest,
    expectedMeta: meta,
    meta: nextMeta,
  });
  invalidateSeedContent();
  defaultBroadcast({ kind: 'seed-removed', source: feedId });
  return { deleted: res.deleted, preservedPinned: res.preservedPinned ?? 0 };
}

/**
 * Targeted single-notebook sync: updates only the requested notebook without
 * promoting a partial feed to a full-feed subscription.
 */
export async function syncNotebook(feedId: string, chunkId: string, deps: FeedSyncDeps = {}): Promise<FeedSyncOutcome> {
  const policy = deps.offlinePolicy ?? getFeedOfflinePolicy(feedId);
  return syncFeedSource(feedId, {
    ...deps,
    priority: deps.priority ?? 'P1',
    offlinePolicy: policy,
    notebookIds: [chunkId],
    preserveSubscriptionState: true,
    force: policy === 'offline-full' ? true : deps.force,
  });
}

/**
 * Subscribe or unsubscribe an individual notebook from a feed.
 * Subscribing syncs the notebook index (or chunk if offline-full);
 * unsubscribing immediately removes unpinned cached/seed notes while preserving
 * `session-pinned` or `sessions`-attached copies.
 */
export async function toggleNotebookSubscription(
  feedId: string,
  chunkId: string,
  subscribed: boolean,
  deps: FeedSyncDeps = {},
): Promise<{ deleted?: number; preservedPinned?: number; outcome?: FeedSyncOutcome }> {
  const storage = deps.storage ?? mainThreadFeedImportStorage();
  if (storage.storageInstance && !isFeedStateHydrated()) {
    await hydrateFeedStateFromStorage(storage.storageInstance).catch(() => undefined);
  }
  // WW-304: fold decisions inside setNotebookSubscribed need the feed's real
  // notebook set (the published manifest), not the small static registry.
  // Without it, checking one manifest-only notebook makes every sibling look
  // subscribed and folds `all[feedId] = true` — flipping all checkboxes.
  const manifest = await readFeedCatalogManifest(feedId, deps.storage?.storageInstance);
  const knownChunkIds = deps.knownChunkIds ?? manifestNotebookChunkIds(manifest);
  if (subscribed) {
    setNotebookSubscribed(feedId, chunkId, true, knownChunkIds);
    await flushFeedStatePersistence();
    const policy = deps.offlinePolicy ?? getFeedOfflinePolicy(feedId);
    const outcome = await syncFeedSource(feedId, {
      ...deps,
      offlinePolicy: policy,
      notebookIds: [chunkId],
      preserveSubscriptionState: true,
      force: policy === 'offline-full' ? true : deps.force,
    });
    return { outcome };
  } else {
    setNotebookSubscribed(feedId, chunkId, false, knownChunkIds);
    await flushFeedStatePersistence();
    await storage.deleteMeta?.(feedIndexMetaKey(feedId, chunkId)).catch(() => undefined);

    const meta = await storage.getSeedMeta(seedMetaKey(feedId));
    if (!meta || !meta.chunks[chunkId]) {
      const cachedSweep = (await storage.removeNotebookContent?.(feedId, chunkId)) ?? {
        deleted: 0,
        preservedPinned: 0,
      };
      if (cachedSweep.deleted > 0 || cachedSweep.preservedPinned > 0) {
        invalidateSeedContent();
        const effortRegistry = getAppEffortRegistry();
        if (effortRegistry.isInitialized()) await hydrateAppEffortRegistry(effortRegistry);
        const equipmentRegistry = getAppEquipmentRegistry();
        if (equipmentRegistry.isInitialized()) await hydrateAppEquipmentRegistry(equipmentRegistry);
        defaultBroadcast({ kind: 'seed-removed', source: feedId });
      }
      return {
        deleted: cachedSweep.deleted,
        preservedPinned: cachedSweep.preservedPinned,
      };
    }
    const nextChunks = { ...meta.chunks };
    delete nextChunks[chunkId];
    if (Object.keys(nextChunks).length === 0) {
      const removed = await storage.removeSourceContent(meta);
      invalidateSeedContent();
      const effortRegistry = getAppEffortRegistry();
      if (effortRegistry.isInitialized()) await hydrateAppEffortRegistry(effortRegistry);
      const equipmentRegistry = getAppEquipmentRegistry();
      if (equipmentRegistry.isInitialized()) await hydrateAppEquipmentRegistry(equipmentRegistry);
      defaultBroadcast({ kind: 'seed-removed', source: feedId });
      return { deleted: removed.deleted, preservedPinned: removed.preservedPinned };
    }
    const nextMeta = { ...meta, chunks: nextChunks, importedAt: Date.now() };
    const manifest: SeedManifest = {
      schema: SEED_SCHEMA,
      version: meta.seedVersion,
      builtAt: meta.builtAt,
      chunks: [],
    };
    const res = await storage.applyChunk({
      chunkId,
      rows: [],
      manifest,
      expectedMeta: meta,
      meta: nextMeta,
    });
    const extraCachedSweep = (await storage.removeNotebookContent?.(feedId, chunkId)) ?? {
      deleted: 0,
      preservedPinned: 0,
    };
    invalidateSeedContent();
    const effortRegistry = getAppEffortRegistry();
    if (effortRegistry.isInitialized()) await hydrateAppEffortRegistry(effortRegistry);
    const equipmentRegistry = getAppEquipmentRegistry();
    if (equipmentRegistry.isInitialized()) await hydrateAppEquipmentRegistry(equipmentRegistry);
    defaultBroadcast({ kind: 'seed-removed', source: feedId });
    return {
      deleted: res.deleted + extraCachedSweep.deleted,
      preservedPinned: (res.preservedPinned ?? 0) + extraCachedSweep.preservedPinned,
    };
  }
}

// ── Unsubscribe / delete (exact checkpoint ownership) ──────────────────────

/**
 * Remove one source's imported content and checkpoint, and stop its
 * subscription and auto-sync — keeping the source row and its config for a
 * later Subscribe. Preserves `session-pinned` and `sessions`-attached notes.
 */
export async function unsubscribeFeedSource(
  id: string,
  deps: Pick<FeedSyncDeps, 'storage'> = {},
): Promise<{ deleted: number; preservedPinned?: number }> {
  if (id === 'core') return { deleted: 0, preservedPinned: 0 };
  const storage = deps.storage ?? mainThreadFeedImportStorage();
  if (storage.storageInstance && !isFeedStateHydrated()) {
    await hydrateFeedStateFromStorage(storage.storageInstance).catch(() => undefined);
  }
  const meta = await storage.getSeedMeta(seedMetaKey(id));
  const res = storage.removeSourceContentById
    ? await storage.removeSourceContentById(id)
    : meta
      ? await storage.removeSourceContent(meta)
      : { deleted: 0, preservedPinned: 0 };
  setFeedSubscribed(id, false);
  setFeedAutoSync(id, false);
  await flushFeedStatePersistence();
  clearFeedSourceUpdate(id);
  invalidateSeedContent();
  const effortRegistry = getAppEffortRegistry();
  if (effortRegistry.isInitialized()) await hydrateAppEffortRegistry(effortRegistry);
  const equipmentRegistry = getAppEquipmentRegistry();
  if (equipmentRegistry.isInitialized()) await hydrateAppEquipmentRegistry(equipmentRegistry);
  defaultBroadcast({ kind: 'seed-removed', source: id });
  return { deleted: res.deleted, preservedPinned: res.preservedPinned };
}

/**
 * Unsubscribe AND remove the source entry: a custom source leaves the
 * registry; a built-in catalog row is hidden (its config lives in code).
 * Core is protected — deleting the app's own feed is a no-op.
 */
export async function deleteFeedSource(
  id: string,
  deps: Pick<FeedSyncDeps, 'storage'> = {},
): Promise<{ deleted: number; preservedPinned?: number }> {
  if (id === 'core') return { deleted: 0, preservedPinned: 0 };
  const storage = deps.storage ?? mainThreadFeedImportStorage();
  const result = await unsubscribeFeedSource(id, deps);
  await storage.deleteMeta?.(`catalog:${id}`).catch(() => undefined);
  if (customFeedSources().some((s) => s.id === id)) removeCustomFeedSource(id);
  else hideFeedSourceRow(id);
  await flushFeedStatePersistence();
  return result;
}

export interface FeedCoverage {
  /** At least one boot-auto source (the bundled core) has a checkpoint. */
  coreImported: boolean;
  /** At least one manual library (community / custom) has a checkpoint. */
  libraryImported: boolean;
}

interface CatalogMetaLike {
  manifest?: { version?: number };
}

/**
 * Single source of truth for whether a feed source has already been synced:
 *  - `offline-full` (and `core`) requires a `seed:<id>` checkpoint with `seedVersion > 0`;
 *  - `index-only` subscribed feeds are synced once `catalog:<id>` holds a valid manifest (`version > 0`),
 *    even without a `seed:<id>` checkpoint (WW-177).
 */
export async function isFeedSourceSynced(
  spec: Pick<FeedSourceSpec, 'id'>,
  storage: FeedImportStorage,
  metaByKey?: ReadonlyMap<string, unknown>,
): Promise<boolean> {
  const seedKey = seedMetaKey(spec.id);
  const seedMeta = (metaByKey
    ? metaByKey.get(seedKey)
    : await storage.getSeedMeta(seedKey)) as { seedVersion?: number } | undefined;
  if (seedMeta && (seedMeta.seedVersion ?? 0) > 0) return true;

  if (spec.id !== 'core' && getFeedOfflinePolicy(spec.id) === 'index-only' && isFeedSubscribed(spec.id)) {
    const catalogKey = `catalog:${spec.id}`;
    const catalogMeta = (metaByKey
      ? metaByKey.get(catalogKey)
      : await storage.getMeta?.<CatalogMetaLike>(catalogKey)) as CatalogMetaLike | undefined;
    if (catalogMeta && (catalogMeta.manifest?.version ?? 0) > 0) return true;
  }
  return false;
}

/**
 * Local-only coverage probe for the /catalogs and /feeds empty-library
 * notice: reads the per-source checkpoints without touching the network —
 * the banner must render instantly and work offline.
 */
export async function readFeedCoverage(deps: Pick<FeedSyncDeps, 'sources' | 'storage'> = {}): Promise<FeedCoverage> {
  const storage = deps.storage ?? mainThreadFeedImportStorage();
  if (storage.storageInstance && !isFeedStateHydrated()) {
    await hydrateFeedStateFromStorage(storage.storageInstance).catch(() => undefined);
  }
  let coreImported = false;
  let libraryImported = false;
  const sources = deps.sources ?? defaultFeedSources();
  if (storage.getAllMeta) {
    try {
      const allMeta = await storage.getAllMeta();
      const byKey = new Map<string, unknown>();
      for (const row of allMeta) {
        if (row && typeof row === 'object' && 'key' in row && typeof (row as { key?: unknown }).key === 'string') {
          byKey.set((row as { key: string }).key, row);
        }
      }
      for (const spec of sources) {
        if (!(await isFeedSourceSynced(spec, storage, byKey))) continue;
        if (spec.autoImport === false) libraryImported = true;
        else coreImported = true;
      }
      return { coreImported, libraryImported };
    } catch {
      // Fall through to per-source probes on minimal mocks.
    }
  }
  await Promise.all(sources.map(async (spec) => {
    try {
      if (!(await isFeedSourceSynced(spec, storage))) return;
      if (spec.autoImport === false) libraryImported = true;
      else coreImported = true;
    } catch {
      // Unreadable provider: coverage unknown — reported as not imported.
    }
  }));
  return { coreImported, libraryImported };
}

/**
 * Probe specifically for the bundled core source's checkpoint. Unlike
 * readFeedCoverage (which flips coreImported for ANY non-disabled auto-import
 * source), this accurately gates the initial boot population of the core corpus.
 */
export async function isCoreFeedImported(deps: Pick<FeedSyncDeps, 'storage'> = {}): Promise<boolean> {
  const storage = deps.storage ?? mainThreadFeedImportStorage();
  try {
    const meta = await storage.getSeedMeta(seedMetaKey('core'));
    return (meta?.seedVersion ?? 0) > 0;
  } catch {
    return false;
  }
}

/**
 * Per-source local + remote feed versions for the Settings status card and
 * catalog management. Validates each fetched manifest and records the check
 * time; counts/bytes come from the validated manifest (0 when unreachable).
 */
export async function readFeedStatus(deps: FeedSyncDeps = {}): Promise<FeedStatus> {
  const storage = deps.storage ?? mainThreadFeedImportStorage();
  if (storage.storageInstance && !isFeedStateHydrated()) {
    await hydrateFeedStateFromStorage(storage.storageInstance).catch(() => undefined);
  }
  const activeProbe = deps.probe === true;
  const sources = await Promise.all(
    (deps.sources ?? defaultFeedSources()).map(async (spec) => {
      const stored = await storage.getSeedMeta(seedMetaKey(spec.id));
      let remote: FeedSourceStatus['remote'] = null;
      let remoteError: string | null = null;
      let manifest: SeedManifest | null = null;
      let repositoryUrl = spec.repositoryUrl;

      const cachedCatalog = await readFeedCatalogManifest(spec.id, storage.storageInstance);
      if (cachedCatalog) {
        manifest = cachedCatalog;
        remote = { version: manifest.version, schema: manifest.schema, builtAt: manifest.builtAt };
        repositoryUrl ??= safeRepositoryUrl(manifest.repositoryUrl ?? '') ?? undefined;
      }

      if (activeProbe) {
        try {
          manifest = assertManifest(await spec.source.fetchManifest());
          remote = { version: manifest.version, schema: manifest.schema, builtAt: manifest.builtAt };
          // A feed may publish its repository link only in the manifest —
          // the registry entry is not required to carry it.
          repositoryUrl ??= safeRepositoryUrl(manifest.repositoryUrl ?? '') ?? undefined;
          await saveFeedCatalogManifest(spec.id, manifest, storage.storageInstance);
          markFeedChecked(spec.id, (deps.now ?? Date.now)());
          remoteError = null;
        } catch (err) {
          remoteError = err instanceof Error ? err.message : String(err);
        }
      }

      const notebooks = feedNotebookStatuses(spec.id, manifest, stored);
      const indexBytes = manifest?.indexBytes ?? notebooks.reduce((n, nb) => n + (nb.indexBytes ?? 0), 0);
      const manifestChunks = manifest?.chunks;
      const chunkBytes =
        manifest?.chunkBytes ??
        (manifestChunks?.length
          ? manifestChunks.reduce((n, c) => n + (c.bytes ?? 0), 0)
          : notebooks.reduce((n, nb) => n + (nb.chunkBytes ?? 0), 0));
      const policy = getFeedOfflinePolicy(spec.id);
      const subscribed = isFeedSubscribed(spec.id);

      let indexCachedCount = 0;
      let indexUpToDate = false;
      if (subscribed && policy === 'index-only') {
        const prevHeadRecord = await storage.getMeta?.<StoredFeedHeadMeta>(feedHeadMetaKey(spec.id))
          .catch(() => undefined);
        let head: FeedHeadManifest | null = prevHeadRecord?.head ?? null;

        if (activeProbe && manifest && !remoteError) {
          try {
            const headProbe = await tryFetchFeedHead(
              { source: spec.source, url: spec.url, fetchImpl: deps.fetchImpl },
              prevHeadRecord?.etag,
              false,
            );
            if (headProbe && !headProbe.notModified && headProbe.head) {
              head = headProbe.head;
              await storage.putMeta?.({
                key: feedHeadMetaKey(spec.id),
                feedId: spec.id,
                ...(headProbe.etag ? { etag: headProbe.etag } : {}),
                head,
                updatedAt: (deps.now ?? Date.now)(),
              }).catch(() => undefined);
            }
          } catch {
            // Tolerate head.json probe errors — evaluateIndexOnlyFreshness falls back to manifestSha256.
          }
        }

        const subNbs = getSubscribedNotebooks(spec.id);
        const subSet = subNbs ? new Set(subNbs.map((id) => normalizeNotebookChunkId(id))) : null;
        const targetNbs =
          manifest?.notebooks?.filter((nb) => !subSet || subSet.has(normalizeNotebookChunkId(nb.notebookId))) ?? [];
        const cachedByNotebookId = new Map<string, StoredNotebookIndexMeta | undefined>();
        await Promise.all(
          targetNbs.map(async (nb) => {
            const normalizedId = normalizeNotebookChunkId(nb.notebookId);
            let cached = await storage.getMeta?.<StoredNotebookIndexMeta>(feedIndexMetaKey(spec.id, normalizedId))
              .catch(() => undefined);
            if (!cached && normalizedId !== nb.notebookId) {
              cached = await storage.getMeta?.<StoredNotebookIndexMeta>(feedIndexMetaKey(spec.id, nb.notebookId))
                .catch(() => undefined);
            }
            cachedByNotebookId.set(normalizedId, cached);
          }),
        );

        const freshness = evaluateIndexOnlyFreshness({
          manifest: manifest ?? undefined,
          head,
          subscribedNotebookIds: subNbs,
          cachedByNotebookId,
        });
        indexCachedCount = freshness.cachedCount;
        if (remote && freshness.targetCount > 0) {
          indexUpToDate = freshness.upToDate;
        } else if (cachedCatalog && indexCachedCount > 0 && !remoteError) {
          indexUpToDate = true;
        }
      }

      const offlineUpToDate =
        stored != null && remote != null && stored.schema === SEED_SCHEMA && stored.seedVersion === remote.version;
      const hasNotebookIndexes = Array.isArray(manifest?.notebooks) && manifest.notebooks.length > 0;
      const upToDate =
        policy === 'index-only' && subscribed && hasNotebookIndexes
          ? indexUpToDate
          : offlineUpToDate;
      const indexed =
        (stored?.seedVersion ?? 0) > 0 ||
        indexCachedCount > 0 ||
        Boolean(subscribed && cachedCatalog && (cachedCatalog.version ?? 0) > 0);

      return {
        id: spec.id,
        label: spec.label,
        url: spec.url,
        ...(repositoryUrl ? { repositoryUrl } : {}),
        ...(spec.description ? { description: spec.description } : {}),
        autoImport: spec.autoImport !== false,
        notebooks,
        stored: stored
          ? { version: stored.seedVersion, schema: stored.schema, builtAt: stored.builtAt, importedAt: stored.importedAt }
          : null,
        remote,
        remoteError,
        upToDate,
        indexed,
        count: notebooks.reduce((n, notebook) => n + notebook.count, 0),
        bytes: notebooks.reduce((n, notebook) => n + notebook.bytes, 0),
        indexBytes,
        chunkBytes,
        hasOfflineChunks: (manifest?.chunks?.length ?? 0) > 0 || chunkBytes > 0,
        offlinePolicy: policy,
        offlineNotebookIds: getOfflineNotebooks(spec.id),
        checkedAt: feedCheckedAt(spec.id),
        subscribed,
        autoSync: isFeedAutoSync(spec.id),
      };
    }),
  );
  if (activeProbe) await flushFeedStatePersistence();
  return { sources };
}

/** A feed's notebooks from its published manifest (registry labels where we
 *  know the chunk), falling back to the registry when it is unreachable. */
function feedNotebookStatuses(
  feedId: string,
  manifest: SeedManifest | null,
  stored: SeedMetaRecord | undefined,
): FeedNotebookStatus[] {
  const byChunkId: Record<string, { id: string; label: string }> = {};
  for (const notebook of notebooksOfFeed(feedId)) byChunkId[notebook.chunkId] = notebook;
  if (manifest?.notebooks && manifest.notebooks.length > 0) {
    return manifest.notebooks.map((nb): FeedNotebookStatus => {
      const matchingChunk = manifest.chunks.find((c) => c.id === nb.notebookId);
      const chunkBytes = nb.chunkBytes ?? matchingChunk?.bytes;
      const offlineReady = Boolean(stored?.chunks[nb.notebookId]);
      return {
        id: byChunkId[nb.notebookId]?.id ?? nb.notebookId,
        label: nb.label || byChunkId[nb.notebookId]?.label || nb.notebookId,
        chunkId: nb.notebookId,
        count: nb.count,
        bytes: nb.bytes,
        ...(nb.indexBytes !== undefined ? { indexBytes: nb.indexBytes } : {}),
        ...(chunkBytes !== undefined ? { chunkBytes } : {}),
        ...(nb.overrideCount !== undefined ? { overrideCount: nb.overrideCount } : {}),
        ...(nb.overrideCounts !== undefined ? { overrideCounts: nb.overrideCounts } : {}),
        imported: offlineReady,
        offlineReady,
        offlineSelected: isNotebookOffline(feedId, nb.notebookId),
        subscribed: isNotebookSubscribed(feedId, nb.notebookId),
      };
    });
  }
  const published = (manifest?.chunks ?? []).map((chunk): FeedNotebookStatus => {
    const offlineReady = Boolean(stored?.chunks[chunk.id]);
    return {
      id: byChunkId[chunk.id]?.id ?? chunk.id,
      label: byChunkId[chunk.id]?.label ?? chunk.id,
      chunkId: chunk.id,
      count: chunk.count,
      bytes: chunk.bytes,
      chunkBytes: chunk.bytes,
      imported: offlineReady,
      offlineReady,
      offlineSelected: isNotebookOffline(feedId, chunk.id),
      subscribed: isNotebookSubscribed(feedId, chunk.id),
    };
  });
  if (published.length > 0) return published;
  return notebooksOfFeed(feedId).map((notebook): FeedNotebookStatus => {
    const offlineReady = Boolean(stored?.chunks[notebook.chunkId]);
    return {
      id: notebook.id,
      label: notebook.label,
      chunkId: notebook.chunkId,
      count: 0,
      bytes: 0,
      imported: offlineReady,
      offlineReady,
      offlineSelected: isNotebookOffline(feedId, notebook.chunkId),
      subscribed: isNotebookSubscribed(feedId, notebook.chunkId),
    };
  });
}

/**
 * One-time checkpoint adoption (pre-seed-unit builds): those builds synced
 * one notebook at a time, so the rows and their exact ownership live in
 * per-notebook checkpoints (`seed:community-<slug>`). Each seed's notebook
 * records fold into the seed's own checkpoint — union of chunks and note ids,
 * highest published version — so a returning reader keeps the imported
 * content, the ownership that lets Unsubscribe remove exactly it, and the
 * "already imported" state, without re-downloading a chunk. Blanks the folded
 * records so ownership never lives in two places; runs before the
 * subscription migration, which probes the seed checkpoint.
 */
export async function adoptLegacyFeedCheckpoints(deps: Pick<FeedSyncDeps, 'storage'> = {}): Promise<number> {
  const storage = deps.storage ?? mainThreadFeedImportStorage();
  // Read all meta records once instead of ~47 sequential per-feed/per-notebook
  // IndexedDB transactions on every cold boot and reload (WW-036).
  let metaByKey: Map<string, SeedMetaRecord> | null = null;
  if (storage.getAllMeta) {
    try {
      const allMeta = await storage.getAllMeta();
      metaByKey = new Map<string, SeedMetaRecord>();
      for (const row of allMeta) {
        if (row && typeof row === 'object' && 'key' in row && typeof (row as { key?: unknown }).key === 'string') {
          metaByKey.set((row as { key: string }).key, row as SeedMetaRecord);
        }
      }
    } catch {
      metaByKey = null;
    }
  }
  const readSeedMeta = async (key: string): Promise<SeedMetaRecord | undefined> =>
    metaByKey ? metaByKey.get(key) : storage.getSeedMeta(key);

  let adopted = 0;
  for (const seed of FEED_SOURCES) {
    const metaKey = seedMetaKey(seed.id);
    try {
      const existing = await readSeedMeta(metaKey);
      if (existing && existing.seedVersion > 0) continue;
      const legacy: SeedMetaRecord[] = [];
      for (const notebook of notebooksOfFeed(seed.id)) {
        if (notebook.id === seed.id) continue;
        const meta = await readSeedMeta(seedMetaKey(notebook.id));
        if (meta && meta.seedVersion > 0) legacy.push(meta);
      }
      if (legacy.length === 0) continue;
      const newest = legacy.reduce((a, b) => (b.seedVersion > a.seedVersion ? b : a));
      // The tier belongs to the seed, not to one folded notebook — take it
      // from whichever record carries it.
      const tier = legacy.find((meta) => meta.tier)?.tier;
      const merged: SeedMetaRecord = {
        key: metaKey,
        schema: newest.schema,
        seedVersion: newest.seedVersion,
        builtAt: newest.builtAt,
        importedAt: Math.max(...legacy.map((meta) => meta.importedAt)),
        chunks: Object.assign({}, ...legacy.map((meta) => meta.chunks)),
        ...(tier ? { tier } : {}),
        claim: null,
      };
      await storage.putSeedMeta(merged, existing ?? null);
      for (const meta of legacy) {
        await storage.putSeedMeta({ ...meta, seedVersion: 0, chunks: {}, claim: null }, meta);
      }
      adopted += 1;
    } catch (err) {
      console.warn(`[feedSync] legacy checkpoint adoption failed for ${seed.id}`, err);
    }
  }
  return adopted;
}

/**
 * One-time repair for notes imported before the feed stamp existed: the
 * import path now records which feed delivered a note, but notes already in
 * Storage carry only the seed stamps. The checkpoints say which feed
 * delivered them — the repair reads the checkpoint memberships and stamps
 * the still-unstamped, seed-delivered notes, without republishing anything
 * and without touching a note the user owns. Idempotent: a stamped note is
 * never stamped again. Returns the number of notes stamped.
 */
export const MIGRATION_FEED_PROVENANCE_KEY = 'migration:feedProvenance:v1';
export const MIGRATION_NOTEBOOK_VOCAB_KEY = 'migration:notebookVocabulary:v1';

export async function adoptFeedProvenance(deps: Pick<FeedSyncDeps, 'storage'> = {}): Promise<number> {
  const storage = deps.storage ?? mainThreadFeedImportStorage();
  if (storage.getMeta) {
    const marker = await storage.getMeta<{ done?: boolean }>(MIGRATION_FEED_PROVENANCE_KEY).catch(() => undefined);
    if (marker?.done) return 0;
  }
  const repaired = await storage.backfillFeedProvenance();
  if (storage.putMeta) {
    await storage.putMeta({ key: MIGRATION_FEED_PROVENANCE_KEY, done: true, completedAt: Date.now() }).catch(() => undefined);
  }
  return repaired;
}

/**
 * One-time migration of the retired collection/feed wire identities to the
 * notebook vocabulary (ticket 12): checkpoint chunk keys plus the source
 * identities on note rows and their block projections/links. Idempotent —
 * re-runs write nothing. Must run BEFORE any sync against a
 * notebook-vocabulary manifest so the checkpoint membership names the new
 * chunk ids. Returns the number of rows rewritten.
 */
export async function adoptNotebookVocabulary(deps: Pick<FeedSyncDeps, 'storage'> = {}): Promise<number> {
  const storage = deps.storage ?? mainThreadFeedImportStorage();
  if (storage.getMeta) {
    const marker = await storage.getMeta<{ done?: boolean }>(MIGRATION_NOTEBOOK_VOCAB_KEY).catch(() => undefined);
    if (marker?.done) return 0;
  }
  const migrated = await storage.migrateNotebookVocabulary();
  if (storage.putMeta) {
    await storage.putMeta({ key: MIGRATION_NOTEBOOK_VOCAB_KEY, done: true, completedAt: Date.now() }).catch(() => undefined);
  }
  return migrated;
}

/**
 * One-time upgrade for the retired remote Core Registry: builds before the
 * unification synced `wod-wiki-seed-core` into a `seed:seed-core` checkpoint
 * (efforts/equipment/dashboards chunks). Those memberships fold into the
 * local core checkpoint, which is then invalidated (empty builtAt, claim
 * cleared — seedVersion PRESERVED so a returning user stays offline-ready;
 * the builtAt mismatch forces revalidation on the next sync that reaches
 * the manifest; a never-imported core keeps version 0) against the
 * authoritative local corpus — rows the corpus dropped are swept, rows it
 * still publishes are reclaimed, user edits always win.
 * Core is invalidated BEFORE the legacy record is blanked: a crash in
 * between just re-runs the migration on the next boot, while the reverse
 * order could blank the only copy of the memberships. Notes are never
 * touched. Idempotent: the legacy record is blanked to the emptySeedMeta
 * shape via the putSeedMeta CAS, so a re-run finds nothing to upgrade.
 */
export async function adoptLegacyCoreRegistryCheckpoint(deps: Pick<FeedSyncDeps, 'storage'> = {}): Promise<boolean> {
  const storage = deps.storage ?? mainThreadFeedImportStorage();
  const legacyKey = seedMetaKey('seed-core');
  const legacy = await storage.getSeedMeta(legacyKey);
  // Older checkpoints may omit chunks; normalize before reading it.
  const legacyChunks = legacy?.chunks ?? {};
  // Skip only an actually blank checkpoint: a crashed sync can leave
  // seedVersion 0 with real memberships (and a claim) that must still fold.
  if (!legacy || (legacy.seedVersion <= 0 && Object.keys(legacyChunks).length === 0 && !legacy.claim)) return false;
  const coreKey = seedMetaKey('core');
  const core = await storage.getSeedMeta(coreKey);
  // Core keeps every membership it has; the registry's chunks fold in — a
  // chunk both own unions its note ids so neither build's rows lose ownership.
  // noteIds is optional on older checkpoints; normalize before spreading.
  const chunks: SeedMetaRecord['chunks'] = { ...core?.chunks };
  for (const [chunkId, membership] of Object.entries(legacyChunks)) {
    const existing = chunks[chunkId];
    chunks[chunkId] = existing
      ? { sha256: existing.sha256, noteIds: [...new Set([...(existing.noteIds ?? []), ...(membership.noteIds ?? [])])] }
      : { ...membership, noteIds: membership.noteIds ?? [] };
  }
  const invalidated: SeedMetaRecord = core
    ? { ...core, builtAt: '', claim: null, chunks }
    : { ...emptySeedMeta(coreKey), chunks };
  await storage.putSeedMeta(invalidated, core ?? null);
  await storage.putSeedMeta(emptySeedMeta(legacyKey), legacy);
  return true;
}
