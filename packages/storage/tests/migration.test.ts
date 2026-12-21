import { describe, expect, it } from 'vitest';
import { createClient } from '@libsql/client';
import { SqlStorage, libsqlDatabase, type Database } from '../src/sql';
import { DB_VERSION } from '../src/schema';
import type { Note } from '../src/entities';

const SCHEMA_TABLE = '_wodwiki_schema';

const note: Note = {
  id: 'n1',
  title: 'Retained workout',
  createdAt: 1,
  rawContent: 'Plain note text without workout blocks',
  sourceRevision: 1,
  blocks: {},
};

const effort = {
  id: 'effort-bundled-snatch',
  slug: 'snatch',
  label: 'Snatch',
  aliases: ['dumbbell snatch'],
  baseAttributes: { met: 6.0, discipline: 'weightlifting', intensityTier: 'high' },
  registrySource: 'bundled',
  ownerNoteId: 'n1',
  sourceId: 'efforts',
  sourcePath: 'markdown/efforts/snatch.md',
};

const equipment = {
  id: 'equipment-bundled-dumbbell',
  slug: 'dumbbell',
  label: 'Dumbbell',
  aliases: ['dumbbells'],
  registrySource: 'bundled',
};

const equipmentLink = {
  id: 'n1:b1:dumbbell',
  noteId: 'n1',
  blockId: 'b1',
  equipmentSlug: 'dumbbell',
  createdAt: 1,
};

/** Rewind an initialized v31 database to the v30 shape: drop the V31 tables, rewind the guard. */
async function downgradeToV30(db: Database): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.exec(`DROP TABLE equipment`);
    await tx.exec(`DROP TABLE block_equipment`);
    await tx.exec(`INSERT INTO "${SCHEMA_TABLE}" ("key", "value") VALUES ('schema', '{"version":30}') ON CONFLICT ("key") DO UPDATE SET "value" = excluded."value"`);
  });
}

describe('SQL additive schema migration (v30 → v31)', () => {
  it('creates the V31 tables on an old database while retaining every stored row', async () => {
    const db = libsqlDatabase(createClient({ url: ':memory:' }));
    const v31 = new SqlStorage(db);
    await v31.readwrite('notes').put(note);
    await v31.readwrite('efforts').put(effort);
    await downgradeToV30(db);

    const migrated = new SqlStorage(db);
    // Pre-existing data survives untouched.
    expect(await migrated.readonly('notes').get(note.id)).toMatchObject({ id: note.id, title: note.title });
    expect(await migrated.readonly('efforts').get(effort.slug)).toMatchObject({ slug: effort.slug, registrySource: 'bundled' });
    // The additive stores are created and immediately usable.
    await migrated.readwrite('equipment').put(equipment);
    await migrated.readwrite('block_equipment').put(equipmentLink);
    expect(await migrated.readonly('equipment').get(equipment.slug)).toMatchObject({ slug: equipment.slug });
    expect(await migrated.readonly('block_equipment').get(equipmentLink.id)).toMatchObject({ equipmentSlug: 'dumbbell' });
    // The original rows are still intact after the new stores were written.
    expect(await migrated.readonly('notes').get(note.id)).toMatchObject({ id: note.id });
    await migrated.close();
  });

  it('still fails closed when an old database carries unrecognized tables', async () => {
    const db = libsqlDatabase(createClient({ url: ':memory:' }));
    const v31 = new SqlStorage(db);
    await v31.readwrite('notes').put(note);
    await downgradeToV30(db);
    await db.transaction(async (tx) => {
      await tx.exec(`CREATE TABLE mystery ("id" TEXT PRIMARY KEY, "data" TEXT)`);
    });
    await expect(new SqlStorage(db).readonly('notes').get(note.id)).rejects.toThrow(/schema_incompatible|incompatible/);
  });
});

describe('SQL additive schema migration (v32 → v33)', () => {
  it('creates notebook_links and property_overrides tables on a v32 database while preserving existing rows', async () => {
    const db = libsqlDatabase(createClient({ url: ':memory:' }));
    const v33 = new SqlStorage(db);
    await v33.readwrite('notes').put(note);
    await db.transaction(async (tx) => {
      await tx.exec(`DROP TABLE notebook_links`);
      await tx.exec(`DROP TABLE property_overrides`);
      await tx.exec(`INSERT INTO "${SCHEMA_TABLE}" ("key", "value") VALUES ('schema', '{"version":32}') ON CONFLICT ("key") DO UPDATE SET "value" = excluded."value"`);
    });

    const migrated = new SqlStorage(db);
    expect(await migrated.readonly('notes').get(note.id)).toMatchObject({ id: note.id, title: note.title });
    await migrated.readwrite('notebook_links').put({
      id: 'notebook/open-prep:note:n1',
      notebookId: 'notebook/open-prep',
      targetKind: 'note',
      targetId: 'n1',
      noteId: 'n1',
      createdAt: 100,
    });
    await migrated.readwrite('property_overrides').put({
      id: 'notebook/custom:effort:snatch',
      notebookId: 'notebook/custom',
      kind: 'effort',
      slug: 'snatch',
      label: 'Snatch',
      ownerNoteId: 'effort/snatch',
      rawContent: '---\nslug: snatch\n---\n',
      updatedAt: 200,
    });
    expect(await migrated.readonly('notebook_links').getAllFromIndex('by-note', 'n1')).toHaveLength(1);
    expect(await migrated.readonly('property_overrides').getAllFromIndex('by-notebook', 'notebook/custom')).toHaveLength(1);
    await migrated.close();
  });
});

describe('SQL additive index migration (v33 → v34, WW-001)', () => {
  it('adds and backfills notes by-type index on an existing v33 database while preserving rows', async () => {
    const db = libsqlDatabase(createClient({ url: ':memory:' }));
    // Simulate an existing v33 notes table lacking i_by_type_0
    await db.transaction(async (tx) => {
      const init = new SqlStorage(db);
      void init;
      await tx.exec(`CREATE TABLE IF NOT EXISTS "${SCHEMA_TABLE}" ("key" TEXT PRIMARY KEY, "value" TEXT NOT NULL)`);
    });
    const initial = new SqlStorage(db);
    await initial.readwrite('notes').put({ ...note, id: 'plain-1' });
    await initial.readwrite('notes').put({
      ...note,
      id: 'dash-1',
      title: 'Training Load Dashboard',
      type: 'dashboard',
    });
    await initial.readwrite('notes').put({
      ...note,
      id: 'journal-1',
      title: 'Morning Session',
      type: 'journal',
    });
    // Rebuild the `notes` table in v33 shape (without i_by_type_0 / notes__by_type) and rewind schema guard to 33.
    await db.transaction(async (tx) => {
      await tx.exec(`DROP TRIGGER IF EXISTS "notes_revision_guard"`);
      await tx.exec(`DROP INDEX IF EXISTS "notes__by_type"`);
      await tx.exec(`CREATE TABLE "notes_v33" ("k0", "i_by_date_0", "i_by_created_0", "i_by_user_0", "data" TEXT NOT NULL, PRIMARY KEY ("k0"))`);
      await tx.exec(`INSERT INTO "notes_v33" ("k0", "i_by_date_0", "i_by_created_0", "i_by_user_0", "data") SELECT "k0", "i_by_date_0", "i_by_created_0", "i_by_user_0", "data" FROM "notes"`);
      await tx.exec(`DROP TABLE "notes"`);
      await tx.exec(`ALTER TABLE "notes_v33" RENAME TO "notes"`);
      await tx.exec(`CREATE INDEX IF NOT EXISTS "notes__by_date" ON "notes" ("i_by_date_0")`);
      await tx.exec(`CREATE INDEX IF NOT EXISTS "notes__by_created" ON "notes" ("i_by_created_0")`);
      await tx.exec(`CREATE INDEX IF NOT EXISTS "notes__by_user" ON "notes" ("i_by_user_0")`);
      await tx.exec(`INSERT INTO "${SCHEMA_TABLE}" ("key", "value") VALUES ('schema', '{"version":33}') ON CONFLICT ("key") DO UPDATE SET "value" = excluded."value"`);
    });

    const migrated = new SqlStorage(db);
    const dashboards = await migrated.readonly('notes').getAllFromIndex('by-type', 'dashboard');
    expect(dashboards.map((n) => n.id)).toEqual(['dash-1']);
    const journals = await migrated.readonly('notes').getAllFromIndex('by-type', 'journal');
    expect(journals.map((n) => n.id)).toEqual(['journal-1']);
    expect(await migrated.readonly('notes').get('plain-1')).toMatchObject({ id: 'plain-1', title: note.title });
    await migrated.close();
  });
});

describe('SQL additive index migration (v35 → v36, WW-036)', () => {
  it('adds and backfills notes by-seed-chunk index on an existing v35 database while preserving rows', async () => {
    const db = libsqlDatabase(createClient({ url: ':memory:' }));
    const initial = new SqlStorage(db);
    await initial.readwrite('notes').put({ ...note, id: 'plain-1' });
    await initial.readwrite('notes').put({
      ...note,
      id: 'canvas-1',
      title: 'Start Guide',
      seedOrigin: 'seed',
      seedChunkId: 'canvas',
      sourcePath: 'markdown/canvas/guide/start.md',
    });
    await initial.readwrite('notes').put({
      ...note,
      id: 'nb-1',
      title: 'Fran',
      seedOrigin: 'seed',
      seedChunkId: 'notebook.crossfit-girls',
      sourcePath: 'markdown/notebooks/crossfit-girls/fran.md',
    });
    // Rebuild the `notes` table in v35 shape (without i_by_seed_chunk_0 / notes__by_seed_chunk) and rewind schema guard to 35.
    await db.transaction(async (tx) => {
      await tx.exec(`DROP TRIGGER IF EXISTS "notes_revision_guard"`);
      await tx.exec(`DROP INDEX IF EXISTS "notes__by_seed_chunk"`);
      await tx.exec(`CREATE TABLE "notes_v35" ("k0", "i_by_date_0", "i_by_created_0", "i_by_type_0", "i_by_user_0", "data" TEXT NOT NULL, PRIMARY KEY ("k0"))`);
      await tx.exec(`INSERT INTO "notes_v35" ("k0", "i_by_date_0", "i_by_created_0", "i_by_type_0", "i_by_user_0", "data") SELECT "k0", "i_by_date_0", "i_by_created_0", "i_by_type_0", "i_by_user_0", "data" FROM "notes"`);
      await tx.exec(`DROP TABLE "notes"`);
      await tx.exec(`ALTER TABLE "notes_v35" RENAME TO "notes"`);
      await tx.exec(`CREATE INDEX IF NOT EXISTS "notes__by_date" ON "notes" ("i_by_date_0")`);
      await tx.exec(`CREATE INDEX IF NOT EXISTS "notes__by_created" ON "notes" ("i_by_created_0")`);
      await tx.exec(`CREATE INDEX IF NOT EXISTS "notes__by_type" ON "notes" ("i_by_type_0")`);
      await tx.exec(`CREATE INDEX IF NOT EXISTS "notes__by_user" ON "notes" ("i_by_user_0")`);
      await tx.exec(`INSERT INTO "${SCHEMA_TABLE}" ("key", "value") VALUES ('schema', '{"version":35}') ON CONFLICT ("key") DO UPDATE SET "value" = excluded."value"`);
    });

    const migrated = new SqlStorage(db);
    const canvasNotes = await migrated.readonly('notes').getAllFromIndex('by-seed-chunk', 'canvas');
    expect(canvasNotes.map((n) => n.id)).toEqual(['canvas-1']);
    expect(await migrated.readonly('notes').countFromIndex('by-seed-chunk', 'notebook.crossfit-girls')).toBe(1);
    expect(await migrated.readonly('notes').get('plain-1')).toMatchObject({ id: 'plain-1', title: note.title });
    const schemaRow = await db.query<{ value: string }>(`SELECT "value" FROM "${SCHEMA_TABLE}" WHERE "key" = 'schema'`);
    expect(JSON.parse(schemaRow[0]!.value).version).toBe(DB_VERSION);
    await migrated.close();
  });

  it('migrates a v36 database forward to v37 adding principal_meta and access_grants while preserving rows', async () => {
    const db = libsqlDatabase(createClient({ url: ':memory:' }));
    const initial = new SqlStorage(db);
    await initial.readwrite('notes').put(note);
    await db.transaction(async (tx) => {
      await tx.exec(`DROP TABLE IF EXISTS "principal_meta"`);
      await tx.exec(`DROP TABLE IF EXISTS "access_grants"`);
      await tx.exec(`INSERT INTO "${SCHEMA_TABLE}" ("key", "value") VALUES ('schema', '{"version":36}') ON CONFLICT ("key") DO UPDATE SET "value" = excluded."value"`);
    });

    const migrated = new SqlStorage(db);
    expect(await migrated.readonly('notes').get(note.id)).toMatchObject({ id: note.id, title: note.title });
    await migrated.readwrite('principal_meta').put({ ownerId: 'u1', key: 'pref', value: true });
    expect((await migrated.readonly('principal_meta').get(['u1', 'pref']))?.value).toBe(true);
    const schemaRow = await db.query<{ value: string }>(`SELECT "value" FROM "${SCHEMA_TABLE}" WHERE "key" = 'schema'`);
    expect(JSON.parse(schemaRow[0]!.value).version).toBe(DB_VERSION);
    await migrated.close();
  });
});

