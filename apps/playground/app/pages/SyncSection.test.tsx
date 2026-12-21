import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Location } from 'react-router-dom';
import { SyncSection, type SyncSectionDeps } from './SyncSection';
import { TEST_IDS } from '@/lib/testIds';
import * as toastModule from '@/hooks/use-toast';
import {
  PlaygroundProviderTree,
  setupPlaygroundTestHost,
  type PlaygroundHostHandle,
} from '@/testing/host';
import { resetFeedSubscriptionsForTest } from '@/services/feed/feedSubscriptions';
import { customFeedSources } from '@/services/feed/feedSources';
import type { FeedStatus } from '@/services/feed/feedSync';
import type { ProbedFeedManifest } from '@/services/feed/feedCatalog';

if (typeof globalThis.requestAnimationFrame !== 'function') {
  globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) =>
    setTimeout(() => cb(Date.now()), 0)) as unknown as typeof requestAnimationFrame;
  globalThis.cancelAnimationFrame = ((id: number) => clearTimeout(id)) as unknown as typeof cancelAnimationFrame;
}

const mockStatus: FeedStatus = {
  sources: [
    {
      id: 'core',
      label: 'Core Guides',
      url: 'https://seed.test/core/',
      autoImport: true,
      notebooks: [
        { id: 'guides', label: 'Guides', chunkId: 'canvas', count: 5, bytes: 500, imported: true, subscribed: true },
      ],
      stored: { version: 1, schema: 9, builtAt: '2026-10-20', importedAt: 1000 },
      remote: { version: 1, schema: 9, builtAt: '2026-10-20' },
      remoteError: null,
      upToDate: true,
      count: 5,
      bytes: 500,
      offlinePolicy: 'offline-full',
      checkedAt: 1000,
      subscribed: true,
      autoSync: true,
    },
    {
      id: 'seed-crossfit',
      label: 'CrossFit',
      url: 'https://seed.test/crossfit/',
      autoImport: false,
      notebooks: [
        { id: 'games', label: 'CrossFit Games', chunkId: 'notebook.crossfit-games', count: 10, bytes: 1000, indexBytes: 256, chunkBytes: 4096, imported: false, subscribed: false },
        { id: 'heroes', label: 'Hero WODs', chunkId: 'notebook.heroes', count: 20, bytes: 2000, indexBytes: 512, chunkBytes: 8192, imported: false, subscribed: false },
      ],
      stored: null,
      remote: { version: 2, schema: 10, builtAt: '2026-10-21' },
      remoteError: null,
      upToDate: false,
      count: 30,
      bytes: 3000,
      indexBytes: 768,
      chunkBytes: 12288,
      hasOfflineChunks: true,
      offlinePolicy: 'index-only',
      checkedAt: 1000,
      subscribed: false,
      autoSync: false,
    },
  ],
};

const openHosts: PlaygroundHostHandle[] = [];

async function renderSync(extraDeps: Partial<SyncSectionDeps> = {}) {
  const host = await setupPlaygroundTestHost();
  openHosts.push(host);
  let location: Location | null = null;
  await act(async () => {
    render(
      <PlaygroundProviderTree route="/settings/sync" onLocationChange={(loc) => { location = loc; }}>
        <SyncSection deps={{ readFeedStatus: async () => mockStatus, ...extraDeps }} />
      </PlaygroundProviderTree>,
    );
  });
  return { host, getLocation: () => location };
}

beforeEach(() => {
  localStorage.removeItem('wodwiki.seedSubscriptions');
  localStorage.removeItem('wodwiki.seedAutoSync');
  localStorage.removeItem('wodwiki.seedSources');
  resetFeedSubscriptionsForTest();
});

afterEach(async () => {
  vi.restoreAllMocks();
  cleanup();
  resetFeedSubscriptionsForTest();
  for (const host of openHosts.splice(0)) await host.cleanup();
});

describe('SyncSection notebook subscriptions, filtering, probing, and confirmation', () => {
  it('defaults Subscribed only to false so available feeds are immediately visible, and filters when checked', async () => {
    await renderSync();

    await waitFor(() => {
      expect(screen.getByTestId('feed-source-core')).toBeTruthy();
      expect(screen.getByTestId('feed-source-seed-crossfit')).toBeTruthy();
    });

    const subToggle = screen.getByTestId('sync-subscribed-only-toggle') as HTMLInputElement;
    expect(subToggle.checked).toBe(false);

    // Check subscribed only -> unsubscribed seed-crossfit drops out
    fireEvent.click(subToggle);
    expect(screen.queryByTestId('feed-source-seed-crossfit')).toBeNull();
    expect(screen.getByTestId('feed-source-core')).toBeTruthy();
  });

  it('filters by feed selector and wires per-notebook toggle subscriptions', async () => {
    const toggleNotebookSpy = vi.fn().mockResolvedValue({ outcome: 'imported' });
    await renderSync({ toggleNotebookSubscription: toggleNotebookSpy });

    await waitFor(() => {
      expect(screen.getByTestId('feed-source-seed-crossfit')).toBeTruthy();
    });

    const select = screen.getByTestId('sync-feed-source-filter');
    fireEvent.change(select, { target: { value: 'seed-crossfit' } });

    expect(screen.getByTestId('feed-source-seed-crossfit')).toBeTruthy();
    expect(screen.queryByTestId('feed-source-core')).toBeNull();

    const gamesToggle = screen.getByTestId('feed-notebook-toggle-seed-crossfit-notebook.crossfit-games');
    await act(async () => {
      fireEvent.click(gamesToggle);
    });
    expect(toggleNotebookSpy).toHaveBeenCalledWith('seed-crossfit', 'notebook.crossfit-games', true);
  });

  it('renders flat subscription mode summary without nested card border and links to Library browser', async () => {
    const { getLocation } = await renderSync();

    await waitFor(() => {
      expect(screen.getByTestId('browse-notebooks-link-seed-crossfit')).toBeTruthy();
    });

    const notebookSection = screen.getByTestId('feed-notebooks-seed-crossfit');
    expect(notebookSection.className).not.toContain('rounded-lg border');
    expect(screen.getByTestId('feed-sub-mode-seed-crossfit').textContent).toContain('Unsubscribed');

    fireEvent.click(screen.getByTestId('browse-notebooks-link-seed-crossfit'));
    await waitFor(() => {
      expect(getLocation()?.pathname).toBe('/notebooks');
      expect(getLocation()?.search).toBe('?q=:notebook{feed:seed-crossfit,subscribed:true,false}');
    });
  });

  it('opens and dismisses more actions menu via Escape and exposes menu actions', async () => {
    await renderSync();
    const trigger = await screen.findByTestId('feed-more-seed-crossfit');
    fireEvent.click(trigger);

    const deleteItem = await screen.findByTestId('feed-delete-seed-crossfit');
    expect(deleteItem).toBeTruthy();

    fireEvent.keyDown(deleteItem, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByTestId('feed-delete-seed-crossfit')).toBeNull();
    });
  });

  it('shows Subscribing… pending state and aria-busy while subscribe sync is in flight (WW-086)', async () => {
    let resolveSub!: (v: 'imported') => void;
    const subscribeFeed = () => new Promise<'imported'>((resolve) => { resolveSub = resolve; });
    await renderSync({ subscribeFeed: subscribeFeed as never });

    const btn = await screen.findByTestId('feed-subscribe-seed-crossfit');
    fireEvent.click(btn);

    await waitFor(() => {
      const activeBtn = screen.getByTestId('feed-subscribe-seed-crossfit') as HTMLButtonElement;
      expect(activeBtn.disabled).toBe(true);
      expect(activeBtn.getAttribute('aria-busy')).toBe('true');
      expect(activeBtn.textContent).toContain('Subscribing…');
    });

    await act(async () => {
      resolveSub('imported');
    });
  });

  it('probes custom feed URL in Add a Source before persisting, and refuses broken URLs', async () => {
    const probeSpy = vi.fn<() => Promise<ProbedFeedManifest>>()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce({
        url: 'https://valid.example.org/feed/',
        manifest: {
          name: 'Valid Coach Feed',
          schema: 10,
          version: 1,
          builtAt: '2026-11-20T00:00:00.000Z',
          chunks: [],
          notebooks: [
            {
              notebookId: 'notebook.coach',
              label: 'Coach Picks',
              indexPath: 'indexes/notebooks/notebook.coach.json',
              version: 1,
              commit: 'c1',
              builtAt: '2026-11-20T00:00:00.000Z',
              sha256: '1'.repeat(64),
              bytes: 256,
              indexBytes: 256,
              count: 5,
            },
          ],
        },
        name: 'Valid Coach Feed',
        version: 1,
        schema: 10,
        builtAt: '2026-11-20T00:00:00.000Z',
        notebooks: [
          {
            notebookId: 'notebook.coach',
            label: 'Coach Picks',
            indexPath: 'indexes/notebooks/notebook.coach.json',
            version: 1,
            commit: 'c1',
            builtAt: '2026-11-20T00:00:00.000Z',
            sha256: '1'.repeat(64),
            bytes: 256,
            indexBytes: 256,
            count: 5,
          },
        ],
        notebookCount: 1,
        itemCount: 5,
        indexBytes: 256,
        chunkBytes: 0,
        hasOfflineChunks: false,
      });

    await renderSync({ probeFeedManifest: probeSpy });

    const urlInput = screen.getByLabelText('Feed directory URL');
    fireEvent.change(urlInput, { target: { value: 'https://broken.example.org/feed/' } });
    fireEvent.click(screen.getByTestId('feed-add-button'));

    const errBox = await screen.findByTestId('feed-add-error');
    expect(errBox.textContent).not.toContain('Failed to fetch');
    expect(customFeedSources()).toHaveLength(0);

    fireEvent.change(urlInput, { target: { value: 'https://valid.example.org/feed/' } });
    fireEvent.click(screen.getByTestId('feed-add-button'));

    const preview = await screen.findByTestId('unknown-feed-intake-banner');
    expect(preview.textContent).toContain('Valid Coach Feed');
    expect(preview.textContent).toContain('Coach Picks');
    // Still not persisted until user clicks Subscribe!
    expect(customFeedSources()).toHaveLength(0);
  });

  it('guards Unsubscribe with EditorDialog reassuring that logged sessions stay pinned', async () => {
    const subscribedStatus: FeedStatus = {
      sources: [
        mockStatus.sources[0]!,
        { ...mockStatus.sources[1]!, subscribed: true },
      ],
    };
    const unsubSpy = vi.fn().mockResolvedValue({ deleted: 12, preservedPinned: 3 });

    await renderSync({
      readFeedStatus: async () => subscribedStatus,
      unsubscribeFeedSource: unsubSpy,
    });

    fireEvent.click(await screen.findByTestId('feed-more-seed-crossfit'));
    const unsubBtn = await screen.findByTestId('feed-unsubscribe-seed-crossfit');
    fireEvent.click(unsubBtn);

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/remain safely pinned locally and will not be deleted/i)).toBeTruthy();
    expect(unsubSpy).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Unsubscribe' }));
    await waitFor(() => {
      expect(unsubSpy).toHaveBeenCalledWith('seed-crossfit');
    });
  });

  it('announces updates for subscribed index-only feeds on Check updates', async () => {
    const indexUpdateStatus: FeedStatus = {
      sources: [
        mockStatus.sources[0]!,
        {
          ...mockStatus.sources[1]!,
          subscribed: true,
          offlinePolicy: 'index-only',
          stored: { version: 1, schema: 10, builtAt: '2026-10-20', importedAt: 1000 },
          remote: { version: 2, schema: 10, builtAt: '2026-10-21' },
          upToDate: false,
        },
      ],
    };
    const readStatusSpy = vi
      .fn<NonNullable<SyncSectionDeps['readFeedStatus']>>()
      .mockResolvedValueOnce(mockStatus)
      .mockResolvedValueOnce(indexUpdateStatus);

    await renderSync({ readFeedStatus: readStatusSpy });
    const checkBtn = await screen.findByTestId(TEST_IDS.SYNC_CHECK_UPDATES_BUTTON);
    await act(async () => {
      fireEvent.click(checkBtn);
    });

    const notice = await screen.findByTestId(TEST_IDS.SYNC_UPDATE_CHECK_STATUS);
    expect(notice.textContent).toContain('Update available for CrossFit');
  });
});

describe('WW-231: SyncSection Check updates pending guard and completion feedback', () => {
  it('shows Checking…, disables button with aria-busy, blocks double-click, and shows up-to-date inline status and toast', async () => {
    const probeDeferred = Promise.withResolvers<FeedStatus>();
    const readStatusSpy = vi
      .fn<NonNullable<SyncSectionDeps['readFeedStatus']>>()
      .mockResolvedValueOnce(mockStatus)
      .mockImplementationOnce(() => probeDeferred.promise);
    const toastSpy = vi.spyOn(toastModule, 'toast');

    await renderSync({ readFeedStatus: readStatusSpy });

    const checkBtn = await screen.findByTestId(TEST_IDS.SYNC_CHECK_UPDATES_BUTTON) as HTMLButtonElement;
    expect(checkBtn.disabled).toBe(false);
    expect(checkBtn.getAttribute('aria-busy')).toBe('false');
    expect(checkBtn.textContent).toContain('Check updates');
    expect(screen.queryByTestId(TEST_IDS.SYNC_UPDATE_CHECK_STATUS)).toBeNull();

    await act(async () => {
      fireEvent.click(checkBtn);
      fireEvent.click(checkBtn);
    });

    expect(readStatusSpy).toHaveBeenCalledTimes(2);
    expect(readStatusSpy).toHaveBeenLastCalledWith({ probe: true });
    expect(checkBtn.disabled).toBe(true);
    expect(checkBtn.getAttribute('aria-busy')).toBe('true');
    expect(checkBtn.textContent).toContain('Checking…');

    await act(async () => {
      probeDeferred.resolve(mockStatus);
      await Promise.resolve();
    });

    const notice = await screen.findByTestId(TEST_IDS.SYNC_UPDATE_CHECK_STATUS);
    expect(notice.textContent).toContain('All feeds are up to date');
    expect(notice.textContent).toContain('Checked 2 sources.');
    expect(checkBtn.disabled).toBe(false);
    expect(checkBtn.getAttribute('aria-busy')).toBe('false');
    expect(checkBtn.textContent).toContain('Check updates');
    expect(toastSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'All feeds are up to date',
        description: 'Checked 2 sources.',
      }),
    );
  });

  it('announces updates found via inline status and toast when a subscribed offline-full source is behind remote', async () => {
    const statusWithUpdate: FeedStatus = {
      sources: [
        mockStatus.sources[0]!,
        {
          ...mockStatus.sources[1]!,
          subscribed: true,
          offlinePolicy: 'offline-full',
          stored: { version: 1, schema: 10, builtAt: '2026-10-20', importedAt: 1000 },
          remote: { version: 2, schema: 10, builtAt: '2026-10-21' },
          upToDate: false,
        },
      ],
    };
    const readStatusSpy = vi
      .fn<NonNullable<SyncSectionDeps['readFeedStatus']>>()
      .mockResolvedValueOnce(mockStatus)
      .mockResolvedValueOnce(statusWithUpdate);
    const toastSpy = vi.spyOn(toastModule, 'toast');

    await renderSync({ readFeedStatus: readStatusSpy });
    const checkBtn = await screen.findByTestId(TEST_IDS.SYNC_CHECK_UPDATES_BUTTON);

    await act(async () => {
      fireEvent.click(checkBtn);
    });

    const notice = await screen.findByTestId(TEST_IDS.SYNC_UPDATE_CHECK_STATUS);
    expect(notice.textContent).toContain('Update available for CrossFit');
    expect(notice.textContent).toContain('click Sync to apply');
    expect(toastSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Update available for CrossFit',
      }),
    );
  });

  it('announces error via destructive toast and alert inline status when remote probe fails or throws', async () => {
    const statusWithRemoteError: FeedStatus = {
      sources: [
        {
          ...mockStatus.sources[0]!,
          remote: null,
          remoteError: 'Failed to fetch',
        },
        mockStatus.sources[1]!,
      ],
    };
    const readStatusSpy = vi
      .fn<NonNullable<SyncSectionDeps['readFeedStatus']>>()
      .mockResolvedValueOnce(mockStatus)
      .mockResolvedValueOnce(statusWithRemoteError)
      .mockRejectedValueOnce(new Error('Storage unavailable'));
    const toastSpy = vi.spyOn(toastModule, 'toast');

    await renderSync({ readFeedStatus: readStatusSpy });
    const checkBtn = await screen.findByTestId(TEST_IDS.SYNC_CHECK_UPDATES_BUTTON);

    await act(async () => {
      fireEvent.click(checkBtn);
    });

    const notice = await screen.findByTestId(TEST_IDS.SYNC_UPDATE_CHECK_STATUS);
    expect(notice.getAttribute('role')).toBe('alert');
    expect(notice.textContent).toContain('Update check failed');
    expect(notice.textContent).toContain('Core Guides');
    expect(toastSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Update check failed',
        variant: 'destructive',
      }),
    );

    toastSpy.mockClear();
    await act(async () => {
      fireEvent.click(checkBtn);
    });

    const rejectNotice = await screen.findByTestId(TEST_IDS.SYNC_UPDATE_CHECK_STATUS);
    expect(rejectNotice.getAttribute('role')).toBe('alert');
    expect(rejectNotice.textContent).toContain('Storage unavailable');
    expect(toastSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Update check failed',
        description: 'Storage unavailable',
        variant: 'destructive',
      }),
    );
  });

  it('WW-246 & WW-247: Sync All reports partial-failure toast (never All sources sync failed) and passes subscribeSucceeded: true', async () => {
    const toastSpy = vi.spyOn(toastModule, 'toast');
    const runDetailedSpy = vi.fn().mockResolvedValue({
      status: 'partial',
      legacyOutcome: 'error',
      total: 3,
      imported: 1,
      current: 1,
      failed: 1,
      busy: 0,
      succeeded: 2,
      entries: [
        { id: 'core', label: 'Core Guides', outcome: 'current', tier: 'core' },
        { id: 'sport-crossfit', label: 'CrossFit', outcome: 'imported', tier: 'community' },
        { id: 'sport-broken', label: 'Broken Feed', outcome: 'error', error: 'HTTP 404', tier: 'community' },
      ],
      failedEntries: [
        { id: 'sport-broken', label: 'Broken Feed', outcome: 'error', error: 'HTTP 404', tier: 'community' },
      ],
    });

    await renderSync({ runFeedSyncDetailed: runDetailedSpy });
    const syncAllBtn = await screen.findByTestId('feed-resync-button');
    expect(screen.getByText(/Sync All subscribes and refreshes all catalog sources/i)).toBeTruthy();

    await act(async () => {
      fireEvent.click(syncAllBtn);
    });

    expect(runDetailedSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        force: true,
        subscribeSucceeded: true,
        onProgress: expect.any(Function),
      }),
    );
    expect(toastSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Synced 2 of 3 sources (1 failed)',
        description: expect.stringContaining('Broken Feed'),
        variant: 'destructive',
      }),
    );
    expect(toastSpy).not.toHaveBeenCalledWith(
      expect.objectContaining({ title: 'All sources sync failed' }),
    );
  });

  it('WW-246: Sync All reports All sources sync failed only when every source fails', async () => {
    const toastSpy = vi.spyOn(toastModule, 'toast');
    const runDetailedSpy = vi.fn().mockResolvedValue({
      status: 'all-failed',
      legacyOutcome: 'error',
      total: 2,
      imported: 0,
      current: 0,
      failed: 2,
      busy: 0,
      succeeded: 0,
      entries: [
        { id: 'core', label: 'Core Guides', outcome: 'error', error: 'offline', tier: 'core' },
        { id: 'sport-crossfit', label: 'CrossFit', outcome: 'error', error: 'offline', tier: 'community' },
      ],
      failedEntries: [
        { id: 'core', label: 'Core Guides', outcome: 'error', error: 'offline', tier: 'core' },
        { id: 'sport-crossfit', label: 'CrossFit', outcome: 'error', error: 'offline', tier: 'community' },
      ],
    });

    await renderSync({ runFeedSyncDetailed: runDetailedSpy });
    const syncAllBtn = await screen.findByTestId('feed-resync-button');

    await act(async () => {
      fireEvent.click(syncAllBtn);
    });

    expect(toastSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'All sources sync failed',
        variant: 'destructive',
      }),
    );
  });

  it('guards rapid same-tick double-clicks on Sync All and blocks Check updates while source sync is in flight', async () => {
    const syncDeferred = Promise.withResolvers<{
      status: 'all-imported';
      legacyOutcome: 'imported';
      total: number;
      imported: number;
      current: number;
      failed: number;
      busy: number;
      succeeded: number;
      entries: never[];
      failedEntries: never[];
    }>();
    const runDetailedSpy = vi.fn(() => syncDeferred.promise);
    const readStatusSpy = vi.fn(async () => mockStatus);

    await renderSync({
      readFeedStatus: readStatusSpy,
      runFeedSyncDetailed: runDetailedSpy,
    });
    const initialReads = readStatusSpy.mock.calls.length;

    const syncAllBtn = await screen.findByTestId('feed-resync-button') as HTMLButtonElement;
    const checkUpdatesBtn = screen.getByTestId(TEST_IDS.SYNC_CHECK_UPDATES_BUTTON) as HTMLButtonElement;

    await act(async () => {
      fireEvent.click(syncAllBtn);
      fireEvent.click(syncAllBtn);
      fireEvent.click(checkUpdatesBtn);
    });

    expect(runDetailedSpy).toHaveBeenCalledTimes(1);
    expect(readStatusSpy.mock.calls.length).toBe(initialReads);
    expect(syncAllBtn.disabled).toBe(true);
    expect(syncAllBtn.getAttribute('aria-busy')).toBe('true');
    expect(checkUpdatesBtn.disabled).toBe(true);

    // Unmount mid-flight and resolve without errors
    cleanup();
    await act(async () => {
      syncDeferred.resolve({
        status: 'all-imported',
        legacyOutcome: 'imported',
        total: 0,
        imported: 0,
        current: 0,
        failed: 0,
        busy: 0,
        succeeded: 0,
        entries: [],
        failedEntries: [],
      });
      await Promise.resolve();
    });
  });

  it('guards rapid same-tick submits on custom feed URL Inspect and settles cleanly on error', async () => {
    const probeDeferred = Promise.withResolvers<never>();
    const probeSpy = vi.fn(() => probeDeferred.promise);

    await renderSync({ probeFeedManifest: probeSpy });

    const urlInput = screen.getByLabelText(/Feed directory URL/i);
    fireEvent.change(urlInput, { target: { value: 'https://feeds.example.com/custom/' } });

    const form = screen.getByTestId('feed-add-source-form');
    const inspectBtn = screen.getByTestId('feed-add-button') as HTMLButtonElement;

    await act(async () => {
      fireEvent.submit(form);
      fireEvent.submit(form);
    });

    expect(probeSpy).toHaveBeenCalledTimes(1);
    expect(inspectBtn.disabled).toBe(true);
    expect(inspectBtn.getAttribute('aria-busy')).toBe('true');

    await act(async () => {
      probeDeferred.reject(new Error('Network error'));
      await Promise.resolve();
    });

    expect(inspectBtn.disabled).toBe(false);
    expect(inspectBtn.getAttribute('aria-busy')).toBe('false');
  });
});

describe('WW-145: SyncSection per-row Sync pending state, progress banner, toast, and Last check refresh', () => {
  const makeTwoPendingSources = (crossfitCheckedAt: number | null, crossfitUpToDate = false): FeedStatus => ({
    sources: [
      {
        ...mockStatus.sources[1]!,
        id: 'seed-crossfit',
        label: 'CrossFit',
        subscribed: true,
        offlinePolicy: 'index-only',
        stored: { version: 1, schema: 10, builtAt: '2026-10-20', importedAt: 1000 },
        remote: { version: 2, schema: 10, builtAt: '2026-10-21' },
        upToDate: crossfitUpToDate,
        checkedAt: crossfitCheckedAt,
        hasOfflineChunks: true,
        notebooks: [
          {
            id: 'games',
            label: 'CrossFit Games',
            chunkId: 'notebook.crossfit-games',
            count: 10,
            bytes: 1000,
            indexBytes: 256,
            chunkBytes: 4096,
            imported: false,
            offlineReady: false,
            subscribed: true,
          },
        ],
      },
      {
        ...mockStatus.sources[1]!,
        id: 'seed-hyrox',
        label: 'HYROX',
        url: 'https://seed.test/hyrox/',
        subscribed: true,
        offlinePolicy: 'index-only',
        stored: { version: 1, schema: 10, builtAt: '2026-10-20', importedAt: 1000 },
        remote: { version: 2, schema: 10, builtAt: '2026-10-21' },
        upToDate: false,
        checkedAt: null,
        hasOfflineChunks: false,
        notebooks: [],
      },
    ],
  });

  it('binds explicit aria-busy on row action buttons, shows immediate pending progress without onProgress events, emits toast, and refreshes Last check', async () => {
    const syncDeferred = Promise.withResolvers<'current'>();
    const syncSourceSpy = vi.fn(() => syncDeferred.promise);
    const readStatusSpy = vi
      .fn<NonNullable<SyncSectionDeps['readFeedStatus']>>()
      .mockResolvedValueOnce(makeTwoPendingSources(null, false))
      .mockResolvedValueOnce(makeTwoPendingSources(1_760_000_000_000, true));
    const toastSpy = vi.spyOn(toastModule, 'toast');

    await renderSync({
      readFeedStatus: readStatusSpy,
      syncFeedSource: syncSourceSpy as unknown as SyncSectionDeps['syncFeedSource'],
    });

    const crossfitCard = await screen.findByTestId('feed-source-seed-crossfit');
    const crossfitSyncBtn = screen.getByTestId('feed-sync-seed-crossfit') as HTMLButtonElement;
    const hyroxSyncBtn = screen.getByTestId('feed-sync-seed-hyrox') as HTMLButtonElement;
    const downloadOfflineBtn = screen.getByTestId('feed-download-offline-seed-crossfit') as HTMLButtonElement;
    const nbOfflineToggleBtn = screen.getByTestId(
      `${TEST_IDS.FEED_NOTEBOOK_OFFLINE_TOGGLE_PREFIX}notebook.crossfit-games`,
    ) as HTMLButtonElement;

    // Explicit boolean aria-busy ("false") at rest — never null
    expect(crossfitSyncBtn.disabled).toBe(false);
    expect(crossfitSyncBtn.getAttribute('aria-busy')).toBe('false');
    expect(hyroxSyncBtn.getAttribute('aria-busy')).toBe('false');
    expect(downloadOfflineBtn.getAttribute('aria-busy')).toBe('false');
    expect(nbOfflineToggleBtn.getAttribute('aria-busy')).toBe('false');
    expect(within(crossfitCard).getByTestId('feed-last-check').textContent).toBe('Not checked');

    // Synchronous double-click runs once and locks both rows exclusively
    await act(async () => {
      fireEvent.click(crossfitSyncBtn);
      fireEvent.click(crossfitSyncBtn);
    });

    expect(syncSourceSpy).toHaveBeenCalledTimes(1);
    expect(syncSourceSpy).toHaveBeenCalledWith(
      'seed-crossfit',
      expect.objectContaining({ force: true, onProgress: expect.any(Function) }),
    );
    expect(crossfitSyncBtn.disabled).toBe(true);
    expect(crossfitSyncBtn.getAttribute('aria-busy')).toBe('true');
    expect(crossfitSyncBtn.textContent).toContain('Syncing…');
    expect(hyroxSyncBtn.disabled).toBe(true);
    expect(hyroxSyncBtn.getAttribute('aria-busy')).toBe('false');

    // Pending progress banner is visible even before any onProgress callback fires
    const progressBanner = screen.getByTestId('feed-sync-progress');
    expect(progressBanner.textContent).toContain('Syncing…');
    expect(screen.getByTestId('feed-sync-live-status').textContent).toContain('Syncing…');

    await act(async () => {
      syncDeferred.resolve('current');
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(within(screen.getByTestId('feed-source-seed-crossfit')).getByTestId('feed-last-check').textContent).not.toBe('Not checked');
    });
    expect(toastSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'CrossFit is up to date',
      }),
    );
    expect(hyroxSyncBtn.disabled).toBe(false);
    expect(hyroxSyncBtn.getAttribute('aria-busy')).toBe('false');
  });

  it('catches thrown sync errors, announces destructive toast, refreshes Last check in finally, and restores idle aria state', async () => {
    const syncSourceSpy = vi.fn().mockRejectedValue(new Error('Manifest 503'));
    const readStatusSpy = vi
      .fn<NonNullable<SyncSectionDeps['readFeedStatus']>>()
      .mockResolvedValueOnce(makeTwoPendingSources(null, false))
      .mockResolvedValueOnce(makeTwoPendingSources(1_760_000_123_000, false));
    const toastSpy = vi.spyOn(toastModule, 'toast');

    await renderSync({
      readFeedStatus: readStatusSpy,
      syncFeedSource: syncSourceSpy as unknown as SyncSectionDeps['syncFeedSource'],
    });

    const crossfitSyncBtn = await screen.findByTestId('feed-sync-seed-crossfit') as HTMLButtonElement;

    await act(async () => {
      fireEvent.click(crossfitSyncBtn);
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(crossfitSyncBtn.disabled).toBe(false);
    });
    expect(crossfitSyncBtn.getAttribute('aria-busy')).toBe('false');
    expect(toastSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'CrossFit sync failed',
        description: 'Manifest 503',
        variant: 'destructive',
      }),
    );
    expect(readStatusSpy).toHaveBeenCalledTimes(2);
    expect(within(screen.getByTestId('feed-source-seed-crossfit')).getByTestId('feed-last-check').textContent).not.toBe('Not checked');
  });

  it('WW-145: clears "Update available. Sync to apply." and shows Online index on SourceCard after a no-op sync ("current") reconciles status', async () => {
    const syncSourceSpy = vi.fn().mockResolvedValue('current');
    const readStatusSpy = vi
      .fn<NonNullable<SyncSectionDeps['readFeedStatus']>>()
      .mockResolvedValueOnce(makeTwoPendingSources(1_760_000_000_000, false))
      .mockResolvedValueOnce(makeTwoPendingSources(1_760_000_001_000, true));

    await renderSync({
      readFeedStatus: readStatusSpy,
      syncFeedSource: syncSourceSpy as unknown as SyncSectionDeps['syncFeedSource'],
    });

    const crossfitCard = await screen.findByTestId('feed-source-seed-crossfit');
    expect(within(crossfitCard).getByTestId('feed-sync-status').textContent).toContain(
      'Update available. Sync to apply.',
    );

    const crossfitSyncBtn = screen.getByTestId('feed-sync-seed-crossfit') as HTMLButtonElement;
    await act(async () => {
      fireEvent.click(crossfitSyncBtn);
      await Promise.resolve();
    });

    await waitFor(() => {
      const updatedStatus = within(screen.getByTestId('feed-source-seed-crossfit')).getByTestId('feed-sync-status');
      expect(updatedStatus.textContent).not.toContain('Update available. Sync to apply.');
      expect(updatedStatus.textContent).toContain('Online index. Workouts load on demand.');
    });
    expect(readStatusSpy).toHaveBeenCalledTimes(2);
  });
});

describe('WW-287: SyncSection Local copy reflects lazy-synced online index state', () => {
  const baseSource = { ...mockStatus.sources[1]! };

  function makeStatus(overrides: Partial<typeof baseSource>): FeedStatus {
    return { sources: [{ ...baseSource, ...overrides }] };
  }

  it('shows Online index synced for lazy-synced feeds with no offline dump (stored == null, indexed records present)', async () => {
    await renderSync({
      readFeedStatus: async () =>
        makeStatus({
          subscribed: true,
          offlinePolicy: 'index-only',
          stored: null,
          indexed: true,
          indexBytes: 2048,
          upToDate: true,
        }),
    });

    const card = await screen.findByTestId('feed-source-seed-crossfit');
    expect(within(card).getByTestId('feed-local-version').textContent).toBe('Online index synced');
    expect(within(card).getByTestId('feed-local-version').textContent).not.toContain('Not imported yet');
  });

  it('keeps full offline version line when a stored checkpoint exists', async () => {
    await renderSync({
      readFeedStatus: async () =>
        makeStatus({
          subscribed: true,
          offlinePolicy: 'offline-full',
          stored: { version: 3, schema: 10, builtAt: '2026-10-21', importedAt: 1_760_000_000_000 },
          indexed: true,
          upToDate: true,
        }),
    });

    const card = await screen.findByTestId('feed-source-seed-crossfit');
    expect(within(card).getByTestId('feed-local-version').textContent).toContain('v3 · synced');
  });

  it('still shows Not imported yet when neither offline nor lazy-synced records exist', async () => {
    await renderSync({
      readFeedStatus: async () =>
        makeStatus({
          subscribed: false,
          stored: null,
          indexed: false,
          upToDate: false,
        }),
    });

    const card = await screen.findByTestId('feed-source-seed-crossfit');
    expect(within(card).getByTestId('feed-local-version').textContent).toBe('Not imported yet');
  });
});
