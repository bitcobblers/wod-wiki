import { describe, expect, it } from 'bun:test'
import type { FeedSource, NotebookDef } from '@/services/feed/feedSources'
import { deriveHomeFeedCatalog } from './homeFeedCatalogModel'

const SOURCES: FeedSource[] = [
  { id: 'alpha', label: 'Alpha Fitness', url: 'https://example.com/alpha/', description: 'Daily barbell sessions.', tier: 'community' },
  { id: 'beta', label: 'Beta Running', url: 'https://example.com/beta/', description: 'Track and tempo intervals.', tier: 'community' },
  { id: 'gamma', label: 'Gamma Swim', url: 'https://example.com/gamma/', description: 'Pool sets for masters.', tier: 'community' },
  { id: 'delta', label: 'Delta Strength', url: 'https://example.com/delta/', description: 'Powerlifting blocks.', tier: 'community' },
  { id: 'epsilon', label: 'Epsilon Mobility', url: 'https://example.com/epsilon/', description: 'Recovery and mobility.', tier: 'community' },
  { id: 'zeta', label: 'Zeta Conditioning', url: 'https://example.com/zeta/', description: 'Metcon engines.', tier: 'community' },
  { id: 'eta', label: 'Eta Gymnastics', url: 'https://example.com/eta/', description: 'Bodyweight skills.', tier: 'community' },
]

const NOTEBOOKS: NotebookDef[] = [
  { id: 'nb-a1', feedId: 'alpha', chunkId: 'notebook.alpha-1', label: 'Alpha One', category: 'workouts', description: 'Heavy squats' },
  { id: 'nb-a2', feedId: 'alpha', chunkId: 'notebook.alpha-2', label: 'Alpha Two', category: 'workouts', description: 'Olympic lifts' },
  { id: 'nb-b1', feedId: 'beta', chunkId: 'notebook.beta-1', label: 'Beta Track', category: 'workouts', description: '400m repeats' },
  { id: 'nb-g1', feedId: 'gamma', chunkId: 'notebook.gamma-1', label: 'Gamma Pool', category: 'workouts', description: 'Masters drills' },
  { id: 'nb-d1', feedId: 'delta', chunkId: 'notebook.delta-1', label: 'Delta Press', category: 'workouts', description: 'Bench cycle' },
  { id: 'nb-e1', feedId: 'epsilon', chunkId: 'notebook.epsilon-1', label: 'Epsilon Stretch', category: 'workouts', description: 'Hip openers' },
  { id: 'nb-z1', feedId: 'zeta', chunkId: 'notebook.zeta-1', label: 'Zeta Engine', category: 'workouts', description: 'Rowing erg' },
  { id: 'nb-et1', feedId: 'eta', chunkId: 'notebook.eta-1', label: 'Eta Rings', category: 'workouts', description: 'Muscle ups' },
]

describe('homeFeedCatalogModel', () => {
  it('computes subscribed, partial, and unsubscribed coverage per feed', () => {
    const subscribed = new Set(['alpha#notebook.alpha-1', 'beta#notebook.beta-1'])
    const result = deriveHomeFeedCatalog({
      notebooks: NOTEBOOKS,
      files: null,
      feedSources: SOURCES,
      isNotebookSubscribed: (feedId, chunkId) => subscribed.has(`${feedId}#${chunkId}`),
      showAll: true,
    })

    const byId = new Map(result.catalog.map((entry) => [entry.feed.feedId, entry]))
    expect(byId.get('alpha')?.coverage).toBe('partial')
    expect(byId.get('alpha')?.subscribedCount).toBe(1)
    expect(byId.get('alpha')?.totalCount).toBe(2)

    expect(byId.get('beta')?.coverage).toBe('subscribed')
    expect(byId.get('gamma')?.coverage).toBe('unsubscribed')
  })

  it('caps visible feeds to initialLimit when unfiltered and reveals all when expanded or filtered', () => {
    const capped = deriveHomeFeedCatalog({
      notebooks: NOTEBOOKS,
      files: null,
      feedSources: SOURCES,
      initialLimit: 6,
      showAll: false,
    })
    expect(capped.matchedFeeds).toHaveLength(7)
    expect(capped.visibleFeeds).toHaveLength(6)
    expect(capped.hiddenCount).toBe(1)
    expect(capped.hasFilters).toBe(false)

    const expanded = deriveHomeFeedCatalog({
      notebooks: NOTEBOOKS,
      files: null,
      feedSources: SOURCES,
      initialLimit: 6,
      showAll: true,
    })
    expect(expanded.visibleFeeds).toHaveLength(7)
    expect(expanded.hiddenCount).toBe(0)

    const searched = deriveHomeFeedCatalog({
      notebooks: NOTEBOOKS,
      files: null,
      feedSources: SOURCES,
      search: 'muscle ups',
      initialLimit: 6,
      showAll: false,
    })
    expect(searched.hasFilters).toBe(true)
    expect(searched.visibleFeeds.map((e) => e.feed.feedId)).toEqual(['eta'])
    expect(searched.hiddenCount).toBe(0)
  })

  it('filters by subscribedOnly and selectedFeedId and sorts deterministically', () => {
    const subscribed = new Set(['gamma#notebook.gamma-1', 'alpha#notebook.alpha-1'])
    const subOnly = deriveHomeFeedCatalog({
      notebooks: NOTEBOOKS,
      files: null,
      feedSources: SOURCES,
      isNotebookSubscribed: (feedId, chunkId) => subscribed.has(`${feedId}#${chunkId}`),
      subscribedOnly: true,
      sort: 'name',
    })
    expect(subOnly.visibleFeeds.map((e) => e.feed.feedId)).toEqual(['alpha', 'gamma'])
    expect(subOnly.hasAdvancedFilters).toBe(true)

    const bySource = deriveHomeFeedCatalog({
      notebooks: NOTEBOOKS,
      files: null,
      feedSources: SOURCES,
      selectedFeedId: 'beta',
    })
    expect(bySource.visibleFeeds.map((e) => e.feed.feedId)).toEqual(['beta'])
  })

  it('hydrates feed item counts, installed status, and latestDate from indexed notebookStats when files is null', () => {
    const result = deriveHomeFeedCatalog({
      notebooks: NOTEBOOKS,
      files: null,
      notebookStats: new Map([
        ['beta-1', {
          slug: 'beta-1',
          name: 'Beta Track',
          itemCount: 12,
          installed: true,
          latestDate: '2026-10-09',
          categories: ['running'],
        }],
      ]),
      feedSources: SOURCES,
      showAll: true,
    })

    const beta = result.catalog.find((entry) => entry.feed.feedId === 'beta')!
    expect(beta.feed.installed).toBe(true)
    expect(beta.feed.itemCount).toBe(12)
    expect(beta.feed.latestDate).toBe('2026-10-09')
    // Dated installed feed sorts first under default 'updated' sort.
    expect(result.visibleFeeds[0]!.feed.feedId).toBe('beta')
  })
})
