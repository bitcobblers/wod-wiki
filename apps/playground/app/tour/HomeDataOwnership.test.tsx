/**
 * HomeDataOwnership / HomeCommunityFeeds — the local-first home sections.
 * Focused behavior checks: exactly three honest mode cards with the active
 * badge on the real mode, and the feed subscribe gate (manual sync
 * subscribes only after a successful commit; explicit unsubscribe stays off).
 */
import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

import { HomeCommunityFeeds, HomeDataOwnership } from './HomeDataOwnership'
import { isFeedSubscribed, resetFeedSubscriptionsForTest, setFeedSubscribed } from '@/services/feed/feedSubscriptions'
import type { FeedSyncOutcome } from '@/services/feed/feedSync'

// Test seam: the feed sync outcome is pinned per test via HomeCommunityFeeds'
// `deps.syncFeedSourceFn`; storage config is pinned via HomeDataOwnership's
// `deps.dataSettingsOverride`/`storageBackendOverride`.
let nextOutcome: FeedSyncOutcome = 'imported'
const syncFeedSourceFn = mock(async (_id: string) => nextOutcome)

const BROWSER_DATA_DEPS = {
  dataSettingsOverride: { state: 'indexed-db' },
  storageBackendOverride: 'indexed-db',
} as const

function renderDataOwnership() {
  return render(
    <MemoryRouter>
      <HomeDataOwnership deps={BROWSER_DATA_DEPS} />
    </MemoryRouter>,
  )
}

function renderFeeds() {
  return render(
    <MemoryRouter>
      <HomeCommunityFeeds deps={{ syncFeedSourceFn }} />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  localStorage.clear()
  // feedSubscriptions caches its map — drop the cache with the storage.
  resetFeedSubscriptionsForTest()
  nextOutcome = 'imported'
  syncFeedSourceFn.mockClear()
})

afterEach(() => {
  cleanup()
  mock.restore()
})

describe('HomeDataOwnership', () => {
  it('renders exactly three mode cards and badges the active browser mode', () => {
    renderDataOwnership()
    const modes = screen.getByTestId('home-data-ownership')
    expect(modes.children).toHaveLength(3)
    expect(screen.getByTestId('home-mode-browser').textContent).toContain('Active')
    expect(screen.getByTestId('home-mode-turso').textContent).not.toContain('Active')
    expect(screen.getByTestId('home-mode-api').textContent).not.toContain('Active')
    // No latency superlatives, no coming-soon choices.
    expect(modes.textContent).not.toContain('zero latency')
    expect(modes.textContent).not.toContain('Coming soon')
    // Configure link points at /settings/database.
    const configure = screen.getByText('Configure data →') as HTMLAnchorElement
    expect(configure.getAttribute('href')).toBe('/settings/database')
  })
})

describe('HomeCommunityFeeds', () => {
  it('shows the two demo feeds with demo labels and real repository links', () => {
    renderFeeds()
    const feeds = screen.getByTestId('home-community-feeds')
    expect(feeds.children).toHaveLength(2)
    expect(screen.getByTestId('home-feed-sport-crossfit').textContent).toContain('Demo')
    expect(screen.getByTestId('home-feed-sport-hyrox').textContent).toContain('Demo')
    // Each demo feed links to the repo that publishes it (split corpus).
    const crossfitRepo = screen.getByTestId('home-feed-sport-crossfit').textContent as string
    const hyroxRepo = screen.getByTestId('home-feed-sport-hyrox').textContent as string
    expect(crossfitRepo).toContain('https://github.com/bitcobblers/wod-wiki-sport-crossfit')
    expect(hyroxRepo).toContain('https://github.com/bitcobblers/wod-wiki-sport-hyrox')
    const repos = screen.getAllByText('https://github.com/bitcobblers/wod-wiki-sport-crossfit') as HTMLAnchorElement[]
    expect(repos[0].getAttribute('href')).toBe('https://github.com/bitcobblers/wod-wiki-sport-crossfit')
    expect(screen.getAllByText(/bun run generate:seed/).length).toBeGreaterThan(0)
  })

  it('subscribes only after a successful sync commit', async () => {
    renderFeeds()
    fireEvent.click(screen.getByTestId('home-feed-sync-sport-hyrox'))
    await waitFor(() => {
      expect(screen.getByTestId('home-feed-status-sport-hyrox').textContent).toContain('Synced')
    })
    expect(isFeedSubscribed('sport-hyrox')).toBe(true)
    expect(screen.getByTestId('home-feed-subscribe-sport-hyrox').textContent).toBe('Unsubscribe')
  })

  it('does not subscribe when the sync fails', async () => {
    nextOutcome = 'error'
    renderFeeds()
    fireEvent.click(screen.getByTestId('home-feed-sync-sport-hyrox'))
    await waitFor(() => {
      expect(screen.getByTestId('home-feed-status-sport-hyrox').textContent).toContain('Sync failed')
    })
    expect(isFeedSubscribed('sport-hyrox')).toBe(false)
    expect(screen.getByTestId('home-feed-subscribe-sport-hyrox').textContent).toBe('Subscribe')
  })

  it('unsubscribe is explicit and persistent — nothing re-subscribes automatically', async () => {
    renderFeeds()
    fireEvent.click(screen.getByTestId('home-feed-sync-sport-hyrox'))
    await waitFor(() => expect(isFeedSubscribed('sport-hyrox')).toBe(true))

    fireEvent.click(screen.getByTestId('home-feed-subscribe-sport-hyrox'))
    expect(isFeedSubscribed('sport-hyrox')).toBe(false)
    expect(screen.getByTestId('home-feed-subscribe-sport-hyrox').textContent).toBe('Subscribe')

    // Re-render (fresh mount) — the flag stays off with no sync involved.
    cleanup()
    renderFeeds()
    expect(isFeedSubscribed('sport-hyrox')).toBe(false)
    expect(screen.getByTestId('home-feed-subscribe-sport-hyrox').textContent).toBe('Subscribe')
  })

  it('core is always subscribed and cannot be unsubscribed', () => {
    renderFeeds()
    expect(isFeedSubscribed('core')).toBe(true)
    // The core seed has no feed card; the invariant lives in feedSubscriptions.
    setFeedSubscribed('core', false)
    expect(isFeedSubscribed('core')).toBe(true)
  })
})
