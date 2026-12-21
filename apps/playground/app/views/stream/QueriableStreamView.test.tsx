import { describe, it, expect, beforeEach, afterEach, mock, spyOn } from 'bun:test'
import { render, screen, fireEvent, waitFor, cleanup, within, act } from '@testing-library/react'
import { EditorView } from '@codemirror/view'
import { MemoryRouter, useLocation } from 'react-router-dom'
import type { Entry } from '../../lib/entryMapper'
import { StreamQueryEngine } from '../../lib/entrySearch'
import * as toastModule from '@/hooks/use-toast'
import * as feedSyncModule from '@/services/feed/feedSync'
import * as feedCatalogModule from '@/services/feed/feedCatalog'
import * as seedContentModule from '@/services/content/seedContent'
import * as effortRegistryModule from '@/services/effortRegistry'
import * as createPlaygroundPageModule from '../../services/createPlaygroundPage'
import { writeViewSettings } from '../../lib/viewSettingsStorage'
import type { ParsedFindQuery, ParsedRowsQuery } from '@bitcobblers/wod-wiki-engine'
import { QueriableStreamView } from './QueriableStreamView'
import type { Note, BlockIndexRow } from '@/types/storage'
import { pendingRuntimes } from '../../runtimeStore'
import { InMemoryStorage, setStorageForTesting, resetStorageForTesting, storageService } from '@/services/storage'
import { usePaletteStore } from '@/components/organisms/command-palette/palette-store'
import {
  NOTEBOOKS_STREAM_PROFILE,
  NOTES_STREAM_PROFILE,
  EFFORTS_STREAM_PROFILE,
  EQUIPMENT_STREAM_PROFILE,
  FEEDS_STREAM_PROFILE,
  JOURNAL_STREAM_PROFILE,
  PAGES_STREAM_PROFILE,
  PLAYGROUNDS_STREAM_PROFILE,
  SESSIONS_STREAM_PROFILE,
  TAGS_STREAM_PROFILE,
  createResultDetailProfile,
  createNotebookProfile,
  streamRouteTitle,
  clearResolvedNotebookTitles,
} from './streamProfile'
import { TEST_IDS } from '@/lib/testIds'
import { journalNotes } from '../../services/journalNotes'
import { journalSchedule } from '../../services/journalSchedule'
import { markFeedSyncSettled, markFeedSyncStarted, resetFeedReadinessForTest } from '@/services/feed/feedReadiness'
import { reportSyncResult, resetSyncActivityForTest } from '@/services/syncActivity'
import { resetFeedSubscriptionsForTest, setFeedSubscribed } from '@/services/feed/feedSubscriptions'
import { NavContext, initialNavState } from '../../nav/NavContext'
import { NavbarActions, ResponsiveActionsProvider } from '../../nav/ResponsiveActions'
import type { NavItemL3 } from '../../nav/navTypes'
import { getActiveStreamBridge, getSurfaceBusy } from '@/agent/surfaceBridges'

/** Test sleep — flush macrotasks inside act() scopes. */
function delay(ms: number): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>()
  setTimeout(resolve, ms)
  return promise
}

// The notice's inline sync goes through syncFeedSource; the coverage probe
// must report "no manual library" so feedNotice routes render the banner.
let communitySyncOutcome: 'imported' | 'current' | 'error' | 'busy' = 'imported'
let coverageMock: { coreImported: boolean; libraryImported: boolean } = { coreImported: true, libraryImported: false }
const syncFeedSourceMock = mock(
  async (id: string, deps?: { force?: boolean; onProgress?: (event: Record<string, unknown>) => void }) => {
    deps?.onProgress?.({ sourceId: id, sourceLabel: 'Community', sourceIndex: 1, totalSources: 1, phase: 'checking' })
    deps?.onProgress?.({
      sourceId: id,
      sourceLabel: 'Community',
      sourceIndex: 1,
      totalSources: 1,
      phase: 'finished',
      outcome: communitySyncOutcome,
      error: communitySyncOutcome === 'error' ? 'Community seed unreachable' : null,
    })
    return communitySyncOutcome
  },
)

// Radix overlays crash under this bun+jsdom setup (cross-realm Event
// objects — see tests/unit-setup.ts), so the drawer and toaster are asserted
// at their seams: the URL param drives the drawer, and toast() payloads are
// what the app's Toaster would display.
let toastCalls: { title?: unknown; description?: unknown; variant?: unknown }[] = []
let seedFilesMock: Record<string, string> | null = null
let tokenEntries: Entry[] = []
let effortRegistryListeners: Array<() => void> = []

// defaultFeedSources stays REAL (never spied). The notice's sync worklist is
// the registry filtered by subscription; tests drive subscriptions through
// the real feedSubscriptions store.

beforeEach(() => {
  communitySyncOutcome = 'imported'
  coverageMock = { coreImported: true, libraryImported: false }
  seedFilesMock = null
  tokenEntries = []
  toastCalls = []
  effortRegistryListeners = []
  window.localStorage.clear()
  // The subscriptions module caches its map — drop it so each test starts
  // from the (unsubscribed) cleared localStorage.
  resetFeedSubscriptionsForTest()

  // Namespace spies instead of mock.module — live bindings, restored after
  // every test so sibling files in this process keep their real imports.
  spyOn(toastModule, 'toast').mockImplementation(((props: { title?: unknown; description?: unknown; variant?: unknown }) => {
    toastCalls.push(props)
  }) as never)
  // Real probe resolves past a fake-indexeddb transaction (a macrotask); a
  // bare microtask here would settle outside act and spam act warnings.
  spyOn(feedSyncModule, 'readFeedCoverage').mockImplementation((() => {
    const { promise, resolve } = Promise.withResolvers<{ coreImported: boolean; libraryImported: boolean }>()
    setTimeout(() => resolve(coverageMock), 0)
    return promise
  }) as never)
  spyOn(feedSyncModule, 'syncFeedSource').mockImplementation(syncFeedSourceMock as never)
  // An empty registry is enough for SyncSection (the manager drawer) to render.
  spyOn(feedSyncModule, 'readFeedStatus').mockImplementation((async () => ({ sources: [] })) as never)
  spyOn(feedSyncModule, 'runBootFeedSync').mockImplementation((async () => 'current' as const) as never)
  spyOn(seedContentModule, 'useSeedContent').mockImplementation((() => seedFilesMock) as never)
  // Capture subscribers so tests can play the post-import notify.
  spyOn(effortRegistryModule, 'subscribeAppEffortRegistry').mockImplementation(((listener: () => void) => {
    effortRegistryListeners.push(listener)
    return () => {
      effortRegistryListeners = effortRegistryListeners.filter((l) => l !== listener)
    }
  }) as never)
})

afterEach(() => {
  mock.restore()
  cleanup()
  window.localStorage.clear()
})

describe('QueriableStreamView component', () => {
  const sampleEffortEntries: Entry[] = [
    {
      id: 'back-squat',
      kind: 'effort',
      sourceNotebook: 'canonical',
      sourceNote: 'back-squat',
      title: 'Back Squat',
      date: null,
      effort: {
        slug: 'back-squat',
        label: 'Back Squat',
        discipline: 'strength',
        met: 6.0,
        intensityTier: 'heavy',
      },
    },
    {
      id: 'pull-up',
      kind: 'effort',
      sourceNotebook: 'canonical',
      sourceNote: 'pull-up',
      title: 'Pull-up',
      date: null,
      effort: {
        slug: 'pull-up',
        label: 'Pull-up',
        discipline: 'gymnastics',
        met: 5.0,
        intensityTier: 'moderate',
      },
    },
  ]

  function createMockEngine(entries: Entry[] = []) {
    const engine = new StreamQueryEngine({
      runFind: mock(async () => ({ parsed: { raw: '', target: 'note', filters: [] } as unknown as ParsedFindQuery, notes: [], blocks: [], stages: { selected: 0, matched: 0 } })),
      runFindEffort: mock(async () => ({ parsed: { raw: '', target: 'effort', filters: [] } as unknown as ParsedFindQuery, notes: [], blocks: [], efforts: [], stages: { selected: 0, matched: 0 } })),
      runRows: mock(async () => ({ parsed: { raw: '', outputType: 'all', filters: [] } as unknown as ParsedRowsQuery, runs: [] })),
    })
    engine.query = mock(async () => entries)
    return engine
  }

  const now = new Date()
  const currentMonthDay = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-16`

  const datedNoteEntries: Entry[] = [
    {
      id: 'note-a',
      kind: 'note',
      sourceNotebook: 'journal',
      sourceNote: 'a',
      title: 'Heavy pulls',
      date: currentMonthDay,
    },
    {
      id: 'note-b',
      kind: 'note',
      sourceNotebook: 'girls',
      sourceNote: 'b',
      title: 'Fran',
      date: currentMonthDay,
    },
    {
      id: 'note-undated',
      kind: 'note',
      sourceNotebook: 'journal',
      sourceNote: 'c',
      title: 'No date yet',
      date: null,
    },
  ]

  it('renders a semantic h1 while the query bar fills the sticky header row', async () => {
    const engine = createMockEngine([])

    render(
      <MemoryRouter initialEntries={['/efforts']}>
        <QueriableStreamView profile={EFFORTS_STREAM_PROFILE} queryEngine={engine} />
      </MemoryRouter>,
    )

    expect(screen.getByTestId('queriable-stream-view')).toBeDefined()
    const h1 = screen.getByRole('heading', { level: 1, name: 'Efforts' })
    expect(h1).toBeDefined()
    expect(screen.getByTestId('stream-query-bar')).toBeDefined()
  })
  it('renders entries in card stream layout by default', async () => {
    const engine = createMockEngine(sampleEffortEntries)

    render(
      <MemoryRouter initialEntries={['/efforts']}>
        <QueriableStreamView profile={EFFORTS_STREAM_PROFILE} queryEngine={engine} />
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(screen.getByText('Back Squat')).toBeDefined()
      expect(screen.getByText('Pull-up')).toBeDefined()
    })
    // In stream layout, rows are rendered as LibraryRows
    expect(screen.getAllByTestId('library-row-effort').length).toBe(2)
    expect(screen.queryByTestId('property-table')).toBeNull()
  })

  it('re-runs an effort query when the effort registry re-hydrates after the initial run', async () => {
    // The readiness gate flips on first paint while the effort corpus is
    // still importing: the first committed run sees an empty registry, and
    // the catalog must fill in when the import's hydration notifies —
    // without a manual re-query.
    let queryCalls = 0
    const engine = new StreamQueryEngine({
      runFind: mock(async () => ({ parsed: { raw: '', target: 'effort', filters: [] } as unknown as ParsedFindQuery, notes: [], blocks: [], stages: { selected: 0, matched: 0 } })),
      runFindEffort: mock(async () => ({ parsed: { raw: '', target: 'effort', filters: [] } as unknown as ParsedFindQuery, notes: [], blocks: [], efforts: [], stages: { selected: 0, matched: 0 } })),
      runRows: mock(async () => ({ parsed: { raw: '', outputType: 'all', filters: [] } as unknown as ParsedRowsQuery, runs: [] })),
    })
    engine.query = mock(async () => (++queryCalls === 1 ? [] : sampleEffortEntries))

    render(
      <MemoryRouter initialEntries={['/efforts']}>
        <QueriableStreamView profile={EFFORTS_STREAM_PROFILE} queryEngine={engine} />
      </MemoryRouter>,
    )

    await waitFor(() => expect(queryCalls).toBe(1))
    expect(screen.queryByText('Back Squat')).toBeNull()

    // The import commits: the registry re-hydrates and notifies subscribers.
    await act(async () => {
      for (const listener of effortRegistryListeners) listener()
      await delay(400) // savedTick re-run debounce (STREAM_EXECUTE_DEBOUNCE_MS)
    })

    await waitFor(() => expect(screen.getByText('Back Squat')).toBeDefined())
    expect(screen.getAllByTestId('library-row-effort').length).toBe(2)
  })

  it('renders entries in property table layout when settings.layout is rows', async () => {
    writeViewSettings('/efforts', {
      level: 'effort',
      layout: 'rows',
      visibleFields: ['label', 'canonicalSlug', 'discipline'],
    })

    const engine = createMockEngine(sampleEffortEntries)

    render(
      <MemoryRouter initialEntries={['/efforts']}>
        <QueriableStreamView profile={EFFORTS_STREAM_PROFILE} queryEngine={engine} />
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('property-table')).toBeDefined()
      expect(screen.getByTestId('property-table-header-label')).toBeDefined()
      expect(screen.getByTestId('property-table-header-discipline')).toBeDefined()
    })
  })

  it('renders the agenda layout — dated notes grouped into days, undated on a shelf', async () => {
    writeViewSettings('/journal', {
      level: 'note',
      layout: 'agenda',
      visibleFields: ['title'],
    })

    const engine = createMockEngine(datedNoteEntries)

    render(
      <MemoryRouter initialEntries={['/journal']}>
        <QueriableStreamView profile={JOURNAL_STREAM_PROFILE} queryEngine={engine} />
      </MemoryRouter>,
    )

    // Wait for the loaded days, not just the shell — the agenda renders its
    // empty state until the query resolves.
    await waitFor(() => expect(screen.getAllByTestId('calendar-agenda-day').length).toBeGreaterThan(0))

    // Both notes of Oct 16 land under one day header.
    const days = screen.getAllByTestId('calendar-agenda-day')
    expect(days.length).toBe(1)
    expect(days[0]!.textContent).toContain('16')
    expect(screen.getByText('Heavy pulls')).toBeDefined()
    expect(screen.getByText('Fran')).toBeDefined()

    // The undated shelf defaults collapsed; expanding reveals the undated note.
    const undatedBtn = screen.getByText('Undated · 1')
    expect(undatedBtn).toBeDefined()
    fireEvent.click(undatedBtn)
    expect(screen.getByText('No date yet')).toBeDefined()
  })

  it('renders the agenda layout by default on /journal without explicit viewSettings', async () => {
    const engine = createMockEngine(datedNoteEntries)
    render(
      <MemoryRouter initialEntries={['/journal']}>
        <QueriableStreamView profile={JOURNAL_STREAM_PROFILE} queryEngine={engine} />
      </MemoryRouter>,
    )
    await waitFor(() => expect(screen.getAllByTestId('calendar-agenda-day').length).toBeGreaterThan(0))
    expect(screen.getByText('Heavy pulls')).toBeDefined()
    expect(screen.getByText('Fran')).toBeDefined()
  })

  it('renders the planner layout — a board of weeks with a cell per day', async () => {
    writeViewSettings('/journal', {
      level: 'note',
      layout: 'planner',
      visibleFields: ['title'],
    })

    const engine = createMockEngine(datedNoteEntries)

    render(
      <MemoryRouter initialEntries={['/journal']}>
        <QueriableStreamView profile={JOURNAL_STREAM_PROFILE} queryEngine={engine} />
      </MemoryRouter>,
    )

    await waitFor(() => expect(screen.getAllByTestId('calendar-planner-week').length).toBeGreaterThan(0))
    expect(screen.getByTestId('calendar-planner-view')).toBeDefined()
    // One cell per day of every week on the board.
    expect(screen.getAllByTestId('calendar-planner-cell').length % 7).toBe(0)
    expect(screen.getAllByTestId('calendar-entry-chip').length).toBe(2)
  })

  it('falls back to cards when a calendar layout is stored on a route without dates', async () => {
    // /efforts has no dates — the calendar layouts cannot place an effort.
    writeViewSettings('/efforts', {
      level: 'effort',
      layout: 'agenda',
      visibleFields: ['label'],
    })

    const engine = createMockEngine(sampleEffortEntries)

    render(
      <MemoryRouter initialEntries={['/efforts']}>
        <QueriableStreamView profile={EFFORTS_STREAM_PROFILE} queryEngine={engine} />
      </MemoryRouter>,
    )

    await waitFor(() => expect(screen.getByText('Back Squat')).toBeDefined())
    expect(screen.queryByTestId('calendar-agenda-view')).toBeNull()
  })

  it('renders custom actions in the header action slot', async () => {
    const engine = createMockEngine([])

    render(
      <MemoryRouter initialEntries={['/efforts']}>
        <QueriableStreamView
          profile={EFFORTS_STREAM_PROFILE}
          queryEngine={engine}
          actions={<button data-testid="custom-action-btn">New Effort</button>}
        />
      </MemoryRouter>,
    )

    expect(screen.getByTestId('custom-action-btn')).toBeDefined()
  })

  it('enforces scope lock by hiding scope radio for locked profiles', async () => {
    const engine = createMockEngine([])

    render(
      <MemoryRouter initialEntries={['/efforts']}>
        <QueriableStreamView profile={EFFORTS_STREAM_PROFILE} queryEngine={engine} />
      </MemoryRouter>,
    )

    expect(screen.queryByTestId('source-scope-radio')).toBeNull()
  })

  it('hides scope radio on the journal stream profile since selection moved to nav menu', async () => {
    const engine = createMockEngine()
    render(
      <MemoryRouter initialEntries={['/journal']}>
        <QueriableStreamView profile={JOURNAL_STREAM_PROFILE} queryEngine={engine} />
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(screen.queryByTestId('library-source-scope')).toBeNull()
    })
  })

  it('migrates legacy query parameters on mount to canonical WQL query', async () => {
    const { engine, executed } = stubEngine(() => [])

    render(
      <MemoryRouter initialEntries={['/journal?text=snatch']}>
        <QueriableStreamView profile={JOURNAL_STREAM_PROFILE} queryEngine={engine} />
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(executed.at(-1)).toBe(':journal{text:snatch} last 2w')
    })
  })

  it('renders Results stream cleanly without error banner on default query', async () => {
    const engine = createMockEngine([])

    render(
      <MemoryRouter initialEntries={['/results']}>
        <QueriableStreamView profile={SESSIONS_STREAM_PROFILE} queryEngine={engine} />
      </MemoryRouter>,
    )

    expect(screen.getByTestId('stream-query-bar')).toBeDefined()
    await waitFor(() => {
      expect(screen.getByText('No completed session results recorded in this period.')).toBeDefined()
    })
    expect(screen.queryByTestId('stream-query-error')).toBeNull()
  })

  it('renders result detail stream profile at /results/:resultId with segment rows', async () => {
    const sampleSegmentEntries: Entry[] = [
      {
        id: 'res-42:0',
        kind: 'segment',
        sourceNotebook: 'results',
        sourceNote: 'res-42',
        title: 'Session Result',
        date: '2026-06-01',
        segment: {
          resultId: 'res-42',
          segmentIndex: 0,
          splitDurationMs: 120000,
          workReps: 21,
          roundIndex: 1,
        },
      },
    ]
    const engine = createMockEngine(sampleSegmentEntries)
    const profile = createResultDetailProfile('res-42')

    render(
      <MemoryRouter initialEntries={['/results/res-42']}>
        <QueriableStreamView profile={profile} queryEngine={engine} />
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(screen.getByText('Session Result')).toBeDefined()
    })
    expect(screen.getByTestId('property-table')).toBeDefined()
    expect(screen.queryByTestId('stream-query-error')).toBeNull()
  })

  it('opens dashboard composition with the session view\'s current filtered WQL', async () => {
    const engine = createMockEngine([])
    const profile = createResultDetailProfile('res-42')
    const filteredQuery = ':session{result:res-42,plane:segment,effort:thruster}'

    render(
      <MemoryRouter initialEntries={[`/results/res-42?q=${encodeURIComponent(filteredQuery)}`]}>
        <QueriableStreamView profile={profile} queryEngine={engine} />
      </MemoryRouter>,
    )

    fireEvent.click(screen.getByTestId('stream-view-popover-trigger'))
    fireEvent.click(await screen.findByTestId('save-stream-query'))

    expect(screen.getByTestId('widget-composer-subset').textContent).toBe(filteredQuery)
    expect(screen.getByTestId('widget-composer-wql').textContent).toBe(filteredQuery)
    expect(screen.getByTestId('add-dashboard-step-next').getAttribute('disabled')).toBeNull()
  })

  it('passes onAddToToday handler to result and segment cards with noteId', async () => {
    const handleAdd = mock(() => {})
    const sampleResultEntries: Entry[] = [
      {
        id: 'res-42',
        kind: 'result',
        sourceNotebook: 'results',
        sourceNote: 'res-42',
        title: 'Fran Workout',
        date: '2026-06-01',
        execution: {
          resultId: 'res-42',
          noteId: 'crossfit-girls/fran',
          timestamp: 1700000000000,
          outputType: 'all',
        },
      },
    ]
    const engine = createMockEngine(sampleResultEntries)

    render(
      <MemoryRouter initialEntries={['/results']}>
        <QueriableStreamView
          profile={SESSIONS_STREAM_PROFILE}
          queryEngine={engine}
          onAddToToday={handleAdd}
        />
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(screen.getByText('Fran Workout')).toBeDefined()
    })

    fireEvent.click(screen.getByTestId('library-row-overflow'))
    const addButton = await waitFor(() => screen.getByTestId('action-add'))
    fireEvent.click(addButton)
    expect(handleAdd).toHaveBeenCalledTimes(1)
    expect(handleAdd.mock.calls[0][0].id).toBe('res-42')
  })

  it('defaultAddToToday resolves parent note and creates journal note', async () => {
    spyOn(journalNotes, 'getById').mockImplementation((async () => ({
      id: 'crossfit-girls/fran',
      title: 'Fran',
      rawContent: '21-15-9\nThrusters\nPull-ups',
      type: 'journal',
    })) as never)
    const createSpy = spyOn(journalNotes, 'create').mockImplementation((async () => ({})) as never)

    const sampleResultEntries: Entry[] = [
      {
        id: 'res-42',
        kind: 'result',
        sourceNotebook: 'results',
        sourceNote: 'res-42',
        title: 'Fran Workout',
        date: '2026-06-01',
        execution: {
          resultId: 'res-42',
          noteId: 'crossfit-girls/fran',
          timestamp: 1700000000000,
          outputType: 'all',
        },
      },
    ]
    const engine = createMockEngine(sampleResultEntries)

    render(
      <MemoryRouter initialEntries={['/results']}>
        <QueriableStreamView profile={SESSIONS_STREAM_PROFILE} queryEngine={engine} />
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(screen.getByText('Fran Workout')).toBeDefined()
    })

    fireEvent.click(screen.getByTestId('library-row-overflow'))
    const addButton = await waitFor(() => screen.getByTestId('action-add'))
    fireEvent.click(addButton)

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledTimes(1)
    })
    const [createCall] = createSpy.mock.calls[0]!
    expect(createCall.title).toBe('Fran Workout')
    expect(createCall.rawContent).toContain('Thrusters')
  })

  it('keeps resting L3 empty (0px) on streams and never publishes streamControls', async () => {
    writeViewSettings('/journal', {
      level: 'note',
      layout: 'cards',
      visibleFields: ['title'],
    })
    const datedEntries: Entry[] = [
      {
        id: 'note-1',
        kind: 'note',
        sourceNotebook: 'canonical',
        sourceNote: 'item-1',
        title: 'Workout 1',
        date: '2026-09-04',
        effort: { slug: 'fran', label: 'Fran', discipline: 'gymnastics' },
      },
    ]

    let capturedLinks: NavItemL3[] = [{ id: 'stale', label: 'Stale', level: 3, action: { type: 'scroll', sectionId: 'stale' } }]
    const setL3Items = mock((items: NavItemL3[]) => {
      capturedLinks = items
    })
    const setStreamControls = mock(() => {})

    const engine = createMockEngine(datedEntries)

    render(
      <MemoryRouter initialEntries={['/journal']}>
        <NavContext.Provider
          value={{
            tree: [],
            navState: initialNavState,
            dispatch: () => {},
            l3Items: [],
            setL3Items,
            scrollToSection: () => {},
            registerScrollFn: () => {},
            setContextNav: () => {},
            setStreamControls,
            setSecondarySpec: () => {},
            openCreateJournal: () => {},
            registerCreateJournal: () => {},
          }}
        >
          <QueriableStreamView profile={JOURNAL_STREAM_PROFILE} queryEngine={engine} />
        </NavContext.Provider>
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(screen.getByText('Workout 1')).toBeDefined()
    })
    expect(capturedLinks).toEqual([])
    expect(setStreamControls).not.toHaveBeenCalled()
  })

  it('renders the feed layout with rich previews and working actions for playground entries', async () => {
    writeViewSettings('/playgrounds', {
      level: 'note',
      layout: 'feed',
      visibleFields: ['title', 'excerpt', 'date'],
    })

    const memory = new InMemoryStorage()
    setStorageForTesting(memory)
    try {
    const note: Note = {
      id: 'uuid-1',
      title: 'Fran Experiment',
      createdAt: 1_700_000_000_000,
      type: 'playground',
      sourceId: 'playground',
      rawContent: '```time\n21-15-9\nThrusters\nPull-ups\n```',
      sourceRevision: 1,
      blocks: { s1: { id: 's1', kind: 'wod', version: 1, sourceRevision: 1, from: 0, to: 38, dialect: 'time' } },
    }
    await storageService.saveNoteSource({ noteId: note.id, rawContent: note.rawContent,
      blocks: note.blocks, expectedSourceRevision: 0, createdAt: note.createdAt,
      metadata: { title: note.title, type: note.type, sourceId: note.sourceId } })
    const wodBlock: BlockIndexRow = {
      id: `${note.id}:s1`,
      noteId: 'uuid-1',
      blockId: 's1',
      blockVersion: 1,
      sourceRevision: 1, from: 0, to: 38,
      position: 0,
      dataType: 'wod',
      rawContent: note.rawContent,
      noteTitle: 'Fran Experiment',
      createdAt: 1_700_000_000_000,
      blockContentId: 'wod-hash-1',
    }
    const engine = new StreamQueryEngine({
      service: {
        runFind: mock(async () => ({
          parsed: { raw: '', target: 'note', filters: [] } as unknown as ParsedFindQuery,
          notes: [note],
          blocks: [wodBlock],
          stages: { selected: 1, matched: 1 },
        })),
      },
    })

    render(
      <MemoryRouter initialEntries={[`/playgrounds?q=${encodeURIComponent(':note{source:playground}')}`]}>
        <QueriableStreamView profile={PLAYGROUNDS_STREAM_PROFILE} queryEngine={engine} />
      </MemoryRouter>,
    )

    await waitFor(
      () => {
        expect(screen.getByTestId('stream-feed')).toBeDefined()
      },
      { timeout: 5000 },
    )

    // Rich preview: real block content, readable, no editor mounted.
    expect(screen.getByTestId('stream-feed-preview')).toBeDefined()
    expect(screen.getByText(/21-15-9/)).toBeDefined()
    expect(screen.queryByTestId('stream-feed-playground')).toBeNull()

    // Actions function on the actual entry kind: Open → /playground/:name.
    const openLink = screen.getByTestId('stream-feed-open') as HTMLAnchorElement
    expect(openLink.getAttribute('href')).toBe('/playground/uuid-1')

    // Playground scope: the note has no journal date, so grouping falls back
    // to createdAt — a real date group, never the "Notebook Sessions" shelf,
    // never the "Undated" bucket. Asserted BEFORE the Run click — Run
    // navigates to /run/:id, which drops ?q and resets the composer to the
    // profile default (in-app the view unmounts on that navigation).
    expect(screen.getByTestId('stream-feed-group-2023-11-14')).toBeDefined()
    expect(screen.queryByText('Undated')).toBeNull()
    expect(screen.queryByText('Notebook Sessions')).toBeNull()

    // Run stages a pending runtime (what WallClockPage consumes) — retaining
    // the entry's Note UUID with playground origin/returnTo — then navigates.
    fireEvent.click(screen.getByTestId('stream-feed-run'))

    await waitFor(() => {
      expect(pendingRuntimes.size).toBe(1)
    })
    const [runtimeId, pending] = [...pendingRuntimes.entries()][0]!
    expect(runtimeId).not.toBe('wod-hash-1')
    expect(pending?.noteId).toBe('uuid-1')
    expect(pending?.origin).toBe('playground')
    expect(pending?.returnTo).toBe('/playground/uuid-1')
    expect(pending?.block.content).toContain('21-15-9')
    pendingRuntimes.clear()
    } finally {
      pendingRuntimes.clear()
      resetStorageForTesting()
      await memory.close()
    }
  })

  it('feed layout moves a note between user notebooks via the shared move menu', async () => {
    writeViewSettings('/playgrounds', {
      level: 'note',
      layout: 'feed',
      visibleFields: ['title', 'excerpt', 'date'],
    })

    const memory = new InMemoryStorage()
    setStorageForTesting(memory)
    try {
    // A user notebook target + a note living in the defaults notebook.
    await storageService.saveNote({
      id: 'notebook/trip-2026',
      notebookId: 'notebook/trip-2026',
      title: 'Trip 2026',
      rawContent: '',
      blocks: {},
      sourceRevision: 1,
      createdAt: 1,
      type: 'note',
      seedOrigin: 'user',
    } as Note)
    const note: Note = {
      id: 'user-note-1',
      title: 'My Workout',
      createdAt: 1_700_000_000_000,
      type: 'note',
      seedOrigin: 'user',
      notebookId: 'notebook/custom',
      rawContent: '# My Workout\n',
      sourceRevision: 1,
      blocks: {},
    }
    // The row the feed renders AND the row moveNote reads — one note.
    await storageService.saveNote({ ...note } as Note)
    const engine = new StreamQueryEngine({
      service: {
        runFind: mock(async () => ({
          parsed: { raw: '', target: 'note', filters: [] } as unknown as ParsedFindQuery,
          notes: [note],
          blocks: [],
          stages: { selected: 1, matched: 1 },
        })),
      },
    })

    render(
      <MemoryRouter initialEntries={[`/playgrounds?q=${encodeURIComponent(':notebook{notebook:custom}')}`]}>
        <QueriableStreamView profile={PLAYGROUNDS_STREAM_PROFILE} queryEngine={engine} />
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('stream-feed')).toBeDefined()
    }, { timeout: 5000 })

    // WW-146: the feed row's Add-to-notebook menu promotes N:M into the target
    // notebook while preserving the note's original notebook membership.
    await act(async () => {
      fireEvent.click(screen.getByTestId('stream-feed-move'))
      await delay(30)
    })
    await act(async () => {
      fireEvent.click(screen.getByTestId('stream-feed-move-notebook/trip-2026'))
      for (let i = 0; i < 100; i++) {
        if ((await storageService.getNote('user-note-1'))?.notebookIds?.includes('notebook/trip-2026')) break
        await delay(10)
      }
      await delay(50)
    })
    const updatedNote = await storageService.getNote('user-note-1')
    expect(updatedNote?.notebookIds).toContain('notebook/custom')
    expect(updatedNote?.notebookIds).toContain('notebook/trip-2026')
    expect(screen.getByTestId('stream-feed-add')).toBeDefined()
    } finally {
      resetStorageForTesting()
      await memory.close()
    }
  })

  it('WQL grouping writes through to the WQL line without publishing L3 streamControls', async () => {
    const engine = createMockEngine(sampleEffortEntries)
    const setStreamControls = mock(() => {})
    render(
      <MemoryRouter initialEntries={['/efforts']}>
        <NavContext.Provider
          value={{
            tree: [],
            navState: initialNavState,
            dispatch: () => {},
            l3Items: [],
            setL3Items: () => {},
            scrollToSection: () => {},
            registerScrollFn: () => {},
            setContextNav: () => {},
            setStreamControls,
            setSecondarySpec: () => {},
            openCreateJournal: () => {},
            registerCreateJournal: () => {},
          }}
        >
          <QueriableStreamView profile={EFFORTS_STREAM_PROFILE} queryEngine={engine} />
        </NavContext.Provider>
      </MemoryRouter>,
    )
    await waitFor(() => {
      expect(screen.getByText('Back Squat')).toBeDefined()
    })
    expect(setStreamControls).not.toHaveBeenCalled()

    fireEvent.click(screen.getByTestId('stream-view-popover-trigger'))
    const popover = await waitFor(() => screen.getByTestId('stream-view-popover-content'))
    // Undated route hides Date window
    expect(popover.textContent).not.toContain('Date window')

    fireEvent.click(screen.getByTestId('wql-scope-toggle'))
    const cm = EditorView.findFromDOM(screen.getByTestId('wql-text-input'))!
    act(() => {
      cm.dispatch({ changes: { from: 0, to: cm.state.doc.length, insert: ':effort{} by {tag}' } })
    })

    await waitFor(() => {
      expect(screen.getByTestId('stream-query-status').textContent).toContain('by tag')
    })
  })

  it('keeps grouping when switching layouts — groupBy survives mode changes', async () => {
    writeViewSettings('/notes', {
      level: 'note',
      layout: 'feed',
      visibleFields: ['title', 'date'],
      groupBy: 'discipline',
    })

    const datedEntries: Entry[] = [
      {
        id: 'note-1',
        kind: 'note',
        sourceNotebook: 'canonical',
        sourceNote: 'item-1',
        title: 'Workout 1',
        date: '2026-09-04',
        tags: ['strength'],
        createdAt: 1_700_000_000_000,
      },
    ]
    const engine = createMockEngine(datedEntries)

    render(
      <MemoryRouter initialEntries={['/notes']}>
        <QueriableStreamView
          profile={NOTES_STREAM_PROFILE}
          queryEngine={engine}
        />
      </MemoryRouter>,
    )

    await waitFor(
      () => {
        expect(screen.getByTestId('stream-feed')).toBeDefined()
      },
      { timeout: 5000 },
    )
    // Feed renders the shared grouped sections — discipline, not date.
    expect(screen.getByTestId('stream-feed-group-Strength')).toBeDefined()
    expect(screen.queryByTestId('stream-feed-group-2026-09-04')).toBeNull()
  })

  it('feed Playground action persists via the intake helper before navigating', async () => {
    writeViewSettings('/notes', {
      level: 'note',
      layout: 'feed',
      visibleFields: ['title', 'date'],
    })

    const ensureMock = mock(() => Promise.resolve({ noteId: 'uuid-9', routeId: 'playground/grace-copy' }))
    spyOn(createPlaygroundPageModule, 'ensurePlaygroundEntry').mockImplementation(ensureMock as never)
    spyOn(journalNotes, 'resolve').mockImplementation((async () => ({ id: 'n1', rawContent: '30 Clean & Jerks' })) as never)

    const catalogEntry: Entry = {
      id: 'crossfit-girls/grace',
      kind: 'note',
      sourceNotebook: 'crossfit-girls',
      sourceNote: 'grace',
      title: 'Grace',
      date: null,
      sourceId: 'notebook:crossfit-girls/grace',
    }
    const engine = createMockEngine([catalogEntry])

    render(
      <MemoryRouter initialEntries={['/notes']}>
        <QueriableStreamView profile={NOTES_STREAM_PROFILE} queryEngine={engine} />
      </MemoryRouter>,
    )

    await waitFor(
      () => {
        expect(screen.getByTestId('stream-feed-playground')).toBeDefined()
      },
      { timeout: 5000 },
    )

    fireEvent.click(screen.getByTestId('stream-feed-playground'))

    await waitFor(() => {
      expect(ensureMock).toHaveBeenCalledWith('30 Clean & Jerks', { title: 'Grace' })
    })
  })

  it('shows the sync notice on feedNotice routes when no manual library has imported', async () => {
    const engine = createMockEngine([])
    // jsdom has no IndexedDB: the coverage probe cannot find an imported
    // library — the honest answer is "missing", so the notice must render.
    render(
      <MemoryRouter initialEntries={['/feeds']}>
        <QueriableStreamView profile={FEEDS_STREAM_PROFILE} queryEngine={engine} />
      </MemoryRouter>,
    )

    const notice = await waitFor(() => screen.getByTestId('feed-library-notice'))
    expect(notice.textContent).toContain('No community feeds subscribed yet')
    expect(screen.getByTestId('feed-library-notice-sync')).toBeDefined()
    expect(screen.getByTestId('feed-library-notice-settings')).toBeDefined()
  })

  it('with nothing subscribed, the notice routes the primary action to the source manager instead of syncing', async () => {
    const engine = createMockEngine([])
    render(
      <MemoryRouter initialEntries={['/notebooks']}>
        <LocationProbe />
        <QueriableStreamView profile={NOTEBOOKS_STREAM_PROFILE} queryEngine={engine} />
      </MemoryRouter>,
    )
    expect(screen.queryByTestId('feed-settings-button')).toBeNull()
    expect(screen.queryByText('Feed Settings')).toBeNull()

    const primary = await waitFor(() => screen.getByTestId('feed-library-notice-sync'))
    expect(primary.textContent).toContain('Browse libraries')
    await act(async () => {
      fireEvent.click(primary)
    })

    await waitFor(() => {
      expect(screen.getByTestId('location-probe').getAttribute('data-path')).toBe('/settings/sync')
    })
    expect(syncFeedSourceMock).not.toHaveBeenCalled()
  })

  it('with nothing subscribed on /feeds, the subscribe offer routes to Sync settings', async () => {
    const engine = createMockEngine([])
    render(
      <MemoryRouter initialEntries={['/feeds']}>
        <LocationProbe />
        <QueriableStreamView profile={FEEDS_STREAM_PROFILE} queryEngine={engine} />
      </MemoryRouter>,
    )

    const primary = await waitFor(() => screen.getByTestId('feed-library-notice-sync'))
    await act(async () => {
      fireEvent.click(primary)
    })

    // No drawer on the feeds surface — the Sync settings route is the manager.
    await waitFor(() => {
      expect(screen.getByTestId('location-probe').getAttribute('data-path')).toBe('/settings/sync')
    })
    expect(syncFeedSourceMock).not.toHaveBeenCalled()
  })

  it('tailors notice copy to feed filter and avoids claiming zero subscriptions when core is present', async () => {
    const engine = createMockEngine([])
    const { unmount } = render(
      <MemoryRouter initialEntries={['/notebooks']}>
        <QueriableStreamView profile={NOTEBOOKS_STREAM_PROFILE} queryEngine={engine} />
      </MemoryRouter>,
    )

    const notice = await waitFor(() => screen.getByTestId('feed-library-notice'))
    expect(notice.textContent).toContain('community feeds')
    expect(notice.textContent).not.toContain('and none are subscribed yet.')
    unmount()

    render(
      <MemoryRouter initialEntries={['/notebooks?q=' + encodeURIComponent(':notebook{feed:sport-crossfit,subscribed:true,false}')]}>
        <QueriableStreamView profile={NOTEBOOKS_STREAM_PROFILE} queryEngine={engine} />
      </MemoryRouter>,
    )
    const filteredNotice = await waitFor(() => screen.getByTestId('feed-library-notice'))
    expect(filteredNotice.textContent).toContain('CrossFit')
    expect(filteredNotice.textContent).toContain('is not subscribed yet')
  })

  it('a subscribed source that is already current shows an up-to-date confirmation', async () => {
    communitySyncOutcome = 'current'
    setFeedSubscribed('sport-crossfit', true)
    const engine = createMockEngine([])
    render(
      <MemoryRouter initialEntries={['/feeds']}>
        <QueriableStreamView profile={FEEDS_STREAM_PROFILE} queryEngine={engine} />
      </MemoryRouter>,
    )

    const syncButton = await waitFor(() => screen.getByTestId('feed-library-notice-sync'))
    expect(syncButton.textContent).toContain('Sync now')
    await act(async () => {
      fireEvent.click(syncButton)
    })

    expect(syncFeedSourceMock).toHaveBeenCalledWith('sport-crossfit', expect.anything())
    await waitFor(() => {
      expect(toastCalls.some(t => t.title === 'Everything is up to date')).toBe(true)
    })
  })

  it('syncs the subscribed libraries inline and drops the notice on success', async () => {
    setFeedSubscribed('sport-crossfit', true)
    const engine = createMockEngine([])
    render(
      <MemoryRouter initialEntries={['/feeds']}>
        <QueriableStreamView profile={FEEDS_STREAM_PROFILE} queryEngine={engine} />
      </MemoryRouter>,
    )

    const syncButton = await waitFor(() => screen.getByTestId('feed-library-notice-sync'))
    await act(async () => {
      fireEvent.click(syncButton)
    })

    expect(syncFeedSourceMock).toHaveBeenCalledWith('sport-crossfit', expect.anything())
    await waitFor(() => {
      expect(screen.queryByTestId('feed-library-notice')).toBeNull()
    })
  })

  it('syncs without force so the executor can report "current" for an up-to-date source', async () => {
    // A forced sync always decides "import" (it skips the version-equality
    // check), so the executor could never report "current" and the
    // up-to-date case stayed silent — the dead-button bug.
    communitySyncOutcome = 'current'
    setFeedSubscribed('sport-crossfit', true)
    const engine = createMockEngine([])
    render(
      <MemoryRouter initialEntries={['/feeds']}>
        <QueriableStreamView profile={FEEDS_STREAM_PROFILE} queryEngine={engine} />
      </MemoryRouter>,
    )

    const syncButton = await waitFor(() => screen.getByTestId('feed-library-notice-sync'))
    await act(async () => {
      fireEvent.click(syncButton)
    })

    expect(syncFeedSourceMock).toHaveBeenCalledWith('sport-crossfit', expect.not.objectContaining({ force: true }))
  })

  it('never syncs the auto-importing core as a library', async () => {
    // The bundled core auto-imports at boot and is not a "library" by the
    // coverage probe's own rule — syncing it must not satisfy the notice
    // while the community library the page needs is still missing.
    setFeedSubscribed('sport-crossfit', true)
    const engine = createMockEngine([])
    render(
      <MemoryRouter initialEntries={['/feeds']}>
        <QueriableStreamView profile={FEEDS_STREAM_PROFILE} queryEngine={engine} />
      </MemoryRouter>,
    )

    const syncButton = await waitFor(() => screen.getByTestId('feed-library-notice-sync'))
    await act(async () => {
      fireEvent.click(syncButton)
    })

    const syncedIds = syncFeedSourceMock.mock.calls.map(([id]) => id)
    expect(syncedIds).not.toContain('core')
    expect(syncedIds).toContain('sport-crossfit')
  })

  it('keeps the notice and shows a visible error when the inline sync fails', async () => {
    communitySyncOutcome = 'error'
    setFeedSubscribed('sport-crossfit', true)
    const engine = createMockEngine([])
    render(
      <MemoryRouter initialEntries={['/feeds']}>
        <QueriableStreamView profile={FEEDS_STREAM_PROFILE} queryEngine={engine} />
      </MemoryRouter>,
    )

    const syncButton = await waitFor(() => screen.getByTestId('feed-library-notice-sync'))
    await act(async () => {
      fireEvent.click(syncButton)
    })

    const error = await waitFor(() => screen.getByTestId('feed-library-notice-error'))
    expect(error.textContent).toContain('Sync failed')
    expect(screen.getByTestId('feed-library-notice')).toBeDefined()
  })

  it('empty state on an unimported library route names the missing corpus, not the search', async () => {
    const engine = createMockEngine([])
    render(
      <MemoryRouter initialEntries={['/feeds']}>
        <QueriableStreamView profile={FEEDS_STREAM_PROFILE} queryEngine={engine} />
      </MemoryRouter>,
    )

    const empty = await waitFor(() => screen.getByTestId('stream-empty-state'))
    // The copy names the route's own corpus ("notes" here, "notebooks" on
    // /catalogs) — a hardcoded "notebooks" would misname the Notes page.
    // The library-coverage probe settles on a macrotask, so the empty state
    // first paints with the pre-settle copy: wait for the settled one.
    await waitFor(() => expect(empty.textContent).toContain('No feeds are imported yet.'))
    expect(empty.textContent).not.toContain('match your search')
    // Exactly one remedy — the import/subscribe action. No search remedies:
    // the parser-injected scope/type filters are not the user's, so there
    // is nothing to clear.
    const buttons = within(empty).queryAllByRole('button')
    expect(buttons).toHaveLength(1)
    expect(buttons[0]!.textContent).toContain('Browse libraries')
  })

  it('empty state on /notebooks names notebooks as the missing corpus', async () => {
    const engine = createMockEngine([])
    render(
      <MemoryRouter initialEntries={['/notebooks']}>
        <QueriableStreamView profile={NOTEBOOKS_STREAM_PROFILE} queryEngine={engine} />
      </MemoryRouter>,
    )

    const empty = await waitFor(() => screen.getByTestId('stream-empty-state'))
    await waitFor(() => expect(empty.textContent).toContain('No notebooks are imported yet.'))
    expect(empty.textContent).not.toContain('match your search')
  })

  it('head-injected filters never offer Clear filter; an authored text clause stays removable', async () => {
    // Content imported: the corpus is present, so an empty result IS the
    // query's doing. The authored query rides the URL's verbatim `q` param
    // (useComposerQueryState's contract) — keystrokes in the composer stay
    // an uncommitted draft.
    coverageMock = { coreImported: true, libraryImported: true }
    const engine = createMockEngine([])
    render(
      <MemoryRouter initialEntries={[`/feeds?q=${encodeURIComponent(':notebooks{text:foo}')}`]}>
        <LocationProbe />
        <QueriableStreamView profile={FEEDS_STREAM_PROFILE} queryEngine={engine} />
      </MemoryRouter>,
    )

    const empty = await waitFor(() => screen.getByTestId('stream-empty-state'))
    // The corpus IS imported here (coverageMock above), so the emptiness is
    // the query's doing — but the probe settles on a macrotask, so wait for
    // the settled copy before reading it.
    await waitFor(() => expect(empty.textContent).toContain('No feeds match your search.'))
    const clear = within(empty).getByRole('button', { name: 'Clear filter' })
    fireEvent.click(clear)

    // The authored text clause is gone; the notebooks head's storage scope
    // survives as an explicit filter (serializer emits plain `:note`). The
    // URL `q` is the committed query's home — the composer input keeps its
    // own draft.
    await waitFor(() => {
      expect(screen.getByTestId('location-probe').getAttribute('data-search')).toContain(encodeURIComponent(':note{source:notebooks}'))
    })
    await waitFor(() => {
      expect(within(screen.getByTestId('stream-empty-state')).queryByRole('button', { name: 'Clear filter' })).toBeNull()
    })
  })

  it('notebook readme [heading](:query)! embeds inject results and suppress the default stream', async () => {
    seedFilesMock = {
      'markdown/notebooks/testcat/README.md':
        'About this notebook.\n\n[Recent entries](:feed{catalog:testcat})!\n\nMore copy after.',
    }
    tokenEntries = [
      { id: 'injected-1', kind: 'note', sourceNotebook: 'testcat', sourceNote: 'injected-1', title: 'Injected Entry', date: null },
    ]
    const engine = createMockEngine([])
    const readmeEngine = { query: async () => tokenEntries } as unknown as StreamQueryEngine
    render(
      <MemoryRouter initialEntries={['/notebook/testcat']}>
        <QueriableStreamView profile={createNotebookProfile('testcat')} queryEngine={engine} deps={{ readmeQueryEngine: readmeEngine }} />
      </MemoryRouter>,
    )

    const block = await waitFor(() => screen.getByTestId('readme-query-block'), { timeout: 5000 })
    expect(block.textContent).toContain('Injected Entry')
    // The embed link text becomes the block heading.
    expect(screen.getByTestId('readme-query-heading').textContent).toBe('Recent entries')
    expect(screen.getByTestId('notebook-readme-note').textContent).toContain('About this notebook.')
    expect(screen.getByTestId('notebook-readme-note').textContent).toContain('More copy after.')
    // The override replaces the default feed stream below the readme.
    expect(screen.queryByTestId('stream-empty-state')).toBeNull()
  })

  it('embed with an empty heading renders no heading element', async () => {
    seedFilesMock = { 'markdown/notebooks/testcat/README.md': '[](:feed{catalog:testcat})!' }
    tokenEntries = [
      { id: 'injected-2', kind: 'note', sourceNotebook: 'testcat', sourceNote: 'injected-2', title: 'Injected Entry', date: null },
    ]
    const engine = createMockEngine([])
    const readmeEngine = { query: async () => tokenEntries } as unknown as StreamQueryEngine
    render(
      <MemoryRouter initialEntries={['/notebook/testcat']}>
        <QueriableStreamView profile={createNotebookProfile('testcat')} queryEngine={engine} deps={{ readmeQueryEngine: readmeEngine }} />
      </MemoryRouter>,
    )

    await waitFor(() => screen.getByTestId('readme-query-block'), { timeout: 5000 })
    expect(screen.queryByTestId('readme-query-heading')).toBeNull()
  })

  it('bang-less WQL links in the readme stay navigation links and keep the default stream', async () => {
    seedFilesMock = { 'markdown/notebooks/testcat/README.md': 'Browse [all feeds](:feed{catalog:testcat}).' }
    const engine = createMockEngine([])
    render(
      <MemoryRouter initialEntries={['/notebook/testcat']}>
        <QueriableStreamView profile={createNotebookProfile('testcat')} queryEngine={engine} />
      </MemoryRouter>,
    )

    await waitFor(() => screen.getByTestId('notebook-readme-note'), { timeout: 5000 })
    const link = screen.getByRole('link', { name: 'all feeds' })
    expect(link.getAttribute('href')).toBe(`/notebook/testcat?q=${encodeURIComponent(':notebook{notebook:testcat}')}`)
    expect(screen.queryByTestId('readme-query-block')).toBeNull()
    expect(screen.getByTestId('stream-empty-state')).toBeDefined()
  })

  it('notebook page keeps the default stream when the readme has no query tokens', async () => {
    seedFilesMock = { 'markdown/notebooks/testcat/README.md': 'Plain readme, no tokens.' }
    const engine = createMockEngine([])
    render(
      <MemoryRouter initialEntries={['/notebook/testcat']}>
        <QueriableStreamView profile={createNotebookProfile('testcat')} queryEngine={engine} />
      </MemoryRouter>,
    )

    await waitFor(() => screen.getByTestId('notebook-readme-note'), { timeout: 5000 })
    expect(screen.getByTestId('stream-empty-state')).toBeDefined()
    expect(screen.queryByTestId('readme-query-block')).toBeNull()
  })

  it('never shows the sync notice on routes whose corpus is not seed-sourced', () => {
    const engine = createMockEngine([])
    render(
      <MemoryRouter initialEntries={['/efforts']}>
        <QueriableStreamView profile={EFFORTS_STREAM_PROFILE} queryEngine={engine} />
      </MemoryRouter>,
    )

    expect(screen.queryByTestId('feed-library-notice')).toBeNull()
  })
})

/** URL observer — routing assertions without coupling to drawer internals. */
function LocationProbe() {
  const location = useLocation()
  return <div data-testid="location-probe" data-path={location.pathname} data-search={location.search} />
}

/** Engine stub whose query override records the executed string and can push
 *  the run's stage counts — the view's only counts source (no extra scans). */
function stubEngine(
  respond: (
    q: string,
    onStages?: (s: { selected: number; matched: number; excludedCatalog?: number; excludedPlayground?: number }) => void,
  ) => Entry[] | Promise<Entry[]>,
) {
  const engine = new StreamQueryEngine({
    service: {
      runFind: mock(async () => ({
        parsed: { raw: '', target: 'note', filters: [] } as unknown as ParsedFindQuery,
        notes: [],
        blocks: [],
        stages: { selected: 0, matched: 0 },
      })),
    },
  })
  const executed: string[] = []
  engine.query = mock(async (input: unknown, onStages?: (s: { selected: number; matched: number }) => void) => {
    const q = typeof input === 'string' ? input : ''
    executed.push(q)
    return respond(q, onStages)
  })
  return { engine, executed }
}

const DATED_NOTE_ENTRIES: Entry[] = [
  {
    id: 'note-1',
    kind: 'note',
    sourceNotebook: 'canonical',
    sourceNote: 'item-1',
    title: 'Workout 1',
    date: '2026-09-04',
    tags: ['strength'],
  },
  {
    id: 'note-2',
    kind: 'note',
    sourceNotebook: 'canonical',
    sourceNote: 'item-2',
    title: 'Workout 2',
    date: '2026-08-15',
    tags: ['strength'],
  },
]

describe('QueriableStreamView — query truth and retained state', () => {
  beforeEach(() => {
    usePaletteStore.setState({ isOpen: false, request: null, _resolve: null })
  })

  it('shows calm athlete copy at rest and escalates to full query diagnostics when user-authored filters are applied', async () => {
    const { engine } = stubEngine((_q, onStages) => {
      onStages?.({ selected: 7, matched: 2 })
      return DATED_NOTE_ENTRIES
    })

    render(
      <MemoryRouter initialEntries={['/journal']}>
        <QueriableStreamView profile={JOURNAL_STREAM_PROFILE} queryEngine={engine} />
      </MemoryRouter>,
    )

    // At rest on default query: calm athlete counts, zero raw :note / "1 applied" telemetry,
    // and route-implied notebook:journal does NOT falsely light up the active-filter badge.
    await waitFor(() => {
      expect(screen.getByTestId('stream-query-counts').textContent).toBe('2 notes')
    })
    const restingStatus = screen.getByTestId('stream-query-status').textContent ?? ''
    expect(restingStatus).not.toContain(':note')
    expect(restingStatus).not.toContain('applied')
    expect(restingStatus).toContain('by date')
    expect(restingStatus).not.toContain('(query)')
    expect(screen.getByTestId('stream-query-status').querySelector('[data-grouping-source]')?.getAttribute('data-grouping-source')).toBe('level')
    expect(screen.queryByTestId('stream-facet-filter-badge')).toBeNull()
    expect(screen.queryByText('Invalid query — showing previous results')).toBeNull()

    // Authoring a real user filter lights up the active-filter badge and shows diagnostics
    act(() => {
      getActiveStreamBridge()?.setQuery(':note{owner:user,tags:strength} by {date}')
    })
    await waitFor(() => {
      expect(screen.getByTestId('stream-query-counts').textContent).toBe('2 of 7')
    })
    const diagnosticStatus = screen.getByTestId('stream-query-status').textContent ?? ''
    expect(diagnosticStatus).toContain(':note')
    expect(diagnosticStatus).toContain('1 filter applied')
    expect(screen.getByTestId('stream-query-filters').getAttribute('title')).toContain('tags')
  })

  it('keeps previous results, their grouping, and their counts under an invalid draft', async () => {
    const { engine } = stubEngine(() => DATED_NOTE_ENTRIES)

    render(
      <MemoryRouter initialEntries={['/journal']}>
        <QueriableStreamView profile={{ ...JOURNAL_STREAM_PROFILE, defaultLayout: 'cards' }} queryEngine={engine} />
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(screen.getByText('Workout 1')).toBeDefined()
    })

    fireEvent.click(screen.getByTestId('wql-scope-toggle'))
    const cmInvalid = EditorView.findFromDOM(screen.getByTestId('wql-text-input'))!
    act(() => {
      cmInvalid.dispatch({ changes: { from: 0, to: cmInvalid.state.doc.length, insert: ':note{oops' } })
    })

    // Exact invalid draft: error surfaced, previous results retained under
    // the previous date grouping — not regrouped by settings, not blanked.
    expect(screen.getByTestId('stream-query-error')).toBeDefined()
    expect(screen.getByText('Invalid query — showing previous results')).toBeDefined()
    expect(screen.getByText('Workout 1')).toBeDefined()
    expect(screen.getByTestId('date-group-2026-09-04')).toBeDefined()
    expect(screen.queryByTestId('stream-grouping-fallback')).toBeNull()
  })

  it('keeps the committed run\'s grouping while a newer draft has not committed yet', async () => {
    let calls = 0
    const { engine } = stubEngine(() => {
      // Run 1 commits; the next (intermediate-draft) run hangs like an
      // expensive query — the previous results stay grouped by their run.
      calls += 1
      return calls === 1 ? DATED_NOTE_ENTRIES : Promise.withResolvers<Entry[]>().promise
    })

    render(
      <MemoryRouter initialEntries={['/journal']}>
        <QueriableStreamView
          profile={{ ...JOURNAL_STREAM_PROFILE, defaultLayout: 'cards', defaultWql: ':journal{} by {tag}' }}
          queryEngine={engine}
        />
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(screen.getByText('Workout 1')).toBeDefined()
    })
    expect(screen.getByTestId('stream-query-status').textContent).toContain('by tag')

    // A valid intermediate draft re-parses immediately but its run never
    // commits — the displayed grouping must stay the committed run's.
    fireEvent.click(screen.getByTestId('wql-scope-toggle'))
    const cmPending = EditorView.findFromDOM(screen.getByTestId('wql-text-input'))!
    act(() => {
      cmPending.dispatch({ changes: { from: 0, to: cmPending.state.doc.length, insert: ':note' } })
    })

    expect(screen.getByTestId('stream-query-status').textContent).toContain('by tag')
    expect(screen.queryByTestId('date-group-2026-09-04')).toBeNull()
  })

  it('groups an open property dimension without a fallback badge', async () => {
    const { engine } = stubEngine(() => DATED_NOTE_ENTRIES)

    render(
      <MemoryRouter initialEntries={['/journal']}>
        <QueriableStreamView
          profile={{ ...JOURNAL_STREAM_PROFILE, defaultLayout: 'cards', defaultWql: ':journal{} by {domain}' }}
          queryEngine={engine}
        />
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('stream-query-status').textContent).toContain('by domain')
    })
    // Entries carry no domain typed tags → one Unassigned property group;
    // no fallback badge, no silent tag-bucket switch.
    expect(screen.getByTestId('stream-dated-content')).toBeDefined()
    expect(screen.queryByTestId('stream-grouping-fallback-badge')).toBeNull()
    expect(screen.queryByTestId('stream-grouping-fallback')).toBeNull()
  })

  it('offers Edit query first when an advisory no-ops the empty result', async () => {
    const { engine } = stubEngine(() => [])
    const authored = ':journal{intensity:high}'

    render(
      <MemoryRouter initialEntries={['/journal']}>
        <QueriableStreamView
          profile={{ ...JOURNAL_STREAM_PROFILE, defaultLayout: 'cards', defaultWql: authored }}
          queryEngine={engine}
        />
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('stream-empty-state')).toBeDefined()
    })

    // The header toolbar's ⌘/ control shares the Edit query name — the
    // remedy is the one inside the empty state.
    fireEvent.click(within(screen.getByTestId('stream-empty-state')).getByRole('button', { name: 'Edit query' }))
    const state = usePaletteStore.getState()
    expect(state.isOpen).toBe(true)
    expect(state.request?.wql?.initialQuery).toBe(authored)
  })
  it('renders with the notebook stream profile and default cards layout', async () => {
    const profile = createNotebookProfile('crossfit-programming')
    const { engine } = stubEngine(() => DATED_NOTE_ENTRIES)

    render(
      <MemoryRouter initialEntries={['/notebook/crossfit-programming']}>
        <QueriableStreamView profile={profile} queryEngine={engine} />
      </MemoryRouter>,
    )

    expect(screen.getByTestId('wql-composer')).toBeDefined()
    await waitFor(() => {
      expect(screen.getByTestId('stream-dated-content')).toBeDefined()
    })
  })

  it('renders NOTES_STREAM_PROFILE default :note{} with calm copy and zero advisories (WW-003)', async () => {
    const { engine } = stubEngine((_q, onStages) => {
      onStages?.({ selected: 2, matched: 2 })
      return DATED_NOTE_ENTRIES
    })

    render(
      <MemoryRouter initialEntries={['/notes']}>
        <QueriableStreamView profile={NOTES_STREAM_PROFILE} queryEngine={engine} />
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('stream-query-counts').textContent).toBe('2 notes')
    })
    const status = screen.getByTestId('stream-query-status').textContent ?? ''
    expect(status).not.toContain(':note')
    expect(status).not.toContain('wildcard')
    expect(status).not.toContain('ignored')
  })

  it('renders Searching… instead of 0 of 0 while a query is unsettled or in-flight without stages (WW-004)', async () => {
    const pending = Promise.withResolvers<Entry[]>()
    const { engine } = stubEngine((_q, onStages) => {
      onStages?.({ selected: 0, matched: 0 })
      return pending.promise
    })

    const { rerender } = render(
      <MemoryRouter initialEntries={['/journal']}>
        <QueriableStreamView profile={JOURNAL_STREAM_PROFILE} queryEngine={engine} />
      </MemoryRouter>,
    )

    // Pre-debounce initial mount: counts are unsettled and surfaceBusy stays true.
    expect(screen.getByTestId('stream-query-counts').textContent).toBe('Searching…')
    expect(screen.getByTestId('stream-query-status').textContent).not.toContain('0 of 0')
    expect(screen.getByTestId('stream-query-status').textContent).not.toContain('(level)')
    expect(getSurfaceBusy()).toBe(true)
    expect(getActiveStreamBridge()?.loading).toBe(true)

    // Use a second engine without immediate stages to verify loading && !stages as well.
    cleanup()
    const pendingNoStages = Promise.withResolvers<Entry[]>()
    const { engine: engineNoStages } = stubEngine(() => pendingNoStages.promise)
    const view = render(
      <MemoryRouter initialEntries={['/journal']}>
        <QueriableStreamView profile={JOURNAL_STREAM_PROFILE} queryEngine={engineNoStages} />
      </MemoryRouter>,
    )
    expect(getSurfaceBusy()).toBe(true)

    // Advance past STREAM_EXECUTE_DEBOUNCE_MS so loading === true && stages === undefined.
    await act(async () => {
      await delay(200)
    })
    expect(screen.getByTestId('stream-query-counts').textContent).toBe('Searching…')
    expect(screen.getByTestId('stream-query-status').textContent).not.toContain('0 of 0')
    expect(screen.getByTestId('stream-query-status').textContent).not.toContain('(level)')
    expect(getSurfaceBusy()).toBe(true)
    expect(getActiveStreamBridge()?.loading).toBe(true)

    // Once the query resolves (even empty), settled counts render accurately and surfaceBusy clears.
    await act(async () => {
      pendingNoStages.resolve([])
    })
    await waitFor(() => {
      expect(screen.getByTestId('stream-query-counts').textContent).toBe('0 notes')
    })
    expect(screen.getByTestId('stream-query-status').textContent).toContain('by date')
    expect(getSurfaceBusy()).toBe(false)
    expect(getActiveStreamBridge()?.loading).toBe(false)

    // Prop-driven route swap back into an unsettled route re-arms Searching… and surfaceBusy immediately.
    view.rerender(
      <MemoryRouter initialEntries={['/notes']}>
        <QueriableStreamView profile={NOTES_STREAM_PROFILE} queryEngine={engine} />
      </MemoryRouter>,
    )
    expect(screen.getByTestId('stream-query-counts').textContent).toBe('Searching…')
    expect(getSurfaceBusy()).toBe(true)
    void rerender
  })

  it('omits raw enum tokens from the status strip; grouping source rides data-grouping-source (WW-004/#5)', async () => {
    for (const [route, profile, expectedCount, expectedDim] of [
      ['/journal', JOURNAL_STREAM_PROFILE, '0 notes', 'by date'],
      ['/efforts', EFFORTS_STREAM_PROFILE, '0 efforts', 'by discipline'],
      ['/feeds', FEEDS_STREAM_PROFILE, '0 feeds', null],
      ['/tags', TAGS_STREAM_PROFILE, '0 tags', null],
      ['/equipment', EQUIPMENT_STREAM_PROFILE, '0 equipment items', null],
    ] as const) {
      cleanup()
      const { engine } = stubEngine(() => [])
      render(
        <MemoryRouter initialEntries={[route]}>
          <QueriableStreamView profile={profile} queryEngine={engine} />
        </MemoryRouter>,
      )
      await waitFor(() => {
        expect(screen.getByTestId('stream-query-counts').textContent).toBe(expectedCount)
      })
      const statusText = screen.getByTestId('stream-query-status').textContent ?? ''
      if (expectedDim) {
        expect(statusText).toContain(expectedDim)
      } else {
        expect(statusText).not.toContain('by date')
      }
      expect(statusText).not.toContain('(level)')
    }

    // Explicit view and favorite grouping sources remain visible.
    cleanup()
    writeViewSettings('/efforts', {
      level: 'effort',
      layout: 'cards',
      visibleFields: ['label'],
      groupBy: 'met',
    })
    const { engine: viewEngine } = stubEngine(() => [])
    render(
      <MemoryRouter initialEntries={['/efforts']}>
        <QueriableStreamView profile={EFFORTS_STREAM_PROFILE} queryEngine={viewEngine} />
      </MemoryRouter>,
    )
    await waitFor(() => {
      const status = screen.getByTestId('stream-query-status')
      expect(status.textContent).toContain('by met')
      expect(status.querySelector('[data-grouping-source]')?.getAttribute('data-grouping-source')).toBe('view')
    })

    cleanup()
    window.localStorage.clear()
    const { engine: favEngine } = stubEngine(() => [])
    render(
      <MemoryRouter initialEntries={['/tags']}>
        <QueriableStreamView
          profile={{ ...TAGS_STREAM_PROFILE, groupByOptions: ['date'] }}
          queryEngine={favEngine}
        />
      </MemoryRouter>,
    )
    await waitFor(() => {
      const status = screen.getByTestId('stream-query-status')
      expect(status.textContent).toContain('by date')
      expect(status.querySelector('[data-grouping-source]')?.getAttribute('data-grouping-source')).toBe('favorite')
    })
  })

  it('suppresses route-wql-empty-options while loading or when results exist, and shows it when settled empty (WW-018)', async () => {
    const tagEntries: Entry[] = [
      {
        id: 'tag:general/heavy',
        kind: 'tag',
        sourceNotebook: 'tags',
        sourceNote: 'heavy',
        title: 'heavy',
        date: null,
      },
    ]
    const pending = Promise.withResolvers<Entry[]>()
    const { engine: populatedEngine } = stubEngine(() => pending.promise)

    render(
      <MemoryRouter initialEntries={['/tags']}>
        <QueriableStreamView profile={TAGS_STREAM_PROFILE} queryEngine={populatedEngine} />
      </MemoryRouter>,
    )

    // Hidden while unsettled / loading.
    expect(screen.queryByTestId('route-wql-empty-options')).toBeNull()
    await act(async () => {
      await delay(200)
    })
    expect(screen.queryByTestId('route-wql-empty-options')).toBeNull()

    // Hidden once populated results commit.
    await act(async () => {
      pending.resolve(tagEntries)
    })
    await waitFor(() => {
      expect(screen.getByText('heavy')).toBeDefined()
    })
    expect(screen.queryByTestId('route-wql-empty-options')).toBeNull()

    // Present when settled with 0 entries on an empty-scopeOptions route.
    cleanup()
    const { engine: emptyEngine } = stubEngine(() => [])
    render(
      <MemoryRouter initialEntries={['/tags']}>
        <QueriableStreamView profile={TAGS_STREAM_PROFILE} queryEngine={emptyEngine} />
      </MemoryRouter>,
    )
    await waitFor(() => {
      expect(screen.getByTestId('stream-query-counts').textContent).toBe('0 tags')
    })
    expect(screen.getByTestId('route-wql-empty-options')).toBeDefined()
  })

  it('gates feed card Unsubscribe behind an accessible AlertDialog on /feeds (WW-016)', async () => {
    const unsubscribeSpy = spyOn(feedSyncModule, 'unsubscribeFeedSource').mockImplementation(
      (async () => ({ deleted: 5 })) as never,
    )

    const feedEntries: Entry[] = [
      {
        id: 'feed:sport-hyrox',
        kind: 'feed',
        feedId: 'sport-hyrox',
        sourceNotebook: 'feeds',
        sourceNote: 'sport-hyrox',
        title: 'HYROX Workouts',
        date: null,
        subscribed: true,
      },
    ]
    const { engine } = stubEngine(() => feedEntries)

    render(
      <MemoryRouter initialEntries={['/feeds']}>
        <QueriableStreamView profile={FEEDS_STREAM_PROFILE} queryEngine={engine} />
      </MemoryRouter>,
    )

    const unsubBtn = await waitFor(() => screen.getByTestId('row-unsubscribe-sport-hyrox'))

    // Clicking Unsubscribe opens an accessible AlertDialog mentioning the feed & pinned local sessions.
    fireEvent.click(unsubBtn)
    const alertDialog = await waitFor(() => screen.getByRole('alertdialog'))
    expect(alertDialog.textContent).toContain('HYROX Workouts')
    expect(alertDialog.textContent).toContain('pinned locally')

    // Declined confirmation -> unsubscribeFeedSource is not called.
    fireEvent.click(within(alertDialog).getByRole('button', { name: 'Cancel' }))
    expect(unsubscribeSpy).not.toHaveBeenCalled()

    // Accepted confirmation -> unsubscribeFeedSource runs with feedId.
    fireEvent.click(unsubBtn)
    const confirmDialog = await waitFor(() => screen.getByRole('alertdialog'))
    await act(async () => {
      fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Unsubscribe' }))
    })
    await waitFor(() => {
      expect(unsubscribeSpy).toHaveBeenCalledTimes(1)
    })
    expect(unsubscribeSpy).toHaveBeenCalledWith('sport-hyrox')
  })

  it('offers Show more instead of idle Loading copy in the batching sentinel, and grows on click (WW-023/#4)', async () => {
    // jsdom has no IntersectionObserver — a passive stub keeps the sentinel
    // effect inert so the test drives growth through the button itself.
    class StubIO { observe(): void {} unobserve(): void {} disconnect(): void {} }
    const scope = globalThis as unknown as { IntersectionObserver?: unknown }
    const previousIO = scope.IntersectionObserver
    scope.IntersectionObserver = StubIO
    try {
      const manyEntries: Entry[] = Array.from({ length: 220 }, (_, i) => ({
        id: `note-${i}`,
        kind: 'note',
        sourceNotebook: 'journal',
        sourceNote: `n-${i}`,
        title: `Entry ${i}`,
        date: '2026-09-04',
      }))
      const { engine } = stubEngine(() => manyEntries)

      render(
        <MemoryRouter initialEntries={['/journal']}>
          <QueriableStreamView profile={{ ...JOURNAL_STREAM_PROFILE, defaultLayout: 'cards' }} queryEngine={engine} />
        </MemoryRouter>,
      )

      const sentinel = await waitFor(() => screen.getByTestId('stream-load-more'), { timeout: 3000 })
      // The run has settled (query stub resolves immediately): the sentinel
      // must never claim to be "Loading".
      expect(sentinel.textContent).toContain('Show more')
      expect(sentinel.textContent).toContain('20 remaining')
      expect(sentinel.textContent?.toLowerCase()).not.toContain('loading')
      expect(screen.getAllByTestId('library-row-note')).toHaveLength(200)

      await act(async () => {
        fireEvent.click(within(sentinel).getByRole('button'))
      })
      await waitFor(() => {
        expect(screen.getAllByTestId('library-row-note')).toHaveLength(220)
      })
      // Fully materialized — the sentinel (and the button) go away.
      expect(screen.queryByTestId('stream-load-more')).toBeNull()
    } finally {
      scope.IntersectionObserver = previousIO
    }
  })

  it('renders a target-aware WQL syntax hint under the invalid-query strip (WW-034)', async () => {
    const { engine } = stubEngine(() => DATED_NOTE_ENTRIES)

    render(
      <MemoryRouter initialEntries={['/journal']}>
        <QueriableStreamView profile={{ ...JOURNAL_STREAM_PROFILE, defaultLayout: 'cards' }} queryEngine={engine} />
      </MemoryRouter>,
    )
    await waitFor(() => {
      expect(screen.getByText('Workout 1')).toBeDefined()
    })

    // The invalid draft rides the registered stream bridge's setQuery — the
    // same composer state seam, without coupling to CodeMirror internals.
    act(() => {
      getActiveStreamBridge()?.setQuery(':note{oops')
    })

    const hint = await waitFor(() => screen.getByTestId('stream-query-syntax-hint'))
    expect(screen.getByText('Invalid query — showing previous results')).toBeDefined()
    expect(hint.textContent).toContain(':note{key:value}')
    expect(hint.textContent).toContain('supported keys:')
    expect(hint.textContent).toContain('text')
    // Target-aware: the note plane's own keys, not a generic string.
    expect(hint.textContent).toContain(':note{text:')

    // A valid draft clears the hint — previous results stay visible.
    act(() => {
      getActiveStreamBridge()?.setQuery(':note{text:workout}')
    })
    await waitFor(() => {
      expect(screen.queryByTestId('stream-query-syntax-hint')).toBeNull()
    })
    expect(screen.getByText('Workout 1')).toBeDefined()
  })

  it('falls back to :target{text:...} for plain-text search terms like kettlebell (WW-034)', async () => {
    const queries: string[] = []
    const engine = new StreamQueryEngine({
      service: {
        runFind: async parsed => {
          queries.push(parsed.raw)
          return {
            parsed,
            notes: [],
            blocks: [],
            efforts: [],
            stages: { selected: 1, matched: 0 },
          }
        },
      },
    })

    render(
      <MemoryRouter initialEntries={['/efforts']}>
        <QueriableStreamView profile={{ ...EFFORTS_STREAM_PROFILE, defaultLayout: 'cards' }} queryEngine={engine} />
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(queries.length).toBeGreaterThanOrEqual(1)
    })

    act(() => {
      getActiveStreamBridge()?.setQuery('kettlebell')
    })

    await waitFor(() => {
      expect(queries).toContain(':effort{text:kettlebell}')
    })
    expect(screen.queryByText('Invalid query — showing previous results')).toBeNull()
    expect(screen.queryByTestId('stream-query-error')).toBeNull()
  })

  it('renders an explicit not-found state for an unknown /notebook/:slug (WW-032)', async () => {
    setStorageForTesting(new InMemoryStorage())
    try {
      const { engine } = stubEngine(() => [])
      render(
        <MemoryRouter initialEntries={['/notebook/does-not-exist-qa']}>
          <LocationProbe />
          <QueriableStreamView profile={createNotebookProfile('does-not-exist-qa')} queryEngine={engine} />
        </MemoryRouter>,
      )

      const notFound = await waitFor(() => screen.getByTestId('notebook-not-found'))
      expect(notFound.textContent).toContain('does-not-exist-qa')
      expect(notFound.textContent).toContain('not found')
      // The generic empty state and its remedies are replaced.
      expect(notFound.textContent).not.toContain('match your search')
      expect(screen.queryByRole('button', { name: 'Edit query' })).toBeNull()

      // Recovery navigates back to the notebook gallery.
      fireEvent.click(within(notFound).getByRole('button', { name: 'Back to Notebooks' }))
      await waitFor(() => {
        expect(screen.getByTestId('location-probe').getAttribute('data-path')).toBe('/notebooks')
      })
    } finally {
      resetStorageForTesting()
    }
  })

  it('built-in notebook slugs never trip the not-found state (WW-032)', async () => {
    setStorageForTesting(new InMemoryStorage())
    try {
      const { engine } = stubEngine(() => [])
      render(
        <MemoryRouter initialEntries={['/notebook/journal']}>
          <QueriableStreamView profile={createNotebookProfile('journal')} queryEngine={engine} />
        </MemoryRouter>,
      )
      await waitFor(() => {
        expect(screen.getByTestId('stream-empty-state')).toBeDefined()
      })
      // The async existence check settles "found" — no not-found swap.
      await act(async () => {
        await delay(200)
      })
      expect(screen.queryByTestId('notebook-not-found')).toBeNull()
    } finally {
      resetStorageForTesting()
    }
  })

  it('prompts with a writable notebook picker dialog before cloning a remote preview note and never defaults to notebook/defaults', async () => {
    setStorageForTesting(new InMemoryStorage())
    const cloneSpy = spyOn(feedCatalogModule, 'cloneRemotePreviewNoteToNotebook').mockResolvedValue({
      id: 'cloned-note-1',
      title: 'KB Day 1',
      rawContent: '# KB Day 1',
      sourceRevision: 1,
      blocks: {},
      createdAt: Date.now(),
    } as Note)
    const subSpy = spyOn(feedSyncModule, 'downloadNotebookOffline').mockResolvedValue('imported')
    const toastModule = await import('@/hooks/use-toast')
    const toastSpy = spyOn(toastModule, 'toast')
    try {
      const remoteEntries: Entry[] = [
        {
          id: 'remote:peer-kb:uuid-1',
          kind: 'note',
          sourceNotebook: 'kettlebell-club',
          sourceNote: 'kb-day-1',
          title: 'KB Day 1',
          date: null,
          feedId: 'peer-kb',
          seedChunkId: 'notebook.kettlebell-custom',
          isRemotePreview: true,
          editable: false,
        },
      ]
      const { engine } = stubEngine(() => remoteEntries)
      let observedPath = ''
      const PathProbe = () => {
        observedPath = useLocation().pathname
        return null
      }
      render(
        <MemoryRouter initialEntries={['/notebook/kettlebell-club?feed=peer-kb']}>
          <PathProbe />
          <QueriableStreamView profile={createNotebookProfile('kettlebell-club')} queryEngine={engine} />
        </MemoryRouter>,
      )

      const banner = await waitFor(() => screen.getByTestId('remote-notebook-preview-banner'))
      expect(banner.textContent).toContain('Index Preview · 1 workout — loaded on demand')

      // Subscribe CTA passes entries[0].seedChunkId to downloadNotebookOffline
      fireEvent.click(screen.getByTestId('remote-preview-subscribe-btn'))
      await waitFor(() => {
        expect(subSpy).toHaveBeenCalledWith('peer-kb', 'notebook.kettlebell-custom')
      })

      // Clone button opens destination notebook picker dialog instead of silent dump
      fireEvent.click(screen.getByTestId('row-clone-remote-remote:peer-kb:uuid-1'))
      const dialog = await waitFor(() => screen.getByRole('dialog'))
      const select = within(dialog).getByLabelText('Destination notebook') as HTMLSelectElement
      await waitFor(() => {
        expect(Array.from(select.options).some(o => o.value === 'notebook/journal')).toBe(true)
      })
      expect(Array.from(select.options).some(o => o.value === 'notebook/custom')).toBe(false)
      expect(Array.from(select.options).some(o => o.value === 'notebook/defaults')).toBe(false)
      expect(cloneSpy).not.toHaveBeenCalled()

      fireEvent.click(within(dialog).getByRole('button', { name: 'Clone to Notebook' }))
      await waitFor(() => {
        expect(cloneSpy).toHaveBeenCalledTimes(1)
      })
      expect(cloneSpy.mock.calls[0]![1]).not.toBe('notebook/defaults')

      // WW-155: Clone-to-vault toast must include clickable anchor/action to open the cloned note
      const cloneToastArg = toastSpy.mock.calls.find(
        (call) => typeof (call[0] as { title?: unknown })?.title === 'string' && ((call[0] as { title: string }).title.startsWith('Cloned ')),
      )?.[0] as
        | {
            action?: {
              label?: unknown
              href?: string
              onAction?: (event?: unknown) => void
            }
          }
        | undefined
      expect(cloneToastArg?.action?.label).toBe('Open clone')
      expect(cloneToastArg?.action?.href).toBe('/note/cloned-note-1')
      expect(typeof cloneToastArg?.action?.onAction).toBe('function')

      await act(async () => {
        cloneToastArg?.action?.onAction?.({ preventDefault: () => {} })
      })
      await waitFor(() => {
        expect(observedPath).toBe('/note/cloned-note-1')
      })
    } finally {
      toastSpy.mockRestore()
      cloneSpy.mockRestore()
      subSpy.mockRestore()
      resetStorageForTesting()
    }
  })

  it('confirms user notebook deletion through an accessible AlertDialog and resolves /notebook/:slug heading (WW-037/WW-101)', async () => {
    const mem = new InMemoryStorage()
    setStorageForTesting(mem)
    try {
      const nbEntries: Entry[] = [
        {
          id: 'notebook:open-prep',
          kind: 'notebook',
          feedId: 'local',
          sourceNotebook: 'open-prep',
          sourceNote: 'open-prep',
          notebookId: 'notebook/open-prep',
          title: 'Open Prep',
          date: null,
          isPublic: false,
        },
        {
          id: 'notebook:journal',
          kind: 'notebook',
          feedId: 'local',
          sourceNotebook: 'journal',
          sourceNote: 'journal',
          notebookId: 'notebook/journal',
          title: 'Journal',
          date: null,
          isPublic: false,
        },
      ]
      await storageService.saveNote({
        id: 'notebook/open-prep',
        title: 'Open Prep',
        rawContent: '# Open Prep\n',
        blocks: {},
        sourceRevision: 1,
        createdAt: 1000,
        notebookId: 'notebook/open-prep',
        seedOrigin: 'user',
      })
      const { engine } = stubEngine(() => nbEntries)
      const { unmount } = render(
        <MemoryRouter initialEntries={['/notebooks']}>
          <QueriableStreamView profile={NOTEBOOKS_STREAM_PROFILE} queryEngine={engine} />
        </MemoryRouter>,
      )

      await waitFor(() => expect(screen.getByText('Open Prep')).toBeDefined())
      // Built-in journal exposes Make Public (WW-128) and Edit (WW-176) while keeping Delete disabled.
      const journalOverflow = screen.getByRole('button', { name: 'Actions for Journal' })
      fireEvent.click(journalOverflow)
      expect(screen.getByTestId('row-toggle-public-journal')).toBeDefined()
      expect(screen.getByTestId('notebook-edit-journal')).toBeDefined()
      expect(screen.queryByTestId('notebook-delete-journal')).toBeNull()
      fireEvent.click(journalOverflow)

      const openPrepOverflow = screen.getByRole('button', { name: 'Actions for Open Prep' })
      fireEvent.click(openPrepOverflow)
      fireEvent.click(screen.getByTestId('notebook-delete-open-prep'))

      const dialog = await waitFor(() => screen.getByTestId('notebook-delete-dialog'))
      expect(dialog.textContent).toContain('Open Prep')
      expect(await storageService.getNote('notebook/open-prep')).toBeDefined()

      fireEvent.click(within(dialog).getByTestId('notebook-delete-confirm-open-prep'))
      await waitFor(async () => {
        expect(await storageService.getNote('notebook/open-prep')).toBeUndefined()
      })
      unmount()

      // /notebook/:slug resolves registered title into StickyPageHeader heading (fixed slice('/notebook/'.length) bug)
      await storageService.saveNote({
        id: 'notebook/kettlebell-prep',
        title: 'Kettlebell Prep',
        rawContent: '# Kettlebell Prep\n',
        blocks: {},
        sourceRevision: 1,
        createdAt: 2000,
        notebookId: 'notebook/kettlebell-prep',
        seedOrigin: 'user',
      })
      const singleEngine = stubEngine(() => []).engine
      render(
        <MemoryRouter initialEntries={['/notebook/kettlebell-prep']}>
          <QueriableStreamView profile={createNotebookProfile('kettlebell-prep')} queryEngine={singleEngine} />
        </MemoryRouter>,
      )
      await waitFor(() => {
        expect(screen.getByRole('heading', { name: 'Kettlebell Prep' })).toBeDefined()
      })
    } finally {
      resetStorageForTesting()
    }
  })

  it('WW-128 & WW-121: surfaces a visible desktop primary create button on creatable stream headers without opening View popover', async () => {
    const { engine } = stubEngine(() => [])

    // /notebooks -> "+ New notebook" button opens CreateNotebookDialog directly
    render(
      <MemoryRouter initialEntries={['/notebooks']}>
        <QueriableStreamView profile={NOTEBOOKS_STREAM_PROFILE} queryEngine={engine} />
      </MemoryRouter>,
    )
    const notebooksCreateBtn = screen.getByTestId(TEST_IDS.NOTEBOOKS_CREATE_BUTTON)
    expect(notebooksCreateBtn.getAttribute('aria-label')).toBe('+ New notebook')
    fireEvent.click(notebooksCreateBtn)
    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeDefined()
    })

    // /efforts -> "+ Add" button with efforts-create-btn testid calls openCreateJournal with kind: 'effort'
    cleanup()
    const openCreateEffort = mock(() => {})
    render(
      <NavContext.Provider
        value={{
          tree: [],
          navState: initialNavState,
          dispatch: () => {},
          l3Items: [],
          setL3Items: () => {},
          setL3Actions: () => {},
          scrollToSection: () => {},
          registerScrollFn: () => {},
          setContextNav: () => {},
          setStreamControls: () => {},
          setSecondarySpec: () => {},
          openCreateJournal: openCreateEffort,
          registerCreateJournal: () => {},
        }}
      >
        <MemoryRouter initialEntries={['/efforts']}>
          <QueriableStreamView profile={EFFORTS_STREAM_PROFILE} queryEngine={engine} />
        </MemoryRouter>
      </NavContext.Provider>,
    )
    const effortsCreateBtn = screen.getByTestId(TEST_IDS.EFFORTS_CREATE_BTN)
    expect(effortsCreateBtn.getAttribute('aria-label')).toBe('+ Add')
    fireEvent.click(effortsCreateBtn)
    expect(openCreateEffort).toHaveBeenCalledWith({
      kind: 'effort',
      notebookSlug: undefined,
      date: undefined,
    })

    // /equipment -> "+ Add" button with new-entry-primary testid calls openCreateJournal with kind: 'equipment'
    cleanup()
    const openCreateEquipment = mock(() => {})
    render(
      <NavContext.Provider
        value={{
          tree: [],
          navState: initialNavState,
          dispatch: () => {},
          l3Items: [],
          setL3Items: () => {},
          setL3Actions: () => {},
          scrollToSection: () => {},
          registerScrollFn: () => {},
          setContextNav: () => {},
          setStreamControls: () => {},
          setSecondarySpec: () => {},
          openCreateJournal: openCreateEquipment,
          registerCreateJournal: () => {},
        }}
      >
        <MemoryRouter initialEntries={['/equipment']}>
          <QueriableStreamView profile={EQUIPMENT_STREAM_PROFILE} queryEngine={engine} />
        </MemoryRouter>
      </NavContext.Provider>,
    )
    const equipmentCreateBtn = screen.getByTestId(TEST_IDS.NEW_ENTRY_PRIMARY)
    expect(equipmentCreateBtn.getAttribute('aria-label')).toBe('+ Add')
    fireEvent.click(equipmentCreateBtn)
    expect(openCreateEquipment).toHaveBeenCalledWith({
      kind: 'equipment',
      notebookSlug: undefined,
      date: undefined,
    })

    // /results -> non-creatable route omits desktop create button
    cleanup()
    render(
      <MemoryRouter initialEntries={['/results']}>
        <QueriableStreamView profile={SESSIONS_STREAM_PROFILE} queryEngine={engine} />
      </MemoryRouter>,
    )
    expect(screen.queryByTestId(TEST_IDS.NOTEBOOKS_CREATE_BUTTON)).toBeNull()
    expect(screen.queryByTestId(TEST_IDS.EFFORTS_CREATE_BTN)).toBeNull()
    expect(screen.queryByTestId(TEST_IDS.NEW_ENTRY_PRIMARY)).toBeNull()
  })

  it('WW-123: suppresses route-wql-empty-options when filtered stream returns 0 results', async () => {
    const { engine } = stubEngine(() => [])
    const filteredQuery = ':effort{text:nonexistent-movement}'

    render(
      <MemoryRouter initialEntries={[`/efforts?q=${encodeURIComponent(filteredQuery)}`]}>
        <QueriableStreamView profile={EFFORTS_STREAM_PROFILE} queryEngine={engine} />
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('stream-empty-state')).toBeDefined()
    })
    expect(screen.getByTestId('stream-empty-state').textContent).toContain('No efforts match your search.')
    expect(screen.queryByTestId('route-wql-empty-options')).toBeNull()
  })

  it('WW-036: renders local entries immediately while feedReadiness is preparing and exposes data-feed-sync', async () => {
    resetFeedReadinessForTest()
    markFeedSyncStarted()
    try {
      const localNotes: Entry[] = [
        { id: 'local-1', kind: 'note', sourceNotebook: 'journal', sourceNote: 'local-1', title: 'Heavy pulls', date: '2026-04-01' },
        { id: 'local-2', kind: 'note', sourceNotebook: 'girls', sourceNote: 'local-2', title: 'Fran', date: '2026-04-01' },
      ]
      const { engine } = stubEngine(() => localNotes)
      render(
        <MemoryRouter initialEntries={['/notes']}>
          <QueriableStreamView profile={NOTES_STREAM_PROFILE} queryEngine={engine} />
        </MemoryRouter>,
      )

      const root = screen.getByTestId('queriable-stream-view')
      expect(root.getAttribute('data-feed-sync')).toBe('syncing')
      expect(screen.queryByTestId('stream-preparing')).toBeNull()

      await waitFor(() => {
        expect(screen.getByText('Heavy pulls')).toBeDefined()
        expect(screen.getByText('Fran')).toBeDefined()
      })
      expect(root.getAttribute('data-feed-sync')).toBe('syncing')

      act(() => {
        markFeedSyncSettled('current')
      })
      await waitFor(() => {
        expect(screen.getByTestId('queriable-stream-view').getAttribute('data-feed-sync')).toBe('settled')
      })
    } finally {
      resetFeedReadinessForTest()
    }
  })

  it('WW-036: keeps empty vault in loading state while feedReadiness is preparing without flashing empty state', async () => {
    resetFeedReadinessForTest()
    markFeedSyncStarted()
    try {
      const { engine, executed } = stubEngine(() => [])

      render(
        <MemoryRouter initialEntries={['/notes']}>
          <QueriableStreamView profile={NOTES_STREAM_PROFILE} queryEngine={engine} />
        </MemoryRouter>,
      )

      const root = screen.getByTestId('queriable-stream-view')
      expect(root.getAttribute('data-feed-sync')).toBe('syncing')
      expect(screen.getByTestId('stream-loading')).toBeDefined()
      expect(screen.queryByTestId('stream-empty-state')).toBeNull()

      await waitFor(() => expect(executed.length).toBe(1))
      // Even after the local query settles with 0 entries, stay loading while feed is preparing.
      expect(screen.getByTestId('stream-loading')).toBeDefined()
      expect(screen.queryByTestId('stream-empty-state')).toBeNull()

      act(() => {
        markFeedSyncSettled('current')
      })
      await waitFor(() => {
        expect(screen.getByTestId('queriable-stream-view').getAttribute('data-feed-sync')).toBe('settled')
        expect(screen.getByTestId('stream-empty-state')).toBeDefined()
      })
    } finally {
      resetFeedReadinessForTest()
    }
  })

  it('WW-036: coalesces rapid syncActivity.result bursts into a single re-query', async () => {
    resetSyncActivityForTest()
    try {
      const localNotes: Entry[] = [
        { id: 'local-1', kind: 'note', sourceNotebook: 'journal', sourceNote: 'local-1', title: 'Heavy pulls', date: '2026-04-01' },
      ]
      const { engine, executed } = stubEngine(() => localNotes)

      render(
        <MemoryRouter initialEntries={['/notes']}>
          <QueriableStreamView profile={NOTES_STREAM_PROFILE} queryEngine={engine} />
        </MemoryRouter>,
      )

      await waitFor(() => expect(executed.length).toBe(1))

      // Emit a burst of 4 chunk commits in rapid succession.
      act(() => {
        reportSyncResult({ source: 'core', added: 5, updated: 0 })
        reportSyncResult({ source: 'core', added: 5, updated: 0 })
        reportSyncResult({ source: 'core', added: 5, updated: 0 })
        reportSyncResult({ source: 'core', added: 5, updated: 0 })
      })

      // Immediately after the burst, trailing debounce has not fired yet.
      expect(executed.length).toBe(1)

      // After trailing debounce (300ms) + query execute debounce (150ms), exactly one re-query runs.
      await waitFor(() => expect(executed.length).toBe(2), { timeout: 2000 })
      await act(async () => {
        await delay(250)
      })
      expect(executed.length).toBe(2)
    } finally {
      resetSyncActivityForTest()
    }
  })

  it('WW-036: defers getUsageCountsByNote until after the primary stream query settles', async () => {
    const usageSpy = spyOn(journalSchedule, 'getUsageCountsByNote').mockImplementation(async () => new Map())
    const deferred = Promise.withResolvers<Entry[]>()
    const localNotes: Entry[] = [
      { id: 'local-1', kind: 'note', sourceNotebook: 'journal', sourceNote: 'local-1', title: 'Heavy pulls', date: '2026-04-01' },
    ]
    const { engine, executed } = stubEngine(() => deferred.promise)

    render(
      <MemoryRouter initialEntries={['/notes']}>
        <QueriableStreamView profile={NOTES_STREAM_PROFILE} queryEngine={engine} />
      </MemoryRouter>,
    )

    // On initial mount (during debounce) and while the primary query is in-flight,
    // secondary enrichment must not contend with IndexedDB.
    expect(usageSpy).toHaveBeenCalledTimes(0)
    await waitFor(() => expect(executed.length).toBe(1))
    expect(usageSpy).toHaveBeenCalledTimes(0)

    await act(async () => {
      deferred.resolve(localNotes)
      await deferred.promise
    })

    await waitFor(() => {
      expect(usageSpy).toHaveBeenCalledTimes(1)
    })
  })

  it('WW-109: renders a reachable + New notebook button in the mobile header on /notebooks at 375x812', async () => {
    const originalMatchMedia = window.matchMedia
    window.matchMedia = ((query: string) => ({
      matches: query.includes('max-width'),
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia
    try {
      const { engine } = stubEngine(() => [])
      render(
        <MemoryRouter initialEntries={['/notebooks']}>
          <ResponsiveActionsProvider>
            <header data-testid="mobile-header-actions">
              <NavbarActions />
            </header>
            <QueriableStreamView profile={NOTEBOOKS_STREAM_PROFILE} queryEngine={engine} />
          </ResponsiveActionsProvider>
        </MemoryRouter>,
      )

      const header = await waitFor(() => screen.getByTestId('mobile-header-actions'))
      const createBtn = await waitFor(() => within(header).getByTestId(TEST_IDS.NOTEBOOKS_CREATE_BUTTON))
      expect(createBtn.textContent).toBe('+ New notebook')
      fireEvent.click(createBtn)
      await waitFor(() => {
        expect(screen.getByRole('dialog')).toBeDefined()
      })
    } finally {
      window.matchMedia = originalMatchMedia
    }
  })

  it('WW-101: drives StickyPageHeader H1, parent breadcrumb, and streamRouteTitle from stored acronym & renamed notebook titles', async () => {
    const mem = new InMemoryStorage()
    setStorageForTesting(mem)
    clearResolvedNotebookTitles()
    try {
      await storageService.saveNote({
        id: 'notebook/hiit-cycle',
        title: 'HIIT Conditioning (Renamed)',
        rawContent: '# HIIT Conditioning (Renamed)\n',
        blocks: {},
        sourceRevision: 1,
        createdAt: 1000,
        notebookId: 'notebook/hiit-cycle',
        seedOrigin: 'user',
      })
      const { engine } = stubEngine(() => [])
      render(
        <MemoryRouter initialEntries={['/notebook/hiit-cycle']}>
          <QueriableStreamView profile={createNotebookProfile('hiit-cycle')} queryEngine={engine} />
        </MemoryRouter>,
      )

      await waitFor(() => {
        expect(screen.getByRole('heading', { name: 'HIIT Conditioning (Renamed)' })).toBeDefined()
      })
      expect(streamRouteTitle('/notebook/hiit-cycle')).toBe('HIIT Conditioning (Renamed)')
      const parentBreadcrumb = screen.getByTestId(TEST_IDS.PAGE_HEADER_PARENT_BREADCRUMB)
      expect(parentBreadcrumb.getAttribute('href')).toBe('/notebooks')
      expect(parentBreadcrumb.textContent).toContain('Notebooks')
    } finally {
      clearResolvedNotebookTitles()
      resetStorageForTesting()
    }
  })

  it('WW-136: suppresses misleading route-wql-empty-options on /sessions and surfaces runtime query errors instead of silent zero counts', async () => {
    const { engine: emptyEngine } = stubEngine(() => [])
    render(
      <MemoryRouter initialEntries={['/sessions']}>
        <QueriableStreamView profile={SESSIONS_STREAM_PROFILE} queryEngine={emptyEngine} />
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('stream-query-counts').textContent).toBe('0 sessions')
    })
    expect(screen.queryByTestId('route-wql-empty-options')).toBeNull()
    expect(screen.getByText('No completed session results recorded in this period.')).toBeDefined()

    cleanup()
    const { engine: failingEngine } = stubEngine(() => Promise.reject(new Error('IDB transaction aborted')))
    render(
      <MemoryRouter initialEntries={['/sessions']}>
        <QueriableStreamView profile={SESSIONS_STREAM_PROFILE} queryEngine={failingEngine} />
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(screen.getByText(/IDB transaction aborted/)).toBeDefined()
    })
    expect(screen.queryByTestId('route-wql-empty-options')).toBeNull()
  })

  it('WW-143: renders uncovered dated journal entries in /journal?q=:journal+last+2w even when unrelated schedule items exist', async () => {
    setStorageForTesting(new InMemoryStorage())
    try {
      const todayKey = new Date().toISOString().slice(0, 10)
      // Insert an unrelated note + schedule item so calendarOverlayEntries enters the overlay path
      await storageService.saveNoteSource({
        noteId: 'note-other-1',
        rawContent: '# Other Workout\n',
        blocks: {},
        expectedSourceRevision: 0,
        metadata: { title: 'Other Workout', type: 'note' },
      })
      await journalSchedule.scheduleNote({
        id: 'sched-unrelated-1',
        noteId: 'note-other-1',
        date: todayKey,
      })
      const myWorkout: Entry = {
        id: 'note-my-workout-ww143',
        kind: 'note',
        sourceNotebook: 'journal',
        sourceNote: 'note-my-workout-ww143',
        title: 'My Workout',
        date: todayKey,
      }
      const { engine } = stubEngine(() => [myWorkout])

      render(
        <MemoryRouter initialEntries={['/journal?q=%3Ajournal+last+2w']}>
          <QueriableStreamView profile={JOURNAL_STREAM_PROFILE} queryEngine={engine} />
        </MemoryRouter>,
      )

      await waitFor(() => {
        expect(screen.getByText('My Workout')).toBeDefined()
      })
      expect(screen.queryByText('No entries match your search.')).toBeNull()
    } finally {
      resetStorageForTesting()
    }
  })

  it('WW-114 & WW-128: missing /notebook/:slug hides full stream chrome, while user /notebook/:slug exposes Make Public / Edit / Delete', async () => {
    setStorageForTesting(new InMemoryStorage())
    try {
      // 1. Missing notebook renders clean not-found shell without stream chrome (WW-114)
      const { engine: emptyEngine } = stubEngine(() => [])
      render(
        <MemoryRouter initialEntries={['/notebook/does-not-exist-ww114']}>
          <QueriableStreamView profile={createNotebookProfile('does-not-exist-ww114')} queryEngine={emptyEngine} />
        </MemoryRouter>,
      )

      await waitFor(() => {
        expect(screen.getByTestId('notebook-not-found')).toBeDefined()
      })
      expect(screen.queryByTestId('stream-query-status-row')).toBeNull()
      expect(screen.queryByTestId(TEST_IDS.STREAM_VIEW_POPOVER_TRIGGER)).toBeNull()
      cleanup()

      // 2. Existing user notebook exposes Make Public, Edit notebook, Delete notebook (WW-128)
      await storageService.storage.readwrite('notes').put({
        id: 'notebook/qa-publish-ww128',
        title: 'QA Publish WW128',
        rawContent: '# QA Publish WW128\n',
        blocks: {},
        createdAt: Date.now(),
        sourceRevision: 1,
        type: 'notebook',
        notebookId: 'notebook/qa-publish-ww128',
        seedOrigin: 'user',
        public: false,
      })

      render(
        <MemoryRouter initialEntries={['/notebook/qa-publish-ww128']}>
          <QueriableStreamView profile={createNotebookProfile('qa-publish-ww128')} queryEngine={emptyEngine} />
        </MemoryRouter>,
      )

      const toggleBtn = await waitFor(() => screen.getByTestId(TEST_IDS.NOTEBOOK_DETAIL_TOGGLE_PUBLIC))
      expect(toggleBtn.textContent).toContain('Make Public')
      expect(screen.getByTestId(TEST_IDS.NOTEBOOK_DETAIL_EDIT)).toBeDefined()
      expect(screen.getByTestId(TEST_IDS.NOTEBOOK_DETAIL_DELETE)).toBeDefined()

      await act(async () => {
        fireEvent.click(toggleBtn)
      })
      await waitFor(async () => {
        const updated = await storageService.storage.readonly('notes').get('notebook/qa-publish-ww128')
        expect(updated?.public).toBe(true)
      })
      await waitFor(() => {
        expect(screen.getByTestId(TEST_IDS.NOTEBOOK_DETAIL_TOGGLE_PUBLIC).textContent).toContain('Make Private')
      })
      cleanup()

      // 3. Built-in /notebook/journal exposes Make Public (WW-128) & Edit (WW-176) while keeping
      // Delete strictly disabled and hiding 'Fixed name', and renders custom edited titles.
      render(
        <MemoryRouter initialEntries={['/notebook/journal']}>
          <QueriableStreamView profile={createNotebookProfile('journal')} queryEngine={emptyEngine} />
        </MemoryRouter>,
      )
      const journalToggle = await waitFor(() => screen.getByTestId(TEST_IDS.NOTEBOOK_DETAIL_TOGGLE_PUBLIC))
      expect(journalToggle.textContent).toContain('Make Public')
      expect(screen.getByTestId(TEST_IDS.NOTEBOOK_DETAIL_EDIT)).toBeDefined()
      expect(screen.queryByTestId(TEST_IDS.NOTEBOOK_DETAIL_DELETE)).toBeNull()
      expect(screen.queryByText(/Fixed name/i)).toBeNull()
      await act(async () => {
        fireEvent.click(journalToggle)
      })
      await waitFor(() => {
        expect(screen.getByTestId(TEST_IDS.NOTEBOOK_DETAIL_TOGGLE_PUBLIC).textContent).toContain('Make Private')
      })
      cleanup()

      // Custom edited Journal title resolves cleanly into the /notebook/journal header
      await storageService.saveNote({
        id: 'notebook/journal',
        title: 'Training Log',
        rawContent: '---\ndescription: "Daily sessions"\nicon: "🔥"\n---\n\n# Training Log\n',
        blocks: {},
        createdAt: Date.now(),
        sourceRevision: 2,
        type: 'note',
        notebookId: 'notebook/journal',
        seedOrigin: 'user',
        public: true,
      })
      render(
        <MemoryRouter initialEntries={['/notebook/journal']}>
          <QueriableStreamView profile={createNotebookProfile('journal')} queryEngine={emptyEngine} />
        </MemoryRouter>,
      )
      await waitFor(() => {
        expect(screen.getByTestId(TEST_IDS.STREAM_PAGE_HEADING).textContent).toBe('Training Log')
      })
      expect(screen.getByTestId(TEST_IDS.NOTEBOOK_DETAIL_EDIT)).toBeDefined()
      expect(screen.queryByTestId(TEST_IDS.NOTEBOOK_DETAIL_DELETE)).toBeNull()

      // Inline README edit persists to notebook/journal, renders immediately without flashing Add README, and survives remount
      fireEvent.click(screen.getByTestId(TEST_IDS.NOTEBOOK_README_EDIT_BTN))
      fireEvent.change(screen.getByTestId(TEST_IDS.NOTEBOOK_README_EDITOR), {
        target: { value: 'Warm up before every session' },
      })
      await act(async () => {
        fireEvent.click(screen.getByTestId(TEST_IDS.NOTEBOOK_README_SAVE_BTN))
      })
      await waitFor(() => {
        expect(screen.queryByTestId(TEST_IDS.NOTEBOOK_README_EDITOR)).toBeNull()
        expect(screen.getByTestId('notebook-readme-note').textContent).toContain('Warm up before every session')
      })
      const persistedJournal = await storageService.getNote('notebook/journal')
      expect(persistedJournal?.rawContent).toContain('Warm up before every session')
      cleanup()

      // Remounting /notebook/journal (hard reload equivalent) hydrates edited title, description, and README
      render(
        <MemoryRouter initialEntries={['/notebook/journal']}>
          <QueriableStreamView profile={createNotebookProfile('journal')} queryEngine={emptyEngine} />
        </MemoryRouter>,
      )
      await waitFor(() => {
        expect(screen.getByTestId(TEST_IDS.STREAM_PAGE_HEADING).textContent).toBe('Training Log')
        expect(screen.getByTestId('notebook-readme-note').textContent).toContain('Warm up before every session')
      })
      expect(screen.getByTestId(TEST_IDS.NOTEBOOK_LANDING_HEADER).textContent).toContain('Daily sessions')
      expect(screen.queryByTestId(TEST_IDS.NOTEBOOK_DETAIL_DELETE)).toBeNull()
      cleanup()

      // 4. Other built-in notebooks (/notebook/playground) remain fixed-name and non-editable
      render(
        <MemoryRouter initialEntries={['/notebook/playground']}>
          <QueriableStreamView profile={createNotebookProfile('playground')} queryEngine={emptyEngine} />
        </MemoryRouter>,
      )
      await waitFor(() => screen.getByTestId(TEST_IDS.NOTEBOOK_DETAIL_TOGGLE_PUBLIC))
      expect(screen.queryByTestId(TEST_IDS.NOTEBOOK_DETAIL_EDIT)).toBeNull()
      expect(screen.queryByTestId(TEST_IDS.NOTEBOOK_DETAIL_DELETE)).toBeNull()
      expect(screen.getByText(/Fixed name/i)).toBeDefined()
    } finally {
      clearResolvedNotebookTitles()
      resetStorageForTesting()
    }
  })

  it('WW-162: displays honest catalog exclusion count in StreamQueryStatus when :note{} excludes reference catalog rows', async () => {
    const engine = new StreamQueryEngine()
    engine.query = async (_input, onStages) => {
      onStages?.({ selected: 1, matched: 1, excludedCatalog: 278 })
      return [
        {
          id: 'note-ww162-1',
          kind: 'note',
          sourceNotebook: 'journal',
          sourceNote: 'note-ww162-1',
          title: 'Monday Strength',
          date: '2026-11-28',
        },
      ]
    }
    render(
      <MemoryRouter initialEntries={['/notes']}>
        <QueriableStreamView profile={NOTES_STREAM_PROFILE} queryEngine={engine} />
      </MemoryRouter>,
    )
    const excluded = await waitFor(() => screen.getByTestId('stream-excluded-catalog'))
    expect(excluded.textContent).toContain('278 catalog items excluded')
  })

  it('WE-3: passes notebookPlane="containers" for bare :notebook{} queries and honors profile.availableLayouts', async () => {
    const observedPlanes: Array<string | undefined> = []
    const engine = new StreamQueryEngine()
    engine.query = async (_input, onStages, options) => {
      observedPlanes.push(options?.notebookPlane)
      onStages?.({ selected: 0, matched: 0 })
      return []
    }
    const constrainedProfile = {
      ...NOTEBOOKS_STREAM_PROFILE,
      defaultWql: ':notebook{}',
      availableLayouts: ['cards', 'rows'] as const,
    }
    render(
      <MemoryRouter initialEntries={['/notebooks?layout=feed']}>
        <QueriableStreamView profile={constrainedProfile} queryEngine={engine} />
      </MemoryRouter>,
    )
    await waitFor(() => {
      expect(observedPlanes.length).toBeGreaterThan(0)
    })
    expect(observedPlanes[0]).toBe('containers')
    // Disallowed ?layout=feed falls back to cards and bridge exposes only ['cards', 'rows']
    expect(getActiveStreamBridge()?.availableLayouts).toEqual(['cards', 'rows'])
    expect(getActiveStreamBridge()?.layout).toBe('cards')
  })

  it('WE-3: syncs Journal WQL time window across calendar month changes and Agenda/Planner <-> Cards/Table switches', async () => {
    const engine = new StreamQueryEngine()
    engine.query = async (_input, onStages) => {
      onStages?.({ selected: 0, matched: 0 })
      return []
    }
    let observedLocation: { pathname: string; search: string } | null = null
    function LocationSpy() {
      const loc = useLocation()
      observedLocation = { pathname: loc.pathname, search: loc.search }
      return null
    }
    const journalNoWindowProfile = {
      ...JOURNAL_STREAM_PROFILE,
      defaultWql: ':note{owner:user}',
    }

    render(
      <MemoryRouter initialEntries={['/journal']}>
        <LocationSpy />
        <QueriableStreamView profile={journalNoWindowProfile} queryEngine={engine} />
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(getActiveStreamBridge()?.layout).toBe('agenda')
    })

    // 1. Changing month on agenda atomically sets ?month= and syncs WQL window
    await act(async () => {
      getActiveStreamBridge()?.setMonth('2026-04')
    })
    await waitFor(() => {
      const params = new URLSearchParams(observedLocation?.search ?? '')
      expect(params.get('month')).toBe('2026-04')
      expect(params.get('q')).toBe(':note{owner:user} from 2026-04-01 to 2026-04-30')
    })

    // 2. Switching Agenda -> Cards preserves the active calendar time span in WQL
    await act(async () => {
      getActiveStreamBridge()?.setLayout('cards')
    })
    await waitFor(() => {
      const params = new URLSearchParams(observedLocation?.search ?? '')
      expect(params.get('layout')).toBe('cards')
      expect(params.get('q')).toBe(':note{owner:user} from 2026-04-01 to 2026-04-30')
    })

    // 3. Changing WQL to last 2w on Cards, then switching Cards -> Planner resets WQL window to calendar month
    await act(async () => {
      getActiveStreamBridge()?.setQuery(':note{owner:user} last 2w')
    })
    await waitFor(() => {
      expect(new URLSearchParams(observedLocation?.search ?? '').get('q')).toBe(':note{owner:user} last 2w')
    })
    await act(async () => {
      getActiveStreamBridge()?.setLayout('planner')
    })
    await waitFor(() => {
      const params = new URLSearchParams(observedLocation?.search ?? '')
      expect(params.get('layout')).toBe('planner')
      expect(params.get('q')).toBe(':note{owner:user} from 2026-04-01 to 2026-04-30')
    })

    // 4. Switching Agenda -> Cards when no window & no ?month= defaults WQL to `last 4w`
    cleanup()
    window.localStorage.clear()
    observedLocation = null
    render(
      <MemoryRouter initialEntries={['/journal']}>
        <LocationSpy />
        <QueriableStreamView profile={journalNoWindowProfile} queryEngine={engine} />
      </MemoryRouter>,
    )
    await waitFor(() => {
      expect(getActiveStreamBridge()?.layout).toBe('agenda')
    })
    await act(async () => {
      getActiveStreamBridge()?.setLayout('rows')
    })
    await waitFor(() => {
      const params = new URLSearchParams(observedLocation?.search ?? '')
      expect(params.get('layout')).toBe('rows')
      expect(params.get('q')).toBe(':note{owner:user} last 4w')
    })
  })

  it('StickyGroupHeader Hide/Show collapses and expands date group rows in Cards layout', async () => {
    const { engine } = stubEngine(() => DATED_NOTE_ENTRIES)
    render(
      <MemoryRouter initialEntries={['/journal?layout=cards']}>
        <QueriableStreamView profile={{ ...JOURNAL_STREAM_PROFILE, defaultLayout: 'cards' }} queryEngine={engine} />
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(screen.getByText('Workout 1')).toBeDefined()
    })

    const group = screen.getByTestId('date-group-2026-09-04')
    const hideBtn = within(group).getByRole('button', { name: 'Hide' })
    fireEvent.click(hideBtn)

    await waitFor(() => {
      expect(within(group).getByRole('button', { name: 'Show' })).toBeDefined()
      expect(screen.queryByText('Workout 1')).toBeNull()
    })

    fireEvent.click(within(group).getByRole('button', { name: 'Show' }))
    await waitFor(() => {
      expect(screen.getByText('Workout 1')).toBeDefined()
    })
  })

  it('CalendarEmptyOverlay Remove time window and Clear filter remedies update URL query and restore entries', async () => {
    const now = new Date()
    const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
    const entryDate = `${ym}-15`
    const { engine } = stubEngine((q) => {
      if (q.includes('zzzznonexistent999')) return []
      return [
        {
          id: 'my-workout',
          kind: 'note',
          sourceNotebook: 'journal',
          sourceNote: 'my-workout',
          title: 'My Workout',
          date: entryDate,
          editable: true,
        },
      ]
    })

    let observedSearch = ''
    function LocationSpy() {
      const loc = useLocation()
      observedSearch = loc.search
      return null
    }

    render(
      <MemoryRouter initialEntries={['/journal?q=' + encodeURIComponent(`:note{owner:user,text:zzzznonexistent999} from ${ym}-01 to ${ym}-28`)]}>
        <LocationSpy />
        <QueriableStreamView profile={JOURNAL_STREAM_PROFILE} queryEngine={engine} />
      </MemoryRouter>,
    )

    const overlay = await waitFor(() => screen.getByTestId('calendar-empty-overlay'))
    const removeWindowBtn = within(overlay).getByRole('button', { name: /Remove time window/i })
    fireEvent.click(removeWindowBtn)

    await waitFor(() => {
      expect(new URLSearchParams(observedSearch).get('q')).toBe(':note{owner:user,text:zzzznonexistent999}')
    })

    const overlay2 = await waitFor(() => screen.getByTestId('calendar-empty-overlay'))
    const clearBtn = within(overlay2).getByRole('button', { name: /Clear filter/i })
    fireEvent.click(clearBtn)

    await waitFor(() => {
      expect(new URLSearchParams(observedSearch).get('q')).toBe(':note{owner:user}')
      expect(screen.getByText('My Workout')).toBeDefined()
    })
  })

  it('WW-166: exposes Delete session in /sessions Actions menu, opens confirmation dialog, and removes the session on confirm', async () => {
    const storage = new InMemoryStorage()
    setStorageForTesting(storage)
    try {
      const { upsertNoteInStorage } = await import('@bitcobblers/wod-wiki-engine/agent')
      const now = Date.now()
      const saved = await upsertNoteInStorage(storage, {
        noteId: 'note-del-ww166',
        title: 'Cindy Session',
        rawContent: '# Cindy Session\n\n```wod\n20:00 AMRAP\n  5 Pull Ups\n```',
      })
      const blockId = Object.keys(saved.note.blocks ?? {})[0]!
      await storage.transaction(['sessions'], 'readwrite', async (tx) => {
        await tx.readwrite('sessions').put({
          id: 'sess-del-ww166',
          noteId: saved.note.id,
          blockId,
          blockVersion: 1,
          status: 'partial',
          completed: false,
          startTime: now - 30_000,
          endTime: now,
          duration: 30_000,
          createdAt: now,
        })
      })

      let alive = true
      const { engine } = stubEngine(() =>
        alive
          ? [
              {
                id: 'sess-del-ww166',
                kind: 'result',
                sourceNotebook: 'results',
                sourceNote: 'sess-del-ww166',
                title: 'Cindy Session',
                date: '2026-11-29',
                execution: {
                  resultId: 'sess-del-ww166',
                  noteId: 'note-del-ww166',
                  timestamp: now,
                  outputType: 'all',
                },
              },
            ]
          : [],
      )

      render(
        <MemoryRouter initialEntries={['/sessions']}>
          <QueriableStreamView profile={SESSIONS_STREAM_PROFILE} queryEngine={engine} />
        </MemoryRouter>,
      )

      const overflowBtn = await waitFor(() => screen.getByTestId(TEST_IDS.LIBRARY_ROW_OVERFLOW))
      fireEvent.click(overflowBtn)

      const delMenuItem = await waitFor(() => screen.getByTestId(TEST_IDS.LIBRARY_ACTION_DELETE_SESSION))
      fireEvent.click(delMenuItem)

      const dialog = await waitFor(() => screen.getByTestId(TEST_IDS.SESSION_DELETE_DIALOG))
      expect(dialog.textContent).toContain('Cindy Session')

      alive = false
      const confirmBtn = within(dialog).getByTestId('session-delete-confirm')
      await act(async () => {
        fireEvent.click(confirmBtn)
      })

      await waitFor(async () => {
        expect(await storage.readonly('sessions').get('sess-del-ww166')).toBeUndefined()
      })
      expect(screen.queryByTestId(TEST_IDS.SESSION_DELETE_DIALOG)).toBeNull()
    } finally {
      resetStorageForTesting()
    }
  })

  it('WW-191: suppresses route-wql-empty-options on /pages and displays calm resting empty copy without Owner:user pill', async () => {
    const { engine } = stubEngine(() => [])
    render(
      <MemoryRouter initialEntries={['/pages']}>
        <QueriableStreamView profile={PAGES_STREAM_PROFILE} queryEngine={engine} />
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('stream-empty-state').textContent).toContain('No pages yet.')
    })
    expect(screen.queryByTestId('route-wql-empty-options')).toBeNull()
    expect(screen.queryByTestId('token-slot-owner')).toBeNull()
    expect(screen.queryByText(/No pages match your search/i)).toBeNull()
  })

  it('WW-174: /journal?layout=rows renders PropertyTable grouped by date instead of flat ID order', async () => {
    const outOfOrderDated: Entry[] = [
      {
        id: 'note-older',
        kind: 'note',
        sourceNotebook: 'journal',
        sourceNote: 'note-older',
        title: 'Older Workout',
        date: '2026-08-15',
      },
      {
        id: 'note-newer-a',
        kind: 'note',
        sourceNotebook: 'journal',
        sourceNote: 'note-newer-a',
        title: 'Newer Workout A',
        date: '2026-09-04',
      },
      {
        id: 'note-newer-b',
        kind: 'note',
        sourceNotebook: 'journal',
        sourceNote: 'note-newer-b',
        title: 'Newer Workout B',
        date: '2026-09-04',
      },
    ]
    const { engine } = stubEngine(() => outOfOrderDated)
    render(
      <MemoryRouter initialEntries={['/journal?layout=rows']}>
        <QueriableStreamView profile={JOURNAL_STREAM_PROFILE} queryEngine={engine} />
      </MemoryRouter>,
    )

    const headers = await waitFor(() => screen.getAllByTestId(TEST_IDS.PROPERTY_TABLE_GROUP_HEADER))
    expect(headers).toHaveLength(2)
    expect(headers[0].getAttribute('data-group-key')).toBe('2026-09-04')
    expect(headers[1].getAttribute('data-group-key')).toBe('2026-08-15')

    const rows = screen.getAllByTestId(/^property-table-row-/)
    expect(rows.map((r) => r.getAttribute('data-testid'))).toEqual([
      'property-table-row-note-newer-a',
      'property-table-row-note-newer-b',
      'property-table-row-note-older',
    ])
  })

  it('WW-211 sibling: synchronous StreamAgentTools bridge setQuery + setLayout preserves both ?q= and ?layout=', async () => {
    let observedSearch = ''
    function SearchSpy() {
      observedSearch = useLocation().search
      return null
    }
    const { engine } = stubEngine(() => DATED_NOTE_ENTRIES)
    render(
      <MemoryRouter initialEntries={['/journal']}>
        <SearchSpy />
        <QueriableStreamView profile={JOURNAL_STREAM_PROFILE} queryEngine={engine} />
      </MemoryRouter>,
    )

    await waitFor(() => expect(getActiveStreamBridge()).not.toBeNull())
    act(() => {
      const bridge = getActiveStreamBridge()!
      bridge.setQuery(':note{owner:user,tags:benchmark}')
      bridge.setLayout('rows')
    })

    await waitFor(() => {
      const sp = new URLSearchParams(observedSearch)
      expect(sp.get('q')).toBe(':note{owner:user,tags:benchmark} last 4w')
      expect(sp.get('layout')).toBe('rows')
    })
  })

  it('WW-220: /sessions plain-text search executes :session{text:...} with 1 applied, 0 ignored and filtered session count', async () => {
    const observedQueries: string[] = []
    const engine = new StreamQueryEngine()
    engine.query = async (input, onStages) => {
      const q = typeof input === 'string' ? input : input.raw
      observedQueries.push(q)
      onStages?.({ selected: 161, matched: 1 })
      return [
        {
          id: 'sess-kb-1',
          kind: 'result',
          sourceNotebook: 'results',
          sourceNote: 'sess-kb-1',
          title: 'Kettlebell Conditioning',
          date: '2026-12-01',
          execution: {
            resultId: 'sess-kb-1',
            noteId: 'note-kb-1',
            timestamp: Date.parse('2026-12-01T12:00:00Z'),
            outputType: 'all',
          },
        },
      ]
    }
    render(
      <MemoryRouter initialEntries={['/sessions?q=kettlebell']}>
        <QueriableStreamView profile={SESSIONS_STREAM_PROFILE} queryEngine={engine} />
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(observedQueries).toContain(':session{text:kettlebell}')
    })
    const filtersStrip = await waitFor(() => screen.getByTestId('stream-query-filters'))
    expect(filtersStrip.textContent).toBe('1 filter applied')
    expect(filtersStrip.getAttribute('title')).toContain('text')
    expect(screen.getByTestId('stream-query-counts').textContent).toBe('1 of 161')
    expect(screen.getByTestId('stream-query-status').textContent).not.toContain('ignores')

    act(() => {
      getActiveStreamBridge()?.setQuery('fran')
    })
    await waitFor(() => {
      expect(observedQueries).toContain(':session{text:fran}')
    })
    expect(screen.queryByTestId('stream-query-error')).toBeNull()
  })

  it('WW-229: discloses excluded playground/sample notes alongside catalog items in StreamQueryStatus', async () => {
    const engine = new StreamQueryEngine()
    engine.query = async (_input, onStages) => {
      onStages?.({ selected: 1, matched: 1, excludedCatalog: 279, excludedPlayground: 56 })
      return [
        {
          id: 'note-ww229-1',
          kind: 'note',
          sourceNotebook: 'journal',
          sourceNote: 'note-ww229-1',
          title: 'My Workout',
          date: '2026-12-01',
        },
      ]
    }
    render(
      <MemoryRouter initialEntries={['/notes']}>
        <QueriableStreamView profile={NOTES_STREAM_PROFILE} queryEngine={engine} />
      </MemoryRouter>,
    )
    const catalog = await waitFor(() => screen.getByTestId('stream-excluded-catalog'))
    expect(catalog.textContent).toContain('279 catalog items excluded')
    expect(catalog.getAttribute('href')).toBe('/notes?q=%3Anote%7Bsource%3Aefforts%2Cequipment%2Cdashboards%2Cguides%7D')
    const playground = await waitFor(() => screen.getByTestId(TEST_IDS.STREAM_EXCLUDED_PLAYGROUND))
    expect(playground.textContent).toContain('56 playground/sample notes excluded')
    expect(playground.getAttribute('href')).toBe('/journal?q=%3Aplayground%7B%7D')
  })

  it('renders Lazy Body pill on subscribed indexed notes without preview banner and prefetches on hover/focus when online', async () => {
    const mem = new InMemoryStorage()
    setStorageForTesting(mem)
    try {
      await mem.transaction(['notes'], 'readwrite', async (tx) => {
        await tx.readwrite('notes').put({
          id: 'lazy-uuid-1',
          title: 'Helen',
          rawContent: '',
          sourceRevision: 1,
          blocks: {},
          createdAt: Date.now(),
          notebookId: 'notebook/crossfit-girls',
          feedOrigin: 'feed',
          feedSourceId: 'sport-crossfit',
          seedOrigin: 'seed',
          seedChunkId: 'notebook.crossfit-girls',
          retention: 'indexed',
          upstreamStatus: 'live',
        } as Note)
      })
      const prefetchSpy = mock(async (_id: string, _opts?: { storage?: unknown }) => undefined)
      const lazyEntries: Entry[] = [
        {
          id: 'lazy-uuid-1',
          kind: 'note',
          sourceNotebook: 'crossfit-girls',
          sourceNote: 'helen',
          title: 'Helen',
          date: null,
          feedId: 'sport-crossfit',
          seedChunkId: 'notebook.crossfit-girls',
          isRemotePreview: true,
          subscribed: true,
          editable: false,
        },
      ]
      const { engine } = stubEngine(() => lazyEntries)

      render(
        <MemoryRouter initialEntries={['/notes']}>
          <QueriableStreamView
            profile={NOTES_STREAM_PROFILE}
            queryEngine={engine}
            deps={{ loadRemoteRecordDetail: prefetchSpy as never }}
          />
        </MemoryRouter>,
      )

      const pill = await waitFor(() => screen.getByTestId(TEST_IDS.LAZY_BODY_PILL))
      expect(pill.textContent).toContain('Lazy Body')
      expect(screen.queryByTestId('remote-notebook-preview-banner')).toBeNull()

      const row = screen.getByTestId('library-row-note')
      fireEvent.pointerEnter(row)
      await waitFor(() => {
        expect(prefetchSpy).toHaveBeenCalledTimes(1)
        expect(prefetchSpy).toHaveBeenCalledWith('lazy-uuid-1', expect.objectContaining({ storage: expect.any(Object) }))
      })
    } finally {
      resetStorageForTesting()
    }
  })

  it('WW-238 & WW-218: preserves :playground/:journal target heads and omits phantom "1 applied" for shorthand heads', async () => {
    const { engine: pgEngine } = stubEngine((_q, onStages) => {
      onStages?.({ selected: 0, matched: 0 })
      return []
    })
    render(
      <MemoryRouter initialEntries={['/journal?q=%3Aplayground%7B%7D']}>
        <QueriableStreamView profile={JOURNAL_STREAM_PROFILE} queryEngine={pgEngine} />
      </MemoryRouter>,
    )
    await waitFor(() => {
      expect(screen.getByTestId('stream-query-counts').textContent).toBe('0 of 0')
    })
    const pgStatus = screen.getByTestId('stream-query-status').textContent ?? ''
    expect(pgStatus).toContain(':playground')
    expect(pgStatus).not.toContain(':note')
    expect(screen.queryByTestId('stream-query-filters')).toBeNull()

    cleanup()
    const { engine: jrnEngine } = stubEngine((_q, onStages) => {
      onStages?.({ selected: 1, matched: 1 })
      return DATED_NOTE_ENTRIES.slice(0, 1)
    })
    render(
      <MemoryRouter initialEntries={['/journal?q=%3Ajournal+last+2w']}>
        <QueriableStreamView profile={JOURNAL_STREAM_PROFILE} queryEngine={jrnEngine} />
      </MemoryRouter>,
    )
    await waitFor(() => {
      expect(screen.getByTestId('stream-query-counts').textContent).toBe('1 of 1')
    })
    const jrnStatus = screen.getByTestId('stream-query-status').textContent ?? ''
    expect(jrnStatus).toContain(':journal')
    expect(screen.queryByTestId('stream-query-filters')).toBeNull()
  })

  it('WW-225: renders /equipment flat without "by date" or "Undated" bucket unless explicitly grouped', async () => {
    const equipEntries: Entry[] = [
      {
        id: 'equipment/kettlebell',
        kind: 'equipment',
        sourceNotebook: 'equipment',
        sourceNote: 'kettlebell',
        title: 'Kettlebell',
        date: null,
      },
    ]
    const { engine } = stubEngine(() => equipEntries)
    render(
      <MemoryRouter initialEntries={['/equipment']}>
        <QueriableStreamView profile={EQUIPMENT_STREAM_PROFILE} queryEngine={engine} />
      </MemoryRouter>,
    )
    await waitFor(() => {
      expect(screen.getByTestId('stream-query-counts').textContent).toBe('1 equipment item')
    })
    expect(screen.getByTestId('stream-query-status').textContent).not.toContain('by date')
    expect(screen.queryByTestId('date-group-undated')).toBeNull()
    expect(screen.getByTestId(TEST_IDS.STREAM_FLAT_CONTENT)).toBeDefined()
    expect(screen.getByText('Kettlebell')).toBeDefined()

    // Explicit grouping still groups cleanly
    act(() => {
      getActiveStreamBridge()?.setQuery(':equipment{} by {tag}')
    })
    await waitFor(() => {
      expect(screen.getByTestId('stream-query-status').textContent).toContain('by tag')
    })
  })

  it('WW-248: preserves last valid bridge query, exposes draftQuery/queryError, and spaces alert text on invalid WQL', async () => {
    const executedQueries: string[] = []
    const { engine } = stubEngine((q, onStages) => {
      executedQueries.push(q)
      onStages?.({ selected: 2, matched: 2, excludedCatalog: 12 })
      return DATED_NOTE_ENTRIES
    })
    render(
      <MemoryRouter initialEntries={['/notes']}>
        <QueriableStreamView profile={NOTES_STREAM_PROFILE} queryEngine={engine} />
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(screen.getByText('Workout 1')).toBeDefined()
    })

    act(() => {
      getActiveStreamBridge()?.setQuery(':note{tags:strength}')
    })
    await waitFor(() => {
      expect(executedQueries).toContain(':note{tags:strength}')
      expect(getActiveStreamBridge()?.loading).toBe(false)
      expect(getActiveStreamBridge()?.query).toBe(':note{tags:strength}')
      expect(screen.getByTestId('stream-query-status').textContent).toContain('1 filter applied')
    })

    act(() => {
      getActiveStreamBridge()?.setQuery(':note{bad')
    })

    const alert = await waitFor(() => screen.getByTestId('stream-query-error'))
    expect(alert.textContent).toContain('Invalid query — showing previous results (')
    expect(alert.textContent).not.toMatch(/results\(/)
    expect(getActiveStreamBridge()?.query).toBe(':note{tags:strength}')
    expect(getActiveStreamBridge()?.draftQuery).toBe(':note{bad')
    expect(getActiveStreamBridge()?.queryError).toBeTruthy()
    // WW-229: exclusion chips disappear while query is in error state
    expect(screen.queryByTestId('stream-excluded-catalog')).toBeNull()
  })

  it('WW-218: keeps Plan/Journal Agenda time-windowed strip calm without phantom :note, 1 of 2, or 1 applied noise', async () => {
    const { engine } = stubEngine((_q, onStages) => {
      onStages?.({ selected: 2, matched: 1 })
      return DATED_NOTE_ENTRIES.slice(0, 1)
    })
    render(
      <MemoryRouter initialEntries={['/journal?q=%3Anote%7Bowner%3Auser%7D+from+2026-12-01+to+2026-12-31']}>
        <QueriableStreamView profile={JOURNAL_STREAM_PROFILE} queryEngine={engine} />
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('stream-query-counts').textContent).toBe('1 note')
    })
    const statusText = screen.getByTestId('stream-query-status').textContent ?? ''
    expect(statusText).not.toContain(':note')
    expect(statusText).not.toContain(' of ')
    expect(statusText).not.toContain('applied')
    expect(screen.queryByTestId('stream-query-filters')).toBeNull()
  })

  it('WW-262: cold invalid URL query shows accurate default-results banner without duplicated parse text', async () => {
    const { engine } = stubEngine((_q, onStages) => {
      onStages?.({ selected: 2, matched: 2 })
      return DATED_NOTE_ENTRIES
    })
    render(
      <MemoryRouter initialEntries={['/notes?q=%3Anote%7Bbad']}>
        <QueriableStreamView profile={NOTES_STREAM_PROFILE} queryEngine={engine} />
      </MemoryRouter>,
    )

    const alert = await waitFor(() => screen.getByTestId('stream-query-error'))
    expect(alert.textContent).toContain('Invalid URL query — showing default results (Cannot parse ":note{bad"')
    expect(alert.textContent).not.toContain('showing previous results')
    expect(alert.textContent).not.toContain("Couldn't parse")
  })

  it('preserves location.state (__peekPushed) across replace: true layout and month updates', async () => {
    const { engine } = stubEngine(() => DATED_NOTE_ENTRIES)
    let observedState: unknown = null
    let observedSearch = ''
    function StateProbe() {
      const loc = useLocation()
      observedState = loc.state
      observedSearch = loc.search
      return null
    }

    render(
      <MemoryRouter
        initialEntries={[
          {
            pathname: '/journal',
            search: '?layout=agenda&month=2026-12&peek=note:n-1',
            state: { __peekPushed: true },
          },
        ]}
      >
        <StateProbe />
        <QueriableStreamView profile={JOURNAL_STREAM_PROFILE} queryEngine={engine} />
      </MemoryRouter>,
    )

    await waitFor(() => expect(getActiveStreamBridge()).not.toBeNull())

    act(() => {
      getActiveStreamBridge()?.setLayout('cards')
    })
    await waitFor(() => expect(observedSearch).toContain('layout=cards'))
    expect(observedState).toEqual({ __peekPushed: true })

    act(() => {
      getActiveStreamBridge()?.setMonth('2026-11')
    })
    await waitFor(() => expect(observedSearch).toContain('month=2026-11'))
    expect(observedState).toEqual({ __peekPushed: true })
  })

  it('renders StreamFeed item titles as direct <Link> anchors (never title-click Peek buttons)', async () => {
    const { engine } = stubEngine(() => DATED_NOTE_ENTRIES)
    render(
      <MemoryRouter initialEntries={['/notes?layout=feed']}>
        <QueriableStreamView profile={NOTES_STREAM_PROFILE} queryEngine={engine} />
      </MemoryRouter>,
    )

    await waitFor(() => expect(screen.getByTestId('stream-feed')).toBeDefined())
    const firstTitle = DATED_NOTE_ENTRIES[0]!.title
    const titleLink = screen.getByRole('link', { name: firstTitle })
    expect(titleLink.tagName).toBe('A')
    expect(titleLink.getAttribute('href')).toContain('/note/')
  })
})
