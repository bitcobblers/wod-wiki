import { describe, expect, it } from 'vitest';
import {
  MemoryFeedTree,
  applyNotebookIndexOverrides,
  applySeedChunk,
  checkUnpublishedFeedChanges,
  createParser,
  deleteScopedPropertyOverride,
  emptySeedMeta,
  getNotebookRulePrecedence,
  listScopedPropertyOverrides,
  materializeCachedRemoteRecord,
  prepareJournalSessionRun,
  promoteNoteToNotebooks,
  publishFeedFromStorage,
  reconcileNoteBlocks,
  removeFeedNotebookContent,
  resolveScopedPropertyCatalog,
  saveScopedPropertyOverride,
  setNotebookPublic,
  setNotebookRulePrecedence,
  type Note,
} from '../src/index';
import { compileSeedRow } from '../../tools/src/seedbuild/compiler';
import { SqlStorage, libsqlDatabase } from '@bitcobblers/wod-wiki-storage/sql';
import { createClient } from '@libsql/client';

function createRealSqlStorage(): SqlStorage {
  return new SqlStorage(libsqlDatabase(createClient({ url: ':memory:' })));
}

describe('Candidate 03 — Scoped Property Note Override Inheritance & Publish Promotion', () => {
  it('resolves defaults -> subscribed Feed Notebook overrides -> custom overrides on the same canonical slug, and supports choosing custom runtime vs source Notebook precedence', async () => {
    const storage = createRealSqlStorage();

    // 1. Seed read-only `defaults` primitive for 'thruster' (MET 6.0) via core feed
    const defaultThrusterMd = [
      '---',
      'id: effort-core-thruster',
      'slug: thruster',
      'label: Thruster',
      'aliases:',
      '  - thrusters',
      'baseAttributes:',
      '  met: 6.0',
      '---',
      '# Thruster (Default)',
      '',
    ].join('\n');
    const coreRow = compileSeedRow('markdown/efforts/weightlifting/thruster.md', defaultThrusterMd);
    const coreManifest = {
      schema: 9 as const,
      version: 1,
      builtAt: '2026-11-10T00:00:00Z',
      chunks: [{ id: 'efforts', path: 'chunks/efforts.00000001.json', sha256: '0'.repeat(64), bytes: 100, count: 1 }],
    };
    await applySeedChunk(storage, {
      chunkId: 'efforts',
      rows: [coreRow],
      manifest: coreManifest,
      expectedMeta: undefined,
      meta: {
        ...emptySeedMeta('seed:core'),
        seedVersion: 1,
        builtAt: coreManifest.builtAt,
        importedAt: 1000,
        tier: 'core',
        chunks: { efforts: { sha256: '0'.repeat(64) } },
      },
    });

    // 2. Subscribe to a peer Feed ('coach-kb') publishing 'notebook.kettlebell-wod' AND its own override of 'thruster' (MET 9.5)
    const feedThrusterMd = [
      '---',
      'id: effort-feed-thruster',
      'slug: thruster',
      'label: Double KB Thruster',
      'aliases:',
      '  - thrusters',
      'baseAttributes:',
      '  met: 9.5',
      '---',
      '# Double KB Thruster (Feed Override)',
      '',
    ].join('\n');
    const feedWorkoutMd = '# KB Fran\n\n```time\n21-15-9\n  Thrusters\n```\n';
    const feedEffortRow = compileSeedRow('markdown/efforts/thruster.md', feedThrusterMd);
    const feedNoteRow = compileSeedRow('markdown/notebooks/kettlebell-wod/kb-fran.md', feedWorkoutMd);
    const peerManifest = {
      schema: 9 as const,
      version: 1,
      builtAt: '2026-11-10T01:00:00Z',
      chunks: [
        { id: 'notebook.kettlebell-wod', path: 'chunks/notebook.kettlebell-wod.11111111.json', sha256: '1'.repeat(64), bytes: 100, count: 1, kind: 'notes' as const },
        { id: 'efforts', path: 'chunks/efforts.22222222.json', sha256: '2'.repeat(64), bytes: 100, count: 1 },
      ],
      notebooks: [
        {
          notebookId: 'notebook.kettlebell-wod',
          label: 'Kettlebell WOD',
          category: 'kettlebell-wod',
          indexPath: 'indexes/notebooks/notebook.kettlebell-wod.json',
          version: 1,
          commit: '',
          updatedAt: '2026-11-10T01:00:00Z',
          builtAt: '2026-11-10T01:00:00Z',
          sha256: '1'.repeat(64),
          bytes: 100,
          count: 1,
        },
      ],
    };
    const peerMeta1 = {
      ...emptySeedMeta('seed:coach-kb'),
      seedVersion: 1,
      builtAt: peerManifest.builtAt,
      importedAt: 2000,
      tier: 'imported' as const,
      chunks: { 'notebook.kettlebell-wod': { sha256: '1'.repeat(64) } },
    };
    await applySeedChunk(storage, {
      chunkId: 'notebook.kettlebell-wod',
      rows: [feedNoteRow],
      manifest: peerManifest,
      expectedMeta: undefined,
      meta: peerMeta1,
    });
    const peerMeta2 = {
      ...peerMeta1,
      chunks: {
        ...peerMeta1.chunks,
        efforts: { sha256: '2'.repeat(64) },
      },
    };
    await applySeedChunk(storage, {
      chunkId: 'efforts',
      rows: [feedEffortRow],
      manifest: peerManifest,
      expectedMeta: peerMeta1,
      meta: peerMeta2,
    });

    // 3. User ALSO creates a personal override of 'thruster' (MET 7.5) in `notebook/custom` on the SAME canonical slug 'thruster'
    const customThrusterMd = [
      '---',
      'slug: thruster',
      'label: Barbell Thruster (My Custom)',
      'aliases:',
      '  - thrusters',
      'baseAttributes:',
      '  met: 7.5',
      '---',
      '# My Custom Thruster',
      '',
    ].join('\n');
    await saveScopedPropertyOverride(storage, {
      targetNotebookId: 'notebook/custom',
      kind: 'effort',
      slug: 'thruster',
      rawContent: customThrusterMd,
    });

    // A) Pure defaults resolution -> MET 6.0
    const defaultsCat = await resolveScopedPropertyCatalog(storage, {
      notebookId: 'notebook/defaults',
    });
    expect(defaultsCat.referenceIndex.resolveEffort('thruster')?.baseAttributes.met).toBe(6.0);
    expect(defaultsCat.originByKey.get('effort:thruster')).toBe('notebook/defaults');

    // B) Ordinary user Journal workout -> uses user's `notebook/custom` override (MET 7.5) on exact slug 'thruster'
    const journalCat = await resolveScopedPropertyCatalog(storage, {
      notebookId: 'notebook/journal',
    });
    expect(journalCat.referenceIndex.resolveEffort('thruster')?.baseAttributes.met).toBe(7.5);
    expect(journalCat.originByKey.get('effort:thruster')).toBe('notebook/custom');

    // Parser resolves `Thrusters` in workout syntax directly against the scoped catalog!
    const parsedScript = createParser({
      references: journalCat.referenceIndex,
      tags: journalCat.tagIndex,
    }).read('21 Thrusters');
    expect(parsedScript.statements.length).toBeGreaterThan(0);

    // C) Linking/running KB Fran from subscribed `notebook/kettlebell-wod` (and its Journal run clone!):
    //    - Default ('source-first'): uses the subscribed Notebook's override (MET 9.5, Double KB Thruster)!
    //    - 'custom-runtime': user chooses to process runtime with their personal `notebook/custom` override (MET 7.5)!
    const allNotes = await storage.readonly('notes').getAll();
    const kbFranNote = allNotes.find((n) => n.sourcePath === 'markdown/notebooks/kettlebell-wod/kb-fran.md')!;
    expect(kbFranNote).toBeDefined();

    const feedNoteCat = await resolveScopedPropertyCatalog(storage, {
      note: kbFranNote,
      mode: 'source-first',
    });
    expect(feedNoteCat.referenceIndex.resolveEffort('thruster')?.baseAttributes.met).toBe(9.5);
    expect(feedNoteCat.originByKey.get('effort:thruster')).toBe('notebook/kettlebell-wod');

    // Run KB Fran -> creates Journal clone carrying provenance.sourceNotebookId = 'notebook/kettlebell-wod'
    const run = await prepareJournalSessionRun(storage, {
      noteId: kbFranNote.id,
      journalDate: '2026-11-10',
    });
    const cloneSourceFirst = await resolveScopedPropertyCatalog(storage, {
      note: run.note,
      mode: 'source-first',
    });
    expect(cloneSourceFirst.referenceIndex.resolveEffort('thruster')?.baseAttributes.met).toBe(9.5);

    const cloneCustomRuntime = await resolveScopedPropertyCatalog(storage, {
      note: run.note,
      mode: 'custom-runtime',
    });
    expect(cloneCustomRuntime.referenceIndex.resolveEffort('thruster')?.baseAttributes.met).toBe(7.5);

    await storage.close();
  });

  it('promotes referenced custom overrides into a user Notebook upon publish and emits them in the outbound Feed', async () => {
    const storage = createRealSqlStorage();

    // User creates an override in `notebook/custom` for `thruster` (MET 8.2)
    await saveScopedPropertyOverride(storage, {
      targetNotebookId: 'notebook/custom',
      kind: 'effort',
      slug: 'thruster',
      rawContent: [
        '---',
        'slug: thruster',
        'label: Heavy Pause Thruster',
        'aliases:',
        '  - thrusters',
        'baseAttributes:',
        '  met: 8.2',
        '---',
        '# Heavy Pause Thruster',
        '',
      ].join('\n'),
    });

    // User creates a Journal workout referencing `Thrusters` and promotes it to `notebook/competition-prep`
    const wodRaw = '# Heavy 15\n\n```time\n15 Thrusters 135lb\n```\n';
    const blocks = reconcileNoteBlocks(wodRaw, { sourceRevision: 1 });
    const wod = Object.values(blocks)[0]!;
    const note: Note = {
      id: '01950000-0000-7000-8000-000000000301',
      title: 'Heavy 15',
      rawContent: wodRaw,
      sourceRevision: 1,
      blocks,
      createdAt: 1000,
      type: 'journal',
      seedOrigin: 'user',
    };
    await storage.transaction(['notes', 'block_revisions'], 'readwrite', async (tx) => {
      await tx.readwrite('notes').put(note);
      await tx.readwrite('block_revisions').put({
        noteId: note.id,
        blockId: wod.id,
        version: 1,
        kind: 'wod',
        rawContent: wodRaw.slice(wod.from, wod.to),
        savedAt: 1000,
        dialect: 'time',
      });
    });

    await promoteNoteToNotebooks(storage, {
      noteId: note.id,
      notebookIds: ['notebook/competition-prep'],
    });
    await setNotebookPublic(storage, 'notebook/competition-prep', true);

    const tree = new MemoryFeedTree();
    const published = await publishFeedFromStorage(storage, tree, {
      layout: 'feed',
      name: 'Competition Prep Feed',
      promoteGlobalOverrides: true,
    });

    // 1. The referenced `thruster` override from `notebook/custom` was promoted to `notebook/competition-prep`
    const promotedOverrides = await storage
      .readonly('property_overrides')
      .getAllFromIndex('by-notebook', 'notebook/competition-prep');
    expect(promotedOverrides.map((o) => `${o.kind}:${o.slug}`)).toContain('effort:thruster');

    // 2. And emitted into the outbound Feed (`markdown/efforts/thruster.md` + `efforts` chunk in manifest)!
    expect(published.manifest.chunks.some((c) => c.id === 'efforts')).toBe(true);
    const emittedEffortMd = new TextDecoder().decode(await tree.read('markdown/efforts/thruster.md'));
    expect(emittedEffortMd).toContain('Heavy Pause Thruster');
    expect(emittedEffortMd).toContain('8.2');

    await storage.close();
  });

  it('deleteScopedPropertyOverride removes the override row and backing owner note so resolution reverts to defaults (WW-175)', async () => {
    const storage = createRealSqlStorage();
    const overrideMd = [
      '---',
      'slug: rowing',
      'label: Custom Rowing Override',
      'aliases:',
      '  - row',
      'baseAttributes:',
      '  met: 9.4',
      '---',
      '# Custom Rowing Override',
      '',
    ].join('\n');

    const saved = await saveScopedPropertyOverride(storage, {
      targetNotebookId: 'notebook/custom',
      kind: 'effort',
      slug: 'rowing',
      rawContent: overrideMd,
    });
    expect(await listScopedPropertyOverrides(storage, { kind: 'effort', slug: 'rowing' })).toHaveLength(1);
    expect(await storage.readonly('notes').get(saved.ownerNoteId)).toBeDefined();

    const removed = await deleteScopedPropertyOverride(storage, {
      targetNotebookId: 'notebook/custom',
      kind: 'effort',
      slug: 'rowing',
    });
    expect(removed.deleted).toBe(true);
    expect(await listScopedPropertyOverrides(storage, { kind: 'effort', slug: 'rowing' })).toHaveLength(0);
    expect(await storage.readonly('notes').get(saved.ownerNoteId)).toBeUndefined();

    // Idempotent second call returns deleted: false
    const second = await deleteScopedPropertyOverride(storage, {
      targetNotebookId: 'notebook/custom',
      kind: 'effort',
      slug: 'rowing',
    });
    expect(second.deleted).toBe(false);

    await storage.close();
  });

  it('listScopedPropertyOverrides normalizes slug casing and notebookId (WW-175)', async () => {
    const storage = createRealSqlStorage();
    await saveScopedPropertyOverride(storage, {
      targetNotebookId: 'notebook/custom',
      kind: 'effort',
      slug: 'Kettlebell-Swing',
      rawContent: '---\nslug: kettlebell-swing\nlabel: KB Swing\nbaseAttributes:\n  met: 10\n---\n',
    });

    const found = await listScopedPropertyOverrides(storage, {
      kind: 'effort',
      slug: '  Kettlebell-Swing ',
    });
    expect(found).toHaveLength(1);
    expect(found[0]?.notebookId).toBe('notebook/custom');

    const byNotebook = await listScopedPropertyOverrides(storage, {
      notebookId: 'custom',
      kind: 'effort',
      slug: 'kettlebell-swing',
    });
    expect(byNotebook).toHaveLength(1);

    await storage.close();
  });

  it('enforces 4-layer global-first default precedence, supports notebook-first opt-in, exposes layersByKey/shadowedByKey, and resolves all 4 property kinds', async () => {
    const storage = createRealSqlStorage();

    // Seed a Layer 0 `notebook/defaults` effort so all 3 defined tiers appear in layersByKey
    await storage.readwrite('efforts').put({
      id: 'effort-default-burpee',
      slug: 'burpee',
      label: 'Burpee (Default)',
      aliases: ['burpees'],
      baseAttributes: { met: 8.0 },
      registrySource: 'bundled',
      ownerNoteId: 'effort/burpee',
      sourceId: 'efforts',
    });

    // Global overrides via `'global'` alias across effort, equipment, tag, tag-type
    await saveScopedPropertyOverride(storage, {
      targetNotebookId: 'global',
      kind: 'effort',
      slug: 'burpee',
      rawContent: '---\nslug: burpee\nlabel: Global Burpee\nbaseAttributes:\n  met: 10.5\n---\n',
    });
    await saveScopedPropertyOverride(storage, {
      targetNotebookId: 'global',
      kind: 'equipment',
      slug: 'kettlebell',
      rawContent: '---\ntype: equipment\nslug: kettlebell\nlabel: Competition Kettlebell\n---\n',
    });
    await saveScopedPropertyOverride(storage, {
      targetNotebookId: 'global',
      kind: 'tag',
      slug: 'heavy',
      category: 'intensity',
      rawContent: '---\ntype: tag\nslug: heavy\nlabel: heavy\ncategory: intensity\nmetrics.rpe: 9\n---\n',
    });
    await saveScopedPropertyOverride(storage, {
      targetNotebookId: 'global',
      kind: 'tag-type',
      slug: 'intensity',
      rawContent: '---\ntype: tag-type\nslug: intensity\nlabel: Intensity Global\ncolor: "#ef4444"\n---\n',
    });

    // Subscribed feed notebook override on `burpee`
    await applyNotebookIndexOverrides(storage, {
      feedId: 'sport-hyrox',
      notebookId: 'notebook/hyrox',
      importedAt: Date.now(),
      overrides: [
        {
          kind: 'effort',
          slug: 'burpee',
          label: 'HYROX Burpee Broad Jump',
          rawContent: '---\nslug: burpee\nlabel: HYROX Burpee Broad Jump\nbaseAttributes:\n  met: 9.2\n---\n',
        },
      ],
    });

    // 1. Default mode is `'global-first'`: Global wins & shadows notebook/hyrox
    expect(await getNotebookRulePrecedence(storage, 'notebook/hyrox')).toBe('global-first');
    const globalWins = await resolveScopedPropertyCatalog(storage, { notebookId: 'notebook/hyrox' });
    expect(globalWins.originByKey.get('effort:burpee')).toBe('notebook/custom');
    expect(globalWins.shadowedByKey.get('effort:burpee')).toEqual(['notebook/hyrox']);
    expect(globalWins.layersByKey.get('effort:burpee')?.map((l) => l.tier)).toEqual([
      'default',
      'feed-notebook',
      'global',
    ]);
    expect(globalWins.originByKey.get('equipment:kettlebell')).toBe('notebook/custom');
    expect(globalWins.originByKey.get('tag:heavy')).toBe('notebook/custom');
    expect(globalWins.originByKey.get('tag-type:intensity')).toBe('notebook/custom');

    // 2. Opting into `'notebook-first'` makes notebook/hyrox win over Global
    await setNotebookRulePrecedence(storage, 'notebook/hyrox', 'notebook-first');
    expect(await getNotebookRulePrecedence(storage, 'notebook/hyrox')).toBe('notebook-first');
    const notebookWins = await resolveScopedPropertyCatalog(storage, {
      notebookId: 'notebook/hyrox',
      mode: 'notebook-first',
    });
    expect(notebookWins.originByKey.get('effort:burpee')).toBe('notebook/hyrox');
    expect(notebookWins.shadowedByKey.get('effort:burpee')).toEqual(['notebook/custom']);

    // 3. Removing feed notebook content cleans up its `property_overrides`
    await removeFeedNotebookContent(storage, 'sport-hyrox', 'notebook/hyrox');
    expect(
      await listScopedPropertyOverrides(storage, { notebookId: 'notebook/hyrox', kind: 'effort', slug: 'burpee' }),
    ).toHaveLength(0);

    await storage.close();
  });

  it('does not leak global or private-notebook overrides on default publish, keeps checkUnpublishedFeedChanges read-only, and persists tags on cached materialization', async () => {
    const storage = createRealSqlStorage();

    await saveScopedPropertyOverride(storage, {
      targetNotebookId: 'global',
      kind: 'effort',
      slug: 'thruster',
      rawContent: '---\nslug: thruster\nlabel: Secret Global Thruster\nbaseAttributes:\n  met: 11.1\n---\n',
    });
    await saveScopedPropertyOverride(storage, {
      targetNotebookId: 'notebook/private-lab',
      kind: 'equipment',
      slug: 'sandbag',
      rawContent: '---\ntype: equipment\nslug: sandbag\nlabel: Private Lab Sandbag\n---\n',
    });

    const wodRaw = '# Public Day\n\n```time\n10 Thrusters\n```\n';
    const blocks = reconcileNoteBlocks(wodRaw, { sourceRevision: 1 });
    await storage.readwrite('notes').put({
      id: '01950000-0000-7000-8000-000000000401',
      title: 'Public Day',
      rawContent: wodRaw,
      sourceRevision: 1,
      blocks,
      createdAt: 1000,
      type: 'journal',
      seedOrigin: 'user',
    } satisfies Note);
    await promoteNoteToNotebooks(storage, {
      noteId: '01950000-0000-7000-8000-000000000401',
      notebookIds: ['notebook/public-demo'],
    });
    await setNotebookPublic(storage, 'notebook/public-demo', true);

    // checkUnpublishedFeedChanges must NOT mutate `property_overrides`
    await checkUnpublishedFeedChanges(storage, new MemoryFeedTree());
    expect(
      await listScopedPropertyOverrides(storage, { notebookId: 'notebook/public-demo' }),
    ).toHaveLength(0);

    // Default publish (promoteGlobalOverrides omitted) must NOT leak global or private overrides
    const tree = new MemoryFeedTree();
    const published = await publishFeedFromStorage(storage, tree, { layout: 'feed', name: 'Safe Feed' });
    expect(published.manifest.chunks.some((c) => c.id === 'efforts')).toBe(false);
    expect(published.manifest.chunks.some((c) => c.id === 'equipment')).toBe(false);

    // materializeCachedRemoteRecord persists typed tags & note_tags links
    const seedRow = compileSeedRow(
      'markdown/notebooks/remote/remote-1.md',
      '---\ntitle: Remote Heavy Day\nequipment: [kettlebell]\n---\n\n```time\n5 swings #heavy\n```\n',
    );
    const mat = await materializeCachedRemoteRecord(storage, {
      feedId: 'peer-feed',
      notebookId: 'notebook/remote',
      seedRow,
    });
    const noteTags = await storage.readonly('note_tags').getAllFromIndex('by-note', mat.id);
    expect(noteTags.length).toBeGreaterThan(0);

    await storage.close();
  });

  it('WW-235: removing personal override on a user custom effort/equipment preserves the canonical definition note and store row', async () => {
    const storage = createRealSqlStorage();
    const effortMd = [
      '---',
      'slug: qa-probe-ww235',
      'label: QA Probe WW235',
      'baseAttributes:',
      '  met: 9.1',
      '---',
      '# QA Probe WW235',
      '',
    ].join('\n');

    await saveScopedPropertyOverride(storage, {
      targetNotebookId: 'notebook/custom',
      kind: 'effort',
      slug: 'qa-probe-ww235',
      rawContent: effortMd,
    });

    // Both override note and efforts store row exist
    expect(await storage.readonly('notes').get('override/custom/effort/qa-probe-ww235')).toBeDefined();
    expect(await storage.readonly('efforts').get('qa-probe-ww235')).toBeDefined();

    // Removing the personal override must NOT delete the custom effort definition:
    // it promotes the definition into canonical `effort/<slug>`.
    const removed = await deleteScopedPropertyOverride(storage, {
      targetNotebookId: 'notebook/custom',
      kind: 'effort',
      slug: 'qa-probe-ww235',
    });
    expect(removed.deleted).toBe(true);
    expect(await listScopedPropertyOverrides(storage, { kind: 'effort', slug: 'qa-probe-ww235' })).toHaveLength(0);
    expect(await storage.readonly('notes').get('effort/qa-probe-ww235')).toBeDefined();
    const preserved = await storage.readonly('efforts').get('qa-probe-ww235');
    expect(preserved?.registrySource).toBe('user');
    expect(preserved?.ownerNoteId).toBe('effort/qa-probe-ww235');

    // Legacy override-only custom equipment row without a base note is also promoted instead of deleted
    await storage.readwrite('notes').put({
      id: 'override/custom/equipment/legacy-club',
      title: 'Legacy Club',
      rawContent: '---\ntype: equipment\nslug: legacy-club\nlabel: Legacy Club\n---\n# Legacy Club\n',
      type: 'equipment',
      sourceRevision: 1,
      blocks: {},
      createdAt: 1000,
      notebookId: 'notebook/custom',
      notebookIds: ['notebook/custom'],
      seedOrigin: 'user',
    } satisfies Note);
    await storage.readwrite('equipment').put({
      id: 'eq-legacy-club',
      slug: 'legacy-club',
      label: 'Legacy Club',
      aliases: [],
      registrySource: 'user',
      ownerNoteId: 'override/custom/equipment/legacy-club',
      sourceId: 'notebook/custom',
    });
    await storage.readwrite('property_overrides').put({
      id: 'notebook/custom:equipment:legacy-club',
      notebookId: 'notebook/custom',
      kind: 'equipment',
      slug: 'legacy-club',
      label: 'Legacy Club',
      ownerNoteId: 'override/custom/equipment/legacy-club',
      rawContent: '---\ntype: equipment\nslug: legacy-club\nlabel: Legacy Club\n---\n# Legacy Club\n',
      updatedAt: 1000,
    });

    await deleteScopedPropertyOverride(storage, {
      targetNotebookId: 'notebook/custom',
      kind: 'equipment',
      slug: 'legacy-club',
    });
    expect(await storage.readonly('notes').get('equipment/legacy-club')).toBeDefined();
    const preservedEq = await storage.readonly('equipment').get('legacy-club');
    expect(preservedEq?.registrySource).toBe('user');
    expect(preservedEq?.ownerNoteId).toBe('equipment/legacy-club');

    await storage.close();
  });

  it('WW-270/WW-276: resolveScopedPropertyCatalog preserves canonical owning note rawContent for user-owned efforts and equipment in global-first and notebook-first modes', async () => {
    const storage = createRealSqlStorage();

    const rawEffort = [
      '---',
      'id: effort-user-qa-empty-body',
      'slug: qa-empty-body',
      'label: QA Empty Body',
      'registrySource: user',
      'customNoteMeta: keep-verbatim',
      'baseAttributes:',
      '  met: 6.5',
      '---',
      '',
    ].join('\n');

    const rawEquipment = [
      '---',
      'type: equipment',
      'id: equipment-user-qa-sled',
      'slug: qa-sled',
      'label: QA Sled',
      'registrySource: user',
      'customEquipmentMeta: preserve-me',
      '---',
      '',
    ].join('\n');

    await storage.readwrite('notes').put({
      id: 'effort/qa-empty-body',
      title: 'QA Empty Body',
      rawContent: rawEffort,
      type: 'effort',
      sourceRevision: 1,
      blocks: {},
      createdAt: 1000,
      seedOrigin: 'user',
    } satisfies Note);
    await storage.readwrite('efforts').put({
      id: 'effort-user-qa-empty-body',
      slug: 'qa-empty-body',
      label: 'QA Empty Body',
      aliases: [],
      baseAttributes: { met: 6.5 },
      registrySource: 'user',
      ownerNoteId: 'effort/qa-empty-body',
      sourceId: 'efforts',
    });

    await storage.readwrite('notes').put({
      id: 'equipment/qa-sled',
      title: 'QA Sled',
      rawContent: rawEquipment,
      type: 'equipment',
      sourceRevision: 1,
      blocks: {},
      createdAt: 1000,
      seedOrigin: 'user',
    } satisfies Note);
    await storage.readwrite('equipment').put({
      id: 'equipment-user-qa-sled',
      slug: 'qa-sled',
      label: 'QA Sled',
      aliases: [],
      registrySource: 'user',
      ownerNoteId: 'equipment/qa-sled',
      sourceId: 'equipment',
    });

    for (const mode of ['global-first', 'notebook-first'] as const) {
      const resolved = await resolveScopedPropertyCatalog(storage, {
        notebookId: 'notebook/training',
        mode,
      });

      const effortLayers = resolved.layersByKey.get('effort:qa-empty-body') ?? [];
      expect(effortLayers).toHaveLength(1);
      expect(effortLayers[0]!.readOnly).toBe(false);
      expect(effortLayers[0]!.rawContent).toBe(rawEffort);
      expect(effortLayers[0]!.rawContent).toContain('id: effort-user-qa-empty-body');
      expect(effortLayers[0]!.rawContent).toContain('customNoteMeta: keep-verbatim');

      const eqLayers = resolved.layersByKey.get('equipment:qa-sled') ?? [];
      expect(eqLayers).toHaveLength(1);
      expect(eqLayers[0]!.readOnly).toBe(false);
      expect(eqLayers[0]!.rawContent).toBe(rawEquipment);
      expect(eqLayers[0]!.rawContent).toContain('id: equipment-user-qa-sled');
      expect(eqLayers[0]!.rawContent).toContain('customEquipmentMeta: preserve-me');
    }

    await storage.close();
  });
});
