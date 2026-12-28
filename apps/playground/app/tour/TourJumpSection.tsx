/**
 * TourJumpSection.tsx — Section 01 ("Start & Community Feeds") on the home page.
 *
 * Thin view over `deriveHomeFeedCatalog` and `createTodayJournalEntry`:
 * renders a compact split action strip (Journal CTA + Notebooks exit),
 * a unified fuzzy search bar with an All feeds link, and a static responsive
 * CSS grid of community `FeedCard`s (capped at 6 cards initially with an
 * inline "Show all feeds" reveal — zero animated marquees).
 */
import { memo, useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  ArrowRight,
  Library,
  CalendarPlus,
  Search,
  X,
} from 'lucide-react'
import { telemetry, HOME_EVENTS } from '@/services/telemetry'
import { journalNotes } from '../services/journalNotes'
import { ROUTE_PATTERNS } from '../lib/routes'
import { listNotebooks, listFeedSources } from '@/services/feed/feedSources'
import {
  getSubscribedNotebooks,
  isNotebookSubscribed,
  setNotebookSubscribed,
  setFeedSubscribed,
  subscribeFeedSubscriptions,
} from '@/services/feed/feedSubscriptions'
import { syncFeedSource, readFeedCoverage } from '@/services/feed/feedSync'
import { feedProgressLabel } from '@/services/feed/feedProgress'
import { subscribeSeedInvalidations } from '@/services/content/seedContent'
import { storageService, type IndexedNotebookStats } from '@/services/storage'
import { TEST_IDS } from '@/lib/testIds'
import { TaglineHeader } from './TaglineHeader'
import { FeedCard } from '../views/notebook-gallery/FeedCard'
import { deriveHomeFeedCatalog } from './homeFeedCatalogModel'
import { createTodayJournalEntry } from './createTodayJournalAction'

const defaultReadNotebookCatalogStats = (chunkIds?: readonly string[]) =>
  storageService.getNotebookCatalogStats(chunkIds)

/** Test seams — production defaults use the real feed subscription/sync services. */
export interface TourJumpSectionFeedDeps {
  isNotebookSubscribed: typeof isNotebookSubscribed
  setNotebookSubscribed: typeof setNotebookSubscribed
  setFeedSubscribed: typeof setFeedSubscribed
  subscribeFeedSubscriptions: typeof subscribeFeedSubscriptions
  syncFeedSource: typeof syncFeedSource
  readFeedCoverage: typeof readFeedCoverage
  readNotebookCatalogStats?: (chunkIds?: readonly string[]) => Promise<Map<string, IndexedNotebookStats>>
}

export const TourJumpSection = memo(function TourJumpSection({
  feedDeps,
  index = '01',
}: {
  feedDeps?: Partial<TourJumpSectionFeedDeps>
  index?: string
} = {}) {
  const deps = useMemo<TourJumpSectionFeedDeps>(() => ({
    isNotebookSubscribed,
    setNotebookSubscribed,
    setFeedSubscribed,
    subscribeFeedSubscriptions,
    syncFeedSource,
    readFeedCoverage,
    readNotebookCatalogStats: defaultReadNotebookCatalogStats,
    ...feedDeps,
  }), [feedDeps])

  const navigate = useNavigate()
  const [search, setSearch] = useState('')
  const [showAll, setShowAll] = useState(false)
  const [importingFeedId, setImportingFeedId] = useState<string | null>(null)
  const [statuses, setStatuses] = useState<Record<string, { text: string; tone: 'muted' | 'error' }>>({})
  const [subTick, setSubTick] = useState(0)
  const [seedTick, setSeedTick] = useState(0)
  const [notebookStats, setNotebookStats] = useState<ReadonlyMap<string, IndexedNotebookStats> | null>(null)

  useEffect(() => {
    return deps.subscribeFeedSubscriptions(() => setSubTick((t) => t + 1))
  }, [deps])

  useEffect(() => {
    return subscribeSeedInvalidations(() => setSeedTick((t) => t + 1))
  }, [])

  const anyBusy = importingFeedId !== null
  const notebooks = useMemo(() => listNotebooks(), [])
  const feedSources = useMemo(() => listFeedSources(), [])
  const notebookChunkIds = useMemo(() => notebooks.map((nb) => nb.chunkId), [notebooks])

  useEffect(() => {
    let cancelled = false
    const readStats = deps.readNotebookCatalogStats ?? defaultReadNotebookCatalogStats
    readStats(notebookChunkIds)
      .then((stats) => {
        if (!cancelled) setNotebookStats(stats)
      })
      .catch(() => {
        // Keep last good snapshot if IndexedDB is temporarily unavailable.
      })
    return () => {
      cancelled = true
    }
  }, [deps, notebookChunkIds, subTick, seedTick, anyBusy])

  const {
    matchedFeeds,
    visibleFeeds,
    hiddenCount,
    hasFilters,
  } = useMemo(
    () =>
      deriveHomeFeedCatalog({
        notebooks,
        files: null,
        notebookStats,
        feedSources,
        isNotebookSubscribed: (feedId, chunkId) => deps.isNotebookSubscribed(feedId, chunkId),
        search,
        showAll,
      }),
    [notebooks, notebookStats, feedSources, subTick, deps, search, showAll],
  )

  const handleLibrary = useCallback(() => {
    telemetry.record(HOME_EVENTS.libraryOpened)
  }, [])

  // Library card stays disabled until a feed actually has content (a synced
  // checkpoint). Re-check after every import round and subscription change;
  // default enabled so first paint never flickers disabled.
  const [libraryHasContent, setLibraryHasContent] = useState(true)
  useEffect(() => {
    let cancelled = false
    const check = () => {
      deps.readFeedCoverage()
        .then((coverage) => {
          if (!cancelled) setLibraryHasContent(coverage.libraryImported)
        })
        .catch(() => {
          /* storage unavailable — leave the card enabled */
        })
    }
    check()
    const unsubscribe = deps.subscribeFeedSubscriptions(check)
    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [anyBusy, deps])

  /** Import = subscribe the FEED: every notebook it publishes, one checkpoint. */
  const handleImport = useCallback(async (feedId: string) => {
    if (importingFeedId) return
    setImportingFeedId(feedId)
    const setStatus = (status: { text: string; tone: 'muted' | 'error' }) =>
      setStatuses((prev) => ({ ...prev, [feedId]: status }))
    setStatus({ text: 'Checking the feed…', tone: 'muted' })
    try {
      const outcome = await deps.syncFeedSource(feedId, {
        onProgress: (e) => setStatus({ text: feedProgressLabel(e), tone: 'muted' }),
      })
      if (outcome === 'imported' || outcome === 'current') {
        // WW-345: Preserve explicit per-notebook opt-outs if the user already
        // customized which notebooks in this feed are subscribed.
        const hasCustomSubset = getSubscribedNotebooks(feedId) !== null
        const persisted = hasCustomSubset ? true : deps.setFeedSubscribed(feedId, true)
        setStatus({
          text: !persisted
            ? 'Subscribed for this session only — browser storage is unavailable.'
            : outcome === 'imported'
              ? 'Imported — this feed is available offline.'
              : 'Already up to date.',
          tone: 'muted',
        })
      } else {
        setStatus({
          text: outcome === 'server-stale'
            ? 'Published version is older than stored copy.'
            : outcome === 'busy'
              ? 'Another tab is syncing. Try again shortly.'
              : 'Sync failed. Check connection and try again.',
          tone: 'error',
        })
      }
    } catch (err) {
      setStatus({ text: err instanceof Error ? err.message : String(err), tone: 'error' })
    } finally {
      setImportingFeedId(null)
    }
  }, [importingFeedId, deps])

  const handleToggleNotebook = useCallback(async (feedId: string, chunkId: string, sub: boolean, allIds?: readonly string[]) => {
    deps.setNotebookSubscribed(feedId, chunkId, sub, allIds)
    if (sub) {
      void deps.syncFeedSource(feedId, { force: false })
    }
  }, [deps])

  const handleNewNote = useCallback(async () => {
    const result = await createTodayJournalEntry({
      createNote: (input) => journalNotes.create(input),
      onCreated: () => telemetry.record(HOME_EVENTS.noteCreated),
    })
    void navigate(result.to)
  }, [navigate])

  return (
    <section
      id="tour-section-community-feeds"
      data-testid={TEST_IDS.tour.JUMP_SECTION}
      className="flex flex-col border-y border-border bg-muted/20 pb-12 xl:pb-16"
      aria-label="Start and community feeds"
    >
      <TaglineHeader
        index={index}
        before="Start & "
        accentText="Community Feeds"
        after=""
        accent=""
        blurb="Create today's journal note or subscribe to curated Markdown feeds — one subscribe brings every notebook in a feed offline."
      />

      <div className="mx-auto w-full max-w-7xl px-5 lg:px-10 2xl:px-16">
        {/* Workspace exits: primary journal CTA + secondary notebooks exit */}
        <div data-testid={TEST_IDS.tour.JUMP_GRID}>
          <div className="grid grid-cols-1 divide-y divide-border overflow-hidden rounded-xl border border-border bg-card sm:grid-cols-2 sm:divide-x sm:divide-y-0">
            <button
              type="button"
              onClick={() => {
                void handleNewNote()
              }}
              data-testid={TEST_IDS.tour.JUMP_NEW_NOTE}
              className="group flex min-h-11 items-center justify-between gap-3 px-4 py-3 text-left transition-colors cursor-pointer hover:bg-muted/40 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                  <CalendarPlus className="size-4" aria-hidden />
                </span>
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold text-foreground">
                    Start today&apos;s journal
                  </div>
                  <div className="truncate text-xs text-muted-foreground">
                    Create today&apos;s dated Markdown note
                  </div>
                </div>
              </div>
              <ArrowRight className="size-4 shrink-0 text-primary transition-transform group-hover:translate-x-0.5" aria-hidden />
            </button>

            {libraryHasContent ? (
              <Link
                to={ROUTE_PATTERNS.notebooks}
                onClick={handleLibrary}
                data-testid={TEST_IDS.tour.JUMP_LIBRARY}
                className="group flex min-h-11 items-center justify-between gap-3 px-4 py-3 text-left no-underline transition-colors hover:bg-muted/40 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border bg-muted/50 text-foreground">
                    <Library className="size-4" aria-hidden />
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-foreground">
                      Browse Notebooks
                    </div>
                    <div className="truncate text-xs text-muted-foreground">
                      Explore synced collections offline
                    </div>
                  </div>
                </div>
                <ArrowRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" aria-hidden />
              </Link>
            ) : (
              <div
                data-testid={TEST_IDS.tour.JUMP_LIBRARY}
                aria-disabled="true"
                className="flex min-h-11 items-center justify-between gap-3 px-4 py-3 text-left cursor-not-allowed opacity-60"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border bg-muted/50 text-foreground">
                    <Library className="size-4" aria-hidden />
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-foreground">
                      Browse Notebooks
                    </div>
                    <div className="truncate text-xs text-muted-foreground">
                      Subscribe to a feed below to unlock
                    </div>
                  </div>
                </div>
                <span className="shrink-0 rounded-full border border-border bg-muted/50 px-2 py-0.5 font-mono text-xs text-muted-foreground tabular-nums">
                  0 feeds synchronized
                </span>
              </div>
            )}
          </div>

          {/* Unified fuzzy search strip + quiet All feeds link */}
          <div className="mt-3 flex items-center gap-2 rounded-xl border border-border bg-card px-3 transition-colors focus-within:border-primary">
            <label className="relative flex min-w-0 flex-1 items-center gap-2.5">
              <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search feeds, sports, or notebooks…"
                aria-label="Search feeds"
                data-testid={TEST_IDS.tour.JUMP_SEARCH_INPUT}
                className="h-11 lg:h-10 w-full min-w-0 bg-transparent pr-8 text-base lg:text-sm text-foreground placeholder:text-field-placeholder outline-none"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="Clear search"
                  className="absolute right-0 top-1/2 -translate-y-1/2 inline-flex size-9 items-center justify-center text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  <X className="size-4" />
                </button>
              )}
            </label>

            <Link
              to={ROUTE_PATTERNS.feeds}
              data-testid={TEST_IDS.tour.JUMP_ALL_FEEDS}
              className="shrink-0 inline-flex min-h-9 items-center gap-1 border-l border-border pl-3 text-xs font-semibold text-muted-foreground no-underline transition-colors hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <span>All feeds</span>
              <ArrowRight className="size-3.5" aria-hidden />
            </Link>
          </div>
        </div>

        {/* Static responsive CSS grid of community feed cards */}
        <div data-testid={TEST_IDS.tour.JUMP_ROWS} className="mt-5">
          {visibleFeeds.length > 0 ? (
            <>
              <div
                data-testid={TEST_IDS.tour.JUMP_FEED_GRID}
                className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3"
              >
                {visibleFeeds.map(({ feed }) => (
                  <FeedCard
                    key={feed.feedId ?? feed.slug}
                    feed={feed}
                    testId={`feed-card-${feed.feedId ?? feed.slug}`}
                    onImport={handleImport}
                    importing={!!feed.feedId && importingFeedId === feed.feedId}
                    busy={anyBusy}
                    status={feed.feedId ? statuses[feed.feedId] : undefined}
                    onToggleNotebookSubscription={handleToggleNotebook}
                  />
                ))}
              </div>

              {hiddenCount > 0 && (
                <div className="mt-6 flex justify-center">
                  <button
                    type="button"
                    data-testid={TEST_IDS.tour.JUMP_SHOW_ALL}
                    onClick={() => setShowAll(true)}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-border bg-card px-5 text-xs font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                  >
                    <span>Show all {matchedFeeds.length} feeds</span>
                    <ArrowRight className="size-3.5" aria-hidden />
                  </button>
                </div>
              )}
            </>
          ) : (
            <div
              data-testid={TEST_IDS.tour.JUMP_EMPTY}
              className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border p-10 text-center"
            >
              <p className="text-sm font-bold text-muted-foreground">No feeds match your search.</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Try a different term or clear your search.
              </p>
              {hasFilters && (
                <button
                  type="button"
                  data-testid={TEST_IDS.tour.JUMP_CLEAR_FILTERS}
                  onClick={() => setSearch('')}
                  className="mt-3 inline-flex min-h-11 lg:min-h-9 items-center justify-center rounded-lg border border-border bg-card px-4 text-xs font-semibold text-foreground transition-colors hover:border-primary/50 hover:text-primary cursor-pointer"
                >
                  Clear search
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  )
})
