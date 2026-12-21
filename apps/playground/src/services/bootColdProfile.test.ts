import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reconcileNoteBlocks, type Note, type NotebookLink, type Page } from '@bitcobblers/wod-wiki-core';
import { StorageService } from './storage/StorageService';
import { InMemoryStorage } from './storage/InMemoryStorage';
import {
  getBootScanMetrics,
  recordBootStoreScan,
  resetBootDiagnosticsForTest,
} from './bootDiagnostics';

function makeNote(overrides: Partial<Note> & { id: string }): Note {
  const rawContent = overrides.rawContent ?? `# ${overrides.title ?? overrides.id}\n`;
  return {
    title: overrides.id,
    rawContent,
    blocks: reconcileNoteBlocks(rawContent, { sourceRevision: 1 }),
    createdAt: 1_700_000_000_000,
    sourceRevision: 1,
    type: 'note',
    ...overrides,
  };
}

describe('WW-036 Cold-profile boot scan budget & indexed read facade', () => {
  let rawStorage: InMemoryStorage;
  let service: StorageService;

  beforeEach(async () => {
    resetBootDiagnosticsForTest();
    rawStorage = new InMemoryStorage();
    service = new StorageService(rawStorage);

    // Seed a deterministic 500-note corpus: landings, journal entries, dashboards, corpus notes, pages, links.
    const notes: Note[] = [];
    const links: NotebookLink[] = [];
    const pages: Page[] = [];

    notes.push(
      makeNote({ id: 'notebook/journal', title: 'Journal', notebookId: 'notebook/journal', rawContent: '# Journal\n' }),
      makeNote({ id: 'notebook/open-prep', title: 'Open Prep', notebookId: 'notebook/open-prep', rawContent: '# Open Prep\n' }),
      makeNote({ id: 'notebook/strength', title: 'Strength Block', notebookId: 'notebook/strength', rawContent: '# Strength Block\n' }),
    );

    const day1 = new Date(2026, 3, 17, 12, 0, 0).getTime();
    const day2 = new Date(2026, 3, 18, 12, 0, 0).getTime();
    const day3 = new Date(2026, 4, 2, 12, 0, 0).getTime();

    notes.push(
      makeNote({
        id: 'j-1',
        title: 'April 17 Journal',
        type: 'journal',
        date: day1,
        notebookId: 'notebook/journal',
        notebookIds: ['notebook/journal'],
      }),
      makeNote({
        id: 'j-2',
        title: 'April 18 Linked Journal',
        type: 'note',
        date: day2,
        notebookId: 'notebook/journal',
        notebookIds: ['notebook/journal', 'notebook/open-prep'],
      }),
      makeNote({
        id: 'nb-note-1',
        title: 'May 2 Open Prep',
        type: 'note',
        date: day3,
        notebookId: 'notebook/open-prep',
        notebookIds: ['notebook/open-prep'],
      }),
    );

    links.push(
      {
        id: 'notebook/journal:note:j-2',
        notebookId: 'notebook/journal',
        targetKind: 'note',
        targetId: 'j-2',
        noteId: 'j-2',
        createdAt: day2,
      },
      {
        id: 'notebook/open-prep:note:j-2',
        notebookId: 'notebook/open-prep',
        targetKind: 'note',
        targetId: 'j-2',
        noteId: 'j-2',
        createdAt: day2,
      },
      {
        id: 'notebook/open-prep:note:nb-note-1',
        notebookId: 'notebook/open-prep',
        targetKind: 'note',
        targetId: 'nb-note-1',
        noteId: 'nb-note-1',
        createdAt: day3,
      },
    );

    for (let i = 0; i < 494; i += 1) {
      notes.push(
        makeNote({
          id: `corpus-${String(i).padStart(4, '0')}`,
          title: `Corpus Note ${i}`,
          type: 'note',
          createdAt: 1_700_000_000_000 + i * 1_000,
          date: 1_700_000_000_000 + i * 1_000,
        }),
      );
    }

    pages.push(
      { id: 'page-2026-04-10', date: '2026-04-10', title: '2026-04-10', createdAt: 1 },
      { id: 'page-2026-04-17', date: '2026-04-17', title: '2026-04-17', createdAt: 2 },
      { id: 'page-2026-04-18', date: '2026-04-18', title: '2026-04-18', createdAt: 3 },
      { id: 'page-2026-05-02', date: '2026-05-02', title: '2026-05-02', createdAt: 4 },
    );

    await rawStorage.transaction(['notes', 'notebook_links', 'page'], 'readwrite', async (tx) => {
      await tx.readwrite('notes').putMany(notes);
      await tx.readwrite('notebook_links').putMany(links);
      await tx.readwrite('page').putMany(pages);
    });
  });

  afterEach(async () => {
    resetBootDiagnosticsForTest();
    await rawStorage.close();
  });

  it('tracks full-store scan counters via bootDiagnostics and resets cleanly', async () => {
    expect(getBootScanMetrics()).toMatchObject({
      fullNotesScans: 0,
      fullPageScans: 0,
      fullPageNotesScans: 0,
      fullPropertyOverridesScans: 0,
    });

    await service.getAllNotes();
    await service.getAllPages();
    await service.getAllPageNotes();
    recordBootStoreScan('property_overrides', 'test-probe');

    const metrics = getBootScanMetrics();
    expect(metrics.fullNotesScans).toBe(1);
    expect(metrics.fullPageScans).toBe(1);
    expect(metrics.fullPageNotesScans).toBe(1);
    expect(metrics.fullPropertyOverridesScans).toBe(1);
    expect(metrics.reasons.length).toBeGreaterThanOrEqual(4);

    resetBootDiagnosticsForTest();
    expect(getBootScanMetrics().fullNotesScans).toBe(0);
    expect(getBootScanMetrics().reasons).toEqual([]);
  });

  it('getNotesByIdPrefix reads only matching prefix keys with zero full notes scans', async () => {
    const landings = await service.getNotesByIdPrefix('notebook/');
    expect(landings.map((n) => n.id).sort()).toEqual([
      'notebook/journal',
      'notebook/open-prep',
      'notebook/strength',
    ]);
    expect(getBootScanMetrics().fullNotesScans).toBe(0);
  });

  it('getPagesByDateRange reads bounded page.by-date range with zero full page scans', async () => {
    const pages = await service.getPagesByDateRange('2026-04-15', '2026-04-20');
    expect(pages.map((p) => p.date).sort()).toEqual(['2026-04-17', '2026-04-18']);
    expect(getBootScanMetrics().fullPageScans).toBe(0);
  });

  it('getNotesByIds batches lookups through IReadOnlyStore.getMany instead of sequential get()', async () => {
    const getSpy = vi.fn();
    const getManySpy = vi.fn();
    const origTx = rawStorage.transaction.bind(rawStorage);
    rawStorage.transaction = (async (stores, mode, fn) =>
      origTx(stores, mode, async (tx) => {
        const origReadonly = tx.readonly.bind(tx);
        const wrappedTx = {
          ...tx,
          readonly: ((storeName: Parameters<typeof tx.readonly>[0]) => {
            const store = origReadonly(storeName);
            if (storeName !== 'notes') return store;
            return {
              ...store,
              get: (key: IDBValidKey) => {
                getSpy(key);
                return store.get(key);
              },
              getMany: (keys: IDBValidKey[]) => {
                getManySpy(keys);
                return store.getMany(keys);
              },
            };
          }) as typeof tx.readonly,
        };
        return fn(wrappedTx);
      })) as typeof rawStorage.transaction;

    const loaded = await service.getNotesByIds(['j-1', 'nb-note-1', 'missing-id', 'j-2']);
    expect(loaded.map((n) => n.id)).toEqual(['j-1', 'nb-note-1', 'j-2']);
    expect(getManySpy).toHaveBeenCalledTimes(1);
    expect(getSpy).not.toHaveBeenCalled();
    expect(getBootScanMetrics().fullNotesScans).toBe(0);
  });

  it('getJournalEntryDates and getNotebookEntryDates match noteDates parity with zero getAllNotes scans', async () => {
    const journalDates = await service.getJournalEntryDates();
    expect([...journalDates].sort()).toEqual(['2026-04-17', '2026-04-18']);

    const openPrepDates = await service.getNotebookEntryDates('open-prep');
    expect([...openPrepDates].sort()).toEqual(['2026-04-18', '2026-05-02']);

    expect(getBootScanMetrics().fullNotesScans).toBe(0);
  });

  it('NotebookService probeNotebook, getAll, listNotes, ensureNotebooks, and title hydration execute zero getAllNotes or property_overrides.getAll scans', async () => {
    const { NotebookService, CUSTOM_NOTEBOOK_ID } = await import('./NotebookService');
    const { clearResolvedNotebookTitles, resolveNotebookDisplayTitle } = await import('@/lib/notebookTitleStore');
    clearResolvedNotebookTitles();

    // Add a custom landing for built-in editable journal (WW-176 contract) + a property override
    await rawStorage.transaction(['notes', 'property_overrides'], 'readwrite', async (tx) => {
      await tx.readwrite('notes').put({
        id: 'notebook/journal',
        title: 'Training Log',
        rawContent: '---\ndescription: "Daily log"\nicon: "🔥"\n---\n# Training Log\n\nBody text',
        blocks: {},
        createdAt: 100,
        sourceRevision: 2,
        type: 'note',
        notebookId: 'notebook/journal',
        seedOrigin: 'user',
      });
      await tx.readwrite('property_overrides').put({
        id: 'ov-1',
        notebookId: 'notebook/open-prep',
        kind: 'tag',
        slug: 'metcon',
        payload: { id: 'tag-metcon', label: 'Metcon' },
        updatedAt: 100,
      } as never);
    });

    let overrideGetAllCalls = 0;
    const origReadonly = rawStorage.readonly.bind(rawStorage);
    rawStorage.readonly = ((storeName: Parameters<typeof rawStorage.readonly>[0]) => {
      const store = origReadonly(storeName);
      if (storeName !== 'property_overrides') return store;
      return new Proxy(store, {
        get(target, prop, receiver) {
          if (prop === 'getAll') {
            return (...args: unknown[]) => {
              overrideGetAllCalls++;
              return (target.getAll as (...a: unknown[]) => unknown)(...args);
            };
          }
          const value = Reflect.get(target, prop, receiver);
          return typeof value === 'function' ? value.bind(target) : value;
        },
      });
    }) as typeof rawStorage.readonly;

    const nbService = new NotebookService(service);
    resetBootDiagnosticsForTest();

    // Cold ensureNotebooks seeds the journal-only starter without getAllNotes()
    await nbService.ensureNotebooks();
    expect(await service.getNote(CUSTOM_NOTEBOOK_ID)).toBeUndefined();
    const { localCivilDateKey } = await import('@bitcobblers/wod-wiki-engine');
    const seededStarters = (await nbService.listNotes('notebook/journal')).filter((n) => n.title === 'My Workout');
    expect(seededStarters).toHaveLength(1);
    const todayKey = localCivilDateKey(seededStarters[0]!.createdAt);
    expect(await service.getNoteIdsForJournalDate(todayKey)).toContain(seededStarters[0]!.id);
    // WW-281: hidden notebook/custom is not a user-browsable workspace.
    expect(await nbService.probeNotebook('custom', { catalogNotebooks: [] })).toBeNull();

    // getAll discovers landings + linked notebooks without getAllNotes()
    const allUser = await nbService.getAll();
    expect(allUser.map((n) => n.slug)).toEqual(
      expect.arrayContaining(['open-prep', 'strength', 'journal']),
    );

    // listNotes uses notebook_links + getNotesByIds without getAllNotes()
    const openPrepNotes = await nbService.listNotes('open-prep');
    expect(openPrepNotes.map((n) => n.id).sort()).toEqual(['j-2', 'nb-note-1']);

    // probeNotebook honors WW-176 resolveNotebookName for editable built-in journal
    const journalProbe = await nbService.probeNotebook('journal', { catalogNotebooks: [] });
    expect(journalProbe?.title).toBe('Training Log');
    expect(journalProbe?.slug).toBe('journal');
    expect(journalProbe?.readmeBody).toBe('Body text');

    // probeNotebook counts property_overrides via by-notebook index (zero getAll)
    const openPrepProbe = await nbService.probeNotebook('open-prep', { catalogNotebooks: [] });
    expect(openPrepProbe?.title).toBe('Open Prep');
    expect(openPrepProbe?.overrideCount).toBe(1);

    // Missing slug returns null
    const missingProbe = await nbService.probeNotebook('definitely-does-not-exist', { catalogNotebooks: [] });
    expect(missingProbe).toBeNull();

    // hydrateNotebookTitles reads only notebook/ prefix
    await nbService.hydrateNotebookTitles();
    expect(resolveNotebookDisplayTitle('open-prep')).toBe('Open Prep');
    expect(resolveNotebookDisplayTitle('journal')).toBe('Training Log');

    expect(overrideGetAllCalls).toBe(0);
    const scanMetrics = getBootScanMetrics();
    expect(scanMetrics.fullNotesScans).toBe(0);
    expect(scanMetrics.fullPageScans).toBe(0);
    expect(scanMetrics.fullPageNotesScans).toBe(0);
  });

  it('resolveTodayCandidateNotes resolves today notes with exact noteCivilDay parity and zero full notes/page/page_notes scans', async () => {
    const queryServiceMod = await import('./queryService');
    const resolveTodayCandidateNotes = (
      queryServiceMod as unknown as {
        resolveTodayCandidateNotes: (
          today: string,
          start: number,
          end: number,
          timeZone: string,
          deps: { storageService: StorageService; storage: InMemoryStorage },
        ) => Promise<Note[]>;
      }
    ).resolveTodayCandidateNotes;
    expect(typeof resolveTodayCandidateNotes).toBe('function');

    const today = '2026-04-17';
    const start = Date.UTC(2026, 3, 17, 0, 0, 0);
    const end = Date.UTC(2026, 3, 18, 0, 0, 0);

    // Seed:
    // 1. placed-today: old note.date, placed on today's page -> INCLUDED
    // 2. moved-away: note.date today, but placed on 2026-04-18 page -> EXCLUDED
    // 3. undated-created-today: no note.date, createdAt today -> INCLUDED
    // 4. scheduled-today: old note.date, scheduled on today -> INCLUDED
    await rawStorage.transaction(['notes', 'page', 'page_notes', 'schedule_items'], 'readwrite', async (tx) => {
      await tx.readwrite('notes').put(
        makeNote({ id: 'placed-today', title: 'Placed Today', date: Date.UTC(2025, 0, 1, 12), createdAt: Date.UTC(2025, 0, 1, 12) }),
      );
      await tx.readwrite('notes').put(
        makeNote({ id: 'moved-away', title: 'Moved Away', date: start + 3_600_000, createdAt: start + 3_600_000 }),
      );
      await tx.readwrite('notes').put(
        makeNote({ id: 'undated-created-today', title: 'Undated Today', date: undefined, createdAt: start + 7_200_000 }),
      );
      await tx.readwrite('notes').put(
        makeNote({ id: 'scheduled-today', title: 'Scheduled Today', date: Date.UTC(2025, 0, 2, 12), createdAt: Date.UTC(2025, 0, 2, 12) }),
      );
      await tx.readwrite('page').put({ id: 'page-2026-04-17', date: '2026-04-17', slug: '2026-04-17', createdAt: start });
      await tx.readwrite('page').put({ id: 'page-2026-04-18', date: '2026-04-18', slug: '2026-04-18', createdAt: end });
      await tx.readwrite('page_notes').put({
        id: 'pn-placed-today',
        pageId: 'page-2026-04-17',
        noteId: 'placed-today',
        position: 0,
        createdAt: start,
      });
      await tx.readwrite('page_notes').put({
        id: 'pn-moved-away',
        pageId: 'page-2026-04-18',
        noteId: 'moved-away',
        position: 0,
        createdAt: end,
      });
      await tx.readwrite('schedule_items').put({
        id: 'sched-today-1',
        noteId: 'scheduled-today',
        date: today,
        position: 0,
        status: 'planned',
        createdAt: start,
        updatedAt: start,
      });
    });

    resetBootDiagnosticsForTest();
    const result = await resolveTodayCandidateNotes(today, start, end, 'UTC', {
      storageService: service,
      storage: rawStorage,
    });

    const ids = result.map((n) => n.id).sort();
    expect(ids).toEqual(['j-1', 'placed-today', 'scheduled-today', 'undated-created-today']);

    const metrics = getBootScanMetrics();
    expect(metrics.fullNotesScans).toBe(0);
    expect(metrics.fullPageScans).toBe(0);
    expect(metrics.fullPageNotesScans).toBe(0);
  });

  it('countNotes, getNotesBySeedChunk, chunk-scoped getSeedContent, and getNotebookCatalogStats execute zero full notes scans', async () => {
    await rawStorage.transaction(['notes'], 'readwrite', async (tx) => {
      await tx.readwrite('notes').putMany([
        makeNote({
          id: 'canvas/start',
          title: 'Start Guide',
          rawContent: '---\nroute: /guide/start\n---\n# Start\n',
          seedOrigin: 'seed',
          seedChunkId: 'canvas',
          sourcePath: 'markdown/canvas/guide/start.md',
        }),
        makeNote({
          id: 'canvas/syntax',
          title: 'Syntax Guide',
          rawContent: '---\nroute: /guide/syntax\n---\n# Syntax\n',
          seedOrigin: 'seed',
          seedChunkId: 'canvas',
          sourcePath: 'markdown/canvas/guide/syntax.md',
        }),
        makeNote({
          id: 'notebook/crossfit-girls',
          title: 'CrossFit Girls',
          rawContent: '---\ndescription: "Benchmark workouts"\nimage: /images/girls.png\ncategory:\n  - crossfit\n---\n# CrossFit Girls\n',
          notebookId: 'notebook/crossfit-girls',
          seedOrigin: 'seed',
          seedChunkId: 'notebook.crossfit-girls',
          sourcePath: 'markdown/notebooks/crossfit-girls/README.md',
        }),
        makeNote({
          id: 'seed-fran',
          title: 'Fran',
          rawContent: '# Fran\n',
          notebookId: 'notebook/crossfit-girls',
          seedOrigin: 'seed',
          seedChunkId: 'notebook.crossfit-girls',
          sourcePath: 'markdown/notebooks/crossfit-girls/fran.md',
        }),
        makeNote({
          id: 'seed-grace',
          title: 'Grace',
          rawContent: '# Grace\n',
          notebookId: 'notebook/crossfit-girls',
          seedOrigin: 'seed',
          seedChunkId: 'notebook.crossfit-girls',
          sourcePath: 'markdown/notebooks/crossfit-girls/grace.md',
        }),
      ]);
    });

    resetBootDiagnosticsForTest();

    expect(await service.countNotes()).toBe(505);

    const canvasNotes = await service.getNotesBySeedChunk('canvas');
    expect(canvasNotes.map((n) => n.id).sort()).toEqual(['canvas/start', 'canvas/syntax']);

    const canvasSeed = await service.getSeedContent({ chunkIds: ['canvas', 'canvas'] });
    expect(canvasSeed.map((e) => e.path).sort()).toEqual([
      'markdown/canvas/guide/start.md',
      'markdown/canvas/guide/syntax.md',
    ]);
    expect(await service.getSeedContent({ chunkIds: [] })).toEqual([]);

    const stats = await service.getNotebookCatalogStats([
      'notebook.crossfit-girls',
      'notebook.uninstalled-feed',
    ]);
    expect(stats.get('crossfit-girls')).toMatchObject({
      slug: 'crossfit-girls',
      installed: true,
      itemCount: 2,
      description: 'Benchmark workouts',
      image: '/images/girls.png',
      categories: ['crossfit'],
    });
    expect(stats.get('open-prep')).toMatchObject({
      slug: 'open-prep',
      installed: true,
      itemCount: 2,
    });
    expect(stats.get('uninstalled-feed')).toBeUndefined();

    expect(getBootScanMetrics().fullNotesScans).toBe(0);
  });
});

