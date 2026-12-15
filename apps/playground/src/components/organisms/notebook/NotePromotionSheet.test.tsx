import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { IDBFactory } from 'fake-indexeddb';
import { reconcileNoteBlocks, type Note, type Session } from '@bitcobblers/wod-wiki-core';
import { makeNotebookLinkId } from '@bitcobblers/wod-wiki-engine';
import type { IStorage } from '@bitcobblers/wod-wiki-storage';
import { IndexedDBStorage } from '@bitcobblers/wod-wiki-storage/idb';
import { SqlStorage, libsqlDatabase } from '@bitcobblers/wod-wiki-storage/sql';
import { createClient } from '@libsql/client';
import { PublicationPill } from '@/components/molecules/PublicationPill';
import { NotePromotionSheet } from '@/components/organisms/notebook/NotePromotionSheet';
import * as toastModule from '@/hooks/use-toast';
import { TEST_IDS } from '@/lib/testIds';

describe('NotePromotionSheet', () => {
  afterEach(() => {
    cleanup();
  });

  it('promotes a Journal Note and Session across multiple user Notebooks inline and updates Publication Visibility', async () => {
    const storage = new SqlStorage(libsqlDatabase(createClient({ url: ':memory:' })));
    const raw = '# Isabel\n\n```time\n30 Snatches 135lb\n```\n';
    const blocks = reconcileNoteBlocks(raw, { sourceRevision: 1 });
    const wod = Object.values(blocks)[0]!;

    const note: Note = {
      id: 'note-isabel-1',
      title: 'Isabel',
      rawContent: raw,
      sourceRevision: 1,
      blocks,
      createdAt: 1000,
      type: 'journal',
      seedOrigin: 'user',
    };
    const session: Session = {
      id: 'sess-isabel-1',
      noteId: note.id,
      blockId: wod.id,
      blockVersion: 1,
      origin: 'journal',
      status: 'completed',
      startTime: 1000,
      endTime: 1180,
      duration: 180_000,
      completed: true,
      createdAt: 1180,
    };

    await storage.transaction(['notes', 'block_revisions', 'sessions'], 'readwrite', async (tx) => {
      await tx.readwrite('notes').put(note);
      await tx.readwrite('block_revisions').put({
        noteId: note.id,
        blockId: wod.id,
        version: 1,
        kind: 'wod',
        rawContent: raw.slice(wod.from, wod.to),
        savedAt: 1000,
        dialect: 'time',
      });
      await tx.readwrite('sessions').put(session);
    });

    render(
      <MemoryRouter>
        <PublicationPill
          noteId="note-isabel-1"
          sessions={[session]}
          storageOverride={storage}
        />
      </MemoryRouter>,
    );

    const pill = screen.getByTestId('publication-pill');
    expect(pill.getAttribute('data-visibility')).toBe('Private');

    fireEvent.click(pill);
    await waitFor(() => {
      expect(screen.getByTestId('publication-pill-popover')).toBeDefined();
    });

    const newNbInput = screen.getByTestId('promotion-new-notebook-input');
    const newNbBtn = screen.getByTestId('promotion-new-notebook-submit');

    fireEvent.change(newNbInput, { target: { value: 'Barbell Club' } });
    fireEvent.click(newNbBtn);
    await waitFor(() => {
      expect(screen.getByTestId('promotion-notebook-chip-notebook/barbell-club')).toBeDefined();
    });

    fireEvent.change(newNbInput, { target: { value: 'PR Vault' } });
    fireEvent.click(newNbBtn);
    await waitFor(() => {
      expect(screen.getByTestId('promotion-notebook-chip-notebook/pr-vault')).toBeDefined();
    });

    const savedNote = await storage.readonly('notes').get('note-isabel-1');
    expect(savedNote?.notebookIds).toEqual([
      'notebook/barbell-club',
      'notebook/pr-vault',
    ]);

    const publicToggle = screen.getByTestId('publication-notebook-public-toggle');
    fireEvent.click(publicToggle);
    await waitFor(() => {
      expect(screen.getByTestId('publication-pill').getAttribute('data-visibility')).toBe('Published Note');
    });

    const sessToggle = screen.getByTestId('publication-session-toggle-sess-isabel-1');
    fireEvent.click(sessToggle);
    await waitFor(() => {
      expect(screen.getByTestId('publication-pill').getAttribute('data-visibility')).toBe('Published Note + Data');
    });

    await storage.close();
  });

  it('WW-147: promotes an unfiled note into an existing notebook via + Promote without looping onChanged on mount', async () => {
    const storage = new SqlStorage(libsqlDatabase(createClient({ url: ':memory:' })));

    await storage.readwrite('notes').put({
      id: 'note-unfiled-1',
      title: 'Unfiled WOD',
      rawContent: '# Unfiled WOD\n',
      blocks: {},
      createdAt: 1_700_000_000_000,
      sourceRevision: 1,
      type: 'note',
      seedOrigin: 'user',
      notebookIds: [],
    });
    await storage.readwrite('notes').put({
      id: 'notebook/qa-cf-scoring-2099',
      title: 'QA CF Scoring 2099',
      rawContent: '# QA CF Scoring 2099\n',
      blocks: {},
      createdAt: 1_700_000_000_000,
      sourceRevision: 1,
      type: 'notebook',
      notebookId: 'notebook/qa-cf-scoring-2099',
      seedOrigin: 'user',
      public: false,
    });

    let onChangedCalls = 0;
    render(
      <MemoryRouter>
        <PublicationPill
          noteId="note-unfiled-1"
          storageOverride={storage}
          onChanged={() => {
            onChangedCalls += 1;
          }}
        />
      </MemoryRouter>,
    );

    const pill = screen.getByTestId('publication-pill');
    fireEvent.click(pill);
    const promoteBtn = await waitFor(() => screen.getByTestId('promotion-notebook-promote-qa-cf-scoring-2099'));
    // Initial mount refresh must never invoke onChanged (prevents NoteByIdPage re-render storm)
    expect(onChangedCalls).toBe(0);

    fireEvent.click(promoteBtn);
    await waitFor(async () => {
      const updated = await storage.readonly('notes').get('note-unfiled-1');
      expect(updated?.notebookIds).toContain('notebook/qa-cf-scoring-2099');
    });
    expect(onChangedCalls).toBe(1);

    await storage.close();
  });

  it('WW-215: lists active user notebook membership in the sheet and detaches cleanly via explicit Remove button', async () => {
    const storage = new SqlStorage(libsqlDatabase(createClient({ url: ':memory:' })));
    const now = Date.now();
    await storage.readwrite('notes').put({
      id: 'notebook/barbell-club',
      title: 'Barbell Club',
      rawContent: '# Barbell Club',
      sourceRevision: 1,
      blocks: {},
      type: 'note',
      notebookId: 'notebook/barbell-club',
      notebookIds: ['notebook/barbell-club'],
      seedOrigin: 'user',
      createdAt: now,
    });
    await storage.readwrite('notes').put({
      id: 'notebook/qa-kettlebell',
      title: 'QA Kettlebell',
      rawContent: '# QA Kettlebell',
      sourceRevision: 1,
      blocks: {},
      type: 'note',
      notebookId: 'notebook/qa-kettlebell',
      notebookIds: ['notebook/qa-kettlebell'],
      seedOrigin: 'user',
      createdAt: now,
    });
    await storage.readwrite('notes').put({
      id: 'note-with-memberships',
      title: 'My Barbell Note',
      rawContent: '# My Barbell Note',
      sourceRevision: 1,
      blocks: {},
      type: 'journal',
      notebookId: 'notebook/qa-kettlebell',
      notebookIds: ['notebook/qa-kettlebell', 'notebook/barbell-club'],
      seedOrigin: 'user',
      createdAt: now,
    });

    render(
      <MemoryRouter>
        <PublicationPill
          noteId="note-with-memberships"
          storageOverride={storage}
        />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByTestId('publication-pill'));
    const barbellRow = await waitFor(() => screen.getByTestId('promotion-notebook-chip-notebook/barbell-club'));
    expect(barbellRow.textContent).toContain('Barbell Club');
    expect(barbellRow.textContent).toContain('Private');
    expect(barbellRow.querySelector('input[type="checkbox"]')).not.toBeNull();

    const toggleBtn = barbellRow.querySelector('button[role="checkbox"]')!;
    expect(toggleBtn).not.toBeNull();
    expect(toggleBtn.getAttribute('aria-checked')).toBe('true');

    // WW-215: explicit Remove button is rendered on member rows and detaches cleanly.
    const removeBtn = screen.getByTestId(`${TEST_IDS.PROMOTION_NOTEBOOK_REMOVE_PREFIX}barbell-club`);
    expect(removeBtn.textContent).toContain('Remove');
    fireEvent.click(removeBtn);
    await waitFor(async () => {
      const updated = await storage.readonly('notes').get('note-with-memberships');
      expect(updated?.notebookIds ?? []).not.toContain('notebook/barbell-club');
      expect(updated?.notebookIds ?? []).toContain('notebook/qa-kettlebell');
    });

    // After removal, row flips back to unchecked + Promote affordance
    await waitFor(() => {
      const updatedRow = screen.getByTestId('promotion-notebook-chip-notebook/barbell-club');
      expect(updatedRow.querySelector('button[role="checkbox"]')?.getAttribute('aria-checked')).toBe('false');
      expect(screen.getByTestId('promotion-notebook-promote-barbell-club')).toBeDefined();
    });

    await storage.close();
  });

  it('WW-277: hides hidden system notebooks (custom, defaults, guides) from promotion rows, primary fallback, and read-only fork picker', async () => {
    const storage = new SqlStorage(libsqlDatabase(createClient({ url: ':memory:' })));
    const now = Date.now();
    await storage.transaction(['notes'], 'readwrite', async (tx) => {
      const store = tx.readwrite('notes');
      for (const [slug, title] of [
        ['custom', 'Custom'],
        ['defaults', 'Defaults'],
        ['guides', 'Guides'],
        ['barbell-club', 'Barbell Club'],
      ] as const) {
        await store.put({
          id: `notebook/${slug}`,
          title,
          rawContent: `# ${title}`,
          sourceRevision: 1,
          blocks: {},
          type: 'note',
          notebookId: `notebook/${slug}`,
          notebookIds: [`notebook/${slug}`],
          seedOrigin: 'user',
          createdAt: now,
        });
      }
      // Starter note with legacy notebook/custom link alongside notebook/journal
      await store.put({
        id: 'note-legacy-custom',
        title: 'My Workout',
        rawContent: '# My Workout\n',
        sourceRevision: 1,
        blocks: {},
        type: 'journal',
        notebookId: 'notebook/custom',
        notebookIds: ['notebook/journal', 'notebook/custom'],
        seedOrigin: 'user',
        createdAt: now,
      });
      await store.put({
        id: 'feed-fran',
        title: 'Fran',
        rawContent: '# Fran\n',
        sourceRevision: 1,
        blocks: {},
        type: 'note',
        seedOrigin: 'seed',
        feedOrigin: 'feed',
        feedSourceId: 'sport-crossfit',
        sourceId: 'notebook:crossfit-girls/fran',
        createdAt: now,
      });
    });

    try {
      // 1. User note with seeded notebook/custom landing + legacy link + summary.notebookId = 'notebook/custom'
      const firstRender = render(
        <MemoryRouter>
          <NotePromotionSheet
            open={true}
            onOpenChange={() => {}}
            noteId="note-legacy-custom"
            storageInstance={storage}
            summary={{
              notebookId: 'notebook/custom',
              notebookPublic: false,
              publicSessions: 0,
              totalSessions: 0,
              visibility: 'Private',
            }}
            noteSessions={[]}
            onRefresh={async () => {}}
          />
        </MemoryRouter>,
      );

      await waitFor(() => {
        expect(screen.getByTestId('promotion-notebook-chip-notebook/barbell-club')).toBeDefined();
      });
      expect(screen.queryByTestId('promotion-notebook-chip-notebook/custom')).toBeNull();
      expect(screen.queryByTestId('promotion-notebook-chip-notebook/defaults')).toBeNull();
      expect(screen.queryByTestId('promotion-notebook-chip-notebook/guides')).toBeNull();
      // primaryUserNotebook fallback must NOT surface notebook/custom toggle
      expect(screen.queryByTestId('publication-notebook-public-toggle')).toBeNull();
      expect(screen.queryByText('notebook/custom')).toBeNull();

      // Visible user notebook still promotes normally
      fireEvent.click(screen.getByTestId('promotion-notebook-promote-barbell-club'));
      await waitFor(async () => {
        const updated = await storage.readonly('notes').get('note-legacy-custom');
        expect(updated?.notebookIds).toContain('notebook/barbell-club');
      });

      firstRender.unmount();

      // 2. Read-only feed note fork picker must include Journal + Barbell Club, never notebook/custom/defaults/guides
      render(
        <MemoryRouter>
          <NotePromotionSheet
            open={true}
            onOpenChange={() => {}}
            noteId="feed-fran"
            storageInstance={storage}
            isReadOnlyFeedNote={true}
            summary={{
              notebookPublic: false,
              publicSessions: 0,
              totalSessions: 0,
              visibility: 'Private',
              displayLabel: 'Subscribed Feed',
            }}
            noteSessions={[]}
            onRefresh={async () => {}}
          />
        </MemoryRouter>,
      );

      const forkSelect = (await waitFor(() =>
        screen.getByLabelText('Fork to editable personal notebook'),
      )) as HTMLSelectElement;
      await waitFor(() => {
        const values = Array.from(forkSelect.options).map((o) => o.value);
        expect(values).toContain('notebook/journal');
        expect(values).toContain('notebook/barbell-club');
      });
      const optionValues = Array.from(forkSelect.options).map((o) => o.value);
      expect(optionValues).not.toContain('notebook/custom');
      expect(optionValues).not.toContain('notebook/defaults');
      expect(optionValues).not.toContain('notebook/guides');
    } finally {
      await storage.close();
    }
  });

  it('WW-272: Create & Promote persists landing and membership across real IndexedDB close/reopen and awaits async onChanged before toast', async () => {
    const prevIndexedDB = globalThis.indexedDB;
    globalThis.indexedDB = new IDBFactory();
    const dbName = `ww272-sheet-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const noteId = '01a27743-0000-7000-8000-000000000272';
    const events: string[] = [];
    const toastSpy = vi.spyOn(toastModule, 'toast').mockImplementation((input) => {
      events.push(`toast:${String(input.title)}`);
      return { id: 'mock-toast', dismiss: () => {}, update: () => {} };
    });

    const storage1 = new IndexedDBStorage({ dbName });
    let storage2: IndexedDBStorage | null = null;
    try {
      const now = 1_700_000_000_000;
      await storage1.transaction(['notes', 'notebook_links'], 'readwrite', async (tx) => {
        await tx.readwrite('notes').put({
          id: 'notebook/qa-kettlebell-cycle',
          title: 'QA Kettlebell Cycle',
          rawContent: '---\ntitle: QA Kettlebell Cycle\n---\n\n# QA Kettlebell Cycle\n',
          sourceRevision: 1,
          blocks: {},
          type: 'note',
          notebookId: 'notebook/qa-kettlebell-cycle',
          notebookIds: ['notebook/qa-kettlebell-cycle'],
          seedOrigin: 'user',
          createdAt: now,
        });
        await tx.readwrite('notes').put({
          id: noteId,
          title: 'Kettlebell Day 1',
          rawContent: '# Kettlebell Day 1\n\n```time\n100 Swings\n```\n',
          sourceRevision: 1,
          blocks: reconcileNoteBlocks('# Kettlebell Day 1\n\n```time\n100 Swings\n```\n', {
            sourceRevision: 1,
          }),
          type: 'note',
          notebookId: 'notebook/qa-kettlebell-cycle',
          notebookIds: ['notebook/qa-kettlebell-cycle'],
          seedOrigin: 'user',
          createdAt: now,
        });
        await tx.readwrite('notebook_links').put({
          id: makeNotebookLinkId('notebook/qa-kettlebell-cycle', 'note', noteId),
          notebookId: 'notebook/qa-kettlebell-cycle',
          targetKind: 'note',
          targetId: noteId,
          noteId,
          createdAt: now,
        });
      });

      const { unmount } = render(
        <MemoryRouter>
          <PublicationPill
            noteId={noteId}
            storageOverride={storage1}
            onChanged={async () => {
              events.push('onChanged:start');
              await new Promise((resolve) => setTimeout(resolve, 25));
              events.push('onChanged:end');
            }}
          />
        </MemoryRouter>,
      );

      fireEvent.click(screen.getByTestId('publication-pill'));
      await waitFor(() => {
        expect(screen.getByTestId('promotion-notebook-chip-notebook/qa-kettlebell-cycle')).toBeDefined();
      });

      fireEvent.change(screen.getByTestId('promotion-new-notebook-input'), {
        target: { value: 'Cycle Archive' },
      });
      fireEvent.click(screen.getByTestId('promotion-new-notebook-submit'));

      await waitFor(() => {
        expect(events).toContain('toast:Added to Notebook');
      });

      // Async parent onChanged must finish before success toast fires.
      expect(events.indexOf('onChanged:end')).toBeGreaterThan(-1);
      expect(events.indexOf('onChanged:end')).toBeLessThan(events.indexOf('toast:Added to Notebook'));

      const archiveChip = screen.getByTestId('promotion-notebook-chip-notebook/cycle-archive');
      expect(archiveChip.querySelector('button[role="checkbox"]')?.getAttribute('aria-checked')).toBe('true');

      unmount();
      await storage1.close();

      // Cold reopen against fresh IndexedDBStorage instance on the same DB.
      storage2 = new IndexedDBStorage({ dbName });
      const reopenedLanding = await storage2.readonly('notes').get('notebook/cycle-archive');
      const reopenedNote = await storage2.readonly('notes').get(noteId);
      const reopenedLinks = await storage2.readonly('notebook_links').getAllFromIndex('by-note', noteId);

      expect(reopenedLanding).toBeDefined();
      expect(reopenedLanding?.type).toBe('note');
      expect(reopenedLanding?.notebookId).toBe('notebook/cycle-archive');
      expect(reopenedLanding?.seedOrigin).toBe('user');
      expect(reopenedNote?.notebookIds).toEqual([
        'notebook/qa-kettlebell-cycle',
        'notebook/cycle-archive',
      ]);
      expect(reopenedLinks.map((l) => l.notebookId).sort()).toEqual([
        'notebook/cycle-archive',
        'notebook/qa-kettlebell-cycle',
      ]);

      render(
        <MemoryRouter>
          <PublicationPill noteId={noteId} storageOverride={storage2} />
        </MemoryRouter>,
      );
      fireEvent.click(screen.getByTestId('publication-pill'));
      await waitFor(() => {
        const kbRow = screen.getByTestId('promotion-notebook-chip-notebook/qa-kettlebell-cycle');
        const archiveRow = screen.getByTestId('promotion-notebook-chip-notebook/cycle-archive');
        expect(kbRow.querySelector('button[role="checkbox"]')?.getAttribute('aria-checked')).toBe('true');
        expect(archiveRow.querySelector('button[role="checkbox"]')?.getAttribute('aria-checked')).toBe('true');
      });
    } finally {
      toastSpy.mockRestore();
      await storage2?.close().catch(() => {});
      await storage1.close().catch(() => {});
      globalThis.indexedDB = prevIndexedDB;
    }
  });

  it('WW-272: surfaces destructive error toast and never reports Added to Notebook when commit or post-commit readback fails', async () => {
    const baseStorage = new SqlStorage(libsqlDatabase(createClient({ url: ':memory:' })));
    const noteId = 'note-ww272-fail';
    await baseStorage.readwrite('notes').put({
      id: noteId,
      title: 'Failure Path WOD',
      rawContent: '# Failure Path WOD\n',
      sourceRevision: 1,
      blocks: {},
      type: 'journal',
      seedOrigin: 'user',
      createdAt: 1000,
    });

    let failTransactions = true;
    let failNextReadback = false;
    const flakyStorage: IStorage = {
      readonly: (storeName) => {
        const store = baseStorage.readonly(storeName);
        if (storeName === 'notes') {
          return new Proxy(store, {
            get(target, prop, receiver) {
              if (prop === 'getAll') {
                return async () => {
                  if (failNextReadback) {
                    failNextReadback = false;
                    throw new Error('IDB readback unavailable');
                  }
                  return target.getAll();
                };
              }
              const value = Reflect.get(target, prop, receiver);
              return typeof value === 'function' ? value.bind(target) : value;
            },
          }) as typeof store;
        }
        return store;
      },
      readwrite: (storeName) => baseStorage.readwrite(storeName),
      transaction: async (stores, mode, fn) => {
        if (failTransactions && mode === 'readwrite') {
          throw new Error('IDB quota exceeded');
        }
        return baseStorage.transaction(stores, mode, fn);
      },
      close: () => baseStorage.close(),
      wipe: () => baseStorage.wipe(),
    };

    const toastCalls: Array<{ title?: unknown; variant?: unknown }> = [];
    const toastSpy = vi.spyOn(toastModule, 'toast').mockImplementation((input) => {
      toastCalls.push({ title: input.title, variant: input.variant });
      return { id: 'mock-toast', dismiss: () => {}, update: () => {} };
    });

    try {
      render(
        <MemoryRouter>
          <PublicationPill noteId={noteId} storageOverride={flakyStorage} />
        </MemoryRouter>,
      );

      fireEvent.click(screen.getByTestId('publication-pill'));
      await waitFor(() => {
        expect(screen.getByTestId('publication-pill-popover')).toBeDefined();
      });

      // Case 1: transaction failure -> destructive toast, never Added to Notebook.
      fireEvent.change(screen.getByTestId('promotion-new-notebook-input'), {
        target: { value: 'Quota Fail' },
      });
      fireEvent.click(screen.getByTestId('promotion-new-notebook-submit'));

      await waitFor(() => {
        expect(toastCalls).toContainEqual({
          title: 'Could not create Notebook',
          variant: 'destructive',
        });
      });
      expect(toastCalls.some((c) => c.title === 'Added to Notebook')).toBe(false);
      expect(await baseStorage.readonly('notes').get('notebook/quota-fail')).toBeUndefined();

      // Case 2: transaction commits, but post-commit readback throws -> destructive toast, never Added to Notebook.
      toastCalls.length = 0;
      failTransactions = false;
      failNextReadback = true;

      fireEvent.change(screen.getByTestId('promotion-new-notebook-input'), {
        target: { value: 'Readback Fail' },
      });
      fireEvent.click(screen.getByTestId('promotion-new-notebook-submit'));

      await waitFor(() => {
        expect(toastCalls).toContainEqual({
          title: 'Could not create Notebook',
          variant: 'destructive',
        });
      });
      expect(toastCalls.some((c) => c.title === 'Added to Notebook')).toBe(false);
    } finally {
      toastSpy.mockRestore();
      await baseStorage.close();
    }
  });

  it('WW-272: awaits ensureReady before writing inside Create & Promote', async () => {
    const storage = new SqlStorage(libsqlDatabase(createClient({ url: ':memory:' })));
    const noteId = 'note-ww272-ready';
    await storage.readwrite('notes').put({
      id: noteId,
      title: 'Ready Gate WOD',
      rawContent: '# Ready Gate WOD\n',
      sourceRevision: 1,
      blocks: {},
      type: 'journal',
      seedOrigin: 'user',
      createdAt: 1000,
    });

    const ensureReady = vi.fn(() => Promise.resolve());
    const txSpy = vi.spyOn(storage, 'transaction');
    const toastSpy = vi.spyOn(toastModule, 'toast').mockImplementation(() => ({
      id: 'mock-toast',
      dismiss: () => {},
      update: () => {},
    }));

    try {
      render(
        <MemoryRouter>
          <NotePromotionSheet
            open={true}
            onOpenChange={() => {}}
            noteId={noteId}
            storageInstance={storage}
            ensureReady={ensureReady}
            summary={{
              notebookId: 'notebook/journal',
              notebookPublic: false,
              publicSessions: 0,
              totalSessions: 0,
              visibility: 'Private',
            }}
            noteSessions={[]}
            onRefresh={async () => {}}
          />
        </MemoryRouter>,
      );

      await waitFor(() => {
        expect(screen.getByTestId('promotion-new-notebook-input')).toBeDefined();
        expect(ensureReady).toHaveBeenCalled();
      });

      // Arm a deferred ensureReady gate for the Create & Promote mutation itself.
      let resolveMutationReady!: () => void;
      ensureReady.mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            resolveMutationReady = resolve;
          }),
      );
      txSpy.mockClear();

      fireEvent.change(screen.getByTestId('promotion-new-notebook-input'), {
        target: { value: 'Gated Notebook' },
      });
      fireEvent.click(screen.getByTestId('promotion-new-notebook-submit'));

      // Give microtasks a turn: transaction must NOT run while ensureReady is pending.
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(txSpy).not.toHaveBeenCalled();

      resolveMutationReady();
      await waitFor(() => {
        expect(screen.getByTestId('promotion-notebook-chip-notebook/gated-notebook')).toBeDefined();
      });
      expect(txSpy).toHaveBeenCalledTimes(1);
    } finally {
      toastSpy.mockRestore();
      await storage.close();
    }
  });
});
