import { describe, expect, it } from 'bun:test';
import {
  InMemoryStorage,
  type IReadOnlyStore,
  type IStorage,
  type StoreName,
  type StoreType,
} from '@bitcobblers/wod-wiki-storage';
import type { Note } from '@/types/storage';
import { IndexedDbFieldCatalog, startFieldCatalogBackfill } from './fieldCatalog';

function makeFrontmatterNote(index: number): Note {
  const id = `note-${String(index).padStart(4, '0')}`;
  return {
    id,
    title: `Note ${index}`,
    type: 'note',
    createdAt: 1_700_000_000_000 + index * 1000,
    rawContent: [
      '---',
      `rpe: ${(index % 10) + 1}`,
      `cohort: group-${index % 3}`,
      '---',
      `# Note ${index}`,
    ].join('\n'),
    sourceRevision: 1,
    blocks: {},
  } as Note;
}

/**
 * Wraps an IStorage to record every `readonly('notes').getAll(...)` invocation,
 * allowing tests to verify bounded paging and forbid full-store scans.
 */
function instrumentNotesGetAll(inner: IStorage) {
  const calls: Array<{ query: unknown; count: number | undefined }> = [];
  const wrapped: IStorage = {
    readonly<S extends StoreName>(store: S): IReadOnlyStore<StoreType<S>> {
      const delegate = inner.readonly(store);
      if (store !== 'notes') return delegate;
      return {
        get: (k) => delegate.get(k),
        getMany: (ks) => delegate.getMany(ks),
        getAll: (query, count) => {
          calls.push({ query, count });
          return delegate.getAll(query, count);
        },
        getAllFromIndex: (idx, q, c) => delegate.getAllFromIndex(idx, q, c),
        getAllFromIndexMany: (idx, ks) => delegate.getAllFromIndexMany(idx, ks),
        count: (q) => delegate.count(q),
        countFromIndex: (idx, q) => delegate.countFromIndex(idx, q),
      };
    },
    readwrite: (store) => inner.readwrite(store),
    transaction: (stores, mode, fn) => inner.transaction(stores, mode, fn),
    wipe: () => inner.wipe(),
    close: () => inner.close(),
  };
  return { storage: wrapped, calls };
}

describe('startFieldCatalogBackfill (WW-036 Slice 2)', () => {
  it('pages >50 notes with bounded key-range chunks and never issues an unbounded notes.getAll()', async () => {
    const inner = new InMemoryStorage();
    const totalNotes = 125;
    await inner.transaction(['notes'], 'readwrite', async (tx) => {
      const notesStore = tx.readwrite('notes');
      for (let i = 1; i <= totalNotes; i += 1) {
        await notesStore.put(makeFrontmatterNote(i));
      }
    });

    const { storage, calls } = instrumentNotesGetAll(inner);
    await startFieldCatalogBackfill(storage);

    // Every notes.getAll call must specify a bounded chunk size (50), never undefined.
    expect(calls.length).toBeGreaterThanOrEqual(3);
    for (const call of calls) {
      expect(call.count).toBe(50);
    }

    // Backfill completed and indexed all note sources into the catalog.
    const meta = await inner.readonly('field_catalog_meta').get('backfill');
    expect(meta?.status).toBe('complete');
    expect(meta?.cursor?.notes).toBe('note-0125');

    const catalog = new IndexedDbFieldCatalog(inner);
    const rpe = await catalog.lookup('rpe');
    const cohort = await catalog.lookup('cohort');
    expect(rpe.length).toBeGreaterThan(0);
    expect(cohort.length).toBeGreaterThan(0);
    const sources = await inner.readonly('field_sources').getAll();
    expect(sources.filter((s) => s.id.startsWith('note:')).length).toBe(totalNotes);
    catalog.dispose();
  });

  it('resumes from a persisted cursor.notes without re-scanning earlier notes', async () => {
    const inner = new InMemoryStorage();
    await inner.transaction(['notes', 'field_catalog_meta'], 'readwrite', async (tx) => {
      const notesStore = tx.readwrite('notes');
      for (let i = 1; i <= 75; i += 1) {
        await notesStore.put(makeFrontmatterNote(i));
      }
      await tx.readwrite('field_catalog_meta').put({
        id: 'backfill',
        status: 'initializing',
        cursor: { notes: 'note-0050' },
        revision: 1,
        updatedAt: Date.now(),
      });
    });

    const { storage, calls } = instrumentNotesGetAll(inner);
    await startFieldCatalogBackfill(storage);

    // Only 25 notes remain after cursor 'note-0050' -> single bounded page!
    expect(calls.length).toBe(1);
    expect(calls[0]?.count).toBe(50);
    expect(calls[0]?.query).toBeDefined();

    const sources = await inner.readonly('field_sources').getAll();
    const noteSourceIds = sources
      .filter((s) => s.id.startsWith('note:'))
      .map((s) => s.id)
      .sort();
    expect(noteSourceIds).toHaveLength(25);
    expect(noteSourceIds[0]).toBe('note:note-0051');
    expect(noteSourceIds[24]).toBe('note:note-0075');
  });
});
