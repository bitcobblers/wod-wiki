import { describe, expect, it } from 'vitest';
import { createClient } from '@libsql/client';
import { SqlStorage, libsqlDatabase } from '@bitcobblers/wod-wiki-storage/sql';
import { buildQueryServiceStoresFromStorage } from '../src/storage/queryServiceStores';
import { saveScopedPropertyOverride } from '../src/notebook/propertyInheritance';
import { wodNoteDeleteTool } from '../src/agent/tools/noteTools';
import { wodCatalogLookupTool } from '../src/agent/tools/catalogTools';

describe('buildQueryServiceStoresFromStorage — bulk relation batching (WW-036)', () => {
  it('fetches tags, efforts, equipment, placements, and typed tags for multiple notes in a single batch', async () => {
    const client = createClient({ url: ':memory:' });
    const storage = new SqlStorage(libsqlDatabase(client));

    await storage.transaction(
      ['tags', 'note_tags', 'block_efforts', 'block_equipment', 'page', 'page_notes'],
      'readwrite',
      async (tx) => {
        await tx.readwrite('tags').put({
          id: 't-strength',
          label: 'strength',
          contributions: [],
          createdAt: 1000,
        });
        await tx.readwrite('note_tags').put({
          id: 'nt-1',
          noteId: 'n-1',
          tagId: 't-strength',
          type: 'tag',
          label: 'strength',
          createdAt: 1000,
        });
        await tx.readwrite('block_efforts').put({
          id: 'be-1',
          noteId: 'n-1',
          blockId: 'b1',
          effortSlug: 'thruster',
          createdAt: 1000,
        });
        await tx.readwrite('block_equipment').put({
          id: 'beq-1',
          noteId: 'n-1',
          blockId: 'b1',
          equipmentSlug: 'barbell',
          createdAt: 1000,
        });
        await tx.readwrite('page').put({
          id: 'p-1',
          slug: 'open-2026',
          createdAt: 1000,
          updatedAt: 1000,
        });
        await tx.readwrite('page_notes').put({
          id: 'pn-1',
          pageId: 'p-1',
          noteId: 'n-1',
          order: 0,
          createdAt: 1000,
        });
      },
    );

    const stores = buildQueryServiceStoresFromStorage(storage);
    const batches = await stores.relationStore!.getBatches(['n-1', 'n-missing']);
    expect(batches.size).toBe(2);

    const n1 = batches.get('n-1')!;
    expect(n1.tags).toEqual([{ label: 'strength' }]);
    expect(n1.links).toHaveLength(1);
    expect(n1.pages).toHaveLength(1);
    expect(n1.pages[0]!.slug).toBe('open-2026');

    const empty = batches.get('n-missing')!;
    expect(empty.tags).toEqual([]);
    expect(empty.links).toEqual([]);
    expect(empty.pages).toEqual([]);
  });

  it('fetches multi-day getEventsByMetricDates in a single bounded range query (WW-036)', async () => {
    const client = createClient({ url: ':memory:' });
    const storage = new SqlStorage(libsqlDatabase(client));

    await storage.transaction(['events'], 'readwrite', async (tx) => {
      await tx.readwrite('events').putMany([
        {
          id: 'ev-1',
          noteId: 'n-1',
          resultId: 'r-1',
          blockId: 'b-1',
          blockVersion: 1,
          grain: 'event',
          outputType: 'metric',
          timestamp: Date.parse('2026-11-01T12:00:00Z'),
          metricDateKeys: ['2026-11-01'],
          metrics: [],
        },
        {
          id: 'ev-2',
          noteId: 'n-2',
          resultId: 'r-2',
          blockId: 'b-1',
          blockVersion: 1,
          grain: 'event',
          outputType: 'metric',
          timestamp: Date.parse('2026-11-05T12:00:00Z'),
          metricDateKeys: ['2026-11-05'],
          metrics: [],
        },
        {
          id: 'ev-3',
          noteId: 'n-3',
          resultId: 'r-3',
          blockId: 'b-1',
          blockVersion: 1,
          grain: 'event',
          outputType: 'metric',
          timestamp: Date.parse('2026-11-10T12:00:00Z'),
          metricDateKeys: ['2026-11-10'],
          metrics: [],
        },
      ]);
    });

    let indexReads = 0;
    const instrumented = {
      readonly: (storeName: string) => {
        const inner = storage.readonly(storeName as never);
        if (storeName !== 'events') return inner;
        return {
          ...inner,
          getAllFromIndex: (index: string, query?: unknown, count?: number) => {
            if (index === 'by-metric-date') indexReads += 1;
            return inner.getAllFromIndex(index, query as never, count);
          },
        };
      },
      readwrite: storage.readwrite.bind(storage),
      transaction: storage.transaction.bind(storage),
      wipe: storage.wipe.bind(storage),
      close: storage.close.bind(storage),
    };

    const stores = buildQueryServiceStoresFromStorage(instrumented as never, { coalesce: false });
    // Non-contiguous subset across 10 days must issue 1 single range scan and filter out 2026-11-05.
    const rows = await stores.eventStore!.getEventsByMetricDates!([
      '2026-11-01',
      '2026-11-02',
      '2026-11-10',
    ]);
    expect(indexReads).toBe(1);
    expect(rows.map((r) => r.id).sort()).toEqual(['ev-1', 'ev-3']);
  });

  it('WW-181: surfaces notebook/custom effort overrides in effortStore and stamps effort/equipment types on override notes', async () => {
    const client = createClient({ url: ':memory:' });
    const storage = new SqlStorage(libsqlDatabase(client));

    await saveScopedPropertyOverride(storage, {
      targetNotebookId: 'notebook/custom',
      kind: 'effort',
      slug: 'qa-custom-effort',
      title: 'QA Custom Effort',
      rawContent: '---\nslug: qa-custom-effort\nlabel: QA Custom Effort\nbaseAttributes:\n  met: 6\n  discipline: strength\n---\n# QA Custom Effort\n',
    });
    await saveScopedPropertyOverride(storage, {
      targetNotebookId: 'notebook/custom',
      kind: 'equipment',
      slug: 'qa-custom-equipment',
      title: 'QA Custom Equipment',
      rawContent: '---\ntype: equipment\nslug: qa-custom-equipment\nlabel: QA Custom Equipment\n---\n# QA Custom Equipment\n',
    });

    const effortNote = await storage.readonly('notes').get('override/custom/effort/qa-custom-effort');
    const equipmentNote = await storage.readonly('notes').get('override/custom/equipment/qa-custom-equipment');
    expect(effortNote?.type).toBe('effort');
    expect(equipmentNote?.type).toBe('equipment');

    const stores = buildQueryServiceStoresFromStorage(storage, { coalesce: false });
    const efforts = await stores.effortStore!.getAllEfforts();
    const custom = efforts.find((e) => e.slug === 'qa-custom-effort');
    expect(custom).toBeDefined();
    expect(custom?.ownerNoteId).toBe('override/custom/effort/qa-custom-effort');
    expect(custom?.registrySource).toBe('user');
  });

  it('WW-196: wodNoteDeleteTool on custom effort/equipment owner note cascades into property_overrides and derived catalog', async () => {
    const client = createClient({ url: ':memory:' });
    const storage = new SqlStorage(libsqlDatabase(client));

    await saveScopedPropertyOverride(storage, {
      targetNotebookId: 'notebook/custom',
      kind: 'effort',
      slug: 'qa-cascade-effort',
      title: 'QA Cascade Effort',
      rawContent: '---\nslug: qa-cascade-effort\nlabel: QA Cascade Effort\nbaseAttributes:\n  met: 6\n---\n# QA Cascade Effort\n',
    });
    await saveScopedPropertyOverride(storage, {
      targetNotebookId: 'notebook/custom',
      kind: 'equipment',
      slug: 'qa-cascade-equipment',
      title: 'QA Cascade Equipment',
      rawContent: '---\ntype: equipment\nslug: qa-cascade-equipment\nlabel: QA Cascade Equipment\n---\n# QA Cascade Equipment\n',
    });

    const delEffort = await wodNoteDeleteTool.execute(
      { noteId: 'override/custom/effort/qa-cascade-effort', confirmId: 'override/custom/effort/qa-cascade-effort' },
      { storage },
    );
    expect(delEffort).toMatchObject({ deleted: true });

    const delEquipment = await wodNoteDeleteTool.execute(
      { noteId: 'override/custom/equipment/qa-cascade-equipment', confirmId: 'override/custom/equipment/qa-cascade-equipment' },
      { storage },
    );
    expect(delEquipment).toMatchObject({ deleted: true });

    expect(await storage.readonly('property_overrides').getAll()).toEqual([]);

    const lookupEffort = await wodCatalogLookupTool.execute({ kind: 'effort', slug: 'qa-cascade-effort' }, { storage });
    expect((lookupEffort as { items: unknown[] }).items).toEqual([]);

    const lookupEquipment = await wodCatalogLookupTool.execute({ kind: 'equipment', slug: 'qa-cascade-equipment' }, { storage });
    expect((lookupEquipment as { items: unknown[] }).items).toEqual([]);

    const stores = buildQueryServiceStoresFromStorage(storage, { coalesce: false });
    const efforts = await stores.effortStore!.getAllEfforts();
    expect(efforts.find((e) => e.slug === 'qa-cascade-effort')).toBeUndefined();
  });

  it('WW-274: getEventsByTimeRange short-circuits inverted and non-finite bounds without calling IDBKeyRange.bound', async () => {
    const client = createClient({ url: ':memory:' });
    const storage = new SqlStorage(libsqlDatabase(client));

    const prevKeyRange = (globalThis as { IDBKeyRange?: unknown }).IDBKeyRange;
    (globalThis as { IDBKeyRange?: unknown }).IDBKeyRange = {
      bound(lower: number, upper: number) {
        if (!Number.isFinite(lower) || !Number.isFinite(upper) || lower > upper) {
          throw new DOMException(
            "Failed to execute 'bound' on 'IDBKeyRange': The lower key is greater than the upper key.",
            'DataError',
          );
        }
        return { lower, upper, lowerOpen: false, upperOpen: false };
      },
    };

    try {
      let indexReads = 0;
      const instrumented = {
        readonly: (storeName: string) => {
          const inner = storage.readonly(storeName as never);
          if (storeName !== 'events') return inner;
          return {
            ...inner,
            getAllFromIndex: (index: string, query?: unknown, count?: number) => {
              indexReads += 1;
              return inner.getAllFromIndex(index, query as never, count);
            },
          };
        },
        readwrite: storage.readwrite.bind(storage),
        transaction: storage.transaction.bind(storage),
        wipe: storage.wipe.bind(storage),
        close: storage.close.bind(storage),
      };

      const stores = buildQueryServiceStoresFromStorage(instrumented as never, { coalesce: false });
      await expect(stores.eventStore!.getEventsByTimeRange(200, 100)).resolves.toEqual([]);
      await expect(stores.eventStore!.getEventsByTimeRange(Number.NaN, 100)).resolves.toEqual([]);
      await expect(stores.eventStore!.getEventsByTimeRange(100, Number.POSITIVE_INFINITY)).resolves.toEqual([]);
      expect(indexReads).toBe(0);
    } finally {
      if (prevKeyRange === undefined) {
        delete (globalThis as { IDBKeyRange?: unknown }).IDBKeyRange;
      } else {
        (globalThis as { IDBKeyRange?: unknown }).IDBKeyRange = prevKeyRange;
      }
    }
  });

  it('WW-036 Slice 2: noteStore.getNotesByType queries notes by-type index and returns matching notes only', async () => {
    const client = createClient({ url: ':memory:' });
    const storage = new SqlStorage(libsqlDatabase(client));

    await storage.transaction(['notes'], 'readwrite', async (tx) => {
      await tx.readwrite('notes').putMany([
        {
          id: 'dash-1',
          title: 'Overview',
          type: 'dashboard',
          rawContent: '# Overview',
          sourceRevision: 1,
          blocks: {},
          createdAt: 1000,
        },
        {
          id: 'wod-1',
          title: 'Fran',
          type: 'wod',
          rawContent: '# Fran',
          sourceRevision: 1,
          blocks: {},
          createdAt: 1000,
        },
      ]);
    });

    let byTypeIndexCalls = 0;
    let getAllNotesCalls = 0;
    const instrumented = {
      readonly: (storeName: string) => {
        const inner = storage.readonly(storeName as never);
        if (storeName !== 'notes') return inner;
        return {
          ...inner,
          getAll: (...args: unknown[]) => {
            getAllNotesCalls += 1;
            return inner.getAll(...(args as []));
          },
          getAllFromIndex: (index: string, query?: unknown, count?: number) => {
            if (index === 'by-type') byTypeIndexCalls += 1;
            return inner.getAllFromIndex(index, query as never, count);
          },
        };
      },
      readwrite: storage.readwrite.bind(storage),
      transaction: storage.transaction.bind(storage),
      wipe: storage.wipe.bind(storage),
      close: storage.close.bind(storage),
    };

    const stores = buildQueryServiceStoresFromStorage(instrumented as never, { coalesce: false });
    expect(typeof stores.noteStore?.getNotesByType).toBe('function');
    const dashboards = await stores.noteStore!.getNotesByType!('dashboard');
    expect(dashboards.map((n) => n.id)).toEqual(['dash-1']);
    expect(byTypeIndexCalls).toBe(1);
    expect(getAllNotesCalls).toBe(0);
  });
});

