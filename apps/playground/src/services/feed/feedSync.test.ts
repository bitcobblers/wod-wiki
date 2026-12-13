import { describe, expect, it, vi } from 'bun:test';
import { createHash } from 'node:crypto';
import { compileSeedRow } from '../../../../../packages/tools/src/seedbuild/compiler';
import { SEED_SCHEMA, emptySeedMeta, seedMetaKey, type SeedMetaRecord } from '@/types/seed';
import { InMemoryFeedStorage, type SeedChunkWrite, type SeedChunkResult } from './FeedImportStorage';
import { CountingFeedSource, InMemoryFeedSource } from './InMemoryFeedSource';
import { feedFixture as fixture } from './feedFixture';
import { adoptLegacyCoreRegistryCheckpoint, adoptLegacyFeedCheckpoints, isFeedSourceSynced, runBootFeedSync, runFeedSync, runFeedSyncDetailed, readFeedCoverage, readFeedStatus, syncFeedSource, syncNotebook, FEED_IMPORT_FLAG, isFeedImportEnabled, type FeedSourceSpec, type FeedSyncProgress } from './feedSync';
import {
  PriorityLaneScheduler,
  createFeedWorkerMessageHandler,
  type FeedWorkerToMain,
} from './feedSync.worker';
import { resetLazySyncQueueForTest } from './lazySyncQueue';
import { isFeedSubscribed, resetFeedSubscriptionsForTest, setFeedOfflinePolicy, setFeedSubscribed, subscribeFeedSubscriptions } from './feedSubscriptions';
import type { IFeedSource } from './IFeedSource';

function spec(source: IFeedSource, id = 'core', embeddedVersion = 0): FeedSourceSpec { return { source, id, label: id, url: `https://feed.test/${id}/`, embeddedVersion }; }
const source = () => fixture([compileSeedRow('markdown/canvas/a.md', '# A')], 1, 'canvas');

describe('seed sync orchestration', () => {
  it('disabled sync never fetches', async () => {
    const counting = new CountingFeedSource(source());
    expect(await runFeedSync({ sources: [spec(counting)], storage: new InMemoryFeedStorage(), isEnabled: () => false })).toBe('disabled');
    expect(counting.fetchManifestCalls).toBe(0);
  });
  it('current embedded version skips fetch, other sources remain independently scoped', async () => {
    const storage = new InMemoryFeedStorage();
    await storage.putSeedMeta({ ...emptySeedMeta(seedMetaKey('core')), seedVersion: 1 });
    const counting = new CountingFeedSource(source());
    expect(await runFeedSync({ sources: [spec(counting, 'core', 1)], storage, isEnabled: () => true })).toBe('current');
    expect(counting.fetchManifestCalls).toBe(0);
    expect(await syncFeedSource('community', { sources: [spec(source(), 'core'), spec(source(), 'community')], storage, isEnabled: () => true })).toBe('imported');
    expect((await storage.getSeedMeta(seedMetaKey('community')))?.seedVersion).toBe(1);
  });
  it('refuses incompatible checkpoints without migration', async () => {
    const storage = new InMemoryFeedStorage();
    const old = { ...emptySeedMeta(seedMetaKey('core')), schema: SEED_SCHEMA - 1, seedVersion: 1 };
    await storage.putSeedMeta(old);
    expect(await runFeedSync({ sources: [spec(source())], storage, isEnabled: () => true })).toBe('error');
    expect(await storage.getSeedMeta(old.key)).toEqual(old);
  });
  it('fresh competing claim reports busy and preserves its owner', async () => {
    const storage = new InMemoryFeedStorage();
    const meta = { ...emptySeedMeta(seedMetaKey('core')), claim: { owner: 'other', at: 50 } };
    await storage.putSeedMeta(meta);
    expect(await runFeedSync({ sources: [spec(source())], storage, isEnabled: () => true, now: () => 100, owner: 'mine' })).toBe('busy');
    expect(await storage.getSeedMeta(meta.key)).toEqual(meta);
  });
  it('releases its claim on failed chunk and publishes only committed progress', async () => {
    class FailingStorage extends InMemoryFeedStorage {
      async applyChunk(write: SeedChunkWrite): Promise<SeedChunkResult> {
        if (write.chunkId === 'notebook.beta') throw new Error('beta failed');
        return super.applyChunk(write);
      }
    }
    const a = compileSeedRow('markdown/canvas/a.md', '# A');
    const b = compileSeedRow('markdown/notebooks/beta/b.md', '# B');
    const src = new InMemoryFeedSource({ schema: SEED_SCHEMA, version: 1, builtAt: new Date(1).toISOString(), chunks: [
      { id: 'canvas', path: 'chunks/canvas.json', sha256: 'a'.repeat(64), bytes: 1, count: 1 },
      { id: 'notebook.beta', path: 'chunks/beta.json', sha256: 'b'.repeat(64), bytes: 1, count: 1 },
    ] }, { 'chunks/canvas.json': [a], 'chunks/beta.json': [b] });
    const storage = new FailingStorage(), progress: FeedSyncProgress[] = [];
    expect(await runFeedSync({ sources: [spec(src)], storage, isEnabled: () => true, onProgress: (p) => progress.push(p) })).toBe('error');
    const checkpoint = await storage.getSeedMeta(seedMetaKey('core'));
    expect(Object.keys(checkpoint!.chunks)).toEqual(['canvas']);
    expect(checkpoint!.claim).toBeNull();
    expect(progress.filter((p): p is FeedSyncProgress & { chunkId: string | null } => p.phase === 'committed').map((p) => p.chunkId)).toEqual(['canvas']);
    expect(await storage.storageInstance.readonly('notes').count()).toBe(1);
  });
  it('coverage needs no remote read and default flag can be disabled', async () => {
    const storage = new InMemoryFeedStorage();
    await storage.putSeedMeta({ ...emptySeedMeta(seedMetaKey('core')), seedVersion: 1 });
    expect(await readFeedCoverage({ storage, sources: [spec(source())] })).toEqual({ coreImported: true, libraryImported: false });
    localStorage.removeItem(FEED_IMPORT_FLAG);
    expect(isFeedImportEnabled()).toBe(true);
    localStorage.setItem(FEED_IMPORT_FLAG, '0');
    expect(isFeedImportEnabled()).toBe(false);
    localStorage.removeItem(FEED_IMPORT_FLAG);
  });
});

describe('seed-level identity', () => {
  const games = compileSeedRow('markdown/notebooks/crossfit-games/g.md', '# Games');
  const heroes = compileSeedRow('markdown/notebooks/crossfit-heroes/h.md', '# Heroes');
  /** One seed publishing TWO notebooks — the case the seed unit exists for. */
  const twoNotebookSeed = () => {
    const chunks = [
      { id: 'notebook.crossfit-games', rows: [games] },
      { id: 'notebook.crossfit-heroes', rows: [heroes] },
    ].map(({ id, rows }) => {
      const body = JSON.stringify(rows);
      return {
        id,
        rows,
        entry: {
          id,
          path: `chunks/${id}.json`,
          sha256: createHash('sha256').update(body).digest('hex'),
          bytes: new TextEncoder().encode(body).length,
          count: rows.length,
        },
      };
    });
    return new InMemoryFeedSource(
      { schema: SEED_SCHEMA, version: 3, builtAt: new Date(3).toISOString(), chunks: chunks.map((c) => c.entry) },
      Object.fromEntries(chunks.map((c) => [c.entry.path, c.rows])),
    );
  };

  it('stamps the source tier on the checkpoint, so the built-in corpus keeps its precedence', async () => {
    const storage = new InMemoryFeedStorage();
    const sources = [{ ...spec(twoNotebookSeed(), 'seed-crossfit'), tier: 'community' as const }];
    expect(await runFeedSync({ sources, storage, isEnabled: () => true })).toBe('imported');
    const meta = await storage.getSeedMeta(seedMetaKey('seed-crossfit'));
    expect(meta?.tier).toBe('community');
    expect(Object.keys(meta!.chunks).sort()).toEqual(['notebook.crossfit-games', 'notebook.crossfit-heroes']);
  });

  it('one Subscribe applies every notebook the seed publishes', async () => {
    const storage = new InMemoryFeedStorage();
    const sources = [spec(twoNotebookSeed(), 'sport-crossfit')];
    expect(await syncFeedSource('sport-crossfit', { sources, storage, isEnabled: () => true })).toBe('imported');
    const status = await readFeedStatus({ sources, storage, now: () => 7 });
    expect(status.sources[0]!.notebooks.map((n) => ({ label: n.label, chunkId: n.chunkId, imported: n.imported }))).toEqual([
      { label: 'CrossFit Games', chunkId: 'notebook.crossfit-games', imported: true },
      { label: 'CrossFit Heroes', chunkId: 'notebook.crossfit-heroes', imported: true },
    ]);
    expect(status.sources[0]!.count).toBe(2);
  });

  it('names the notebooks from the registry when the manifest is unreachable', async () => {
    const storage = new InMemoryFeedStorage();
    const offline: IFeedSource = {
      fetchManifest: () => Promise.reject(new Error('offline')),
      fetchChunk: () => Promise.resolve([]),
    };
    const status = await readFeedStatus({ sources: [spec(offline, 'sport-crossfit')], storage });
    expect(status.sources[0]!.remote).toBeNull();
    expect(status.sources[0]!.notebooks.map((n) => n.chunkId)).toEqual([
      'notebook.crossfit-games',
      'notebook.crossfit-girls',
      'notebook.crossfit-heroes',
      'notebook.crossfit-programming',
    ]);
    expect(status.sources[0]!.notebooks.every((n) => !n.imported)).toBe(true);
  });
});

describe('feed identity in the sync surface', () => {
  it('reports one id for the feed — the registry id it syncs from', async () => {
    const storage = new InMemoryFeedStorage();
    const sources = [spec(source(), 'seed-crossfit')];
    const status = await readFeedStatus({ sources, storage, now: () => 7 });
    const reported = status.sources[0]!;
    expect(reported.id).toBe('seed-crossfit');
    // The checkpoint, the URL, and the precedence are unchanged.
    expect(reported.url).toBe('https://feed.test/seed-crossfit/');
    expect(reported.stored).toBeNull();
  });

  it('names the feed on every progress event', async () => {
    const storage = new InMemoryFeedStorage();
    const progress: FeedSyncProgress[] = [];
    await runFeedSync({
      sources: [spec(source(), 'community')],
      storage,
      isEnabled: () => true,
      onProgress: (event) => progress.push(event),
    });
    expect(progress.length).toBeGreaterThan(0);
    for (const event of progress) {
      expect(event.sourceId).toBe('community');
      expect(event.sourceLabel).toBe('community');
    }
  });
});

describe('legacy checkpoint adoption', () => {
  it('folds pre-seed-unit per-notebook checkpoints into the seed checkpoint once', async () => {
    const storage = new InMemoryFeedStorage();
    await storage.putSeedMeta({
      ...emptySeedMeta(seedMetaKey('community-crossfit-games')),
      seedVersion: 4, builtAt: 'b4', importedAt: 40, tier: 'community',
      chunks: { 'notebook.crossfit-games': { sha256: 'a'.repeat(64), noteIds: ['note-games'] } },
    });
    await storage.putSeedMeta({
      ...emptySeedMeta(seedMetaKey('community-crossfit-heroes')),
      seedVersion: 7, builtAt: 'b7', importedAt: 70,
      chunks: { 'notebook.crossfit-heroes': { sha256: 'b'.repeat(64), noteIds: ['note-heroes'] } },
    });

    expect(await adoptLegacyFeedCheckpoints({ storage })).toBe(1);
    const merged = await storage.getSeedMeta(seedMetaKey('sport-crossfit'));
    expect(merged).toMatchObject({ seedVersion: 7, builtAt: 'b7', importedAt: 70, tier: 'community' });
    expect(merged!.chunks['notebook.crossfit-games'].noteIds).toEqual(['note-games']);
    expect(merged!.chunks['notebook.crossfit-heroes'].noteIds).toEqual(['note-heroes']);
    // Ownership lives in exactly one record after the fold.
    expect((await storage.getSeedMeta(seedMetaKey('community-crossfit-games')))?.chunks).toEqual({});
    expect((await storage.getSeedMeta(seedMetaKey('community-crossfit-heroes')))?.seedVersion).toBe(0);
    // Idempotent: the seed checkpoint now exists and is never clobbered.
    expect(await adoptLegacyFeedCheckpoints({ storage })).toBe(0);
    expect((await storage.getSeedMeta(seedMetaKey('sport-crossfit')))?.seedVersion).toBe(7);
  });

  it('adopts nothing when no seed has legacy rows', async () => {
    expect(await adoptLegacyFeedCheckpoints({ storage: new InMemoryFeedStorage() })).toBe(0);
  });
});

describe('legacy core registry migration', () => {
  it('folds the retired remote registry into core, invalidated, and blanks the legacy record', async () => {
    const storage = new InMemoryFeedStorage();
    await storage.putSeedMeta({
      ...emptySeedMeta(seedMetaKey('core')),
      seedVersion: 5, builtAt: 'b5', importedAt: 50,
      chunks: {
        canvas: { sha256: 'c'.repeat(64), noteIds: ['note-canvas'] },
        efforts: { sha256: 'e'.repeat(64), noteIds: ['note-local-effort'] },
      },
    });
    await storage.putSeedMeta({
      ...emptySeedMeta(seedMetaKey('seed-core')),
      seedVersion: 3, builtAt: 'b3', importedAt: 30, tier: 'community',
      claim: { owner: 'old', at: 1 },
      chunks: {
        efforts: { sha256: 'x'.repeat(64), noteIds: ['note-remote-effort'] },
        dashboards: { sha256: 'd'.repeat(64), noteIds: ['note-dashboards'] },
      },
    });

    expect(await adoptLegacyCoreRegistryCheckpoint({ storage })).toBe(true);
    const core = await storage.getSeedMeta(seedMetaKey('core'));
    // Invalidated so the next core sync revalidates every folded record —
    // but the version survives: returning users stay offline-ready.
    expect(core).toMatchObject({ seedVersion: 5, builtAt: '', claim: null });
    // Core's own memberships survive; the registry's chunks fold in — a
    // chunk both own unions its note ids so neither build's rows lose ownership.
    expect(core!.chunks.canvas).toEqual({ sha256: 'c'.repeat(64), noteIds: ['note-canvas'] });
    expect(core!.chunks.efforts!.noteIds).toEqual(['note-local-effort', 'note-remote-effort']);
    expect(core!.chunks.dashboards).toEqual({ sha256: 'd'.repeat(64), noteIds: ['note-dashboards'] });
    // The legacy checkpoint is blanked — ownership lives in exactly one record.
    const legacy = await storage.getSeedMeta(seedMetaKey('seed-core'));
    expect(legacy).toMatchObject({ seedVersion: 0, builtAt: '', chunks: {}, claim: null });
  });

  it('is idempotent: a blanked legacy record is skipped and core is never clobbered', async () => {
    const storage = new InMemoryFeedStorage();
    const core = {
      ...emptySeedMeta(seedMetaKey('core')),
      seedVersion: 7, builtAt: 'b7', importedAt: 70,
      chunks: { canvas: { sha256: 'c'.repeat(64), noteIds: ['note-canvas'] } },
    };
    await storage.putSeedMeta(core);
    await storage.putSeedMeta(emptySeedMeta(seedMetaKey('seed-core')));

    expect(await adoptLegacyCoreRegistryCheckpoint({ storage })).toBe(false);
    expect(await storage.getSeedMeta(seedMetaKey('core'))).toEqual(core);
  });

  it('upgrades a partial legacy import: version 0 with nonblank chunks/claim, optional noteIds tolerated', async () => {
    const storage = new InMemoryFeedStorage();
    await storage.putSeedMeta({
      ...emptySeedMeta(seedMetaKey('core')),
      seedVersion: 4, builtAt: 'b4', importedAt: 40,
      // Older checkpoints may omit noteIds on their memberships.
      chunks: { canvas: { sha256: 'c'.repeat(64) }, efforts: { sha256: 'e'.repeat(64) } },
    });
    // A crashed sync left the retired registry at version 0 — but its
    // memberships and claim are real and must still fold.
    await storage.putSeedMeta({
      ...emptySeedMeta(seedMetaKey('seed-core')),
      claim: { owner: 'crashed', at: 1 },
      chunks: {
        efforts: { sha256: 'x'.repeat(64) },
        equipment: { sha256: 'q'.repeat(64) },
        dashboards: { sha256: 'd'.repeat(64), noteIds: ['note-dashboards'] },
      },
    });

    expect(await adoptLegacyCoreRegistryCheckpoint({ storage })).toBe(true);
    const core = await storage.getSeedMeta(seedMetaKey('core'));
    expect(core).toMatchObject({ seedVersion: 4, builtAt: '', claim: null });
    // Memberships fold without throwing; a chunk both own unions to an
    // (empty) note id list; newly folded chunks normalize noteIds to [].
    expect(core!.chunks.canvas).toEqual({ sha256: 'c'.repeat(64) });
    expect(core!.chunks.efforts).toEqual({ sha256: 'e'.repeat(64), noteIds: [] });
    expect(core!.chunks.equipment).toEqual({ sha256: 'q'.repeat(64), noteIds: [] });
    expect(core!.chunks.dashboards).toEqual({ sha256: 'd'.repeat(64), noteIds: ['note-dashboards'] });
    expect((await storage.getSeedMeta(seedMetaKey('seed-core')))?.chunks).toEqual({});
    // Idempotent: the now-truly-blank record is skipped on the next boot.
    expect(await adoptLegacyCoreRegistryCheckpoint({ storage })).toBe(false);
  });

  it('skips a legacy record missing its chunks map without throwing', async () => {
    const storage = new InMemoryFeedStorage();
    const core = {
      ...emptySeedMeta(seedMetaKey('core')),
      seedVersion: 2, builtAt: 'b2', importedAt: 20,
      chunks: { canvas: { sha256: 'c'.repeat(64), noteIds: ['note-canvas'] } },
    };
    await storage.putSeedMeta(core);
    await storage.putSeedMeta({ ...emptySeedMeta(seedMetaKey('seed-core')), chunks: undefined } as SeedMetaRecord);

    expect(await adoptLegacyCoreRegistryCheckpoint({ storage })).toBe(false);
    expect(await storage.getSeedMeta(seedMetaKey('core'))).toEqual(core);
  });

  it('the invalidated core checkpoint makes the next boot sync re-import core', async () => {
    const storage = new InMemoryFeedStorage();
    // Stored core matches the manifest's version AND builtAt — without the
    // migration this returning visit would decide 'current' and skip.
    await storage.putSeedMeta({
      ...emptySeedMeta(seedMetaKey('core')),
      seedVersion: 5, builtAt: new Date(5).toISOString(), importedAt: 50,
      chunks: { canvas: { sha256: 'c'.repeat(64), noteIds: ['note-canvas'] } },
    });
    await storage.putSeedMeta({
      ...emptySeedMeta(seedMetaKey('seed-core')),
      seedVersion: 2, builtAt: 'b2', importedAt: 20,
      chunks: { efforts: { sha256: 'x'.repeat(64), noteIds: ['note-efforts'] } },
    });
    expect(await adoptLegacyCoreRegistryCheckpoint({ storage })).toBe(true);

    const counting = new CountingFeedSource(fixture([compileSeedRow('markdown/canvas/a.md', '# A')], 5, 'canvas'));
    expect(await runBootFeedSync({ sources: [spec(counting, 'core', 5)], storage, isEnabled: () => true })).toBe('imported');
    // Exactly one manifest read: forwarded from runSourceSyncCore to FeedImporter
    expect(counting.fetchManifestCalls).toBe(1);
    const core = await storage.getSeedMeta(seedMetaKey('core'));
    expect(core?.seedVersion).toBe(5);
    expect(core?.builtAt).toBe(new Date(5).toISOString());
    expect(core?.chunks.canvas).toBeTruthy();
    // The retired registry is no source — only the migration touched its record.
    expect((await storage.getSeedMeta(seedMetaKey('seed-core')))?.seedVersion).toBe(0);
  });

  it('repeated failed boot fetches leave the prior core version intact (offline-ready)', async () => {
    const storage = new InMemoryFeedStorage();
    await storage.putSeedMeta({
      ...emptySeedMeta(seedMetaKey('core')),
      seedVersion: 7, builtAt: new Date(7).toISOString(), importedAt: 70,
      chunks: { canvas: { sha256: 'c'.repeat(64), noteIds: ['note-canvas'] } },
    });
    await storage.putSeedMeta({
      ...emptySeedMeta(seedMetaKey('seed-core')),
      seedVersion: 3, builtAt: 'b3', importedAt: 30,
      chunks: { efforts: { sha256: 'x'.repeat(64), noteIds: ['note-efforts'] } },
    });
    const offline: IFeedSource = {
      fetchManifest: () => Promise.reject(new Error('offline')),
      fetchChunk: () => Promise.resolve([]),
    };
    for (let i = 0; i < 2; i++) {
      expect(await runBootFeedSync({ sources: [spec(offline, 'core', 7)], storage, isEnabled: () => true })).toBe('error');
    }
    const core = await storage.getSeedMeta(seedMetaKey('core'));
    // Still offline-ready: the imported verdict (version) survives repeated
    // failed boots; only the revalidation trigger (builtAt/claim) changed.
    expect(core?.seedVersion).toBe(7);
    expect(core?.claim ?? null).toBeNull();
    expect(core?.chunks.canvas).toEqual({ sha256: 'c'.repeat(64), noteIds: ['note-canvas'] });
    // The fold landed once; the legacy record stays blank across retries.
    expect(core?.chunks.efforts?.noteIds).toEqual(['note-efforts']);
    expect((await storage.getSeedMeta(seedMetaKey('seed-core')))?.seedVersion).toBe(0);
  });
});

describe('WW-177 / WW-145: index-only coverage & progress emission', () => {
  it('treats subscribed index-only feeds with catalog:<id> as synced without seed:<id>, while keeping unsubscribed or empty feeds false', async () => {
    localStorage.clear();
    resetFeedSubscriptionsForTest();
    const storage = new InMemoryFeedStorage();
    await storage.putSeedMeta({ ...emptySeedMeta(seedMetaKey('core')), seedVersion: 1 });

    const coreSpec = spec(source(), 'core', 1);
    const libSpec: FeedSourceSpec = {
      ...spec(source(), 'sport-hyrox', 0),
      autoImport: false,
    };
    const sources = [coreSpec, libSpec];

    // Neither seed:<id> nor catalog:<id> -> libraryImported: false
    expect(await isFeedSourceSynced(libSpec, storage)).toBe(false);
    expect(await readFeedCoverage({ storage, sources })).toEqual({
      coreImported: true,
      libraryImported: false,
    });

    // Cached catalog:<id> while unsubscribed (e.g. probed & declined or unsubscribed) -> libraryImported: false
    await storage.putMeta({
      key: 'catalog:sport-hyrox',
      feedId: 'sport-hyrox',
      manifest: { schema: SEED_SCHEMA, version: 3, builtAt: new Date(3).toISOString(), chunks: [] },
      updatedAt: Date.now(),
    });
    expect(await isFeedSourceSynced(libSpec, storage)).toBe(false);
    expect(await readFeedCoverage({ storage, sources })).toEqual({
      coreImported: true,
      libraryImported: false,
    });

    // Subscribed index-only with valid catalog:<id> -> libraryImported: true
    setFeedSubscribed('sport-hyrox', true);
    setFeedOfflinePolicy('sport-hyrox', 'index-only');
    expect(await isFeedSourceSynced(libSpec, storage)).toBe(true);
    expect(await readFeedCoverage({ storage, sources })).toEqual({
      coreImported: true,
      libraryImported: true,
    });

    // offline-full requires seed:<id>, not merely catalog:<id>
    setFeedOfflinePolicy('sport-hyrox', 'offline-full');
    expect(await isFeedSourceSynced(libSpec, storage)).toBe(false);
    expect(await readFeedCoverage({ storage, sources })).toEqual({
      coreImported: true,
      libraryImported: false,
    });
  });

  it('emits checking, fetching, applying, committed, and finished progress events for index-only notebook syncs', async () => {
    localStorage.clear();
    resetFeedSubscriptionsForTest();
    const storage = new InMemoryFeedStorage();
    const nbIndex = {
      notebookId: 'notebook.demo',
      label: 'Demo',
      indexPath: 'indexes/notebooks/notebook.demo.json',
      version: 2,
      commit: 'c2',
      builtAt: new Date(2).toISOString(),
      sha256: 'a'.repeat(64),
      bytes: 128,
      count: 1,
      records: [],
    };
    const manifest = {
      schema: SEED_SCHEMA,
      version: 2,
      builtAt: new Date(2).toISOString(),
      chunks: [],
      notebooks: [
        {
          notebookId: 'notebook.demo',
          label: 'Demo',
          indexPath: 'indexes/notebooks/notebook.demo.json',
          version: 2,
          commit: 'c2',
          builtAt: new Date(2).toISOString(),
          sha256: 'a'.repeat(64),
          bytes: 128,
          count: 1,
        },
      ],
    };
    const indexOnlySource = new InMemoryFeedSource(manifest, {
      'indexes/notebooks/notebook.demo.json': nbIndex as unknown as never[],
    });
    const progress: FeedSyncProgress[] = [];
    const outcome = await runFeedSync({
      sources: [{ ...spec(indexOnlySource, 'demo-lib', 0), autoImport: false }],
      storage,
      offlinePolicy: 'index-only',
      isEnabled: () => true,
      onProgress: (event) => progress.push(event),
    });

    expect(outcome).toBe('imported');
    expect(progress.map((p) => p.phase)).toEqual([
      'checking',
      'fetching',
      'applying',
      'committed',
      'finished',
    ]);
    const committed = progress.find((p) => p.phase === 'committed');
    expect(committed).toMatchObject({
      sourceId: 'demo-lib',
      chunkId: 'notebook.demo',
      completedChunks: 1,
      totalChunks: 1,
    });
  });
});

describe('4-lane priority scheduler & P0 worker preemption', () => {
  it('PriorityLaneScheduler executes P0 > P1 > P2 > P3 and keeps FIFO within each lane', async () => {
    const scheduler = new PriorityLaneScheduler();
    const order: string[] = [];

    const p = scheduler.enqueueMany([
      { id: 'p3-a', lane: 'P3', run: async () => { order.push('P3-a'); return 'P3-a'; } },
      { id: 'p2-a', lane: 'P2', run: async () => { order.push('P2-a'); return 'P2-a'; } },
      { id: 'p1-a', lane: 'P1', run: async () => { order.push('P1-a'); return 'P1-a'; } },
      { id: 'p3-b', lane: 'P3', run: async () => { order.push('P3-b'); return 'P3-b'; } },
      { id: 'p0-a', lane: 'P0', run: async () => { order.push('P0-a'); return 'P0-a'; } },
      { id: 'p2-b', lane: 'P2', run: async () => { order.push('P2-b'); return 'P2-b'; } },
      { id: 'p1-b', lane: 'P1', run: async () => { order.push('P1-b'); return 'P1-b'; } },
    ]);

    await p;
    expect(order).toEqual(['P0-a', 'P1-a', 'P1-b', 'P2-a', 'P2-b', 'P3-a', 'P3-b']);
  });

  it('worker message handler runs P0 p0-hydrate ahead of queued P2/P3 background feeds', async () => {
    const events: FeedWorkerToMain[] = [];
    const executionOrder: string[] = [];
    let releaseFirstSource!: () => void;
    const firstSourceGate = new Promise<void>((resolve) => {
      releaseFirstSource = resolve;
    });
    let firstStarted!: () => void;
    const firstStartedPromise = new Promise<void>((resolve) => {
      firstStarted = resolve;
    });

    const storage = new InMemoryFeedStorage();
    const closeSpy = vi.fn(async () => undefined);
    const fakeWorkerStorage = Object.assign(storage, {
      storageInstance: Object.assign(storage.storageInstance, { close: closeSpy }),
    });

    let resolveDone!: () => void;
    const donePromise = new Promise<void>((resolve) => {
      resolveDone = resolve;
    });
    let resolveP0!: () => void;
    const p0Promise = new Promise<void>((resolve) => {
      resolveP0 = resolve;
    });

    const handler = createFeedWorkerMessageHandler(
      (msg) => {
        events.push(msg);
        if (msg.type === 'done' && msg.requestId === 'bg-run') resolveDone();
        if (msg.type === 'p0-hydrated' && msg.requestId === 'p0-req-1') resolveP0();
      },
      {
        openStorage: () => fakeWorkerStorage as never,
        runSourceSync: async (input) => {
          executionOrder.push(`sync:${input.id}`);
          if (input.id === 'bg-1') {
            firstStarted();
            await firstSourceGate;
          }
          return {
            outcome: 'current',
            error: null,
            manifestChecked: true,
            hadCheckpoint: true,
          };
        },
        hydrateRecord: async (_storage, msg) => {
          executionOrder.push(`p0:${msg.noteId}`);
        },
      },
    );

    handler({
      data: {
        type: 'run',
        requestId: 'bg-run',
        dbName: 'test-db',
        userId: null,
        owner: 'test-owner',
        background: true,
        sources: [
          {
            id: 'bg-1',
            label: 'BG 1',
            url: 'https://feed.test/bg-1/',
            embeddedVersion: 0,
            autoSyncOn: true,
            offlinePolicy: 'offline-full',
          },
          {
            id: 'bg-2',
            label: 'BG 2',
            url: 'https://feed.test/bg-2/',
            embeddedVersion: 0,
            autoSyncOn: true,
            offlinePolicy: 'offline-full',
          },
        ],
      },
    } as MessageEvent<never>);

    await firstStartedPromise;

    // While bg-1 (P3) is running and bg-2 (P3) is queued, dispatch an interactive P0 hydrate.
    handler({
      data: {
        type: 'p0-hydrate',
        requestId: 'p0-req-1',
        dbName: 'test-db',
        userId: null,
        noteId: 'lazy-uuid-99',
        feedId: 'sport-crossfit',
        feedUrl: 'https://feed.test/crossfit/',
      },
    } as MessageEvent<never>);

    releaseFirstSource();

    await Promise.all([donePromise, p0Promise]);

    expect(executionOrder).toEqual(['sync:bg-1', 'p0:lazy-uuid-99', 'sync:bg-2']);
    const p0Event = events.find((e) => e.type === 'p0-hydrated');
    expect(p0Event).toEqual({
      type: 'p0-hydrated',
      requestId: 'p0-req-1',
      noteId: 'lazy-uuid-99',
      ok: true,
    });
    expect(closeSpy).toHaveBeenCalledTimes(1);
  });

  it('orders runFeedSync sources by P0..P3 priority and installs online lazy-sync drain', async () => {
    const originalWindow = (globalThis as { window?: unknown }).window;
    const target = new EventTarget();
    const addSpy = vi.spyOn(target, 'addEventListener');
    Object.defineProperty(globalThis, 'window', {
      value: target,
      configurable: true,
      writable: true,
    });

    try {
      const storage = new InMemoryFeedStorage();
      const order: string[] = [];
      const makeTrackedSource = (id: string): IFeedSource => ({
        fetchManifest: async () => {
          order.push(id);
          return { schema: SEED_SCHEMA, version: 1, builtAt: new Date(1).toISOString(), chunks: [] };
        },
        fetchChunk: async () => [],
      });

      await runFeedSync({
        storage,
        isEnabled: () => true,
        sources: [
          { ...spec(makeTrackedSource('idle-p3'), 'idle-p3'), priority: 'P3' },
          { ...spec(makeTrackedSource('bg-p2'), 'bg-p2'), priority: 'P2' },
          { ...spec(makeTrackedSource('visible-p1'), 'visible-p1'), priority: 'P1' },
          { ...spec(makeTrackedSource('interactive-p0'), 'interactive-p0'), priority: 'P0' },
        ],
      });

      expect(order).toEqual(['interactive-p0', 'visible-p1', 'bg-p2', 'idle-p3']);
      expect(addSpy).toHaveBeenCalledWith('online', expect.any(Function));

      // syncNotebook defaults to P1
      order.length = 0;
      await syncNotebook('visible-nb', 'notebook.demo', {
        storage,
        isEnabled: () => true,
        sources: [spec(makeTrackedSource('visible-nb'), 'visible-nb')],
      });
      expect(order).toEqual(['visible-nb']);
    } finally {
      resetLazySyncQueueForTest();
      if (originalWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        Object.defineProperty(globalThis, 'window', {
          value: originalWindow,
          configurable: true,
          writable: true,
        });
      }
    }
  });
});

describe('WW-246 & WW-247: runFeedSyncDetailed partial failure and subscribeSucceeded', () => {
  it('returns partial summary, subscribes succeeded community sources (including index-only), notifies listeners, and updates readFeedCoverage', async () => {
    resetFeedSubscriptionsForTest();
    const storage = new InMemoryFeedStorage();
    const failingSource: IFeedSource = {
      fetchManifest: async () => {
        throw new Error('HTTP 404 Not Found');
      },
      fetchChunk: async () => [],
    };
    const coreSpec: FeedSourceSpec = {
      ...spec(source(), 'core'),
      tier: 'core',
    };
    const crossfitSpec: FeedSourceSpec = {
      ...spec(fixture([compileSeedRow('markdown/notebooks/crossfit-girls/fran.md', '# Fran')], 2, 'notebook.crossfit-girls'), 'sport-crossfit'),
      label: 'CrossFit',
      autoImport: false,
      tier: 'community',
    };
    const hyroxSpec: FeedSourceSpec = {
      ...spec(fixture([compileSeedRow('markdown/notebooks/hyrox/sim.md', '# Sim')], 2, 'notebook.hyrox'), 'sport-hyrox'),
      label: 'HYROX',
      autoImport: false,
      tier: 'community',
    };
    const brokenSpec: FeedSourceSpec = {
      ...spec(failingSource, 'sport-broken'),
      label: 'Broken Feed',
      autoImport: false,
      tier: 'community',
    };

    // Index-only community feed starts unsubscribed
    setFeedOfflinePolicy('sport-hyrox', 'index-only');
    expect(isFeedSubscribed('sport-crossfit')).toBe(false);
    expect(isFeedSubscribed('sport-hyrox')).toBe(false);

    let subNotifications = 0;
    const unsub = subscribeFeedSubscriptions(() => {
      subNotifications += 1;
    });

    try {
      const summary = await runFeedSyncDetailed({
        storage,
        isEnabled: () => true,
        force: true,
        subscribeSucceeded: true,
        sources: [coreSpec, crossfitSpec, hyroxSpec, brokenSpec],
      });

      expect(summary.status).toBe('partial');
      expect(summary.legacyOutcome).toBe('error');
      expect(summary.total).toBe(4);
      expect(summary.succeeded).toBe(3);
      expect(summary.failed).toBe(1);
      expect(summary.failedEntries.map((e) => e.id)).toEqual(['sport-broken']);

      // Succeeded community feeds are subscribed; failed feed stays unsubscribed
      expect(isFeedSubscribed('sport-crossfit')).toBe(true);
      expect(isFeedSubscribed('sport-hyrox')).toBe(true);
      expect(isFeedSubscribed('sport-broken')).toBe(false);
      expect(subNotifications).toBeGreaterThan(0);

      // Index-only feed now counts as synced & readFeedCoverage reflects libraryImported === true
      expect(await isFeedSourceSynced(hyroxSpec, storage)).toBe(true);
      const coverage = await readFeedCoverage({
        storage,
        sources: [coreSpec, crossfitSpec, hyroxSpec, brokenSpec],
      });
      expect(coverage).toEqual({ coreImported: true, libraryImported: true });
    } finally {
      unsub();
      resetFeedSubscriptionsForTest();
    }
  });

  it('WW-145: applySourceResult flushes checkedAt persistence before resolving', async () => {
    const { hydrateFeedStateFromStorage } = await import('./feedSubscriptions');
    const storage = new InMemoryFeedStorage();
    const base = storage.storageInstance;
    let delayMetaWrite = false;
    let metaWriteCompleted = false;
    const delayedMetaStorage: typeof base = {
      readonly: base.readonly.bind(base),
      readwrite: base.readwrite.bind(base),
      async transaction(stores, mode, fn) {
        const includesMeta = (stores as readonly string[]).includes('meta');
        return base.transaction(stores, mode, async (tx) => {
          if (delayMetaWrite && mode === 'readwrite' && includesMeta) {
            await new Promise((resolve) => setTimeout(resolve, 150));
          }
          const res = await fn(tx);
          if (delayMetaWrite && mode === 'readwrite' && includesMeta) {
            metaWriteCompleted = true;
          }
          return res;
        });
      },
      wipe: base.wipe.bind(base),
      close: base.close.bind(base),
    };

    resetFeedSubscriptionsForTest();
    try {
      await hydrateFeedStateFromStorage(delayedMetaStorage);

      const feedSpec = spec(source(), 'sport-crossfit');
      delayMetaWrite = true;
      const checkedTime = 1_760_000_123_000;
      const outcome = await runFeedSync({
        sources: [feedSpec],
        storage,
        isEnabled: () => true,
        force: true,
        now: () => checkedTime,
      });

      expect(outcome).toBe('imported');
      expect(metaWriteCompleted).toBe(true);

      const status = await readFeedStatus({ sources: [feedSpec], storage });
      expect(status.sources[0]?.checkedAt).toBe(checkedTime);
    } finally {
      resetFeedSubscriptionsForTest();
    }
  });
});

