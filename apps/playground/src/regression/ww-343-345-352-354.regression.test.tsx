import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { FeedCard } from '../../app/views/notebook-gallery/FeedCard';
import type { FeedSummary } from '../../app/views/notebook-gallery/notebookGalleryModel';
import { FeedDetailPage } from '../../app/pages/FeedDetailPage';
import { CastButtonRpc } from '../components/organisms/cast/CastButtonRpc';

vi.mock('@/hooks/use-toast', () => ({
  toast: vi.fn(),
}));

vi.mock('@/hooks/useCastSignaling', () => ({
  sharedCastSessionManager: {
    get isConnected() {
      return false;
    },
    getActiveHandle: () => null,
    disconnect: vi.fn(),
    connect: vi.fn(),
    dispose: vi.fn(),
    sendDisposeSignal: vi.fn(),
    requestResync: vi.fn(),
    onResyncRequested: () => () => {},
  },
  getCastBackend: () => ({
    state: 'unavailable',
    onStateChanged: () => () => {},
    startSession: vi.fn(),
    resumeSession: vi.fn(),
    endSession: vi.fn(),
  }),
  setActiveCastTransport: vi.fn(),
  clockCommandForLegacyEvent: () => null,
  parseClockCommandPayload: () => null,
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function makeFeed(overrides: Partial<FeedSummary> = {}): FeedSummary {
  return {
    feedId: 'sport-crossfit',
    slug: 'sport-crossfit',
    label: 'CrossFit',
    description: 'CrossFit benchmark collections',
    notebooks: [
      {
        packageId: 'crossfit-games',
        slug: 'crossfit-games',
        chunkId: 'notebook.crossfit-games',
        label: 'CrossFit Games',
        sourceLabel: 'CrossFit',
        description: '',
        categories: ['workouts'],
        itemCount: 100,
        installed: false,
        subscribed: true,
        href: '/notebook/crossfit-games',
      },
      {
        packageId: 'crossfit-girls',
        slug: 'crossfit-girls',
        chunkId: 'notebook.crossfit-girls',
        label: 'CrossFit Girls',
        sourceLabel: 'CrossFit',
        description: '',
        categories: ['workouts'],
        itemCount: 26,
        installed: false,
        subscribed: true,
        href: '/notebook/crossfit-girls',
      },
    ],
    itemCount: 126,
    installed: false,
    subscribed: true,
    offlineReady: false,
    href: '/feed/sport-crossfit',
    ...overrides,
  };
}

describe('WW-343 / WW-345 — FeedCard CTA reflects subscription state accurately', () => {
  it('renders Open link (not Subscribe) when all notebooks in the feed are subscribed (indexed-first)', () => {
    const onImport = vi.fn();
    render(
      <MemoryRouter>
        <FeedCard feed={makeFeed()} onImport={onImport} />
      </MemoryRouter>,
    );

    const openLinks = screen.getAllByRole('link', { name: 'Open CrossFit' });
    expect(openLinks.length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByRole('button', { name: /^Subscribe$/i })).toBeNull();
  });

  it('renders Sync (not Subscribe) when a feed is partially subscribed (user opted out of a notebook)', () => {
    const onImport = vi.fn();
    const partial = makeFeed({
      notebooks: [
        {
          packageId: 'crossfit-games',
          slug: 'crossfit-games',
          chunkId: 'notebook.crossfit-games',
          label: 'CrossFit Games',
          sourceLabel: 'CrossFit',
          description: '',
          categories: ['workouts'],
          itemCount: 100,
          installed: false,
          subscribed: false,
          href: '/notebook/crossfit-games',
        },
        {
          packageId: 'crossfit-girls',
          slug: 'crossfit-girls',
          chunkId: 'notebook.crossfit-girls',
          label: 'CrossFit Girls',
          sourceLabel: 'CrossFit',
          description: '',
          categories: ['workouts'],
          itemCount: 26,
          installed: false,
          subscribed: true,
          href: '/notebook/crossfit-girls',
        },
      ],
      subscribed: true,
    });

    render(
      <MemoryRouter>
        <FeedCard feed={partial} onImport={onImport} />
      </MemoryRouter>,
    );

    const syncBtn = screen.getByRole('button', { name: /^Sync$/i });
    expect(syncBtn).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Subscribe$/i })).toBeNull();
  });
});

describe('WW-352 — FeedDetailPage notebook link accessible names stay concise', () => {
  it('uses notebook.label as link accessible name without feed boilerplate pollution', async () => {
    render(
      <MemoryRouter initialEntries={['/feed/sport-crossfit']}>
        <FeedDetailPage
          feedSlug="sport-crossfit"
          deps={{
            probeFeedManifest: async () => ({
              url: 'https://example.test/sport-crossfit/',
              name: 'Sport CrossFit',
              description: 'wod-wiki-sport-crossfit — a Wod.Wiki community seed source boilerplate README.',
              version: 1,
              schema: 1,
              builtAt: '2026-12-27T00:00:00Z',
              notebooks: [
                {
                  notebookId: 'notebook.crossfit-games-2007',
                  label: 'Crossfit Games 2007',
                  category: 'crossfit-games-2007',
                  indexPath: 'indexes/notebooks/notebook.crossfit-games-2007.json',
                  count: 4,
                  version: 1,
                  commit: 'abc123',
                  builtAt: '2026-12-27T00:00:00Z',
                  sha256: 'deadbeef',
                  bytes: 7003,
                },
              ],
              notebookCount: 1,
              itemCount: 4,
              indexBytes: 7003,
              chunkBytes: 0,
              hasOfflineChunks: false,
              manifest: {
                name: 'Sport CrossFit',
                description: 'wod-wiki-sport-crossfit — a Wod.Wiki community seed source boilerplate README.',
                readmePath: 'README.md',
                schema: 1,
                version: 1,
                versionLabel: 'v1',
                commit: 'abc123',
                dirty: false,
                builtAt: '2026-12-27T00:00:00Z',
                chunks: [],
                notebooks: [
                  {
                    notebookId: 'notebook.crossfit-games-2007',
                    label: 'Crossfit Games 2007',
                    category: 'crossfit-games-2007',
                    indexPath: 'indexes/notebooks/notebook.crossfit-games-2007.json',
                    count: 4,
                    version: 1,
                    commit: 'abc123',
                    builtAt: '2026-12-27T00:00:00Z',
                    sha256: 'deadbeef',
                    bytes: 7003,
                  },
                ],
              },
            }),
            fetchFeedReadme: async () => null,
          }}
        />
      </MemoryRouter>,
    );

    const link = await screen.findByRole('link', { name: 'Crossfit Games 2007' });
    expect(link.getAttribute('aria-label')).toBe('Crossfit Games 2007');
  });
});

describe('WW-354 — Cast diagnostics modal buttons meet 44px mobile touch target', () => {
  it('applies max-lg:min-h-11 to Copy diagnostics and Close buttons', async () => {
    render(<CastButtonRpc />);
    fireEvent.click(screen.getByRole('button', { name: 'Cast to TV (unavailable)' }));

    await waitFor(() => {
      const copyBtn = screen.getByRole('button', { name: /Copy diagnostics/i });
      const closeBtn = screen.getByRole('button', { name: /^Close$/i });
      expect(copyBtn.className).toContain('max-lg:min-h-11');
      expect(closeBtn.className).toContain('max-lg:min-h-11');
    });
  });
});
