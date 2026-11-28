import { describe, it, expect } from 'vitest';
import type { EventRecord, FeedNotebookCatalogRow, Note, Page, PageNote } from '@bitcobblers/wod-wiki-core';
import type { IEffort } from '@bitcobblers/wod-wiki-lang';
import {
  parseQuery,
  QueryService,
  wqlGroupingDimensions,
  type ParsedFindQuery,
  type QueryServiceStores,
} from '../src/index';

const T0 = Date.UTC(2026, 9, 24, 12, 0, 0);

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

describe('WE-1: :notebook{} containers, owner/published/subscribed/has filters, playground exclusion, :page{}', () => {
  const catalogNotebooks: FeedNotebookCatalogRow[] = [
    {
      id: 'notebook/my-private',
      feedId: 'local',
      feedLabel: 'Yours (Local)',
      chunkId: 'notebook.my-private',
      slug: 'my-private',
      label: 'My Private Block',
      count: 3,
      subscribed: true,
      installed: true,
      origin: 'user',
      public: false,
    },
    {
      id: 'notebook/my-public',
      feedId: 'local',
      feedLabel: 'Yours (Local)',
      chunkId: 'notebook.my-public',
      slug: 'my-public',
      label: 'My Published Block',
      count: 5,
      subscribed: true,
      installed: true,
      origin: 'user',
      public: true,
    },
    {
      id: 'community:notebook.girls',
      feedId: 'community',
      feedLabel: 'Community',
      chunkId: 'notebook.girls',
      slug: 'girls',
      label: 'CrossFit Girls',
      count: 10,
      subscribed: true,
      installed: true,
      origin: 'feed',
    },
    {
      id: 'community:notebook.heroes',
      feedId: 'community',
      feedLabel: 'Community',
      chunkId: 'notebook.heroes',
      slug: 'heroes',
      label: 'Hero WODs',
      count: 12,
      subscribed: false,
      installed: false,
      origin: 'feed',
    },
  ];

  const notes: Note[] = [
    makeNote('user-journal', { title: 'Morning Session', notebookId: 'notebook/journal' }),
    makeNote('user-personal', { title: 'Personal Block', notebookId: 'notebook/my-private', seedOrigin: 'user' }),
    makeNote('feed-sub', {
      title: 'Fran',
      feedOrigin: 'feed',
      feedSourceId: 'community',
      seedOrigin: 'seed',
      seedChunkId: 'notebook.girls',
      sourcePath: 'markdown/notebooks/girls/fran.md',
    }),
    makeNote('feed-unsub', {
      title: 'Murph',
      feedOrigin: 'feed',
      feedSourceId: 'community',
      seedOrigin: 'seed',
      seedChunkId: 'notebook.heroes',
      sourcePath: 'markdown/notebooks/heroes/murph.md',
    }),
    makeNote('pg-1', { title: 'Draft', sourceId: 'playground', type: 'playground' }),
    makeNote('effort/thruster', { title: 'Thruster', type: 'effort', sourceId: 'efforts' }),
    makeNote('equipment/kettlebell', { title: 'Kettlebell', type: 'equipment', sourceId: 'equipment' }),
    makeNote('equipment/barbell', { title: 'Barbell', type: 'equipment', sourceId: 'equipment' }),
    makeNote('t/domain/crossfit', { title: 'CrossFit', type: 'tag' }),
    makeNote('notebook/my-private', { title: 'My Private README', notebookId: 'notebook/my-private', seedOrigin: 'user' }),
  ];

  const pages: Page[] = [
    { id: '2026-10-24', date: '2026-10-24', createdAt: T0 },
    { id: 'pg-user', slug: 'training-plan', title: 'Training Plan', createdAt: T0 },
    { id: 'pg-feed', slug: 'community-guide', title: 'Community Guide', createdAt: T0 },
    { id: 'pg-effort', slug: 'thruster-page', title: 'Thruster Page', createdAt: T0 },
  ];

  const links: PageNote[] = [
    { id: 'l1', pageId: '2026-10-24', noteId: 'user-journal', position: 0, createdAt: T0 },
    { id: 'l2', pageId: 'pg-user', noteId: 'user-personal', position: 0, createdAt: T0 },
    { id: 'l3', pageId: 'pg-feed', noteId: 'feed-sub', position: 0, createdAt: T0 },
    { id: 'l4', pageId: 'pg-effort', noteId: 'effort/thruster', position: 0, createdAt: T0 },
  ];

  const efforts: IEffort[] = [
    {
      slug: 'thruster',
      label: 'Thruster',
      aliases: [],
      baseAttributes: { discipline: 'crossfit', intensityTier: 'high', met: 8 },
      registrySource: 'bundled',
    },
    {
      slug: 'snatch',
      label: 'Snatch',
      aliases: [],
      baseAttributes: { discipline: 'olympic', intensityTier: 'high', met: 7 },
      registrySource: 'bundled',
    },
  ];

  const events: EventRecord[] = [
    {
      id: 'ev-1',
      resultId: 'sess-1',
      noteId: 'user-journal',
      blockContentId: 'bc-1',
      timestamp: T0,
      grain: 'event',
      effortSlug: 'thruster',
      metrics: [{ type: 'reps', value: 21 }],
      tags: { equipment: 'barbell' },
      origin: 'user',
    } as unknown as EventRecord,
  ];

  const makeService = () =>
    new QueryService({
      noteStore: {
        getAllNotes: async () => notes,
        getNotesByIds: async (ids) => notes.filter((n) => ids.includes(n.id)),
        getNoteIdsForTag: async () => new Set(),
        getNoteTagLabels: async () => [],
      },
      blockStore: { getAllBlocks: async () => [] },
      effortStore: { getAllEfforts: async () => efforts },
      eventStore: {
        getEventsByTimeRange: async () => events,
        getEventsByResult: async () => events,
        getEventsForNote: async (nid) => events.filter((e) => e.noteId === nid),
        getEventsByContent: async () => events,
        scanAll: async () => events,
        appendEvents: async () => {},
        finalizeSummaries: async () => {},
        deleteEvents: async () => {},
      },
      sessionStore: {
        getAll: async () => [
          { id: 'sess-1', noteId: 'user-journal', completed: true, startedAt: T0, completedAt: T0 + 1000 },
        ],
      },
      pageStore: {
        getNotePages: async () => [],
        getPage: async () => undefined,
        getAllPages: async () => pages,
        getAllLinks: async () => links,
      },
      feedCatalogStore: {
        getAllFeeds: async () => [],
        getAllNotebooks: async () => catalogNotebooks,
      },
      isNotebookSubscribed: (_feedId, chunkId) => chunkId === 'notebook.girls',
    } as unknown as QueryServiceStores);

  it(':notebook{} defaults to container records and supports owner/published/subscribed filters', async () => {
    const svc = makeService();
    const def = await svc.runFind(find(':notebook{}'));
    expect(def.notes.map((n) => n.id)).toEqual([
      'notebook/my-private',
      'notebook/my-public',
      'feed-notebook/community/girls',
    ]);

    const personal = await svc.runFind(find(':notebook{owner:user,published:false}'));
    expect(personal.notes.map((n) => n.id)).toEqual(['notebook/my-private']);

    const published = await svc.runFind(find(':notebook{owner:user,published:true}'));
    expect(published.notes.map((n) => n.id)).toEqual(['notebook/my-public']);

    // subscribed:true strictly matches feed-subscribed notebooks (not user notebooks)
    const sub = await svc.runFind(find(':notebook{subscribed:true}'));
    expect(sub.notes.map((n) => n.id)).toEqual(['feed-notebook/community/girls']);

    // Explicit notebookPlane: 'notes' still falls back to notes plane
    const asNotes = await svc.runFind(find(':notebook{}'), { notebookPlane: 'notes' });
    expect(asNotes.notes.some((n) => n.id === 'user-journal')).toBe(true);
  });

  it(':note{} excludes playground and effort/equipment/tag catalog notes by default, supports owner/subscribed/has:session', async () => {
    const svc = makeService();
    const allNotes = await svc.runFind(find(':note{}'));
    expect(allNotes.notes.map((n) => n.id).sort()).toEqual([
      'feed-sub',
      'feed-unsub',
      'user-journal',
      'user-personal',
    ]);

    const myNotes = await svc.runFind(find(':note{owner:user}'));
    expect(myNotes.notes.map((n) => n.id).sort()).toEqual(['user-journal', 'user-personal']);

    const subNotes = await svc.runFind(find(':note{subscribed:true}'));
    expect(subNotes.notes.map((n) => n.id)).toEqual(['feed-sub']);

    const completed = await svc.runFind(find(':note{has:session}'));
    expect(completed.notes.map((n) => n.id)).toEqual(['user-journal']);

    const playgrounds = await svc.runFind(find(':playground{}'));
    expect(playgrounds.notes.map((n) => n.id)).toEqual(['pg-1']);
  });

  it(':effort{has:session} and :equipment{has:session} filter by recorded session usage and support by {equipment}', async () => {
    const svc = makeService();
    const usedEfforts = await svc.runFind(find(':effort{has:session}'));
    expect(usedEfforts.efforts?.map((e) => e.slug)).toEqual(['thruster']);

    const usedEquip = await svc.runFind(find(':equipment{has:session}'));
    expect(usedEquip.notes.map((n) => n.id)).toEqual(['equipment/barbell']);

    expect(wqlGroupingDimensions('effort', 'find')).toContain('equipment');
    expect(wqlGroupingDimensions('equipment', 'find')).toContain('equipment');
    expect(parseQuery(':effort{} by {equipment}').advisories).toBeUndefined();
    expect(parseQuery(':equipment{} by {equipment}').advisories).toBeUndefined();
  });

  it(':page{} excludes non-slugged date pages and property refs, supports owner:user and type:notebook', async () => {
    const svc = makeService();
    const allPages = await svc.runFind(find(':page{}'));
    expect(allPages.notes.map((n) => n.id).sort()).toEqual(['feed-sub', 'user-personal']);

    const myPages = await svc.runFind(find(':page{owner:user}'));
    expect(myPages.notes.map((n) => n.id)).toEqual(['user-personal']);

    const nbReadmes = await svc.runFind(find(':page{type:notebook}'));
    expect(nbReadmes.notes.map((n) => n.id)).toEqual(['notebook/my-private']);

    const nbReadmesNote = await svc.runFind(find(':note{type:notebook-readme}'));
    expect(nbReadmesNote.notes.map((n) => n.id)).toEqual(['notebook/my-private']);
  });

  it('validates owner:, published:, and has: filter values at parse time', () => {
    expect(parseQuery(':notebook{owner:invalid}').error).toMatch(/Invalid owner:/);
    expect(parseQuery(':notebook{published:yes}').error).toMatch(/Invalid published:/);
    expect(parseQuery(':note{has:invalid}').error).toMatch(/Invalid has:/);
  });
});
