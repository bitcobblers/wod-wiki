import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { useEffect } from 'react';
import { reconcileNoteBlocks } from '@bitcobblers/wod-wiki-core';
import { InMemoryStorage } from '@bitcobblers/wod-wiki-storage';
import {
  renderWithPlaygroundHost,
  type PlaygroundRenderResult,
} from '@/testing/host';
import * as feedCatalogModule from '@/services/feed/feedCatalog';
import { listQueuedLazyBodySyncs } from '@/services/feed/lazySyncQueue';
import { TEST_IDS } from '@/lib/testIds';
import { useNav } from '../nav/NavContext';
import type { MenuEntry } from '../nav/menuModel';
import { pendingRuntimes } from '../runtimeStore';
import { NotebookItemPage } from './NotebookItemPage';

function L3ActionsProbe({ onConnections }: { onConnections?: (items: MenuEntry[]) => void }) {
  const { l3Actions, l3Connections } = useNav();
  useEffect(() => {
    onConnections?.(l3Connections ?? []);
  }, [l3Connections, onConnections]);
  return (
    <div>
      {l3Actions.map((action) => (
        <button key={action.id} type="button" data-testid={action.testId} onClick={action.onRun}>
          {action.label}
        </button>
      ))}
    </div>
  );
}

describe('NotebookItemPage virtual cloud workout start (P0 regression fix)', () => {
  const activeHosts: PlaygroundRenderResult[] = [];

  afterEach(async () => {
    pendingRuntimes.clear();
    localStorage.removeItem('wodwiki:pending-note-saves:v1');
    cleanup();
    for (const h of activeHosts.splice(0)) {
      await h.cleanup();
    }
  });

  it('mounts virtual cloud workout without creating ghost playground notes and starts cleanly with session-pinned retention', async () => {
    const franRaw = '# Fran\n\n```time\n21-15-9\n  Thruster 95lb\n  Pull-up\n```';
    const franBlocks = reconcileNoteBlocks(franRaw, { sourceRevision: 1 });

    const spy = vi.spyOn(feedCatalogModule, 'resolveRemoteWorkout').mockResolvedValue({
      canonicalNoteId: 'remote-fran-2',
      remoteNoteId: 'remote:sport-crossfit:remote-fran-2',
      feedId: 'sport-crossfit',
      fromCache: false,
      note: {
        id: 'remote-fran-2',
        title: 'Fran',
        rawContent: franRaw,
        sourceRevision: 1,
        blocks: franBlocks,
        createdAt: Date.now(),
        notebookId: 'notebook/crossfit-girls',
        sourcePath: '2026/fran.md',
        seedOrigin: 'seed',
        feedOrigin: 'feed',
        feedSourceId: 'sport-crossfit',
        retention: 'cached',
        upstreamStatus: 'live',
      },
      seedRow: {
        path: '2026/fran.md',
        content: franRaw,
        blocks: franBlocks,
        blockIndex: [],
        blockEfforts: [],
        blockEquipment: [],
      },
      row: {
        path: '2026/fran.md',
        content: franRaw,
        blocks: franBlocks,
        blockIndex: [],
        blockEfforts: [],
        blockEquipment: [],
      },
    });

    try {
      let latestConnections: MenuEntry[] = [];
      const host = await renderWithPlaygroundHost(
        <>
          <NotebookItemPage
            slug="crossfit-girls"
            itemDate="2026"
            item="fran"
            theme="light"
          />
          <L3ActionsProbe onConnections={(items) => { latestConnections = items; }} />
        </>,
        { route: '/notebook/crossfit-girls/2026/fran?feed=sport-crossfit&remote=remote-fran-2' },
      );
      activeHosts.push(host);

      const startBtn = await screen.findByTestId(TEST_IDS.L3_RUN_WORKOUT);
      await waitFor(() => {
        expect(screen.getByTestId('publication-pill')).toBeDefined();
        expect(latestConnections.some((c) => c.kind === 'section' && c.id === 'note-provenance')).toBe(true);
      });
      expect(screen.queryByTestId('note-header-meta-row')).toBeNull();
      expect(screen.getByRole('button', { name: 'Fork to My Notes' })).toBeDefined();
      expect(screen.getByTestId(TEST_IDS.PAGE_HEADER_PARENT_BREADCRUMB)).toBeDefined();

      // Wait >500ms after mount to prove no debounced playground autosave creates ghost notes.
      await new Promise((resolve) => setTimeout(resolve, 600));
      const notesBeforeStart = await host.storage.readonly('notes').getAll();
      expect(notesBeforeStart.filter((n) => n.type === 'playground')).toHaveLength(0);
      expect(localStorage.getItem('wodwiki:pending-note-saves:v1')).toBeNull();

      await act(async () => {
        fireEvent.click(startBtn);
      });

      await waitFor(() => {
        expect(host.getLocation().pathname).toMatch(/^\/run\//);
      });

      const pinned = await host.storage.readonly('notes').get('remote-fran-2');
      expect(pinned?.retention).toBe('session-pinned');

      const notesAfterStart = await host.storage.readonly('notes').getAll();
      expect(notesAfterStart.filter((n) => n.type === 'playground')).toHaveLength(0);
    } finally {
      spy.mockRestore();
    }
  });

  it('resolves an existing member note by UUID on /notebook/:slug/:itemDate/:item instead of showing Workout unavailable', async () => {
    const existingId = '784250e6-fbd6-5344-97af-267ae3df6ed1';
    const rawContent = '# My Workout\n\n```time\n5:00\n  10 Burpees\n```\n';
    const host = await renderWithPlaygroundHost(
      <NotebookItemPage slug="journal" itemDate="2026-11-27" item={existingId} theme="light" />,
      {
        route: `/notebook/journal/2026-11-27/${existingId}`,
        world: {
          notes: [
            {
              id: existingId,
              title: 'My Workout',
              rawContent,
              sourceRevision: 1,
              type: 'journal',
              notebookId: 'notebook/journal',
              notebookIds: ['notebook/journal'],
              seedOrigin: 'user',
              createdAt: Date.now(),
            },
          ],
        },
      },
    );
    activeHosts.push(host);

    await waitFor(() => {
      expect(screen.getAllByText(/My Workout/i).length).toBeGreaterThan(0);
    });
    expect(screen.queryByText('Workout unavailable')).toBeNull();
  });

  it('renders Changed since run pill when session noteSourceRevision < note.sourceRevision and reveals pinned snapshot', async () => {
    const itemId = 'nb-item-d5-1';
    const v1Raw = '# Hero v1\n\n```time\n10:00 AMRAP\n  5 Pull-up\n```';
    const v2Raw = '# Hero v2\n\n```time\n20:00 AMRAP\n  5 Pull-up\n```';
    const v1Blocks = reconcileNoteBlocks(v1Raw, { sourceRevision: 1 });
    const v2Blocks = reconcileNoteBlocks(v2Raw, { sourceRevision: 2 });

    const v1Block = Object.values(v1Blocks)[0];

    const mem = new InMemoryStorage();
    await mem.transaction(['notes', 'sessions', 'note_revisions', 'block_revisions'], 'readwrite', async (tx) => {
      await tx.readwrite('notes').put({
        id: itemId,
        title: 'Hero v2',
        rawContent: v2Raw,
        sourceRevision: 2,
        bodyVersion: 2,
        blocks: v2Blocks,
        type: 'note',
        notebookId: 'notebook/crossfit-girls',
        notebookIds: ['notebook/crossfit-girls'],
        seedOrigin: 'seed',
        feedOrigin: 'feed',
        feedSourceId: 'sport-crossfit',
        retention: 'cached',
        createdAt: Date.now(),
      });
      await tx.readwrite('note_revisions').put({
        noteId: itemId,
        version: 1,
        title: 'Hero v1',
        rawContent: v1Raw,
        blocks: v1Blocks,
        savedAt: Date.now() - 30_000,
      });
      if (v1Block) {
        await tx.readwrite('block_revisions').put({
          noteId: itemId,
          blockId: v1Block.id,
          version: v1Block.version,
          kind: v1Block.kind,
          rawContent: v1Raw.slice(v1Block.from, v1Block.to),
          savedAt: Date.now() - 30_000,
          dialect: v1Block.dialect,
        });
      }
      await tx.readwrite('sessions').put({
        id: 'sess-nb-d5',
        noteId: itemId,
        noteSourceRevision: 1,
        blockId: v1Block?.id ?? 'wod-1',
        blockVersion: v1Block?.version ?? 1,
        startTime: Date.now() - 20_000,
        endTime: Date.now() - 10_000,
        duration: 10_000,
        completed: true,
        createdAt: Date.now() - 10_000,
      });
    });

    const host = await renderWithPlaygroundHost(
      <NotebookItemPage slug="crossfit-girls" itemDate="2026-11-27" item={itemId} theme="light" />,
      { route: `/notebook/crossfit-girls/2026-11-27/${itemId}`, storage: mem },
    );
    activeHosts.push(host);

    const pill = await waitFor(() => screen.getByTestId(TEST_IDS.CHANGED_SINCE_RUN_PILL));
    expect(pill.textContent).toContain('Changed since run');
    fireEvent.click(screen.getByTestId(TEST_IDS.CHANGED_SINCE_RUN_INSPECT_BTN));
    const snapshotPanel = await waitFor(() => screen.getByTestId(TEST_IDS.CHANGED_SINCE_RUN_SNAPSHOT_PANEL));
    expect(snapshotPanel.textContent).toContain('Hero v1');
  });

  it('renders Offline Indexed Summary and Retry Download when indexed notebook item fails body fetch offline', async () => {
    const itemId = 'nb-lazy-offline-1';
    const spy = vi.spyOn(feedCatalogModule, 'resolveRemoteWorkout').mockRejectedValue(new Error('Offline'));
    const mem = new InMemoryStorage();
    await mem.transaction(['notes', 'efforts', 'block_efforts'], 'readwrite', async (tx) => {
      await tx.readwrite('notes').put({
        id: itemId,
        title: 'Indexed Grace',
        rawContent: '',
        sourceRevision: 1,
        blocks: {},
        tags: ['barbell'],
        type: 'note',
        notebookId: 'notebook/crossfit-girls',
        notebookIds: ['notebook/crossfit-girls'],
        seedOrigin: 'seed',
        feedOrigin: 'feed',
        feedSourceId: 'sport-crossfit',
        retention: 'indexed',
        createdAt: Date.now(),
      });
      await tx.readwrite('efforts').put({
        slug: 'clean-and-jerk',
        label: 'Clean & Jerk',
        baseAttributes: { discipline: 'weightlifting', met: 7 },
      } as never);
      await tx.readwrite('block_efforts').put({
        id: 'be-nb-1',
        noteId: itemId,
        blockId: 'b1',
        effortSlug: 'clean-and-jerk',
        createdAt: Date.now(),
      });
    });

    try {
      const host = await renderWithPlaygroundHost(
        <NotebookItemPage slug="crossfit-girls" itemDate="2026-11-27" item={itemId} theme="light" />,
        { route: `/notebook/crossfit-girls/2026-11-27/${itemId}`, storage: mem },
      );
      activeHosts.push(host);

      const summary = await waitFor(() => screen.getByTestId(TEST_IDS.OFFLINE_INDEXED_SUMMARY));
      expect(summary.textContent).toContain('Indexed Grace');
      expect(summary.textContent).toContain('#barbell');
      expect(summary.textContent).toContain('Clean & Jerk');
      expect(screen.getByTestId(TEST_IDS.RETRY_LAZY_BODY_BTN)).toBeDefined();

      const queueBtn = screen.getByTestId(TEST_IDS.QUEUE_LAZY_SYNC_BTN);
      await act(async () => {
        fireEvent.click(queueBtn);
      });
      await waitFor(async () => {
        const queued = await listQueuedLazyBodySyncs({ storage: mem });
        expect(queued).toHaveLength(1);
        expect(queued[0]).toMatchObject({
          noteId: itemId,
          feedId: 'sport-crossfit',
          notebookSlug: 'crossfit-girls',
          version: 1,
        });
      });
    } finally {
      spy.mockRestore();
    }
  });
});
