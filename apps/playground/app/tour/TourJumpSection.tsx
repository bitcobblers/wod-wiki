/**
 * TourJumpSection.tsx — Section 01 ("Start & Community Feeds") on the home page.
 *
 * Thin view over `deriveHomeFeedCatalog` and `createTodayJournalEntry`:
 * renders the single primary journal CTA, secondary Notebooks/Feeds links,
 * compact search + collapsed Filters disclosure, and a static responsive CSS
 * grid of community `FeedCard`s (capped at 6 cards initially with an inline
 * "Show all feeds" reveal — zero animated marquees).
 */
import { memo, useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  ArrowRight,
  Library,
  CalendarPlus,
  Search,
  X,
  ChevronDown,
  type LucideIcon,
} from 'lucide-react'
import { telemetry, HOME_EVENTS } from '@/services/telemetry'
import { journalNotes } from '../services/journalNotes'
import { ROUTE_PATTERNS } from '../lib/routes'
import { listNotebooks, listFeedSources } from '@/services/feed/feedSources'
import {
  isNotebookSubscribed,
  setNotebookSubscribed,
  setFeedSubscribed,
  subscribeFeedSubscriptions,
} from '@/services/feed/feedSubscriptions'
import { syncFeedSource, readFeedCoverage } from '@/services/feed/feedSync'
import { feedProgressLabel } from '@/services/feed/feedProgress'
import { subscribeSeedInvalidations } from '@/services/content/seedContent'
import { storageService, type IndexedNotebookStats } from '@/services/storage'
import { cn } from '@/lib/utils'
import { TEST_IDS } from '@/lib/testIds'
import { TaglineHeader } from './TaglineHeader'
import { FeedCard } from '../views/notebook-gallery/FeedCard'
import type { NotebookSort } from '../views/notebook-gallery/notebookGalleryModel'
import { deriveHomeFeedCatalog } from './homeFeedCatalogModel'
import { createTodayJournalEntry } from './createTodayJournalAction'

const SORT_OPTIONS: { value: NotebookSort; label: string }[] = [
  { value: 'updated', label: 'Updated' },
  { value: 'name', label: 'Name' },
  { value: 'size', label: 'Size' },
]

const EXIT_CARD_BASE =
  'group flex flex-col justify-between rounded-xl border border-border bg-card p-5 text-left transition-colors hover:border-primary/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary'

function BoxFace(props: {
  icon: LucideIcon
  title: string
  description: string
  action: string
  primary?: boolean
  /** Replaces the action row — used by disabled cards to say why. */
  note?: string
}) {
  const Icon = props.icon
  return (
    <>
      <div>
        <span
          className={cn(
            'flex size-10 items-center justify-center rounded-lg',
            props.primary
              ? 'bg-primary text-primary-foreground'
              : 'border border-border bg-muted/50 text-foreground',
          )}
        >
          <Icon className="size-5" aria-hidden />
        </span>
        <h3 className="mt-4 text-base font-semibold text-foreground">{props.title}</h3>
        <p className="mt-1.5 text-sm leading-6 text-muted-foreground">{props.description}</p>
      </div>
      {props.note ? (
        <span className="mt-4 text-xs font-medium text-muted-foreground">{props.note}</span>
      ) : (
        <span className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-foreground">
          <span>{props.action}</span>
          <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
        </span>
      )}
    </>
  )
}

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
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [sort, setSort] = useState<NotebookSort>('updated')
  const [showAll, setShowAll] = useState(false)
  const [importingFeedId, setImportingFeedId] = useState<string | null>(null)
  const [statuses, setStatuses] = useState<Record<string, { text: string; tone: 'muted' | 'error' }>>({})
  const [subscribedOnly, setSubscribedOnly] = useState(false)
  const [selectedFeedId, setSelectedFeedId] = useState<string | undefined>()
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
    hasAdvancedFilters,
  } = useMemo(
    () =>
      deriveHomeFeedCatalog({
        notebooks,
        files: null,
        notebookStats,
        feedSources,
        isNotebookSubscribed: (feedId, chunkId) => deps.isNotebookSubscribed(feedId, chunkId),
        search,
        selectedFeedId,
        subscribedOnly,
        sort,
        showAll,
      }),
    [notebooks, notebookStats, feedSources, subTick, deps, search, selectedFeedId, subscribedOnly, sort, showAll],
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
        const persisted = deps.setFeedSubscribed(feedId, true)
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
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => {
                void handleNewNote()
              }}
              data-testid={TEST_IDS.tour.JUMP_NEW_NOTE}
              className={cn(EXIT_CARD_BASE, 'border-primary/35')}
            >
              <BoxFace
                icon={CalendarPlus}
                title="Start today's journal"
                description="Create today's dated Markdown note and log your first workout."
                action="Create today's note"
                primary
              />
            </button>

            {libraryHasContent ? (
              <Link
                to={ROUTE_PATTERNS.notebooks}
                onClick={handleLibrary}
                data-testid={TEST_IDS.tour.JUMP_LIBRARY}
                className={EXIT_CARD_BASE}
              >
                <BoxFace
                  icon={Library}
                  title="Browse Notebooks"
                  description="Explore imported workout collections and programming tracks offline."
                  action="Open notebooks"
                />
              </Link>
            ) : (
              <div
                data-testid={TEST_IDS.tour.JUMP_LIBRARY}
                aria-disabled="true"
                className={`${EXIT_CARD_BASE} cursor-not-allowed opacity-60`}
              >
                <BoxFace
                  icon={Library}
                  title="Browse Notebooks"
                  description="Explore imported workout collections and programming tracks offline."
                  action="Open notebooks"
                  note="0 feeds synchronized"
                />
              </div>
            )}
          </div>

          {/* Search, collapsed Filters disclosure, and quiet All feeds link */}
          <div className="mt-8 flex flex-wrap items-center gap-2">
            <label className="relative w-full sm:w-72">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground/60"
                aria-hidden
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search feeds…"
                aria-label="Search feeds"
                data-testid={TEST_IDS.tour.JUMP_SEARCH_INPUT}
                className="h-11 w-full rounded-full border border-border bg-background pl-9 pr-9 text-base lg:text-sm text-foreground placeholder:text-muted-foreground outline-none transition-colors focus:border-primary/50"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="Clear search"
                  className="absolute right-0 top-1/2 -translate-y-1/2 size-11 inline-flex items-center justify-center text-muted-foreground hover:text-foreground"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </label>

            <button
              type="button"
              onClick={() => setFiltersOpen((open) => !open)}
              aria-expanded={filtersOpen}
              aria-controls="jump-filters-panel"
              data-testid={TEST_IDS.tour.JUMP_FILTERS_TOGGLE}
              className={cn(
                'inline-flex min-h-11 items-center gap-1.5 rounded-full border bg-background px-3.5 text-[10px] font-black uppercase tracking-widest transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
                hasAdvancedFilters
                  ? 'border-primary/50 text-foreground hover:border-primary'
                  : 'border-border text-muted-foreground hover:border-foreground/25 hover:text-foreground',
              )}
            >
              Filters
              {hasAdvancedFilters && !filtersOpen && (
                <span className="size-1.5 rounded-full bg-primary" aria-hidden />
              )}
              <ChevronDown
                className={cn('size-3.5 transition-transform', filtersOpen && 'rotate-180')}
                aria-hidden
              />
            </button>

            <Link
              to={ROUTE_PATTERNS.feeds}
              data-testid={TEST_IDS.tour.JUMP_ALL_FEEDS}
              className="ml-auto inline-flex min-h-11 items-center gap-1 text-sm font-medium text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline"
            >
              <span>All feeds</span>
              <ArrowRight className="size-3.5" aria-hidden />
            </Link>

            <div
              id="jump-filters-panel"
              data-testid={TEST_IDS.tour.JUMP_FILTERS_PANEL}
              className={cn('w-full flex-wrap items-center gap-2 pt-1', filtersOpen ? 'flex' : 'hidden')}
            >
              {filtersOpen && (
                <>
                  <label className="flex min-h-11 items-center gap-2 cursor-pointer select-none text-muted-foreground hover:text-foreground px-2">
                    <input
                      type="checkbox"
                      checked={subscribedOnly}
                      onChange={(e) => setSubscribedOnly(e.target.checked)}
                      data-testid={TEST_IDS.tour.JUMP_FILTER_SUBSCRIBED}
                      className="size-4 accent-primary rounded"
                    />
                    <span className="text-[10px] font-black uppercase tracking-widest">
                      Subscribed only
                    </span>
                  </label>

                  <select
                    value={selectedFeedId ?? ''}
                    onChange={(e) => setSelectedFeedId(e.target.value ? e.target.value : undefined)}
                    aria-label="Filter by feed"
                    data-testid={TEST_IDS.tour.JUMP_FILTER_SOURCE}
                    className="min-h-11 h-11 rounded-full border border-border bg-background px-3 text-base font-semibold uppercase tracking-widest text-muted-foreground outline-none transition-colors hover:border-foreground/25 focus:border-primary/50 lg:text-[10px] lg:font-black"
                  >
                    <option value="">All feeds</option>
                    {feedSources.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                  </select>

                  <div className="flex items-center gap-1.5" role="group" aria-label="Sort feeds">
                    {SORT_OPTIONS.map((option) => {
                      const active = sort === option.value
                      return (
                        <button
                          key={option.value}
                          type="button"
                          aria-pressed={active}
                          data-testid={`package-sort-${option.value}`}
                          onClick={() => setSort(option.value)}
                          className={cn(
                            'inline-flex min-h-11 items-center justify-center rounded-full px-3 text-[10px] font-black uppercase tracking-widest transition-colors',
                            active
                              ? 'bg-foreground text-background'
                              : 'text-muted-foreground hover:text-foreground',
                          )}
                        >
                          {option.label}
                        </button>
                      )
                    })}
                  </div>
                </>
              )}
            </div>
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
                Try a different term or clear the filters.
              </p>
              {hasFilters && (
                <button
                  type="button"
                  data-testid={TEST_IDS.tour.JUMP_CLEAR_FILTERS}
                  onClick={() => {
                    setSearch('')
                    setSelectedFeedId(undefined)
                    setSubscribedOnly(false)
                  }}
                  className="mt-3 inline-flex min-h-11 items-center justify-center rounded-full border border-border px-4 text-[10px] font-black uppercase tracking-widest text-muted-foreground transition-colors hover:border-primary/50 hover:text-primary"
                >
                  Clear filters
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  )
})
