import { afterEach, describe, expect, it, vi } from 'vitest';
import { useEffect } from 'react';
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { reconcileNoteBlocks } from '@bitcobblers/wod-wiki-core';
import { InMemoryStorage } from '@bitcobblers/wod-wiki-storage';
import { IndexedDBContentProvider } from '@/services/content/IndexedDBContentProvider';
import {
  renderWithPlaygroundHost,
  type PlaygroundRenderResult,
} from '@/testing/host';
import * as feedCatalogModule from '@/services/feed/feedCatalog';
import {
  drainLazyBodySyncQueue,
  listQueuedLazyBodySyncs,
} from '@/services/feed/lazySyncQueue';
import {
  markFeedSyncSettled,
  markFeedSyncStarted,
  resetFeedReadinessForTest,
} from '@/services/feed/feedReadiness';
import { invalidateSeedContent } from '@/services/content/seedContent';
import {
  beginSyncActivity,
  reportSyncResult,
  resetSyncActivityForTest,
} from '@/services/syncActivity';
import { storageService } from '@/services/storage';
import { TEST_IDS } from '@/lib/testIds';
import { pendingRuntimes } from '../runtimeStore';
import { journalNotes } from '../services/journalNotes';
import { useNav, type L3ActionItem } from '../nav/NavContext';
import type { MenuEntry } from '../nav/menuModel';
import type { NavItemL3 } from '../nav/navTypes';
import { NoteByIdPage } from './NoteByIdPage';

function L3ActionProbe({
  onActions,
  onItems,
  onConnections,
}: {
  onActions?: (items: L3ActionItem[]) => void;
  onItems?: (items: NavItemL3[]) => void;
  onConnections?: (items: MenuEntry[]) => void;
}) {
  const { l3Actions, l3Items, l3Connections } = useNav();
  useEffect(() => {
    onConnections?.(l3Connections ?? []);
  }, [l3Connections, onConnections]);
  useEffect(() => {
    onActions?.(l3Actions ?? []);
  }, [l3Actions, onActions]);
  useEffect(() => {
    onItems?.(l3Items ?? []);
  }, [l3Items, onItems]);
  return null;
}

describe('NoteByIdPage Delete note action (WW-005)', () => {
  const activeHosts: PlaygroundRenderResult[] = [];

  afterEach(async () => {
    cleanup();
    for (const h of activeHosts.splice(0)) {
      await h.cleanup();
    }
  });

  it('exposes Delete note for user-owned journal notes, requires confirmation, deletes via journalNotes.delete, and navigates to the journal day', async () => {
    let latestActions: L3ActionItem[] = [];

    const host = await renderWithPlaygroundHost(
      <>
        <L3ActionProbe onActions={(items) => { latestActions = items; }} />
        <NoteByIdPage noteId="placeholder" theme="light" />
      </>,
      { route: '/journal' },
    );
    activeHosts.push(host);

    const created = await journalNotes.create({
      journalDate: '2026-10-24',
      title: 'Morning Lift',
      rawContent: '# Morning Lift\n\n```wod\n5x5 Back Squat\n```',
      type: 'journal',
    });

    await host.cleanup();
    activeHosts.pop();

    const noteHost = await renderWithPlaygroundHost(
      <>
        <L3ActionProbe onActions={(items) => { latestActions = items; }} />
        <NoteByIdPage noteId="user-journal-note-1" theme="light" />
      </>,
      {
        route: '/note/user-journal-note-1',
        world: {
          notes: [
            {
              id: 'user-journal-note-1',
              title: 'Morning Lift',
              rawContent: '# Morning Lift\n\n```wod\n5x5 Back Squat\n```',
              type: 'journal',
              notebookId: 'notebook/journal',
            },
          ],
          pages: [
            {
              id: 'page-2026-10-24',
              date: '2026-10-24',
              createdAt: created.createdAt,
            },
          ],
          pageNotes: [
            {
              id: 'page-2026-10-24:user-journal-note-1',
              pageId: 'page-2026-10-24',
              noteId: 'user-journal-note-1',
              position: 0,
              createdAt: created.createdAt,
            },
          ],
        },
      },
    );
    activeHosts.push(noteHost);

    await waitFor(() => {
      expect(latestActions.some((a) => a.label === 'Delete note')).toBe(true);
    });

    const deleteAction = latestActions.find((a) => a.label === 'Delete note')!;
    await act(async () => {
      deleteAction.onRun();
    });

    // Confirmation dialog opens; note is NOT deleted yet.
    expect(await screen.findByTestId('note-delete-confirm')).toBeTruthy();
    expect(await noteHost.storage.readonly('notes').get('user-journal-note-1')).toBeDefined();

    // Cancel keeps the note intact.
    fireEvent.click(screen.getByTestId('note-delete-cancel'));
    await waitFor(() => {
      expect(screen.queryByTestId('note-delete-confirm')).toBeNull();
    });
    expect(await noteHost.storage.readonly('notes').get('user-journal-note-1')).toBeDefined();

    // Re-open Delete note and confirm deletion.
    await act(async () => {
      latestActions.find((a) => a.label === 'Delete note')!.onRun();
    });
    const confirmBtn = await screen.findByTestId('note-delete-confirm');
    await act(async () => {
      fireEvent.click(confirmBtn);
    });

    await waitFor(async () => {
      expect(await noteHost.storage.readonly('notes').get('user-journal-note-1')).toBeUndefined();
    });
    expect(noteHost.getLocation().pathname).toBe('/day/2026-10-24');
  });

  it('navigates to /journal after deleting an undated user note', async () => {
    let latestActions: L3ActionItem[] = [];

    const host = await renderWithPlaygroundHost(
      <>
        <L3ActionProbe onActions={(items) => { latestActions = items; }} />
        <NoteByIdPage noteId="undated-user-note" theme="light" />
      </>,
      {
        route: '/note/undated-user-note',
        world: {
          notes: [
            {
              id: 'undated-user-note',
              title: 'Scratch Workout',
              rawContent: '# Scratch Workout\n\n```wod\n20:00 Run\n```',
              type: 'note',
            },
          ],
        },
      },
    );
    activeHosts.push(host);

    await waitFor(() => {
      expect(latestActions.some((a) => a.label === 'Delete note')).toBe(true);
    });

    await act(async () => {
      latestActions.find((a) => a.label === 'Delete note')!.onRun();
    });
    await act(async () => {
      fireEvent.click(await screen.findByTestId('note-delete-confirm'));
    });

    await waitFor(async () => {
      expect(await host.storage.readonly('notes').get('undated-user-note')).toBeUndefined();
    });
    expect(host.getLocation().pathname).toBe('/journal');
  });

  it('hides Delete note for read-only / seed-owned notes', async () => {
    let latestActions: L3ActionItem[] = [];

    const host = await renderWithPlaygroundHost(
      <>
        <L3ActionProbe onActions={(items) => { latestActions = items; }} />
        <NoteByIdPage noteId="seed-fran" theme="light" />
      </>,
      {
        route: '/note/seed-fran',
        world: {
          notes: [
            {
              id: 'seed-fran',
              title: 'Fran',
              rawContent: '# Fran\n\n```wod\n21-15-9\n  Thruster\n  Pull-up\n```',
              seedOrigin: 'seed',
              feedOrigin: 'feed',
              feedSourceId: 'sport-crossfit',
              sourcePath: 'markdown/collections/crossfit-girls/fran.md',
            },
          ],
        },
      },
    );
    activeHosts.push(host);

    await waitFor(() => {
      expect(latestActions.some((a) => a.label === 'Clone')).toBe(true);
    });
    expect(latestActions.some((a) => a.label === 'Delete note')).toBe(false);
  });

  it('renders 3-state authorship badge, Fork to My Notes, and remote on-demand loading/error fallback + starts workout without ghost notes', async () => {
    const cindyRaw = '# Cindy\n\n```wod\n20:00 AMRAP\n  5 Pull-up\n  10 Push-up\n  15 Air Squat\n```';
    const cindyBlocks = reconcileNoteBlocks(cindyRaw, { sourceRevision: 1 });
    const spy = vi.spyOn(feedCatalogModule, 'resolveRemoteWorkout').mockResolvedValue({
      canonicalNoteId: 'remote-uuid-1',
      remoteNoteId: 'remote:sport-crossfit:remote-uuid-1',
      feedId: 'sport-crossfit',
      fromCache: false,
      note: {
        id: 'remote-uuid-1',
        title: 'Cindy',
        rawContent: cindyRaw,
        sourceRevision: 1,
        blocks: cindyBlocks,
        createdAt: Date.now(),
        seedOrigin: 'seed',
        feedOrigin: 'feed',
        feedSourceId: 'sport-crossfit',
        retention: 'cached',
        upstreamStatus: 'live',
      },
      seedRow: {
        path: 'girls/cindy.md',
        content: cindyRaw,
        blocks: cindyBlocks,
        blockIndex: [],
        blockEfforts: [],
        blockEquipment: [],
      },
      row: {
        path: 'girls/cindy.md',
        content: cindyRaw,
        blocks: cindyBlocks,
        blockIndex: [],
        blockEfforts: [],
        blockEquipment: [],
      },
    });

    try {
      localStorage.removeItem('wodwiki:pending-note-saves:v1');
      let latestActions: L3ActionItem[] = [];
      const host = await renderWithPlaygroundHost(
        <>
          <L3ActionProbe onActions={(items) => { latestActions = items; }} />
          <NoteByIdPage noteId="remote:sport-crossfit:remote-uuid-1" theme="light" />
        </>,
        { route: '/note/remote:sport-crossfit:remote-uuid-1' },
      );
      activeHosts.push(host);

      await waitFor(() => {
        expect(screen.getByTestId('publication-pill').getAttribute('data-source-state')).toBe('feed-remote');
      });
      const sourcePillButton = screen.getByTestId('publication-pill');
      expect(sourcePillButton.getAttribute('aria-label')).toContain('CrossFit');
      expect(sourcePillButton.textContent).toBe('');
      expect(screen.getByRole('button', { name: /Fork to My Notes/i })).toBeDefined();
      expect(spy).toHaveBeenCalledTimes(1);

      // Start / Log Workout lives in L3 Actions rather than the top meta row.
      expect(screen.queryByTestId('note-header-meta-row')).toBeNull();
      await waitFor(() => expect(screen.getByTestId('publication-pill')).toBeDefined());
      const startL3Action = await waitFor(() => {
        const action = latestActions.find((a) => a.label === 'Start / Log Workout');
        expect(action).toBeDefined();
        return action!;
      });
      await act(async () => {
        startL3Action.onRun();
      });

      await waitFor(() => {
        expect(host.getLocation().pathname).toMatch(/^\/run\//);
      });

      const pinnedNote = await host.storage.readonly('notes').get('remote-uuid-1');
      expect(pinnedNote?.retention).toBe('session-pinned');

      const allNotes = await host.storage.readonly('notes').getAll();
      expect(allNotes.filter((n) => n.type === 'playground')).toHaveLength(0);
      expect(localStorage.getItem('wodwiki:pending-note-saves:v1')).toBeNull();
      pendingRuntimes.clear();
    } finally {
      spy.mockRestore();
    }

    const failSpy = vi.spyOn(feedCatalogModule, 'resolveRemoteWorkout').mockResolvedValueOnce(undefined);
    try {
      const host = await renderWithPlaygroundHost(
        <NoteByIdPage noteId="remote:sport-crossfit:missing-uuid" theme="light" />,
        { route: '/note/remote:sport-crossfit:missing-uuid' },
      );
      activeHosts.push(host);

      await waitFor(() => {
        expect(screen.getByText('Workout unavailable')).toBeDefined();
      });
      expect(screen.getByRole('button', { name: /Retry/i })).toBeDefined();
    } finally {
      failSpy.mockRestore();
    }
  });
});

describe('NoteByIdPage workout start & L3 outline parity', () => {
  const activeHosts: PlaygroundRenderResult[] = [];

  afterEach(async () => {
    pendingRuntimes.clear();
    cleanup();
    for (const h of activeHosts.splice(0)) {
      await h.cleanup();
    }
  });

  it('exposes runnable L3 Outline action (Run) for local user ```wod note and navigates to /run/', async () => {
    let latestItems: NavItemL3[] = [];
    const wodRaw = '# Garage Benchmark\n\n```wod\n21-15-9\n  Thruster\n  Pull-up\n```';

    const host = await renderWithPlaygroundHost(
      <>
        <L3ActionProbe onItems={(items) => { latestItems = items; }} />
        <NoteByIdPage noteId="local-wod-note" theme="light" />
      </>,
      {
        route: '/note/local-wod-note',
        world: {
          notes: [
            {
              id: 'local-wod-note',
              title: 'Garage Benchmark',
              rawContent: wodRaw,
              type: 'note',
            },
          ],
        },
      },
    );
    activeHosts.push(host);

    const runAction = await waitFor(() => {
      const match = latestItems.find((item) => item.secondaryAction?.label === 'Run');
      expect(match?.secondaryAction?.action.type).toBe('call');
      return match!.secondaryAction!;
    });

    await act(async () => {
      if (runAction.action.type === 'call') {
        runAction.action.handler();
      }
    });

    await waitFor(() => {
      expect(screen.queryByRole('alert')?.textContent ?? null).toBeNull();
      expect(host.getLocation().pathname).toMatch(/^\/run\//);
    });
    const allNotes = await host.storage.readonly('notes').getAll();
    expect(allNotes.filter((n) => n.type === 'playground')).toHaveLength(0);
  });

  it('exposes runnable L3 Outline action (Run) for local user ```time note cloned from guides and navigates to /run/', async () => {
    let latestItems: NavItemL3[] = [];
    const timeRaw = '# Intervals\n\n```time\n5:00 AMRAP\n  10 Kettlebell Swings\n```';

    const host = await renderWithPlaygroundHost(
      <>
        <L3ActionProbe onItems={(items) => { latestItems = items; }} />
        <NoteByIdPage noteId="local-time-note" theme="light" />
      </>,
      {
        route: '/note/local-time-note',
        world: {
          notes: [
            {
              id: 'local-time-note',
              title: 'Intervals',
              rawContent: timeRaw,
              type: 'journal',
              notebookId: 'notebook/journal',
              sourceId: 'guides:starter-template',
            },
          ],
        },
      },
    );
    activeHosts.push(host);

    const runAction = await waitFor(() => {
      const match = latestItems.find((item) => item.secondaryAction?.label === 'Run');
      expect(match?.secondaryAction?.action.type).toBe('call');
      return match!.secondaryAction!;
    });

    await act(async () => {
      if (runAction.action.type === 'call') {
        runAction.action.handler();
      }
    });

    await waitFor(() => {
      expect(screen.queryByRole('alert')?.textContent ?? null).toBeNull();
      expect(host.getLocation().pathname).toMatch(/^\/run\//);
    });
    const allNotes = await host.storage.readonly('notes').getAll();
    expect(allNotes.filter((n) => n.type === 'playground')).toHaveLength(0);
  });

  it('starts template-cloned local ```wod journal notes across staged replay without STALE_SOURCE', async () => {
    const wodRaw = '# Template WOD\n\n```wod\n0:25 AMRAP\n  5 Pull-up\n```';

    const host = await renderWithPlaygroundHost(
      <NoteByIdPage noteId="local-wod-template-note" theme="light" />,
      {
        route: '/note/local-wod-template-note',
        world: {
          notes: [
            {
              id: 'local-wod-template-note',
              title: 'Template WOD',
              rawContent: wodRaw,
              type: 'journal',
              notebookId: 'notebook/journal',
              sourceId: 'guides:starter-template',
            },
          ],
        },
      },
    );
    activeHosts.push(host);

    const runBtn = await waitFor(() => screen.getByTestId('editor-start-workout'));
    await waitFor(() => {
      expect(host.readAgentViewState()?.editor?.sourceRevision).toBe(1);
    });

    const mountNode = document.querySelector('.cm-editor')?.parentElement as {
      __codemirrorView?: {
        state: { doc: { length: number } };
        dispatch: (spec: unknown) => void;
      };
    } | null;
    expect(mountNode?.__codemirrorView).toBeDefined();

    // Edit in CodeMirror (stages draft immediately in localStorage) and trigger
    // an immediate sourceId read before the 350ms idle debounce fires.
    await act(async () => {
      const view = mountNode!.__codemirrorView!;
      view.dispatch({ changes: { from: view.state.doc.length, insert: '\nReady' } });
      await new IndexedDBContentProvider().getRecord('guides:starter-template');
    });

    await waitFor(() => {
      expect(host.readAgentViewState()?.editor?.sourceRevision).toBeGreaterThanOrEqual(2);
    });
    expect(localStorage.getItem('wodwiki:pending-note-saves:v1')).toBeNull();
    expect(screen.queryByRole('alert')?.textContent ?? null).toBeNull();

    await act(async () => {
      fireEvent.click(runBtn);
    });

    await waitFor(() => {
      expect(screen.queryByRole('alert')?.textContent ?? null).toBeNull();
      expect(host.getLocation().pathname).toMatch(/^\/run\//);
    });
    const runtimeId = host.getLocation().pathname.replace(/^\/run\//, '');
    expect(pendingRuntimes.get(runtimeId)?.noteId).toBe('local-wod-template-note');
  });

  it('WW-019: holds non-definitive pending state and busy status during boot import, then auto-recovers once settled', async () => {
    markFeedSyncStarted();
    try {
      const host = await renderWithPlaygroundHost(
        <NoteByIdPage noteId="cold-delayed-note-1" theme="light" />,
        { route: '/note/cold-delayed-note-1' },
      );
      activeHosts.push(host);

      const pending = await waitFor(() => screen.getByTestId('note-loading-settling'));
      expect(pending).toBeDefined();
      expect(screen.queryByText(/Note not found/i)).toBeNull();
      expect(host.readAgentViewState().status).toBe('loading');

      await act(async () => {
        const raw = '# Cold Settled Note\n\n```wod\n15 Air Squats\n```\n';
        await storageService.saveNoteSource({
          noteId: 'cold-delayed-note-1',
          rawContent: raw,
          blocks: reconcileNoteBlocks(raw, { sourceRevision: 1 }),
          expectedSourceRevision: 0,
          metadata: { title: 'Cold Settled Note', type: 'note' },
        });
        markFeedSyncSettled('imported');
      });

      await waitFor(() => {
        expect(screen.getByText('Cold Settled Note')).toBeDefined();
      });
      expect(host.readAgentViewState().status).toBe('ready');
      expect(screen.queryByTestId('note-loading-settling')).toBeNull();
    } finally {
      resetFeedReadinessForTest();
    }
  });

  it('WW-019: holds pending state during active same-session feed download/hydration and auto-recovers without flashing Note not found', async () => {
    resetFeedReadinessForTest();
    resetSyncActivityForTest();
    const endDownload = beginSyncActivity('download', 'Sample Feed');
    try {
      const host = await renderWithPlaygroundHost(
        <NoteByIdPage noteId="same-session-mid-import-note" theme="light" />,
        { route: '/note/same-session-mid-import-note' },
      );
      activeHosts.push(host);

      // Even though boot feedReadiness is already 'ready', an active feed
      // download must keep NoteByIdPage pending (never definitive Not Found).
      const pending = await waitFor(() => screen.getByTestId('note-loading-settling'));
      expect(pending).toBeDefined();
      expect(screen.queryByText(/Note not found/i)).toBeNull();
      expect(host.readAgentViewState().status).toBe('loading');

      // Watch DOM mutations across settlement to prove "Note not found" NEVER flashes.
      let sawNotFoundFlash = false;
      const observer = new MutationObserver(() => {
        if (document.body.textContent?.includes('Note not found')) {
          sawNotFoundFlash = true;
        }
      });
      observer.observe(document.body, { childList: true, subtree: true, characterData: true });

      try {
        await act(async () => {
          const raw = '# Same Session Created Note\n\n```wod\n10 Burpees\n```\n';
          await storageService.saveNoteSource({
            noteId: 'same-session-mid-import-note',
            rawContent: raw,
            blocks: reconcileNoteBlocks(raw, { sourceRevision: 1 }),
            expectedSourceRevision: 0,
            metadata: { title: 'Same Session Created Note', type: 'note' },
          });
          reportSyncResult({ source: 'Sample Feed', added: 1, updated: 0 });
          endDownload();
        });

        await waitFor(() => {
          expect(screen.getByText('Same Session Created Note')).toBeDefined();
        });
        expect(sawNotFoundFlash).toBe(false);
        expect(host.readAgentViewState().status).toBe('ready');
        expect(screen.queryByTestId('note-loading-settling')).toBeNull();
      } finally {
        observer.disconnect();
      }
    } finally {
      endDownload();
      resetSyncActivityForTest();
      resetFeedReadinessForTest();
    }
  });

  it('WW-019: renders clean Note not found once settled for genuinely nonexistent note IDs', async () => {
    markFeedSyncStarted();
    try {
      const host = await renderWithPlaygroundHost(
        <NoteByIdPage noteId="genuinely-nonexistent-note-id" theme="light" />,
        { route: '/note/genuinely-nonexistent-note-id' },
      );
      activeHosts.push(host);

      expect(await waitFor(() => screen.getByTestId('note-loading-settling'))).toBeDefined();
      expect(screen.queryByText(/Note not found/i)).toBeNull();
      expect(host.readAgentViewState().status).toBe('loading');

      await act(async () => {
        markFeedSyncSettled('imported');
      });

      await waitFor(() => {
        expect(screen.getByText('Note not found.')).toBeDefined();
      });
      expect(screen.getByRole('button', { name: /Go back/i })).toBeDefined();
      expect(host.readAgentViewState().status).toBe('ready');
      expect(screen.queryByTestId('note-loading-settling')).toBeNull();
    } finally {
      resetFeedReadinessForTest();
    }
  });

  it('WW-019: auto-recovers from Note not found if the note is subsequently persisted and content updates', async () => {
    resetFeedReadinessForTest();
    resetSyncActivityForTest();
    try {
      const host = await renderWithPlaygroundHost(
        <NoteByIdPage noteId="late-persisted-note-1" theme="light" />,
        { route: '/note/late-persisted-note-1' },
      );
      activeHosts.push(host);

      await waitFor(() => {
        expect(screen.getByText('Note not found.')).toBeDefined();
      });
      expect(host.readAgentViewState().status).toBe('ready');

      await act(async () => {
        const raw = '# Late Persisted Note\n\n```wod\n20 Push-ups\n```\n';
        await storageService.saveNoteSource({
          noteId: 'late-persisted-note-1',
          rawContent: raw,
          blocks: reconcileNoteBlocks(raw, { sourceRevision: 1 }),
          expectedSourceRevision: 0,
          metadata: { title: 'Late Persisted Note', type: 'note' },
        });
        invalidateSeedContent();
      });

      await waitFor(() => {
        expect(screen.getByText('Late Persisted Note')).toBeDefined();
      });
      expect(screen.queryByText('Note not found.')).toBeNull();
      expect(host.readAgentViewState().status).toBe('ready');
    } finally {
      resetSyncActivityForTest();
      resetFeedReadinessForTest();
    }
  });

  it('clears remoteLoading when a settlementTick cancellation re-runs and finds the materialized remote note locally', async () => {
    resetFeedReadinessForTest();
    resetSyncActivityForTest();
    let resolveFetch!: (value: Awaited<ReturnType<typeof feedCatalogModule.resolveRemoteWorkout>>) => void;
    const fetchStarted = new Promise<void>((resolve) => {
      vi.spyOn(feedCatalogModule, 'resolveRemoteWorkout').mockImplementation(
        () =>
          new Promise((res) => {
            resolveFetch = res;
            resolve();
          }),
      );
    });

    try {
      const host = await renderWithPlaygroundHost(
        <NoteByIdPage noteId="remote:cloud-wod-feed:remote-mid-cancel-1" theme="light" />,
        { route: '/note/remote:cloud-wod-feed:remote-mid-cancel-1' },
      );
      activeHosts.push(host);

      await fetchStarted;
      await waitFor(() => {
        expect(screen.getByText('Loading workout from feed…')).toBeDefined();
      });

      // Simulate materializeCachedRemoteRecord persisting the note and firing
      // a storage/seed settlement tick while resolveRemoteWorkout is still in flight.
      await act(async () => {
        const raw = '# Cloud Annie\n\n```wod\n0:03 AMRAP\n  5 Double-unders\n```\n';
        await storageService.saveNoteSource({
          noteId: 'remote-mid-cancel-1',
          rawContent: raw,
          blocks: reconcileNoteBlocks(raw, { sourceRevision: 1 }),
          expectedSourceRevision: 0,
          metadata: { title: 'Cloud Annie', type: 'note' },
        });
        invalidateSeedContent();
      });

      await waitFor(() => {
        expect(screen.getByText('Cloud Annie')).toBeDefined();
      });
      expect(screen.queryByText('Loading workout from feed…')).toBeNull();
      expect(host.readAgentViewState().status).toBe('ready');

      resolveFetch(undefined);
    } finally {
      vi.restoreAllMocks();
      resetSyncActivityForTest();
      resetFeedReadinessForTest();
    }
  });

  it('WW-190: resolves valid note from storageService.getNote when contentProvider.getRecord initially returns null', async () => {
    const raw = '# Cold Index Race Note\n\n```wod\n0:05 AMRAP\n  5 Pull-ups\n```\n';
    const spy = vi.spyOn(IndexedDBContentProvider.prototype, 'getRecord').mockResolvedValueOnce(null);
    try {
      const host = await renderWithPlaygroundHost(
        <NoteByIdPage noteId="ww190-cold-index-race" theme="light" />,
        {
          route: '/note/ww190-cold-index-race',
          world: {
            notes: [
              {
                id: 'ww190-cold-index-race',
                title: 'Cold Index Race Note',
                rawContent: raw,
                type: 'note',
              },
            ],
          },
        },
      );
      activeHosts.push(host);

      await waitFor(() => {
        expect(screen.getByText('Cold Index Race Note')).toBeDefined();
      });
      expect(screen.queryByText('Note not found.')).toBeNull();
      expect(spy).toHaveBeenCalledWith('ww190-cold-index-race');
    } finally {
      vi.restoreAllMocks();
    }
  });

  it('WW-048: renders clickable N:M notebook membership chips in NoteByIdPage shared banner', async () => {
    const raw = '# Shared Benchmark\n\n```wod\n21-15-9\n  Thrusters\n  Pull-ups\n```\n';
      let latestConnections: MenuEntry[] = [];
      const host = await renderWithPlaygroundHost(
        <>
          <L3ActionProbe onConnections={(items) => { latestConnections = items; }} />
          <NoteByIdPage noteId="ww048-multi-nb" theme="light" />
        </>,
      {
        route: '/note/ww048-multi-nb',
        world: {
          notes: [
            {
              id: 'notebook/alpha',
              title: 'Alpha Block',
              rawContent: '# Alpha Block\n',
              type: 'note',
              notebookId: 'notebook/alpha',
            },
            {
              id: 'notebook/beta',
              title: 'Beta Block',
              rawContent: '# Beta Block\n',
              type: 'note',
              notebookId: 'notebook/beta',
            },
            {
              id: 'ww048-multi-nb',
              title: 'Shared Benchmark',
              rawContent: raw,
              type: 'note',
              notebookId: 'notebook/alpha',
              notebookIds: ['notebook/alpha', 'notebook/beta'],
            },
          ],
        },
      },
    );
    activeHosts.push(host);

    await waitFor(() => {
      const allLinks: Array<{ to?: string; label: string }> = [];
      for (const entry of latestConnections) {
        if (entry.kind === 'section') {
          for (const child of entry.entries) {
            if (child.kind === 'link') allLinks.push({ ...(child.to ? { to: child.to } : {}), label: child.label });
          }
        } else if (entry.kind === 'link') {
          allLinks.push({ ...(entry.to ? { to: entry.to } : {}), label: entry.label });
        }
      }
      expect(allLinks).toContainEqual({ to: '/notebook/alpha', label: 'Alpha Block' });
      expect(allLinks).toContainEqual({ to: '/notebook/beta', label: 'Beta Block' });
      expect(latestConnections.some((c) => c.kind === 'section' && c.id === 'note-provenance')).toBe(true);
    });

    // WW-215: 'In 2 notebooks' L3 provenance link opens NotePromotionSheet
    const provenanceSection = latestConnections.find(
      (c): c is Extract<MenuEntry, { kind: 'section' }> => c.kind === 'section' && c.id === 'note-provenance',
    );
    const countLink = provenanceSection?.entries.find(
      (e): e is Extract<MenuEntry, { kind: 'link' }> => e.kind === 'link' && e.label === 'In 2 notebooks',
    );
    expect(countLink?.onSelect).toBeDefined();
    await act(async () => {
      countLink?.onSelect?.();
    });
    expect(await screen.findByTestId(TEST_IDS.PUBLICATION_PILL_POPOVER)).toBeDefined();
  });

  it('WW-101: displays stored acronym notebook title in NoteByIdPage < Parent breadcrumb and updates on rename', async () => {
    const raw = '# Strength Session\n\n```wod\n5x5 Front Squat\n```\n';
    const host = await renderWithPlaygroundHost(
      <NoteByIdPage noteId="ww101-member-note" theme="light" />,
      {
        route: '/note/ww101-member-note',
        world: {
          notes: [
            {
              id: 'notebook/qa-strength',
              title: 'QA Strength',
              rawContent: '---\ndescription: ""\nicon: "📓"\n---\n\n# QA Strength\n',
              type: 'note',
              notebookId: 'notebook/qa-strength',
              seedOrigin: 'user',
            },
            {
              id: 'ww101-member-note',
              title: 'Strength Session',
              rawContent: raw,
              type: 'note',
              notebookId: 'notebook/qa-strength',
              notebookIds: ['notebook/qa-strength'],
            },
          ],
        },
      },
    );
    activeHosts.push(host);

    await waitFor(() => {
      const parent = screen.getByTestId(TEST_IDS.PAGE_HEADER_PARENT_BREADCRUMB);
      expect(parent.textContent).toContain('QA Strength');
      expect(parent.getAttribute('href')).toBe('/notebook/qa-strength');
    });

    await act(async () => {
      await host.notebookService.update('notebook/qa-strength', { name: 'QA Strength — Deload' });
    });

    await waitFor(() => {
      expect(screen.getByTestId(TEST_IDS.PAGE_HEADER_PARENT_BREADCRUMB).textContent).toContain(
        'QA Strength — Deload',
      );
    });
  });

  it('WW-217: renames H1 and headingless user notes via UI, survives subsequent body edits, and hides rename on read-only notes', async () => {
    let latestActions: L3ActionItem[] = [];
    const h1Host = await renderWithPlaygroundHost(
      <>
        <L3ActionProbe onActions={(items) => { latestActions = items; }} />
        <NoteByIdPage noteId="ww217-h1-note" theme="light" />
      </>,
      {
        route: '/note/ww217-h1-note',
        world: {
          notes: [
            {
              id: 'ww217-h1-note',
              title: 'Initial H1 Title',
              rawContent: '# Initial H1 Title\n\n```wod\n10 Burpees\n```\n',
              type: 'note',
              seedOrigin: 'user',
            },
          ],
        },
      },
    );
    activeHosts.push(h1Host);

    const renameBtn = await waitFor(() => screen.getByTestId(TEST_IDS.NOTE_HEADER_RENAME_BTN));
    await waitFor(() => {
      expect(latestActions.some((a) => a.label === 'Rename note')).toBe(true);
    });

    await act(async () => {
      fireEvent.click(renameBtn);
    });
    const input = await screen.findByTestId(TEST_IDS.NOTE_RENAME_INPUT) as HTMLInputElement;
    expect(input.value).toBe('Initial H1 Title');

    await act(async () => {
      fireEvent.change(input, { target: { value: 'Renamed H1 Title' } });
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId(TEST_IDS.NOTE_RENAME_SUBMIT));
    });

    await waitFor(async () => {
      const saved = await h1Host.storage.readonly('notes').get('ww217-h1-note');
      expect(saved?.title).toBe('Renamed H1 Title');
      expect(saved?.rawContent).toContain('# Renamed H1 Title');
    });
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Renamed H1 Title');

    // Subsequent body edit preserves the renamed title
    const mountNode = document.querySelector('.cm-editor')?.parentElement as {
      __codemirrorView?: {
        state: { doc: { length: number } };
        dispatch: (spec: unknown) => void;
      };
    } | null;
    await act(async () => {
      const view = mountNode!.__codemirrorView!;
      view.dispatch({ changes: { from: view.state.doc.length, insert: '\nBonus round' } });
    });
    await waitFor(async () => {
      const afterEdit = await h1Host.storage.readonly('notes').get('ww217-h1-note');
      expect(afterEdit?.rawContent).toContain('Bonus round');
      expect(afterEdit?.title).toBe('Renamed H1 Title');
    });

    await h1Host.cleanup();
    activeHosts.pop();

    // Headingless user note: rename via L3 action and verify subsequent edit does not revert title
    let headinglessActions: L3ActionItem[] = [];
    const headlessHost = await renderWithPlaygroundHost(
      <>
        <L3ActionProbe onActions={(items) => { headinglessActions = items; }} />
        <NoteByIdPage noteId="ww217-headless-note" theme="light" />
      </>,
      {
        route: '/note/ww217-headless-note',
        world: {
          notes: [
            {
              id: 'ww217-headless-note',
              title: 'Original Scratch',
              rawContent: '20 Kettlebell Swings\n',
              type: 'note',
              seedOrigin: 'user',
            },
          ],
        },
      },
    );
    activeHosts.push(headlessHost);

    await waitFor(() => {
      expect(headinglessActions.some((a) => a.label === 'Rename note')).toBe(true);
    });
    await act(async () => {
      headinglessActions.find((a) => a.label === 'Rename note')!.onRun();
    });
    const headlessInput = await screen.findByTestId(TEST_IDS.NOTE_RENAME_INPUT) as HTMLInputElement;
    await act(async () => {
      fireEvent.change(headlessInput, { target: { value: 'Kettlebell Finisher' } });
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId(TEST_IDS.NOTE_RENAME_SUBMIT));
    });

    await waitFor(async () => {
      const saved = await headlessHost.storage.readonly('notes').get('ww217-headless-note');
      expect(saved?.title).toBe('Kettlebell Finisher');
    });

    const headlessMount = document.querySelector('.cm-editor')?.parentElement as {
      __codemirrorView?: {
        state: { doc: { length: number } };
        dispatch: (spec: unknown) => void;
      };
    } | null;
    await act(async () => {
      const view = headlessMount!.__codemirrorView!;
      view.dispatch({ changes: { from: view.state.doc.length, insert: '10 Goblet Squats\n' } });
    });
    await waitFor(async () => {
      const afterEdit = await headlessHost.storage.readonly('notes').get('ww217-headless-note');
      expect(afterEdit?.rawContent).toContain('10 Goblet Squats');
      expect(afterEdit?.title).toBe('Kettlebell Finisher');
    });
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Kettlebell Finisher');

    await headlessHost.cleanup();
    activeHosts.pop();

    // Read-only seed note must NOT expose rename button or L3 rename action
    let seedActions: L3ActionItem[] = [];
    const roHost = await renderWithPlaygroundHost(
      <>
        <L3ActionProbe onActions={(items) => { seedActions = items; }} />
        <NoteByIdPage noteId="ww217-seed-fran" theme="light" />
      </>,
      {
        route: '/note/ww217-seed-fran',
        world: {
          notes: [
            {
              id: 'ww217-seed-fran',
              title: 'Fran',
              rawContent: '# Fran\n\n21-15-9 Thruster / Pull-up\n',
              seedOrigin: 'seed',
              feedOrigin: 'feed',
              feedSourceId: 'sport-crossfit',
            },
          ],
        },
      },
    );
    activeHosts.push(roHost);

    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Fran');
      expect(seedActions.some((a) => a.label === 'Clone')).toBe(true);
    });
    expect(screen.queryByTestId(TEST_IDS.NOTE_HEADER_RENAME_BTN)).toBeNull();
    expect(seedActions.some((a) => a.label === 'Rename note')).toBe(false);
  });

  it('Decision 5: renders Changed since run pill when session noteSourceRevision < note.sourceRevision and reveals pinned snapshot', async () => {
    const v1Content = '# Cindy v1\n\n```wod\n15:00 AMRAP\n  5 Pull-up\n```';
    const v2Content = '# Cindy v2\n\n```wod\n20:00 AMRAP\n  5 Pull-up\n  10 Push-up\n```';
    const v1Blocks = reconcileNoteBlocks(v1Content, { sourceRevision: 1 });
    const v2Blocks = reconcileNoteBlocks(v2Content, { sourceRevision: 2 });

    const v1Block = Object.values(v1Blocks)[0];

    const mem = new InMemoryStorage();
    await mem.transaction(['notes', 'sessions', 'note_revisions', 'block_revisions'], 'readwrite', async (tx) => {
      await tx.readwrite('notes').put({
        id: 'decision5-note-1',
        title: 'Cindy v2',
        rawContent: v2Content,
        sourceRevision: 2,
        blocks: v2Blocks,
        createdAt: Date.now(),
        type: 'note',
        seedOrigin: 'user',
      });
      await tx.readwrite('note_revisions').put({
        noteId: 'decision5-note-1',
        version: 1,
        title: 'Cindy v1',
        rawContent: v1Content,
        blocks: v1Blocks,
        savedAt: Date.now() - 60_000,
      });
      if (v1Block) {
        await tx.readwrite('block_revisions').put({
          noteId: 'decision5-note-1',
          blockId: v1Block.id,
          version: v1Block.version,
          kind: v1Block.kind,
          rawContent: v1Content.slice(v1Block.from, v1Block.to),
          savedAt: Date.now() - 60_000,
          dialect: v1Block.dialect,
        });
      }
      await tx.readwrite('sessions').put({
        id: 'sess-d5-1',
        noteId: 'decision5-note-1',
        noteSourceRevision: 1,
        blockId: v1Block?.id ?? 'wod-1',
        blockVersion: v1Block?.version ?? 1,
        startTime: Date.now() - 50_000,
        endTime: Date.now() - 40_000,
        duration: 10_000,
        completed: true,
        createdAt: Date.now() - 40_000,
      });
    });

    const host = await renderWithPlaygroundHost(
      <NoteByIdPage noteId="decision5-note-1" theme="light" />,
      { route: '/note/decision5-note-1', storage: mem },
    );
    activeHosts.push(host);

    const pill = await waitFor(() => screen.getByTestId(TEST_IDS.CHANGED_SINCE_RUN_PILL));
    expect(pill.textContent).toContain('Changed since run');

    const inspectBtn = screen.getByTestId(TEST_IDS.CHANGED_SINCE_RUN_INSPECT_BTN);
    fireEvent.click(inspectBtn);
    const panel = await waitFor(() => screen.getByTestId(TEST_IDS.CHANGED_SINCE_RUN_SNAPSHOT_PANEL));
    expect(panel.textContent).toContain('Cindy v1');
    expect(panel.textContent).toContain('15:00 AMRAP');
  });

  it('renders Offline Indexed Summary with tags, efforts, and Retry Download / Queue Sync when lazy body fetch fails, and recovers on retry', async () => {
    const franRaw = '# Fran\n\n```wod\n21-15-9\n  Thruster 95lb\n  Pull-up\n```';
    const franBlocks = reconcileNoteBlocks(franRaw, { sourceRevision: 2 });
    const spy = vi
      .spyOn(feedCatalogModule, 'resolveRemoteWorkout')
      .mockRejectedValue(new Error('Network offline'));

    const mem = new InMemoryStorage();
    await mem.transaction(['notes', 'efforts', 'block_efforts'], 'readwrite', async (tx) => {
      await tx.readwrite('notes').put({
        id: 'lazy-offline-note-1',
        title: 'Fran',
        rawContent: '',
        sourceRevision: 2,
        blocks: {},
        createdAt: Date.now(),
        tags: ['benchmark', 'girls'],
        seedOrigin: 'seed',
        feedOrigin: 'feed',
        feedSourceId: 'sport-crossfit',
        retention: 'indexed',
        upstreamStatus: 'live',
      });
      await tx.readwrite('efforts').put({
        slug: 'thruster',
        label: 'Thruster',
        baseAttributes: { discipline: 'weightlifting', met: 6 },
      } as never);
      await tx.readwrite('block_efforts').put({
        id: 'be-1',
        noteId: 'lazy-offline-note-1',
        blockId: 'b1',
        effortSlug: 'thruster',
        createdAt: Date.now(),
      });
    });

    try {
      const host = await renderWithPlaygroundHost(
        <NoteByIdPage noteId="lazy-offline-note-1" theme="light" />,
        { route: '/note/lazy-offline-note-1', storage: mem },
      );
      activeHosts.push(host);

      const summary = await waitFor(() => screen.getByTestId(TEST_IDS.OFFLINE_INDEXED_SUMMARY));
      expect(summary.textContent).toContain('Offline Indexed Summary');
      expect(summary.textContent).toContain('Fran');
      expect(summary.textContent).toContain('#benchmark');
      expect(summary.textContent).toContain('Thruster');
      const queueBtn = screen.getByTestId(TEST_IDS.QUEUE_LAZY_SYNC_BTN);
      expect(queueBtn).toBeDefined();

      // Clicking Queue Sync persists the request in meta['feed:lazy-sync-queue'].
      await act(async () => {
        fireEvent.click(queueBtn);
      });
      await waitFor(async () => {
        const queued = await listQueuedLazyBodySyncs({ storage: mem });
        expect(queued).toHaveLength(1);
        expect(queued[0]).toMatchObject({
          noteId: 'lazy-offline-note-1',
          feedId: 'sport-crossfit',
          version: 2,
        });
      });

      // Now bring network back and click Retry Download
      spy.mockResolvedValue({
        canonicalNoteId: 'lazy-offline-note-1',
        remoteNoteId: 'remote:sport-crossfit:lazy-offline-note-1',
        feedId: 'sport-crossfit',
        fromCache: false,
        note: {
          id: 'lazy-offline-note-1',
          title: 'Fran',
          rawContent: franRaw,
          sourceRevision: 2,
          bodyVersion: 2,
          blocks: franBlocks,
          createdAt: Date.now(),
          seedOrigin: 'seed',
          feedOrigin: 'feed',
          feedSourceId: 'sport-crossfit',
          retention: 'cached',
          upstreamStatus: 'live',
        },
        seedRow: { path: 'girls/fran.md', content: franRaw, blocks: franBlocks, blockIndex: [], blockEfforts: [], blockEquipment: [] },
        row: { path: 'girls/fran.md', content: franRaw, blocks: franBlocks, blockIndex: [], blockEfforts: [], blockEquipment: [] },
      });

      const drainResult = await drainLazyBodySyncQueue({ storage: mem, isOnline: () => true });
      expect(drainResult.fulfilled).toEqual(['lazy-offline-note-1']);
      expect(await listQueuedLazyBodySyncs({ storage: mem })).toEqual([]);

      const retryBtn = screen.getByTestId(TEST_IDS.RETRY_LAZY_BODY_BTN);
      fireEvent.click(retryBtn);

      await waitFor(() => {
        expect(screen.queryByTestId(TEST_IDS.OFFLINE_INDEXED_SUMMARY)).toBeNull();
        expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Fran');
      });
    } finally {
      spy.mockRestore();
    }
  });
});

describe('NoteByIdPage WW-296 stale notebook deep-link canonicalization', () => {
  const activeHosts: PlaygroundRenderResult[] = [];

  afterEach(async () => {
    cleanup();
    for (const h of activeHosts.splice(0)) {
      await h.cleanup();
    }
  });

  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
  const NOTE_ID = '01a16c20-5c42-7536-a0a4-744369be4e4a';
  const RAW = '# Re-homed WOD\n\n```wod\n5x5 Back Squat\n```';

  it('keeps a valid /notebook/beta-qa/:id membership on the same URL (no redirect)', async () => {
    const host = await renderWithPlaygroundHost(
      <NoteByIdPage noteId={NOTE_ID} theme="light" />,
      {
        route: `/notebook/beta-qa/${NOTE_ID}`,
        world: {
          notes: [
            {
              id: NOTE_ID,
              title: 'Re-homed WOD',
              rawContent: RAW,
              type: 'note',
              notebookId: 'notebook/beta-qa',
              notebookIds: ['notebook/beta-qa'],
              seedOrigin: 'user',
            },
          ],
        },
      },
    );
    activeHosts.push(host);

    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Re-homed WOD');
    });
    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(host.getLocation().pathname).toBe(`/notebook/beta-qa/${NOTE_ID}`);
    expect(UUID_RE.test(NOTE_ID)).toBe(true);
  });

  it('redirects (replace) a stale /notebook/alpha-qa/:id to /notebook/beta-qa/:id after exclusive re-home', async () => {
    const host = await renderWithPlaygroundHost(
      <NoteByIdPage noteId={NOTE_ID} theme="light" />,
      {
        route: `/notebook/alpha-qa/${NOTE_ID}`,
        world: {
          notes: [
            {
              id: NOTE_ID,
              title: 'Re-homed WOD',
              rawContent: RAW,
              type: 'note',
              notebookId: 'notebook/beta-qa',
              notebookIds: ['notebook/beta-qa'],
              seedOrigin: 'user',
            },
          ],
        },
      },
    );
    activeHosts.push(host);

    await waitFor(() => {
      expect(host.getLocation().pathname).toBe(`/notebook/beta-qa/${NOTE_ID}`);
    });
    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Re-homed WOD');
    });
  });

  it('redirects (replace) a stale /notebook/alpha-qa/:id to /note/:id when the note is unfiled', async () => {
    const host = await renderWithPlaygroundHost(
      <NoteByIdPage noteId={NOTE_ID} theme="light" />,
      {
        route: `/notebook/alpha-qa/${NOTE_ID}`,
        world: {
          notes: [
            {
              id: NOTE_ID,
              title: 'Unfiled WOD',
              rawContent: RAW,
              type: 'note',
              seedOrigin: 'user',
            },
          ],
        },
      },
    );
    activeHosts.push(host);

    await waitFor(() => {
      expect(host.getLocation().pathname).toBe(`/note/${NOTE_ID}`);
    });
    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Unfiled WOD');
    });
  });

  it('redirects (replace) a missing note inside an existing notebook back to the notebook with a toast', async () => {
    const missingId = '01a16c20-5c42-7536-a0a4-000000000404';
    const host = await renderWithPlaygroundHost(
      <NoteByIdPage noteId={missingId} theme="light" />,
      {
        route: `/notebook/alpha-qa/${missingId}`,
        world: {
          notes: [
            {
              id: 'notebook/alpha-qa',
              title: 'Alpha QA',
              rawContent: '# Alpha QA\n',
              type: 'note',
              notebookId: 'notebook/alpha-qa',
              seedOrigin: 'user',
            },
          ],
        },
      },
    );
    activeHosts.push(host);

    await waitFor(() => {
      expect(host.getLocation().pathname).toBe('/notebook/alpha-qa');
    });
  });

  it('stays on not-found when both the notebook and note do not exist', async () => {
    const missingId = '01a16c20-5c42-7536-a0a4-000000000405';
    const host = await renderWithPlaygroundHost(
      <NoteByIdPage noteId={missingId} theme="light" />,
      {
        route: `/notebook/does-not-exist-qa/${missingId}`,
      },
    );
    activeHosts.push(host);

    await waitFor(() => {
      expect(screen.getByText('Note not found.')).toBeTruthy();
    });
    expect(host.getLocation().pathname).toBe(`/notebook/does-not-exist-qa/${missingId}`);
  });
});

