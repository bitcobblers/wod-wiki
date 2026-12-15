/**
 * 3. Organisms / Navigation, Streams & Dialogs / Distributed Notes & Lazy Sync
 *
 * Interactive Workbench & Matrix for OfflineIndexedSummaryCard and
 * ChangedSinceRunBanner, plus full cache/sync flow regression stories tagged
 * `tags: ['!dev']`.
 */
import { useEffect, useMemo, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { MemoryRouter } from 'react-router-dom';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { reconcileNoteBlocks, type NoteRevision } from '@bitcobblers/wod-wiki-core';
import type { DomainWorldInput } from '@bitcobblers/wod-wiki-core/testing';
import type { SeedManifest } from '@bitcobblers/wod-wiki-engine';
import type { ParsedFindQuery, ParsedRowsQuery } from '@bitcobblers/wod-wiki-engine';
import { DataSection } from '@app/pages/DataSection';
import { FeedDetailPage } from '@app/pages/FeedDetailPage';
import {
  ChangedSinceRunBanner,
  OfflineIndexedSummaryCard,
  type IndexedSummaryData,
} from '@app/pages/shared/noteContextLinks';
import type { Entry } from '@app/lib/entryMapper';
import { StreamQueryEngine } from '@app/lib/entrySearch';
import { QueriableStreamView } from '@app/views/stream/QueriableStreamView';
import { NOTES_STREAM_PROFILE } from '@app/views/stream/streamProfile';
import { TEST_IDS } from '@/lib/testIds';
import { storage, storageService } from '@/services/storage';
import { saveFeedCatalogManifest } from '@/services/feed/feedCatalog';
import { addCustomFeedSource, removeCustomFeedSource } from '@/services/feed/feedSources';
import {
  resetFeedSubscriptionsForTest,
  setFeedOfflinePolicy,
  setFeedSubscribed,
} from '@/services/feed/feedSubscriptions';
import type { Note } from '@/types/storage';
import { storyActions } from './testing/storyActions';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from './testing/workbench';

const SAMPLE_INDEXED_SUMMARY: IndexedSummaryData = {
  noteId: 'lazy-note-helen',
  title: 'Helen',
  tags: ['benchmark', 'girls', 'kettlebell'],
  efforts: ['Run', 'Kettlebell Swing', 'Pull-up'],
  statementMetrics: [
    { id: 'stmt-0', label: 'Block 1', metrics: ['3 rounds', 'For Time'] },
    { id: 'stmt-1', label: 'Run', metrics: ['400 m'] },
    { id: 'stmt-2', label: 'Kettlebell Swing', metrics: ['21 reps', '24 kg'] },
    { id: 'stmt-3', label: 'Pull-up', metrics: ['12 reps'] },
  ],
  sourceRevision: 3,
  retention: 'indexed',
  errorMessage: 'Offline — full workout body could not be fetched from feed.',
};

const SAMPLE_PINNED_REVISION: NoteRevision = {
  noteId: 'note-fran-v3',
  version: 1,
  title: 'Fran (Benchmark v1)',
  rawContent: '# Fran (Benchmark v1)\n\n```time\n21-15-9\n  Thrusters 95lb\n  Pull-ups\n```\n',
  tags: ['benchmark'],
  notebookIds: ['notebook/journal'],
  blocks: reconcileNoteBlocks('# Fran (Benchmark v1)\n\n```time\n21-15-9\n  Thrusters 95lb\n  Pull-ups\n```\n', {
    sourceRevision: 1,
  }),
  savedAt: 1790236800000,
};

interface DistributedSyncWorkbenchArgs {
  retention: 'indexed' | 'cached';
  retrying: boolean;
  showSnapshot: boolean;
  sessionsCount: number;
}

function DistributedSyncWorkbenchHarness({
  retention,
  retrying: initialRetrying,
  showSnapshot: initialShowSnapshot,
  sessionsCount,
}: DistributedSyncWorkbenchArgs) {
  const [retrying, setRetrying] = useState(initialRetrying);
  const [showSnapshot, setShowSnapshot] = useState(initialShowSnapshot);
  const [retryCount, setRetryCount] = useState(0);
  const [queuedCount, setQueuedCount] = useState(0);

  useEffect(() => {
    setRetrying(initialRetrying);
  }, [initialRetrying]);

  useEffect(() => {
    setShowSnapshot(initialShowSnapshot);
  }, [initialShowSnapshot]);

  const summary: IndexedSummaryData =
    retention === 'cached'
      ? {
          ...SAMPLE_INDEXED_SUMMARY,
          title: 'Helen (Stale Cached v1)',
          bodyVersion: 1,
          sourceRevision: 3,
          retention: 'cached',
          errorMessage: 'Network unavailable while refreshing latest body revision.',
        }
      : SAMPLE_INDEXED_SUMMARY;

  return (
    <MemoryRouter>
      <WorkbenchStage
        title="Distributed Notes & Lazy Sync"
        description="Offline indexed summary recovery card and version-continuity banner for pinned session runs."
        maxWidth="xl"
        footer={
          <StateBar
            items={[
              { label: 'retention', value: retention, tone: retention === 'cached' ? 'warning' : 'primary' },
              { label: 'retrying', value: String(retrying) },
              { label: 'retries', value: retryCount },
              { label: 'queued', value: queuedCount },
              { label: 'snapshot', value: showSnapshot ? 'open' : 'collapsed' },
            ]}
          />
        }
      >
        <div className="space-y-6">
          <ChangedSinceRunBanner
            currentRevision={3}
            pinnedRevision={1}
            snapshot={SAMPLE_PINNED_REVISION}
            showSnapshot={showSnapshot}
            onToggleSnapshot={() => setShowSnapshot((s) => !s)}
            latestHref="/note/note-fran-v3"
            latestLabel="View latest (v3)"
            sessionsCount={sessionsCount}
          />
          <OfflineIndexedSummaryCard
            summary={summary}
            retrying={retrying}
            onRetry={() => {
              setRetrying(true);
              setRetryCount((c) => c + 1);
              setTimeout(() => setRetrying(false), 150);
            }}
            onQueueSync={() => setQueuedCount((c) => c + 1)}
            onBrowseFeeds={() => {}}
          />
        </div>
      </WorkbenchStage>
    </MemoryRouter>
  );
}

const meta: Meta<DistributedSyncWorkbenchArgs> = {
  title: '3. Organisms/Navigation, Streams & Dialogs/Distributed Notes & Lazy Sync',
  component: DistributedSyncWorkbenchHarness,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
  args: {
    retention: 'indexed',
    retrying: false,
    showSnapshot: false,
    sessionsCount: 2,
  },
  argTypes: {
    retention: {
      control: 'inline-radio',
      options: ['indexed', 'cached'],
      description: 'Compare uncached lazy-body indexed notes vs. stale cached body revisions',
    },
    retrying: {
      control: 'boolean',
      description: 'Show in-flight retry download feedback',
    },
    showSnapshot: {
      control: 'boolean',
      description: 'Expand the pinned v1 revision snapshot in ChangedSinceRunBanner',
    },
    sessionsCount: {
      control: { type: 'number', min: 1, max: 10 },
      description: 'Recorded sessions pinned to the older revision',
    },
  },
};

export default meta;
type Story = StoryObj<DistributedSyncWorkbenchArgs>;

export const Workbench: Story = {
  render: (args) => <DistributedSyncWorkbenchHarness {...args} />,
};

export const Matrix: Story = {
  parameters: { controls: { disable: true } },
  render: () => (
    <MemoryRouter>
      <VariantMatrix
        title="Lazy Sync & Version Continuity States"
        description="Indexed-only offline recovery, stale cached body warning, and collapsed vs. expanded snapshot inspection."
        columns={2}
      >
        <MatrixCell label="Offline Indexed Summary" meta="retention=indexed · v3" align="stretch">
          <OfflineIndexedSummaryCard
            summary={SAMPLE_INDEXED_SUMMARY}
            retrying={false}
            onRetry={() => {}}
            onQueueSync={() => {}}
            onBrowseFeeds={() => {}}
          />
        </MatrixCell>
        <MatrixCell label="Stale Cached Revision" meta="retention=cached · v1 behind v3" align="stretch">
          <OfflineIndexedSummaryCard
            summary={{
              ...SAMPLE_INDEXED_SUMMARY,
              title: 'Helen (Stale Cached v1)',
              bodyVersion: 1,
              sourceRevision: 3,
              retention: 'cached',
              errorMessage: 'Network unavailable while refreshing latest body revision.',
            }}
            retrying={false}
            onRetry={() => {}}
            onQueueSync={() => {}}
            onBrowseFeeds={() => {}}
          />
        </MatrixCell>
        <MatrixCell label="Changed Since Run (Collapsed)" meta="v1 -> v3 · 2 sessions" align="stretch">
          <ChangedSinceRunBanner
            currentRevision={3}
            pinnedRevision={1}
            snapshot={SAMPLE_PINNED_REVISION}
            showSnapshot={false}
            onToggleSnapshot={() => {}}
            latestHref="/note/note-fran-v3"
            latestLabel="View latest (v3)"
            sessionsCount={2}
          />
        </MatrixCell>
        <MatrixCell label="Changed Since Run (Snapshot Open)" meta="showSnapshot={true}" align="stretch">
          <ChangedSinceRunBanner
            currentRevision={3}
            pinnedRevision={1}
            snapshot={SAMPLE_PINNED_REVISION}
            showSnapshot
            onToggleSnapshot={() => {}}
            latestHref="/note/note-fran-v3"
            latestLabel="View latest (v3)"
            sessionsCount={2}
          />
        </MatrixCell>
      </VariantMatrix>
    </MemoryRouter>
  ),
};

// ---------------------------------------------------------------------------
// Regression & Cache/Sync Flow Stories (!dev)
// ---------------------------------------------------------------------------

function FeedAvailabilityHarness() {
  const [feedId, setFeedId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    localStorage.removeItem('wodwiki.seedSubscriptions');
    localStorage.removeItem('wodwiki.seedAutoSync');
    localStorage.removeItem('wodwiki.seedSources');
    resetFeedSubscriptionsForTest();

    const added = addCustomFeedSource('Mixed Barbell & Metcon', 'https://mixed.example.org/feed/');
    const manifest: SeedManifest = {
      name: 'Mixed Barbell & Metcon',
      description: 'Subscribed feed mixing one cached offline notebook and one lazy-body indexed notebook.',
      schema: 10,
      version: 5,
      builtAt: '2026-12-01T00:00:00.000Z',
      chunkBytes: 8192,
      chunks: [
        { id: 'notebook.strength', path: 'chunks/notebook.strength.json', sha256: 'a'.repeat(64), bytes: 4096, count: 6 },
        { id: 'notebook.metcon', path: 'chunks/notebook.metcon.json', sha256: 'b'.repeat(64), bytes: 4096, count: 11 },
      ],
      notebooks: [
        {
          notebookId: 'notebook.strength',
          label: 'Strength Cycle',
          description: 'Cached offline for gym floor access',
          indexPath: 'indexes/notebooks/notebook.strength.json',
          version: 5,
          commit: 'c5',
          builtAt: '2026-12-01T00:00:00.000Z',
          sha256: 'a'.repeat(64),
          bytes: 512,
          chunkBytes: 4096,
          count: 6,
          overrideCount: 2,
        },
        {
          notebookId: 'notebook.metcon',
          label: 'Metcon Vault',
          description: 'Indexed for WQL; workout bodies hydrate on open',
          indexPath: 'indexes/notebooks/notebook.metcon.json',
          version: 4,
          commit: 'c4',
          builtAt: '2026-11-30T00:00:00.000Z',
          sha256: 'b'.repeat(64),
          bytes: 512,
          chunkBytes: 4096,
          count: 11,
        },
      ],
    };

    void (async () => {
      await saveFeedCatalogManifest(added.id, manifest, storage);
      await storage.readwrite('meta').put({
        key: `seed:${added.id}`,
        schema: 10,
        seedVersion: 5,
        builtAt: '2026-12-01T00:00:00.000Z',
        importedAt: 1796083200000,
        chunks: {
          'notebook.strength': { sha256: 'a'.repeat(64), version: 5, noteIds: ['n-strength-1'] },
        },
        claim: null,
      });
      setFeedSubscribed(added.id, true);
      setFeedOfflinePolicy(added.id, 'index-only');
      if (active) setFeedId(added.id);
    })();

    return () => {
      active = false;
      removeCustomFeedSource(added.id);
      localStorage.removeItem('wodwiki.seedSubscriptions');
      localStorage.removeItem('wodwiki.seedAutoSync');
      localStorage.removeItem('wodwiki.seedSources');
      resetFeedSubscriptionsForTest();
    };
  }, []);

  if (!feedId) {
    return (
      <div data-testid="feed-availability-loading" className="p-4 text-xs text-muted-foreground">
        Preparing feed catalog...
      </div>
    );
  }

  return (
    <div className="max-w-4xl">
      <FeedDetailPage
        feedSlug={feedId}
        deps={{
          probeFeedManifest: async () => {
            throw new Error('offline');
          },
        }}
      />
    </div>
  );
}

export const FeedNotebookAvailabilityBadges: Story = {
  tags: ['!dev'],
  parameters: { domainState: 'empty', layout: 'fullscreen', controls: { disable: true } },
  render: () => <FeedAvailabilityHarness />,
  play: async ({ canvasElement }) => {
    await storyActions.waitForHydrated(canvasElement);
    const canvas = within(canvasElement);

    const strengthTitle = await canvas.findByText('Strength Cycle');
    const metconTitle = await canvas.findByText('Metcon Vault');
    const strengthRow = strengthTitle.closest('li') as HTMLElement;
    const metconRow = metconTitle.closest('li') as HTMLElement;

    const strengthBadge = within(strengthRow).getByTestId(TEST_IDS.FEED_NOTEBOOK_AVAILABILITY_BADGE);
    const metconBadge = within(metconRow).getByTestId(TEST_IDS.FEED_NOTEBOOK_AVAILABILITY_BADGE);

    await expect(strengthBadge).toHaveTextContent('Offline Ready');
    await expect(within(strengthRow).getByText('2 custom rules')).toBeVisible();
    await expect(
      within(strengthRow).getByTestId(`${TEST_IDS.FEED_NOTEBOOK_OFFLINE_TOGGLE_PREFIX}notebook.strength`),
    ).toHaveTextContent('Remove offline copy');

    await expect(metconBadge).toHaveTextContent('WQL Ready · Lazy Body');
    await expect(
      within(metconRow).getByTestId(`${TEST_IDS.FEED_NOTEBOOK_OFFLINE_TOGGLE_PREFIX}notebook.metcon`),
    ).toHaveTextContent('Save offline');
  },
};

function createStubStreamEngine(entries: Entry[]): StreamQueryEngine {
  const engine = new StreamQueryEngine({
    runFind: async () => ({
      parsed: { raw: '', target: 'note', filters: [] } as unknown as ParsedFindQuery,
      notes: [],
      blocks: [],
      stages: { selected: entries.length, matched: entries.length },
    }),
    runFindEffort: async () => ({
      parsed: { raw: '', target: 'effort', filters: [] } as unknown as ParsedFindQuery,
      notes: [],
      blocks: [],
      efforts: [],
      stages: { selected: 0, matched: 0 },
    }),
    runRows: async () => ({
      parsed: { raw: '', outputType: 'all', filters: [] } as unknown as ParsedRowsQuery,
      runs: [],
    }),
  });
  engine.query = async (_input, onStages) => {
    onStages?.({ selected: entries.length, matched: entries.length });
    return entries;
  };
  return engine;
}

function SubscribedLazyStreamHarness() {
  const [ready, setReady] = useState(false);

  const streamEntries: Entry[] = useMemo(
    () => [
      {
        id: 'lazy-note-helen',
        kind: 'note',
        sourceNotebook: 'crossfit-girls',
        sourceNote: 'helen',
        title: 'Helen (Subscribed Lazy Note)',
        subtitle: 'Indexed metadata ready for WQL · Body downloads on open',
        date: null,
        feedId: 'sport-crossfit',
        seedChunkId: 'notebook.crossfit-girls',
        isRemotePreview: true,
        subscribed: true,
        editable: false,
        tags: ['benchmark', 'kettlebell'],
      },
      {
        id: 'notebook/crossfit-girls',
        kind: 'notebook',
        sourceNotebook: 'crossfit-girls',
        sourceNote: '',
        title: 'CrossFit Girls',
        subtitle: '28 benchmark workouts',
        date: null,
        feedId: 'sport-crossfit',
        seedChunkId: 'notebook.crossfit-girls',
        subscribed: true,
        editable: false,
      },
    ],
    [],
  );

  const engine = useMemo(() => createStubStreamEngine(streamEntries), [streamEntries]);

  useEffect(() => {
    let active = true;
    localStorage.removeItem('wodwiki.seedSubscriptions');
    resetFeedSubscriptionsForTest();
    setFeedSubscribed('sport-crossfit', true);
    setFeedOfflinePolicy('sport-crossfit', 'index-only');

    void (async () => {
      await storage.readwrite('notes').put({
        id: 'lazy-note-helen',
        title: 'Helen (Subscribed Lazy Note)',
        rawContent: '',
        sourceRevision: 2,
        blocks: {},
        createdAt: 1796083200000,
        notebookId: 'notebook/crossfit-girls',
        feedOrigin: 'feed',
        feedSourceId: 'sport-crossfit',
        seedOrigin: 'seed',
        seedChunkId: 'notebook.crossfit-girls',
        retention: 'indexed',
        upstreamStatus: 'live',
      } as Note);
      if (active) setReady(true);
    })();

    return () => {
      active = false;
      localStorage.removeItem('wodwiki.seedSubscriptions');
      resetFeedSubscriptionsForTest();
    };
  }, []);

  if (!ready) {
    return (
      <div data-testid="lazy-stream-loading" className="p-4 text-xs text-muted-foreground">
        Preparing lazy stream entries...
      </div>
    );
  }

  return (
    <div className="max-w-4xl">
      <QueriableStreamView
        profile={NOTES_STREAM_PROFILE}
        queryEngine={engine}
        deps={{ loadRemoteRecordDetail: async () => undefined as never }}
      />
    </div>
  );
}

export const SubscribedLazyNoteStreamBadge: Story = {
  tags: ['!dev'],
  parameters: { domainState: 'empty', route: '/notes', layout: 'fullscreen', controls: { disable: true } },
  render: () => <SubscribedLazyStreamHarness />,
  play: async ({ canvasElement }) => {
    await storyActions.waitForHydrated(canvasElement);
    const canvas = within(canvasElement);

    const lazyPill = await canvas.findByTestId(TEST_IDS.LAZY_BODY_PILL);
    await expect(lazyPill).toBeVisible();
    await expect(lazyPill).toHaveTextContent('Lazy Body');
    await expect(canvas.queryByTestId(TEST_IDS.REMOTE_NOTEBOOK_PREVIEW_BANNER)).toBeNull();
    await expect(await canvas.findByText('WQL Ready · Lazy Body')).toBeVisible();
  },
};

function OfflineSummaryInteractiveHarness({ summary }: { summary: IndexedSummaryData }) {
  const [retrying, setRetrying] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const [queuedCount, setQueuedCount] = useState(0);

  return (
    <div className="space-y-2">
      <OfflineIndexedSummaryCard
        summary={summary}
        retrying={retrying}
        onRetry={() => {
          setRetrying(true);
          setRetryCount((c) => c + 1);
          setTimeout(() => setRetrying(false), 150);
        }}
        onQueueSync={() => setQueuedCount((c) => c + 1)}
        onBrowseFeeds={() => {}}
      />
      <div
        data-testid="offline-summary-telemetry"
        className="mx-auto max-w-xl text-xs font-mono text-muted-foreground"
      >
        Retries: {retryCount} · Queued: {queuedCount}
      </div>
    </div>
  );
}

export const OfflineIndexedSummaryRecovery: Story = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => <OfflineSummaryInteractiveHarness summary={SAMPLE_INDEXED_SUMMARY} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const card = await canvas.findByTestId(TEST_IDS.OFFLINE_INDEXED_SUMMARY);
    await expect(card).toBeVisible();

    await expect(within(card).getByRole('heading', { name: 'Helen' })).toBeVisible();
    await expect(within(card).getAllByText('Kettlebell Swing')[0]).toBeVisible();
    await expect(within(card).getByText('#benchmark')).toBeVisible();
    await expect(within(card).getByText('21 reps · 24 kg')).toBeVisible();

    const retryBtn = within(card).getByTestId(TEST_IDS.RETRY_LAZY_BODY_BTN);
    const queueBtn = within(card).getByTestId(TEST_IDS.QUEUE_LAZY_SYNC_BTN);
    await expect(retryBtn).toHaveTextContent('Retry Download');
    await expect(queueBtn).toHaveTextContent('Queue Sync');

    await userEvent.click(retryBtn);
    await waitFor(async () => {
      await expect(canvas.getByTestId('offline-summary-telemetry')).toHaveTextContent('Retries: 1');
    });

    await userEvent.click(queueBtn);
    await expect(queueBtn).toHaveTextContent('Queued for Sync');
    await expect(queueBtn).toBeDisabled();
    await expect(within(card).getByText('Sync queued for reconnect')).toBeVisible();
    await expect(canvas.getByTestId('offline-summary-telemetry')).toHaveTextContent('Queued: 1');
  },
};

export const OfflineIndexedSummaryStaleVersion: Story = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => (
    <OfflineSummaryInteractiveHarness
      summary={{
        ...SAMPLE_INDEXED_SUMMARY,
        title: 'Helen (Stale Cached v1)',
        bodyVersion: 1,
        sourceRevision: 3,
        retention: 'cached',
        errorMessage: 'Network unavailable while refreshing latest body revision.',
      }}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const card = await canvas.findByTestId(TEST_IDS.OFFLINE_INDEXED_SUMMARY);
    await expect(within(card).getByText('Cached body v1 is behind indexed v3.')).toBeVisible();
    await expect(within(card).getByTestId(TEST_IDS.RETRY_LAZY_BODY_BTN)).toBeEnabled();
    await expect(within(card).getByTestId(TEST_IDS.QUEUE_LAZY_SYNC_BTN)).toBeEnabled();
  },
};

const VERSION_CONTINUITY_WORLD: DomainWorldInput = {
  notes: [
    {
      id: 'note-fran-v3',
      title: 'Fran (Current v3)',
      sourceRevision: 3,
      rawContent: '# Fran (Current v3)\n\n```time\n21-15-9\n  Thrusters 115lb\n  Chest-to-bar Pull-ups\n```\n',
      notebookIds: ['notebook/journal'],
      tags: ['benchmark'],
    },
  ],
  noteRevisions: [SAMPLE_PINNED_REVISION],
};

function ChangedSinceRunHarness() {
  const [snapshot, setSnapshot] = useState<NoteRevision | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [showSnapshot, setShowSnapshot] = useState(false);

  useEffect(() => {
    let active = true;
    void storageService.getNoteRevision('note-fran-v3', 1).then((rev) => {
      if (!active) return;
      setSnapshot(rev ?? null);
      setLoaded(true);
    });
    return () => {
      active = false;
    };
  }, []);

  if (!loaded) {
    return (
      <div data-testid="changed-since-run-loading" className="p-4 text-xs text-muted-foreground">
        Loading note revision...
      </div>
    );
  }

  return (
    <div className="max-w-3xl">
      <ChangedSinceRunBanner
        currentRevision={3}
        pinnedRevision={1}
        snapshot={snapshot}
        showSnapshot={showSnapshot}
        onToggleSnapshot={() => setShowSnapshot((s) => !s)}
        latestHref="/note/note-fran-v3"
        latestLabel="View latest (v3)"
        sessionsCount={2}
      />
    </div>
  );
}

export const ChangedSinceRunSnapshotInspection: Story = {
  tags: ['!dev'],
  parameters: { domainState: VERSION_CONTINUITY_WORLD, controls: { disable: true } },
  render: () => <ChangedSinceRunHarness />,
  play: async ({ canvasElement }) => {
    await storyActions.waitForHydrated(canvasElement);
    const canvas = within(canvasElement);

    const pill = await canvas.findByTestId(TEST_IDS.CHANGED_SINCE_RUN_PILL);
    await expect(pill).toHaveTextContent('Changed since run');
    await expect(canvas.getByText('2 recorded sessions ran on v1; note is now v3.')).toBeVisible();
    await expect(canvas.getByTestId(TEST_IDS.CHANGED_SINCE_RUN_LATEST_LINK)).toHaveTextContent('View latest (v3)');
    await expect(canvas.queryByTestId(TEST_IDS.CHANGED_SINCE_RUN_SNAPSHOT_PANEL)).toBeNull();

    const inspectBtn = canvas.getByTestId(TEST_IDS.CHANGED_SINCE_RUN_INSPECT_BTN);
    await expect(inspectBtn).toHaveTextContent('Inspect v1 snapshot');
    await userEvent.click(inspectBtn);

    const panel = await canvas.findByTestId(TEST_IDS.CHANGED_SINCE_RUN_SNAPSHOT_PANEL);
    await expect(panel).toBeVisible();
    await expect(panel).toHaveTextContent('Pinned Snapshot v1: Fran (Benchmark v1)');
    await expect(panel).toHaveTextContent('Thrusters 95lb');
    await expect(inspectBtn).toHaveTextContent('Hide v1 snapshot');

    await userEvent.click(inspectBtn);
    await expect(canvas.queryByTestId(TEST_IDS.CHANGED_SINCE_RUN_SNAPSHOT_PANEL)).toBeNull();
  },
};

function ClearLazyBodyCacheHarness() {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    const now = 1796083200000;
    void (async () => {
      await storage.readwrite('notes').putMany([
        {
          id: 'cached-feed-1',
          title: 'Cached Feed 1',
          rawContent: '# Cached Feed 1\n\n```time\n21-15-9\n  Thrusters\n```\n',
          sourceRevision: 1,
          bodyVersion: 1,
          blocks: reconcileNoteBlocks('# Cached Feed 1\n\n```time\n21-15-9\n  Thrusters\n```\n', {
            sourceRevision: 1,
          }),
          createdAt: now,
          seedOrigin: 'seed',
          feedOrigin: 'feed',
          feedSourceId: 'sport-hyrox',
          retention: 'cached',
        },
        {
          id: 'cached-feed-2',
          title: 'Cached Feed 2',
          rawContent: '# Cached Feed 2\n\n```time\n5 Rounds\n  400m Run\n```\n',
          sourceRevision: 2,
          bodyVersion: 2,
          blocks: reconcileNoteBlocks('# Cached Feed 2\n\n```time\n5 Rounds\n  400m Run\n```\n', {
            sourceRevision: 2,
          }),
          createdAt: now,
          seedOrigin: 'seed',
          feedOrigin: 'feed',
          feedSourceId: 'sport-hyrox',
          retention: 'cached',
        },
        {
          id: 'indexed-feed-1',
          title: 'Indexed Feed 1',
          rawContent: '',
          sourceRevision: 1,
          blocks: {},
          createdAt: now,
          seedOrigin: 'seed',
          feedOrigin: 'feed',
          feedSourceId: 'sport-hyrox',
          retention: 'indexed',
        },
        {
          id: 'sched-pinned-1',
          title: 'Scheduled Pinned',
          rawContent: '# Scheduled Pinned\n',
          sourceRevision: 2,
          bodyVersion: 2,
          blocks: {},
          createdAt: now,
          seedOrigin: 'seed',
          feedOrigin: 'feed',
          feedSourceId: 'sport-hyrox',
          retention: 'schedule-pinned',
        },
        {
          id: 'sess-pinned-1',
          title: 'Session Pinned',
          rawContent: '# Session Pinned\n',
          sourceRevision: 1,
          bodyVersion: 1,
          blocks: {},
          createdAt: now,
          seedOrigin: 'seed',
          feedOrigin: 'feed',
          feedSourceId: 'sport-hyrox',
          retention: 'session-pinned',
        },
        {
          id: 'user-note-1',
          title: 'User Note',
          rawContent: '# My Personal Workout\n',
          sourceRevision: 1,
          blocks: {},
          createdAt: now,
          seedOrigin: 'user',
        },
      ] as Note[]);
      if (active) setReady(true);
    })();

    return () => {
      active = false;
    };
  }, []);

  if (!ready) {
    return (
      <div data-testid="clear-lazy-cache-loading" className="p-4 text-xs text-muted-foreground">
        Seeding lazy body cache...
      </div>
    );
  }

  return (
    <div className="max-w-3xl">
      <DataSection />
    </div>
  );
}

export const ClearLazyBodyCacheFlow: Story = {
  tags: ['!dev'],
  parameters: { domainState: 'empty', route: '/settings/storage', controls: { disable: true } },
  render: () => <ClearLazyBodyCacheHarness />,
  play: async ({ canvasElement }) => {
    await storyActions.waitForHydrated(canvasElement);
    const canvas = within(canvasElement);

    const clearBtn = await canvas.findByTestId(TEST_IDS.CLEAR_LAZY_CACHE_BTN);
    await waitFor(async () => {
      await expect(clearBtn).toHaveTextContent('Clear Lazy Body Cache (2)');
      await expect(clearBtn).toBeEnabled();
    });

    await userEvent.click(clearBtn);
    const cancelBtn = await canvas.findByTestId(TEST_IDS.CLEAR_LAZY_CACHE_CANCEL_BTN);
    await expect(canvas.getByTestId(TEST_IDS.CLEAR_LAZY_CACHE_CONFIRM_BTN)).toBeVisible();
    await userEvent.click(cancelBtn);

    const afterCancelBtn = await canvas.findByTestId(TEST_IDS.CLEAR_LAZY_CACHE_BTN);
    await expect(afterCancelBtn).toHaveTextContent('Clear Lazy Body Cache (2)');
    const stillCached = await storage.readonly('notes').get('cached-feed-1');
    await expect(stillCached?.retention).toBe('cached');

    await userEvent.click(afterCancelBtn);
    const confirmBtn = await canvas.findByTestId(TEST_IDS.CLEAR_LAZY_CACHE_CONFIRM_BTN);
    await userEvent.click(confirmBtn);

    const status = await canvas.findByTestId(TEST_IDS.CLEAR_LAZY_CACHE_STATUS);
    await expect(status).toHaveTextContent('Cleared 2 cached lazy bodies');
    await expect(status).toHaveTextContent('Preserved 2 pinned and 1 user-owned note');

    const postBtn = await canvas.findByTestId(TEST_IDS.CLEAR_LAZY_CACHE_BTN);
    await expect(postBtn).toHaveTextContent('Clear Lazy Body Cache (0)');
    await expect(postBtn).toBeDisabled();

    const resetCached = await storage.readonly('notes').get('cached-feed-1');
    const keptPinned = await storage.readonly('notes').get('sched-pinned-1');
    const keptUser = await storage.readonly('notes').get('user-note-1');
    await expect(resetCached?.retention).toBe('indexed');
    await expect(resetCached?.rawContent).toBe('');
    await expect(keptPinned?.retention).toBe('schedule-pinned');
    await expect(keptUser?.rawContent).toBe('# My Personal Workout\n');
  },
};
