import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Session } from '@bitcobblers/wod-wiki-core';
import {
  feedIndexMetaKey,
  type FeedHeadManifest,
  type NotebookIndexDelta,
  type NotebookIndexMeta,
  type NotebookIndexPage,
  type SeedManifest,
  type SeedRecordRef,
} from '@bitcobblers/wod-wiki-engine';
import { compileSeedRow } from '../../../../../packages/tools/src/seedbuild/compiler';
import { StorageService } from '@/services/storage/StorageService';
import { NotebookService } from '@/services/NotebookService';
import { setupPlaygroundTestHost, type PlaygroundHostHandle } from '@/testing/host';
import { InMemoryFeedStorage } from './FeedImportStorage';
import { HttpFeedSource } from './HttpFeedSource';
import type { IFeedSource } from './IFeedSource';
import {
  isOfflineIndexedRecordError,
  playgroundFeedCatalogStore,
  resolveRemoteWorkout,
  saveFeedCatalogManifest,
} from './feedCatalog';
import { resetFeedRegistryStoreForTest } from './feedRegistryStore';
import { resetFeedSubscriptionsForTest } from './feedSubscriptions';
import { readFeedStatus, subscribeFeed, syncFeedSource, type FeedSourceSpec } from './feedSync';
import { feedHeadMetaKey } from './feedSyncCore';
import { resetSyncActivityForTest } from '@/services/syncActivity';

function makeUuid(n: number): string {
  return `01950000-0000-7000-8000-${String(n).padStart(12, '0')}`;
}

describe('Phase 2/3 T0-T3 incremental sync, metadata-full subscribe, Decision-5, and lazy body hydration', () => {
  beforeEach(() => {
    localStorage.clear();
    resetFeedSubscriptionsForTest();
    resetFeedRegistryStoreForTest();
    resetSyncActivityForTest();
  });

  it('checks T0 head.json with If-None-Match ETag (304 fast no-op) and falls back to manifest.json on 404', async () => {
    const storage = new InMemoryFeedStorage();
    const headRequests: Array<{ url: string; ifNoneMatch: string | null }> = [];
    const otherRequests: string[] = [];

    const headV1: FeedHeadManifest = {
      schema: 10,
      feedVersion: 1,
      manifestSha256: 'm'.repeat(64),
      builtAt: '2026-12-01T00:00:00.000Z',
      notebooks: {
        kettlebell: {
          slug: 'kettlebell',
          notebookId: 'notebook.kettlebell',
          version: 1,
          indexSha256: 'a'.repeat(64),
          count: 1,
          pages: 1,
          deltaFloor: 1,
        },
      },
    };
    const manifestV1: SeedManifest = {
      schema: 10,
      version: 1,
      builtAt: '2026-12-01T00:00:00.000Z',
      chunks: [],
      notebooks: [
        {
          notebookId: 'notebook.kettlebell',
          label: 'Kettlebell',
          indexPath: 'indexes/kettlebell/meta.json',
          version: 1,
          commit: 'c1',
          builtAt: '2026-12-01T00:00:00.000Z',
          sha256: 'a'.repeat(64),
          bytes: 200,
          count: 1,
        },
      ],
    };
    const metaV1: NotebookIndexMeta = {
      notebookId: 'notebook.kettlebell',
      slug: 'kettlebell',
      version: 1,
      indexSha256: 'a'.repeat(64),
      count: 1,
      pages: [{ page: 0, path: 'indexes/kettlebell/p0.11111111.json', sha256: '1'.repeat(64), count: 1 }],
    };
    const p0V1: NotebookIndexPage = {
      notebookId: 'notebook.kettlebell',
      page: 0,
      records: [
        {
          uuid: makeUuid(1),
          path: 'markdown/notebooks/kettlebell/swings.md',
          recordPath: `records/${makeUuid(1)}@v1.json`,
          commit: 'c1',
          version: 1,
          sha256: '2'.repeat(64),
          title: 'Heavy Swings',
          type: 'note',
          tags: ['equipment:kettlebell'],
          efforts: ['kettlebell-swing'],
          equipment: ['kettlebell'],
          statements: [{ blockId: 'b0', effort: 'kettlebell-swing', equipment: ['kettlebell'], timer: '10:00 EMOM' }],
        },
      ],
    };

    let headStatus = 200;
    const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url = String(input);
      if (url.endsWith('/head.json')) {
        const hdrs = new Headers(init?.headers);
        headRequests.push({ url, ifNoneMatch: hdrs.get('if-none-match') });
        if (headStatus === 304 && hdrs.get('if-none-match') === '"etag-v1"') {
          return new Response(null, { status: 304, headers: { ETag: '"etag-v1"' } });
        }
        if (headStatus === 404) {
          return new Response('Not found', { status: 404 });
        }
        return new Response(JSON.stringify(headV1), {
          status: 200,
          headers: { 'Content-Type': 'application/json', ETag: '"etag-v1"' },
        });
      }
      otherRequests.push(url);
      if (url.endsWith('/manifest.json')) {
        return new Response(JSON.stringify(manifestV1), { status: 200 });
      }
      if (url.endsWith('/indexes/kettlebell/meta.json')) {
        return new Response(JSON.stringify(metaV1), { status: 200 });
      }
      if (url.endsWith('/indexes/kettlebell/p0.11111111.json')) {
        return new Response(JSON.stringify(p0V1), { status: 200 });
      }
      return new Response('Not found', { status: 404 });
    }) as typeof fetch;

    const httpSource = new HttpFeedSource('https://feed.test/kb/', mockFetch);
    const sources: FeedSourceSpec[] = [
      { id: 'kb', label: 'KB', source: httpSource, url: 'https://feed.test/kb/', embeddedVersion: 0, autoImport: false },
    ];

    // 1. Initial subscribe fetches head.json (200 + ETag), manifest, meta, p0
    const first = await subscribeFeed('kb', { sources, storage, isEnabled: () => true, fetchImpl: mockFetch });
    expect(first).toBe('imported');
    expect(headRequests[0]!.ifNoneMatch).toBeNull();
    const savedHead = await storage.getMeta<{ etag?: string }>(feedHeadMetaKey('kb'));
    expect(savedHead?.etag).toBe('"etag-v1"');

    // 2. Second sync sends If-None-Match: "etag-v1", gets 304 -> 0 manifest/index requests!
    headStatus = 304;
    otherRequests.length = 0;
    const second = await syncFeedSource('kb', { sources, storage, isEnabled: () => true, fetchImpl: mockFetch });
    expect(second).toBe('current');
    expect(headRequests[1]!.ifNoneMatch).toBe('"etag-v1"');
    expect(otherRequests).toEqual([]);

    // 3. Legacy v9 fallback when head.json returns 404
    const legacyStorage = new InMemoryFeedStorage();
    const v9Manifest: SeedManifest = {
      schema: 9,
      version: 1,
      builtAt: '2026-11-01T00:00:00.000Z',
      chunks: [],
      notebooks: [
        {
          notebookId: 'notebook.legacy',
          label: 'Legacy',
          indexPath: 'indexes/notebooks/notebook.legacy.json',
          version: 1,
          commit: 'c0',
          builtAt: '2026-11-01T00:00:00.000Z',
          sha256: 'b'.repeat(64),
          bytes: 100,
          count: 1,
        },
      ],
    };
    const v9Fetch = (async (input: RequestInfo | URL): Promise<Response> => {
      const url = String(input);
      if (url.endsWith('/head.json')) return new Response('Not found', { status: 404 });
      if (url.endsWith('/manifest.json')) return new Response(JSON.stringify(v9Manifest), { status: 200 });
      if (url.endsWith('/indexes/notebooks/notebook.legacy.json')) {
        return new Response(
          JSON.stringify({
            notebookId: 'notebook.legacy',
            label: 'Legacy',
            indexPath: 'indexes/notebooks/notebook.legacy.json',
            version: 1,
            commit: 'c0',
            builtAt: '2026-11-01T00:00:00.000Z',
            sha256: 'b'.repeat(64),
            bytes: 100,
            count: 1,
            records: [
              {
                uuid: makeUuid(99),
                path: 'markdown/notebooks/legacy/wod.md',
                commit: 'c0',
                version: 1,
                sha256: 'c'.repeat(64),
                title: 'Legacy WOD',
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response('Not found', { status: 404 });
    }) as typeof fetch;

    const v9Source = new HttpFeedSource('https://feed.test/v9/', v9Fetch);
    const v9Outcome = await subscribeFeed('v9', {
      sources: [{ id: 'v9', label: 'V9', source: v9Source, url: 'https://feed.test/v9/', embeddedVersion: 0, autoImport: false }],
      storage: legacyStorage,
      isEnabled: () => true,
      fetchImpl: v9Fetch,
    });
    expect(v9Outcome).toBe('imported');
    const legacyStub = await legacyStorage.storageInstance.readonly('notes').get(makeUuid(99));
    expect(legacyStub?.retention).toBe('indexed');
    expect(legacyStub?.rawContent).toBe('');
  });

  it('commits T2 p0 + overrides immediately, streams p1 in 40-note micro-batches, and populates all metadata stores', async () => {
    const storage = new InMemoryFeedStorage();
    const ingestSpy = vi.spyOn(storage, 'ingestNotebookMetadataBatch');

    const p0Records: SeedRecordRef[] = Array.from({ length: 50 }, (_, i) => ({
      uuid: makeUuid(i + 1),
      path: `markdown/notebooks/oly/wod-${i + 1}.md`,
      recordPath: `records/${makeUuid(i + 1)}@v1.json`,
      commit: 'c1',
      version: 1,
      sha256: 'a'.repeat(64),
      title: `Oly WOD ${i + 1}`,
      type: 'note',
      tags: ['domain:olympic', 'format:emom'],
      efforts: ['snatch'],
      equipment: ['barbell'],
      statements: [{ blockId: 'b0', effort: 'snatch', equipment: ['barbell'], rounds: 5, timer: '10:00 EMOM' }],
    }));
    const p1Records: SeedRecordRef[] = Array.from({ length: 15 }, (_, i) => ({
      uuid: makeUuid(i + 51),
      path: `markdown/notebooks/oly/wod-${i + 51}.md`,
      recordPath: `records/${makeUuid(i + 51)}@v1.json`,
      commit: 'c1',
      version: 1,
      sha256: 'a'.repeat(64),
      title: `Oly WOD ${i + 51}`,
      type: 'note',
      tags: ['domain:olympic'],
      efforts: ['clean-and-jerk'],
      equipment: ['barbell'],
    }));

    const head: FeedHeadManifest = {
      schema: 10,
      feedVersion: 1,
      builtAt: '2026-12-01T00:00:00.000Z',
      notebooks: {
        oly: {
          slug: 'oly',
          notebookId: 'notebook.oly',
          version: 1,
          indexSha256: 'o'.repeat(64),
          count: 65,
          pages: 2,
          deltaFloor: 1,
        },
      },
    };
    const meta: NotebookIndexMeta = {
      notebookId: 'notebook.oly',
      slug: 'oly',
      version: 1,
      indexSha256: 'o'.repeat(64),
      count: 65,
      pages: [
        { page: 0, path: 'indexes/oly/p0.aaaa1111.json', sha256: '1'.repeat(64), count: 50 },
        { page: 1, path: 'indexes/oly/p1.bbbb2222.json', sha256: '2'.repeat(64), count: 15 },
      ],
      overrides: [
        {
          kind: 'effort',
          slug: 'snatch',
          label: 'Power Snatch Override',
          rawContent: '---\nslug: snatch\nlabel: Power Snatch Override\n---\n',
        },
      ],
    };

    const callOrder: string[] = [];
    const source: IFeedSource & { fetchHead: () => Promise<{ head: FeedHeadManifest; etag: string }> } = {
      async fetchHead() {
        return { head, etag: '"oly-1"' };
      },
      async fetchManifest() {
        return {
          schema: 10,
          version: 1,
          builtAt: '2026-12-01T00:00:00.000Z',
          chunks: [],
          notebooks: [
            {
              notebookId: 'notebook.oly',
              label: 'Olympic Lifting',
              indexPath: 'indexes/oly/meta.json',
              version: 1,
              commit: 'c1',
              builtAt: '2026-12-01T00:00:00.000Z',
              sha256: 'o'.repeat(64),
              bytes: 1000,
              count: 65,
            },
          ],
        };
      },
      async fetchChunk(path: string) {
        callOrder.push(path);
        if (path === 'indexes/oly/meta.json') return meta as unknown as never;
        if (path === 'indexes/oly/p0.aaaa1111.json') {
          return { notebookId: 'notebook.oly', page: 0, records: p0Records } as unknown as never;
        }
        if (path === 'indexes/oly/p1.bbbb2222.json') {
          // By the time p1 is requested, p0 + overrides MUST already be committed in IStorage!
          const ov = await storage.storageInstance.readonly('property_overrides').getAllFromIndex('by-notebook', 'notebook/oly');
          const firstNote = await storage.storageInstance.readonly('notes').get(makeUuid(1));
          expect(ov).toHaveLength(1);
          expect(firstNote?.retention).toBe('indexed');
          return { notebookId: 'notebook.oly', page: 1, records: p1Records } as unknown as never;
        }
        throw new Error(`Unexpected path ${path}`);
      },
    };

    const outcome = await subscribeFeed('oly-feed', {
      sources: [{ id: 'oly-feed', label: 'Oly', source, url: 'https://feed.test/oly/', embeddedVersion: 0, autoImport: false }],
      storage,
      isEnabled: () => true,
    });
    expect(outcome).toBe('imported');
    expect(callOrder).toEqual([
      'indexes/oly/meta.json',
      'indexes/oly/p0.aaaa1111.json',
      'indexes/oly/p1.bbbb2222.json',
    ]);
    // 50 notes on p0 splits into micro-batches of 40 + 10; 15 notes on p1 = 1 micro-batch -> 3 calls total
    expect(ingestSpy).toHaveBeenCalledTimes(3);
    expect(ingestSpy.mock.calls[0]![0].records).toHaveLength(40);
    expect(ingestSpy.mock.calls[1]![0].records).toHaveLength(10);
    expect(ingestSpy.mock.calls[2]![0].records).toHaveLength(15);

    const allNotes = await storage.storageInstance.readonly('notes').getAll();
    expect(allNotes).toHaveLength(65);
    const stub1 = allNotes.find((n) => n.id === makeUuid(1))!;
    expect(stub1.retention).toBe('indexed');
    expect(stub1.rawContent).toBe('');
    expect(stub1.bodyVersion).toBeUndefined();
    expect(stub1.sourceRevision).toBe(1);
    expect(stub1.type).toBe('note');
    expect(stub1.tags).toEqual(['domain:olympic', 'format:emom']);

    expect((await storage.storageInstance.readonly('note_tags').getAllFromIndex('by-note', makeUuid(1))).length).toBe(2);
    expect((await storage.storageInstance.readonly('block_efforts').getAllFromIndex('by-note', makeUuid(1)))[0]?.effortSlug).toBe('snatch');
    expect((await storage.storageInstance.readonly('block_equipment').getAllFromIndex('by-note', makeUuid(1)))[0]?.equipmentSlug).toBe('barbell');
    expect((await storage.storageInstance.readonly('block_index').getAllFromIndex('by-note', makeUuid(1)))[0]?.rawContent).toContain('10:00 EMOM');
  });

  it('applies T1 static and dynamic deltas and enforces Decision-5 out-of-phase revision snapshots + lazy @v2 hydration', async () => {
    const storage = new InMemoryFeedStorage();
    const uuidActive = makeUuid(201);
    const uuidRemoved = makeUuid(202);
    const uuidNew = makeUuid(203);

    const rowV1 = {
      ...(await compileSeedRow(
        'markdown/notebooks/bench/fran.md',
        '# Fran v1\n\n```wod\n21-15-9\n  Thrusters\n  Pull-ups\n```\n',
      )),
      uuid: uuidActive,
      version: 1,
    };
    const rowV2 = {
      ...(await compileSeedRow(
        'markdown/notebooks/bench/fran.md',
        '# Fran v2\n\n```wod\n21-15-9\n  Thrusters 95lb\n  Pull-ups\n```\n',
      )),
      uuid: uuidActive,
      version: 2,
    };

    let phase: 'v1' | 'v2' | 'v3' = 'v1';
    const fetchCalls: string[] = [];

    const source: IFeedSource & { fetchHead: () => Promise<{ head: FeedHeadManifest; etag: string }> } = {
      async fetchHead() {
        if (phase === 'v1') {
          return {
            etag: '"v1"',
            head: {
              schema: 10,
              feedVersion: 1,
              builtAt: '2026-12-01T00:00:00.000Z',
              notebooks: {
                bench: {
                  slug: 'bench',
                  notebookId: 'notebook.bench',
                  version: 1,
                  indexSha256: '1'.repeat(64),
                  count: 2,
                  pages: 1,
                  deltaFloor: 1,
                },
              },
            },
          };
        }
        if (phase === 'v2') {
          return {
            etag: '"v2"',
            head: {
              schema: 10,
              feedVersion: 2,
              builtAt: '2026-12-02T00:00:00.000Z',
              notebooks: {
                bench: {
                  slug: 'bench',
                  notebookId: 'notebook.bench',
                  version: 2,
                  indexSha256: '2'.repeat(64),
                  count: 2,
                  pages: 1,
                  latestDelta: 'deltas/bench/v2.json',
                  deltaFloor: 1,
                },
              },
            },
          };
        }
        return {
          etag: '"v3"',
          head: {
            schema: 10,
            feedVersion: 3,
            builtAt: '2026-12-03T00:00:00.000Z',
            capabilities: ['dynamic-delta'],
            notebooks: {
              bench: {
                slug: 'bench',
                notebookId: 'notebook.bench',
                version: 3,
                indexSha256: '3'.repeat(64),
                count: 2,
                pages: 1,
                deltaFloor: 1,
              },
            },
          },
        };
      },
      async fetchManifest() {
        return { schema: 10, version: phase === 'v1' ? 1 : phase === 'v2' ? 2 : 3, builtAt: '2026-12-01T00:00:00.000Z', chunks: [] };
      },
      async fetchChunk(path: string) {
        fetchCalls.push(path);
        if (path === 'indexes/bench/meta.json') {
          return {
            notebookId: 'notebook.bench',
            slug: 'bench',
            version: 1,
            indexSha256: '1'.repeat(64),
            count: 2,
            pages: [{ page: 0, path: 'indexes/bench/p0.aaaa.json', sha256: 'a'.repeat(64), count: 2 }],
          } satisfies NotebookIndexMeta as unknown as never;
        }
        if (path === 'indexes/bench/p0.aaaa.json') {
          return {
            notebookId: 'notebook.bench',
            page: 0,
            records: [
              {
                uuid: uuidActive,
                path: 'markdown/notebooks/bench/fran.md',
                recordPath: `records/${uuidActive}@v1.json`,
                commit: 'c1',
                version: 1,
                sha256: 'a'.repeat(64),
                title: 'Fran v1',
                type: 'note',
                tags: ['benchmark'],
              },
              {
                uuid: uuidRemoved,
                path: 'markdown/notebooks/bench/old.md',
                recordPath: `records/${uuidRemoved}@v1.json`,
                commit: 'c1',
                version: 1,
                sha256: 'b'.repeat(64),
                title: 'Old WOD',
                type: 'note',
              },
            ],
          } satisfies NotebookIndexPage as unknown as never;
        }
        if (path === `records/${uuidActive}@v1.json`) return rowV1 as unknown as never;
        if (path === `records/${uuidActive}@v2.json`) return rowV2 as unknown as never;
        if (path === 'deltas/bench/v2.json') {
          return {
            notebookId: 'notebook.bench',
            fromVersion: 1,
            toVersion: 2,
            builtAt: '2026-12-02T00:00:00.000Z',
            upsert: [
              {
                uuid: uuidActive,
                path: 'markdown/notebooks/bench/fran.md',
                recordPath: `records/${uuidActive}@v2.json`,
                commit: 'c2',
                version: 2,
                sha256: 'd'.repeat(64),
                title: 'Fran v2',
                type: 'note',
                tags: ['benchmark', 'intensity:high'],
                efforts: ['thruster', 'pull-up'],
                versions: [
                  { version: 1, sha256: 'a'.repeat(64), recordPath: `records/${uuidActive}@v1.json` },
                  { version: 2, sha256: 'd'.repeat(64), recordPath: `records/${uuidActive}@v2.json` },
                ],
              },
            ],
            remove: [uuidRemoved],
          } satisfies NotebookIndexDelta as unknown as never;
        }
        if (path === 'deltas/bench?since=2') {
          return {
            notebookId: 'notebook.bench',
            fromVersion: 2,
            toVersion: 3,
            builtAt: '2026-12-03T00:00:00.000Z',
            upsert: [
              {
                uuid: uuidNew,
                path: 'markdown/notebooks/bench/grace.md',
                recordPath: `records/${uuidNew}@v3.json`,
                commit: 'c3',
                version: 3,
                sha256: 'e'.repeat(64),
                title: 'Grace',
                type: 'note',
              },
            ],
            remove: [],
          } satisfies NotebookIndexDelta as unknown as never;
        }
        throw new Error(`Unexpected path ${path}`);
      },
    };

    const sources: FeedSourceSpec[] = [
      { id: 'bench-feed', label: 'Bench', source, url: 'https://feed.test/bench/', embeddedVersion: 0, autoImport: false },
    ];

    // 1. Subscribe at v1, lazily open Fran v1, and record a local Session
    await subscribeFeed('bench-feed', { sources, storage, isEnabled: () => true });
    const resolvedV1 = await resolveRemoteWorkout(uuidActive, {
      storage: storage.storageInstance,
      source,
    });
    expect(resolvedV1?.note.rawContent).toContain('Fran v1');
    expect(resolvedV1?.note.bodyVersion).toBe(1);
    expect(resolvedV1?.note.retention).toBe('cached');

    const blockIdV1 = Object.keys(resolvedV1!.note.blocks)[0]!;
    const session: Session = {
      id: 'sess-fran-v1',
      noteId: uuidActive,
      noteSourceRevision: resolvedV1!.note.sourceRevision,
      blockId: blockIdV1,
      blockVersion: resolvedV1!.note.blocks[blockIdV1]!.version,
      status: 'completed',
      startTime: 100,
      endTime: 200,
      duration: 100,
      completed: true,
      createdAt: 200,
    };
    await storage.storageInstance.readwrite('sessions').put(session);

    // 2. Upstream advances v1 -> v2 via T1 static delta
    phase = 'v2';
    fetchCalls.length = 0;
    const syncV2 = await syncFeedSource('bench-feed', { sources, storage, isEnabled: () => true });
    expect(syncV2).toBe('imported');
    expect(fetchCalls).toEqual(['deltas/bench/v2.json']);

    // uuidRemoved was deleted; uuidActive snapped v1 -> note_revisions and advanced metadata to v2 with bodyVersion: 1!
    expect(await storage.storageInstance.readonly('notes').get(uuidRemoved)).toBeUndefined();
    const rev1 = await storage.storageInstance.readonly('note_revisions').get([uuidActive, resolvedV1!.note.sourceRevision]);
    expect(rev1).toBeTruthy();
    expect(rev1!.rawContent).toContain('Fran v1');

    const outOfPhaseNote = await storage.storageInstance.readonly('notes').get(uuidActive);
    expect(outOfPhaseNote?.seedVersion).toBe(2);
    expect(outOfPhaseNote?.sourceRevision).toBeGreaterThan(resolvedV1!.note.sourceRevision);
    expect(outOfPhaseNote?.bodyVersion).toBe(1);
    expect(outOfPhaseNote?.rawContent).toContain('Fran v1');
    expect(outOfPhaseNote?.title).toBe('Fran v2');

    // 3. Reopening Fran detects bodyVersion (1) < record.version (2) and lazily fetches @v2.json!
    fetchCalls.length = 0;
    const resolvedV2 = await resolveRemoteWorkout(uuidActive, {
      storage: storage.storageInstance,
      source,
    });
    expect(resolvedV2?.fromCache).toBe(false);
    expect(fetchCalls).toEqual([`records/${uuidActive}@v2.json`]);
    expect(resolvedV2?.note.rawContent).toContain('Fran v2');
    expect(resolvedV2?.note.bodyVersion).toBe(2);
    expect(resolvedV2?.note.retention).toBe('cached');

    // 4. Dynamic delta capability fetches deltas/bench?since=2
    phase = 'v3';
    fetchCalls.length = 0;
    const syncV3 = await syncFeedSource('bench-feed', { sources, storage, isEnabled: () => true });
    expect(syncV3).toBe('imported');
    expect(fetchCalls).toEqual(['deltas/bench?since=2']);
    expect((await storage.storageInstance.readonly('notes').get(uuidNew))?.title).toBe('Grace');
  });

  it('preserves OfflineIndexedRecordError context when opening an indexed note while offline', async () => {
    const storage = new InMemoryFeedStorage();
    const uuid = makeUuid(301);
    await storage.ingestNotebookMetadataBatch({
      feedId: 'kb-feed',
      notebookId: 'notebook.kettlebell',
      slug: 'kettlebell',
      records: [
        {
          uuid,
          path: 'markdown/notebooks/kettlebell/armor.md',
          recordPath: `records/${uuid}@v1.json`,
          commit: 'c1',
          version: 1,
          sha256: 'a'.repeat(64),
          title: 'Armor Building Complex',
          type: 'note',
          tags: ['equipment:kettlebell', 'format:emom'],
          efforts: ['kettlebell-clean'],
          equipment: ['kettlebell'],
          statements: [{ blockId: 'b0', effort: 'kettlebell-clean', timer: '5:00 EMOM' }],
        },
      ],
    });

    const offlineSource: IFeedSource = {
      fetchManifest: () => Promise.reject(new Error('offline')),
      fetchChunk: () => Promise.reject(new Error('network unavailable')),
      fetchText: () => Promise.reject(new Error('network unavailable')),
    };

    let caught: unknown;
    try {
      await resolveRemoteWorkout(uuid, {
        storage: storage.storageInstance,
        source: offlineSource,
      });
    } catch (err) {
      caught = err;
    }

    expect(isOfflineIndexedRecordError(caught)).toBe(true);
    if (isOfflineIndexedRecordError(caught)) {
      expect(caught.outline.noteId).toBe(uuid);
      expect(caught.outline.title).toBe('Armor Building Complex');
      expect(caught.outline.tags).toEqual(['equipment:kettlebell', 'format:emom']);
      expect(caught.outline.efforts).toEqual(['kettlebell-clean']);
      expect(caught.outline.equipment).toEqual(['kettlebell']);
      expect(caught.outline.version).toBe(1);
    }
  });
});

describe('hidden system notebooks filtering & remote record metadata propagation', () => {
  let host: PlaygroundHostHandle | null = null;

  beforeEach(async () => {
    localStorage.clear();
    resetFeedSubscriptionsForTest();
    resetFeedRegistryStoreForTest();
    host = await setupPlaygroundTestHost();
  });

  afterEach(async () => {
    if (host) {
      await host.cleanup();
      host = null;
    }
  });

  it('excludes hidden system notebooks from NotebookService.getAllNotebooks() & listCatalogNotebooks() while resolving getNotebookBySlug()', async () => {
    const svc = new NotebookService(new StorageService(host!.storage));
    await svc.ensureNotebooks();

    const visibleNotebooks = await svc.getAllNotebooks();
    const visibleSlugs = visibleNotebooks.map((n) => n.slug);
    expect(visibleSlugs).toContain('journal');
    expect(visibleSlugs).toContain('playground');
    for (const hidden of ['defaults', 'custom', 'guides', 'efforts', 'equipment', 'dashboards']) {
      expect(visibleSlugs).not.toContain(hidden);
      expect((await svc.getNotebookBySlug(hidden))?.slug).toBe(hidden);
    }

    const catalogRows = await playgroundFeedCatalogStore.getAllNotebooks();
    const catalogSlugs = catalogRows.map((r) => r.slug);
    for (const hidden of ['defaults', 'custom', 'guides', 'efforts', 'equipment', 'dashboards']) {
      expect(catalogSlugs).not.toContain(hidden);
    }
  });

  it('propagates real tags, type, efforts, equipment, statements, and versions on getRemoteNotebookNotes', async () => {
    const uuid = makeUuid(401);
    await saveFeedCatalogManifest(
      'sport-hyrox',
      {
        schema: 10,
        version: 1,
        builtAt: '2026-12-01T00:00:00.000Z',
        chunks: [],
        notebooks: [
          {
            notebookId: 'notebook.hyrox',
            label: 'HYROX',
            indexPath: 'indexes/notebooks/notebook.hyrox.json',
            version: 1,
            commit: 'c1',
            builtAt: '2026-12-01T00:00:00.000Z',
            sha256: 'h'.repeat(64),
            bytes: 300,
            count: 1,
          },
        ],
      },
      host!.storage,
    );

    await host!.storage.transaction(['meta'], 'readwrite', async (tx) => {
      await tx.readwrite('meta').put({
        key: 'feed:index:sport-hyrox:notebook.hyrox',
        feedId: 'sport-hyrox',
        notebookId: 'notebook.hyrox',
        updatedAt: Date.now(),
        index: {
          notebookId: 'notebook.hyrox',
          label: 'HYROX',
          indexPath: 'indexes/notebooks/notebook.hyrox.json',
          version: 1,
          commit: 'c1',
          builtAt: '2026-12-01T00:00:00.000Z',
          sha256: 'h'.repeat(64),
          bytes: 300,
          count: 1,
          records: [
            {
              uuid,
              path: 'markdown/notebooks/hyrox/sim-1.md',
              recordPath: `records/${uuid}@v2.json`,
              commit: 'c2',
              version: 2,
              sha256: 's'.repeat(64),
              title: 'HYROX Simulation 1',
              type: 'note',
              tags: ['domain:hyrox', 'format:for-time'],
              efforts: ['sled-push', 'wall-ball'],
              equipment: ['sled'],
              statements: [{ blockId: 'b0', effort: 'sled-push', equipment: ['sled'] }],
              versions: [{ version: 2, sha256: 's'.repeat(64), recordPath: `records/${uuid}@v2.json` }],
            },
          ],
        },
      });
    });

    const remoteNotes = await playgroundFeedCatalogStore.getRemoteNotebookNotes!('hyrox', 'sport-hyrox');
    expect(remoteNotes).toHaveLength(1);
    const note = remoteNotes[0]! as (typeof remoteNotes)[number] & {
      efforts?: string[];
      equipment?: string[];
      statements?: unknown[];
      versions?: unknown[];
    };
    expect(note.type).toBe('note');
    expect(note.tags).toEqual(['domain:hyrox', 'format:for-time']);
    expect(note.tags).not.toContain('preview:remote');
    expect(note.efforts).toEqual(['sled-push', 'wall-ball']);
    expect(note.equipment).toEqual(['sled']);
    expect(note.statements).toHaveLength(1);
    expect(note.versions).toHaveLength(1);
  });
});

describe('WW-145: index-only feed freshness reconciliation (head.json vs manifest.json hash domain)', () => {
  beforeEach(() => {
    localStorage.clear();
    resetFeedSubscriptionsForTest();
    resetFeedRegistryStoreForTest();
    resetSyncActivityForTest();
  });

  function buildCrossfitFixtures(opts?: {
    feedVersion?: number;
    indexSha?: string;
    chunkSha?: string;
    manifestNotebookId?: string;
    headNotebookId?: string;
  }) {
    const feedVersion = opts?.feedVersion ?? 1;
    const indexSha = opts?.indexSha ?? 'i'.repeat(64);
    const chunkSha = opts?.chunkSha ?? 'c'.repeat(64);
    const manifestNotebookId = opts?.manifestNotebookId ?? 'notebook.crossfit';
    const headNotebookId = opts?.headNotebookId ?? 'notebook.crossfit';

    const head: FeedHeadManifest = {
      schema: 10,
      feedVersion,
      manifestSha256: 'm'.repeat(64),
      builtAt: '2026-12-01T00:00:00.000Z',
      notebooks: {
        crossfit: {
          slug: 'crossfit',
          notebookId: headNotebookId,
          version: feedVersion,
          indexSha256: indexSha,
          count: 1,
          pages: 1,
          deltaFloor: 1,
        },
      },
    };
    const manifest: SeedManifest = {
      schema: 10,
      version: feedVersion,
      builtAt: '2026-12-01T00:00:00.000Z',
      chunks: [],
      notebooks: [
        {
          notebookId: manifestNotebookId,
          label: 'CrossFit',
          indexPath: 'indexes/crossfit/meta.json',
          version: feedVersion,
          commit: `c${feedVersion}`,
          builtAt: '2026-12-01T00:00:00.000Z',
          sha256: chunkSha, // Monolithic chunk SHA (diverges from sharded indexSha256!)
          bytes: 512,
          count: 1,
        },
      ],
    };
    const meta: NotebookIndexMeta = {
      notebookId: 'notebook.crossfit',
      slug: 'crossfit',
      version: feedVersion,
      indexSha256: indexSha,
      count: 1,
      pages: [{ page: 0, path: 'indexes/crossfit/p0.11111111.json', sha256: '1'.repeat(64), count: 1 }],
    };
    const p0: NotebookIndexPage = {
      notebookId: 'notebook.crossfit',
      page: 0,
      records: [
        {
          uuid: makeUuid(145),
          path: 'markdown/notebooks/crossfit/fran.md',
          recordPath: `records/${makeUuid(145)}@v${feedVersion}.json`,
          commit: `c${feedVersion}`,
          version: feedVersion,
          sha256: '2'.repeat(64),
          title: 'Fran',
          type: 'note',
          tags: ['sport:crossfit'],
          efforts: ['thruster', 'pull-up'],
          equipment: ['barbell', 'pull-up-bar'],
        },
      ],
    };
    return { head, manifest, meta, p0 };
  }

  it('reconciles readFeedStatus upToDate=true after initial sync and no-op re-sync when head.indexSha256 differs from manifest.notebooks[0].sha256', async () => {
    const storage = new InMemoryFeedStorage();
    const fx = buildCrossfitFixtures({ indexSha: 'i'.repeat(64), chunkSha: 'c'.repeat(64) });
    let headStatus = 200;

    const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url = String(input);
      if (url.endsWith('/head.json')) {
        const hdrs = new Headers(init?.headers);
        if (headStatus === 304 && hdrs.get('if-none-match') === '"cf-v1"') {
          return new Response(null, { status: 304, headers: { ETag: '"cf-v1"' } });
        }
        return new Response(JSON.stringify(fx.head), {
          status: 200,
          headers: { 'Content-Type': 'application/json', ETag: '"cf-v1"' },
        });
      }
      if (url.endsWith('/manifest.json')) return new Response(JSON.stringify(fx.manifest), { status: 200 });
      if (url.endsWith('/indexes/crossfit/meta.json')) return new Response(JSON.stringify(fx.meta), { status: 200 });
      if (url.endsWith('/indexes/crossfit/p0.11111111.json')) return new Response(JSON.stringify(fx.p0), { status: 200 });
      return new Response('Not found', { status: 404 });
    }) as typeof fetch;

    const source = new HttpFeedSource('https://feed.test/crossfit/', mockFetch);
    const sources: FeedSourceSpec[] = [
      { id: 'sport-crossfit', label: 'CrossFit', source, url: 'https://feed.test/crossfit/', embeddedVersion: 0, autoImport: false },
    ];

    const first = await subscribeFeed('sport-crossfit', { sources, storage, isEnabled: () => true, fetchImpl: mockFetch });
    expect(first).toBe('imported');

    const statusAfterImport = await readFeedStatus({ sources, storage });
    expect(statusAfterImport.sources[0]!.upToDate).toBe(true);

    // No-op re-sync (304) must also keep readFeedStatus upToDate=true (cached and probe:true)
    headStatus = 304;
    const noop = await syncFeedSource('sport-crossfit', { sources, storage, isEnabled: () => true, fetchImpl: mockFetch });
    expect(noop).toBe('current');

    const statusCached = await readFeedStatus({ sources, storage });
    expect(statusCached.sources[0]!.upToDate).toBe(true);

    const statusProbed = await readFeedStatus({ sources, storage, probe: true, fetchImpl: mockFetch });
    expect(statusProbed.sources[0]!.upToDate).toBe(true);
  });

  it('persists manifestSha256 when head.json returns 404 so second sync is current and readFeedStatus is upToDate=true', async () => {
    const storage = new InMemoryFeedStorage();
    const fx = buildCrossfitFixtures({ indexSha: 'i'.repeat(64), chunkSha: 'c'.repeat(64) });
    let pageFetches = 0;

    const mockFetch = (async (input: RequestInfo | URL): Promise<Response> => {
      const url = String(input);
      if (url.endsWith('/head.json')) return new Response('Not found', { status: 404 });
      if (url.endsWith('/manifest.json')) return new Response(JSON.stringify(fx.manifest), { status: 200 });
      if (url.endsWith('/indexes/crossfit/meta.json')) return new Response(JSON.stringify(fx.meta), { status: 200 });
      if (url.endsWith('/indexes/crossfit/p0.11111111.json')) {
        pageFetches += 1;
        return new Response(JSON.stringify(fx.p0), { status: 200 });
      }
      return new Response('Not found', { status: 404 });
    }) as typeof fetch;

    const source = new HttpFeedSource('https://feed.test/crossfit/', mockFetch);
    const sources: FeedSourceSpec[] = [
      { id: 'sport-crossfit', label: 'CrossFit', source, url: 'https://feed.test/crossfit/', embeddedVersion: 0, autoImport: false },
    ];

    const first = await subscribeFeed('sport-crossfit', { sources, storage, isEnabled: () => true, fetchImpl: mockFetch });
    expect(first).toBe('imported');
    expect(pageFetches).toBe(1);

    const second = await syncFeedSource('sport-crossfit', { sources, storage, isEnabled: () => true, fetchImpl: mockFetch });
    expect(second).toBe('current');
    expect(pageFetches).toBe(1);

    const status = await readFeedStatus({ sources, storage });
    expect(status.sources[0]!.upToDate).toBe(true);
  });

  it('self-heals a pre-fix IDB cache lacking manifestSha256 on first no-op sync', async () => {
    const storage = new InMemoryFeedStorage();
    const fx = buildCrossfitFixtures({ indexSha: 'i'.repeat(64), chunkSha: 'c'.repeat(64) });

    const mockFetch = (async (input: RequestInfo | URL): Promise<Response> => {
      const url = String(input);
      if (url.endsWith('/head.json')) {
        return new Response(JSON.stringify(fx.head), {
          status: 200,
          headers: { 'Content-Type': 'application/json', ETag: '"cf-v1"' },
        });
      }
      if (url.endsWith('/manifest.json')) return new Response(JSON.stringify(fx.manifest), { status: 200 });
      if (url.endsWith('/indexes/crossfit/meta.json')) return new Response(JSON.stringify(fx.meta), { status: 200 });
      if (url.endsWith('/indexes/crossfit/p0.11111111.json')) return new Response(JSON.stringify(fx.p0), { status: 200 });
      return new Response('Not found', { status: 404 });
    }) as typeof fetch;

    const source = new HttpFeedSource('https://feed.test/crossfit/', mockFetch);
    const sources: FeedSourceSpec[] = [
      { id: 'sport-crossfit', label: 'CrossFit', source, url: 'https://feed.test/crossfit/', embeddedVersion: 0, autoImport: false },
    ];

    await subscribeFeed('sport-crossfit', { sources, storage, isEnabled: () => true, fetchImpl: mockFetch });

    // Simulate pre-fix IDB entry missing manifestSha256
    const key = feedIndexMetaKey('sport-crossfit', 'notebook.crossfit');
    const existing = await storage.getMeta<Record<string, unknown>>(key);
    expect(existing).toBeTruthy();
    const { manifestSha256: _dropped, ...preFixEntry } = existing!;
    await storage.putMeta(preFixEntry as { key: string });

    // No-op sync should backfill manifestSha256 in place
    const noop = await syncFeedSource('sport-crossfit', { sources, storage, isEnabled: () => true, fetchImpl: mockFetch });
    expect(noop).toBe('current');

    const healed = await storage.getMeta<{ manifestSha256?: string }>(key);
    expect(healed?.manifestSha256).toBe('c'.repeat(64));
  });

  it('flips upToDate to false when remote head.json bumps indexSha256 or manifest version diverges from cached head', async () => {
    const storage = new InMemoryFeedStorage();
    let fx = buildCrossfitFixtures({ feedVersion: 1, indexSha: 'i'.repeat(64), chunkSha: 'c'.repeat(64) });
    let head404 = false;

    const mockFetch = (async (input: RequestInfo | URL): Promise<Response> => {
      const url = String(input);
      if (url.endsWith('/head.json')) {
        if (head404) return new Response('Not found', { status: 404 });
        return new Response(JSON.stringify(fx.head), {
          status: 200,
          headers: { 'Content-Type': 'application/json', ETag: `"cf-v${fx.head.feedVersion}-${fx.head.notebooks.crossfit!.indexSha256.slice(0, 4)}"` },
        });
      }
      if (url.endsWith('/manifest.json')) return new Response(JSON.stringify(fx.manifest), { status: 200 });
      if (url.endsWith('/indexes/crossfit/meta.json')) return new Response(JSON.stringify(fx.meta), { status: 200 });
      if (url.endsWith('/indexes/crossfit/p0.11111111.json')) return new Response(JSON.stringify(fx.p0), { status: 200 });
      return new Response('Not found', { status: 404 });
    }) as typeof fetch;

    const source = new HttpFeedSource('https://feed.test/crossfit/', mockFetch);
    const sources: FeedSourceSpec[] = [
      { id: 'sport-crossfit', label: 'CrossFit', source, url: 'https://feed.test/crossfit/', embeddedVersion: 0, autoImport: false },
    ];

    await subscribeFeed('sport-crossfit', { sources, storage, isEnabled: () => true, fetchImpl: mockFetch });
    expect((await readFeedStatus({ sources, storage })).sources[0]!.upToDate).toBe(true);

    // 1. Same version, sharded indexSha256 changed on remote head.json -> probe: true detects update
    fx = buildCrossfitFixtures({ feedVersion: 1, indexSha: 'j'.repeat(64), chunkSha: 'c'.repeat(64) });
    const statusAfterIndexBump = await readFeedStatus({ sources, storage, probe: true, fetchImpl: mockFetch });
    expect(statusAfterIndexBump.sources[0]!.upToDate).toBe(false);

    // 2. Cached head is v1, remote manifest bumps to v2 while head.json is 404 -> cached head ignored, upToDate=false
    fx = buildCrossfitFixtures({ feedVersion: 2, indexSha: 'j'.repeat(64), chunkSha: 'd'.repeat(64) });
    head404 = true;
    const statusAfterManifestBump = await readFeedStatus({ sources, storage, probe: true, fetchImpl: mockFetch });
    expect(statusAfterManifestBump.sources[0]!.upToDate).toBe(false);
  });

  it('normalizes notebook/crossfit vs notebook.crossfit IDs across manifest, cache, and readFeedStatus', async () => {
    const storage = new InMemoryFeedStorage();
    const fx = buildCrossfitFixtures({
      indexSha: 'i'.repeat(64),
      chunkSha: 'c'.repeat(64),
      manifestNotebookId: 'notebook/crossfit',
      headNotebookId: 'notebook.crossfit',
    });

    const mockFetch = (async (input: RequestInfo | URL): Promise<Response> => {
      const url = String(input);
      if (url.endsWith('/head.json')) {
        return new Response(JSON.stringify(fx.head), {
          status: 200,
          headers: { 'Content-Type': 'application/json', ETag: '"cf-norm"' },
        });
      }
      if (url.endsWith('/manifest.json')) return new Response(JSON.stringify(fx.manifest), { status: 200 });
      if (url.endsWith('/indexes/crossfit/meta.json')) return new Response(JSON.stringify(fx.meta), { status: 200 });
      if (url.endsWith('/indexes/crossfit/p0.11111111.json')) return new Response(JSON.stringify(fx.p0), { status: 200 });
      return new Response('Not found', { status: 404 });
    }) as typeof fetch;

    const source = new HttpFeedSource('https://feed.test/crossfit/', mockFetch);
    const sources: FeedSourceSpec[] = [
      { id: 'sport-crossfit', label: 'CrossFit', source, url: 'https://feed.test/crossfit/', embeddedVersion: 0, autoImport: false },
    ];

    const outcome = await subscribeFeed('sport-crossfit', { sources, storage, isEnabled: () => true, fetchImpl: mockFetch });
    expect(outcome).toBe('imported');

    const status = await readFeedStatus({ sources, storage });
    expect(status.sources[0]!.upToDate).toBe(true);
    expect(status.sources[0]!.indexed).toBe(true);
  });
});

