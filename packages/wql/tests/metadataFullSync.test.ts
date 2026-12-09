import { describe, expect, it, vi } from 'vitest';
import type {
  BlockEffort,
  BlockEquipment,
  BlockIndexRow,
  FeedNotebookCatalogRow,
  Note,
} from '@bitcobblers/wod-wiki-core';
import {
  parseQuery,
  serialize,
  QueryService,
  type ParsedFindQuery,
  type QueryServiceStores,
} from '../src/index';

const T0 = Date.UTC(2026, 11, 1, 12, 0, 0);

function find(q: string): ParsedFindQuery {
  const parsed = parseQuery(q);
  if (parsed.error || parsed.family !== 'find') {
    throw new Error(`Expected valid find query for "${q}", got: ${parsed.error ?? parsed.family}`);
  }
  return parsed;
}

function makeNote(id: string, extra: Partial<Note> = {}): Note {
  return {
    id,
    title: id,
    rawContent: '',
    sourceRevision: 1,
    blocks: {},
    createdAt: T0,
    ...extra,
  };
}

describe('Phase 2/3 WQL metadata-full filtering and hidden system notebooks', () => {
  it('excludes hidden system notebooks from default :notebook{} containers while allowing explicit filters', async () => {
    const catalogNotebooks: FeedNotebookCatalogRow[] = [
      { id: 'notebook/journal', feedId: 'core', feedLabel: 'Core', chunkId: 'notebook.journal', slug: 'journal', label: 'Journal', count: 2, subscribed: true, installed: true, origin: 'default' },
      { id: 'notebook/playground', feedId: 'core', feedLabel: 'Core', chunkId: 'notebook.playground', slug: 'playground', label: 'Playground', count: 1, subscribed: true, installed: true, origin: 'default' },
      { id: 'notebook/defaults', feedId: 'core', feedLabel: 'Core', chunkId: 'notebook.defaults', slug: 'defaults', label: 'Defaults', count: 20, subscribed: true, installed: true, origin: 'default' },
      { id: 'notebook/custom', feedId: 'local', feedLabel: 'Yours', chunkId: 'notebook.custom', slug: 'custom', label: 'Custom', count: 1, subscribed: true, installed: true, origin: 'user' },
      { id: 'core:notebook.guides', feedId: 'core', feedLabel: 'Core', chunkId: 'notebook.guides', slug: 'guides', label: 'Guides', count: 5, subscribed: true, installed: true, origin: 'feed' },
      { id: 'core:notebook.efforts', feedId: 'core', feedLabel: 'Core', chunkId: 'notebook.efforts', slug: 'efforts', label: 'Efforts', count: 50, subscribed: true, installed: true, origin: 'feed' },
      { id: 'core:notebook.equipment', feedId: 'core', feedLabel: 'Core', chunkId: 'notebook.equipment', slug: 'equipment', label: 'Equipment', count: 15, subscribed: true, installed: true, origin: 'feed' },
      { id: 'core:notebook.dashboards', feedId: 'core', feedLabel: 'Core', chunkId: 'notebook.dashboards', slug: 'dashboards', label: 'Dashboards', count: 3, subscribed: true, installed: true, origin: 'feed' },
      { id: 'notebook/my-strength', feedId: 'local', feedLabel: 'Yours', chunkId: 'notebook.my-strength', slug: 'my-strength', label: 'My Strength', count: 4, subscribed: true, installed: true, origin: 'user', public: false },
      { id: 'community:notebook.girls', feedId: 'community', feedLabel: 'Community', chunkId: 'notebook.girls', slug: 'girls', label: 'The Girls', count: 10, subscribed: true, installed: true, origin: 'feed' },
    ];

    const svc = new QueryService({
      feedCatalogStore: {
        getAllFeeds: async () => [],
        getAllNotebooks: async () => catalogNotebooks,
      },
    } as unknown as QueryServiceStores);

    const def = await svc.runFind(find(':notebook{}'));
    expect(def.notes.map((n) => n.id)).toEqual([
      'notebook/journal',
      'notebook/playground',
      'notebook/my-strength',
      'feed-notebook/community/girls',
    ]);

    const wildcardAll = await svc.runFind(find(':notebook{notebook:*}'));
    expect(wildcardAll.notes.map((n) => n.id)).toEqual([
      'notebook/journal',
      'notebook/playground',
      'notebook/my-strength',
      'feed-notebook/community/girls',
    ]);

    // Explicit filter on a hidden system notebook still resolves cleanly
    const explicitDefaults = await svc.runFind(find(':notebook{notebook:defaults}'));
    expect(explicitDefaults.notes.map((n) => n.id)).toEqual(['notebook/defaults']);

    const explicitGuides = await svc.runFind(find(':notebook{notebook:guides}'));
    expect(explicitGuides.notes.map((n) => n.id)).toEqual(['feed-notebook/core/guides']);
  });

  it('filters all isSystemNoteKind rows from default :note{} queries unless explicitly filtered by type: or dedicated targets', async () => {
    const notes: Note[] = [
      makeNote('workout-1', { title: 'Fran', type: 'note', notebookId: 'notebook/journal' }),
      makeNote('journal-1', { title: 'Daily Log', type: 'journal', notebookId: 'notebook/journal' }),
      makeNote('eff-1', { title: 'Thruster', type: 'effort', notebookId: 'notebook/defaults' }),
      makeNote('eq-1', { title: 'Barbell', type: 'equipment', notebookId: 'notebook/defaults' }),
      makeNote('tag-1', { title: 'For Time', type: 'tag', notebookId: 'notebook/defaults' }),
      makeNote('tagtype-1', { title: 'Domain', type: 'tag-type', notebookId: 'notebook/defaults' }),
      makeNote('guide-1', { title: 'WQL Guide', type: 'guide', notebookId: 'notebook/guides' }),
      makeNote('dash-1', { title: 'PR Board', type: 'dashboard', notebookId: 'notebook/dashboards' }),
    ];

    const svc = new QueryService({
      noteStore: {
        getAllNotes: async () => notes,
        getNoteIdsForTag: async () => new Set(),
        getNoteTagLabels: async () => [],
      },
      blockStore: { getAllBlocks: async () => [] },
    });

    const defaultNotes = await svc.runFind(find(':note{}'));
    expect(defaultNotes.notes.map((n) => n.id).sort()).toEqual(['journal-1', 'workout-1']);

    const guidesExplicit = await svc.runFind(find(':note{type:guide}'));
    expect(guidesExplicit.notes.map((n) => n.id)).toEqual(['guide-1']);

    const tagTypesExplicit = await svc.runFind(find(':note{type:tag-type}'));
    expect(tagTypesExplicit.notes.map((n) => n.id)).toEqual(['tagtype-1']);

    const dashboardsExplicit = await svc.runFind(find(':note{type:dashboard}'));
    expect(dashboardsExplicit.notes.map((n) => n.id)).toEqual(['dash-1']);
  });

  it('uses getRemoteNotebookNotes only for unsubscribed notebook previews, never for subscribed notebooks', async () => {
    const getRemoteNotebookNotes = vi.fn(async (slug: string): Promise<Note[]> => [
      makeNote(`remote:community:${slug}-1`, {
        title: 'Remote Unsubscribed WOD',
        type: 'note',
        tags: ['conditioning'],
        notebookId: `notebook/${slug}`,
        retention: 'indexed',
      }),
    ]);

    const catalog: FeedNotebookCatalogRow[] = [
      {
        id: 'community:notebook.subscribed-kb',
        feedId: 'community',
        feedLabel: 'Community',
        chunkId: 'notebook.subscribed-kb',
        slug: 'subscribed-kb',
        label: 'Subscribed KB',
        count: 1,
        subscribed: true,
        installed: true,
        origin: 'feed',
      },
      {
        id: 'community:notebook.unsubscribed-hyrox',
        feedId: 'community',
        feedLabel: 'Community',
        chunkId: 'notebook.unsubscribed-hyrox',
        slug: 'unsubscribed-hyrox',
        label: 'Unsubscribed HYROX',
        count: 1,
        subscribed: false,
        installed: false,
        origin: 'feed',
      },
    ];

    const svc = new QueryService({
      noteStore: {
        getAllNotes: async () => [],
        getNoteIdsForTag: async () => new Set(),
        getNoteTagLabels: async () => [],
      },
      blockStore: { getAllBlocks: async () => [] },
      feedCatalogStore: {
        getAllFeeds: async () => [],
        getAllNotebooks: async () => catalog,
        getRemoteNotebookNotes,
      },
      isNotebookSubscribed: (_feedId, chunkId) => chunkId === 'notebook.subscribed-kb',
    });

    // Subscribed notebook with 0 matching local rows must NOT hit getRemoteNotebookNotes
    const subEmpty = await svc.runFind(find(':note{notebook:subscribed-kb}'));
    expect(subEmpty.notes).toEqual([]);
    expect(getRemoteNotebookNotes).not.toHaveBeenCalled();

    // Unsubscribed notebook falls back cleanly to getRemoteNotebookNotes
    const unsubPreview = await svc.runFind(find(':note{notebook:unsubscribed-hyrox}'));
    expect(unsubPreview.notes.map((n) => n.id)).toEqual(['remote:community:unsubscribed-hyrox-1']);
    expect(getRemoteNotebookNotes).toHaveBeenCalledTimes(1);
    expect(getRemoteNotebookNotes).toHaveBeenCalledWith('unsubscribed-hyrox', undefined);
  });

  it('queries indexed metadata-full stubs and out-of-phase cached notes across :note{} and :block{}', async () => {
    const stubNote = makeNote('stub-uuid-1', {
      title: 'Simple & Sinister',
      rawContent: '',
      sourceRevision: 2,
      blocks: {},
      type: 'note',
      tags: ['format:emom', 'equipment:kettlebell'],
      notebookId: 'notebook/kettlebell',
      notebookIds: ['notebook/kettlebell'],
      feedOrigin: 'feed',
      feedSourceId: 'kb-feed',
      seedOrigin: 'seed',
      seedChunkId: 'notebook.kettlebell',
      retention: 'indexed',
    });

    const outOfPhaseCached = makeNote('cached-uuid-2', {
      title: 'Armor Building Complex v2',
      rawContent: '# Armor Building Complex\n```wod\n5:00 EMOM\n```\n',
      sourceRevision: 2,
      bodyVersion: 1,
      blocks: {},
      type: 'note',
      tags: ['equipment:kettlebell'],
      notebookId: 'notebook/kettlebell',
      notebookIds: ['notebook/kettlebell'],
      feedOrigin: 'feed',
      feedSourceId: 'kb-feed',
      seedOrigin: 'seed',
      seedChunkId: 'notebook.kettlebell',
      retention: 'cached',
    });

    const blockRows: BlockIndexRow[] = [
      {
        id: 'stub-uuid-1:b0',
        noteId: 'stub-uuid-1',
        blockId: 'b0',
        blockVersion: 1,
        sourceRevision: 2,
        from: 0,
        to: 18,
        position: 0,
        dataType: 'wod',
        rawContent: '10:00 EMOM kettlebell-swing',
        noteTitle: 'Simple & Sinister',
        createdAt: T0,
        isStatic: true,
        notebookId: 'notebook/kettlebell',
      },
      {
        id: 'cached-uuid-2:b0',
        noteId: 'cached-uuid-2',
        blockId: 'b0',
        blockVersion: 1,
        sourceRevision: 2,
        from: 0,
        to: 12,
        position: 0,
        dataType: 'wod',
        rawContent: '5:00 EMOM clean',
        noteTitle: 'Armor Building Complex v2',
        createdAt: T0,
        isStatic: true,
        notebookId: 'notebook/kettlebell',
      },
    ];

    const effortRows: BlockEffort[] = [
      {
        id: 'stub-uuid-1:b0:kettlebell-swing',
        noteId: 'stub-uuid-1',
        blockId: 'b0',
        effortSlug: 'kettlebell-swing',
        isStatic: true,
        createdAt: T0,
      },
    ];
    const equipmentRows: BlockEquipment[] = [
      {
        id: 'stub-uuid-1:b0:kettlebell',
        noteId: 'stub-uuid-1',
        blockId: 'b0',
        equipmentSlug: 'kettlebell',
        isStatic: true,
        createdAt: T0,
      },
    ];

    const svc = new QueryService({
      noteStore: {
        getAllNotes: async () => [stubNote, outOfPhaseCached],
        getNotesByIds: async (ids) => [stubNote, outOfPhaseCached].filter((n) => ids.includes(n.id)),
        getNoteIdsForTag: async (label) => new Set(label === 'emom' ? ['stub-uuid-1'] : []),
        getNoteTagLabels: async () => [],
      },
      blockStore: { getAllBlocks: async () => blockRows },
      blockEffortsStore: {
        getAllFromIndex: async (_idx, key) => effortRows.filter((r) => r.effortSlug === key),
      },
      blockEquipmentStore: {
        getAllFromIndex: async (_idx, key) => equipmentRows.filter((r) => r.equipmentSlug === key),
      },
      tagsStore: {
        getAllFromIndex: async () => [{ id: 'tag-eq-kb', label: 'kettlebell', type: 'equipment', createdAt: T0 }],
      },
      noteTagsStore: {
        getAllFromIndex: async () => [{ id: 'nt-1', noteId: 'stub-uuid-1', tagId: 'tag-eq-kb' }],
      },
    });

    const byEffort = await svc.runFind(find(':note{effort:kettlebell-swing}'));
    expect(byEffort.notes.map((n) => n.id)).toEqual(['stub-uuid-1']);

    const byEquipment = await svc.runFind(find(':note{equipment:kettlebell}'));
    expect(byEquipment.notes.map((n) => n.id)).toEqual(['stub-uuid-1']);

    const blocksRes = await svc.runFind(find(':block{notebook:kettlebell}'));
    expect(blocksRes.blocks.map((b) => b.id).sort()).toEqual(['cached-uuid-2:b0', 'stub-uuid-1:b0']);
  });
});

describe('Phase 4 WQL prescribed CodeStatement metric comparisons on lazy indexed notes', () => {
  it('parses, validates, serializes, and binds prescribed metric comparison filters cleanly', () => {
    const q1 = parseQuery(':note{effort:thruster, reps>=40, weight>=135lb}');
    expect(q1.error).toBeUndefined();
    expect(q1.advisories).toBeUndefined();
    if (q1.family !== 'find') throw new Error('expected find query');
    expect(q1.filters).toEqual([
      { key: 'effort', negate: false, values: [{ value: 'thruster', wildcard: false }] },
      { key: 'reps', negate: false, operator: '>=', values: [{ value: '40', wildcard: false }] },
      { key: 'weight', negate: false, operator: '>=', values: [{ value: '135lb', wildcard: false }] },
    ]);
    expect(serialize(q1)).toBe(':note{effort:thruster,reps>=40,weight>=135lb}');
    expect(parseQuery(serialize(q1)).error).toBeUndefined();

    // Spaces around operator and between number and unit
    const spaced = parseQuery(':block{weight >= 62.5 kg, duration <= 10:00}');
    expect(spaced.error).toBeUndefined();
    expect(spaced.advisories).toBeUndefined();
    if (spaced.family !== 'find') throw new Error('expected find query');
    expect(spaced.filters[0]?.operator).toBe('>=');
    expect(spaced.filters[0]?.values[0]?.value).toBe('62.5 kg');
    expect(spaced.filters[1]?.operator).toBe('<=');
    expect(spaced.filters[1]?.values[0]?.value).toBe('10:00');

    // Invalid comparison forms error clearly
    expect(parseQuery(':note{!reps>=40}').error).toContain("Negation '!'");
    expect(parseQuery(':note{reps>=abc}').error).toContain('Invalid comparison value');
    expect(parseQuery('sum:totalVolume{reps>=40}').error).toContain('only supported on :note and :block');
  });

  it('evaluates reps, load, weight (lb<->kg), rounds, distance (m<->km), and duration/time (ms/min/s/mm:ss) on lazy indexed stubs with 0 Sessions', async () => {
    const franLazy = makeNote('lazy-fran', {
      title: 'Fran',
      rawContent: '',
      retention: 'indexed',
      notebookId: 'notebook/benchmarks',
      feedOrigin: 'feed',
      feedSourceId: 'bench-feed',
      seedOrigin: 'seed',
      seedChunkId: 'notebook.benchmarks',
    });
    const heavyDeadliftLazy = makeNote('lazy-dl', {
      title: 'Heavy Deadlift',
      rawContent: '',
      retention: 'indexed',
      notebookId: 'notebook/strength',
      feedOrigin: 'feed',
      feedSourceId: 'bench-feed',
      seedOrigin: 'seed',
      seedChunkId: 'notebook.strength',
    });
    const helenLazy = makeNote('lazy-helen', {
      title: 'Helen',
      rawContent: '',
      retention: 'indexed',
      notebookId: 'notebook/benchmarks',
      feedOrigin: 'feed',
      feedSourceId: 'bench-feed',
      seedOrigin: 'seed',
      seedChunkId: 'notebook.benchmarks',
    });
    const sprintLazy = makeNote('lazy-sprint', {
      title: 'Short EMOM',
      rawContent: '',
      retention: 'indexed',
      notebookId: 'notebook/conditioning',
      feedOrigin: 'feed',
      feedSourceId: 'bench-feed',
      seedOrigin: 'seed',
      seedChunkId: 'notebook.conditioning',
    });
    const splitMismatchLazy = makeNote('lazy-split', {
      title: 'Split Effort Mismatch',
      rawContent: '',
      retention: 'indexed',
      notebookId: 'notebook/benchmarks',
      feedOrigin: 'feed',
      feedSourceId: 'bench-feed',
      seedOrigin: 'seed',
      seedChunkId: 'notebook.benchmarks',
    });

    const blockRows: BlockIndexRow[] = [
      {
        id: 'lazy-fran:b0',
        noteId: 'lazy-fran',
        blockId: 'b0',
        blockVersion: 1,
        sourceRevision: 1,
        from: 0,
        to: 20,
        position: 0,
        dataType: 'wod',
        rawContent: '3 rounds 21 15 9 95lb thruster',
        noteTitle: 'Fran',
        createdAt: T0,
        isStatic: true,
        notebookId: 'notebook/benchmarks',
        statements: [
          {
            blockId: 'b0',
            rounds: 3,
            timer: 'for-time',
            metrics: [
              { type: 'rep', value: 21 },
              { type: 'rep', value: 15 },
              { type: 'rep', value: 9 },
            ],
          },
          {
            blockId: 'b0',
            effort: 'thruster',
            equipment: ['barbell'],
            metrics: [{ type: 'resistance', value: 95, unit: 'lb' }],
          },
        ],
      },
      {
        id: 'lazy-dl:b0',
        noteId: 'lazy-dl',
        blockId: 'b0',
        blockVersion: 1,
        sourceRevision: 1,
        from: 0,
        to: 20,
        position: 0,
        dataType: 'wod',
        rawContent: '5x5 65kg deadlift',
        noteTitle: 'Heavy Deadlift',
        createdAt: T0,
        isStatic: true,
        notebookId: 'notebook/strength',
        statements: [
          {
            blockId: 'b0',
            rounds: 5,
            effort: 'deadlift',
            equipment: ['barbell'],
            metrics: [
              { type: 'rep', value: 5 },
              { type: 'resistance', value: 65, unit: 'kg' }, // ~143.3 lb
            ],
          },
        ],
      },
      {
        id: 'lazy-helen:b0',
        noteId: 'lazy-helen',
        blockId: 'b0',
        blockVersion: 1,
        sourceRevision: 1,
        from: 0,
        to: 20,
        position: 0,
        dataType: 'wod',
        rawContent: '3 rounds 1.2km run 53lb kettlebell-swing',
        noteTitle: 'Helen',
        createdAt: T0,
        isStatic: true,
        notebookId: 'notebook/benchmarks',
        statements: [
          {
            blockId: 'b0',
            rounds: 3,
            effort: 'run',
            metrics: [
              { type: 'distance', value: 1.2, unit: 'km' },
              { type: 'duration', value: 12, unit: 'min' },
            ],
          },
          {
            blockId: 'b0',
            effort: 'kettlebell-swing',
            equipment: ['kettlebell'],
            metrics: [
              { type: 'rep', value: 21 },
              { type: 'resistance', value: 53, unit: 'lb' },
            ],
          },
        ],
      },
      {
        id: 'lazy-sprint:b0',
        noteId: 'lazy-sprint',
        blockId: 'b0',
        blockVersion: 1,
        sourceRevision: 1,
        from: 0,
        to: 20,
        position: 0,
        dataType: 'wod',
        rawContent: '10:00 EMOM 400m run',
        noteTitle: 'Short EMOM',
        createdAt: T0,
        isStatic: true,
        notebookId: 'notebook/conditioning',
        statements: [
          {
            blockId: 'b0',
            timer: 'emom',
            metrics: [
              { type: 'duration', value: 600000, unit: 'ms' },
              { type: 'distance', value: 400, unit: 'm' },
            ],
          },
        ],
      },
      // Two separate blocks: block b0 has thruster with 10 reps; block b1 has pull-up with 50 reps.
      // Must NOT match :note{effort:thruster, reps>=40}.
      {
        id: 'lazy-split:b0',
        noteId: 'lazy-split',
        blockId: 'b0',
        blockVersion: 1,
        sourceRevision: 1,
        from: 0,
        to: 10,
        position: 0,
        dataType: 'wod',
        rawContent: '10 thruster',
        noteTitle: 'Split Effort Mismatch',
        createdAt: T0,
        isStatic: true,
        notebookId: 'notebook/benchmarks',
        statements: [
          {
            blockId: 'b0',
            effort: 'thruster',
            metrics: [{ type: 'rep', value: 10 }, { type: 'load', value: 60 }],
          },
        ],
      },
      {
        id: 'lazy-split:b1',
        noteId: 'lazy-split',
        blockId: 'b1',
        blockVersion: 1,
        sourceRevision: 1,
        from: 11,
        to: 22,
        position: 1,
        dataType: 'wod',
        rawContent: '50 pull-up',
        noteTitle: 'Split Effort Mismatch',
        createdAt: T0,
        isStatic: true,
        notebookId: 'notebook/benchmarks',
        statements: [
          {
            blockId: 'b1',
            effort: 'pull-up',
            metrics: [{ type: 'rep', value: 50 }],
          },
        ],
      },
    ];

    const effortRows: BlockEffort[] = [
      { id: 'e1', noteId: 'lazy-fran', blockId: 'b0', effortSlug: 'thruster', isStatic: true, createdAt: T0 },
      { id: 'e2', noteId: 'lazy-dl', blockId: 'b0', effortSlug: 'deadlift', isStatic: true, createdAt: T0 },
      { id: 'e3', noteId: 'lazy-helen', blockId: 'b0', effortSlug: 'run', isStatic: true, createdAt: T0 },
      { id: 'e4', noteId: 'lazy-split', blockId: 'b0', effortSlug: 'thruster', isStatic: true, createdAt: T0 },
      { id: 'e5', noteId: 'lazy-split', blockId: 'b1', effortSlug: 'pull-up', isStatic: true, createdAt: T0 },
    ];

    const notes = [franLazy, heavyDeadliftLazy, helenLazy, sprintLazy, splitMismatchLazy];
    const svc = new QueryService({
      noteStore: {
        getAllNotes: async () => notes,
        getNotesByIds: async (ids) => notes.filter((n) => ids.includes(n.id)),
        getNoteIdsForTag: async () => new Set(),
        getNoteTagLabels: async () => [],
      },
      blockStore: { getAllBlocks: async () => blockRows },
      blockEffortsStore: {
        getAllFromIndex: async (_idx, key) => effortRows.filter((r) => r.effortSlug === key),
      },
    });

    // reps>=40 combined with effort:thruster matches Fran (21+15+9=45) and excludes Split Effort Mismatch
    const thrusterReps = await svc.runFind(find(':note{effort:thruster, reps>=40}'));
    expect(thrusterReps.notes.map((n) => n.id)).toEqual(['lazy-fran']);

    // load>=95 (unitless threshold matches resistance 95lb and 65kg? 65 < 95, so Fran only)
    const load95 = await svc.runFind(find(':note{load>=95}'));
    expect(load95.notes.map((n) => n.id)).toEqual(['lazy-fran']);

    // weight>=135lb converts 65kg (~143.3lb) -> matches Heavy Deadlift
    const weight135lb = await svc.runFind(find(':note{weight>=135lb}'));
    expect(weight135lb.notes.map((n) => n.id)).toEqual(['lazy-dl']);

    // weight>=60kg converts 65kg and excludes 95lb (~43.1kg) & 53lb (~24kg)
    const weight60kg = await svc.runFind(find(':note{weight>=60kg}'));
    expect(weight60kg.notes.map((n) => n.id)).toEqual(['lazy-dl']);

    // rounds>=3 matches Fran (3), Heavy Deadlift (5), Helen (3)
    const rounds3 = await svc.runFind(find(':note{rounds>=3}'));
    expect(rounds3.notes.map((n) => n.id).sort()).toEqual(['lazy-dl', 'lazy-fran', 'lazy-helen']);

    // distance>=400m converts 1.2km -> 1200m and matches Helen + Short EMOM
    const dist400m = await svc.runFind(find(':note{distance>=400m}'));
    expect(dist400m.notes.map((n) => n.id).sort()).toEqual(['lazy-helen', 'lazy-sprint']);

    // distance>=1km converts 400m -> 0.4km and matches only Helen
    const dist1km = await svc.runFind(find(':note{distance>=1km}'));
    expect(dist1km.notes.map((n) => n.id)).toEqual(['lazy-helen']);

    // duration<=600 and time<=600 match 600000ms (600s) and exclude 12min (720s)
    const dur600 = await svc.runFind(find(':note{duration<=600}'));
    expect(dur600.notes.map((n) => n.id)).toEqual(['lazy-sprint']);
    const time600 = await svc.runFind(find(':note{time<=600}'));
    expect(time600.notes.map((n) => n.id)).toEqual(['lazy-sprint']);
    const time10min = await svc.runFind(find(':note{time<=10min}'));
    expect(time10min.notes.map((n) => n.id)).toEqual(['lazy-sprint']);

    // :block{} filtering + $param binding
    const blockWeight = await svc.runFind(find(':block{weight>=$minW}'), { params: { minW: '135lb' } });
    expect(blockWeight.blocks.map((b) => b.id)).toEqual(['lazy-dl:b0']);
    const blockDist = await svc.runFind(find(':block{distance>=400m, rounds>=3}'));
    expect(blockDist.blocks.map((b) => b.id)).toEqual(['lazy-helen:b0']);
  });
});
