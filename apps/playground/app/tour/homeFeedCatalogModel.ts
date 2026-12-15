/**
 * homeFeedCatalogModel.ts — pure headless derivation for the home page's
 * Community Feeds grid: builds feed summaries, computes per-feed subscription
 * coverage, filters, sorts, and applies the optional initial card cap.
 */

import type { FeedSource, NotebookDef } from '@/services/feed/feedSources'
import {
  buildFeedCatalog,
  filterFeeds,
  sortFeeds,
  type FeedSummary,
  type IndexedNotebookStats,
  type NotebookSort,
} from '../views/notebook-gallery/notebookGalleryModel'

export type FeedSubscriptionCoverage = 'subscribed' | 'partial' | 'unsubscribed'

export interface HomeFeedEntry {
  readonly feed: FeedSummary
  readonly coverage: FeedSubscriptionCoverage
  readonly subscribedCount: number
  readonly totalCount: number
}

export interface HomeFeedCatalogInput {
  readonly notebooks: readonly NotebookDef[]
  readonly files: Record<string, string> | null
  readonly notebookStats?: ReadonlyMap<string, IndexedNotebookStats> | null
  readonly feedSources: readonly FeedSource[]
  readonly isNotebookSubscribed?: (feedId: string, chunkId: string) => boolean
  readonly search?: string
  readonly selectedFeedId?: string
  readonly subscribedOnly?: boolean
  readonly sort?: NotebookSort
  /** Initial visible card cap when unfiltered and not expanded. Default: 6. */
  readonly initialLimit?: number
  readonly showAll?: boolean
}

export interface HomeFeedCatalogResult {
  readonly catalog: readonly HomeFeedEntry[]
  readonly matchedFeeds: readonly HomeFeedEntry[]
  readonly visibleFeeds: readonly HomeFeedEntry[]
  readonly hiddenCount: number
  readonly hasFilters: boolean
  readonly hasAdvancedFilters: boolean
}

const DEFAULT_INITIAL_LIMIT = 6

function toEntry(feed: FeedSummary): HomeFeedEntry {
  const totalCount = feed.notebooks.length
  const subscribedCount = feed.notebooks.filter((notebook) => Boolean(notebook.subscribed)).length
  const coverage: FeedSubscriptionCoverage =
    totalCount > 0 && subscribedCount === totalCount
      ? 'subscribed'
      : subscribedCount > 0
        ? 'partial'
        : 'unsubscribed'

  return {
    feed,
    coverage,
    subscribedCount,
    totalCount,
  }
}

export function deriveHomeFeedCatalog(input: HomeFeedCatalogInput): HomeFeedCatalogResult {
  const sort = input.sort ?? 'updated'
  const search = input.search ?? ''
  const selectedFeedId = input.selectedFeedId
  const subscribedOnly = Boolean(input.subscribedOnly)
  const initialLimit = input.initialLimit ?? DEFAULT_INITIAL_LIMIT

  const rawCatalog = buildFeedCatalog(
    input.notebooks,
    input.files,
    input.feedSources,
    input.isNotebookSubscribed,
    undefined,
    input.notebookStats,
  )
  const entryBySlug = new Map<string, HomeFeedEntry>()
  const catalog = rawCatalog.map((feed) => {
    const entry = toEntry(feed)
    entryBySlug.set(feed.slug, entry)
    return entry
  })

  const filtered = filterFeeds(rawCatalog, {
    text: search,
    feedId: selectedFeedId,
    subscribedOnly,
  })
  const sorted = sortFeeds(filtered, sort)
  const matchedFeeds = sorted.map((feed) => entryBySlug.get(feed.slug) ?? toEntry(feed))

  const hasFilters = Boolean(search.trim() || selectedFeedId || subscribedOnly)
  const hasAdvancedFilters = Boolean(selectedFeedId || subscribedOnly || sort !== 'updated')

  const shouldCap = !input.showAll && !hasFilters && initialLimit > 0 && Number.isFinite(initialLimit)
  const visibleFeeds = shouldCap ? matchedFeeds.slice(0, initialLimit) : matchedFeeds
  const hiddenCount = Math.max(0, matchedFeeds.length - visibleFeeds.length)

  return {
    catalog,
    matchedFeeds,
    visibleFeeds,
    hiddenCount,
    hasFilters,
    hasAdvancedFilters,
  }
}
