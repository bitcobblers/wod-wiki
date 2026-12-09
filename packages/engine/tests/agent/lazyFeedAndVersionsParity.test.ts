import { afterEach, describe, expect, it, vi } from 'vitest';
import { createClient } from '@libsql/client';
import { SqlStorage, libsqlDatabase } from '@bitcobblers/wod-wiki-storage/sql';
import {
  MemoryFeedTree,
  SEED_SCHEMA,
  advanceFeedNoteRevision,
  reconcileNoteBlocks,
  setNotebookPublic,
  type Note,
  type Session,
} from '../../src';
import {
  wodFeedManageTool,
  wodNoteGetTool,
  wodNotebookListTool,
  type AgentDomainContext,
} from '../../src/agent';

function createTestCtx(
  overrides: Partial<AgentDomainContext> = {},
): { ctx: AgentDomainContext; close: () => Promise<void> } {
  const client = createClient({ url: ':memory:' });
  const storage = new SqlStorage(libsqlDatabase(client));
  const feedTree = new MemoryFeedTree();
  return {
    ctx: {
      storage,
      baseUrl: 'https://wod.wiki',
      feedTree,
      onMutated: async () => {
        await storage.refreshDomain?.();
      },
      ...overrides,
    },
    close: async () => {
      await storage.close();
      client.close();
    },
  };
}

function createTreeFetch(tree: MemoryFeedTree, baseUrl: string): typeof fetch {
  const prefix = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  return (async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (!url.startsWith(prefix)) {
      return new Response('Not found', { status: 404 });
    }
    const rel = url.slice(prefix.length).split('?')[0]!;
    try {
      const bytes = await tree.read(rel);
      return new Response(bytes as unknown as BodyInit, {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  }) as typeof fetch;
}

describe('Lazy Feed Sync, Cache Clear, Note Versions & Hidden Notebook Parity', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('wod_feed_manage action="clear-cache" resets cached feed notes while preserving pinned and user notes', async () => {
    const { ctx, close } = createTestCtx();
    try {
      const cachedRaw = '# Cached Fran\n\n```time\n21-15-9\n  Thrusters @95lb\n```\n';
      const pinnedRaw = '# Pinned Cindy\n\n```time\n20:00 AMRAP\n  5 Pull-ups\n```\n';
      const userRaw = '# User Note\n\n```time\n10 Burpees\n```\n';

      await ctx.storage.transaction(['notes'], 'readwrite', async (tx) => {
        await tx.readwrite('notes').putMany([
          {
            id: 'feed-cached-1',
            title: 'Cached Fran',
            rawContent: cachedRaw,
            sourceRevision: 2,
            bodyVersion: 2,
            blocks: reconcileNoteBlocks(cachedRaw, { sourceRevision: 2 }),
            createdAt: 1000,
            seedOrigin: 'seed',
            feedOrigin: 'feed',
            feedSourceId: 'coach',
            retention: 'cached',
          } as Note,
          {
            id: 'feed-sched-pin-1',
            title: 'Pinned Cindy (Schedule)',
            rawContent: pinnedRaw,
            sourceRevision: 1,
            bodyVersion: 1,
            blocks: reconcileNoteBlocks(pinnedRaw, { sourceRevision: 1 }),
            createdAt: 1000,
            seedOrigin: 'seed',
            feedOrigin: 'feed',
            feedSourceId: 'coach',
            retention: 'schedule-pinned',
          } as Note,
          {
            id: 'feed-sess-pin-1',
            title: 'Pinned Cindy (Session)',
            rawContent: pinnedRaw,
            sourceRevision: 1,
            bodyVersion: 1,
            blocks: reconcileNoteBlocks(pinnedRaw, { sourceRevision: 1 }),
            createdAt: 1000,
            seedOrigin: 'seed',
            feedOrigin: 'feed',
            feedSourceId: 'coach',
            retention: 'session-pinned',
          } as Note,
          {
            id: 'feed-already-indexed',
            title: 'Indexed Helen',
            rawContent: '',
            sourceRevision: 1,
            blocks: {},
            createdAt: 1000,
            seedOrigin: 'seed',
            feedOrigin: 'feed',
            feedSourceId: 'coach',
            retention: 'indexed',
          } as Note,
          {
            id: 'user-note-1',
            title: 'User Note',
            rawContent: userRaw,
            sourceRevision: 1,
            blocks: reconcileNoteBlocks(userRaw, { sourceRevision: 1 }),
            createdAt: 1000,
            seedOrigin: 'user',
          } as Note,
        ]);
      });

      const res = await wodFeedManageTool.execute({ action: 'clear-cache' }, ctx);
      expect(res).toMatchObject({
        action: 'clear-cache',
        clearedCount: 1,
        preservedPinnedCount: 2,
      });

      const cleared = await ctx.storage.readonly('notes').get('feed-cached-1');
      expect(cleared?.retention).toBe('indexed');
      expect(cleared?.rawContent).toBe('');
      expect(cleared?.bodyVersion).toBeUndefined();
      expect(cleared?.blocks).toEqual({});

      const schedPinned = await ctx.storage.readonly('notes').get('feed-sched-pin-1');
      expect(schedPinned?.retention).toBe('schedule-pinned');
      expect(schedPinned?.rawContent).toBe(pinnedRaw);
      expect(schedPinned?.bodyVersion).toBe(1);

      const sessPinned = await ctx.storage.readonly('notes').get('feed-sess-pin-1');
      expect(sessPinned?.retention).toBe('session-pinned');
      expect(sessPinned?.rawContent).toBe(pinnedRaw);

      const userNote = await ctx.storage.readonly('notes').get('user-note-1');
      expect(userNote?.rawContent).toBe(userRaw);
    } finally {
      await close();
    }
  });

  it('wod_feed_manage status/publish enrich schema & incremental artifacts, and action="sync" performs incremental HttpFeedTree sync', async () => {
    const publisherCtx = createTestCtx();
    const subscriberCtx = createTestCtx();
    try {
      const pubStorage = publisherCtx.ctx.storage;
      const pubTree = publisherCtx.ctx.feedTree as MemoryFeedTree;
      await setNotebookPublic(pubStorage, 'notebook/benchmarks', true);

      const franId = '01950000-0000-7000-8000-000000000301';
      const franV1 = '# Fran\n\n```time\n21-15-9\n  Thrusters @95lb\n  Pull-ups\n```\n';
      await pubStorage.readwrite('notes').put({
        id: franId,
        title: 'Fran',
        rawContent: franV1,
        sourceRevision: 1,
        blocks: reconcileNoteBlocks(franV1, { sourceRevision: 1 }),
        createdAt: 1000,
        notebookId: 'notebook/benchmarks',
        tags: ['benchmark'],
        seedOrigin: 'user',
      });

      const statusBefore = await wodFeedManageTool.execute({ action: 'status' }, publisherCtx.ctx);
      expect(statusBefore).toMatchObject({
        action: 'status',
        schema: SEED_SCHEMA,
        hasHead: false,
        hasDeltas: false,
        shardedIndexes: false,
        dirty: true,
      });

      const pubV1 = await wodFeedManageTool.execute(
        { action: 'publish', name: 'Coach Benchmarks' },
        publisherCtx.ctx,
      );
      expect(pubV1).toMatchObject({
        action: 'publish',
        schema: SEED_SCHEMA,
        hasHead: true,
        hasDeltas: false,
        shardedIndexes: true,
        manifestVersion: 1,
        totalNotes: 1,
      });

      const statusAfterV1 = await wodFeedManageTool.execute({ action: 'status' }, publisherCtx.ctx);
      expect(statusAfterV1).toMatchObject({
        action: 'status',
        schema: SEED_SCHEMA,
        hasHead: true,
        hasDeltas: false,
        shardedIndexes: true,
        dirty: false,
      });

      // Mock HTTP fetch to serve the published MemoryFeedTree
      const feedUrl = 'https://feeds.wod.wiki/coach/';
      vi.stubGlobal('fetch', createTreeFetch(pubTree, feedUrl));

      // Initial metadata-full sync via URL
      const sync1 = await wodFeedManageTool.execute(
        { action: 'sync', url: feedUrl, sourceId: 'coach-feed' },
        subscriberCtx.ctx,
      );
      expect(sync1).toMatchObject({
        action: 'sync',
        feedId: 'coach-feed',
        schema: SEED_SCHEMA,
        syncedNotebooks: 1,
        indexedNotes: 1,
      });

      const syncedNotes1 = await subscriberCtx.ctx.storage.readonly('notes').getAll();
      const stubV1 = syncedNotes1.find((n) => n.feedSourceId === 'coach-feed');
      expect(stubV1).toBeDefined();
      expect(stubV1?.retention).toBe('indexed');
      expect(stubV1?.rawContent).toBe('');
      expect(stubV1?.bodyVersion).toBeUndefined();
      expect(stubV1?.sourceRevision).toBe(1);
      const publishedUuid = stubV1!.id;

      // Subscribe entry stores url so subsequent sync can omit url when sourceId is passed
      await wodFeedManageTool.execute(
        { action: 'subscribe', sourceId: 'coach-feed', url: feedUrl },
        subscriberCtx.ctx,
      );

      // Advance publisher v1 -> v2 (emitting deltas/benchmarks/v2.json)
      const franV2 = '# Fran\n\n```time\n21-15-9\n  Thrusters @115lb\n  Pull-ups\n```\n';
      const existingFran = (await pubStorage.readonly('notes').get(franId))!;
      await pubStorage.readwrite('notes').put({
        ...existingFran,
        rawContent: franV2,
        sourceRevision: 2,
        blocks: reconcileNoteBlocks(franV2, { sourceRevision: 2 }),
      });

      const pubV2 = await wodFeedManageTool.execute(
        { action: 'publish', name: 'Coach Benchmarks' },
        publisherCtx.ctx,
      );
      expect(pubV2).toMatchObject({
        action: 'publish',
        schema: SEED_SCHEMA,
        hasHead: true,
        hasDeltas: true,
        shardedIndexes: true,
        manifestVersion: 2,
      });

      // Incremental delta sync via sourceId (resolving url from subscription)
      const sync2 = await wodFeedManageTool.execute(
        { action: 'sync', sourceId: 'coach-feed' },
        subscriberCtx.ctx,
      );
      expect(sync2).toMatchObject({
        action: 'sync',
        feedId: 'coach-feed',
        schema: SEED_SCHEMA,
        syncedNotebooks: 1,
        indexedNotes: 1,
      });

      const stubV2 = await subscriberCtx.ctx.storage.readonly('notes').get(publishedUuid);
      expect(stubV2?.retention).toBe('indexed');
      expect(stubV2?.sourceRevision).toBe(2);
    } finally {
      await publisherCtx.close();
      await subscriberCtx.close();
    }
  });

  it('wod_note_get reports retention, bodyVersion, changedSinceRun, revisionCount and action="versions"', async () => {
    const { ctx, close } = createTestCtx();
    try {
      const noteId = '01950000-0000-7000-8000-000000000401';
      const v1Content = '# Grace\n\n```time\n30 Clean and Jerks @135lb\n```\n';
      const blocksV1 = reconcileNoteBlocks(v1Content, { sourceRevision: 1 });
      const blockId = Object.keys(blocksV1)[0]!;
      const block = blocksV1[blockId]!;

      await ctx.storage.transaction(['notes', 'block_revisions', 'sessions'], 'readwrite', async (tx) => {
        await tx.readwrite('notes').put({
          id: noteId,
          title: 'Grace',
          rawContent: v1Content,
          sourceRevision: 1,
          bodyVersion: 1,
          blocks: blocksV1,
          createdAt: 1000,
          seedOrigin: 'seed',
          feedOrigin: 'feed',
          feedSourceId: 'benchmarks',
          retention: 'cached',
        });
        await tx.readwrite('block_revisions').put({
          noteId,
          blockId,
          version: 1,
          kind: block.kind,
          rawContent: v1Content.slice(block.from, block.to),
          savedAt: 1000,
          ...(block.dialect ? { dialect: block.dialect } : {}),
        });
        const sess: Session = {
          id: 'sess-grace-v1',
          noteId,
          noteSourceRevision: 1,
          blockId,
          blockVersion: 1,
          status: 'completed',
          startTime: 1000,
          endTime: 2000,
          duration: 1000,
          completed: true,
          createdAt: 2000,
        };
        await tx.readwrite('sessions').put(sess);
      });

      const beforeAdvance = await wodNoteGetTool.execute({ noteId }, ctx);
      expect(beforeAdvance).toMatchObject({
        id: noteId,
        retention: 'cached',
        bodyVersion: 1,
        changedSinceRun: false,
        revisionCount: 0,
      });

      // Advance metadata v1 -> v2 (triggers Decision-5 snapshot into note_revisions)
      await advanceFeedNoteRevision(ctx.storage, noteId, {
        version: 2,
        title: 'Grace (Updated)',
      });

      const afterAdvance = await wodNoteGetTool.execute({ noteId }, ctx);
      expect(afterAdvance).toMatchObject({
        id: noteId,
        sourceRevision: 2,
        retention: 'cached',
        bodyVersion: 1,
        changedSinceRun: true,
        revisionCount: 1,
      });

      const versionsOut = await wodNoteGetTool.execute({ noteId, action: 'versions' }, ctx);
      expect(versionsOut).toMatchObject({
        action: 'versions',
        noteId,
        currentRevision: 2,
        bodyVersion: 1,
        changedSinceRun: true,
        revisionCount: 1,
      });
      if ('revisions' in versionsOut) {
        expect(versionsOut.revisions).toHaveLength(1);
        expect(versionsOut.revisions[0]?.version).toBe(1);
        expect(versionsOut.revisions[0]?.rawContent).toBe(v1Content);
      } else {
        throw new Error('Expected revisions in versions output');
      }
    } finally {
      await close();
    }
  });

  it('wod_notebook_list filters hidden system notebooks by default and supports includeHidden: true', async () => {
    const { ctx, close } = createTestCtx();
    try {
      const defaultList = await wodNotebookListTool.execute({}, ctx);
      const defaultSlugs = defaultList.notebooks.map((n) => n.slug);
      expect(defaultSlugs).toContain('journal');
      expect(defaultSlugs).toContain('playground');
      for (const hidden of ['defaults', 'custom', 'guides', 'efforts', 'equipment', 'dashboards']) {
        expect(defaultSlugs).not.toContain(hidden);
      }

      const withHidden = await wodNotebookListTool.execute({ includeHidden: true }, ctx);
      const allSlugs = withHidden.notebooks.map((n) => n.slug);
      expect(allSlugs).toContain('journal');
      expect(allSlugs).toContain('defaults');
      expect(allSlugs).toContain('custom');
      expect(allSlugs).toContain('guides');
    } finally {
      await close();
    }
  });
});
