/** StorageService behavior against real local stores and remote bundle plans. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';

import { IndexedDBStorage, InMemoryStorage, StorageService } from './index';
import type { IStorage } from './IStorage';
import { DOMAIN_PROJECTION_VERSION, DB_VERSION, type DomainDetail, userDeletedSeedKey } from '@bitcobblers/wod-wiki-storage';
import { applySeedChunk, seedNoteId } from '../../../../../packages/engine/src/seed/runtime';
import { emptySeedMeta, SEED_SCHEMA } from '../../../../../packages/engine/src/seed/contract';
import type { BlockIndexRow, EventRecord, Note, Session } from '@/types/storage';

const T0 = 1_700_000_000_000;

function makeNote(overrides: Partial<Note> = {}): Note {
  return { id: 'note-1', title: 'Note 1', createdAt: T0, rawContent: '', sourceRevision: 1, blocks: {}, ...overrides };
}

function makeSession(overrides: Partial<Session> = {}): Session {
  return {
    id: 'run-1',
    noteId: 'note-1',
    blockId: 'block-1',
    blockVersion: 1,
    blockContentId: 'bc-1',
    origin: 'journal',
    startTime: T0,
    endTime: T0 + 60_000,
    duration: 60_000,
    completed: true,
    createdAt: T0 + 60_000,
    ...overrides,
  };
}

function makeEvent(overrides: Partial<EventRecord> & { id: string; resultId: string }): EventRecord {
  return {
    noteId: 'note-1',
    timestamp: T0,
    grain: 'event',
    outputType: 'segment',
    metrics: [],
    ...overrides,
  };
}

async function seedEventCorpus(service: StorageService): Promise<void> {
  for (const noteId of ['note-1', 'note-2']) {
    await service.saveNoteSource({ noteId, rawContent: '```time\n10 Pushups\n```', expectedSourceRevision: 0,
      blocks: { 'block-1': { id: 'block-1', kind: 'wod', dialect: 'time', version: 1, sourceRevision: 1, from: 0, to: '```time\n10 Pushups\n```'.length } },
      metadata: { title: noteId }, createdAt: T0 });
  }
  await service.saveSession(makeSession());
  await service.saveSession(makeSession({ id: 'run-2', noteId: 'note-2' }));
  await service.appendEvents([
    // run-1 detail + summary + wellness — the full grain set for note-1
    makeEvent({ id: 'run-1:0', resultId: 'run-1', blockContentId: 'bc-1', timestamp: T0 + 1000 }),
    makeEvent({ id: 'run-1:summary:rep', resultId: 'run-1', grain: 'summary', timestamp: T0 }),
    makeEvent({
      id: 'wellness:note-1:sleep', resultId: 'wellness:note-1', grain: 'summary',
      outputType: 'sleep', timestamp: T0, metricDateKeys: ['2026-01-01'],
    }),
    // metric-date rows across two results
    makeEvent({ id: 'run-1:1', resultId: 'run-1', timestamp: T0 + 2000, metricDateKeys: ['2026-01-02', '2026-01-03'] }),
    makeEvent({ id: 'run-2:0', resultId: 'run-2', noteId: 'note-2', timestamp: T0 + 3000, metricDateKeys: ['2026-01-03'] }),
    // content-scoped row on another result
    makeEvent({ id: 'run-2:1', resultId: 'run-2', noteId: 'note-2', blockContentId: 'bc-1', timestamp: T0 + 4000 }),
  ]);
}

describe('StorageService note title extraction', () => {
  it('updates note.title from H1 heading in rawContent', async () => {
    const service = new StorageService(new InMemoryStorage());
    const initial = await service.saveNoteSource({
      noteId: 'n-title',
      rawContent: '# Initial Title\n\nBody',
      expectedSourceRevision: 0,
      blocks: {},
      metadata: { title: 'Initial Title' },
    });
    expect(initial.title).toBe('Initial Title');

    const updated = await service.saveNoteSource({
      noteId: 'n-title',
      rawContent: '# Edited Title\n\nBody',
      expectedSourceRevision: initial.sourceRevision,
      blocks: {},
    });
    expect(updated.title).toBe('Edited Title');
    const retrieved = await service.getNote('n-title');
    expect(retrieved?.title).toBe('Edited Title');
  });
});

const sortedIds = (rows: EventRecord[]) => rows.map((r) => r.id).sort();

describe('StorageService indexed event reads — parity across backends', () => {
  const makeService = async () => {
    const service = new StorageService(new InMemoryStorage());
    await seedEventCorpus(service);
    return service;
  };

  let local: StorageService;
  let remote: StorageService;
  let remoteStorage: IndexedDBStorage;

  beforeEach(async () => {
    globalThis.indexedDB = new IDBFactory();
    local = await makeService();
    remoteStorage = new IndexedDBStorage();
    remote = new StorageService(remoteStorage);
    await seedEventCorpus(remote);
  });

  afterEach(async () => {
    await remote.wipe();
    await remoteStorage.close();
    Reflect.deleteProperty(globalThis, 'indexedDB');
  });

  it('getEventsForNote includes every session row across ALL grains plus the wellness pseudo-result', async () => {
    for (const service of [local, remote]) {
      const events = await service.getEventsForNote('note-1');
      // run-1 detail + run-1 summary + wellness — the detail grain is the
      // regression: the old read fetched only [resultId, 'summary'].
      expect(sortedIds(events)).toEqual([
        'run-1:0',
        'run-1:1',
        'run-1:summary:rep',
        'wellness:note-1:sleep',
      ]);
    }
    expect(sortedIds(await local.getEventsForNote('note-1')))
      .toEqual(sortedIds(await remote.getEventsForNote('note-1')));
  });

  it('getEventsByResult / ByTimeRange / ByMetricDates / ByContent match the previous full-scan row sets', async () => {
    expect(sortedIds(await local.getEventsByResult('run-2')))
      .toEqual(sortedIds(await remote.getEventsByResult('run-2')));
    expect(sortedIds(await local.getEventsByResult('run-2'))).toEqual(['run-2:0', 'run-2:1']);

    // inclusive bounds on both ends — unchanged timestamp semantics
    expect(sortedIds(await local.getEventsByTimeRange(T0 + 1000, T0 + 2000)))
      .toEqual(sortedIds(await remote.getEventsByTimeRange(T0 + 1000, T0 + 2000)));
    expect(sortedIds(await local.getEventsByTimeRange(T0 + 1000, T0 + 2000)))
      .toEqual(['run-1:0', 'run-1:1']);

    // union over dates, deduped by row id (run-1:1 and run-2:0 share 2026-01-03)
    expect(sortedIds(await local.getEventsByMetricDates(['2026-01-02', '2026-01-03'])))
      .toEqual(sortedIds(await remote.getEventsByMetricDates(['2026-01-02', '2026-01-03'])));
    expect(sortedIds(await local.getEventsByMetricDates(['2026-01-02', '2026-01-03'])))
      .toEqual(['run-1:1', 'run-2:0']);
    expect(await local.getEventsByMetricDates([])).toEqual([]);

    // content join spans every result/grain for the block
    expect(sortedIds(await local.getEventsByContent('bc-1')))
      .toEqual(sortedIds(await remote.getEventsByContent('bc-1')));
    expect(sortedIds(await local.getEventsByContent('bc-1')))
      .toEqual(['run-1:0', 'run-2:1']);

    // selective block candidates are indexed, not scans
    expect((await local.getBlockIndexByType('wod')).map((r) => r.id).sort())
      .toEqual((await remote.getBlockIndexByType('wod')).map((r) => r.id).sort());
    expect(await local.countBlockIndex()).toBe(await remote.countBlockIndex());
  });
});

describe('StorageService live Note deletion', () => {
  it('retains immutable history, Sessions and events while deleting live projections', async () => {
    const storage = new InMemoryStorage();
    const service = new StorageService(storage);
    await service.saveNote(makeNote({ id: 'doomed' }));
    await service.saveNote(makeNote({ id: 'survivor' }));
    await storage.readwrite('block_revisions').put({ noteId: 'doomed', blockId: 'b', version: 1,
      kind: 'wod', rawContent: '```time\n10 Pushups\n```', dialect: 'time', savedAt: T0 });
    await service.saveSession(makeSession({ id: 'doomed-run', noteId: 'doomed', blockId: 'b' }));
    await service.appendEvents([makeEvent({ id: 'doomed-run:0', resultId: 'doomed-run', noteId: 'doomed' })]);
    await service.setNoteTags('doomed', ['tag-x']);
    await storage.readwrite('block_efforts').put({ id: 'doomed:b:push-up', noteId: 'doomed', blockId: 'b', effortSlug: 'push-up', createdAt: T0 });
    await storage.readwrite('block_efforts').put({ id: 'survivor:b:run', noteId: 'survivor', blockId: 'b', effortSlug: 'run', createdAt: T0 });
    await service.deleteNote('doomed');
    expect(await service.getNote('doomed')).toBeUndefined();
    expect(await service.getBlockHistory('doomed', 'b')).toHaveLength(1);
    expect(await service.getSessionsForNote('doomed')).toHaveLength(1);
    expect(await service.getEventsForNote('doomed')).toHaveLength(1);
    expect(await service.getTagsForNote('doomed')).toEqual([]);
    expect(await service.getBlockIndexByNote('doomed')).toEqual([]);
    expect(await service.getAllFromIndex('block_efforts', 'by-note', 'doomed')).toEqual([]);
    expect(await service.getAllFromIndex('block_efforts', 'by-note', 'survivor')).toHaveLength(1);
  });

  it('deleting an edited seed note writes a tombstone so re-import cannot resurrect it', async () => {
    const storage = new InMemoryStorage();
    const service = new StorageService(storage);
    const seedPath = 'markdown/notebooks/edited.md';
    const seedId = await seedNoteId(seedPath);
    const seedWrite = {
      chunkId: 'notebook.edited',
      rows: [{ path: seedPath, content: '# Edited seed', blocks: {}, blockIndex: [], blockEfforts: [], blockEquipment: [] }],
      manifest: { schema: SEED_SCHEMA, version: 1, builtAt: new Date(0).toISOString(), chunks: [] },
      expectedMeta: undefined,
      meta: { ...emptySeedMeta('seed:edited-deletion'), chunks: { 'notebook.edited': { sha256: 'a'.repeat(64), noteIds: [seedId] } } },
    };
    await applySeedChunk(storage, seedWrite);
    // Editing flips ownership to 'user' but retains seedChunkId/sourcePath.
    const edited = await service.getNote(seedId);
    expect(edited?.seedChunkId).toBe('notebook.edited');
    expect(edited?.sourcePath).toBe(seedPath);
    await service.saveNote({ ...edited!, seedOrigin: 'user', title: 'My edited seed' });

    await service.deleteNote(seedId);
    expect(await storage.readonly('meta').get(userDeletedSeedKey(seedId))).toBeDefined();
    await applySeedChunk(storage, { ...seedWrite, expectedMeta: seedWrite.meta });
    expect(await service.getNote(seedId)).toBeUndefined();

    // Ordinary user-created deletion stays tombstone-free.
    await service.saveNote(makeNote({ id: 'mine' }));
    await service.deleteNote('mine');
    expect(await storage.readonly('meta').get(userDeletedSeedKey('mine'))).toBeUndefined();
  });
});

describe('StorageService note date candidates', () => {
  it('is complete over dated notes and createdAt fallback, honoring endExclusive', async () => {
    const service = new StorageService(new InMemoryStorage());
    await service.saveNote(makeNote({ id: 'dated', date: T0 + 1000 }));
    await service.saveNote(makeNote({ id: 'fallback', createdAt: T0 + 2000 })); // no date
    await service.saveNote(makeNote({ id: 'early', createdAt: T0 - 1000 }));

    const window = await service.getNotesByDateRange(T0, T0 + 2000);
    expect(window.map((n) => n.id).sort()).toEqual(['dated', 'fallback']);

    const exclusive = await service.getNotesByDateRange(T0, T0 + 2000, { endExclusive: true });
    expect(exclusive.map((n) => n.id).sort()).toEqual(['dated']);

    const open = await service.getNotesByDateRange(T0 + 1000, T0 + 2000);
    expect(open.map((n) => n.id).sort()).toEqual(['dated', 'fallback']);
  });

  it('batches whole Note source, tags and placement metadata', async () => {
    const service = new StorageService(new InMemoryStorage());
    await service.saveNote(makeNote({ id: 'n1', rawContent: 'Exact\r\n' }));
    await service.setNoteTags('n1', ['tag-y']);
    const batches = await service.getDetailBatches(['n1', 'missing']);
    expect(batches.get('n1')?.note.rawContent).toBe('Exact\r\n');
    expect(batches.get('n1')?.tags.map(tag => tag.label)).toEqual(['tag-y']);
    expect(batches.has('missing')).toBe(false);
  });
});

describe('withTransaction — scope, nested join, rollback', () => {
  it('joins nested service transactions and commits atomically (InMemory)', async () => {
    const service = new StorageService(new InMemoryStorage());
    await service.withTransaction(['notes', 'events'], async (scoped) => {
      await scoped.saveNote(makeNote({ id: 'scoped-note' }));
      await scoped.appendEvents([makeEvent({ id: 'scoped:0', resultId: 'scoped' })]);
    });
    expect(await service.getNote('scoped-note')).toBeDefined();
    expect((await service.getEventsByResult('scoped')).map((e) => e.id)).toEqual(['scoped:0']);
    // scoped instances hide the remote query capability (stale remote reads)
    await service.withTransaction(['notes'], async (scoped) => {
      expect(await scoped.queryDomain({ plan: 'notes' })).toBeUndefined();
    });
  });

  it('rolls back every write when fn rejects (InMemory snapshot restore)', async () => {
    const service = new StorageService(new InMemoryStorage());
    await service.saveNote(makeNote());
    const eventsBefore = await service.countEvents();
    await expect(service.withTransaction(['notes', 'events'], async (scoped) => {
      await scoped.saveNote(makeNote({ id: 'half' }));
      await scoped.appendEvents([makeEvent({ id: 'half:0', resultId: 'half' })]);
      throw new Error('boom');
    })).rejects.toThrow('boom');
    expect(await service.getNote('half')).toBeUndefined();
    expect(await service.countEvents()).toBe(eventsBefore);
    expect(await service.getNote('note-1')).toBeDefined();
  });

  it('aborts the native IndexedDB transaction when fn rejects', async () => {
    globalThis.indexedDB = new IDBFactory();
    try {
      const storage = new IndexedDBStorage();
      const service = new StorageService(storage);
      await service.saveNote(makeNote());
      const eventsBefore = await service.countEvents();
      await expect(service.withTransaction(['notes', 'events'], async (scoped) => {
        await scoped.saveNote(makeNote({ id: 'idb-half' }));
        throw new Error('boom');
      })).rejects.toThrow('boom');
      expect(await service.getNote('idb-half')).toBeUndefined();
      expect(await service.countEvents()).toBe(eventsBefore);
      expect(await service.getNote('note-1')).toBeDefined();
      await storage.close();
    } finally {
      Reflect.deleteProperty(globalThis, 'indexedDB');
    }
  });
});

describe('countBlockIndexInDomain — local sourceFence parity', () => {
  function makeBlock(overrides: Partial<BlockIndexRow> & { id: string }): BlockIndexRow {
    const noteId = overrides.noteId ?? '01990e80-0000-7000-8000-0000000000aa';
    const blockId = overrides.id;
    return {
      blockVersion: 1, sourceRevision: 1, from: 0, to: 1, dataType: 'wod',
      rawContent: 'x', noteTitle: 'b', createdAt: T0,
      ...overrides, noteId, blockId, id: `${noteId}:${blockId}`,
    };
  }

  it('counts sourceless and supported source families while excluding journal playground IDs', async () => {
    const storage = new InMemoryStorage();
    const service = new StorageService(storage);
    const rows: BlockIndexRow[] = [
      // sourceless always passes — including pg-* note ids and empty sourceId
      makeBlock({ id: 'pg-legacy-user:sec-1:1', noteId: 'pg-legacy-user' }),
      makeBlock({ id: 'plain:s:1' }),
      makeBlock({ id: 'es:s:1', sourceId: '' }),
      // vocabulary source families pass
      makeBlock({ id: 'c:s:1', sourceId: 'notebook:girls' }),
      // collection pg: pg exclusion belongs to the journal branch only
      makeBlock({ id: 'pgc:s:1', noteId: 'pg-note', sourceId: 'notebook:girls' }),
      // pg-* primary key with a vocabulary sourceId stays reachable
      makeBlock({ id: 'pg-x:sec-1:1', noteId: 'pg-x', sourceId: 'notebook:girls' }),
      makeBlock({ id: 'pc:s:1', sourceId: 'page:girls' }),
      makeBlock({ id: 'g:s:1', sourceId: 'guides:basics' }),
      makeBlock({ id: 'pl:s:1', sourceId: 'playground', noteId: 'playground/x' }),
      // explicit journal: pg id/noteId are excluded by the journal branch
      makeBlock({ id: 'js:s:1', sourceId: 'journal' }),
      makeBlock({ id: 'jpg:s:1', sourceId: 'journal', noteId: 'pg-x' }),
      // excised / unknown families drop
      makeBlock({ id: 'f:s:1', sourceId: 'feed:dir/2024-01-01/file' }),
      makeBlock({ id: 'u:s:1', sourceId: 'unknown-source' }),
      // 'page:' alone is a vocabulary prefix — any page identity passes
      makeBlock({ id: 'po:s:1', sourceId: 'page:other' }),
      // bare 'collection' without the colon does not match any prefix
      makeBlock({ id: 'cb:s:1', sourceId: 'collection' }),
      // unicode suffix inside a passing family
      makeBlock({ id: 'uni:s:1', sourceId: 'notebook:café-ünïcode' }),
      // lexicographic edge just past the ':' prefix — not a prefix match
      makeBlock({ id: 'semi:s:1', sourceId: 'notebook;' }),
    ];
    for (const row of rows) await storage.readwrite('block_index').put(row);

    const count = await service.countBlockIndexInDomain();
    // sourceless 3 + notebook: 4 + page: 2 + guides 1 + playground 1
    // + journal (non-pg) 1 = 12; retired collection:/feed: families drop.
    expect(count).toBe(12);
  });
});

describe('incompatible IndexedDB', () => {
  it('refuses a newer schema without migrating or wiping it', async () => {
    globalThis.indexedDB = new IDBFactory();
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open('wodwiki-db', DB_VERSION + 1);
      request.onupgradeneeded = () => request.result.createObjectStore('notes', { keyPath: 'id' });
      request.onsuccess = () => { request.result.close(); resolve(); };
      request.onerror = () => reject(request.error);
    });
    const storage = new IndexedDBStorage();
    await expect(storage.readonly('notes').getAll()).rejects.toThrow(/newer than this client/i);
    await storage.close();
  });

  it('migrates an older schema instead of rejecting it', async () => {
    globalThis.indexedDB = new IDBFactory();
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open('wodwiki-db', 28);
      request.onupgradeneeded = () => request.result.createObjectStore('notes', { keyPath: 'id' });
      request.onsuccess = () => { request.result.close(); resolve(); };
      request.onerror = () => reject(request.error);
    });
    const storage = new IndexedDBStorage();
    expect(await storage.readonly('notes').getAll()).toEqual([]);
    await storage.close();
  });
});

describe('getDetailBatches — remote/local bundle chooser', () => {
  /** Remote backend stand-in: entries-plan responses only. */
  function fakeRemote(entries: DomainDetail[]): {
    storage: IStorage;
    chunks: string[][];
    localFallbacks: number;
  } {
    const chunks: string[][] = [];
    let localFallbacks = 0;
    const storage: IStorage = {
      readonly: () => { throw new Error('unexpected direct store read'); },
      readwrite: () => { throw new Error('unexpected direct store write'); },
      transaction: async (_stores, _mode, fn) => {
        localFallbacks += 1;
        return fn({ readonly: () => { throw new Error('no local stores'); }, readwrite: () => { throw new Error('no local stores'); } });
      },
      wipe: async () => {},
      close: async () => {},
      queryDomain: async (query) => {
        if (query.plan !== 'detail') throw new Error('expected detail plan');
        const ids = query.selection?.find((p) => 'values' in p && p.field === 'id');
        if (!ids || !('values' in ids)) throw new Error('expected id selection');
        chunks.push([...ids.values]);
        const wanted = new Set(ids.values);
        return {
          projectionVersion: DOMAIN_PROJECTION_VERSION,
          selectedCount: entries.length,
          matchedCount: entries.length,
          plan: 'detail',
          rows: entries.filter((e) => wanted.has(e.note.id)),
        };
      },
    };
    return { storage, chunks, localFallbacks };
  }

  const entry = (id: string): DomainDetail => ({
    note: makeNote({ id }),
    tags: [{ id: `t-${id}`, label: `${id}-tag`, createdAt: T0 }],
    links: [],
    pages: [],
  });

  it('chunks deduped ids at the 64-value parser limit and merges remote rows (>64 results valid)', async () => {
    const ids = Array.from({ length: 130 }, (_, i) => `note-${i}`);
    const remote = fakeRemote([...ids.map(entry), entry('note-0') /* duplicate id ignored */]);
    const out = await new StorageService(remote.storage).getDetailBatches(['note-0', ...ids, 'note-0']);
    // 130 distinct ids → 64 + 64 + 2, deduped before chunking.
    expect(remote.chunks.map((c) => c.length)).toEqual([64, 64, 2]);
    expect(remote.localFallbacks).toBe(0);
    expect(out.size).toBe(130);
    expect(out.get('note-0')!.tags[0]!.label).toBe('note-0-tag');
  });

  it('reads nothing for empty input and reports missing ids by absence (fail-closed)', async () => {
    const remote = fakeRemote([entry('exists')]);
    const service = new StorageService(remote.storage);
    expect((await service.getDetailBatches([])).size).toBe(0);
    expect(remote.chunks).toEqual([]);
    const out = await service.getDetailBatches(['exists', 'missing']);
    expect(out.has('exists')).toBe(true);
    expect(out.has('missing')).toBe(false);
    expect(remote.chunks).toEqual([['exists', 'missing']]);
  });

  it('falls back to the local transaction path when the domain plane is unavailable (409) and propagates storage errors', async () => {
    const failing: IStorage = {
      readonly: () => { throw new Error('no stores'); },
      readwrite: () => { throw new Error('no stores'); },
      transaction: async () => { throw new Error('local path must not open a transaction on the remote probe'); },
      wipe: async () => {},
      close: async () => {},
      queryDomain: async () => undefined, // 409 domain_projection_unavailable mapping
    };
    // 409 → undefined → falls through to the local path, which this probe
    // rejects: the fallthrough itself is what the rejection proves.
    await expect(new StorageService(failing).getDetailBatches(['x'])).rejects.toThrow('local path');
  });
});

describe('getDetailBatches — batched local transaction reads (WW-036)', () => {
  /** Counting proxy over one transaction's readonly stores: per-store method
   *  tallies prove the read shape (getMany/getAllFromIndexMany, not O(N) get). */
  function countingStorage(memory: IStorage): {
    storage: IStorage;
    counts: Map<string, number>;
  } {
    const counts = new Map<string, number>();
    const tally = (key: string): void => {
      counts.set(key, (counts.get(key) ?? 0) + 1);
    };
    const countingStore = <T>(store: unknown): T => new Proxy(store as { get: unknown; [k: string]: unknown }, {
      get(target, prop) {
        const value = Reflect.get(target, prop);
        return typeof value === 'function' && (prop === 'get' || prop === 'getMany' || prop === 'getAllFromIndex' || prop === 'getAllFromIndexMany')
          ? ((...args: unknown[]) => {
              tally(String(prop));
              return (value as (...a: unknown[]) => unknown).apply(target, args);
            })
          : value;
      },
    }) as T;
    return {
      counts,
      storage: {
        ...memory,
        transaction: (stores, mode, fn) => memory.transaction(stores, mode, (tx) =>
          fn({ readonly: (name) => countingStore(tx.readonly(name)), readwrite: (name) => tx.readwrite(name) })),
      },
    };
  }

  it('assembles exact {note, tags, links, pages} bundles for 500+ notes in 5 batched requests', async () => {
    const memory = new InMemoryStorage();
    const { storage, counts } = countingStorage(memory);
    const service = new StorageService(storage);

    const ids = Array.from({ length: 520 }, (_, i) => `note-${i}`);
    for (const [i, id] of ids.entries()) {
      await memory.readwrite('notes').put(makeNote({ id, title: `Note ${i}`, createdAt: T0 + i }));
      await memory.readwrite('tags').put({ id: `tag-${i % 7}`, label: `tag-${i % 7}`, createdAt: T0 });
      await memory.readwrite('note_tags').put({ id: `nt-${i}`, noteId: id, tagId: `tag-${i % 7}` });
      await memory.readwrite('page').put({ id: `page-${i % 3}`, date: '2026-02-0' + ((i % 3) + 1), createdAt: T0 });
      await memory.readwrite('page_notes').put({ id: `pn-${i}`, pageId: `page-${i % 3}`, noteId: id, position: i, createdAt: T0 });
    }

    // Duplicate + missing ids exercise dedupe and fail-closed absence.
    const out = await service.getDetailBatches([ids[0]!, ...ids, ids[0]!, 'missing']);
    expect(out.size).toBe(520);

    const first = out.get('note-0')!;
    expect(first.note.id).toBe('note-0');
    expect(first.tags.map((t) => t.label)).toEqual(['tag-0']);
    expect(first.links.map((l) => l.id)).toEqual(['pn-0']);
    expect(first.pages.map((p) => p.id)).toEqual(['page-0']);
    const last = out.get('note-519')!;
    expect(last.tags.map((t) => t.label)).toEqual(['tag-1']); // 519 % 7
    expect(last.pages.map((p) => p.id)).toEqual(['page-0']); // 519 % 3
    expect(out.get('note-3')!.pages[0]!.date).toBe('2026-02-01');
    // Absent note ids never produce bundles — same fail-closed contract as
    // the remote path.
    expect(out.has('missing')).toBe(false);

    // 5 batched requests total (notes/tags/page getMany + page_notes/
    // note_tags getAllFromIndexMany) in one transaction — no per-note
    // `get` round-trips.
    expect(counts.get('get')).toBeUndefined();
    expect(counts.get('getMany')).toBe(3);
    expect(counts.get('getAllFromIndexMany')).toBe(2);
  });

  it('returns an empty map for empty input without opening a transaction', async () => {
    const memory = new InMemoryStorage();
    const { storage, counts } = countingStorage(memory);
    expect((await new StorageService(storage).getDetailBatches([])).size).toBe(0);
    expect(counts.size).toBe(0);
  });
});

describe('StorageService empty/inverted IDBKeyRange guards (WW-274)', () => {
  it('short-circuits inverted/empty/non-finite bounds in getPagesByDateRange, getNotesByDateRange, and getEventsByTimeRange without DataError or getAllPages scan', async () => {
    const memory = new InMemoryStorage();
    let getAllCalls = 0;
    let indexRangeCalls = 0;
    const instrumented: IStorage = {
      readonly: (name) => {
        const inner = memory.readonly(name);
        return {
          ...inner,
          getAll: (...args: Parameters<typeof inner.getAll>) => {
            getAllCalls += 1;
            return inner.getAll(...args);
          },
          getAllFromIndex: (...args: Parameters<typeof inner.getAllFromIndex>) => {
            indexRangeCalls += 1;
            return inner.getAllFromIndex(...args);
          },
        };
      },
      readwrite: memory.readwrite.bind(memory),
      transaction: memory.transaction.bind(memory),
      wipe: memory.wipe.bind(memory),
      close: memory.close.bind(memory),
    };
    const localService = new StorageService(instrumented);
    await memory.readwrite('page').put({ id: 'page-1', date: '2026-05-05', createdAt: T0 });

    globalThis.indexedDB = new IDBFactory();
    const idbStorage = new IndexedDBStorage();
    const idbService = new StorageService(idbStorage);
    try {
      await idbService.savePage({ id: 'page-1', date: '2026-05-05', createdAt: T0 });

      for (const svc of [localService, idbService]) {
        await expect(svc.getPagesByDateRange('2026-05-10', '2026-05-01')).resolves.toEqual([]);
        await expect(svc.getNotesByDateRange(200, 100)).resolves.toEqual([]);
        await expect(svc.getNotesByDateRange(100, 100, { endExclusive: true })).resolves.toEqual([]);
        await expect(svc.getNotesByDateRange(Number.NaN, 100)).resolves.toEqual([]);
        await expect(svc.getEventsByTimeRange(200, 100)).resolves.toEqual([]);
        await expect(svc.getEventsByTimeRange(Number.NaN, 100)).resolves.toEqual([]);
      }
      // Must not fall back to full-store getAll() / getAllPages() scans.
      expect(getAllCalls).toBe(0);
      expect(indexRangeCalls).toBe(0);
    } finally {
      await idbService.wipe();
      await idbStorage.close();
      Reflect.deleteProperty(globalThis, 'indexedDB');
    }
  });
});

describe('StorageService.getNoteIdsForJournalDate journal-member fallback (WW-278)', () => {
  it('returns dated type:note journal members without page_notes while excluding non-journal dated notes', async () => {
    const service = new StorageService(new InMemoryStorage());
    const dateKey = '2026-12-15';
    const dayMs = new Date(2026, 11, 15, 10, 30, 0, 0).getTime();

    await service.saveNote(
      makeNote({
        id: 'starter-workout',
        title: 'My Workout',
        type: 'note',
        date: dayMs,
        createdAt: dayMs,
        notebookId: 'notebook/custom',
        notebookIds: ['notebook/journal', 'notebook/custom'],
      }),
    );
    await service.saveNote(
      makeNote({
        id: 'primary-journal-note',
        title: 'Primary Journal Note',
        type: 'note',
        date: dayMs,
        createdAt: dayMs,
        notebookId: 'notebook/journal',
      }),
    );
    await service.saveNote(
      makeNote({
        id: 'open-prep-only',
        title: 'Open Prep Note',
        type: 'note',
        date: dayMs,
        createdAt: dayMs,
        notebookId: 'notebook/open-prep',
        notebookIds: ['notebook/open-prep'],
      }),
    );
    await service.saveNote(
      makeNote({
        id: 'feed-note',
        title: 'Feed Note',
        type: 'note',
        date: dayMs,
        createdAt: dayMs,
        notebookId: 'notebook/crossfit-girls',
        notebookIds: ['notebook/crossfit-girls'],
        seedOrigin: 'seed',
      }),
    );

    const ids = await service.getNoteIdsForJournalDate(dateKey);
    expect(ids.sort()).toEqual(['primary-journal-note', 'starter-workout']);
  });
});

