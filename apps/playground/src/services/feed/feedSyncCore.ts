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
  assertFeedHeadManifest,
  assertNotebookIndex,
  assertNotebookIndexDelta,
  assertNotebookIndexMeta,
  assertNotebookIndexPage,
  feedIndexMetaKey,
  notebookSlugForChunkId,
  type FeedHeadManifest,
  type FeedHeadNotebookDigest,
  type FeedOfflinePolicy,
  type FeedSubscriptionsMetaRecord,
  type NotebookIndex,
  type NotebookIndexDelta,
  type NotebookIndexMeta,
  type NotebookIndexSummary,
  type SeedRecordRef,
} from '@bitcobblers/wod-wiki-engine';
import { FeedSourceError, assertManifest, type IFeedSource } from './IFeedSource';
import { HttpFeedSource } from './HttpFeedSource';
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
  /** Feed directory base URL for T0 `head.json` ETag checks. */
  url?: string;
  /** Optional fetch override for T0 `head.json` ETag checks in tests. */
  fetchImpl?: typeof fetch;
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

export interface StoredNotebookIndexMeta {
  key: string;
  feedId: string;
  notebookId: string;
  index: NotebookIndex;
  /** Chunk/manifest SHA from `manifest.notebooks[i].sha256` for hash-domain reconciliation when `head.json` is absent or stale. */
  manifestSha256?: string;
  updatedAt: number;
}

export interface StoredFeedHeadMeta {
  key: string;
  feedId: string;
  etag?: string;
  head: FeedHeadManifest;
  updatedAt: number;
}

export interface IndexFreshnessTarget {
  notebookId: string;
  version: number;
  indexSha256?: string;
  manifestSha256?: string;
}

interface FeedHeadHookSource {
  fetchHead?(etag?: string): Promise<
    | { notModified: true; etag?: string }
    | { notModified?: false; head: unknown; etag?: string }
  >;
}

const FEED_HEAD_META_PREFIX = 'feed:head:';
const METADATA_MICRO_BATCH_SIZE = 40;

export function feedHeadMetaKey(feedId: string): string {
  return `${FEED_HEAD_META_PREFIX}${feedId}`;
}

function isNotFoundError(err: unknown): boolean {
  if (err instanceof FeedSourceError && err.status === 404) return true;
  if (typeof err === 'object' && err !== null && 'status' in err && (err as { status?: unknown }).status === 404) {
    return true;
  }
  if (typeof err === 'object' && err !== null && 'code' in err && (err as { code?: unknown }).code === 'not-found') {
    return true;
  }
  return false;
}

export function normalizeNotebookChunkId(digestOrId: string, slug?: string): string {
  if (digestOrId.startsWith('notebook.')) return digestOrId;
  if (digestOrId.startsWith('notebook/')) return `notebook.${digestOrId.slice('notebook/'.length)}`;
  return slug ? `notebook.${slug}` : `notebook.${digestOrId}`;
}

/**
 * Single source of truth for comparing a remote notebook index target against a cached IDB entry.
 *
 * Hash-domain invariant:
 * - When `target.indexSha256` is known (from `head.json`), compare against `cached.index.sha256`.
 * - Otherwise (`head.json` absent/404 or stale vs `manifest.version`), compare `target.manifestSha256`
 *   against `cached.manifestSha256` when persisted, falling back to `cached.index.sha256` for legacy v9 feeds.
 */
export function isNotebookIndexFresh(
  target: IndexFreshnessTarget,
  cached: StoredNotebookIndexMeta | undefined,
): boolean {
  if (!cached?.index) return false;
  if (target.version > (cached.index.version ?? 0)) return false;
  if (target.indexSha256) {
    return cached.index.sha256 === target.indexSha256;
  }
  if (target.manifestSha256) {
    return cached.manifestSha256
      ? cached.manifestSha256 === target.manifestSha256
      : cached.index.sha256 === target.manifestSha256;
  }
  return true;
}

export function evaluateIndexOnlyFreshness(params: {
  manifest: SeedManifest | undefined;
  head?: FeedHeadManifest | null;
  subscribedNotebookIds?: string[] | null;
  cachedByNotebookId: ReadonlyMap<string, StoredNotebookIndexMeta | undefined>;
}): { targetCount: number; cachedCount: number; upToDate: boolean } {
  const manifestNotebooks = params.manifest?.notebooks;
  if (!Array.isArray(manifestNotebooks) || manifestNotebooks.length === 0) {
    return { targetCount: 0, cachedCount: 0, upToDate: false };
  }

  const normalizedSubSet =
    params.subscribedNotebookIds !== undefined && params.subscribedNotebookIds !== null
      ? new Set(params.subscribedNotebookIds.map((id) => normalizeNotebookChunkId(id)))
      : null;

  const headMatchesManifest = Boolean(
    params.head && params.manifest && params.head.feedVersion === params.manifest.version,
  );
  const headDigestsByNbId = new Map<string, FeedHeadNotebookDigest>();
  if (headMatchesManifest && params.head) {
    for (const digest of Object.values(params.head.notebooks)) {
      headDigestsByNbId.set(normalizeNotebookChunkId(digest.notebookId, digest.slug), digest);
    }
  }

  let targetCount = 0;
  let cachedCount = 0;
  let allFresh = true;

  for (const nb of manifestNotebooks) {
    const normalizedId = normalizeNotebookChunkId(nb.notebookId);
    if (normalizedSubSet !== null && !normalizedSubSet.has(normalizedId)) continue;

    targetCount += 1;
    const cached = params.cachedByNotebookId.get(normalizedId) ?? params.cachedByNotebookId.get(nb.notebookId);
    if (cached?.index) cachedCount += 1;

    const digest = headMatchesManifest ? headDigestsByNbId.get(normalizedId) : undefined;
    const target: IndexFreshnessTarget = {
      notebookId: normalizedId,
      version: digest ? digest.version : nb.version,
      ...(digest?.indexSha256 ? { indexSha256: digest.indexSha256 } : {}),
      ...(nb.sha256 ? { manifestSha256: nb.sha256 } : {}),
    };
    if (!isNotebookIndexFresh(target, cached)) {
      allFresh = false;
    }
  }

  return {
    targetCount,
    cachedCount,
    upToDate: targetCount > 0 && allFresh,
  };
}

export async function tryFetchFeedHead(
  input: Pick<SourceSyncCoreInput, 'source' | 'url' | 'fetchImpl'>,
  prevEtag: string | undefined,
  force: boolean,
): Promise<{ notModified: boolean; head?: FeedHeadManifest; etag?: string } | null> {
  const hookSource = input.source as IFeedSource & FeedHeadHookSource;
  if (typeof hookSource.fetchHead === 'function') {
    try {
      const res = await hookSource.fetchHead(force ? undefined : prevEtag);
      if (res.notModified || !('head' in res)) {
        return { notModified: true, etag: res.etag ?? prevEtag };
      }
      return {
        notModified: false,
        head: assertFeedHeadManifest(res.head),
        etag: res.etag,
      };
    } catch (err) {
      if (isNotFoundError(err)) return null;
      throw err;
    }
  }

  const httpInternal = input.source as unknown as { baseUrl?: string; fetchImpl?: typeof fetch };
  const isHttp = input.source instanceof HttpFeedSource || Boolean(input.fetchImpl);
  const baseUrl = input.url ?? httpInternal.baseUrl;
  if (!isHttp || !baseUrl) return null;

  const doFetch = input.fetchImpl ?? httpInternal.fetchImpl ?? globalThis.fetch.bind(globalThis);
  const headUrl = `${baseUrl.replace(/\/?$/, '/')}head.json`;
  const headers: Record<string, string> = {};
  if (prevEtag && !force) {
    headers['If-None-Match'] = prevEtag;
  }
  const res = await doFetch(headUrl, {
    cache: 'no-cache',
    ...(Object.keys(headers).length > 0 ? { headers } : {}),
  });
  if (res.status === 304) {
    return { notModified: true, etag: res.headers.get('etag') ?? prevEtag };
  }
  if (res.status === 404) {
    return null;
  }
  if (!res.ok) {
    throw new FeedSourceError(`feed head fetch failed: HTTP ${res.status}`, res.status);
  }
  const head = assertFeedHeadManifest(await res.json());
  const etag = res.headers.get('etag') ?? undefined;
  return { notModified: false, head, etag };
}

function synthesizeManifestFromHead(head: FeedHeadManifest): SeedManifest {
  const notebooks: NotebookIndexSummary[] = Object.values(head.notebooks).map((d) => ({
    notebookId: normalizeNotebookChunkId(d.notebookId, d.slug),
    label: d.slug.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
    indexPath: `indexes/${d.slug}/meta.json`,
    version: d.version,
    commit: '',
    updatedAt: d.updatedAt,
    builtAt: d.updatedAt ?? head.builtAt,
    sha256: d.indexSha256,
    bytes: 0,
    count: d.count,
  }));
  return {
    schema: head.schema,
    version: head.feedVersion,
    builtAt: head.builtAt,
    chunks: [],
    notebooks,
  };
}

function notebookSlugFromTarget(notebookId: string, digest?: FeedHeadNotebookDigest): string {
  if (digest?.slug) return digest.slug;
  return notebookSlugForChunkId(notebookId) ?? notebookId.replace(/^notebook[./]/, '');
}

async function ingestMetadataInMicroBatches(
  storage: FeedImportStorage,
  input: {
    feedId: string;
    notebookId: string;
    slug: string;
    records: readonly SeedRecordRef[];
    importedAt: number;
  },
): Promise<{ added: number; updated: number }> {
  if (!storage.ingestNotebookMetadataBatch || input.records.length === 0) {
    return { added: 0, updated: 0 };
  }
  let added = 0;
  let updated = 0;
  for (let i = 0; i < input.records.length; i += METADATA_MICRO_BATCH_SIZE) {
    const batch = input.records.slice(i, i + METADATA_MICRO_BATCH_SIZE);
    const res = await storage.ingestNotebookMetadataBatch({
      feedId: input.feedId,
      notebookId: input.notebookId,
      slug: input.slug,
      records: batch,
      importedAt: input.importedAt,
    });
    added += res.added;
    updated += res.updated;
  }
  return { added, updated };
}

function mergeDeltaRecords(
  prior: readonly SeedRecordRef[],
  deltas: readonly NotebookIndexDelta[],
): SeedRecordRef[] {
  const byUuid = new Map<string, SeedRecordRef>();
  for (const rec of prior) {
    byUuid.set(rec.uuid, rec);
  }
  for (const delta of deltas) {
    for (const removedId of delta.remove) {
      byUuid.delete(removedId);
    }
    for (const rec of delta.upsert) {
      byUuid.set(rec.uuid, rec);
    }
  }
  return [...byUuid.values()];
}

interface IndexTargetNotebook {
  notebookId: string;
  slug: string;
  label: string;
  version: number;
  indexSha256?: string;
  manifestSha256?: string;
  indexPath: string;
  commit: string;
  builtAt: string;
  bytes: number;
  count: number;
  digest?: FeedHeadNotebookDigest;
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

    const prevHeadRecord = await storage.getMeta?.<StoredFeedHeadMeta>(feedHeadMetaKey(input.id)).catch(() => undefined);
    const catalogKey = `catalog:${input.id}`;
    const existingCatalog = await storage.getMeta<{ manifest?: SeedManifest }>(catalogKey).catch(() => undefined);

    const headFetch = await tryFetchFeedHead(input, prevHeadRecord?.etag, deps.force === true);
    let head: FeedHeadManifest | undefined;
    let headNotModified = false;

    if (headFetch) {
      result.manifestChecked = true;
      if (headFetch.notModified && prevHeadRecord?.head) {
        head = prevHeadRecord.head;
        headNotModified = true;
        result.manifest = existingCatalog?.manifest;
      } else if (headFetch.head) {
        head = headFetch.head;
        await storage.putMeta?.({
          key: feedHeadMetaKey(input.id),
          feedId: input.id,
          ...(headFetch.etag ? { etag: headFetch.etag } : {}),
          head,
          updatedAt: now(),
        }).catch(() => undefined);
      }
    }

    let manifest: SeedManifest | undefined = existingCatalog?.manifest;
    const needsFullManifest =
      !head ||
      effectivePolicy === 'offline-full' ||
      !manifest ||
      manifest.version !== head.feedVersion ||
      Boolean(head.manifestSha256 && head.manifestSha256 !== prevHeadRecord?.head?.manifestSha256);

    if (!headNotModified && needsFullManifest) {
      try {
        manifest = assertManifest(await input.source.fetchManifest());
      } catch (err) {
        if (head && isNotFoundError(err)) {
          manifest = synthesizeManifestFromHead(head);
        } else {
          throw err;
        }
      }
      result.manifestChecked = true;
      result.manifest = manifest;
      if (storage.putMeta) {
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
    } else if (!manifest && head) {
      manifest = synthesizeManifestFromHead(head);
      result.manifest = manifest;
    }

    if (!manifest) {
      manifest = assertManifest(await input.source.fetchManifest());
      result.manifestChecked = true;
      result.manifest = manifest;
    }

    const headDigestsByNbId = new Map<string, FeedHeadNotebookDigest>();
    if (head) {
      for (const d of Object.values(head.notebooks)) {
        headDigestsByNbId.set(normalizeNotebookChunkId(d.notebookId, d.slug), d);
      }
    }

    const manifestNbsById = new Map<string, NotebookIndexSummary>();
    for (const nb of manifest.notebooks ?? []) {
      manifestNbsById.set(normalizeNotebookChunkId(nb.notebookId), nb);
    }

    const normalizedInputNotebookIds =
      input.notebookIds !== undefined && input.notebookIds !== null
        ? new Set(input.notebookIds.map((id) => normalizeNotebookChunkId(id)))
        : null;

    const targetNotebooks: IndexTargetNotebook[] = [];
    if (headDigestsByNbId.size > 0) {
      for (const [nbId, digest] of headDigestsByNbId) {
        if (normalizedInputNotebookIds !== null) {
          if (normalizedInputNotebookIds.size === 0 || !normalizedInputNotebookIds.has(nbId)) continue;
        }
        const summary = manifestNbsById.get(nbId);
        targetNotebooks.push({
          notebookId: nbId,
          slug: digest.slug,
          label: summary?.label ?? digest.slug.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
          version: digest.version,
          indexSha256: digest.indexSha256,
          ...(summary?.sha256 ? { manifestSha256: summary.sha256 } : {}),
          indexPath: summary?.indexPath ?? `indexes/${digest.slug}/meta.json`,
          commit: summary?.commit ?? '',
          builtAt: digest.updatedAt ?? summary?.builtAt ?? head!.builtAt,
          bytes: summary?.bytes ?? 0,
          count: digest.count,
          digest,
        });
      }
    } else if (Array.isArray(manifest.notebooks) && manifest.notebooks.length > 0) {
      for (const nb of manifest.notebooks) {
        const nbId = normalizeNotebookChunkId(nb.notebookId);
        if (normalizedInputNotebookIds !== null) {
          if (normalizedInputNotebookIds.size === 0 || !normalizedInputNotebookIds.has(nbId)) continue;
        }
        const slug = notebookSlugFromTarget(nbId);
        targetNotebooks.push({
          notebookId: nbId,
          slug,
          label: nb.label,
          version: nb.version,
          ...(nb.sha256 ? { manifestSha256: nb.sha256 } : {}),
          indexPath: nb.indexPath,
          commit: nb.commit,
          builtAt: nb.builtAt,
          bytes: nb.bytes,
          count: nb.count,
        });
      }
    }

    if (effectivePolicy === 'index-only' && targetNotebooks.length > 0) {
      const existingIndexes = await Promise.all(
        targetNotebooks.map((nb) =>
          storage.getMeta?.<StoredNotebookIndexMeta>(feedIndexMetaKey(input.id, nb.notebookId))
            .catch(() => undefined),
        ),
      );
      if (deps.background && !input.autoSyncOn) {
        const hasPending = targetNotebooks.some((nb, i) => !isNotebookIndexFresh(nb, existingIndexes[i]));
        result.outcome = hasPending ? 'update-pending' : 'current';
        return result;
      }

      const staleEntries = targetNotebooks
        .map((nb, i) => ({ nb, cachedRecord: existingIndexes[i], cached: existingIndexes[i]?.index }))
        .filter(({ nb, cachedRecord }) => deps.force === true || !isNotebookIndexFresh(nb, cachedRecord));

      // Self-heal pre-fix IDB caches that lack `manifestSha256` on a no-op sync
      if (staleEntries.length === 0 && storage.putMeta) {
        await Promise.all(
          targetNotebooks.map((nb, i) => {
            const cachedRecord = existingIndexes[i];
            if (!cachedRecord?.index || cachedRecord.manifestSha256 || !nb.manifestSha256) {
              return Promise.resolve();
            }
            return storage.putMeta!({
              ...cachedRecord,
              manifestSha256: nb.manifestSha256,
              updatedAt: now(),
            }).catch(() => undefined);
          }),
        );
      }

      if (staleEntries.length === 0 && headNotModified && (!Array.isArray(input.offlineNotebookIds) || input.offlineNotebookIds.length === 0)) {
        result.outcome = 'current';
        return result;
      }

      let anyFetched = false;
      let anyMissingOverrides = false;
      let preservedPinned = 0;
      let addedNotes = 0;
      let updatedNotes = 0;
      const emitIndexProgress = (
        phase: FeedImportProgress['phase'],
        chunkId: string | null,
        completedChunks: number,
      ): void => {
        callbacks.onProgress?.({
          phase,
          chunkId,
          completedChunks,
          totalChunks: staleEntries.length,
          totalNotes: 0,
          totalEfforts: 0,
          totalEquipment: 0,
          totalBlocks: 0,
          skippedUserOwned: 0,
          deleted: 0,
          preservedPinned,
          addedNotes,
          updatedNotes,
        });
      };

      const isHttpSource = input.source instanceof HttpFeedSource || Boolean(input.fetchImpl);
      const supportsDynamicDelta = Boolean(head?.capabilities?.includes('dynamic-delta'));

      for (const [idx, { nb, cached }] of staleEntries.entries()) {
        emitIndexProgress('fetching', nb.notebookId, idx);
        const localVersion = cached?.version ?? 0;
        const canTryDelta = Boolean(
          cached &&
          nb.digest &&
          nb.digest.deltaFloor !== undefined &&
          localVersion >= nb.digest.deltaFloor &&
          nb.version > localVersion,
        );

        let appliedViaDelta = false;
        if (canTryDelta && nb.digest) {
          try {
            const deltas: NotebookIndexDelta[] = [];
            if (supportsDynamicDelta) {
              const rawDelta = await input.source.fetchChunk(`deltas/${nb.slug}?since=${localVersion}`);
              deltas.push(assertNotebookIndexDelta(rawDelta));
            } else if (localVersion + 1 === nb.version && nb.digest.latestDelta) {
              const rawDelta = await input.source.fetchChunk(nb.digest.latestDelta);
              deltas.push(assertNotebookIndexDelta(rawDelta));
            } else {
              for (let v = localVersion + 1; v <= nb.version; v++) {
                const rawDelta = await input.source.fetchChunk(`deltas/${nb.slug}/v${v}.json`);
                deltas.push(assertNotebookIndexDelta(rawDelta));
              }
            }

            emitIndexProgress('applying', nb.notebookId, idx);
            let latestOverrides = cached!.overrides;
            for (const delta of deltas) {
              if (delta.overrides !== undefined) {
                await storage.applyNotebookIndexOverrides?.(
                  input.id,
                  nb.notebookId,
                  delta.overrides,
                  now(),
                );
                latestOverrides = delta.overrides;
              }
              if (delta.remove.length > 0) {
                const rmRes = await storage.removeFeedRecordsByUuids?.(
                  input.id,
                  nb.notebookId,
                  delta.remove,
                );
                preservedPinned += rmRes?.preservedPinned ?? 0;
              }
              if (delta.upsert.length > 0) {
                const batchRes = await ingestMetadataInMicroBatches(storage, {
                  feedId: input.id,
                  notebookId: nb.notebookId,
                  slug: nb.slug,
                  records: delta.upsert,
                  importedAt: now(),
                });
                addedNotes += batchRes.added;
                updatedNotes += batchRes.updated;
              }
            }

            const mergedRecords = mergeDeltaRecords(cached!.records, deltas);
            const nextIndex: NotebookIndex = {
              ...cached!,
              version: nb.version,
              sha256: nb.indexSha256 ?? cached!.sha256,
              count: nb.count,
              builtAt: nb.builtAt,
              ...(nb.commit ? { commit: nb.commit } : {}),
              records: mergedRecords,
              ...(latestOverrides !== undefined ? { overrides: latestOverrides } : {}),
            };
            await storage.putMeta?.({
              key: feedIndexMetaKey(input.id, nb.notebookId),
              feedId: input.id,
              notebookId: nb.notebookId,
              index: nextIndex,
              ...(nb.manifestSha256 ? { manifestSha256: nb.manifestSha256 } : {}),
              updatedAt: now(),
            });
            if (!latestOverrides?.length) {
              anyMissingOverrides = true;
            }
            appliedViaDelta = true;
          } catch (deltaErr) {
            if (!isNotFoundError(deltaErr)) throw deltaErr;
            // Below deltaFloor or missing delta file — fall back to T2 sharded pages.
          }
        }

        if (!appliedViaDelta) {
          const shardedMetaPath = `indexes/${nb.slug}/meta.json`;
          const shouldTryShardedMeta = Boolean(
            nb.digest ||
            nb.indexPath === shardedMetaPath ||
            nb.indexPath.endsWith('/meta.json') ||
            isHttpSource,
          );
          let shardedMeta: NotebookIndexMeta | null = null;
          if (shouldTryShardedMeta) {
            try {
              shardedMeta = assertNotebookIndexMeta(await input.source.fetchChunk(shardedMetaPath));
            } catch (metaErr) {
              if (!isNotFoundError(metaErr)) throw metaErr;
            }
          }

          if (shardedMeta) {
            const sortedPages = [...shardedMeta.pages].sort((a, b) => a.page - b.page);
            const allRecords: SeedRecordRef[] = [];

            if (sortedPages.length > 0) {
              const p0 = assertNotebookIndexPage(await input.source.fetchChunk(sortedPages[0]!.path));
              emitIndexProgress('applying', nb.notebookId, idx);
              if (shardedMeta.overrides !== undefined) {
                await storage.applyNotebookIndexOverrides?.(
                  input.id,
                  nb.notebookId,
                  shardedMeta.overrides,
                  now(),
                );
                if (shardedMeta.overrides.length === 0) anyMissingOverrides = true;
              } else {
                anyMissingOverrides = true;
              }
              allRecords.push(...p0.records);
              const p0Res = await ingestMetadataInMicroBatches(storage, {
                feedId: input.id,
                notebookId: nb.notebookId,
                slug: nb.slug,
                records: p0.records,
                importedAt: now(),
              });
              addedNotes += p0Res.added;
              updatedNotes += p0Res.updated;

              for (let pIdx = 1; pIdx < sortedPages.length; pIdx++) {
                const page = assertNotebookIndexPage(await input.source.fetchChunk(sortedPages[pIdx]!.path));
                allRecords.push(...page.records);
                const pageRes = await ingestMetadataInMicroBatches(storage, {
                  feedId: input.id,
                  notebookId: nb.notebookId,
                  slug: nb.slug,
                  records: page.records,
                  importedAt: now(),
                });
                addedNotes += pageRes.added;
                updatedNotes += pageRes.updated;
              }
            } else {
              emitIndexProgress('applying', nb.notebookId, idx);
              if (shardedMeta.overrides !== undefined) {
                await storage.applyNotebookIndexOverrides?.(
                  input.id,
                  nb.notebookId,
                  shardedMeta.overrides,
                  now(),
                );
                if (shardedMeta.overrides.length === 0) anyMissingOverrides = true;
              } else {
                anyMissingOverrides = true;
              }
            }

            const consolidatedIndex: NotebookIndex = {
              notebookId: nb.notebookId,
              label: nb.label,
              indexPath: nb.indexPath,
              version: shardedMeta.version,
              commit: nb.commit,
              builtAt: shardedMeta.updatedAt ?? nb.builtAt,
              sha256: shardedMeta.indexSha256,
              bytes: nb.bytes,
              count: shardedMeta.count,
              records: allRecords,
              ...(shardedMeta.overrides ? { overrides: shardedMeta.overrides } : {}),
            };
            await storage.putMeta?.({
              key: feedIndexMetaKey(input.id, nb.notebookId),
              feedId: input.id,
              notebookId: nb.notebookId,
              index: consolidatedIndex,
              ...(nb.manifestSha256 ? { manifestSha256: nb.manifestSha256 } : {}),
              updatedAt: now(),
            });
            const liveUuids = new Set(allRecords.map((r) => r.uuid));
            const sweep = await storage.reconcileRemovedRecords?.(input.id, nb.notebookId, liveUuids);
            preservedPinned += sweep?.preservedPinned ?? 0;
          } else {
            // Legacy v9 fallback: indexes/notebooks/notebook.<slug>.json
            const nbIndex = assertNotebookIndex(await input.source.fetchChunk(nb.indexPath));
            emitIndexProgress('applying', nb.notebookId, idx);
            await storage.putMeta?.({
              key: feedIndexMetaKey(input.id, nb.notebookId),
              feedId: input.id,
              notebookId: nb.notebookId,
              index: nbIndex,
              ...(nb.manifestSha256 ? { manifestSha256: nb.manifestSha256 } : {}),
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
            const legacyRes = await ingestMetadataInMicroBatches(storage, {
              feedId: input.id,
              notebookId: nb.notebookId,
              slug: nb.slug,
              records: nbIndex.records,
              importedAt: now(),
            });
            addedNotes += legacyRes.added;
            updatedNotes += legacyRes.updated;
            const liveUuids = new Set(nbIndex.records.map((r) => r.uuid));
            const sweep = await storage.reconcileRemovedRecords?.(input.id, nb.notebookId, liveUuids);
            preservedPinned += sweep?.preservedPinned ?? 0;
          }
        }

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
      const normalizedOfflineIds = Array.isArray(input.offlineNotebookIds)
        ? new Set(input.offlineNotebookIds.map((id) => normalizeNotebookChunkId(id)))
        : null;
      const explicitOfflineIds = normalizedOfflineIds
        ? targetNotebooks
            .map((nb) => nb.notebookId)
            .filter((id) => normalizedOfflineIds.has(id))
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
          addedNotes += appliedOffline.addedNotes;
          updatedNotes += appliedOffline.updatedNotes;
        }
      }

      result.outcome = anyFetched ? 'imported' : 'current';
      if (anyFetched) {
        result.applied = true;
        result.importedVersion = head?.feedVersion ?? manifest.version;
        result.added = addedNotes;
        result.updated = updatedNotes;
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
