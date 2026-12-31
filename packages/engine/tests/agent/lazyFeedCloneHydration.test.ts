import { afterEach, describe, expect, it, vi } from 'vitest';
import { createClient } from '@libsql/client';
import { SqlStorage, libsqlDatabase } from '@bitcobblers/wod-wiki-storage/sql';
import {
  MemoryFeedTree,
  SEED_SCHEMA,
  ensurePinnedExternalWorkout,
  forkNoteToUserNotebook,
  reconcileNoteBlocks,
  setNotebookPublic,
  type Note,
  type RetentionNote,
} from '../../src';
import {
  wodFeedManageTool,
  wodNoteCloneTool,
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

const FRAN_ID = '01950000-0000-7000-8000-000000000401';
const FRAN_RAW = '# Fran\n\n```time\n21-15-9\n  Thrusters @95lb\n  Pull-ups\n```\n';
const FEED_URL = 'https://feeds.wod.wiki/coach-clone/';

/**
 * Publishes one public benchmark note to an in-memory feed tree and returns a
 * subscriber context whose storage holds the index-only (body-lazy) stub plus
 * a subscription entry carrying the feed URL — the state a default
 * (index-only) `wod feed subscribe` + `wod feed sync` leaves behind.
 */
async function setupIndexedStub(): Promise<{
  subscriber: { ctx: AgentDomainContext; close: () => Promise<void> };
  publisher: { close: () => Promise<void> };
  stubId: string;
}> {
  const publisher = createTestCtx();
  const subscriber = createTestCtx();
  await setNotebookPublic(publisher.ctx.storage, 'notebook/benchmarks', true);
  await publisher.ctx.storage.readwrite('notes').put({
    id: FRAN_ID,
    title: 'Fran',
    rawContent: FRAN_RAW,
    sourceRevision: 1,
    blocks: reconcileNoteBlocks(FRAN_RAW, { sourceRevision: 1 }),
    createdAt: 1000,
    notebookId: 'notebook/benchmarks',
    tags: ['benchmark'],
    seedOrigin: 'user',
  } as Note);

  const pub = await wodFeedManageTool.execute({ action: 'publish', name: 'Coach Benchmarks' }, publisher.ctx);
  expect(pub).toMatchObject({ action: 'publish', schema: SEED_SCHEMA, totalNotes: 1 });

  vi.stubGlobal('fetch', createTreeFetch(publisher.ctx.feedTree as MemoryFeedTree, FEED_URL));
  const sync = await wodFeedManageTool.execute(
    { action: 'sync', url: FEED_URL, sourceId: 'coach-clone' },
    subscriber.ctx,
  );
  expect(sync).toMatchObject({ action: 'sync', feedId: 'coach-clone', indexedNotes: 1 });
  // The subscription entry stores the URL so later flows can resolve the feed.
  const sub = await wodFeedManageTool.execute(
    { action: 'subscribe', sourceId: 'coach-clone', url: FEED_URL },
    subscriber.ctx,
  );
  expect(sub).toMatchObject({ action: 'subscribe', sourceId: 'coach-clone', subscribed: true });

  const stub = (await subscriber.ctx.storage
    .readonly('notes')
    .getAll()) as RetentionNote[];
  const stubNote = stub.find((n) => n.feedSourceId === 'coach-clone');
  expect(stubNote).toBeDefined();
  expect(stubNote!.retention).toBe('indexed');
  expect(stubNote!.rawContent).toBe('');
  return { subscriber, publisher, stubId: stubNote!.id };
}

/** Reverts a hydrated feed note back to its index-only (body-lazy) stub form. */
async function reindexStub(ctx: AgentDomainContext, noteId: string): Promise<void> {
  const note = (await ctx.storage.readonly('notes').get(noteId)) as RetentionNote;
  expect(note).toBeDefined();
  await ctx.storage.readwrite('notes').put({
    ...note,
    rawContent: '',
    blocks: {},
    retention: 'indexed',
    bodyVersion: undefined,
  } as RetentionNote);
}

describe('Clone/fork hydration of body-lazy (index-only) feed notes', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('wod_note_clone hydrates an index-only Feed stub so the clone carries the full body', async () => {
    const { subscriber, publisher, stubId } = await setupIndexedStub();
    try {
      const res = await wodNoteCloneTool.execute({ sourceNoteId: stubId }, subscriber.ctx);
      expect(res.noteId).not.toBe(stubId);

      const cloned = (await subscriber.ctx.storage.readonly('notes').get(res.noteId)) as RetentionNote;
      expect(cloned.rawContent).toBe(FRAN_RAW);
      expect(Object.keys(cloned.blocks).length).toBeGreaterThan(0);
      expect(cloned.seedOrigin).toBe('user');
      expect(cloned.provenance?.feedSourceId).toBe('coach-clone');

      // The source stub is upgraded to a cached body (same transition an
      // on-demand note open performs) instead of staying empty.
      const source = (await subscriber.ctx.storage.readonly('notes').get(stubId)) as RetentionNote;
      expect(source.retention).toBe('cached');
      expect(source.rawContent).toBe(FRAN_RAW);
    } finally {
      await subscriber.close();
      await publisher.close();
    }
  });

  it('forkNoteToUserNotebook hydrates an index-only Feed stub before forking', async () => {
    const { subscriber, publisher, stubId } = await setupIndexedStub();
    try {
      const forked = await forkNoteToUserNotebook(subscriber.ctx.storage, stubId, 'notebook/journal', {
        title: 'Fran (fork)',
      });
      expect(forked.rawContent).toBe(FRAN_RAW);
      expect(Object.keys(forked.blocks).length).toBeGreaterThan(0);
      expect(forked.seedOrigin).toBe('user');
      expect(forked.title).toBe('Fran (fork)');
    } finally {
      await subscriber.close();
      await publisher.close();
    }
  });

  it('ensurePinnedExternalWorkout hydrates an index-only Feed stub before pinning (Add to Today)', async () => {
    const { subscriber, publisher, stubId } = await setupIndexedStub();
    try {
      const pinned = await ensurePinnedExternalWorkout(subscriber.ctx.storage, {
        noteId: stubId,
        retention: 'schedule-pinned',
      });
      expect(pinned.note.rawContent).toBe(FRAN_RAW);
      expect(pinned.note.retention).toBe('schedule-pinned');
    } finally {
      await subscriber.close();
      await publisher.close();
    }
  });

  it('clones an empty user Note as-is without attempting hydration', async () => {
    const { subscriber, publisher } = await setupIndexedStub();
    try {
      const emptyUserNote = {
        id: '01950000-0000-7000-8000-000000000402',
        title: 'Empty draft',
        rawContent: '',
        sourceRevision: 1,
        blocks: {},
        createdAt: 2000,
        seedOrigin: 'user',
      } as Note;
      await subscriber.ctx.storage.readwrite('notes').put(emptyUserNote);
      const res = await wodNoteCloneTool.execute(
        { sourceNoteId: emptyUserNote.id, targetNotebookId: 'notebook/journal' },
        subscriber.ctx,
      );
      const cloned = (await subscriber.ctx.storage.readonly('notes').get(res.noteId)) as RetentionNote;
      expect(cloned.rawContent).toBe('');
      expect(cloned.seedOrigin).toBe('user');
    } finally {
      await subscriber.close();
      await publisher.close();
    }
  });

  it('wod_note_clone throws a descriptive error when a stub body cannot be fetched (no configured feed URL)', async () => {
    const { subscriber, publisher, stubId } = await setupIndexedStub();
    try {
      // Unresolvable feed id: no subscription entry, no registry entry.
      const orphanStub = {
        id: '01950000-0000-7000-8000-000000000403',
        title: 'Orphan feed note',
        rawContent: '',
        sourceRevision: 1,
        blocks: {},
        createdAt: 3000,
        notebookId: 'notebook/benchmarks',
        feedOrigin: 'feed',
        feedSourceId: 'missing-feed',
        seedOrigin: 'seed',
        retention: 'indexed',
      } as RetentionNote;
      await subscriber.ctx.storage.readwrite('notes').put(orphanStub);

      await expect(
        wodNoteCloneTool.execute({ sourceNoteId: orphanStub.id }, subscriber.ctx),
      ).rejects.toThrow(/no downloaded body/i);

      // A configured feed that 404s its record surfaces a fetch failure, not an empty clone.
      await reindexStub(subscriber.ctx, stubId);
      vi.stubGlobal('fetch', (async () => new Response('Not found', { status: 404 })) as typeof fetch);
      await expect(
        wodNoteCloneTool.execute({ sourceNoteId: stubId }, subscriber.ctx),
      ).rejects.toThrow(/could not be fetched/i);
    } finally {
      await subscriber.close();
      await publisher.close();
    }
  });

  it('forkNoteToUserNotebook throws instead of forking an empty body when the feed is unreachable', async () => {
    const { subscriber, publisher, stubId } = await setupIndexedStub();
    try {
      await reindexStub(subscriber.ctx, stubId);
      vi.stubGlobal('fetch', (async () => new Response('Not found', { status: 404 })) as typeof fetch);
      await expect(
        forkNoteToUserNotebook(subscriber.ctx.storage, stubId, 'notebook/journal', {}),
      ).rejects.toThrow(/could not be fetched/i);
    } finally {
      await subscriber.close();
      await publisher.close();
    }
  });
});
