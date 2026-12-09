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
