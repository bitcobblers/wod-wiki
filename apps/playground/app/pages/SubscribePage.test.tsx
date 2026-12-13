/**
 * SubscribePage — WW-013 + FED-01 + Index-First Subscription Intake:
 *  - bare `/subscribe`: single URL inspect form + quick-subscribe community feed cards
 *  - `/subscribe?source=<registered-url|id>`: unified inspect-before-subscribe card
 *    (`registered-feed-intake-card`) with notebook checklist, index vs offline sizes,
 *    optional Download for offline toggle, Auto-sync, and index-first `subscribeFeed`
 *  - `/subscribe?source=<unknown-url>`: `FeedIntakeBanner` (`unknown-feed-intake-banner`)
 *    probing manifest.json before persisting any custom feed source
 *  - `/subscribe?feed=invalid`: shows error notice without duplicate stacked URL forms
 */
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { renderWithPlaygroundHost } from '@/testing/host';
import * as surfaceBridgesModule from '@/agent/surfaceBridges';
import { TEST_IDS } from '@/lib/testIds';
import { SubscribePage } from './SubscribePage';
import { FeedInspectCard } from '../views/notebook-gallery/FeedIntakeBanner';
import { resetFeedSubscriptionsForTest } from '@/services/feed/feedSubscriptions';
import { customFeedSources } from '@/services/feed/feedSources';
import * as feedSyncModule from '@/services/feed/feedSync';
import * as feedCatalogModule from '@/services/feed/feedCatalog';
import type { ProbedFeedManifest } from '@/services/feed/feedCatalog';
import type { SeedManifest } from '@bitcobblers/wod-wiki-engine';

let currentLocation = { pathname: '', search: '' };

function LocationProbe() {
  const loc = useLocation();
  currentLocation = { pathname: loc.pathname, search: loc.search };
  return null;
}

function renderSubscribe(initialEntry: string) {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <LocationProbe />
      <SubscribePage />
    </MemoryRouter>,
  );
}

function makeProbedManifest(overrides: Partial<ProbedFeedManifest> = {}): ProbedFeedManifest {
  const notebooks = overrides.notebooks ?? [
    {
      notebookId: 'notebook.hyrox',
      label: 'HYROX Workouts',
      indexPath: 'indexes/notebooks/notebook.hyrox.json',
      version: 2,
      commit: 'abc',
      builtAt: '2026-11-20T00:00:00.000Z',
      sha256: '1'.repeat(64),
      bytes: 1024,
      indexBytes: 1024,
      chunkBytes: 16384,
      count: 14,
    },
    {
      notebookId: 'notebook.hyrox-sims',
      label: 'HYROX Simulations',
      indexPath: 'indexes/notebooks/notebook.hyrox-sims.json',
      version: 2,
      commit: 'abc',
      builtAt: '2026-11-20T00:00:00.000Z',
      sha256: '2'.repeat(64),
      bytes: 2048,
      indexBytes: 2048,
      chunkBytes: 32768,
      count: 8,
    },
  ];
  const manifest: SeedManifest = {
    name: overrides.name ?? 'HYROX',
    description: overrides.description ?? 'HYROX race preparation and simulation workouts.',
    schema: 10,
    version: 2,
    builtAt: '2026-11-20T00:00:00.000Z',
    indexBytes: 3072,
    chunkBytes: 49152,
    chunks: notebooks.map((nb) => ({
      id: nb.notebookId,
      path: `chunks/${nb.notebookId}.json`,
      sha256: nb.sha256,
      bytes: nb.chunkBytes ?? 1024,
      count: nb.count,
    })),
    notebooks,
  };
  return {
    url: 'https://bitcobblers.github.io/wod-wiki-sport-hyrox/',
    manifest,
    name: manifest.name!,
    description: manifest.description,
    version: manifest.version,
    schema: manifest.schema,
    builtAt: manifest.builtAt,
    notebooks,
    notebookCount: notebooks.length,
    itemCount: notebooks.reduce((s, n) => s + n.count, 0),
    indexBytes: 3072,
    chunkBytes: 49152,
    hasOfflineChunks: true,
    ...overrides,
  };
}

describe('SubscribePage (WW-013)', () => {
  beforeEach(() => {
    localStorage.removeItem('wodwiki.seedSubscriptions');
    localStorage.removeItem('wodwiki.seedAutoSync');
    localStorage.removeItem('wodwiki.seedSources');
    resetFeedSubscriptionsForTest();
    vi.spyOn(feedCatalogModule, 'readFeedCatalogManifest').mockResolvedValue(undefined);
    vi.spyOn(feedCatalogModule, 'saveFeedCatalogManifest').mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    cleanup();
    resetFeedSubscriptionsForTest();
  });

  it('keeps bare /subscribe mounted with single URL input, heading, and catalog feed options', () => {
    renderSubscribe('/subscribe');

    expect(currentLocation.pathname).toBe('/subscribe');
    const main = document.querySelector('main');
    expect(main).not.toBeNull();
    expect(main!.getAttribute('data-agent-status')).toBe('ready');
    expect(screen.getByTestId('feed-subscription-intake')).toBeTruthy();
    expect(screen.getByRole('heading', { name: /Subscribe to a Feed/i })).toBeTruthy();
    expect(screen.getByPlaceholderText(/https:\/\/example\.com\/seed\//i)).toBeTruthy();
    expect(screen.getByText('HYROX')).toBeTruthy();
  });

  it('probes registered ?source= URL, shows notebooks & sizes without schema jargon, and subscribes index-only by default', async () => {
    vi.spyOn(feedCatalogModule, 'probeFeedManifest').mockResolvedValue(makeProbedManifest());
    const subscribeSpy = vi.spyOn(feedSyncModule, 'subscribeFeed').mockResolvedValue('imported');

    renderSubscribe('/subscribe?source=https%3A%2F%2Fbitcobblers.github.io%2Fwod-wiki-sport-hyrox%2F');

    expect(currentLocation.pathname).toBe('/subscribe');
    const card = await screen.findByTestId('registered-feed-intake-card');
    expect(card).toBeTruthy();
    expect(card.textContent).toContain('HYROX');
    expect(card.textContent).toContain('HYROX race preparation and simulation workouts.');

    await waitFor(() => {
      expect(card.textContent).toContain('HYROX Workouts');
      expect(card.textContent).toContain('14 notes');
      expect(card.textContent).toContain('3.0 KB index');
      expect(card.textContent).toContain('48.0 KB optional offline bundle');
    });

    expect(card.textContent).not.toMatch(/schema\s+9|core seed|Import Once|Browse in Library/i);

    const offlineToggle = screen.getByRole('checkbox', { name: /Download for offline/i }) as HTMLInputElement;
    expect(offlineToggle.checked).toBe(false);

    const autoSync = screen.getByRole('checkbox', { name: /Auto-sync updates/i }) as HTMLInputElement;
    expect(autoSync.checked).toBe(false);
    fireEvent.click(autoSync);
    expect(autoSync.checked).toBe(true);

    fireEvent.click(screen.getByTestId('registered-feed-subscribe-btn'));
    await waitFor(() => {
      expect(subscribeSpy).toHaveBeenCalledWith(
        'sport-hyrox',
        expect.objectContaining({
          offlinePolicy: 'index-only',
          autoSync: true,
        }),
      );
    });
    await waitFor(() => {
      expect(currentLocation.pathname).toBe('/notebooks');
      expect(decodeURIComponent(currentLocation.search)).toContain(':notebook{feed:sport-hyrox}');
    });
  });

  it('probes custom ?source= URL before registering and passes offline-full + partial notebooks when selected', async () => {
    const customUrl = 'https://coach.example.org/workouts/';
    vi.spyOn(feedCatalogModule, 'probeFeedManifest').mockResolvedValue(
      makeProbedManifest({
        url: customUrl,
        name: 'Coach Custom Feed',
        description: 'Custom strength blocks',
      }),
    );
    const subscribeSpy = vi.spyOn(feedSyncModule, 'subscribeFeed').mockResolvedValue('imported');

    renderSubscribe(`/subscribe?source=${encodeURIComponent(customUrl)}`);

    const banner = await screen.findByTestId('unknown-feed-intake-banner');
    await waitFor(() => {
      expect(banner.textContent).toContain('Add "Coach Custom Feed" to your Library?');
      expect(banner.textContent).toContain('coach.example.org');
      expect(banner.textContent).toContain('HYROX Simulations');
    });

    // Not persisted before clicking Subscribe!
    expect(customFeedSources()).toHaveLength(0);
    expect(banner.textContent).not.toContain('Feed Deep Link');
    expect(banner.textContent).not.toContain('Import Once');
    expect(banner.textContent).not.toContain('Browse in Library (Register Only)');

    // Uncheck second notebook and opt into Download for offline
    fireEvent.click(screen.getByRole('checkbox', { name: /HYROX Simulations/i }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Download for offline/i }));

    fireEvent.click(screen.getByTestId('feed-intake-subscribe'));

    await waitFor(() => {
      expect(subscribeSpy).toHaveBeenCalledWith(
        'coach-custom-feed',
        expect.objectContaining({
          offlinePolicy: 'offline-full',
          notebookIds: ['notebook.hyrox'],
        }),
      );
    });
    expect(customFeedSources().map((s) => s.url)).toContain(customUrl);
  });

  it('mounts FeedIntakeBanner directly on invalid ?feed= without stacking duplicate URL forms', () => {
    renderSubscribe('/subscribe?feed=not-a-valid-https-url');

    expect(currentLocation.pathname).toBe('/subscribe');
    expect(screen.getByTestId('unknown-feed-intake-banner')).toBeTruthy();
    // Only the single top URL form exists; no duplicate form inside the invalid banner.
    expect(screen.getAllByRole('textbox').length).toBe(1);
  });

  it('WW-207: shows Inspecting…, disabled, aria-busy, and main data-agent-status=loading while probing manifest', async () => {
    const customUrl = 'https://slow.example.org/workouts/';
    const deferred = Promise.withResolvers<ProbedFeedManifest>();
    const probeSpy = vi.spyOn(feedCatalogModule, 'probeFeedManifest').mockReturnValue(deferred.promise);

    const host = await renderWithPlaygroundHost(<SubscribePage />, { route: '/subscribe' });
    try {
      const main = document.querySelector('main') as HTMLElement;
      expect(main.getAttribute('data-agent-status')).toBe('ready');
      expect(main.getAttribute('aria-busy')).toBe('false');
      expect(host.readAgentViewState().status).toBe('ready');

      const input = screen.getByLabelText('Feed directory URL') as HTMLInputElement;
      const inspectBtn = screen.getByTestId(TEST_IDS.SUBSCRIBE_INSPECT_BUTTON) as HTMLButtonElement;

      fireEvent.change(input, { target: { value: customUrl } });
      await act(async () => {
        fireEvent.click(inspectBtn);
        // Same-tick synchronous rapid double-click before React re-render
        fireEvent.click(inspectBtn);
      });
      // Post-render click while disabled/probing must also not re-fire
      fireEvent.click(inspectBtn);

      expect(probeSpy).toHaveBeenCalledTimes(1);
      expect(inspectBtn.disabled).toBe(true);
      expect(inspectBtn.getAttribute('aria-busy')).toBe('true');
      expect(inspectBtn.textContent).toContain('Inspecting…');
      expect(main.getAttribute('data-agent-status')).toBe('loading');
      expect(main.getAttribute('aria-busy')).toBe('true');
      expect(host.readAgentViewState().status).toBe('loading');

      await act(async () => {
        deferred.resolve(
          makeProbedManifest({
            url: customUrl,
            name: 'Slow Feed',
          }),
        );
        await Promise.resolve();
      });

      await waitFor(() => {
        expect(main.getAttribute('data-agent-status')).toBe('ready');
      });
      expect(main.getAttribute('aria-busy')).toBe('false');
      expect(host.readAgentViewState().status).toBe('ready');
      expect(inspectBtn.disabled).toBe(false);
      expect(inspectBtn.getAttribute('aria-busy')).toBe('false');
      expect(inspectBtn.textContent).toContain('Inspect Feed');
      expect(screen.getByTestId(TEST_IDS.UNKNOWN_FEED_INTAKE_BANNER).textContent).toContain('Slow Feed');
    } finally {
      await host.cleanup();
    }
  });

  it('WW-207: disables registered FeedInspectCard Subscribe button and holds loading status while probing', async () => {
    const deferred = Promise.withResolvers<ProbedFeedManifest>();
    vi.spyOn(feedCatalogModule, 'probeFeedManifest').mockReturnValue(deferred.promise);

    const host = await renderWithPlaygroundHost(<SubscribePage />, {
      route: '/subscribe?source=https%3A%2F%2Fbitcobblers.github.io%2Fwod-wiki-sport-hyrox%2F',
    });
    try {
      const main = document.querySelector('main') as HTMLElement;
      const subBtn = screen.getByTestId(TEST_IDS.REGISTERED_FEED_SUBSCRIBE_BTN) as HTMLButtonElement;
      expect(main.getAttribute('data-agent-status')).toBe('loading');
      expect(subBtn.disabled).toBe(true);
      expect(subBtn.getAttribute('aria-busy')).toBe('true');

      await act(async () => {
        deferred.resolve(makeProbedManifest());
        await Promise.resolve();
      });

      await waitFor(() => {
        expect(main.getAttribute('data-agent-status')).toBe('ready');
      });
      expect(subBtn.disabled).toBe(false);
      expect(subBtn.getAttribute('aria-busy')).toBe('false');
    } finally {
      await host.cleanup();
    }
  });

  it('WW-207: resets Inspect Feed on probe error and clears stale manifest when probing a second URL', async () => {
    const firstUrl = 'https://first.example.org/workouts/';
    const secondUrl = 'https://second.example.org/workouts/';
    const probeSpy = vi
      .spyOn(feedCatalogModule, 'probeFeedManifest')
      .mockResolvedValueOnce(
        makeProbedManifest({
          url: firstUrl,
          name: 'First Feed',
        }),
      )
      .mockRejectedValueOnce(new TypeError('Failed to fetch'));

    const host = await renderWithPlaygroundHost(<SubscribePage />, { route: '/subscribe' });
    try {
      const main = document.querySelector('main') as HTMLElement;
      const input = screen.getByLabelText('Feed directory URL') as HTMLInputElement;
      const inspectBtn = screen.getByTestId(TEST_IDS.SUBSCRIBE_INSPECT_BUTTON) as HTMLButtonElement;

      fireEvent.change(input, { target: { value: firstUrl } });
      await act(async () => {
        fireEvent.click(inspectBtn);
      });

      await waitFor(() => {
        expect(screen.getByTestId(TEST_IDS.UNKNOWN_FEED_INTAKE_BANNER).textContent).toContain('First Feed');
      });
      expect(main.getAttribute('data-agent-status')).toBe('ready');

      fireEvent.change(input, { target: { value: secondUrl } });
      await act(async () => {
        fireEvent.click(inspectBtn);
      });

      await waitFor(() => {
        expect(screen.getByTestId(TEST_IDS.UNKNOWN_FEED_INTAKE_BANNER).textContent).toContain('Feed Probe Failed');
      });
      expect(probeSpy).toHaveBeenCalledTimes(2);
      expect(inspectBtn.disabled).toBe(false);
      expect(inspectBtn.getAttribute('aria-busy')).toBe('false');
      expect(inspectBtn.textContent).toContain('Inspect Feed');
      expect(main.getAttribute('data-agent-status')).toBe('ready');
    } finally {
      await host.cleanup();
    }
  });

  it('accepts ?url= links, pre-selects only &notebook= when provided, and exposes a /feed?source= preview link', async () => {
    const customUrl = 'https://coach.example.org/benchmarks/';
    vi.spyOn(feedCatalogModule, 'probeFeedManifest').mockResolvedValue(
      makeProbedManifest({
        url: customUrl,
        name: 'Coach Benchmarks',
      }),
    );

    renderSubscribe(`/subscribe?url=${encodeURIComponent(customUrl)}&notebook=hyrox-sims`);

    await waitFor(() => {
      expect(screen.getByTestId(TEST_IDS.UNKNOWN_FEED_INTAKE_BANNER).textContent).toContain('Coach Benchmarks');
    });

    const checkboxes = screen.getAllByRole('checkbox') as HTMLInputElement[];
    // Checkbox 0: HYROX Workouts (notebook.hyrox), Checkbox 1: HYROX Simulations (notebook.hyrox-sims)
    expect(checkboxes[0]?.checked).toBe(false);
    expect(checkboxes[1]?.checked).toBe(true);

    const previewLink = screen.getByRole('link', { name: /Review feed README & notebooks/i });
    expect(previewLink.getAttribute('href')).toBe(`/feed?source=${encodeURIComponent(customUrl)}`);
  });

  it('WW-207: exposes aria-busy and live role=status announcements when clicking Inspect & Save offline', async () => {
    const deferred = Promise.withResolvers<ProbedFeedManifest>();
    vi.spyOn(feedCatalogModule, 'probeFeedManifest').mockReturnValue(deferred.promise);

    const host = await renderWithPlaygroundHost(<SubscribePage />, { route: '/subscribe' });
    try {
      const main = document.querySelector('main') as HTMLElement;
      const inspectOfflineBtn = screen
        .getAllByRole('button', { name: /Inspect & Save offline/i })[0] as HTMLButtonElement;

      await act(async () => {
        fireEvent.click(inspectOfflineBtn);
      });

      expect(main.getAttribute('aria-busy')).toBe('true');
      const card = screen.getByTestId(TEST_IDS.REGISTERED_FEED_INTAKE_CARD);
      expect(card.getAttribute('aria-busy')).toBe('true');
      const liveRegions = screen.getAllByRole('status');
      expect(liveRegions.some((el) => /Inspecting feed manifest|Checking published notebooks/i.test(el.textContent ?? ''))).toBe(true);

      await act(async () => {
        deferred.resolve(makeProbedManifest({ name: 'CrossFit' }));
        await Promise.resolve();
      });

      await waitFor(() => {
        expect(card.getAttribute('aria-busy')).toBe('false');
      });
      const settledStatuses = screen.getAllByRole('status');
      expect(settledStatuses.some((el) => /Loaded \d+ notebooks/i.test(el.textContent ?? ''))).toBe(true);
    } finally {
      await host.cleanup();
    }
  });

  it('WW-207: holds Inspecting…, disabled, aria-busy, and loading status under React StrictMode without premature drop', async () => {
    const customUrl = 'https://strict.example.org/workouts/';
    const deferred = Promise.withResolvers<ProbedFeedManifest>();
    vi.spyOn(feedCatalogModule, 'probeFeedManifest').mockReturnValue(deferred.promise);
    const busySpy = vi.spyOn(surfaceBridgesModule, 'setSurfaceBusy');

    render(
      <StrictMode>
        <MemoryRouter initialEntries={['/subscribe']}>
          <LocationProbe />
          <SubscribePage />
        </MemoryRouter>
      </StrictMode>,
    );

    const main = document.querySelector('main') as HTMLElement;
    const input = screen.getByLabelText('Feed directory URL') as HTMLInputElement;
    const inspectBtn = screen.getByTestId(TEST_IDS.SUBSCRIBE_INSPECT_BUTTON) as HTMLButtonElement;

    fireEvent.change(input, { target: { value: customUrl } });
    busySpy.mockClear();
    await act(async () => {
      fireEvent.click(inspectBtn);
      await Promise.resolve();
    });

    expect(inspectBtn.disabled).toBe(true);
    expect(inspectBtn.getAttribute('aria-busy')).toBe('true');
    expect(inspectBtn.textContent).toContain('Inspecting…');
    expect(main.getAttribute('data-agent-status')).toBe('loading');
    expect(main.getAttribute('aria-busy')).toBe('true');
    expect(busySpy).toHaveBeenCalledWith(true);
    expect(busySpy).not.toHaveBeenCalledWith(false);

    await act(async () => {
      deferred.resolve(makeProbedManifest({ url: customUrl, name: 'Strict Feed' }));
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(main.getAttribute('data-agent-status')).toBe('ready');
    });
    expect(inspectBtn.disabled).toBe(false);
    expect(inspectBtn.getAttribute('aria-busy')).toBe('false');
    expect(inspectBtn.textContent).toContain('Inspect Feed');
  });

  it('WW-207: preserves pending state across registered FeedInspectCard <-> custom FeedIntakeBanner switches', async () => {
    const registeredUrl = 'https://bitcobblers.github.io/wod-wiki-sport-hyrox/';
    const customUrl = 'https://custom-switch.example.org/workouts/';
    const customDeferred = Promise.withResolvers<ProbedFeedManifest>();
    const registeredDeferred = Promise.withResolvers<ProbedFeedManifest>();

    vi.spyOn(feedCatalogModule, 'probeFeedManifest')
      .mockResolvedValueOnce(makeProbedManifest({ url: registeredUrl, name: 'HYROX' }))
      .mockReturnValueOnce(customDeferred.promise)
      .mockReturnValueOnce(registeredDeferred.promise);
    const busySpy = vi.spyOn(surfaceBridgesModule, 'setSurfaceBusy');

    renderSubscribe(`/subscribe?source=${encodeURIComponent(registeredUrl)}`);

    const main = document.querySelector('main') as HTMLElement;
    await waitFor(() => {
      expect(main.getAttribute('data-agent-status')).toBe('ready');
    });
    expect(screen.getByTestId(TEST_IDS.REGISTERED_FEED_INTAKE_CARD)).toBeTruthy();

    const input = screen.getByLabelText('Feed directory URL') as HTMLInputElement;
    const inspectBtn = screen.getByTestId(TEST_IDS.SUBSCRIBE_INSPECT_BUTTON) as HTMLButtonElement;

    // Switch registered (FeedInspectCard) -> custom (FeedIntakeBanner): prior card unmount must NOT clear pending
    fireEvent.change(input, { target: { value: customUrl } });
    busySpy.mockClear();
    await act(async () => {
      fireEvent.click(inspectBtn);
      await Promise.resolve();
    });

    expect(inspectBtn.disabled).toBe(true);
    expect(inspectBtn.getAttribute('aria-busy')).toBe('true');
    expect(inspectBtn.textContent).toContain('Inspecting…');
    expect(main.getAttribute('data-agent-status')).toBe('loading');
    expect(busySpy).not.toHaveBeenCalledWith(false);

    await act(async () => {
      customDeferred.resolve(makeProbedManifest({ url: customUrl, name: 'Custom Switch Feed' }));
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(main.getAttribute('data-agent-status')).toBe('ready');
    });
    expect(screen.getByTestId(TEST_IDS.UNKNOWN_FEED_INTAKE_BANNER).textContent).toContain('Custom Switch Feed');

    // Switch custom (FeedIntakeBanner) -> registered (FeedInspectCard): prior card unmount must NOT clear pending
    fireEvent.change(input, { target: { value: registeredUrl } });
    busySpy.mockClear();
    await act(async () => {
      fireEvent.click(inspectBtn);
      await Promise.resolve();
    });

    expect(inspectBtn.disabled).toBe(true);
    expect(inspectBtn.getAttribute('aria-busy')).toBe('true');
    expect(inspectBtn.textContent).toContain('Inspecting…');
    expect(main.getAttribute('data-agent-status')).toBe('loading');
    expect(busySpy).not.toHaveBeenCalledWith(false);

    await act(async () => {
      registeredDeferred.resolve(makeProbedManifest({ url: registeredUrl, name: 'HYROX' }));
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(main.getAttribute('data-agent-status')).toBe('ready');
    });
    expect(inspectBtn.disabled).toBe(false);
    expect(inspectBtn.getAttribute('aria-busy')).toBe('false');
  });

  it('WW-207: re-probing the same URL increments probeRequestId and ignores stale settlement or unmount', async () => {
    const firstDeferred = Promise.withResolvers<ProbedFeedManifest>();
    const secondDeferred = Promise.withResolvers<ProbedFeedManifest>();
    const settledIds: number[] = [];
    const probeMock = vi
      .fn()
      .mockReturnValueOnce(firstDeferred.promise)
      .mockReturnValueOnce(secondDeferred.promise);

    const { rerender, unmount } = render(
      <MemoryRouter>
        <FeedInspectCard
          url="https://same.example.org/workouts/"
          probeRequestId={1}
          onProbeSettled={(id) => settledIds.push(id)}
          onCancel={() => {}}
          onSubscribed={() => {}}
          deps={{ probeFeedManifest: probeMock }}
        />
      </MemoryRouter>,
    );

    // Start request #2 before #1 resolves
    rerender(
      <MemoryRouter>
        <FeedInspectCard
          url="https://same.example.org/workouts/"
          probeRequestId={2}
          onProbeSettled={(id) => settledIds.push(id)}
          onCancel={() => {}}
          onSubscribed={() => {}}
          deps={{ probeFeedManifest: probeMock }}
        />
      </MemoryRouter>,
    );

    // Late resolution of stale request #1 must NOT settle request #1 or #2
    await act(async () => {
      firstDeferred.resolve(makeProbedManifest({ name: 'Stale v1' }));
      await Promise.resolve();
    });
    expect(settledIds).toEqual([]);

    // Active request #2 resolves -> settles exact request id 2
    await act(async () => {
      secondDeferred.resolve(makeProbedManifest({ name: 'Fresh v2' }));
      await Promise.resolve();
    });
    expect(settledIds).toEqual([2]);

    // Start request #3 and unmount mid-flight -> unmount must NOT fire onProbeSettled
    const thirdDeferred = Promise.withResolvers<ProbedFeedManifest>();
    probeMock.mockReturnValueOnce(thirdDeferred.promise);
    rerender(
      <MemoryRouter>
        <FeedInspectCard
          url="https://same.example.org/workouts/"
          probeRequestId={3}
          onProbeSettled={(id) => settledIds.push(id)}
          onCancel={() => {}}
          onSubscribed={() => {}}
          deps={{ probeFeedManifest: probeMock }}
        />
      </MemoryRouter>,
    );
    unmount();
    await act(async () => {
      thirdDeferred.resolve(makeProbedManifest({ name: 'Unmounted v3' }));
      await Promise.resolve();
    });
    expect(settledIds).toEqual([2]);
  });
});

