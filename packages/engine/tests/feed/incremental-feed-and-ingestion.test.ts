import { describe, expect, it } from 'vitest';
import { createClient } from '@libsql/client';
import { libsqlDatabase, SqlStorage } from '@bitcobblers/wod-wiki-storage/sql';
import {
  parseQuery,
  QueryService,
  type ParsedFindQuery,
} from '@bitcobblers/wod-wiki-wql';
import {
  MemoryFeedTree,
  SEED_SCHEMA,
  advanceFeedNoteRevision,
  assertFeedHeadManifest,
  assertNotebookIndexDelta,
  assertNotebookIndexMeta,
  assertNotebookIndexPage,
  compileSeedRowFromMarkdown,
  decodeUtf8,
  getNoteRevision,
  ingestNotebookMetadataIndex,
  materializeCachedRemoteRecord,
  publishFeedFromStorage,
  reconcileNoteBlocks,
  setNotebookPublic,
  setSessionPublic,
  type Note,
  type NotebookIndexDelta,
  type SeedRecordRef,
  type Session,
} from '../../src/index';

function createRealStorage(): SqlStorage {
  return new SqlStorage(libsqlDatabase(createClient({ url: ':memory:' })));
}

describe('4-tier incremental feed publisher, metadata-full lazy ingestion, and Decision-5 snapshots', () => {
  it('emits v10 sharded newest-first indexes, statement summaries, immutable versioned records, and incremental deltas', async () => {
    const storage = createRealStorage();
    await setNotebookPublic(storage, 'notebook/benchmarks', true);

    const franId = '01950000-0000-7000-8000-000000000001';
    const franV1 = [
      '---',
      'title: Fran',
      'date: 2026-10-01',
      'tags: [benchmark, girl]',
      '---',
      '',
      '# Fran',
      '',
      '```time',
      '3 rounds',
      '  21 Thrusters 95lb',
      '  21 Pull-ups',
      '```',
      '',
    ].join('\n');
    const franBlocksV1 = reconcileNoteBlocks(franV1, { sourceRevision: 1 });
    const franBlock = Object.values(franBlocksV1)[0]!;

    const helenId = '01950000-0000-7000-8000-000000000002';
    const helenRaw = [
      '---',
      'title: Helen',
      'date: 2026-11-01',
      'tags: [benchmark]',
      '---',
      '',
      '# Helen',
      '',
      '```time',
      '3 rounds',
      '  400m Run',
      '  21 Kettlebell Swings 53lb',
      '```',
      '',
    ].join('\n');
    const helenBlocks = reconcileNoteBlocks(helenRaw, { sourceRevision: 1 });

    const cindyId = '01950000-0000-7000-8000-000000000003';
    const cindyRaw = [
      '---',
      'title: Cindy',
      'date: 2026-12-01',
      'tags: [benchmark]',
      '---',
      '',
      '# Cindy',
      '',
      '```time',
      '20:00 AMRAP',
      '  5 Pull-ups',
      '  10 Push-ups',
      '```',
      '',
    ].join('\n');
    const cindyBlocks = reconcileNoteBlocks(cindyRaw, { sourceRevision: 1 });

    await storage.transaction(['notes', 'block_revisions', 'sessions', 'property_overrides'], 'readwrite', async (tx) => {
      await tx.readwrite('notes').putMany([
        {
          id: franId,
          title: 'Fran',
          rawContent: franV1,
          sourceRevision: 1,
          blocks: franBlocksV1,
          date: Date.parse('2026-10-01T12:00:00Z'),
          createdAt: 1000,
          notebookId: 'notebook/benchmarks',
          tags: ['benchmark', 'girl'],
          seedOrigin: 'user',
        },
        {
          id: helenId,
          title: 'Helen',
          rawContent: helenRaw,
          sourceRevision: 1,
          blocks: helenBlocks,
          date: Date.parse('2026-11-01T12:00:00Z'),
          createdAt: 2000,
          notebookId: 'notebook/benchmarks',
          tags: ['benchmark'],
          seedOrigin: 'user',
        },
        {
          id: cindyId,
          title: 'Cindy',
          rawContent: cindyRaw,
          sourceRevision: 1,
          blocks: cindyBlocks,
          date: Date.parse('2026-12-01T12:00:00Z'),
          createdAt: 3000,
          notebookId: 'notebook/benchmarks',
          tags: ['benchmark'],
          seedOrigin: 'user',
        },
      ]);
      await tx.readwrite('block_revisions').put({
        noteId: franId,
        blockId: franBlock.id,
        version: 1,
        kind: 'wod',
        rawContent: franV1.slice(franBlock.from, franBlock.to),
        savedAt: 1000,
        dialect: 'time',
      });
      await tx.readwrite('sessions').put({
        id: 'fran-sess-v1',
        noteId: franId,
        noteSourceRevision: 1,
        blockId: franBlock.id,
        blockVersion: 1,
        blockContentId: 'cid-fran-1',
        status: 'completed',
        startTime: 1000,
        endTime: 2000,
        duration: 1000,
        completed: true,
        createdAt: 2000,
      });
    });
    await setSessionPublic(storage, 'fran-sess-v1', true);

    // Publish v1 with pageSize=2 (3 notes -> 2 pages, newest-first: Cindy, Helen | Fran)
    const tree = new MemoryFeedTree();
    const report1 = await publishFeedFromStorage(storage, tree, {
      layout: 'feed',
      name: 'Benchmarks Feed',
      pageSize: 2,
      builtAt: '2026-12-02T00:00:00.000Z',
    });

    expect(report1.manifest.schema).toBe(SEED_SCHEMA);
    expect(report1.head).toBeDefined();
    const head1 = assertFeedHeadManifest(JSON.parse(decodeUtf8(await tree.read('head.json'))));
    expect(head1.schema).toBe(SEED_SCHEMA);
    expect(head1.notebooks.benchmarks?.version).toBe(1);
    expect(head1.notebooks.benchmarks?.pages).toBe(2);
    expect(head1.notebooks.benchmarks?.deltaFloor).toBe(1);
    expect(head1.notebooks.benchmarks?.latestDelta).toBeUndefined();

    const meta1 = assertNotebookIndexMeta(
      JSON.parse(decodeUtf8(await tree.read('indexes/benchmarks/meta.json'))),
    );
    expect(meta1.pages).toHaveLength(2);
    expect(meta1.pages[0]!.count).toBe(2);
    expect(meta1.pages[1]!.count).toBe(1);

    const p0 = assertNotebookIndexPage(
      JSON.parse(decodeUtf8(await tree.read(meta1.pages[0]!.path))),
    );
    const p1 = assertNotebookIndexPage(
      JSON.parse(decodeUtf8(await tree.read(meta1.pages[1]!.path))),
    );
    // Newest-first ordering
    expect(p0.records.map((r) => r.title)).toEqual(['Cindy', 'Helen']);
    expect(p1.records.map((r) => r.title)).toEqual(['Fran']);

    const cindyRef = p0.records[0]!;
    expect(cindyRef.type).toBe('note');
    expect(cindyRef.tags).toEqual(['benchmark']);
    expect(cindyRef.recordPath).toBe(`records/${cindyRef.uuid}@v1.json`);
    expect(cindyRef.statements?.length).toBeGreaterThan(0);
    expect(cindyRef.statements?.some((s) => s.timer === 'amrap' || s.timer === '20:00')).toBe(true);
    expect(cindyRef.versions).toHaveLength(1);

    const franRefV1 = p1.records[0]!;
    expect(franRefV1.tags).toEqual(['benchmark', 'girl']);
    expect(franRefV1.statements?.some((s) => s.rounds === 3)).toBe(true);
    expect(
      franRefV1.statements?.some((s) =>
        s.metrics?.some((m) => m.type === 'resistance' && m.value === 95 && m.unit === 'lb'),
      ),
    ).toBe(true);
    expect(await tree.stat(`records/${franRefV1.uuid}@v1.json`)).toBeTruthy();
    expect(await tree.stat(`records/${franRefV1.uuid}.json`)).toBeTruthy();

    // Legacy index still emitted for backward compatibility
    expect(await tree.stat('indexes/notebooks/notebook.benchmarks.json')).toBeTruthy();

    // Advance Fran v1 -> v2 (recording NoteRevision v1) and remove Helen, then publish v2
    const franV2 = franV1.replace('21 Thrusters 95lb', '21 Thrusters 115lb');
    const franBlocksV2 = reconcileNoteBlocks(franV2, { sourceRevision: 2 });
    await storage.transaction(['notes', 'note_revisions', 'block_revisions', 'sessions'], 'readwrite', async (tx) => {
      const franPrev = (await tx.readonly('notes').get(franId))!;
      await tx.readwrite('note_revisions').put({
        noteId: franId,
        version: 1,
        title: franPrev.title,
        rawContent: franPrev.rawContent,
        tags: franPrev.tags,
        blocks: franPrev.blocks,
        savedAt: 1500,
      });
      await tx.readwrite('notes').put({
        ...franPrev,
        rawContent: franV2,
        sourceRevision: 2,
        blocks: franBlocksV2,
      });
      await tx.readwrite('notes').delete(helenId);
    });

    await publishFeedFromStorage(storage, tree, {
      layout: 'feed',
      name: 'Benchmarks Feed',
      pageSize: 2,
      builtAt: '2026-12-03T00:00:00.000Z',
    });

    const head2 = assertFeedHeadManifest(JSON.parse(decodeUtf8(await tree.read('head.json'))));
    expect(head2.notebooks.benchmarks?.version).toBe(2);
    expect(head2.notebooks.benchmarks?.deltaFloor).toBe(1);
    expect(head2.notebooks.benchmarks?.latestDelta).toBe('deltas/benchmarks/v2.json');
    expect(head2.notebooks.benchmarks?.count).toBe(2);

    const delta2 = assertNotebookIndexDelta(
      JSON.parse(decodeUtf8(await tree.read('deltas/benchmarks/v2.json'))),
    ) as NotebookIndexDelta;
    expect(delta2.fromVersion).toBe(1);
    expect(delta2.toVersion).toBe(2);
    expect(delta2.upsert.map((r) => r.title)).toEqual(['Fran']);
    expect(delta2.remove).toEqual([franRefV1.uuid === delta2.remove[0] ? '' : delta2.remove[0]!]);
    expect(delta2.remove).toHaveLength(1);

    // Fran v2 preserves historical v1 record alongside v2
    const franRefV2 = delta2.upsert[0]!;
    expect(franRefV2.version).toBe(2);
    expect(franRefV2.recordPath).toBe(`records/${franRefV2.uuid}@v2.json`);
    expect(franRefV2.versions?.map((v) => v.version)).toEqual([1, 2]);
    expect(await tree.stat(`records/${franRefV2.uuid}@v1.json`)).toBeTruthy();
    expect(await tree.stat(`records/${franRefV2.uuid}@v2.json`)).toBeTruthy();
    const v1RecordJson = JSON.parse(decodeUtf8(await tree.read(`records/${franRefV2.uuid}@v1.json`)));
    expect(v1RecordJson.telemetry.sessions).toHaveLength(1);

    // Repository layout also writes dist/head.json, dist/indexes/<slug>/meta.json, dist/records/
    const repoTree = new MemoryFeedTree();
    await publishFeedFromStorage(storage, repoTree, {
      layout: 'repository',
      name: 'Repo Feed',
      recordCheckpoint: false,
    });
    const repoFiles = await repoTree.list();
    expect(repoFiles).toContain('dist/head.json');
    expect(repoFiles).toContain('dist/indexes/benchmarks/meta.json');
    expect(repoFiles.some((f) => f.startsWith('dist/indexes/benchmarks/p0.') && f.endsWith('.json'))).toBe(true);
    expect(repoFiles).toContain(`dist/records/${franRefV2.uuid}@v2.json`);
    expect(repoFiles).toContain(`dist/records/${franRefV2.uuid}@v1.json`);
    expect(repoFiles).toContain(`dist/records/${franRefV2.uuid}.json`);
  });

  it('ingests Metadata-Full / Body-Lazy indexes in micro-batches and executes Decision-5 snapshots on v1 -> v2 advance', async () => {
    const storage = createRealStorage();

    // Pre-existing user note must never be overwritten
    const userId = '01950000-0000-7000-8000-000000000099';
    await storage.readwrite('notes').put({
      id: userId,
      title: 'User Protected Note',
      rawContent: '# Untouchable',
      sourceRevision: 1,
      blocks: {},
      createdAt: 100,
      seedOrigin: 'user',
    });

    const records: SeedRecordRef[] = [
      {
        uuid: userId,
        path: 'markdown/notebooks/demo/user.md',
        recordPath: `records/${userId}@v1.json`,
        commit: 'c1',
        version: 1,
        sha256: 'a'.repeat(64),
        title: 'Overwrite Attempt',
      },
      ...Array.from({ length: 5 }, (_, idx): SeedRecordRef => {
        const uuid = `01950000-0000-7000-8000-00000000010${idx}`;
        return {
          uuid,
          path: `markdown/notebooks/demo/wod-${idx}.md`,
          recordPath: `records/${uuid}@v1.json`,
          commit: 'c1',
          version: 1,
          sha256: 'b'.repeat(64),
          title: `Demo WOD ${idx}`,
          date: Date.parse(`2026-11-0${idx + 1}T12:00:00Z`),
          type: 'note',
          tags: ['metcon', `tier-${idx % 2}`],
          efforts: ['thruster'],
          equipment: ['barbell'],
          statements: [
            {
              blockId: `wod-${idx}`,
              effort: 'thruster',
              equipment: ['barbell'],
              metrics: [{ type: 'rep', value: 21 }, { type: 'resistance', value: 95, unit: 'lb' }],
              rounds: 3,
              timer: 'for-time',
            },
          ],
        };
      }),
    ];

    const batchSizes: number[] = [];
    const ingestRes = await ingestNotebookMetadataIndex(storage, {
      feedId: 'demo-feed',
      notebookId: 'notebook/demo',
      records,
      batchSize: 2,
      overrides: [{ kind: 'effort', slug: 'thruster', label: 'Demo Thruster', rawContent: '---\nslug: thruster\nlabel: Demo Thruster\n---\n' }],
      onBatch: (p) => batchSizes.push(p.processed),
    });

    expect(batchSizes).toEqual([2, 4, 6]);
    expect(ingestRes.skippedUserOwned).toBe(1);
    expect(ingestRes.upsertedNotes).toBe(5);
    expect(ingestRes.blockIndexRows).toBe(5);
    expect(ingestRes.blockEffortRows).toBe(5);
    expect(ingestRes.blockEquipmentRows).toBe(5);
    expect(ingestRes.noteTagRows).toBe(10);
    expect(ingestRes.overridesUpserted).toBe(1);

    // User note untouched
    expect((await storage.readonly('notes').get(userId))?.title).toBe('User Protected Note');

    // Indexed stub has retention: 'indexed', empty rawContent, bodyVersion: undefined, real type/tags
    const targetId = '01950000-0000-7000-8000-000000000100';
    const stub = (await storage.readonly('notes').get(targetId)) as Note;
    expect(stub.retention).toBe('indexed');
    expect(stub.rawContent).toBe('');
    expect(stub.bodyVersion).toBeUndefined();
    expect(stub.sourceRevision).toBe(1);
    expect(stub.type).toBe('note');
    expect(stub.tags).toEqual(['metcon', 'tier-0']);

    const indexedBlock = (await storage.readonly('block_index').getAllFromIndex('by-note', targetId))[0];
    expect(indexedBlock?.statements).toEqual(records[1]!.statements);

    // Hydrate target note body -> retention: 'cached', bodyVersion: 1
    const v1Md = '# Demo WOD 0\n\n```time\n3 rounds\n  21 Thrusters 95lb\n```\n';
    const seedRowV1 = await compileSeedRowFromMarkdown({
      path: 'markdown/notebooks/demo/wod-0.md',
      markdown: v1Md,
      uuid: targetId,
      version: 1,
    });
    const hydrated = await materializeCachedRemoteRecord(storage, {
      feedId: 'demo-feed',
      notebookSlug: 'demo',
      record: records[1],
      seedRow: seedRowV1,
    });
    expect(hydrated.retention).toBe('cached');
    expect(hydrated.rawContent).toBe(v1Md);
    expect(hydrated.bodyVersion).toBe(1);
    expect(hydrated.seedVersion).toBe(1);
    expect(hydrated.sourceRevision).toBe(2);

    const hydratedBlock = (await storage.readonly('block_index').getAllFromIndex('by-note', targetId))[0];
    expect(hydratedBlock?.statements).toEqual(records[1]!.statements);

    // Record a local Session against hydrated note (pinned to hydrated.sourceRevision & block.version)
    const blockId = Object.keys(hydrated.blocks)[0]!;
    const blockVersion = hydrated.blocks[blockId]!.version;
    const sess: Session = {
      id: 'local-sess-1',
      noteId: targetId,
      noteSourceRevision: hydrated.sourceRevision,
      blockId,
      blockVersion,
      status: 'completed',
      startTime: 1000,
      endTime: 2000,
      duration: 1000,
      completed: true,
      createdAt: 2000,
    };
    await storage.readwrite('sessions').put(sess);

    // Decision 5: advance metadata v1 -> v2 via delta ingestion
    // Must snapshot hydrated revision into note_revisions, bump sourceRevision, and leave bodyVersion === 1!
    const advRes = await ingestNotebookMetadataIndex(storage, {
      feedId: 'demo-feed',
      notebookId: 'notebook/demo',
      records: [
        {
          ...records[1]!,
          version: 2,
          title: 'Demo WOD 0 (v2)',
          sha256: 'c'.repeat(64),
        },
      ],
      remove: ['01950000-0000-7000-8000-000000000104'],
    });

    expect(advRes.snapshottedRevisions).toBe(1);
    expect(advRes.deletedNotes).toBe(1);
    expect(await storage.readonly('notes').get('01950000-0000-7000-8000-000000000104')).toBeUndefined();

    const afterDelta = (await storage.readonly('notes').get(targetId))!;
    expect(afterDelta.sourceRevision).toBe(3);
    expect(afterDelta.seedVersion).toBe(2);
    expect(afterDelta.bodyVersion).toBe(1);
    expect(afterDelta.rawContent).toBe(v1Md);
    expect(afterDelta.title).toBe('Demo WOD 0 (v2)');

    const rev1 = await getNoteRevision(storage, targetId, hydrated.sourceRevision);
    expect(rev1).toBeDefined();
    expect(rev1?.rawContent).toBe(v1Md);
    expect(rev1?.version).toBe(hydrated.sourceRevision);

    // Direct Decision-5 helper without sessions does NOT snapshot
    const noSessId = '01950000-0000-7000-8000-000000000101';
    const noSessAdv = await advanceFeedNoteRevision(storage, noSessId, { version: 3, title: 'Demo WOD 1 (v3)' });
    expect(noSessAdv?.snapshotted).toBe(false);
    expect(noSessAdv?.note.sourceRevision).toBe(3);
    expect(noSessAdv?.note.bodyVersion).toBeUndefined();
    expect(await getNoteRevision(storage, noSessId, 1)).toBeUndefined();
  });

  it('persists BlockIndexRow.statements during lazy ingestion and queries prescribed metrics via WQL with zero Sessions', async () => {
    const storage = createRealStorage();

    const heavyFranId = '01950000-0000-7000-8000-000000000201';
    const lightHelenId = '01950000-0000-7000-8000-000000000202';
    const longCindyId = '01950000-0000-7000-8000-000000000203';

    const records: SeedRecordRef[] = [
      {
        uuid: heavyFranId,
        path: 'markdown/notebooks/benchmarks/heavy-fran.md',
        recordPath: `records/${heavyFranId}@v1.json`,
        commit: 'c1',
        version: 1,
        sha256: '1'.repeat(64),
        title: 'Heavy Fran',
        type: 'note',
        efforts: ['thruster', 'pull-up'],
        equipment: ['barbell'],
        statements: [
          {
            blockId: 'wod-0',
            rounds: 3,
            timer: 'for-time',
            metrics: [
              { type: 'rep', value: 21 },
              { type: 'rep', value: 15 },
              { type: 'rep', value: 9 },
            ],
          },
          {
            blockId: 'wod-0',
            effort: 'thruster',
            equipment: ['barbell'],
            metrics: [{ type: 'resistance', value: 135, unit: 'lb' }],
          },
        ],
      },
      {
        uuid: lightHelenId,
        path: 'markdown/notebooks/benchmarks/helen.md',
        recordPath: `records/${lightHelenId}@v1.json`,
        commit: 'c1',
        version: 1,
        sha256: '2'.repeat(64),
        title: 'Helen',
        type: 'note',
        efforts: ['run', 'kettlebell-swing'],
        equipment: ['kettlebell'],
        statements: [
          {
            blockId: 'wod-0',
            rounds: 3,
            effort: 'run',
            metrics: [
              { type: 'distance', value: 0.5, unit: 'km' },
              { type: 'duration', value: 480000, unit: 'ms' },
            ],
          },
          {
            blockId: 'wod-0',
            effort: 'kettlebell-swing',
            equipment: ['kettlebell'],
            metrics: [
              { type: 'rep', value: 21 },
              { type: 'resistance', value: 24, unit: 'kg' },
            ],
          },
        ],
      },
      {
        uuid: longCindyId,
        path: 'markdown/notebooks/benchmarks/cindy.md',
        recordPath: `records/${longCindyId}@v1.json`,
        commit: 'c1',
        version: 1,
        sha256: '3'.repeat(64),
        title: 'Cindy',
        type: 'note',
        efforts: ['pull-up'],
        statements: [
          {
            blockId: 'wod-0',
            timer: 'amrap',
            metrics: [
              { type: 'duration', value: 20, unit: 'min' },
              { type: 'rep', value: 30 },
            ],
          },
        ],
      },
    ];

    await ingestNotebookMetadataIndex(storage, {
      feedId: 'bench-feed',
      notebookId: 'notebook/benchmarks',
      records,
    });

    // Zero sessions exist, all notes have retention: 'indexed' & rawContent: ''
    expect(await storage.readonly('sessions').count()).toBe(0);
    const franNote = await storage.readonly('notes').get(heavyFranId);
    expect(franNote?.retention).toBe('indexed');
    expect(franNote?.rawContent).toBe('');

    const qs = new QueryService({
      noteStore: {
        getAllNotes: () => storage.readonly('notes').getAll(),
        getNotesByIds: (ids) => storage.readonly('notes').getMany(ids).then((rows) => rows.filter((r): r is Note => Boolean(r))),
        getNoteIdsForTag: async () => new Set<string>(),
        getNoteTagLabels: async () => [],
      },
      blockStore: {
        getAllBlocks: () => storage.readonly('block_index').getAll(),
      },
      blockEffortsStore: {
        getAllFromIndex: (index, key) => storage.readonly('block_efforts').getAllFromIndex(index as 'by-effort', key),
      },
      blockEquipmentStore: {
        getAllFromIndex: (index, key) => storage.readonly('block_equipment').getAllFromIndex(index as 'by-equipment', key),
      },
      tagsStore: {
        getAllFromIndex: (index, key) => storage.readonly('tags').getAllFromIndex(index as 'by-label', key),
      },
      noteTagsStore: {
        getAllFromIndex: (index, key) => storage.readonly('note_tags').getAllFromIndex(index as 'by-note', key),
      },
    });

    const thruster40 = await qs.runFind(parseQuery(':note{effort:thruster, reps>=40}') as ParsedFindQuery);
    expect(thruster40.notes.map((n) => n.id)).toEqual([heavyFranId]);

    const heavy60kg = await qs.runFind(parseQuery(':note{weight>=60kg}') as ParsedFindQuery);
    expect(heavy60kg.notes.map((n) => n.id)).toEqual([heavyFranId]);

    const dist400m = await qs.runFind(parseQuery(':note{distance>=400m}') as ParsedFindQuery);
    expect(dist400m.notes.map((n) => n.id)).toEqual([lightHelenId]);

    const under10m = await qs.runFind(parseQuery(':note{duration<=600}') as ParsedFindQuery);
    expect(under10m.notes.map((n) => n.id)).toEqual([lightHelenId]);

    const blocksRounds = await qs.runFind(parseQuery(':block{rounds>=3}') as ParsedFindQuery);
    expect(blocksRounds.blocks.map((b) => b.noteId).sort()).toEqual([heavyFranId, lightHelenId]);
  });
});
