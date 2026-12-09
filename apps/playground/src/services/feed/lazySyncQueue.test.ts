import { afterEach, describe, expect, it, vi } from 'vitest';
import { InMemoryStorage } from '@bitcobblers/wod-wiki-storage';
import { reconcileNoteBlocks } from '@bitcobblers/wod-wiki-core';
import type { ResolvedRemoteWorkout } from './feedCatalog';
import {
  LAZY_SYNC_QUEUE_META_KEY,
  drainLazyBodySyncQueue,
  enqueueLazyBodySync,
  installOnlineLazySyncDrain,
  listQueuedLazyBodySyncs,
  removeQueuedLazyBodySync,
  resetLazySyncQueueForTest,
} from './lazySyncQueue';

function makeResolved(noteId: string, feedId = 'sport-crossfit'): ResolvedRemoteWorkout {
  const raw = `# ${noteId}\n\n\`\`\`wod\n10:00 AMRAP\n  5 Burpee\n\`\`\``;
  const blocks = reconcileNoteBlocks(raw, { sourceRevision: 1 });
  return {
    canonicalNoteId: noteId,
    remoteNoteId: `remote:${feedId}:${noteId}`,
    feedId,
    fromCache: false,
    note: {
      id: noteId,
      title: noteId,
      rawContent: raw,
      sourceRevision: 1,
      bodyVersion: 1,
      blocks,
      createdAt: Date.now(),
      seedOrigin: 'seed',
      feedOrigin: 'feed',
      feedSourceId: feedId,
      retention: 'cached',
      upstreamStatus: 'live',
    },
    seedRow: {
      path: `workouts/${noteId}.md`,
      content: raw,
      blocks,
      blockIndex: [],
      blockEfforts: [],
      blockEquipment: [],
    },
    row: {
      path: `workouts/${noteId}.md`,
      content: raw,
      blocks,
      blockIndex: [],
      blockEfforts: [],
      blockEquipment: [],
    },
  };
}

describe('lazySyncQueue', () => {
  const originalWindow = (globalThis as { window?: unknown }).window;

  afterEach(() => {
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
  });

  it('persists queued lazy body requests in meta and deduplicates by noteId', async () => {
    const storage = new InMemoryStorage();

    await enqueueLazyBodySync(
      { noteId: 'uuid-1', feedId: 'feed-a', queuedAt: 100 },
      { storage },
    );
    await enqueueLazyBodySync(
      { noteId: 'uuid-2', feedId: 'feed-b', notebookSlug: 'girls', version: 2, queuedAt: 200 },
      { storage },
    );
    await enqueueLazyBodySync(
      { noteId: 'uuid-1', notebookSlug: 'heroes', version: 3, queuedAt: 300 },
      { storage },
    );

    const list = await listQueuedLazyBodySyncs({ storage });
    expect(list).toEqual([
      { noteId: 'uuid-1', feedId: 'feed-a', notebookSlug: 'heroes', version: 3, queuedAt: 300 },
      { noteId: 'uuid-2', feedId: 'feed-b', notebookSlug: 'girls', version: 2, queuedAt: 200 },
    ]);

    const rawMeta = (await storage.readonly('meta').get(LAZY_SYNC_QUEUE_META_KEY)) as {
      key: string;
      entries: unknown[];
    };
    expect(rawMeta.key).toBe(LAZY_SYNC_QUEUE_META_KEY);
    expect(rawMeta.entries).toHaveLength(2);

    const afterRemove = await removeQueuedLazyBodySync('uuid-1', { storage });
    expect(afterRemove).toEqual([
      { noteId: 'uuid-2', feedId: 'feed-b', notebookSlug: 'girls', version: 2, queuedAt: 200 },
    ]);
  });

  it('skips draining when offline and preserves queued entries', async () => {
    const storage = new InMemoryStorage();
    await enqueueLazyBodySync({ noteId: 'uuid-offline', feedId: 'feed-a', queuedAt: 100 }, { storage });

    const resolveRemote = vi.fn();
    const res = await drainLazyBodySyncQueue({
      storage,
      isOnline: () => false,
      resolveRemote,
    });

    expect(res.skippedOffline).toBe(true);
    expect(res.attempted).toBe(0);
    expect(res.remaining).toHaveLength(1);
    expect(resolveRemote).not.toHaveBeenCalled();
  });

  it('drains fulfilled entries and keeps failed items for retry', async () => {
    const storage = new InMemoryStorage();
    await enqueueLazyBodySync({ noteId: 'uuid-ok', feedId: 'feed-a', version: 2, queuedAt: 100 }, { storage });
    await enqueueLazyBodySync({ noteId: 'uuid-fail', feedId: 'feed-a', version: 1, queuedAt: 150 }, { storage });
    await enqueueLazyBodySync({ noteId: 'uuid-undef', feedId: 'feed-b', queuedAt: 200 }, { storage });

    const resolveRemote = vi.fn(async (locator) => {
      const id = typeof locator === 'string' ? locator : locator.noteId;
      if (id === 'uuid-ok') return makeResolved('uuid-ok', 'feed-a');
      if (id === 'uuid-fail') throw new Error('503 Unavailable');
      return undefined;
    });

    const first = await drainLazyBodySyncQueue({
      storage,
      isOnline: () => true,
      resolveRemote,
    });

    expect(first.skippedOffline).toBe(false);
    expect(first.attempted).toBe(3);
    expect(first.fulfilled).toEqual(['uuid-ok']);
    expect(first.failed).toEqual(['uuid-fail', 'uuid-undef']);
    expect(first.remaining.map((e) => e.noteId)).toEqual(['uuid-fail', 'uuid-undef']);
    expect(await listQueuedLazyBodySyncs({ storage })).toHaveLength(2);

    // Retry succeeds for remaining items
    resolveRemote.mockImplementation(async (locator) => {
      const id = typeof locator === 'string' ? locator : locator.noteId;
      return makeResolved(id ?? 'unknown', 'feed-a');
    });

    const second = await drainLazyBodySyncQueue({
      storage,
      isOnline: () => true,
      resolveRemote,
    });
    expect(second.fulfilled).toEqual(['uuid-fail', 'uuid-undef']);
    expect(second.failed).toEqual([]);
    expect(second.remaining).toEqual([]);
    expect(await listQueuedLazyBodySyncs({ storage })).toEqual([]);
  });

  it('installOnlineLazySyncDrain is idempotent and drains queue when online fires', async () => {
    const target = new EventTarget();
    const addSpy = vi.spyOn(target, 'addEventListener');
    const removeSpy = vi.spyOn(target, 'removeEventListener');
    Object.defineProperty(globalThis, 'window', {
      value: target,
      configurable: true,
      writable: true,
    });

    const storage = new InMemoryStorage();
    await enqueueLazyBodySync({ noteId: 'uuid-reconnect', feedId: 'feed-a', queuedAt: 100 }, { storage });

    let online = false;
    const resolveRemote = vi.fn(async () => makeResolved('uuid-reconnect', 'feed-a'));
    const hydrated = new Promise<void>((resolve) => {
      const uninstall1 = installOnlineLazySyncDrain({
        storage,
        isOnline: () => online,
        resolveRemote,
        onHydrated: () => resolve(),
      });
      const uninstall2 = installOnlineLazySyncDrain();
      expect(uninstall1).toBe(uninstall2);
    });

    expect(addSpy).toHaveBeenCalledTimes(1);

    online = true;
    target.dispatchEvent(new Event('online'));
    await hydrated;

    expect(resolveRemote).toHaveBeenCalledTimes(1);
    await vi.waitFor(async () => {
      expect(await listQueuedLazyBodySyncs({ storage })).toEqual([]);
    });

    resetLazySyncQueueForTest();
    expect(removeSpy).toHaveBeenCalledTimes(1);
  });
});
