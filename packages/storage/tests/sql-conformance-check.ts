#!/usr/bin/env bun
/**
 * Standalone Bun-executed SqlStorage conformance suite covering SQLite,
 * PostgreSQL (via native Bun.SQL), and remote libSQL/Turso.
 *
 * Default: local SQLite in a temporary directory — close/reopen proves
 * persistence across restarts.
 * Explicit DB_DRIVER (postgres/turso/...) requires WOD_CHECK_ALLOW_REMOTE=1:
 * the check writes and WIPES data, so point it at a fresh disposable DB only.
 *
 * Run: bun packages/storage/tests/sql-conformance-check.ts
 */

import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { reconcileNoteBlocks } from '@bitcobblers/wod-wiki-core';
import { openDatabase } from '../src/sql/node';
import {
  BrowserTursoStorage,
  SqlStorage,
  StorageError,
  type Database,
} from '../src/sql';
import { DOMAIN_PROJECTION_VERSION } from '../src/domain';
import type {
  BlockIndexRow,
  BlockRevision,
  EventRecord,
  Note,
} from '../src/entities';

const driver = process.env.DB_DRIVER;
if (driver && process.env.WOD_CHECK_ALLOW_REMOTE !== '1') {
  console.error(
    `sql-conformance-check: DB_DRIVER=${driver} selects an external database. `
      + 'This check writes and WIPES data. Point DB_DRIVER/DATABASE_URL at a fresh disposable database, '
      + 'then re-run with WOD_CHECK_ALLOW_REMOTE=1.',
  );
  process.exit(1);
}

function makeNote(id: string, date?: number, overrides: Partial<Note> = {}): Note {
  return {
    id,
    title: `Note ${id}`,
    rawContent: '',
    sourceRevision: 1,
    blocks: {},
    ...(date === undefined ? {} : { date }),
    createdAt: date ?? 1000,
    ...overrides,
  };
}

function makeWorkoutNote(
  id: string,
  body = '10 Pushups',
  version = 1,
  sourceRevision = version,
  prefix = '',
): { note: Note; revision: BlockRevision; index: BlockIndexRow } {
  const slice = `\`\`\`time\n${body}\n\`\`\``;
  const rawContent = prefix + slice;
  const block = {
    id: 'b',
    kind: 'wod' as const,
    version,
    sourceRevision,
    from: prefix.length,
    to: rawContent.length,
    dialect: 'time' as const,
  };
  const note: Note = {
    id,
    title: `Workout ${id}`,
    createdAt: 100,
    date: 100,
    rawContent,
    sourceRevision,
    blocks: { b: block },
  };
  const revision: BlockRevision = {
    noteId: id,
    blockId: 'b',
    version,
    kind: 'wod',
    dialect: 'time',
    rawContent: slice,
    savedAt: version,
  };
  const index: BlockIndexRow = {
    id: `${id}:b`,
    noteId: id,
    blockId: 'b',
    blockVersion: version,
    sourceRevision,
    from: block.from,
    to: block.to,
    dataType: 'wod',
    rawContent: slice,
    noteTitle: note.title,
    createdAt: 100,
    blockContentId: 'pushup-content',
  };
  return { note, revision, index };
}

async function assertRejectsStorageCode(
  promise: Promise<unknown>,
  expectedCode: string,
  label: string,
): Promise<void> {
  let caught: unknown;
  try {
    await promise;
  } catch (err) {
    caught = err;
  }
  assert.ok(caught instanceof Error, `${label}: expected rejection`);
  if (caught instanceof StorageError) {
    assert.equal(caught.code, expectedCode, `${label}: expected code ${expectedCode}, got ${caught.code}`);
  } else {
    assert.match(caught.message, new RegExp(expectedCode), `${label}: expected ${expectedCode} in message`);
  }
}

async function checkPostgresCreateBootstrap(baseUrl: string): Promise<void> {
  const ephemeralDbName = `wod_conformance_${process.pid}_${Date.now()}`;
  const targetUrl = new URL(baseUrl);
  targetUrl.pathname = `/${ephemeralDbName}`;
  const adminUrl = new URL(baseUrl);
  adminUrl.pathname = '/postgres';

  const db = await openDatabase(
    { DB_DRIVER: 'postgres', DATABASE_URL: targetUrl.toString() },
    { create: true },
  );
  const storage = new SqlStorage(db);
  try {
    assert.equal(db.dialect, 'postgres');
    await storage.ready();
    const n = makeNote('pg-bootstrap-note', 42);
    await storage.readwrite('notes').put(n);
    assert.deepEqual(await storage.readonly('notes').get('pg-bootstrap-note'), n);
  } finally {
    await storage.close();
    const adminDb = await openDatabase({ DB_DRIVER: 'postgres', DATABASE_URL: adminUrl.toString() });
    try {
      await adminDb.exec(`DROP DATABASE IF EXISTS "${ephemeralDbName}" WITH (FORCE)`);
    } finally {
      await adminDb.close();
    }
  }
}

async function runCrudAndIndexChecks(storage: SqlStorage): Promise<void> {
  const store = storage.readwrite('notes');

  assert.equal(await store.count(), 0);
  assert.equal(await store.get('n1'), undefined);

  const n1 = makeNote('n1', 100);
  await store.put(n1);
  assert.equal(await store.count(), 1);
  assert.deepEqual(await store.get('n1'), n1);

  const n1Updated = makeNote('n1', 150, { title: 'Updated N1' });
  await store.put(n1Updated);
  assert.equal(await store.count(), 1);
  assert.deepEqual(await store.get('n1'), n1Updated);

  const n2 = makeNote('n2', 200);
  const n3 = makeNote('n3', 300);
  await store.putMany([n2, n3]);
  assert.equal(await store.count(), 3);
  assert.deepEqual(await store.getMany(['n1', 'n2', 'non-existent', 'n3']), [n1Updated, n2, undefined, n3]);
  assert.deepEqual((await store.getAll()).map((n) => n.id), ['n1', 'n2', 'n3']);

  await store.delete('n2');
  assert.equal(await store.count(), 2);
  assert.equal(await store.get('n2'), undefined);
  assert.deepEqual((await store.getAll()).map((n) => n.id), ['n1', 'n3']);

  await store.clear();
  assert.equal(await store.count(), 0);
  assert.deepEqual(await store.getAll(), []);

  // Index queries & IDBKeyRange bounds
  const ranged = [
    makeNote('a', 10),
    makeNote('b', 20),
    makeNote('c', 30),
    makeNote('d', 40),
    makeNote('e', 50),
  ];
  await store.putMany(ranged);

  assert.deepEqual((await store.getAllFromIndex('by-date')).map((n) => n.id), ['a', 'b', 'c', 'd', 'e']);
  assert.deepEqual((await store.getAllFromIndex('by-date', 20)).map((n) => n.id), ['b']);
  assert.deepEqual(
    (await store.getAllFromIndex('by-date', IDBKeyRange.bound(20, 40))).map((n) => n.id),
    ['b', 'c', 'd'],
  );
  assert.equal(await store.countFromIndex('by-date', IDBKeyRange.bound(20, 40)), 3);
  assert.deepEqual(
    (await store.getAllFromIndex('by-date', IDBKeyRange.bound(20, 40, true, false))).map((n) => n.id),
    ['c', 'd'],
  );
  assert.deepEqual(
    (await store.getAllFromIndex('by-date', IDBKeyRange.lowerBound(30, true))).map((n) => n.id),
    ['d', 'e'],
  );
  assert.deepEqual(
    (await store.getAllFromIndex('by-date', IDBKeyRange.upperBound(30, false))).map((n) => n.id),
    ['a', 'b', 'c'],
  );

  const multi = await store.getAllFromIndexMany('by-date', [20, 999, 50]);
  assert.equal(multi.length, 3);
  assert.deepEqual(multi[0].map((n) => n.id), ['b']);
  assert.deepEqual(multi[1], []);
  assert.deepEqual(multi[2].map((n) => n.id), ['e']);

  // Byte-order collation check (exercises TEXT COLLATE "C" on PostgreSQL)
  await storage.readwrite('field_catalog').putMany([
    { id: 'f1', path: 'effort.run' },
    { id: 'f2', path: 'effort.row' },
    { id: 'f3', path: 'effort_alt.run' },
  ]);
  const prefixRows = await storage
    .readonly('field_catalog')
    .getAllFromIndex('by-path', IDBKeyRange.bound('effort.', 'effort.~'));
  assert.deepEqual(prefixRows.map((row) => row.id), ['f2', 'f1'], 'byte-order index range matches across dialects');

  await storage.wipe();
}

async function runTransactionChecks(storage: SqlStorage): Promise<void> {
  await storage.readwrite('notes').put(makeNote('initial', 100));
  assert.equal(await storage.readonly('notes').count(), 1);

  let threw = false;
  try {
    await storage.transaction(['notes'], 'readwrite', async (tx) => {
      const notes = tx.readwrite('notes');
      const staged = makeNote('tx-fail', 200);
      await notes.put(staged);
      assert.deepEqual(await notes.get('tx-fail'), staged, 'read-your-writes inside transaction');
      await notes.delete('initial');
      assert.equal(await notes.get('initial'), undefined, 'deleted row hidden in tx overlay');
      throw new Error('intentional transaction rollback');
    });
  } catch (err) {
    threw = true;
    assert.match((err as Error).message, /intentional transaction rollback/);
  }
  assert.equal(threw, true);
  assert.ok(await storage.readonly('notes').get('initial'));
  assert.equal(await storage.readonly('notes').get('tx-fail'), undefined);
  assert.equal(await storage.readonly('notes').count(), 1);

  await storage.transaction(['notes'], 'readwrite', async (tx) => {
    await tx.readwrite('notes').put(makeNote('tx-success', 300));
    await tx.readwrite('notes').delete('initial');
  });
  assert.equal(await storage.readonly('notes').get('initial'), undefined);
  assert.ok(await storage.readonly('notes').get('tx-success'));
  assert.equal(await storage.readonly('notes').count(), 1);

  await storage.wipe();
}

async function runQueryDomainChecks(storage: SqlStorage): Promise<void> {
  const workoutFixture = makeWorkoutNote('q-workout', '10 Pushups', 1, 1, 'Literal needle %_ prose\n\n');
  const datelessNote = makeNote('q-dateless', undefined, {
    title: 'Dateless Note',
    rawContent: 'Just prose',
    createdAt: 500,
  });
  const datedLaterNote = makeNote('q-later', 200, {
    title: 'Later Note',
    rawContent: 'More prose',
    createdAt: 200,
  });

  await storage.transaction(
    ['notes', 'block_revisions', 'block_index', 'block_efforts', 'tags', 'note_tags', 'page', 'page_notes'],
    'readwrite',
    async (tx) => {
      await tx.readwrite('notes').putMany([workoutFixture.note, datelessNote, datedLaterNote]);
      await tx.readwrite('block_revisions').put(workoutFixture.revision);
      await tx.readwrite('block_index').put(workoutFixture.index);
      await tx.readwrite('block_efforts').put({
        id: 'q-workout:b:pushup',
        noteId: 'q-workout',
        blockId: 'b',
        blockContentId: 'pushup-content',
        effortSlug: 'pushup',
        createdAt: 100,
      });
      await tx.readwrite('tags').put({ id: 'tag-hero', label: 'hero', createdAt: 1 });
      await tx.readwrite('note_tags').put({ id: 'nt-hero', noteId: 'q-workout', tagId: 'tag-hero' });
      await tx.readwrite('page').put({ id: 'page-workouts', slug: 'workouts', createdAt: 1 });
      await tx.readwrite('page_notes').put({
        id: 'pn-workouts',
        pageId: 'page-workouts',
        noteId: 'q-workout',
        createdAt: 1,
      });
    },
  );

  const notesPlan = await storage.queryDomain({ plan: 'notes' });
  assert.equal(notesPlan?.projectionVersion, DOMAIN_PROJECTION_VERSION);
  assert.equal(notesPlan?.plan, 'notes');
  if (notesPlan?.plan === 'notes') {
    assert.equal(notesPlan.selectedCount, 3);
    assert.equal(notesPlan.matchedCount, 3);
    assert.deepEqual(notesPlan.rows.map((r) => r.id).sort(), ['q-dateless', 'q-later', 'q-workout']);
  }

  // Literal substring search (strpos on Postgres / instr on SQLite) including %_ wildcards
  const literalMatch = await storage.queryDomain({
    plan: 'notes',
    selection: [{ field: 'text', value: 'needle %_' }],
  });
  assert.equal(literalMatch?.plan, 'notes');
  if (literalMatch?.plan === 'notes') {
    assert.deepEqual(literalMatch.rows.map((r) => r.id), ['q-workout']);
  }

  // Paging + NULLS LAST parity + REPEATABLE READ READ ONLY on Postgres / LIMIT -1 OFFSET on SQLite
  const pagedAsc = await storage.queryDomain({
    plan: 'notes',
    order: [{ field: 'date', direction: 'asc' }],
    offset: 1,
    limit: 2,
  });
  assert.equal(pagedAsc?.plan, 'notes');
  if (pagedAsc?.plan === 'notes') {
    assert.equal(pagedAsc.selectedCount, 3);
    assert.equal(pagedAsc.matchedCount, 3);
    assert.deepEqual(
      pagedAsc.rows.map((r) => r.id),
      ['q-later', 'q-dateless'],
      'NULLS LAST places dateless note after dated notes across dialects',
    );
  }

  // Detail plan hydration with tags + page links + text filter
  const details = await storage.queryDomain({
    plan: 'detail',
    selection: [{ field: 'tags', values: ['hero'] }],
    filters: [{ field: 'text', value: 'pushups' }],
    limit: 5,
  });
  assert.equal(details?.plan, 'detail');
  if (details?.plan === 'detail') {
    assert.equal(details.matchedCount, 1);
    assert.equal(details.rows[0].note.id, 'q-workout');
    assert.equal(details.rows[0].tags[0].label, 'hero');
    assert.equal(details.rows[0].links[0].pageId, 'page-workouts');
    assert.equal(details.rows[0].pages[0].slug, 'workouts');
  }

  // Blocks plan filtered by effort join
  const blocksByEffort = await storage.queryDomain({
    plan: 'blocks',
    selection: [{ field: 'effort', values: ['pushup'] }],
  });
  assert.equal(blocksByEffort?.plan, 'blocks');
  if (blocksByEffort?.plan === 'blocks') {
    assert.deepEqual(blocksByEffort.rows.map((r) => r.id), ['q-workout:b']);
  }

  await storage.wipe();
}

async function runV35AndGuardChecks(storage: SqlStorage): Promise<void> {
  const now = 1_700_000_000_000;
  const revRaw = '# Bench\n\n```time\n5x5 Bench Press\n```\n';
  const blocks = reconcileNoteBlocks(revRaw, { sourceRevision: 1 });
  const wod = Object.values(blocks)[0];
  assert.ok(wod, 'expected reconciled wod block');
  const note = makeNote('v35-note-1', now, {
    title: 'Bench',
    rawContent: revRaw,
    blocks,
    notebookIds: [],
  });

  await storage.transaction(
    ['notes', 'block_revisions', 'note_revisions', 'schedule_items', 'sessions'],
    'readwrite',
    async (tx) => {
      await tx.readwrite('notes').put(note);
      await tx.readwrite('block_revisions').put({
        noteId: note.id,
        blockId: wod.id,
        version: 1,
        kind: 'wod',
        rawContent: revRaw.slice(wod.from, wod.to),
        savedAt: now,
        dialect: 'time',
      });
      await tx.readwrite('note_revisions').put({
        noteId: note.id,
        version: 1,
        title: note.title,
        rawContent: revRaw,
        blocks: note.blocks,
        notebookIds: [],
        savedAt: now,
      });
      await tx.readwrite('schedule_items').putMany([
        {
          id: 'sched-am',
          date: '2026-11-26',
          noteId: note.id,
          position: 0,
          slot: 'AM',
          status: 'planned',
          createdAt: now,
          updatedAt: now,
        },
        {
          id: 'sched-pm',
          date: '2026-11-26',
          noteId: note.id,
          position: 1,
          slot: 'PM',
          status: 'planned',
          createdAt: now + 1,
          updatedAt: now + 1,
        },
      ]);
      await tx.readwrite('sessions').put({
        id: 'sess-v35-1',
        noteId: note.id,
        noteSourceRevision: 1,
        blockId: wod.id,
        blockVersion: 1,
        sessionDate: '2026-11-26',
        scheduleItemId: 'sched-am',
        status: 'completed',
        startTime: now,
        endTime: now + 60_000,
        duration: 60_000,
        completed: true,
        createdAt: now + 60_000,
      });
    },
  );

  const byDate = await storage.readonly('schedule_items').getAllFromIndex('by-date', '2026-11-26');
  assert.deepEqual(byDate.map((s) => s.id).sort(), ['sched-am', 'sched-pm']);

  const savedSess = await storage.readonly('sessions').get('sess-v35-1');
  assert.equal(savedSess?.sessionDate, '2026-11-26');
  assert.equal(savedSess?.noteSourceRevision, 1);

  await storage.readwrite('sessions').put({
    ...savedSess!,
    sessionDate: '2026-11-27',
    scheduleItemId: 'sched-pm',
  });
  const updatedSess = await storage.readonly('sessions').get('sess-v35-1');
  assert.equal(updatedSess?.sessionDate, '2026-11-27');
  assert.equal(updatedSess?.scheduleItemId, 'sched-pm');

  // Guard / conflict rejections across SQLite & PostgreSQL
  await assertRejectsStorageCode(
    storage.readwrite('sessions').put({ ...updatedSess!, blockVersion: 99 }),
    'invalid_session_pin',
    'mutating session blockVersion',
  );
  await assertRejectsStorageCode(
    storage.readwrite('note_revisions').delete([note.id, 1]),
    'revision_conflict',
    'deleting note_revisions',
  );
  await assertRejectsStorageCode(
    storage.readwrite('block_revisions').delete([note.id, wod.id, 1]),
    'revision_conflict',
    'deleting block_revisions',
  );
  await assertRejectsStorageCode(
    storage.readwrite('block_revisions').put({
      noteId: note.id,
      blockId: wod.id,
      version: 1,
      kind: 'wod',
      rawContent: '```time\nchanged\n```',
      savedAt: now,
      dialect: 'time',
    }),
    'revision_conflict',
    'colliding block_revisions insert',
  );
  await assertRejectsStorageCode(
    storage.readwrite('note_revisions').put({
      noteId: note.id,
      version: 1,
      title: 'Changed',
      rawContent: revRaw,
      blocks: note.blocks,
      notebookIds: [],
      savedAt: now,
    }),
    'revision_conflict',
    'colliding note_revisions insert',
  );
  await assertRejectsStorageCode(
    storage.readwrite('notes').put({
      ...note,
      rawContent: '# Changed without bumping sourceRevision',
      blocks: {},
    }),
    'transaction_conflict',
    'stale note sourceRevision update',
  );

  await storage.wipe();
}

async function runMultiEntryBinaryAndWipeChecks(storage: SqlStorage): Promise<void> {
  const note = makeNote('media-note', 100, { title: 'Media Note' });
  await storage.readwrite('notes').put(note);

  const event: EventRecord = {
    id: 'event-1',
    resultId: 'run-1',
    noteId: note.id,
    timestamp: 1,
    grain: 'event',
    outputType: 'segment',
    metrics: [],
    metricDateKeys: ['d:2026-01-01', 'd:2026-01-01'],
  };
  await storage.readwrite('events').put(event);
  assert.equal(await storage.readonly('events').countFromIndex('by-metric-date', 'd:2026-01-01'), 1);
  await storage.readwrite('events').put({ ...event, metricDateKeys: ['d:2026-01-02'] });
  assert.equal(await storage.readonly('events').countFromIndex('by-metric-date', 'd:2026-01-01'), 0);
  assert.equal(await storage.readonly('events').countFromIndex('by-metric-date', 'd:2026-01-02'), 1);

  const bytes = new Uint8Array([0, 255, 1, 128, 42]);
  await storage.readwrite('attachments').put({
    id: 'att-1',
    noteId: note.id,
    mimeType: 'application/octet-stream',
    label: 'HR',
    data: bytes.buffer,
    timeSpan: { start: 1, end: 2 },
    createdAt: 1,
  });
  const attachment = await storage.readonly('attachments').get('att-1');
  assert.ok(attachment?.data instanceof ArrayBuffer);
  assert.deepEqual(new Uint8Array(attachment.data), bytes);

  await storage.verifyWritable();

  // wipe() clears domain data while preserving system memberships
  await storage.readwrite('memberships').put({ id: 'default', displayName: 'Keep', createdAt: 1 });
  await storage.wipe();
  assert.equal(await storage.readonly('notes').count(), 0);
  assert.equal(await storage.readonly('events').count(), 0);
  assert.equal(await storage.readonly('attachments').count(), 0);
  assert.equal((await storage.readonly('memberships').get('default'))?.displayName, 'Keep');
}

async function runBrowserTursoChecks(url: string, authToken?: string): Promise<void> {
  const turso = new BrowserTursoStorage({ url, authToken });
  try {
    await turso.ready();
    await turso.wipe();
    await turso.verifyWritable();

    const note = makeNote('browser-turso-1', 777, { title: 'Remote LibSQL' });
    await turso.readwrite('notes').put(note);
    assert.deepEqual(await turso.readonly('notes').get('browser-turso-1'), note);

    const query = await turso.queryDomain({ plan: 'notes' });
    assert.equal(query?.plan, 'notes');
    if (query?.plan === 'notes') {
      assert.deepEqual(query.rows.map((r) => r.id), ['browser-turso-1']);
    }

    await turso.wipe();
  } finally {
    await turso.close();
  }
}

async function main(): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), 'wodwiki-sql-conformance-'));
  try {
    const env = driver
      ? {
          DB_DRIVER: driver,
          DATABASE_URL: process.env.DATABASE_URL,
          LIBSQL_AUTH_TOKEN: process.env.LIBSQL_AUTH_TOKEN,
        }
      : { DB_DRIVER: 'sqlite', SQLITE_PATH: join(dir, 'conformance.db') };

    if (driver === 'postgres' && process.env.DATABASE_URL) {
      await checkPostgresCreateBootstrap(process.env.DATABASE_URL);
    }

    let db: Database = await openDatabase(env);
    let storage = new SqlStorage(db);
    let dialect = db.dialect;

    try {
      await storage.ready();
      await storage.wipe();

      await runCrudAndIndexChecks(storage);
      await runTransactionChecks(storage);
      await runQueryDomainChecks(storage);
      await runV35AndGuardChecks(storage);
      await runMultiEntryBinaryAndWipeChecks(storage);

      // Persistence across close/reopen
      const durableNote = makeNote('durable-note', 999, { title: 'Survives Reopen' });
      await storage.readwrite('notes').put(durableNote);
      await storage.close();

      db = await openDatabase(env);
      dialect = db.dialect;
      storage = new SqlStorage(db);
      await storage.ready();
      assert.deepEqual(await storage.readonly('notes').get('durable-note'), durableNote, 'note survives reopen');

      await storage.wipe();
    } finally {
      await storage.close();
    }

    if (
      dialect === 'sqlite'
      && process.env.DATABASE_URL
      && (process.env.DATABASE_URL.startsWith('http://') || process.env.DATABASE_URL.startsWith('https://'))
    ) {
      await runBrowserTursoChecks(process.env.DATABASE_URL, process.env.LIBSQL_AUTH_TOKEN);
    }

    console.log(`sql-conformance-check (${dialect}): OK`);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error('sql-conformance-check failed:', error);
  process.exit(1);
});
