import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { IDBFactory } from 'fake-indexeddb';
import { openDB } from 'idb';
import { createClient } from '@libsql/client';
import {
  libsqlDatabase,
  fetchSyncOps,
  initSyncTarget,
  applySyncBatch,
  probeSyncTarget,
  type Database,
} from '@bitcobblers/wod-wiki-storage/sql';
import {
  DB_VERSION,
  STORE_DEFS,
  type Attachment,
  type BlockRevision,
  type Note,
} from '@bitcobblers/wod-wiki-storage';
import { IndexedDBStorage, convertSyncSource } from '@bitcobblers/wod-wiki-storage/idb';
import { TursoSyncEngine } from './syncEngine';
import { getSyncActivity, subscribeSyncActivity, type SyncActivitySnapshot } from '../syncActivity';
import { getStorageUpdate, subscribeStorageUpdate, type StorageUpdateSnapshot } from './storageUpdate';
import {
  startBackgroundStorageSync,
  whenStorageReady,
  storage,
  readDataSettings,
  DATA_SETTINGS_KEY,
  resetStorageForTesting,
} from './index';

interface MetaRecord {
  key: string;
  value?: unknown;
}

interface SyncStateRecord {
  key: string;
  value: { rev?: number; seq?: number };
}

const makeNote = (id: string, title: string, createdAt: number, extra: Partial<Note> = {}): Note => ({
  id,
  title,
  createdAt,
  date: createdAt,
  rawContent: '',
  sourceRevision: 1,
  blocks: {},
  ...extra,
});

const sleep = (ms: number): Promise<void> => {
  const { promise, resolve } = Promise.withResolvers<void>();
  setTimeout(resolve, ms);
  return promise;
};

async function outboxCount(idb: IndexedDBStorage): Promise<number> {
  return (await idb.readOutbox(0, Number.MAX_SAFE_INTEGER)).length;
}

async function syncStateEntries(idb: IndexedDBStorage): Promise<SyncStateRecord[]> {
  return (await (await idb.open()).getAll('sync_state')) as SyncStateRecord[];
}

async function cursorRev(idb: IndexedDBStorage): Promise<number> {
  const entry = (await syncStateEntries(idb)).find(row => row.key.startsWith('cursor:'));
  return entry?.value.rev ?? 0;
}

function buildV24Database(): Promise<void> {
  const { promise, resolve, reject } = Promise.withResolvers<void>();
  const toError = (e: unknown) => (e instanceof Error ? e : new Error(String(e)));
  const request = indexedDB.open('wodwiki-db', 24);
  request.onupgradeneeded = () => {
    const db = request.result;
    db.createObjectStore('notes', { keyPath: 'id' });
    const segments = db.createObjectStore('segments', { keyPath: ['id', 'version'] });
    segments.createIndex('by-note', 'noteId');
    db.createObjectStore('page', { keyPath: 'id' });
    db.createObjectStore('page_notes', { keyPath: 'id' });
    db.createObjectStore('tags', { keyPath: 'id' });
    db.createObjectStore('tag_types', { keyPath: 'id' });
    db.createObjectStore('note_tags', { keyPath: 'id' });
    db.createObjectStore('sessions', { keyPath: 'id' });
    db.createObjectStore('attachments', { keyPath: 'id' });
    db.createObjectStore('events', { keyPath: 'id' });
    db.createObjectStore('field_catalog', { keyPath: 'id' });
    db.createObjectStore('field_sources', { keyPath: 'id' });
    db.createObjectStore('field_values', { keyPath: 'key' });
    db.createObjectStore('field_catalog_meta', { keyPath: 'id' });
    db.createObjectStore('efforts', { keyPath: 'slug' });
    const blockIndex = db.createObjectStore('block_index', { keyPath: 'id' });
    blockIndex.createIndex('by-note', 'noteId');
    db.createObjectStore('block_efforts', { keyPath: 'id' });
    db.createObjectStore('meta', { keyPath: 'key' });
  };
  request.onsuccess = () => {
    const db = request.result;
    const tx = db.transaction(
      ['notes', 'segments', 'sessions', 'block_index', 'block_efforts', 'meta', 'tags', 'tag_types', 'note_tags'],
      'readwrite',
    );
    const fence = '```time\n21 Thrusters @ 95\n```';
    tx.objectStore('notes').put({
      id: 'note-1',
      title: 'Fran',
      createdAt: 1,
      date: 1700000000000,
      segmentIds: ['seg-a', 'seg-b'],
    });
    tx.objectStore('segments').put({
      id: 'seg-a',
      version: 1,
      noteId: 'note-1',
      position: 0,
      dataType: 'wod',
      rawContent: '```time\n21 Thrusters\n```',
      createdAt: 1,
      isHistory: true,
    });
    tx.objectStore('segments').put({
      id: 'seg-a',
      version: 2,
      noteId: 'note-1',
      position: 0,
      dataType: 'wod',
      rawContent: fence,
      sourceContent: `${fence}\n`,
      createdAt: 2,
    });
    tx.objectStore('segments').put({
      id: 'seg-b',
      version: 1,
      noteId: 'note-1',
      position: 1,
      dataType: 'markdown',
      rawContent: '## Notes',
      sourceContent: '## Notes\n',
      createdAt: 1,
    });
    tx.objectStore('sessions').put({
      id: 's1',
      noteId: 'note-1',
      segmentId: 'seg-a',
      segmentVersion: 2,
      startTime: 1,
      endTime: 2,
      duration: 1,
      completed: true,
      createdAt: 2,
    });
    tx.objectStore('block_index').put({
      id: 'note-1:seg-a:2',
      noteId: 'note-1',
      segmentId: 'seg-a',
      segmentVersion: 2,
      position: 0,
      dataType: 'wod',
      rawContent: fence,
      noteTitle: 'Fran',
      createdAt: 2,
    });
    tx.objectStore('block_efforts').put({
      id: 'note-1:seg-a:thruster',
      noteId: 'note-1',
      blockId: 'seg-a',
      blockContentId: 'bc-1',
      effortSlug: 'thruster',
      createdAt: 2,
    });
    tx.objectStore('meta').put({ key: 'seed:core', value: { schema: 7, version: 41 } });
    tx.objectStore('tags').put({ id: 'tag-1', label: 'couplet', createdAt: 1 });
    tx.objectStore('tag_types').put({ id: 'type-1', name: 'format', label: 'Format', createdAt: 1 });
    tx.objectStore('note_tags').put({ id: 'nt-1', noteId: 'note-1', tagId: 'tag-1' });
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => reject(toError(tx.error));
  };
  request.onerror = () => reject(toError(request.error));
  return promise;
}

describe('TursoSyncEngine', () => {
  let dir: string;
  let opened: IndexedDBStorage[];
  let engines: TursoSyncEngine[];
  let cleanups: Array<() => void>;

  const urlFor = (name: string): string => `file:${join(dir, name)}`;
  const connectFor = (url: string) => (): Database => libsqlDatabase(createClient({ url }));

  async function remoteOpCount(url: string, needle: string): Promise<number> {
    const db = connectFor(url)();
    try {
      const rows = await db.query(
        `SELECT COUNT(*) AS "c" FROM "_wodwiki_sync_ops" WHERE "data" LIKE ?`,
        [`%${needle}%`],
      );
      return Number((rows[0] as { c: number }).c);
    } finally {
      await db.close();
    }
  }

  async function remoteTableCount(url: string, table: string): Promise<number> {
    const db = connectFor(url)();
    try {
      const exists = await db.query(
        `SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?`,
        [table],
      );
      if (!exists[0]) return 0;
      const rows = await db.query(`SELECT COUNT(*) AS "c" FROM "${table}"`);
      return Number((rows[0] as { c: number }).c);
    } finally {
      await db.close();
    }
  }

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'wodwiki-sync-'));
    opened = [];
    engines = [];
    cleanups = [];
    localStorage.clear();
    globalThis.indexedDB = new IDBFactory();
  });

  afterEach(async () => {
    for (const fn of cleanups) fn();
    for (const eng of engines) {
      await eng.stop();
    }
    for (const idb of opened) {
      await idb.close();
    }
    resetStorageForTesting();
    await rm(dir, { recursive: true, force: true });
  });

  it('Part 1: migrates a v24 database in place without data loss', async () => {
    const updates: StorageUpdateSnapshot[] = [];
    cleanups.push(subscribeStorageUpdate(() => updates.push(getStorageUpdate())));

    await buildV24Database();
    const storageA = new IndexedDBStorage({
      onUpgradeStart: v =>
        updates.push({ phase: 'updating', message: `migrating ${v}`, fromVersion: v, toVersion: DB_VERSION }),
    });
    opened.push(storageA);

    const migrated = (await storageA.readonly('notes').get('note-1'))!;
    expect(migrated.title).toBe('Fran');
    expect(migrated.rawContent).toBe('```time\n21 Thrusters @ 95\n```\n## Notes\n');
    expect(migrated.sourceRevision).toBe(1);
    expect('segmentIds' in migrated).toBe(false);

    const block = migrated.blocks['seg-a'];
    expect(block).toBeDefined();
    expect(block?.kind).toBe('wod');
    expect(block?.dialect).toBe('time');
    expect(block?.version).toBe(2);
    expect(block?.from).toBe(0);
    expect(block?.to).toBe('```time\n21 Thrusters @ 95\n```'.length);
    expect(Object.keys(migrated.blocks)).toEqual(['seg-a']);

    const revisionV1 = await storageA.readonly('block_revisions').get(['note-1', 'seg-a', 1]);
    expect(revisionV1?.rawContent).toBe('```time\n21 Thrusters\n```');
    expect(await storageA.readonly('block_revisions').get(['note-1', 'seg-a', 2])).toBeDefined();

    const session = (await storageA.readonly('sessions').get('s1'))!;
    expect(session.blockId).toBe('seg-a');
    expect(session.blockVersion).toBe(2);
    expect('segmentId' in session).toBe(false);

    const indexRow = (await storageA.readonly('block_index').get('note-1:seg-a'))!;
    expect(indexRow).toBeDefined();
    expect(indexRow.blockId).toBe('seg-a');
    expect('segmentId' in indexRow).toBe(false);
    expect(indexRow.from).toBe(0);

    expect(await storageA.readonly('block_efforts').get('note-1:seg-a:thruster')).toEqual({
      id: 'note-1:seg-a:thruster',
      noteId: 'note-1',
      blockId: 'seg-a',
      blockContentId: 'bc-1',
      effortSlug: 'thruster',
      createdAt: 2,
    });
    expect(((await storageA.readonly('meta').get('seed:core')) as MetaRecord | undefined)?.value).toEqual({
      schema: 7,
      version: 41,
    });
    expect(await storageA.readonly('note_tags').get('nt-1')).toBeDefined();

    const migratedDb = await openDB('wodwiki-db', DB_VERSION);
    expect(migratedDb.version).toBe(DB_VERSION);
    expect(migratedDb.objectStoreNames.contains('segments')).toBe(false);
    expect(migratedDb.objectStoreNames.contains('memberships')).toBe(true);
    expect(migratedDb.objectStoreNames.contains('sync_outbox')).toBe(true);
    expect(migratedDb.objectStoreNames.contains('sync_state')).toBe(true);
    expect(await migratedDb.count('block_revisions')).toBe(2);
    expect(await migratedDb.count('sessions')).toBe(1);
    migratedDb.close();

    expect(
      updates.some(u => u.phase === 'updating' && u.fromVersion === 24 && u.toVersion === DB_VERSION),
    ).toBe(true);
  });

  it('Part 2: upgrades an existing v29 database silently on subsequent ordinary boots', async () => {
    const updates: StorageUpdateSnapshot[] = [];
    cleanups.push(subscribeStorageUpdate(() => updates.push(getStorageUpdate())));

    await (() => {
      const { promise, resolve, reject } = Promise.withResolvers<void>();
      const request = indexedDB.open('wodwiki-db', 29);
      request.onupgradeneeded = () => {
        const db = request.result;
        for (const def of STORE_DEFS) {
          db.createObjectStore(def.name, {
            keyPath: def.keyPath.length === 1 ? def.keyPath[0] : def.keyPath,
          });
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction(['notes'], 'readwrite');
        tx.objectStore('notes').put(makeNote('n29', 'Existing', 1));
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error ?? new Error('seed v29 failed'));
      };
      request.onerror = () => reject(request.error ?? new Error('open v29 failed'));
      return promise;
    })();

    localStorage.removeItem(DATA_SETTINGS_KEY);
    resetStorageForTesting();
    await whenStorageReady();

    expect(updates.some(u => u.phase === 'checking' && u.message.includes('v29'))).toBe(true);
    expect(
      updates.some(u => u.phase === 'updating' && u.fromVersion === 29 && u.toVersion === DB_VERSION),
    ).toBe(true);
    expect(getStorageUpdate().phase).toBe('idle');

    const db29 = await openDB('wodwiki-db', DB_VERSION);
    expect(db29.version).toBe(DB_VERSION);
    expect(db29.objectStoreNames.contains('sync_outbox')).toBe(true);
    expect(db29.objectStoreNames.contains('sync_state')).toBe(true);
    expect((await db29.get('notes', 'n29'))?.title).toBe('Existing');
    db29.close();

    const checkingAfterUpgrade = updates.filter(u => u.phase === 'checking').length;
    resetStorageForTesting();
    await whenStorageReady();
    expect(updates.filter(u => u.phase === 'checking').length).toBe(checkingAfterUpgrade);
    expect(getStorageUpdate().phase).toBe('idle');
  });

  it('Parts 3 & 4: handles offline save/retry, aborted tx, idempotency, and two-browser propagation', async () => {
    const activity: SyncActivitySnapshot[] = [];
    cleanups.push(subscribeSyncActivity(() => activity.push(getSyncActivity())));

    const factoryA = new IDBFactory();
    globalThis.indexedDB = factoryA;
    await buildV24Database();
    const storageA = new IndexedDBStorage();
    opened.push(storageA);
    const migrated = (await storageA.readonly('notes').get('note-1'))!;

    const urlA = urlFor('backup-a.db');
    let failTransactions = 0;
    const flakyConnectA = (): Database => {
      const db = connectFor(urlA)();
      return {
        ...db,
        transaction: (fn: Parameters<Database['transaction']>[0]) => {
          if (failTransactions > 0) {
            failTransactions -= 1;
            return Promise.reject(new Error('network unreachable (simulated offline)'));
          }
          return db.transaction(fn);
        },
      } as Database;
    };

    const engineA = new TursoSyncEngine(storageA, { url: urlA, authToken: 'check-token' }, flakyConnectA);
    engines.push(engineA);
    await engineA.syncNow();
    expect(await outboxCount(storageA)).toBe(0);
    expect(await cursorRev(storageA)).toBeGreaterThan(0);
    expect(await remoteOpCount(urlA, 'note-1')).toBeGreaterThan(0);

    const bytes = new Uint8Array([0, 1, 250, 255]);
    await storageA.transaction(['notes'], 'readwrite', async tx => {
      await tx.readwrite('notes').put(makeNote('note-2', 'Grace', 3, { seedOrigin: 'user' }));
    });
    const att: Attachment = {
      id: 'att-1',
      noteId: 'note-1',
      mimeType: 'application/octet-stream',
      label: 'GPS',
      data: bytes.buffer,
      timeSpan: { start: 0, end: 1000 },
      createdAt: 4,
    };
    await storageA.transaction(['attachments'], 'readwrite', async tx => {
      await tx.readwrite('attachments').put(att);
    });
    expect(await outboxCount(storageA)).toBe(2);

    await expect(
      storageA.transaction(['meta'], 'readwrite', async tx => {
        await tx.readwrite('meta').put({ key: 'aborted', value: true });
        throw new Error('deliberate abort');
      }),
    ).rejects.toThrow(/deliberate abort/);
    expect(await storageA.readonly('meta').get('aborted')).toBeUndefined();
    expect(await outboxCount(storageA)).toBe(2);

    failTransactions = 1;
    await engineA.syncNow();
    expect(getSyncActivity().error ?? '').toMatch(/network unreachable/);
    expect(await outboxCount(storageA)).toBe(2);
    const watermarkEntry = (await syncStateEntries(storageA)).find(row => row.key.startsWith('watermark:'));
    expect(watermarkEntry?.value.seq ?? 0).toBe(0);
    expect(await remoteOpCount(urlA, 'note-2')).toBe(0);

    await storageA.transaction(['notes'], 'readwrite', async tx => {
      await tx.readwrite('notes').put(makeNote('note-3', 'Annie', 5, { seedOrigin: 'user' }));
    });
    await engineA.syncNow();
    expect(await remoteOpCount(urlA, 'note-2')).toBe(1);
    expect(await remoteOpCount(urlA, 'note-3')).toBe(1);
    expect(await outboxCount(storageA)).toBe(0);

    const note2Ops = await remoteOpCount(urlA, 'note-2');
    await engineA.syncNow();
    expect(await remoteOpCount(urlA, 'note-2')).toBe(note2Ops);

    // Part 4: second browser syncs and pulls tombstones
    const factoryB = new IDBFactory();
    globalThis.indexedDB = factoryB;
    const storageB = new IndexedDBStorage();
    opened.push(storageB);
    const engineB = new TursoSyncEngine(storageB, { url: urlA, authToken: 'check-token' }, connectFor(urlA));
    engines.push(engineB);
    const resultsBefore = activity.length;
    await engineB.syncNow();

    const restored = (await storageB.readonly('notes').get('note-1'))!;
    expect(restored.rawContent).toBe(migrated.rawContent);
    expect(restored.blocks['seg-a']?.kind).toBe('wod');
    expect((await storageB.readonly('block_revisions').get(['note-1', 'seg-a', 1]))?.rawContent).toBe(
      '```time\n21 Thrusters\n```',
    );
    expect((await storageB.readonly('notes').get('note-2'))?.seedOrigin).toBe('user');
    const restoredBytes = new Uint8Array((await storageB.readonly('attachments').get('att-1'))!.data as ArrayBuffer);
    expect([...restoredBytes]).toEqual([...bytes]);
    expect(await storageB.readonly('meta').get('seed:core')).toBeUndefined();

    const resultReports = activity
      .slice(resultsBefore)
      .map(s => s.result)
      .filter(r => r !== null);
    expect(resultReports.some(r => r!.added + r!.updated >= 2)).toBe(true);
    expect(resultReports.every(r => r!.source === 'turso backup')).toBe(true);
    expect(await outboxCount(storageB)).toBe(0);

    globalThis.indexedDB = factoryA;
    await storageA.transaction(['notes'], 'readwrite', async tx => {
      await tx.readwrite('notes').delete('note-3');
    });
    await storageA.readwrite('tags').clear();
    await engineA.syncNow();

    globalThis.indexedDB = factoryB;
    await engineB.syncNow();
    expect(await storageB.readonly('notes').get('note-3')).toBeUndefined();
    expect(await storageB.readonly('tags').count()).toBe(0);
    expect(await storageB.readonly('notes').get('note-2')).toBeDefined();

    globalThis.indexedDB = factoryA;
    await storageA.wipe();
    await engineA.syncNow();

    globalThis.indexedDB = factoryB;
    await engineB.syncNow();
    expect(await storageB.readonly('notes').count()).toBe(0);
    expect(await storageB.readonly('meta').count()).toBe(0);
  });

  it('Part 5: pulls >500-op revision groups whole without dropping successor groups', async () => {
    const urlBig = urlFor('backup-big.db');
    {
      const db = connectFor(urlBig)();
      await initSyncTarget(db, DB_VERSION);
      const bigOps: Array<{ op: 'put'; store: 'notes'; key: string; value: Note }> = [];
      for (let i = 0; i < 600; i += 1) {
        bigOps.push({ op: 'put', store: 'notes', key: `bulk-${i}`, value: makeNote(`bulk-${i}`, `Bulk ${i}`, 100 + i) });
      }
      await applySyncBatch(db, [{ id: 'big-1', at: 1, ops: bigOps }], { expectSchema: DB_VERSION });
      await applySyncBatch(
        db,
        [{ id: 'after-1', at: 2, ops: [{ op: 'put', store: 'notes', key: 'after-group', value: makeNote('after-group', 'After', 999) }] }],
        { expectSchema: DB_VERSION },
      );
      await db.close();
    }

    const storageC = new IndexedDBStorage();
    opened.push(storageC);
    const engineC = new TursoSyncEngine(storageC, { url: urlBig, authToken: 'check-token' }, connectFor(urlBig));
    engines.push(engineC);
    await engineC.syncNow();

    for (let i = 0; i < 600; i += 1) {
      expect(await storageC.readonly('notes').get(`bulk-${i}`)).toBeDefined();
    }
    expect(await storageC.readonly('notes').get('after-group')).toBeDefined();
    const opsNow = await fetchSyncOps(connectFor(urlBig)(), 0, 500);
    expect(opsNow.length).toBeGreaterThanOrEqual(600);
  });

  it('Parts 6 & 7: overlays dirty local edits over concurrent pulls and keeps conflicting immutable revisions', async () => {
    const urlD = urlFor('backup-d.db');
    const factoryD = new IDBFactory();
    globalThis.indexedDB = factoryD;
    const storageD = new IndexedDBStorage();
    opened.push(storageD);

    let failD = 0;
    const flakyConnectD = (): Database => {
      const db = connectFor(urlD)();
      return {
        ...db,
        transaction: (fn: Parameters<Database['transaction']>[0]) => {
          if (failD > 0) {
            failD -= 1;
            return Promise.reject(new Error('offline during pull (simulated)'));
          }
          return db.transaction(fn);
        },
      } as Database;
    };

    const engineD = new TursoSyncEngine(storageD, { url: urlD, authToken: 'check-token' }, flakyConnectD);
    engines.push(engineD);
    await engineD.syncNow();

    await storageD.transaction(['notes'], 'readwrite', async tx => {
      await tx.readwrite('notes').put(makeNote('race', 'local edit', 10, { seedOrigin: 'user' }));
    });
    {
      const db = connectFor(urlD)();
      await applySyncBatch(
        db,
        [{ id: 'remote-r1', at: 3, ops: [{ op: 'put', store: 'notes', key: 'race', value: makeNote('race', 'remote write', 11) }] }],
        { expectSchema: DB_VERSION },
      );
      await db.close();
    }
    failD = 1;
    await engineD.syncNow();
    expect(getSyncActivity().error ?? '').toMatch(/offline during pull/);
    expect((await storageD.readonly('notes').get('race'))?.title).toBe('local edit');
    await engineD.syncNow();
    expect(await remoteOpCount(urlD, 'local edit')).toBe(1);

    const factoryE = new IDBFactory();
    globalThis.indexedDB = factoryE;
    const storageE = new IndexedDBStorage();
    opened.push(storageE);
    const engineE = new TursoSyncEngine(storageE, { url: urlD, authToken: 'check-token' }, connectFor(urlD));
    engines.push(engineE);
    await engineE.syncNow();
    expect((await storageE.readonly('notes').get('race'))?.title).toBe('local edit');

    // Part 7: immutable block-revision conflict copies instead of overwriting; stale note refused
    globalThis.indexedDB = factoryD;
    const histFence = '```time\n21 Thrusters @ 95\n```';
    const histBlock = {
      id: 'b',
      kind: 'wod' as const,
      version: 1,
      sourceRevision: 1,
      from: 0,
      to: histFence.length,
      dialect: 'time' as const,
    };
    await storageD.transaction(['block_revisions', 'notes'], 'readwrite', async tx => {
      await tx.readwrite('block_revisions').put({
        noteId: 'hist',
        blockId: 'b',
        version: 1,
        kind: 'wod',
        rawContent: histFence,
        savedAt: 5,
        dialect: 'time',
      } satisfies BlockRevision);
      await tx.readwrite('notes').put({
        ...makeNote('hist', 'History', 12),
        rawContent: histFence,
        blocks: { b: histBlock },
      } satisfies Note);
    });
    await storageD.transaction(['notes'], 'readwrite', async tx => {
      await tx.readwrite('notes').put({
        ...makeNote('hist', 'History v2', 13),
        rawContent: histFence,
        sourceRevision: 2,
        blocks: { b: { ...histBlock, sourceRevision: 2 } },
      } satisfies Note);
    });
    {
      const db = connectFor(urlD)();
      await applySyncBatch(
        db,
        [
          {
            id: 'remote-r2',
            at: 4,
            ops: [
              {
                op: 'put',
                store: 'block_revisions',
                key: ['hist', 'b', 1],
                value: {
                  noteId: 'hist',
                  blockId: 'b',
                  version: 1,
                  kind: 'wod',
                  rawContent: '```time\n21 Thrusters @ 65\n```',
                  savedAt: 6,
                  dialect: 'time',
                } satisfies BlockRevision,
              },
              {
                op: 'put',
                store: 'notes',
                key: 'hist',
                value: {
                  ...makeNote('hist', 'Stale Remote', 14),
                  rawContent: 'stale remote content',
                  sourceRevision: 1,
                } satisfies Note,
              },
            ],
          },
        ],
        { expectSchema: DB_VERSION },
      );
      await db.close();
    }
    await engineD.syncNow();

    const keptV1 = (await storageD.readonly('block_revisions').get(['hist', 'b', 1]))!;
    const copiedV2 = (await storageD.readonly('block_revisions').get(['hist', 'b', 2]))!;
    expect(keptV1.rawContent).toBe(histFence);
    expect(copiedV2.rawContent).toBe('```time\n21 Thrusters @ 65\n```');
    expect((await storageD.readonly('notes').get('hist'))?.rawContent).toBe(histFence);
    expect((await storageD.readonly('notes').get('hist'))?.sourceRevision).toBe(2);
  });

  it('Part 8: restores current remote rows onto a migrated v24 local DB while preserving unsent local edits', async () => {
    const urlF = urlFor('backup-f.db');
    const storageX = new IndexedDBStorage();
    opened.push(storageX);
    const engineX = new TursoSyncEngine(storageX, { url: urlF, authToken: 'check-token' }, connectFor(urlF));
    engines.push(engineX);
    await storageX.transaction(['notes'], 'readwrite', async tx => {
      await tx.readwrite('notes').put(makeNote('rx', 'Remote Current', 20));
    });
    await engineX.syncNow();

    globalThis.indexedDB = new IDBFactory();
    await buildV24Database();
    const storageF = new IndexedDBStorage();
    opened.push(storageF);
    await storageF.open();
    await storageF.transaction(['notes'], 'readwrite', async tx => {
      const existing = (await tx.readonly('notes').get('note-1'))!;
      const blocks = Object.fromEntries(
        Object.entries(existing.blocks).map(([id, b]) => [id, { ...b, sourceRevision: 2 }]),
      );
      await tx.readwrite('notes').put({
        ...existing,
        blocks,
        sourceRevision: 2,
        title: 'Fran (unsent local edit)',
      });
    });

    const engineF = new TursoSyncEngine(storageF, { url: urlF, authToken: 'check-token' }, connectFor(urlF));
    engines.push(engineF);
    await engineF.syncNow();

    expect((await storageF.readonly('notes').get('rx'))?.title).toBe('Remote Current');
    const localNote = (await storageF.readonly('notes').get('note-1'))!;
    expect(localNote.title).toBe('Fran (unsent local edit)');
    expect(localNote.sourceRevision).toBe(2);
    expect(await remoteOpCount(urlF, 'unsent local edit')).toBe(1);
  });

  it('Part 9: refuses older/legacy remote targets during ordinary sync and supports explicit read-only conversion', async () => {
    const updates: StorageUpdateSnapshot[] = [];
    cleanups.push(subscribeStorageUpdate(() => updates.push(getStorageUpdate())));

    const urlG = urlFor('backup-g.db');
    {
      const db = connectFor(urlG)();
      await initSyncTarget(db, 24);
      const eraOps: [string, number, unknown][] = [
        [
          'op-n1',
          0,
          {
            op: 'put',
            store: 'notes',
            key: 'note-1',
            value: { id: 'note-1', title: 'Fran', createdAt: 1, date: 1, segmentIds: ['seg-a'] },
          },
        ],
        [
          'op-s1',
          1,
          {
            op: 'put',
            store: 'segments',
            key: ['seg-a', 1],
            value: {
              id: 'seg-a',
              version: 1,
              noteId: 'note-1',
              position: 0,
              dataType: 'wod',
              rawContent: '```time\n21 Thrusters\n```',
              createdAt: 1,
              isHistory: true,
            },
          },
        ],
        [
          'op-s2',
          2,
          {
            op: 'put',
            store: 'segments',
            key: ['seg-a', 2],
            value: {
              id: 'seg-a',
              version: 2,
              noteId: 'note-1',
              position: 0,
              dataType: 'wod',
              rawContent: '```time\n21 Thrusters @ 95\n```',
              sourceContent: '```time\n21 Thrusters @ 95\n```\n',
              createdAt: 2,
            },
          },
        ],
      ];
      for (const [opId, idx, mutation] of eraOps) {
        await db.exec(
          `INSERT INTO "_wodwiki_sync_ops" ("op_id", "rev", "idx", "at", "data") VALUES (?, 1, ?, 1, ?)`,
          [opId, idx, JSON.stringify(mutation)],
        );
      }
      await db.exec(`UPDATE "_wodwiki_sync_state" SET "value" = ? WHERE "key" = 'meta'`, [
        JSON.stringify({ schema: 24, rev: 1 }),
      ]);
      await db.close();
    }

    await buildV24Database();
    const storageG = new IndexedDBStorage();
    opened.push(storageG);
    await storageG.open();

    const engineG = new TursoSyncEngine(storageG, { url: urlG, authToken: 'check-token' }, connectFor(urlG));
    engines.push(engineG);
    await engineG.syncNow();

    const probed = await probeSyncTarget(connectFor(urlG)());
    expect(probed !== 'empty' && probed.kind === 'current' && probed.schemaVersion).toBe(24);
    expect(getSyncActivity().error ?? '').toMatch(/explicit CLI migration/);
    expect(await remoteTableCount(urlG, '_wodwiki_sync_ops_archive')).toBe(0);

    const convertedUrl = urlFor('backup-g-converted.db');
    {
      const source = connectFor(urlG)();
      const target = connectFor(convertedUrl)();
      try {
        const ops = await convertSyncSource(source, 24, false);
        await initSyncTarget(target, DB_VERSION);
        await applySyncBatch(target, [{ id: 'converted-v24', at: 1, ops }], { expectSchema: DB_VERSION });
        const unchanged = await probeSyncTarget(source);
        expect(unchanged !== 'empty' && unchanged.kind === 'current' && unchanged.rev).toBe(1);
      } finally {
        await source.close();
        await target.close();
      }
    }

    globalThis.indexedDB = new IDBFactory();
    const storageH = new IndexedDBStorage();
    opened.push(storageH);
    const engineH = new TursoSyncEngine(
      storageH,
      { url: convertedUrl, authToken: 'check-token' },
      connectFor(convertedUrl),
    );
    engines.push(engineH);
    await engineH.syncNow();
    expect((await storageH.readonly('notes').get('note-1'))?.rawContent).toBe(
      '```time\n21 Thrusters @ 95\n```\n',
    );

    const urlL = urlFor('backup-legacy.db');
    {
      const db = connectFor(urlL)();
      await db.exec(`CREATE TABLE "_wodwiki_schema" ("key" TEXT PRIMARY KEY, "value" TEXT NOT NULL)`);
      await db.exec(`INSERT INTO "_wodwiki_schema" ("key", "value") VALUES ('schema', '{"version":24}')`);
      await db.exec(`CREATE TABLE "notes" ("k0" TEXT PRIMARY KEY, "data" TEXT NOT NULL)`);
      await db.exec(`INSERT INTO "notes" ("k0", "data") VALUES ('note-1', ?)`, [
        JSON.stringify({ id: 'note-1', title: 'Fran', createdAt: 1, date: 1, segmentIds: ['seg-a'] }),
      ]);
      await db.exec(
        `CREATE TABLE "segments" ("k0" TEXT NOT NULL, "k1" INTEGER NOT NULL, "data" TEXT NOT NULL, PRIMARY KEY ("k0", "k1"))`,
      );
      await db.exec(`INSERT INTO "segments" ("k0", "k1", "data") VALUES ('seg-a', 2, ?)`, [
        JSON.stringify({
          id: 'seg-a',
          version: 2,
          noteId: 'note-1',
          position: 0,
          dataType: 'wod',
          rawContent: '```time\n21 Thrusters @ 95\n```',
          sourceContent: '```time\n21 Thrusters @ 95\n```\n',
          createdAt: 2,
        }),
      ]);
      await db.close();
    }

    globalThis.indexedDB = new IDBFactory();
    const storageL = new IndexedDBStorage();
    opened.push(storageL);
    const engineL = new TursoSyncEngine(storageL, { url: urlL, authToken: 'check-token' }, connectFor(urlL));
    engines.push(engineL);
    await engineL.syncNow();
    expect(getSyncActivity().error ?? '').toMatch(/explicit CLI migration/);
    expect(await storageL.readonly('notes').get('note-1')).toBeUndefined();

    const source = connectFor(urlL)();
    try {
      const ops = await convertSyncSource(source, 24, true);
      await storageL.applySyncMutations(ops, null);
      await storageL.validateSyncState();
      const legacyConverted = (await storageL.readonly('notes').get('note-1'))!;
      expect(legacyConverted.rawContent).toBe('```time\n21 Thrusters @ 95\n```\n');
      expect(legacyConverted.blocks['seg-a']?.dialect).toBe('time');
      expect(await storageL.readonly('block_revisions').get(['note-1', 'seg-a', 2])).toBeDefined();
      const unchanged = await probeSyncTarget(source);
      expect(unchanged !== 'empty' && unchanged.kind).toBe('legacy');
    } finally {
      await source.close();
    }
  });

  it('Parts 10, 11 & 12: refuses newer remote, foreign tables, and pre-v20 local DBs safely', async () => {
    const activity: SyncActivitySnapshot[] = [];
    cleanups.push(subscribeSyncActivity(() => activity.push(getSyncActivity())));

    // Part 10: newer remote
    const urlN = urlFor('backup-newer.db');
    {
      const db = connectFor(urlN)();
      await initSyncTarget(db, DB_VERSION + 1);
      await db.close();
    }
    const storageN = new IndexedDBStorage();
    opened.push(storageN);
    const engineN = new TursoSyncEngine(storageN, { url: urlN, authToken: 'check-token' }, connectFor(urlN));
    engines.push(engineN);
    await engineN.syncNow();
    expect(getSyncActivity().error ?? '').toMatch(/newer than this app supports/);
    expect(getStorageUpdate().phase).toBe('error');

    const errorsBefore = activity.filter(s => s.error).length;
    await engineN.syncNow();
    expect(activity.filter(s => s.error).length).toBe(errorsBefore);

    await storageN.transaction(['meta'], 'readwrite', async tx => {
      await tx.readwrite('meta').put({ key: 'still-local', value: 7 });
    });
    expect(((await storageN.readonly('meta').get('still-local')) as MetaRecord | undefined)?.value).toBe(7);

    // Part 11: unknown target
    const urlU = urlFor('backup-unknown.db');
    {
      const db = connectFor(urlU)();
      await db.exec(`CREATE TABLE "someone_else" ("id" TEXT PRIMARY KEY)`);
      await db.close();
    }
    globalThis.indexedDB = new IDBFactory();
    const storageU = new IndexedDBStorage();
    opened.push(storageU);
    const engineU = new TursoSyncEngine(storageU, { url: urlU, authToken: 'check-token' }, connectFor(urlU));
    engines.push(engineU);
    await engineU.syncNow();
    expect(getSyncActivity().error ?? '').toMatch(/unrelated tables/);
    expect(await remoteTableCount(urlU, '_wodwiki_sync_ops')).toBe(0);

    // Part 12: pre-v20 local DB
    globalThis.indexedDB = new IDBFactory();
    await (() => {
      const { promise, resolve, reject } = Promise.withResolvers<void>();
      const request = indexedDB.open('wodwiki-db', 19);
      request.onupgradeneeded = () => {
        request.result.createObjectStore('ancient', { keyPath: 'id' });
      };
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction(['ancient'], 'readwrite');
        tx.objectStore('ancient').put({ id: 'keep-me' });
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error ?? new Error('seed v19 failed'));
      };
      request.onerror = () => reject(request.error ?? new Error('open v19 failed'));
      return promise;
    })();
    const storageP = new IndexedDBStorage();
    opened.push(storageP);
    await expect(storageP.open()).rejects.toThrow(/predates the supported migration chain/);

    const ancient = await (() => {
      const { promise, resolve, reject } = Promise.withResolvers<{ store: boolean; row: unknown }>();
      const request = indexedDB.open('wodwiki-db', 19);
      request.onsuccess = () => {
        const db = request.result;
        const hasStore = db.objectStoreNames.contains('ancient');
        if (!hasStore) {
          db.close();
          resolve({ store: false, row: undefined });
          return;
        }
        const tx = db.transaction(['ancient'], 'readonly');
        const get = tx.objectStore('ancient').get('keep-me');
        tx.oncomplete = () => {
          db.close();
          resolve({ store: true, row: get.result });
        };
        tx.onerror = () => reject(tx.error ?? new Error('read v19 failed'));
      };
      request.onerror = () => reject(request.error ?? new Error('reopen v19 failed'));
      return promise;
    })();
    expect(ancient.store).toBe(true);
    expect(ancient.row).toEqual({ id: 'keep-me' });
  });

  it('Part 13: tracks per-target cursors and bootstraps preexisting rows onto a new target', async () => {
    const urlS1 = urlFor('backup-s1.db');
    const urlS2 = urlFor('backup-s2.db');
    const storageS = new IndexedDBStorage();
    opened.push(storageS);

    await (await storageS.open()).put('notes', makeNote('mine', 'Local Only', 30, { seedOrigin: 'user' }));
    const engineS1 = new TursoSyncEngine(storageS, { url: urlS1, authToken: 'check-token' }, connectFor(urlS1));
    engines.push(engineS1);
    await engineS1.syncNow();
    expect(await remoteOpCount(urlS1, 'mine')).toBeGreaterThan(0);

    await (await storageS.open()).put('notes', makeNote('only-b', 'Second Row', 31));
    const engineS2 = new TursoSyncEngine(storageS, { url: urlS2, authToken: 'check-token' }, connectFor(urlS2));
    engines.push(engineS2);
    await engineS2.syncNow();
    expect(await remoteOpCount(urlS2, 'mine')).toBeGreaterThan(0);
    expect(await remoteOpCount(urlS2, 'only-b')).toBeGreaterThan(0);

    const targetKeys = (await syncStateEntries(storageS)).map(row => row.key);
    expect(targetKeys.some(k => k.startsWith('cursor:'))).toBe(true);
    const cursorKeys = new Set(targetKeys.filter(k => k.startsWith('cursor:')));
    expect(cursorKeys.size).toBeGreaterThanOrEqual(2);

    const engineS3 = new TursoSyncEngine(storageS, { url: urlS1, authToken: 'check-token' }, connectFor(urlS1));
    engines.push(engineS3);
    await engineS3.syncNow();
    expect(await storageS.readonly('notes').get('only-b')).toBeDefined();
    expect(await remoteOpCount(urlS1, 'only-b')).toBe(0);
  });

  it('Part 14: debounces post-commit uploads via start() and cleans up listeners on stop()', async () => {
    const urlT = urlFor('backup-t.db');
    const storageT = new IndexedDBStorage();
    opened.push(storageT);
    const engineT = new TursoSyncEngine(storageT, { url: urlT, authToken: 'check-token' }, connectFor(urlT));
    engines.push(engineT);

    const stopT = engineT.start();
    await engineT.syncNow();
    await storageT.transaction(['notes'], 'readwrite', async tx => {
      await tx.readwrite('notes').put(makeNote('live', 'Debounced Upload', 40));
    });
    await sleep(1300);
    expect(await remoteOpCount(urlT, 'live')).toBeGreaterThan(0);

    stopT();
    await sleep(100);
    await storageT.transaction(['notes'], 'readwrite', async tx => {
      await tx.readwrite('notes').put(makeNote('after-stop', 'Must Not Ship', 41));
    });
    await sleep(1300);
    expect(await remoteOpCount(urlT, 'after-stop')).toBe(0);
  });

  it('Part 15: keeps local reads/writes usable when backup config JSON is invalid and starts idempotently', async () => {
    localStorage.setItem(DATA_SETTINGS_KEY, '{broken json');
    expect(readDataSettings().state).toBe('invalid');
    resetStorageForTesting();
    await whenStorageReady();
    expect(getStorageUpdate().phase).toBe('idle');

    const cleanup1 = startBackgroundStorageSync();
    const cleanup2 = startBackgroundStorageSync();
    cleanups.push(cleanup1);
    expect(cleanup1).toBe(cleanup2);
    expect(getStorageUpdate().phase).toBe('error');
    expect(getStorageUpdate().message).toMatch(/invalid/i);
    expect(getSyncActivity().error ?? '').toMatch(/invalid/i);

    await storage.readwrite('meta').put({ key: 'local-still-works', value: 1 });
    expect(((await storage.readonly('meta').get('local-still-works')) as MetaRecord | undefined)?.value).toBe(1);
    cleanup1();
  });
});
