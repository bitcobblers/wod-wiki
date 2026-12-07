/**
 * feedSyncCore — the storage/network core of one source's sync: claim →
 * manifest check → version decision → chunk imports → checkpoint commit.
 *
 * This is the unit the seed-sync Web Worker (feedSync.worker.ts) executes
 * off the main thread. Hard boundary: NO localStorage, NO app caches, NO
 * UI-adjacent singletons — every dependency is an IFeedSource, a
 * FeedImportStorage, a plain flag, or a callback. Everything environment-specific
 * (activity reporting, content-cache invalidation, registry hydration,
 * source-update snapshotting, check timestamps) happens in the driver
 * that interprets the returned SourceSyncCoreResult.
 */
import {
  FEED_SUBSCRIPTIONS_META_KEY,
  assertNotebookIndex,
  feedIndexMetaKey,
  type FeedOfflinePolicy,
  type FeedSubscriptionsMetaRecord,
  type NotebookIndex,
} from '@bitcobblers/wod-wiki-engine';
import { assertManifest, type IFeedSource } from './IFeedSource';
import { FeedImporter, type FeedImportProgress } from './FeedImporter';
import type { FeedImportStorage } from './FeedImportStorage';
import { decideFeedImport, storedFeedIsCurrent } from './feedVersion';
import { EFFORTS_CHUNK_ID, EQUIPMENT_CHUNK_ID, SEED_SCHEMA, emptySeedMeta, seedMetaKey, type SeedManifest, type SeedMetaRecord, type SeedPrecedenceTier } from '@/types/seed';

/** Worst-case sync outcomes, aggregated by the driver (worst-first). */
export type FeedSyncOutcome = 'disabled' | 'current' | 'busy' | 'imported' | 'server-stale' | 'error' | 'update-pending';

/**
 * 'update-pending': a background load check found a newer published
 * manifest for a source whose auto-sync is off — nothing was imported;
 * the update waits for a manual Sync (grouped source-updates snapshot).
 */
export type FeedSyncOutcomeReason = FeedSyncOutcome;

/** A claim older than this is assumed abandoned (crashed tab). */
export const SEED_CLAIM_TTL_MS = 45_000;

/** The per-source sync input: identity, transport, and precomputed policy. */
export interface SourceSyncCoreInput {
  id: string;
  label: string;
  source: IFeedSource;
  /** `__FEED_VERSIONS__[id]` — this bundle's own build of the source's manifest. */
  embeddedVersion: number;
  /** Persisted auto-sync choice — computed by the driver (localStorage is main-thread-only). */
  autoSyncOn: boolean;
  /** Precedence tier stamped on the checkpoint (and on the rows it writes). */
  tier?: SeedPrecedenceTier;
  notebookIds?: string[];
  granularRecords?: boolean;
  /** Default `'index-only'` for non-core distributed feeds; `'offline-full'` downloads chunks/records. */
  offlinePolicy?: FeedOfflinePolicy;
  /** Explicit per-notebook offline list when `offlinePolicy === 'index-only'`. */
  offlineNotebookIds?: string[] | null;
}

export interface SourceSyncCoreDeps {
  storage: FeedImportStorage;
  owner: string;
  now: () => number;
  /** Manual re-sync: skip fast paths and re-apply every chunk. */
  force?: boolean;
  /** Background refresh: consult the remote manifest even when stored === embedded. */
  probeManifests?: boolean;
  /** Load-time check: auto-sync-off sources are check-only (updates land in the grouped snapshot). */
  background: boolean;
}

export interface SourceSyncCoreCallbacks {
  onProgress?: (progress: FeedImportProgress) => void;
  /** The source's canvas chunk committed — first paint can ungate. */
  onFirstPaint?: () => void;
}

export interface SourceSyncCoreResult {
  outcome: FeedSyncOutcome;
  error: string | null;
  /** A published manifest was fetched and validated — record the check time. */
  manifestChecked: boolean;
  /** The source had a checkpoint with rows before this run (update vs first import). */
  hadCheckpoint: boolean;
  /** Chunks actually applied (not just confirmed current) — gates import side effects. */
  applied?: boolean;
  /** Applied manifest version — set when chunks applied. */
  importedVersion?: number;
  /** Import counters — set when chunks applied. */
  added?: number;
  updated?: number;
  preservedPinned?: number;
  manifest?: SeedManifest;
}

/** User-display-safe error text: credential fragments and hosts only, capped. */
export function safeSyncErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  const cleaned = raw
    .replace(/(authToken["'=:\s]+)[^&\s,"']+/gi, '$1…')
    .replace(/(Bearer\s+)[\w.-]+/gi, '$1…')
    .replace(/https?:\/\/[^\s]+/gi, (url) => {
      try {
        const parsed = new URL(url);
        return `${parsed.protocol}//${parsed.host}/…`;
      } catch {
        return '…';
      }
    });
  return cleaned.slice(0, 300);
}

function freshClaimIsOther(meta: SeedMetaRecord | undefined, owner: string, now: number): boolean {
  const claim = meta?.claim;
  return !!claim && claim.owner !== owner && now - claim.at < SEED_CLAIM_TTL_MS;
}

interface StoredNotebookIndexMeta {
  key: string;
  feedId: string;
  notebookId: string;
  index: NotebookIndex;
  updatedAt: number;
}

async function resolveEffectiveOfflinePolicy(
  input: SourceSyncCoreInput,
  storage: FeedImportStorage,
): Promise<FeedOfflinePolicy> {
  if (input.offlinePolicy) return input.offlinePolicy;
  if (input.id === 'core') return 'offline-full';
  try {
    const subs = await storage.getMeta?.<FeedSubscriptionsMetaRecord>(FEED_SUBSCRIPTIONS_META_KEY);
    const storedPolicy = subs?.entries?.[input.id]?.offlinePolicy;
    if (storedPolicy === 'index-only' || storedPolicy === 'offline-full') {
      return storedPolicy;
    }
  } catch {
    // Ignore metadata probe errors; default to index-only.
  }
  return 'index-only';
}

export async function runSourceSyncCore(
  input: SourceSyncCoreInput,
  deps: SourceSyncCoreDeps,
  callbacks: SourceSyncCoreCallbacks = {},
): Promise<SourceSyncCoreResult> {
  const { storage, owner } = deps;
  const now = deps.now;
  const metaKey = seedMetaKey(input.id);
  const result: SourceSyncCoreResult = { outcome: 'current', error: null, manifestChecked: false, hadCheckpoint: false };
  try {
    const stored = await storage.getSeedMeta(metaKey);
    result.hadCheckpoint = (stored?.seedVersion ?? 0) > 0;
    const effectivePolicy = await resolveEffectiveOfflinePolicy(input, storage);

    // Skip-fetch fast path: this bundle's own seed is already stored
    // (return-visit background refresh passes probeManifests to bypass).
    if (
      effectivePolicy === 'offline-full' &&
      !deps.force &&
      !deps.probeManifests &&
      storedFeedIsCurrent(stored, input.embeddedVersion)
    ) {
      result.outcome = 'current';
      return result;
    }
    if (freshClaimIsOther(stored, owner, now())) {
      result.outcome = 'busy';
      return result;
    }

    const manifest = assertManifest(await input.source.fetchManifest());
    result.manifestChecked = true;
    result.manifest = manifest;
    if (storage.putMeta) {
      const catalogKey = `catalog:${input.id}`;
      const existingCatalog = await storage.getMeta<{ manifest?: SeedManifest }>(catalogKey).catch(() => undefined);
      const prev = existingCatalog?.manifest;
      const manifestChanged =
        !prev ||
        prev.version !== manifest.version ||
        prev.builtAt !== manifest.builtAt ||
        prev.commit !== manifest.commit ||
        prev.schema !== manifest.schema ||
        (prev.notebooks?.length ?? 0) !== (manifest.notebooks?.length ?? 0) ||
        prev.chunks.length !== manifest.chunks.length;
      if (manifestChanged) {
        await storage.putMeta({
          key: catalogKey,
          feedId: input.id,
          manifest,
          updatedAt: now(),
        }).catch(() => undefined);
      }
    }

    const hasNotebookIndexes = Array.isArray(manifest.notebooks) && manifest.notebooks.length > 0;
    if (effectivePolicy === 'index-only' && hasNotebookIndexes) {
      const targetNotebooks = manifest.notebooks!.filter((nb) => {
        if (input.notebookIds !== undefined && input.notebookIds !== null) {
          if (input.notebookIds.length === 0) return false;
          return input.notebookIds.includes(nb.notebookId);
        }
        return true;
      });
      const existingIndexes = await Promise.all(
        targetNotebooks.map((nb) =>
          storage.getMeta?.<StoredNotebookIndexMeta>(feedIndexMetaKey(input.id, nb.notebookId))
            .catch(() => undefined),
        ),
      );
      if (deps.background && !input.autoSyncOn) {
        const hasPending = targetNotebooks.some((nb, i) => {
          const cached = existingIndexes[i];
          if (!cached?.index) return true;
          if (nb.version > (cached.index.version ?? 0)) return true;
          return Boolean(nb.sha256 && cached.index.sha256 !== nb.sha256);
        });
        result.outcome = hasPending ? 'update-pending' : 'current';
        return result;
      }

      const staleNotebooks = targetNotebooks.filter((nb, i) => {
        const cached = existingIndexes[i];
        return (
          deps.force === true ||
          !cached?.index ||
          nb.version > (cached.index.version ?? 0) ||
          Boolean(nb.sha256 && cached.index.sha256 !== nb.sha256)
        );
      });

      let anyFetched = false;
      let anyMissingOverrides = false;
      let preservedPinned = 0;
      const emitIndexProgress = (
        phase: FeedImportProgress['phase'],
        chunkId: string | null,
        completedChunks: number,
      ): void => {
        callbacks.onProgress?.({
          phase,
          chunkId,
          completedChunks,
          totalChunks: staleNotebooks.length,
          totalNotes: 0,
          totalEfforts: 0,
          totalEquipment: 0,
          totalBlocks: 0,
          skippedUserOwned: 0,
          deleted: 0,
          preservedPinned,
          addedNotes: 0,
          updatedNotes: 0,
        });
      };

      for (const [idx, nb] of staleNotebooks.entries()) {
        emitIndexProgress('fetching', nb.notebookId, idx);
        const nbIndex = assertNotebookIndex(await input.source.fetchChunk(nb.indexPath));
        emitIndexProgress('applying', nb.notebookId, idx);
        await storage.putMeta?.({
          key: feedIndexMetaKey(input.id, nb.notebookId),
          feedId: input.id,
          notebookId: nb.notebookId,
          index: nbIndex,
          updatedAt: now(),
        });
        if (nbIndex.overrides && nbIndex.overrides.length > 0) {
          await storage.applyNotebookIndexOverrides?.(
            input.id,
            nb.notebookId,
            nbIndex.overrides,
            now(),
          );
        } else {
          anyMissingOverrides = true;
        }
        const liveUuids = new Set(nbIndex.records.map((r) => r.uuid));
        const sweep = await storage.reconcileRemovedRecords?.(input.id, nb.notebookId, liveUuids);
        preservedPinned += sweep?.preservedPinned ?? 0;
        anyFetched = true;
        emitIndexProgress('committed', nb.notebookId, idx + 1);
      }

      // Legacy feed compatibility: if a feed hasn't published per-notebook
      // `overrides` inside `NotebookIndex` yet, still pull its lightweight
      // `efforts` / `equipment` chunks when changed so overrides apply in `index-only` mode.
      const legacyDefChunks = anyMissingOverrides
        ? manifest.chunks.filter((c) => c.id === EFFORTS_CHUNK_ID || c.id === EQUIPMENT_CHUNK_ID)
        : [];
      const staleDefChunks = legacyDefChunks.filter((c) => stored?.chunks[c.id]?.sha256 !== c.sha256);
      if (staleDefChunks.length > 0) {
        let baseMeta = stored ?? emptySeedMeta(metaKey);
        const targetNbIds = targetNotebooks.map((n) => n.notebookId);
        for (const defChunk of staleDefChunks) {
          try {
            const rawRows = await input.source.fetchChunk(defChunk.path);
            const rows = Array.isArray(rawRows) ? rawRows : [];
            const nextMeta: SeedMetaRecord = {
              ...baseMeta,
              ...(input.tier ? { tier: input.tier } : {}),
              chunks: {
                ...baseMeta.chunks,
                [defChunk.id]: {
                  sha256: defChunk.sha256,
                  builtAt: manifest.builtAt,
                  importedAt: now(),
                  noteIds: [],
                },
              },
              importedAt: now(),
            };
            await storage.applyChunk({
              chunkId: defChunk.id,
              rows,
              manifest,
              expectedMeta: baseMeta.seedVersion > 0 || Object.keys(baseMeta.chunks).length > 0 ? baseMeta : undefined,
              meta: nextMeta,
              targetNotebookIds: targetNbIds,
            });
            baseMeta = nextMeta;
            anyFetched = true;
          } catch {
            // Non-fatal fallback for legacy definition chunks
          }
        }
      }

      // Per-notebook offline downloads when feed-wide policy is `'index-only'`
      const explicitOfflineIds = Array.isArray(input.offlineNotebookIds)
        ? targetNotebooks
            .map((nb) => nb.notebookId)
            .filter((id) => input.offlineNotebookIds!.includes(id))
        : [];
      if (explicitOfflineIds.length > 0) {
        const appliedOffline = await new FeedImporter(storage, input.source, input.id, now).applyAll({
          forceAll: deps.force === true,
          onProgress: callbacks.onProgress,
          notebookIds: explicitOfflineIds,
          granularRecords: !deps.force && Boolean(input.granularRecords),
          manifest,
          stored: stored ?? emptySeedMeta(metaKey),
        });
        if (appliedOffline.status === 'imported') {
          anyFetched = true;
          result.added = (result.added ?? 0) + appliedOffline.addedNotes;
          result.updated = (result.updated ?? 0) + appliedOffline.updatedNotes;
        }
      }

      result.outcome = anyFetched ? 'imported' : 'current';
      if (anyFetched) {
        result.applied = true;
        result.importedVersion = manifest.version;
        result.added = result.added ?? 0;
        result.updated = result.updated ?? 0;
      }
      if (preservedPinned > 0) result.preservedPinned = preservedPinned;
      return result;
    }

    const decision = deps.force ? 'import' : decideFeedImport(stored?.seedVersion, manifest.version);
    if (decision === 'server-stale') {
      result.outcome = 'server-stale';
      return result;
    }
    if (stored && stored.schema !== SEED_SCHEMA) throw new Error('Incompatible seed checkpoint; recreate storage');
    const targetChunks = manifest.chunks.filter((c) => {
      if (input.notebookIds !== undefined && input.notebookIds !== null) {
        if (input.notebookIds.length === 0) return false;
        if (!input.notebookIds.includes(c.id) && c.id !== EFFORTS_CHUNK_ID && c.id !== EQUIPMENT_CHUNK_ID) return false;
      }
      return true;
    });
    // Background check-only: auto-sync off → never fetch chunks or write
    // import checkpoints. A detected update lands in the grouped snapshot
    // and waits for a manual Sync; installed content stays untouched.
    if (deps.background && !input.autoSyncOn) {
      const hasPending = targetChunks.some((c) => {
        const nb = manifest.notebooks?.find((n) => n.notebookId === c.id);
        const chunkStored = stored?.chunks[c.id];
        if (!chunkStored) return true;
        if (nb && (nb.version ?? 0) > (chunkStored.version ?? 0)) return true;
        return chunkStored.sha256 !== c.sha256;
      });
      result.outcome = hasPending ? 'update-pending' : 'current';
      return result;
    }
    const hasStoredChunks = Boolean(stored && Object.keys(stored.chunks).length > 0);
    const knownManifestIds = new Set([
      ...manifest.chunks.map((c) => c.id),
      ...(manifest.notebooks ?? []).map((n) => n.notebookId),
    ]);
    const allTargetChunksCurrent = !hasStoredChunks || targetChunks.every((c) => stored?.chunks[c.id]?.sha256 === c.sha256);
    const hasVanishedChunks = hasStoredChunks && Object.keys(stored!.chunks).some((id) => !knownManifestIds.has(id));
    if (!deps.force && decision === 'current' && stored?.schema === SEED_SCHEMA && stored.builtAt === manifest.builtAt && allTargetChunksCurrent && !hasVanishedChunks) {
      result.outcome = 'current';
      return result;
    }

    // Claim before the (potentially long) chunk imports.
    const claimed: SeedMetaRecord = {
      ...(stored ?? emptySeedMeta(metaKey)),
      ...(input.tier ? { tier: input.tier } : {}),
      claim: { owner, at: now() },
    };
    await storage.putSeedMeta(claimed, stored ?? null);
    try {
      // addedNotes/updatedNotes are counted inside applySeedChunk's
      // transaction — the commit boundary — so concurrent local edits can
      // never skew them and no extra note reads happen outside the import.
      const applied = await new FeedImporter(storage, input.source, input.id, now).applyAll({
        forceAll: deps.force === true,
        onFirstPaintApplied: () => callbacks.onFirstPaint?.(),
        onProgress: callbacks.onProgress,
        notebookIds: input.notebookIds,
        granularRecords: !deps.force && Boolean(input.granularRecords && hasStoredChunks),
        manifest,
        stored: claimed,
      });
      // Reaching the apply stage at all means the version decision chose an
      // import (or force/builtAt mismatch) — the run counts as 'imported'
      // even when applyAll confirmed everything current (plan empty).
      result.outcome = 'imported';
      if (applied.status === 'imported') {
        result.applied = true;
        result.importedVersion = manifest.version;
        result.added = applied.addedNotes;
        result.updated = applied.updatedNotes;
        if (applied.preservedPinned) result.preservedPinned = applied.preservedPinned;
      }
    } finally {
      try {
        const after = await storage.getSeedMeta(metaKey);
        if (after?.claim?.owner === owner) {
          await storage.putSeedMeta({ ...after, claim: null }, after);
        }
      } catch (releaseErr) {
        console.warn(`[feedSync] ${input.id} claim release skipped after concurrent update`, releaseErr);
      }
    }
    return result;
  } catch (err) {
    console.warn(`[feedSync] ${input.id} seed sync failed`, err);
    result.outcome = 'error';
    result.error = safeSyncErrorMessage(err);
    return result;
  }
}
