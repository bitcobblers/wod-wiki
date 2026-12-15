import { afterEach, beforeEach, describe, expect, it, vi } from 'bun:test'
import { cleanup, render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { TourJumpSection, type TourJumpSectionFeedDeps } from './TourJumpSection'
import { NOTEBOOKS, FEED_SOURCES } from '@/services/feed/feedSources'
import { storageService } from '@/services/storage'
import { TEST_IDS } from '@/lib/testIds'
import { parseNotebookChunkId } from '../views/notebook-gallery/notebookGalleryModel'

/** Notebooks a card can carry — effort/equipment/dashboard registries are not. */
const CARDS = NOTEBOOKS.filter(notebook => parseNotebookChunkId(notebook.chunkId) !== null)
/** Seeds that publish at least one card notebook. */
const SEEDS = FEED_SOURCES.filter(seed => CARDS.some(notebook => notebook.feedId === seed.id))
/** Default card order: nothing imported → labels alphabetically. Hidden
 *  core system notebooks (efforts/equipment/dashboards) are never injected. */
const feedCardIds = (seeds = SEEDS) =>
  seeds.map(seed => ({ id: seed.id, label: seed.label }))
    .sort((a, b) => a.label.localeCompare(b.label))
    .map(card => `feed-card-${card.id}`)

let subscribed = new Set<string>()
let notebookSubscribed = new Set<string>()
let outcomes: Record<string, 'imported' | 'current' | 'server-stale' | 'error' | 'busy'> = {}
const pending = new Set<string>()
const synced: string[] = []
const subscriptionListeners = new Set<() => void>()

// Test seam: an in-memory subscription store + controllable sync, injected
// through TourJumpSection's `feedDeps` instead of module mocks.
const feedDeps: TourJumpSectionFeedDeps = {
  isNotebookSubscribed: (feedId, chunkId) =>
    subscribed.has(feedId) || notebookSubscribed.has(`${feedId}#${chunkId}`),
  setNotebookSubscribed: (feedId, chunkId, value) => {
    const key = `${feedId}#${chunkId}`
    if (value) notebookSubscribed.add(key)
    else notebookSubscribed.delete(key)
    for (const listener of subscriptionListeners) listener()
    return true
  },
  setFeedSubscribed: (id, value) => {
    if (value) subscribed.add(id)
    else subscribed.delete(id)
    for (const listener of subscriptionListeners) listener()
    return true
  },
  subscribeFeedSubscriptions: (cb) => {
    subscriptionListeners.add(cb)
    return () => subscriptionListeners.delete(cb)
  },
  syncFeedSource: (id) => {
    synced.push(id)
    // Held open so the in-flight state is observable; never settles.
    if (pending.has(id)) return Promise.withResolvers<'imported'>().promise
    const outcome = outcomes[id] ?? 'imported'
    if (outcome === 'imported' || outcome === 'current') {
      subscribed.add(id)
      for (const listener of subscriptionListeners) listener()
    }
    return Promise.resolve(outcome)
  },
  readFeedCoverage: async () => ({
    coreImported: true,
    libraryImported: subscribed.size > 0,
  }),
  readNotebookCatalogStats: async () => new Map(),
}

function renderSection(overrides?: Partial<TourJumpSectionFeedDeps>) {
  return render(
    <MemoryRouter>
      <TourJumpSection feedDeps={{ ...feedDeps, ...overrides }} index="01" />
    </MemoryRouter>,
  )
}

function cardIds(el: HTMLElement) {
  return Array.from(el.querySelectorAll('article[data-testid^="feed-card-"]')).map(node => node.getAttribute('data-testid'))
}

describe('TourJumpSection', () => {
  beforeEach(() => {
    localStorage.clear()
    subscribed = new Set()
    notebookSubscribed.clear()
    outcomes = {}
    pending.clear()
    synced.length = 0
    subscriptionListeners.clear()
  })
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('renders section 01 with journal primary CTA, notebooks & feeds secondary exits, and no dangling scroll bridge', () => {
    renderSection()
    const section = screen.getByTestId(TEST_IDS.tour.JUMP_SECTION)
    expect(section.textContent).toContain('01')
    expect(section.textContent).not.toContain('or keep scrolling')

    const exits = screen.getByTestId(TEST_IDS.tour.JUMP_GRID)
    expect(within(exits).getByTestId(TEST_IDS.tour.JUMP_NEW_NOTE)).toBeTruthy()
    expect(within(exits).getByTestId(TEST_IDS.tour.JUMP_LIBRARY)).toBeTruthy()
    expect(within(exits).getByTestId(TEST_IDS.tour.JUMP_ALL_FEEDS).getAttribute('href')).toBe('/feeds')
    expect(screen.queryByTestId('jump-playgrounds')).toBeNull()
  })

  it('renders a static responsive grid capped at 6 cards initially with a Show all feeds toggle and zero marquees', () => {
    renderSection()
    expect(screen.queryByTestId('jump-row-a')).toBeNull()
    expect(screen.queryByTestId('jump-row-b')).toBeNull()
    expect(screen.queryByTestId('jump-row-mobile')).toBeNull()

    const expected = feedCardIds()
    const grid = screen.getByTestId(TEST_IDS.tour.JUMP_FEED_GRID)
    expect(cardIds(grid)).toEqual(expected.slice(0, 6))

    const showAll = screen.getByTestId(TEST_IDS.tour.JUMP_SHOW_ALL)
    expect(showAll.textContent).toContain(`Show all ${expected.length} feeds`)

    fireEvent.click(showAll)
    expect(cardIds(grid)).toEqual(expected)
    expect(screen.queryByTestId(TEST_IDS.tour.JUMP_SHOW_ALL)).toBeNull()
  })

  it('cards are feeds: each lists the notebooks that one import brings', () => {
    renderSection()
    const card = screen.getByTestId('feed-card-sport-crossfit')
    expect(within(card).getByTestId('feed-card-sport-crossfit-notebooks').textContent)
      .toContain('CrossFit Games')
    for (const notebook of CARDS.filter(n => n.feedId === 'sport-crossfit')) {
      expect(within(card).getByTestId(`feed-card-sport-crossfit-notebook-${notebook.id}`)).toBeTruthy()
    }
    // One import action per card — never per notebook.
    expect(within(card).getByTestId('feed-card-sport-crossfit-import')).toBeTruthy()
    expect(card.querySelectorAll('[data-testid$="-import"]').length).toBe(1)
  })

  it('summarises a feed with more notebooks than chips', () => {
    renderSection()
    const swimming = SEEDS.find(seed => seed.id === 'sport-swimming')!
    expect(CARDS.filter(n => n.feedId === swimming.id).length).toBe(7)
    expect(screen.getByTestId('feed-card-sport-swimming')).toBeTruthy()
  })

  it('disables the library link until a feed is imported', async () => {
    renderSection()

    await waitFor(() => {
      expect(screen.getByTestId(TEST_IDS.tour.JUMP_LIBRARY).getAttribute('aria-disabled')).toBe('true')
    })
    expect(screen.getByText('0 feeds synchronized')).toBeTruthy()

    // Import any seed → the library exit becomes a live /notebooks link again.
    fireEvent.click(screen.getByTestId(`feed-card-${SEEDS[0].id}-import`))
    await waitFor(() => {
      expect(screen.getByTestId(TEST_IDS.tour.JUMP_LIBRARY).getAttribute('href')).toBe('/notebooks')
    })
  })

  it('filters feeds via search box across all feeds regardless of initial 6-card cap', () => {
    renderSection()
    const searchInput = screen.getByTestId(TEST_IDS.tour.JUMP_SEARCH_INPUT)
    const cardPresent = (testId: string) => screen.queryAllByTestId(testId).length > 0

    // A notebook label matches through its seed card.
    fireEvent.change(searchInput, { target: { value: 'Masters' } })
    expect(cardPresent('feed-card-sport-swimming')).toBe(true)
    expect(cardPresent('feed-card-sport-crossfit')).toBe(false)

    // A notebook description matches too (Murph lives in CrossFit Heroes).
    fireEvent.change(searchInput, { target: { value: 'murph' } })
    expect(cardPresent('feed-card-sport-crossfit')).toBe(true)
    expect(cardPresent('feed-card-sport-swimming')).toBe(false)

    // Feed copy matches directly — even feeds past the initial 6-card cap.
    fireEvent.change(searchInput, { target: { value: 'parkour archive' } })
    expect(cardPresent('feed-card-wayback-zombie-fit')).toBe(true)

    // No matches → empty state with a clear-filters escape hatch
    fireEvent.change(searchInput, { target: { value: 'nonexistent-query-xyz' } })
    expect(screen.getByText(/No feeds match/i)).toBeTruthy()
    fireEvent.click(screen.getByTestId(TEST_IDS.tour.JUMP_CLEAR_FILTERS))
    expect(cardPresent('feed-card-sport-crossfit')).toBe(true)
  })

  it('excludes hidden system notebooks (efforts, equipment, dashboards) from feed cards', () => {
    renderSection()
    expect(screen.queryAllByTestId('feed-card-local')).toHaveLength(0)
    expect(screen.queryByTestId('feed-card-local-notebook-core-efforts')).toBeNull()
    expect(screen.queryByTestId('feed-card-local-notebook-core-equipment')).toBeNull()
    expect(screen.queryByTestId('feed-card-local-notebook-core-dashboards')).toBeNull()
  })

  it('name sort reorders the cards inside the static grid', () => {
    renderSection()

    fireEvent.click(screen.getByTestId(TEST_IDS.tour.JUMP_SHOW_ALL))
    fireEvent.click(screen.getByTestId(TEST_IDS.tour.JUMP_FILTERS_TOGGLE))
    fireEvent.click(screen.getByTestId('package-sort-name'))
    expect(cardIds(screen.getByTestId(TEST_IDS.tour.JUMP_FEED_GRID))).toEqual(feedCardIds())
  })

  it('imports a SEED: syncs it, subscribes it, and reports the outcome on the card', async () => {
    outcomes['sport-crossfit'] = 'imported'
    renderSection()

    fireEvent.click(screen.getByTestId('feed-card-sport-crossfit-import'))
    await waitFor(() => {
      expect(synced).toEqual(['sport-crossfit'])
      expect(subscribed.has('sport-crossfit')).toBe(true)
    })
    await waitFor(() => {
      expect(screen.getByTestId('feed-card-sport-crossfit-status').textContent).toContain('Imported')
    })
  })

  it('never subscribes on server-stale, busy, or error outcomes — the card reports the error', async () => {
    outcomes['sport-crossfit'] = 'server-stale'
    outcomes['sport-hyrox'] = 'error'
    renderSection()

    fireEvent.click(screen.getByTestId('feed-card-sport-crossfit-import'))
    await waitFor(() => {
      expect(screen.getByTestId('feed-card-sport-crossfit-status').getAttribute('role')).toBe('alert')
    })

    fireEvent.click(screen.getByTestId('feed-card-sport-hyrox-import'))
    await waitFor(() => {
      expect(screen.getByTestId('feed-card-sport-hyrox-status').getAttribute('role')).toBe('alert')
    })
    expect(subscribed.size).toBe(0)
    // Both cards still offer import — no forced state.
    expect(screen.getByTestId('feed-card-sport-crossfit-import')).toBeTruthy()
    expect(screen.getByTestId('feed-card-sport-hyrox-import')).toBeTruthy()
  })

  it('guards concurrent imports: one feed in flight disables the other cards', async () => {
    pending.add('sport-crossfit')
    renderSection()

    fireEvent.click(screen.getByTestId('feed-card-sport-crossfit-import'))
    await waitFor(() => {
      expect(screen.getByText('Importing')).toBeTruthy()
    })
    expect((screen.getByTestId('feed-card-sport-hyrox-import') as HTMLButtonElement).disabled).toBe(true)
  })

  it('filters by subscribed only and by feed', () => {
    renderSection()
    fireEvent.click(screen.getByTestId(TEST_IDS.tour.JUMP_FILTERS_TOGGLE))
    // Default: subscribedOnly is false, initial feeds shown
    expect(screen.getByTestId('feed-card-sport-crossfit')).toBeTruthy()
    expect(screen.getByTestId('feed-card-sport-swimming')).toBeTruthy()

    // Filter by seed source: only CrossFit should appear
    const seedSelect = screen.getByTestId(TEST_IDS.tour.JUMP_FILTER_SOURCE)
    fireEvent.change(seedSelect, { target: { value: 'sport-crossfit' } })
    expect(screen.getByTestId('feed-card-sport-crossfit')).toBeTruthy()
    expect(screen.queryByTestId('feed-card-sport-swimming')).toBeNull()

    // Reset feed filter
    fireEvent.change(seedSelect, { target: { value: '' } })
    expect(screen.getByTestId('feed-card-sport-swimming')).toBeTruthy()

    // Enable subscribed only when nothing is subscribed -> shows empty state
    const subCheckbox = screen.getByTestId(TEST_IDS.tour.JUMP_FILTER_SUBSCRIBED)
    fireEvent.click(subCheckbox)
    expect(screen.getByTestId(TEST_IDS.tour.JUMP_EMPTY)).toBeTruthy()
    expect(screen.queryAllByTestId('feed-card-sport-crossfit')).toHaveLength(0)

    // Uncheck subscribed only -> feeds visible again
    fireEvent.click(subCheckbox)
    expect(screen.queryAllByTestId('feed-card-sport-crossfit').length).toBeGreaterThan(0)
  })

  it('collapses advanced filters behind a disclosure that announces its state', () => {
    renderSection()

    // Collapsed by default: search visible, advanced controls absent.
    const toggle = screen.getByTestId(TEST_IDS.tour.JUMP_FILTERS_TOGGLE)
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(toggle.getAttribute('aria-controls')).toBe('jump-filters-panel')
    expect(screen.getByTestId(TEST_IDS.tour.JUMP_SEARCH_INPUT)).toBeTruthy()
    expect(screen.queryByTestId(TEST_IDS.tour.JUMP_FILTER_SUBSCRIBED)).toBeNull()
    expect(screen.queryByTestId(TEST_IDS.tour.JUMP_FILTER_SOURCE)).toBeNull()
    expect(screen.queryByTestId('package-sort-updated')).toBeNull()

    // Expanding reveals the advanced controls and updates the announcement.
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByTestId(TEST_IDS.tour.JUMP_FILTERS_PANEL)).toBeTruthy()
    expect(screen.getByTestId(TEST_IDS.tour.JUMP_FILTER_SUBSCRIBED)).toBeTruthy()
    expect(screen.getByTestId(TEST_IDS.tour.JUMP_FILTER_SOURCE)).toBeTruthy()
    expect(screen.getByTestId('package-sort-updated')).toBeTruthy()

    // Collapsing again hides them.
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByTestId(TEST_IDS.tour.JUMP_FILTER_SOURCE)).toBeNull()
  })

  it('toggles individual notebook subscription and updates chip state', () => {
    renderSection()
    const toggleBtn = screen.getByTestId('feed-card-sport-crossfit-notebook-toggle-community-crossfit-games')
    expect(toggleBtn.textContent).toBe('+')

    // Subscribe the notebook
    fireEvent.click(toggleBtn)
    expect(notebookSubscribed.has('sport-crossfit#notebook.crossfit-games')).toBe(true)
    expect(synced).toContain('sport-crossfit')
  })

  it('offers Clear filters when subscribed-only and feed filter yield an empty feed list', () => {
    renderSection()
    fireEvent.click(screen.getByTestId(TEST_IDS.tour.JUMP_FILTERS_TOGGLE))
    fireEvent.change(screen.getByTestId(TEST_IDS.tour.JUMP_FILTER_SOURCE), { target: { value: 'sport-crossfit' } })
    fireEvent.click(screen.getByTestId(TEST_IDS.tour.JUMP_FILTER_SUBSCRIBED))

    expect(screen.getByTestId(TEST_IDS.tour.JUMP_EMPTY)).toBeTruthy()
    const clearBtn = screen.getByTestId(TEST_IDS.tour.JUMP_CLEAR_FILTERS)
    expect(clearBtn).toBeTruthy()

    fireEvent.click(clearBtn)
    expect(screen.queryByTestId(TEST_IDS.tour.JUMP_EMPTY)).toBeNull()
    expect(screen.getByTestId('feed-card-sport-crossfit')).toBeTruthy()
  })

  it('hydrates feed stats via indexed getNotebookCatalogStats with zero getSeedContent or getAllNotes scans', async () => {
    const statsSpy = vi.spyOn(storageService, 'getNotebookCatalogStats').mockResolvedValue(
      new Map([
        ['crossfit-games', {
          slug: 'crossfit-games',
          name: 'CrossFit Games',
          itemCount: 15,
          installed: true,
          categories: ['crossfit'],
        }],
      ]),
    )
    const seedSpy = vi.spyOn(storageService, 'getSeedContent').mockResolvedValue([])
    const getAllSpy = vi.spyOn(storageService, 'getAllNotes').mockResolvedValue([])

    const { readNotebookCatalogStats: _omit, ...depsWithoutStats } = feedDeps
    render(
      <MemoryRouter>
        <TourJumpSection feedDeps={depsWithoutStats} index="01" />
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(statsSpy).toHaveBeenCalled()
    })
    expect(seedSpy).not.toHaveBeenCalled()
    expect(getAllSpy).not.toHaveBeenCalled()
  })
})
