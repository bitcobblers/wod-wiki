import { beforeEach, describe, expect, it } from 'vitest';
import { reconcileNoteBlocks } from '@bitcobblers/wod-wiki-core';
import type { NotebookIndex, SeedManifest } from '@bitcobblers/wod-wiki-engine';
import { compileSeedRow } from '../../../../../packages/tools/src/seedbuild/compiler';
import type { Note } from '@/types/storage';
import { InMemoryFeedStorage } from './FeedImportStorage';
import type { IFeedSource } from './IFeedSource';
import { resetFeedSubscriptionsForTest } from './feedSubscriptions';
import { resetFeedRegistryStoreForTest } from './feedRegistryStore';
import { resolveNoteBodyForClone } from './feedCatalog';

/** The app-side shape of a body-lazy / retention-tagged feed note. */
type RetentionNote = Note & {
  retention?: 'indexed' | 'cached' | 'schedule-pinned' | 'session-pinned';
  upstreamStatus?: string;
  bodyVersion?: number;
};

const FRAN_RAW = '# Fran\n\n```time\n21-15-9\n  Thrusters @95lb\n  Pull-ups\n```\n';

/**
 * One-record kettlebell-style feed: a compiled `records/fran.json` plus the
 * manifest/index metadata a subscribed (index-only) feed leaves in storage.
 */
async function makeFeedFixture() {
  const rowJson = await compileSeedRow('markdown/notebooks/benchmarks/fran.md', FRAN_RAW);
  const franUuid = rowJson.uuid ?? '01950000-0000-7000-8000-000000002001';

  const nbIndex: NotebookIndex = {
    notebookId: 'notebook.benchmarks',
    label: 'Benchmarks',
    indexPath: 'indexes/notebooks/notebook.benchmarks.json',
    version: 1,
    commit: 'abc1',
    builtAt: '2026-12-31T00:00:00.000Z',
    sha256: '1'.repeat(64),
    bytes: 256,
    count: 1,
    records: [
      {
        uuid: franUuid,
        path: 'markdown/notebooks/benchmarks/fran.md',
        recordPath: 'records/fran.json',
        commit: 'abc1',
        version: 1,
        sha256: '2'.repeat(64),
        title: 'Fran',
      },
    ],
  };

  const manifest: SeedManifest = {
    name: 'Clone Fixture Feed',
    description: 'Body-lazy clone fixture',
    schema: 10,
    version: 1,
    builtAt: '2026-12-31T00:00:00.000Z',
    chunks: [
      {
        id: 'notebook.benchmarks',
        path: 'chunks/notebook.benchmarks.json',
        sha256: '3'.repeat(64),
        bytes: 2048,
        count: 1,
      },
    ],
    notebooks: [
      {
        notebookId: nbIndex.notebookId,
        label: nbIndex.label,
        indexPath: nbIndex.indexPath,
        version: 1,
        commit: 'abc1',
        builtAt: nbIndex.builtAt,
        sha256: nbIndex.sha256,
        bytes: 256,
        count: 1,
      },
    ],
  };

  const chunkFetches: string[] = [];
  const remoteSource: IFeedSource = {
    async fetchManifest() {
      return manifest;
    },
    async fetchChunk(path: string) {
      chunkFetches.push(path);
      // The stored-note resolver requests the versioned record path
      // (`records/<uuid>@v<seedVersion>.json`) built from the stub's metadata.
      if (path === `records/${franUuid}@v1.json` || path === 'records/fran.json') return rowJson;
      throw new Error(`Unexpected path ${path}`);
    },
  };

  return { franUuid, rowJson, manifest, nbIndex, remoteSource, chunkFetches };
}

/** The index-only stub a metadata-full sync leaves in `notes`. */
function indexedStubNote(uuid: string): RetentionNote {
  return {
    id: uuid,
    title: 'Fran',
    rawContent: '',
    sourceRevision: 1,
    blocks: {},
    createdAt: 4000,
    notebookId: 'notebook/benchmarks',
    notebookIds: ['notebook/benchmarks'],
    tags: ['benchmark'],
    type: 'note',
    feedOrigin: 'feed',
    feedSourceId: 'clone-fixture-feed',
    seedOrigin: 'seed',
    seedChunkId: 'notebook.benchmarks',
    seedVersion: 1,
    sourcePath: 'markdown/notebooks/benchmarks/fran.md',
    retention: 'indexed',
    upstreamStatus: 'live',
  };
}

describe('resolveNoteBodyForClone — body resolution for clone flows', () => {
  beforeEach(() => {
    localStorage.clear();
    resetFeedSubscriptionsForTest();
    resetFeedRegistryStoreForTest();
  });

  it('hydrates an index-only Feed stub from its upstream feed and returns the full body', async () => {
    const { franUuid, remoteSource, chunkFetches } = await makeFeedFixture();
    const storage = new InMemoryFeedStorage();
    await storage.storageInstance.readwrite('notes').put(indexedStubNote(franUuid));

    const body = await resolveNoteBodyForClone(franUuid, {
      storage: storage.storageInstance,
      source: remoteSource,
    });

    expect(body).not.toBeNull();
    expect(body!.rawContent).toBe(FRAN_RAW);
    expect(body!.title).toBe('Fran');
    expect(body!.tags).toContain('benchmark');
    expect(chunkFetches).toContain(`records/${franUuid}@v1.json`);

    // The stored stub is upgraded to a cached body, matching an on-demand open.
    const stored = (await storage.storageInstance.readonly('notes').get(franUuid)) as RetentionNote;
    expect(stored.retention).toBe('cached');
    expect(stored.rawContent).toBe(FRAN_RAW);
  });

  it('passes notes with a body through unchanged without any network fetch', async () => {
    const { franUuid, remoteSource, chunkFetches } = await makeFeedFixture();
    const storage = new InMemoryFeedStorage();
    const hydrated = {
      ...indexedStubNote(franUuid),
      rawContent: FRAN_RAW,
      blocks: reconcileNoteBlocks(FRAN_RAW, { sourceRevision: 1 }),
      retention: 'cached' as const,
    };
    await storage.storageInstance.readwrite('notes').put(hydrated);

    const body = await resolveNoteBodyForClone(franUuid, {
      storage: storage.storageInstance,
      source: remoteSource,
    });

    expect(body!.rawContent).toBe(FRAN_RAW);
    expect(chunkFetches).toEqual([]);
  });

  it('returns an empty body for empty non-feed notes (cloning an empty user note stays legal)', async () => {
    const storage = new InMemoryFeedStorage();
    await storage.storageInstance.readwrite('notes').put({
      id: '01950000-0000-7000-8000-000000002002',
      title: 'Empty draft',
      rawContent: '',
      sourceRevision: 1,
      blocks: {},
      createdAt: 5000,
      seedOrigin: 'user',
    } as RetentionNote);

    const body = await resolveNoteBodyForClone('01950000-0000-7000-8000-000000002002', {
      storage: storage.storageInstance,
    });

    expect(body).not.toBeNull();
    expect(body!.rawContent).toBe('');
  });

  it('throws a user-actionable error when a stub body cannot be fetched instead of cloning empty', async () => {
    const { franUuid } = await makeFeedFixture();
    const storage = new InMemoryFeedStorage();
    await storage.storageInstance.readwrite('notes').put(indexedStubNote(franUuid));

    // No `source`, no registered feed URL, offline resolver miss.
    await expect(resolveNoteBodyForClone(franUuid, { storage: storage.storageInstance })).rejects.toThrow(
      /has not been downloaded yet/i,
    );
  });

  it('returns null for notes missing from storage', async () => {
    const storage = new InMemoryFeedStorage();
    const body = await resolveNoteBodyForClone('missing-note-id', {
      storage: storage.storageInstance,
    });
    expect(body).toBeNull();
  });
});
