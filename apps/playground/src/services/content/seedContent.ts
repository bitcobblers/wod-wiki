/**
 * seedContent — the app-side read seam over the seeded corpus
 * (docs/prototypes/seed-data-unification.md § Module 3: Content reads
 * through Persistence).
 *
 * After the seed import, bundled-content reads load from IndexedDB through
 * here into `markdown/…`-keyed file maps cached per slot (full corpus +
 * individual `seedChunkId` chunks like `'canvas'`). Invalidations clear cache
 * lazily and coalesce reloads in a microtask **only** for slots with active
 * subscribers, eliminating eager `notes.getAll()` storms during feed sync.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { storageService } from '@/services/storage';
import { markBootMilestone } from '@/services/bootDiagnostics';
import { SEED_BROADCAST_CHANNEL } from '@/types/seed';
import { invalidateCorpusBlocks } from '@/services/content/staticBlockIndex';

export type SeedContentFiles = Record<string, string>;

interface SeedCacheSlot {
  readonly chunkId?: string;
  cache: SeedContentFiles | null;
  promise: Promise<SeedContentFiles> | null;
  epoch: number;
  readonly listeners: Set<() => void>;
  reloadScheduled: boolean;
  readonly subscribe: (listener: () => void) => () => void;
  readonly getSnapshot: () => SeedContentFiles | null;
}

const noopUnsubscribe = (): void => {};
const noopSubscribe = (): (() => void) => noopUnsubscribe;

function createSlot(chunkId?: string): SeedCacheSlot {
  const listeners = new Set<() => void>();
  const slot: SeedCacheSlot = {
    chunkId,
    cache: null,
    promise: null,
    epoch: 0,
    listeners,
    reloadScheduled: false,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot() {
      return slot.cache;
    },
  };
  return slot;
}

const fullSlot = createSlot();
const chunkSlots = new Map<string, SeedCacheSlot>();
const invalidationListeners = new Set<() => void>();
let invalidationNotifyScheduled = false;

function getChunkSlot(chunkId: string): SeedCacheSlot {
  let slot = chunkSlots.get(chunkId);
  if (!slot) {
    slot = createSlot(chunkId);
    chunkSlots.set(chunkId, slot);
  }
  return slot;
}

function notifySlot(slot: SeedCacheSlot): void {
  for (const listener of slot.listeners) listener();
}

async function loadSlot(slot: SeedCacheSlot): Promise<SeedContentFiles> {
  const entries = slot.chunkId !== undefined
    ? await storageService.getSeedContent({ chunkIds: [slot.chunkId] })
    : await storageService.getSeedContent();
  const files: SeedContentFiles = {};
  for (const { path, raw } of entries) files[path] = raw;
  return files;
}

function ensureSlot(slot: SeedCacheSlot): Promise<SeedContentFiles> {
  if (!slot.promise) {
    const loadEpoch = slot.epoch;
    slot.promise = loadSlot(slot)
      .then((files) => {
        if (loadEpoch !== slot.epoch) return slot.cache ?? files;
        if (slot.chunkId === undefined && Object.keys(files).length > 0) {
          markBootMilestone('corpusReady');
        }
        slot.cache = files;
        notifySlot(slot);
        return files;
      })
      .catch((err) => {
        if (loadEpoch === slot.epoch) slot.promise = null;
        throw err;
      });
  }
  return slot.promise;
}

function invalidateSlot(slot: SeedCacheSlot): void {
  slot.epoch++;
  slot.cache = null;
  slot.promise = null;
  if (slot.listeners.size === 0 || slot.reloadScheduled) return;
  slot.reloadScheduled = true;
  queueMicrotask(() => {
    slot.reloadScheduled = false;
    if (slot.listeners.size === 0) return;
    void ensureSlot(slot).catch(() => {});
  });
}

function scheduleInvalidationNotify(): void {
  if (invalidationListeners.size === 0 || invalidationNotifyScheduled) return;
  invalidationNotifyScheduled = true;
  queueMicrotask(() => {
    invalidationNotifyScheduled = false;
    for (const listener of invalidationListeners) listener();
  });
}

/** Memoized full-corpus load; retries on the next call after a failure. */
export function ensureSeedContent(): Promise<SeedContentFiles> {
  return ensureSlot(fullSlot);
}

/** Memoized chunk-scoped load backed by `notes.by-seed-chunk` (zero full scans). */
export function ensureSeedChunkContent(chunkId: string): Promise<SeedContentFiles> {
  return ensureSlot(getChunkSlot(chunkId));
}

/**
 * Drop cached seed snapshots and schedule a single microtask-coalesced reload
 * only for slots that currently have active subscribers.
 */
export function invalidateSeedContent(chunkIds?: readonly string[]): void {
  invalidateSlot(fullSlot);
  if (chunkIds === undefined) {
    for (const slot of chunkSlots.values()) invalidateSlot(slot);
  } else {
    for (const chunkId of chunkIds) {
      const slot = chunkSlots.get(chunkId);
      if (slot) invalidateSlot(slot);
    }
  }
  // The derived corpus planes (block rows, static notes/tags) re-derive too.
  invalidateCorpusBlocks();
  scheduleInvalidationNotify();
}

export function subscribeSeedContent(listener: () => void): () => void {
  return fullSlot.subscribe(listener);
}

/**
 * Observe seed invalidations without subscribing to or triggering a full-corpus
 * `notes.getAll()` reload (used by indexed catalog readers like `TourJumpSection`).
 */
export function subscribeSeedInvalidations(listener: () => void): () => void {
  invalidationListeners.add(listener);
  return () => {
    invalidationListeners.delete(listener);
  };
}

/** React binding — `null` until the corpus lands, then the stable file map. */
export function useSeedContent(enabled = true): SeedContentFiles | null {
  const files = useSyncExternalStore(
    enabled ? fullSlot.subscribe : noopSubscribe,
    fullSlot.getSnapshot,
  );
  useEffect(() => {
    if (!enabled) return;
    void ensureSeedContent();
  }, [enabled]);
  return enabled ? files : null;
}

/** React binding for a single `seedChunkId` (e.g. `'canvas'`), avoiding full scans. */
export function useSeedChunkContent(chunkId: string, enabled = true): SeedContentFiles | null {
  const slot = getChunkSlot(chunkId);
  const files = useSyncExternalStore(
    enabled ? slot.subscribe : noopSubscribe,
    slot.getSnapshot,
  );
  useEffect(() => {
    if (!enabled) return;
    void ensureSeedChunkContent(chunkId);
  }, [chunkId, enabled]);
  return enabled ? files : null;
}

let broadcastBound = false;

/** Wire the cross-tab refresh (idempotent) — call once from app bootstrap. */
export function initSeedContentBroadcast(): void {
  if (broadcastBound || typeof BroadcastChannel === 'undefined') return;
  broadcastBound = true;
  const channel = new BroadcastChannel(SEED_BROADCAST_CHANNEL);
  channel.onmessage = () => invalidateSeedContent();
}

