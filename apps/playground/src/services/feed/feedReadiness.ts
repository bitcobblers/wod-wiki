/**
 * feedReadiness — the app-side "vault is queryable" signal.
 *
 * feedSync reports what one sync ATTEMPT did; vault-querying surfaces (the
 * journal/library streams, the root route gate) need to know when querying
 * is safe. The gate is opt-in: 'idle' until a sync starts — unit tests and
 * feed-disabled contexts stay ungated, preserving today's behavior — then
 * 'preparing' while an import can still land rows, and 'ready' once it
 * settles. 'error' ungates too: locally stored rows may still exist, and a
 * permanently empty stream is a worse dead end than an honest one.
 *
 * The multi-tab case matters: 'busy' means a SIBLING tab holds the import
 * claim. We listen for its 'seed-imported' broadcast and re-attempt after
 * the claim TTL — converging to 'ready' whether the sibling finished
 * (fast path → 'current') or crashed (this tab imports instead).
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import { SEED_BROADCAST_CHANNEL, seedMetaKey } from '@/types/seed';
import { subscribeSyncActivity } from '@/services/syncActivity';
import { markBootMilestone } from '@/services/bootDiagnostics';
import {
  adoptFeedProvenance,
  adoptLegacyFeedCheckpoints,
  adoptNotebookVocabulary,
  defaultFeedSources,
  isFeedImportEnabled,
  isFeedSourceSynced,
  MIGRATION_FEED_PROVENANCE_KEY,
  MIGRATION_NOTEBOOK_VOCAB_KEY,
  readFeedCoverage,
  runBootFeedSync,
  SEED_CLAIM_TTL_MS,
  subscribeFeedUpdates,
  type FeedSyncDeps,
  type FeedSyncOutcome,
  type FeedSyncProgress,
} from './feedSync';
import type { FeedImportStorage } from './FeedImportStorage';
import { mainThreadFeedImportStorage } from './feedStorageDefault';
import {
  getFeedOfflinePolicy,
  hydrateFeedStateFromStorage,
  isFeedAutoSync,
  isFeedSubscribed,
  migrateFeedSubscriptions,
  subscribeFeedSubscriptions,
} from './feedSubscriptions';
import { ensurePlaygroundDefaultSubscriptions } from './playgroundFeedBootstrap';
export type FeedReadiness = 'preparing' | 'ready' | 'error';

/** Busy-retry timer handle — browser numbers and Bun timers differ. */
type RetryTimer = ReturnType<typeof setTimeout>;

type GateState = 'idle' | FeedReadiness;

let state: GateState = 'idle';
let progress: FeedSyncProgress | null = null;
let bootImportPending = false;
let activeImportCount = 0;
let activeImportLabel: string | null = null;
let freshBootImporting = false;
let feedImportEpoch = 0;
const listeners = new Set<() => void>();
let busyRetryTimer: RetryTimer | null = null;
let busyChannel: BroadcastChannel | null = null;

function notify(): void {
  for (const listener of listeners) listener();
}

// CI/e2e diagnostics: trace captures record <html> attributes, so the gate
// state and the last sync outcome surface there instead of a window handle.
// The outcome is removed when an attempt starts.
function reflectState(next: GateState): void {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.feedState = next;
}

function reflectOutcome(next: FeedSyncOutcome | null): void {
  if (typeof document === 'undefined') return;
  if (next === null) delete document.documentElement.dataset.feedOutcome;
  else document.documentElement.dataset.feedOutcome = next;
}

function reflectImportPending(next: boolean): void {
  if (typeof document === 'undefined') return;
  if (!next) delete document.documentElement.dataset.feedImportPending;
  else document.documentElement.dataset.feedImportPending = 'true';
}

reflectState(state); // 'idle' visible from module load: bootstrap-not-run vs never-settled

function setState(next: GateState): void {
  if (state === next) return;
  state = next;
  reflectState(next);
  notify();
}

function setBootImportPending(next: boolean): void {
  if (bootImportPending === next) return;
  const prevEffective = bootImportPending || activeImportCount > 0;
  bootImportPending = next;
  const nextEffective = bootImportPending || activeImportCount > 0;
  reflectImportPending(nextEffective);
  if (prevEffective !== nextEffective) notify();
}

/**
 * Signal an active non-boot corpus/sample import (WW-019). Ref-counted so
 * overlapping operations never clear the indicator prematurely.
 */
export function beginImportActivity(label?: string): void {
  const prevEffective = bootImportPending || activeImportCount > 0;
  activeImportCount += 1;
  if (label !== undefined) activeImportLabel = label;
  const nextEffective = bootImportPending || activeImportCount > 0;
  reflectImportPending(nextEffective);
  if (!prevEffective || label !== undefined) notify();
}

export function endImportActivity(): void {
  if (activeImportCount === 0) return;
  const prevEffective = bootImportPending || activeImportCount > 0;
  activeImportCount = Math.max(0, activeImportCount - 1);
  if (activeImportCount === 0) {
    activeImportLabel = null;
    feedImportEpoch += 1;
  }
  const nextEffective = bootImportPending || activeImportCount > 0;
  reflectImportPending(nextEffective);
  if (prevEffective !== nextEffective || activeImportCount === 0) notify();
}

export function getActiveImportLabel(): string | null {
  return activeImportLabel;
}

export function useActiveImportLabel(): string | null {
  return useSyncExternalStore(subscribe, getActiveImportLabel);
}

function clearBusyWatch(): void {
  if (busyRetryTimer) {
    clearTimeout(busyRetryTimer);
    busyRetryTimer = null;
  }
  if (busyChannel) {
    busyChannel.close();
    busyChannel = null;
  }
}

/** Called with every progress event from the boot feed sync. */
export function markFeedSyncProgress(next: FeedSyncProgress): void {
  progress = next;
  notify();
}

/** Called from app bootstrap, before the boot feed sync. */
export function markFeedSyncStarted(): void {
  clearBusyWatch();
  reflectOutcome(null);
  const changedProgress = progress !== null;
  const changedPending = !bootImportPending;
  progress = null;
  bootImportPending = true;
  reflectImportPending(true);
  if (state === 'preparing') {
    if (changedProgress || changedPending) notify();
    return;
  }
  setState('preparing');
}

/**
 * Notification hook for first-paint corpus chunks.
 * Under the WW-019 single settled contract, `state` (`data-feed-state`) stays
 * `'preparing'` until `bootImportPending` clears so queries never run against a
 * half-imported vault; Home (`/`) renders unblocked via `AppRoutes`.
 */
export function markFeedFirstPaint(): void {
  feedImportEpoch += 1;
  if (state === 'preparing' && !bootImportPending && activeImportCount === 0) {
    setState('ready');
    return;
  }
  notify();
}

function settleAtomically(next: 'ready' | 'error'): void {
  const prevState = state;
  const prevEffective = bootImportPending || activeImportCount > 0;
  bootImportPending = false;
  state = next;
  const nextEffective = bootImportPending || activeImportCount > 0;
  reflectImportPending(nextEffective);
  reflectState(next);
  if (prevState !== next || prevEffective !== nextEffective) {
    notify();
  }
}

/** Called with the outcome of every boot feed sync attempt (including retries). */
export function markFeedSyncSettled(outcome: FeedSyncOutcome): void {
  reflectOutcome(outcome);
  switch (outcome) {
    case 'busy': {
      if (state !== 'preparing' && !bootImportPending) return;
      if (typeof BroadcastChannel !== 'undefined' && !busyChannel) {
        busyChannel = new BroadcastChannel(SEED_BROADCAST_CHANNEL);
        busyChannel.onmessage = (event) => {
          if ((event.data as { kind?: string } | null)?.kind === 'seed-imported') {
            clearBusyWatch();
            freshBootImporting = false;
            feedImportEpoch += 1;
            markBootMilestone('corpusReady');
            settleAtomically('ready');
          }
        };
      }
      busyRetryTimer = setTimeout(() => {
        void runBootFeedSync({ onProgress: markFeedSyncProgress }).then(markFeedSyncSettled);
      }, SEED_CLAIM_TTL_MS);
      break;
    }
    case 'error':
      clearBusyWatch();
      if (freshBootImporting) {
        setState('error');
      } else {
        settleAtomically('error');
      }
      break;
    default:
      clearBusyWatch();
      // WW-019: never flip data-feed-state to 'ready' while freshBootImporting
      // still holds bootImportPending=true.
      if (freshBootImporting) return;
      if (outcome === 'imported') {
        feedImportEpoch += 1;
      }
      if (outcome !== 'disabled') {
        markBootMilestone('corpusReady');
      }
      settleAtomically('ready');
      break;
  }
}

/** Non-reactive read of the gate ('idle' reports as 'ready' — ungated). */
export function getFeedReadiness(): FeedReadiness {
  return state === 'idle' ? 'ready' : state;
}

/** Non-reactive read of whether any boot or sample corpus import is running. */
export function isBootImportPending(): boolean {
  return bootImportPending || activeImportCount > 0;
}

/** Monotonic counter incremented ONLY when a real feed/sample import commits
 *  rows — never on returning-visitor 'current' boot checks (WW-036 / WW-154). */
export function getFeedImportEpoch(): number {
  return feedImportEpoch;
}

/** Non-reactive read of the latest boot progress event. */
export function getFeedSyncProgress(): FeedSyncProgress | null {
  return progress;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Reactive vault-readiness gate for vault-querying surfaces. */
export function useFeedReadiness(): FeedReadiness {
  return useSyncExternalStore(subscribe, getFeedReadiness);
}

/** Reactive indicator of whether background cold-boot corpus import is still running. */
export function useFeedImportPending(): boolean {
  return useSyncExternalStore(subscribe, isBootImportPending);
}

/** Reactive counter that bumps only when new corpus/sample rows commit. */
export function useFeedImportEpoch(): number {
  return useSyncExternalStore(subscribe, getFeedImportEpoch);
}

/** Reactive boot-progress surface for the corpus gate. */
export function useFeedSyncProgress(): FeedSyncProgress | null {
  return useSyncExternalStore(subscribe, getFeedSyncProgress);
}

/** Test-only: reset the gate to its 'idle' (ungated) state. */
export function resetFeedReadinessForTest(): void {
  clearBusyWatch();
  bootstrapPromise = null;
  progress = null;
  freshBootImporting = false;
  bootImportPending = false;
  activeImportCount = 0;
  activeImportLabel = null;
  feedImportEpoch = 0;
  state = 'idle';
  writeRemoteProbedSession(false);
  reflectState('idle');
  reflectOutcome(null);
  reflectImportPending(false);
  notify();
}

// ── Boot orchestrator ──────────────────────────────────────────────────────

let bootstrapPromise: Promise<void> | null = null;

/**
 * App-bootstrap feed entry point — App.tsx calls this once; StrictMode's
 * double effect is single-flighted on bootstrapPromise. A returning
 * visitor (core checkpoint present) ungates immediately and refreshes core
 * + subscribed feeds in the background — background outcomes never touch
 * the readiness gate. A first visit (no core checkpoint) gates: the gate
 * flips 'ready' the moment the core canvas chunk commits (first paint),
 * while the rest of the library keeps importing.
 */
export function startFeedBootstrap(deps: FeedSyncDeps = {}): Promise<void> {
  markBootMilestone('feedStart');
  // WW-019: hold the boot-import signal from the synchronous entry — the
  // checkpoint probes below are async IndexedDB reads, and the gate only
  // flips once they settle, which left early cold-boot imports invisible
  // to data-agent-status.
  if ((deps.isEnabled ?? isFeedImportEnabled)()) setBootImportPending(true);
  bootstrapPromise ??= runFeedBootstrap(deps).finally(() => {
    markBootMilestone('feedSettled');
  });
  return bootstrapPromise;
}

const OFFLINE_BOOT_PROBED_KEY = 'wodwiki.feedBootRemoteProbed';

function readRemoteProbedSession(): boolean {
  try {
    return typeof sessionStorage !== 'undefined' && sessionStorage.getItem(OFFLINE_BOOT_PROBED_KEY) === '1';
  } catch {
    return false;
  }
}

function writeRemoteProbedSession(probed: boolean): void {
  try {
    if (typeof sessionStorage === 'undefined') return;
    if (probed) sessionStorage.setItem(OFFLINE_BOOT_PROBED_KEY, '1');
    else sessionStorage.removeItem(OFFLINE_BOOT_PROBED_KEY);
  } catch {
    // Ignore storage unavailability
  }
}

/** True when a subscribed auto-sync feed still lacks its first checkpoint. */
async function hasUnimportedAutoSyncFeed(
  sources: NonNullable<FeedSyncDeps['sources']>,
  storage: NonNullable<FeedSyncDeps['storage']>,
  skipPreviouslyFailedRemote: boolean,
): Promise<boolean> {
  for (const s of sources) {
    if (s.id === 'core' || !isFeedSubscribed(s.id) || !isFeedAutoSync(s.id)) continue;
    try {
      // Index-only feeds write `catalog:<id>` + `feed:index:<id>:<nb>` instead
      // of `seed:<id>` (feedSyncCore.ts). Checking only `seed:<id>` permanently
      // tripped `freshBootImporting` on every returning cold load (WW-036).
      if (await isFeedSourceSynced(s, storage)) continue;
      // If an earlier boot in this same browser session already attempted
      // remote index-only feeds and they were unreachable (offline / blocked),
      // let them retry in the background without blocking data-agent-status.
      if (getFeedOfflinePolicy(s.id) === 'index-only' && skipPreviouslyFailedRemote) continue;
      return true;
    } catch {
      return true; // unreadable checkpoint — let the sync pass resurface the error
    }
  }
  return false;
}

/**
 * Detect a brand-new, completely empty profile database (zero notes and zero
 * meta rows) before hydration or sync writes to `meta`. Lets cold boots skip
 * legacy migration sweeps that have nothing to migrate (WW-036).
 */
export async function isEmptyColdDatabase(
  storage: Pick<FeedImportStorage, 'storageInstance'>,
): Promise<boolean> {
  const instance = storage.storageInstance;
  if (!instance) return false;
  try {
    const [noteCount, metaCount] = await Promise.all([
      instance.readonly('notes').count(),
      instance.readonly('meta').count(),
    ]);
    return noteCount === 0 && metaCount === 0;
  } catch {
    return false;
  }
}

async function runFeedBootstrap(deps: FeedSyncDeps): Promise<void> {
  const onProgress = (event: FeedSyncProgress): void => {
    markFeedSyncProgress(event);
    deps.onProgress?.(event);
  };
  const storage = deps.storage ?? mainThreadFeedImportStorage();
  const emptyColdDb = await isEmptyColdDatabase(storage);
  if (storage.storageInstance) {
    await hydrateFeedStateFromStorage(storage.storageInstance)
      .catch((err) => console.error('[feedSync] registry hydration failed', err));
  }
  const all = deps.sources ?? defaultFeedSources();
  if (emptyColdDb) {
    if (storage.putMeta) {
      const completedAt = Date.now();
      await Promise.all([
        storage.putMeta({ key: MIGRATION_NOTEBOOK_VOCAB_KEY, done: true, completedAt }).catch(() => undefined),
        storage.putMeta({ key: MIGRATION_FEED_PROVENANCE_KEY, done: true, completedAt }).catch(() => undefined),
      ]);
    }
  } else {
    // Pre-feed-unit per-notebook checkpoints fold into their feed's checkpoint
    // first: the subscription migration below probes feed checkpoints, and the
    // Retired collection/feed wire identities fold into the notebook
    // vocabulary BEFORE any checkpoint adoption or sync: the migration
    // renames chunk keys in place, and the legacy adoption below reads them.
    await adoptNotebookVocabulary(deps)
      .catch((err) => console.error('[feedSync] notebook vocabulary migration failed', err));
    // folded records are what make an already-imported feed read as imported.
    await adoptLegacyFeedCheckpoints(deps)
      .catch((err) => console.error('[feedSync] checkpoint adoption failed', err));
    // Prior imported feeds become subscriptions (explicit on/off wins).
    await migrateFeedSubscriptions(all, storage)
      .catch((err) => console.error('[feedSync] subscription migration failed', err));
  }
  ensurePlaygroundDefaultSubscriptions(all);
  let coreMeta;
  try {
    coreMeta = await storage.getSeedMeta(seedMetaKey('core'));
  } catch {
    coreMeta = undefined; // Provider unreadable — the sync run itself surfaces it.
  }
  const enabled = (deps.isEnabled ?? isFeedImportEnabled)();
  const fresh = !coreMeta || coreMeta.seedVersion <= 0;
  const skipPreviouslyFailedRemote = !deps.storage && !deps.force && readRemoteProbedSession();
  const hasPendingAutoSync = !fresh && await hasUnimportedAutoSyncFeed(all, storage, skipPreviouslyFailedRemote);
  if (enabled && (fresh || hasPendingAutoSync)) {
    freshBootImporting = true;
    markFeedSyncStarted();
  } else {
    markFeedSyncSettled('current');
  }
  if (!emptyColdDb) {
    // Notes imported before the feed stamp existed carry only the seed-side
    // stamps: the checkpoints say which feed delivered them, so the repair
    // needs no republication. It runs AFTER the gate decision — the first
    // paint never waits for it.
    await adoptFeedProvenance(deps)
      .catch((err) => console.error('[feedSync] feed provenance repair failed', err));
  }
  if (fresh) {
    try {
      const outcome = await runBootFeedSync({
        ...deps,
        sources: all,
        onProgress,
        onFirstPaint: () => markFeedFirstPaint(),
      });
      // Every page load owes subscribed catalogs their update check — on a
      // fresh browser ensurePlaygroundDefaultSubscriptions just enabled the
      // default sample feeds, whose initial import is part of the boot corpus.
      // Hold both gate ('preparing') and bootImportPending until all settle.
      if (
        outcome !== 'busy' &&
        outcome !== 'error' &&
        all.some((s) => s.id !== 'core' && isFeedSubscribed(s.id))
      ) {
        const subOutcome = await runBootFeedSync({ ...deps, sources: all.filter((s) => s.id !== 'core'), onProgress })
          .catch((err) => {
            console.error('[feedSync] background boot sync failed', err);
            return 'error' as const;
          });
        if (!deps.storage && subOutcome === 'error') writeRemoteProbedSession(true);
      }
      freshBootImporting = false;
      markFeedSyncSettled(outcome);
    } finally {
      if (freshBootImporting) {
        freshBootImporting = false;
        setBootImportPending(false);
      }
    }
    return;
  }
  // Returning visitor: if a newly subscribed auto-sync feed was pending,
  // hold the gate until it finishes; otherwise background refreshes keep the
  // settled gate untouched while yielding a macrotask so the active route's
  // initial readonly IDB reads settle before spawning the background feed
  // worker (WW-036 / WW-154). Every page load still runs its subscribed-feed
  // update check (FED-01 auto-sync & Update available detection).
  if (!freshBootImporting && !deps.storage && !deps.now && !deps.force) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  let bgOutcome: FeedSyncOutcome = 'current';
  try {
    bgOutcome = await runBootFeedSync({ ...deps, sources: all, onProgress })
      .catch((err) => {
        console.error('[feedSync] background boot sync failed', err);
        return 'error' as const;
      });
  } finally {
    if (freshBootImporting) {
      freshBootImporting = false;
      // Returning visitor already has `core` committed offline; background
      // external-feed errors must still surface via syncActivity without
      // flipping the app readiness gate to 'error'.
      markFeedSyncSettled(bgOutcome === 'error' ? 'current' : bgOutcome);
    } else if (bgOutcome === 'imported') {
      feedImportEpoch += 1;
      notify();
    }
  }
}

/**
 * Reactive "no manual library imported yet" probe for the /catalogs and
 * /feeds surfaces. Reads local checkpoints on mount and re-probes when sync
 * activity reports results, a 'seed-imported'/'seed-removed' broadcast
 * lands, or the background load check publishes its grouped catalog-updates
 * snapshot (no network — background runs stay silent in sync activity);
 * null until the read settles — callers render nothing while null. True
 * also when the provider is unreadable: the notice's Sync link leads to a
 * page that surfaces the actual error.
 */
export function useFeedLibraryMissing(): boolean | null {
  const [missing, setMissing] = useState<boolean | null>(null);
  useEffect(() => {
    let cancelled = false;
    let lastReadiness = state;
    let lastEpoch = feedImportEpoch;
    const probe = () => {
      readFeedCoverage()
        .then(c => { if (!cancelled) setMissing(!c.libraryImported); })
        .catch(() => { if (!cancelled) setMissing(true); });
    };
    probe();
    const unsubSync = subscribeSyncActivity(() => probe());
    const unsubUpdates = subscribeFeedUpdates(() => probe());
    const unsubSubs = subscribeFeedSubscriptions(() => probe());
    const unsubReadiness = subscribe(() => {
      if (state !== lastReadiness || feedImportEpoch !== lastEpoch) {
        lastReadiness = state;
        lastEpoch = feedImportEpoch;
        probe();
      }
    });
    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        channel = new BroadcastChannel(SEED_BROADCAST_CHANNEL);
        channel.onmessage = () => probe();
      } catch {
        // Local sync/update subscriptions still refresh without cross-tab messaging.
      }
    }
    return () => {
      cancelled = true;
      unsubSync();
      unsubUpdates();
      unsubSubs();
      unsubReadiness();
      channel?.close();
    };
  }, []);
  return missing;
}
