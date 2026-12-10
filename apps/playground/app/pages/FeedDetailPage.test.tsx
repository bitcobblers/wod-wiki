import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import {
  PlaygroundProviderTree,
  setupPlaygroundTestHost,
  type PlaygroundHostHandle,
} from '@/testing/host';
import {
  resetFeedSubscriptionsForTest,
  setFeedOfflinePolicy,
  setFeedSubscribed,
} from '@/services/feed/feedSubscriptions';
import { addCustomFeedSource } from '@/services/feed/feedSources';
import { saveFeedCatalogManifest } from '@/services/feed/feedCatalog';
import type { FeedSyncOutcome } from '@/services/feed/feedSync';
import type { SeedManifest } from '@bitcobblers/wod-wiki-engine';
import { TEST_IDS } from '@/lib/testIds';
import { useNav, type L3ActionItem } from '../nav/NavContext';
import { SecondaryNav } from '../nav/SecondaryNav';
import { FeedDetailPage } from './FeedDetailPage';

if (typeof globalThis.requestAnimationFrame !== 'function') {
  globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) =>
    setTimeout(() => cb(Date.now()), 0)) as unknown as typeof requestAnimationFrame;
  globalThis.cancelAnimationFrame = ((id: number) => clearTimeout(id)) as unknown as typeof cancelAnimationFrame;
}

function L3ActionProbe({ onActions }: { onActions: (items: L3ActionItem[]) => void }) {
  const { l3Actions } = useNav();
  onActions(l3Actions ?? []);
  return null;
}

describe('FeedDetailPage Subscribe/Unsubscribe, Manifest Notebooks & Offline Download (WW-014)', () => {
  let host: PlaygroundHostHandle | null = null;

  beforeEach(async () => {
    localStorage.removeItem('wodwiki.seedSubscriptions');
    localStorage.removeItem('wodwiki.seedAutoSync');
    localStorage.removeItem('wodwiki.seedSources');
    resetFeedSubscriptionsForTest();
    host = await setupPlaygroundTestHost();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    cleanup();
    localStorage.removeItem('wodwiki.seedSubscriptions');
    localStorage.removeItem('wodwiki.seedAutoSync');
    localStorage.removeItem('wodwiki.seedSources');
    resetFeedSubscriptionsForTest();
    if (host) {
      await host.cleanup();
      host = null;
    }
  });

  it('shows pending state while subscribing index-first via L3 and keeps StickyPageHeader free of standalone S3 actions', async () => {
    let resolveSync!: (outcome: FeedSyncOutcome) => void;
    let subscribeCalls = 0;
    let latestL3: L3ActionItem[] = [];

    await act(async () => {
      render(
        <PlaygroundProviderTree route="/feed/sport-hyrox">
          <L3ActionProbe onActions={(items) => { latestL3 = items; }} />
          <FeedDetailPage
            feedSlug="sport-hyrox"
            deps={{
              probeFeedManifest: vi.fn().mockRejectedValue(new Error('offline')) as never,
              subscribeFeed: async (id) => {
                subscribeCalls += 1;
                const outcome = await new Promise<FeedSyncOutcome>((res) => {
                  resolveSync = res;
                });
                if (outcome === 'imported' || outcome === 'current') {
                  setFeedSubscribed(id, true);
                }
                return outcome;
              },
            }}
          />
          <SecondaryNav />
        </PlaygroundProviderTree>,
      );
    });

    // Sticky header carries < Feeds parent breadcrumb and zero standalone S3 buttons
    const header = document.querySelector('[data-page-sticky-boundary="true"]') as HTMLElement;
    expect(header).toBeTruthy();
    const breadcrumb = within(header).getByTestId(TEST_IDS.PAGE_HEADER_PARENT_BREADCRUMB);
    expect(breadcrumb.getAttribute('href')).toBe('/feeds');
    expect(within(header).queryByTestId(TEST_IDS.FEED_DETAIL_SUBSCRIBE_BUTTON)).toBeNull();

    const subscribeBtn = screen.getByTestId(TEST_IDS.FEED_DETAIL_SUBSCRIBE_BUTTON) as HTMLButtonElement;
    expect(subscribeBtn.textContent).toContain('Subscribe');
    expect(subscribeBtn.disabled).toBe(false);
    expect(screen.getByTestId('feed-detail-subscription-status').textContent).toContain('Not subscribed');
    expect(latestL3.some((a) => a.label === 'Subscribe')).toBe(true);

    fireEvent.click(subscribeBtn);

    await waitFor(() => {
      expect(subscribeBtn.disabled).toBe(true);
    });
    expect(subscribeBtn.textContent).toContain('Subscribing…');
    expect(subscribeCalls).toBe(1);

    await act(async () => {
      resolveSync('imported');
    });

    await waitFor(() => {
      expect(screen.getByTestId(TEST_IDS.L3_FEED_UNSUBSCRIBE)).toBeTruthy();
    });
    expect(screen.getByTestId('feed-detail-subscription-status').textContent).toContain('Subscribed');
    expect(screen.getAllByText('Online index').length).toBeGreaterThan(0);
    expect(screen.getByTestId(TEST_IDS.L3_FEED_DOWNLOAD_OFFLINE)).toBeTruthy();
    expect(latestL3.some((a) => a.label === 'Unsubscribe')).toBe(true);
    expect(latestL3.some((a) => a.label === 'Subscribe')).toBe(false);
  });

  it('lists real notebooks from cached custom feed manifest (never a bogus placeholder) and supports Download offline via L3', async () => {
    const added = addCustomFeedSource('Strength Gym', 'https://gym.example.org/feed/');
    const manifest: SeedManifest = {
      name: 'Strength Gym',
      description: 'Barbell & conditioning cycles',
      schema: 10,
      version: 3,
      builtAt: '2026-11-20T00:00:00.000Z',
      chunkBytes: 8192,
      chunks: [
        { id: 'notebook.strength-cycle', path: 'chunks/notebook.strength-cycle.json', sha256: 'a'.repeat(64), bytes: 4096, count: 12 },
        { id: 'notebook.gpp-blocks', path: 'chunks/notebook.gpp-blocks.json', sha256: 'b'.repeat(64), bytes: 4096, count: 9 },
      ],
      notebooks: [
        {
          notebookId: 'notebook.strength-cycle',
          label: 'Strength Cycle',
          indexPath: 'indexes/notebooks/notebook.strength-cycle.json',
          version: 3,
          commit: 'c1',
          builtAt: '2026-11-20T00:00:00.000Z',
          sha256: 'a'.repeat(64),
          bytes: 512,
          chunkBytes: 4096,
          count: 12,
        },
        {
          notebookId: 'notebook.gpp-blocks',
          label: 'GPP Conditioning',
          indexPath: 'indexes/notebooks/notebook.gpp-blocks.json',
          version: 3,
          commit: 'c1',
          builtAt: '2026-11-20T00:00:00.000Z',
          sha256: 'b'.repeat(64),
          bytes: 512,
          chunkBytes: 4096,
          count: 9,
        },
      ],
    };
    await saveFeedCatalogManifest(added.id, manifest, host!.storage);
    setFeedSubscribed(added.id, true);
    setFeedOfflinePolicy(added.id, 'index-only');

    let downloadCalls = 0;
    await act(async () => {
      render(
        <PlaygroundProviderTree route={`/feed/${added.id}`}>
          <FeedDetailPage
            feedSlug={added.id}
            deps={{
              downloadFeedOffline: async (id) => {
                downloadCalls += 1;
                setFeedOfflinePolicy(id, 'offline-full');
                return 'imported';
              },
            }}
          />
          <SecondaryNav />
        </PlaygroundProviderTree>,
      );
    });

    const notebooksSection = document.getElementById('feed-notebooks')!;
    await waitFor(() => {
      expect(within(notebooksSection).getByText('Strength Cycle')).toBeTruthy();
      expect(within(notebooksSection).getByText('GPP Conditioning')).toBeTruthy();
    });
    expect(within(notebooksSection).getByText('12 items')).toBeTruthy();
    expect(within(notebooksSection).getByText('9 items')).toBeTruthy();

    // Card links must opt out of link underlines cleanly
    const strengthLink = within(notebooksSection).getByText('Strength Cycle').closest('a')!;
    expect(strengthLink.className).toContain('no-underline');
    expect(strengthLink.getAttribute('href')).toContain(`/notebook/strength-cycle?feed=${added.id}`);

    const dlBtn = screen.getByTestId(TEST_IDS.L3_FEED_DOWNLOAD_OFFLINE);
    expect(dlBtn.textContent).toContain('8.0 KB');
    await act(async () => {
      fireEvent.click(dlBtn);
    });
    expect(downloadCalls).toBe(1);
  });

  it('supports per-notebook Save offline / Remove offline copy controls and surfaces custom rule counts', async () => {
    const added = addCustomFeedSource('Strength Gym 2', 'https://gym2.example.org/feed/');
    const manifest: SeedManifest = {
      name: 'Strength Gym 2',
      schema: 10,
      version: 1,
      builtAt: '2026-11-20T00:00:00.000Z',
      chunkBytes: 4096,
      chunks: [
        { id: 'notebook.power', path: 'chunks/notebook.power.json', sha256: 'a'.repeat(64), bytes: 4096, count: 4 },
      ],
      notebooks: [
        {
          notebookId: 'notebook.power',
          label: 'Power Cycle',
          indexPath: 'indexes/notebooks/notebook.power.json',
          version: 1,
          commit: 'c1',
          builtAt: '2026-11-20T00:00:00.000Z',
          sha256: 'a'.repeat(64),
          bytes: 512,
          chunkBytes: 4096,
          count: 4,
          overrideCount: 2,
        },
      ],
    };
    await saveFeedCatalogManifest(added.id, manifest, host!.storage);
    setFeedSubscribed(added.id, true);
    setFeedOfflinePolicy(added.id, 'index-only');

    const dlNbSpy = vi.fn().mockResolvedValue('imported');
    await act(async () => {
      render(
        <PlaygroundProviderTree route={`/feed/${added.id}`}>
          <FeedDetailPage
            feedSlug={added.id}
            deps={{ downloadNotebookOffline: dlNbSpy }}
          />
        </PlaygroundProviderTree>,
      );
    });

    const notebooksSection = document.getElementById('feed-notebooks')!;
    await waitFor(() => {
      expect(within(notebooksSection).getByText('2 custom rules')).toBeTruthy();
    });
    const availabilityBadges = within(notebooksSection).getAllByTestId(TEST_IDS.FEED_NOTEBOOK_AVAILABILITY_BADGE);
    expect(availabilityBadges[0]?.textContent).toContain('WQL Ready · Lazy Body');
    expect(within(notebooksSection).getByText('v1')).toBeTruthy();
    expect(within(notebooksSection).getByText('4 items')).toBeTruthy();
    const nbToggle = within(notebooksSection).getByTestId(`${TEST_IDS.FEED_NOTEBOOK_OFFLINE_TOGGLE_PREFIX}notebook.power`);
    expect(nbToggle.textContent).toContain('Save offline');
    await act(async () => {
      fireEvent.click(nbToggle);
    });
    expect(dlNbSpy).toHaveBeenCalledWith(added.id, 'notebook.power');
  });

  it('shows Offline Ready vs WQL Ready · Lazy Body pills and incremental sync metadata per notebook', async () => {
    const added = addCustomFeedSource('Mixed Gym', 'https://mixed.example.org/feed/');
    const manifest: SeedManifest = {
      name: 'Mixed Gym',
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
          label: 'Strength',
          indexPath: 'indexes/notebooks/notebook.strength.json',
          version: 5,
          commit: 'c5',
          builtAt: '2026-12-01T00:00:00.000Z',
          sha256: 'a'.repeat(64),
          bytes: 512,
          chunkBytes: 4096,
          count: 6,
        },
        {
          notebookId: 'notebook.metcon',
          label: 'Metcon',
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
    await saveFeedCatalogManifest(added.id, manifest, host!.storage);
    await host!.storage.readwrite('meta').put({
      key: `seed:${added.id}`,
      schema: 10,
      seedVersion: 5,
      builtAt: '2026-12-01T00:00:00.000Z',
      importedAt: Date.now(),
      chunks: {
        'notebook.strength': { sha256: 'a'.repeat(64), version: 5, noteIds: ['n1'] },
      },
      claim: null,
    });
    setFeedSubscribed(added.id, true);
    setFeedOfflinePolicy(added.id, 'index-only');

    await act(async () => {
      render(
        <PlaygroundProviderTree route={`/feed/${added.id}`}>
          <FeedDetailPage feedSlug={added.id} />
        </PlaygroundProviderTree>,
      );
    });

    const notebooksSection = document.getElementById('feed-notebooks')!;
    await waitFor(() => {
      expect(within(notebooksSection).getByText('Strength')).toBeTruthy();
      expect(within(notebooksSection).getByText('Metcon')).toBeTruthy();
    });

    const strengthRow = within(notebooksSection).getByText('Strength').closest('li')!;
    const metconRow = within(notebooksSection).getByText('Metcon').closest('li')!;

    expect(within(strengthRow).getByTestId(TEST_IDS.FEED_NOTEBOOK_AVAILABILITY_BADGE).textContent).toContain('Offline Ready');
    expect(within(strengthRow).getByText('v5')).toBeTruthy();
    expect(within(strengthRow).getByText('6 items')).toBeTruthy();
    expect(within(strengthRow).getByTestId(`${TEST_IDS.FEED_NOTEBOOK_OFFLINE_TOGGLE_PREFIX}notebook.strength`).textContent).toContain('Remove offline copy');

    expect(within(metconRow).getByTestId(TEST_IDS.FEED_NOTEBOOK_AVAILABILITY_BADGE).textContent).toContain('WQL Ready · Lazy Body');
    expect(within(metconRow).getByText('v4')).toBeTruthy();
    expect(within(metconRow).getByText('11 items')).toBeTruthy();
    expect(within(metconRow).getByTestId(`${TEST_IDS.FEED_NOTEBOOK_OFFLINE_TOGGLE_PREFIX}notebook.metcon`).textContent).toContain('Save offline');
  });

  it('guards Unsubscribe with accessible EditorDialog reassuring about pinned sessions and restores Subscribe state', async () => {
    setFeedSubscribed('sport-hyrox', true);
    let unsubCalls = 0;
    let latestL3: L3ActionItem[] = [];

    await act(async () => {
      render(
        <PlaygroundProviderTree route="/feed/sport-hyrox">
          <L3ActionProbe onActions={(items) => { latestL3 = items; }} />
          <FeedDetailPage
            feedSlug="sport-hyrox"
            deps={{
              probeFeedManifest: vi.fn().mockRejectedValue(new Error('offline')) as never,
              unsubscribeFeedSource: async (id) => {
                unsubCalls += 1;
                setFeedSubscribed(id, false);
                return { deleted: 14, preservedPinned: 2 };
              },
            }}
          />
          <SecondaryNav />
        </PlaygroundProviderTree>,
      );
    });

    const unsubBtn = screen.getByTestId(TEST_IDS.L3_FEED_UNSUBSCRIBE);
    fireEvent.click(unsubBtn);

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/remain safely pinned locally and will not be deleted/i)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(unsubCalls).toBe(0);
    expect(screen.getByTestId('feed-detail-subscription-status').textContent).toContain('Subscribed');

    // Now confirm via L3 Page options action
    const l3Unsub = latestL3.find((a) => a.label === 'Unsubscribe');
    expect(l3Unsub).toBeDefined();
    await act(async () => {
      l3Unsub!.onRun();
    });

    const confirmDialog = await screen.findByRole('dialog');
    await act(async () => {
      fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Unsubscribe' }));
    });

    await waitFor(() => {
      expect(screen.getByTestId(TEST_IDS.FEED_DETAIL_SUBSCRIBE_BUTTON)).toBeTruthy();
    });
    expect(unsubCalls).toBe(1);
    expect(screen.getByTestId('feed-detail-subscription-status').textContent).toContain('Not subscribed');
  });

  it('protects core feed from unsubscribing', async () => {
    let latestL3: L3ActionItem[] = [];

    await act(async () => {
      render(
        <PlaygroundProviderTree route="/feed/core">
          <L3ActionProbe onActions={(items) => { latestL3 = items; }} />
          <FeedDetailPage feedSlug="core" />
          <SecondaryNav />
        </PlaygroundProviderTree>,
      );
    });

    expect(screen.getByTestId('feed-detail-subscription-status').textContent).toContain('Subscribed');
    expect(screen.queryByTestId(TEST_IDS.FEED_DETAIL_SUBSCRIBE_BUTTON)).toBeNull();
    expect(screen.queryByTestId(TEST_IDS.L3_FEED_UNSUBSCRIBE)).toBeNull();
    expect(latestL3.some((a) => a.label === 'Unsubscribe')).toBe(false);
  });

  it('renders external feed README.md on /feed?source=...&notebook=..., previews notes, and subscribes', async () => {
    const externalUrl = 'https://coach-external.example.org/feed/';
    const manifest: SeedManifest = {
      name: 'Garage Gym Feed',
      description: 'Weekly conditioning tracks.',
      readmePath: 'README.md',
      schema: 10,
      version: 2,
      builtAt: '2026-12-08T00:00:00.000Z',
      chunks: [
        { id: 'notebook.strength', path: 'chunks/notebook.strength.json', sha256: 'a'.repeat(64), bytes: 2048, count: 2 },
        { id: 'notebook.engine', path: 'chunks/notebook.engine.json', sha256: 'b'.repeat(64), bytes: 2048, count: 1 },
      ],
      notebooks: [
        {
          notebookId: 'notebook.strength',
          label: 'Strength',
          indexPath: 'indexes/notebooks/notebook.strength.json',
          version: 2,
          commit: 'c2',
          builtAt: '2026-12-08T00:00:00.000Z',
          sha256: 'a'.repeat(64),
          bytes: 512,
          count: 2,
        },
        {
          notebookId: 'notebook.engine',
          label: 'Engine',
          indexPath: 'indexes/notebooks/notebook.engine.json',
          version: 2,
          commit: 'c2',
          builtAt: '2026-12-08T00:00:00.000Z',
          sha256: 'b'.repeat(64),
          bytes: 512,
          count: 1,
        },
      ],
    };

    const probeSpy = vi.fn(async (url: string) => ({
      url,
      manifest,
      name: 'Garage Gym Feed',
      description: 'Weekly conditioning tracks.',
      version: 2,
      schema: 10,
      builtAt: '2026-12-08T00:00:00.000Z',
      notebooks: manifest.notebooks!,
      notebookCount: 2,
      itemCount: 3,
      indexBytes: 1024,
      chunkBytes: 4096,
      hasOfflineChunks: true,
    }));
    const readmeSpy = vi.fn(async () => '# Garage Gym Feed\n\nProgram notes for athletes.\n\n## Track Focus\n\nMonday squats, Wednesday intervals.\n');
    const previewSpy = vi.fn(async (_url: string, indexPath: string) => ({
      ...manifest.notebooks![0]!,
      indexPath,
      records: [
        {
          uuid: 'note-1',
          path: 'markdown/notebooks/strength/squat-day.md',
          commit: 'c2',
          version: 1,
          sha256: 'c'.repeat(64),
          title: 'Back Squat 5x5',
          date: Date.parse('2026-12-07T00:00:00Z'),
          efforts: ['back-squat'],
        },
      ],
    }));
    const subscribeSpy = vi.fn(async (id: string) => {
      setFeedSubscribed(id, true);
      return 'imported' as const;
    });

    await act(async () => {
      render(
        <PlaygroundProviderTree route={`/feed?source=${encodeURIComponent(externalUrl)}&notebook=strength`}>
          <FeedDetailPage
            deps={{
              probeFeedManifest: probeSpy as never,
              fetchFeedReadme: readmeSpy,
              previewFeedNotebook: previewSpy,
              subscribeFeed: subscribeSpy,
            }}
          />
        </PlaygroundProviderTree>,
      );
    });

    await waitFor(() => {
      expect(screen.getByTestId(TEST_IDS.FEED_DETAIL_README)).toBeTruthy();
    });
    const readmeSection = screen.getByTestId(TEST_IDS.FEED_DETAIL_README);
    expect(readmeSection.textContent).toContain('Program notes for athletes.');
    expect(readmeSection.textContent).toContain('Monday squats, Wednesday intervals.');
    // Leading duplicate H1 matching feed title was stripped
    expect(within(readmeSection).queryByRole('heading', { level: 1, name: 'Garage Gym Feed' })).toBeNull();

    // Requested notebook was highlighted and auto-expanded with previewed notes
    await waitFor(() => {
      expect(screen.getByTestId('feed-notebook-preview-panel-strength').textContent).toContain('Back Squat 5x5');
    });
    expect(screen.getByTestId(TEST_IDS.FEED_DETAIL_SUBSCRIBE_NOTEBOOK_BUTTON).textContent).toContain('Subscribe to Strength only');

    // Can also preview a second notebook manually
    fireEvent.click(screen.getByTestId('feed-notebook-preview-engine'));
    await waitFor(() => {
      expect(previewSpy).toHaveBeenCalledWith(externalUrl, 'indexes/notebooks/notebook.engine.json');
    });

    // Subscribing registers and subscribes the external feed
    await act(async () => {
      fireEvent.click(screen.getByTestId(TEST_IDS.FEED_DETAIL_SUBSCRIBE_BUTTON));
    });
    expect(subscribeSpy).toHaveBeenCalledTimes(1);
    expect(subscribeSpy.mock.calls[0]?.[0]).toBe('garage-gym-feed');
  });

  it('shows recovery navigation when a feed slug is not found', async () => {
    await act(async () => {
      render(
        <PlaygroundProviderTree route="/feed/nonexistent-feed">
          <FeedDetailPage feedSlug="nonexistent-feed" />
        </PlaygroundProviderTree>,
      );
    });

    expect(screen.getByText(/Feed not found: nonexistent-feed/i)).toBeTruthy();
    expect(screen.getByRole('link', { name: /Browse Feeds/i }).getAttribute('href')).toBe('/feeds');
    expect(screen.getByRole('link', { name: /Subscribe by URL/i }).getAttribute('href')).toBe('/subscribe');
  });
});
