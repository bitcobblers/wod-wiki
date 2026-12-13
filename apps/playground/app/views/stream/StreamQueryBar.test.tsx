/**
 * StreamQueryBar — the header query bar's observable contract.
 *
 * 1. The bar hosts the shared compact WqlComposer: no header-local draft
 *    parser, no separate scope dropdown — scope favorites flow into the
 *    composer as preferredChoices and kind/target/scope editing happens in
 *    the composer's one searchable picker.
 * 2. Typing resolves synchronously through onQueryChange: valid filter
 *    fragments emit the resolved query, invalid text emits its exact draft.
 * 3. The compact mobile row opens the command palette in WQL mode seeded
 *    with the current query; Apply writes the composed WQL back through
 *    onQueryChange.
 */
import { describe, it, expect, beforeEach, afterEach } from 'bun:test'
import type { ReactElement } from 'react'
import { render, screen, fireEvent, cleanup, act, waitFor } from '@testing-library/react'
import { EditorView } from '@codemirror/view'
import { MemoryRouter } from 'react-router-dom'
import { TEST_IDS } from '@/lib/testIds'
import { InMemoryStorage, resetStorageForTesting, setStorageForTesting } from '@/services/storage'
import { StreamQueryBar } from './StreamQueryBar'
import { publishStreamResults } from './streamResults'
import { usePaletteStore } from '@/components/organisms/command-palette/palette-store'

let lastQuery = ''

const noopExecute = (() => Promise.resolve({})) as never

function Bar(props: Partial<Parameters<typeof StreamQueryBar>[0]> = {}) {
  return (
    <MemoryRouter>
      <StreamQueryBar
        query=':note{source:journal,text:"deadlift"} last 2w'
        onQueryChange={(w) => {
          lastQuery = w
        }}
        scopeOptions={['journal', 'collections']}
        execute={noopExecute}
        {...props}
      />
    </MemoryRouter>
  )
}

beforeEach(() => {
  lastQuery = ''
  usePaletteStore.setState({ isOpen: false, request: null, _resolve: null })
})

afterEach(cleanup)

describe('StreamQueryBar', () => {
  it('hosts the shared composer — no separate scope dropdown or draft input', () => {
    render(<Bar />)
    expect(screen.getByTestId('stream-query-bar')).toBeDefined()
    expect(screen.getByTestId('token-slot-source')).toBeDefined()
    expect(screen.getByTestId('wql-scope-toggle')).toBeDefined()
    expect(screen.queryByRole('menu')).toBeNull()
    expect(screen.queryByTestId('stream-query-type')).toBeNull()
  })

  it('emits the resolved query synchronously when a filter fragment is typed', () => {
    render(<Bar />)
    fireEvent.click(screen.getByTestId('wql-scope-toggle'))
    const cm = EditorView.findFromDOM(screen.getByTestId('wql-text-input'))!
    act(() => {
      cm.dispatch({ changes: { from: 0, to: cm.state.doc.length, insert: ':note{source:journal,tags:strength} last 2w' } })
    })
    // Same parsing as the dialog: the fragment becomes a real clause while
    // the scope filter and window survive untouched.
    expect(lastQuery).toContain('tags:strength')
    expect(lastQuery).toContain('source:journal')
    expect(lastQuery).toContain('last 2w')
  })

  it('emits invalid text unchanged — no parse attempt, no default pills', () => {
    render(<Bar />)
    fireEvent.click(screen.getByTestId('wql-scope-toggle'))
    const cm = EditorView.findFromDOM(screen.getByTestId('wql-text-input'))!
    act(() => {
      cm.dispatch({ changes: { from: 0, to: cm.state.doc.length, insert: ':note{oops' } })
    })
    expect(lastQuery).toBe(':note{oops')
  })

  it('does not open the command palette on a plain bar click', () => {
    render(<Bar />)
    fireEvent.click(screen.getByTestId('stream-query-bar'))
    expect(usePaletteStore.getState().isOpen).toBe(false)
  })

  it('compact variant summarizes the query and opens the palette on tap', () => {
    render(<Bar compact />)
    const summary = screen.getByTestId('stream-query-summary')
    expect(summary.textContent).toBe('Journal · "deadlift" · Last 2w')
    expect(summary.getAttribute('data-wql')).toBe(':note{source:journal,text:"deadlift"} last 2w')
    fireEvent.click(screen.getByTestId('stream-query-bar'))
    expect(usePaletteStore.getState().isOpen).toBe(true)
    expect(usePaletteStore.getState().request?.wql?.hideResults).toBe(true)
  })

  it('compact dock summarizes the route default when the draft is empty', () => {
    render(<Bar compact query="" defaultQuery=":note{source:journal} last 2w" />)
    const summary = screen.getByTestId('stream-query-summary')
    expect(summary.textContent).toBe('Journal · Last 2w')
    expect(summary.getAttribute('data-wql')).toBe(':note{source:journal} last 2w')
  })

  it('hides structural boilerplate pills (kind, target, route-implied source) at rest and exposes guided FacetProperties in the mobile filter sheet', async () => {
    setStorageForTesting(new InMemoryStorage())
    try {
      publishStreamResults({
        pathname: '/efforts',
        query: ':effort',
        entries: [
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
              intensityTier: 'heavy',
              registrySource: 'canonical',
            },
          },
        ],
      })

      render(
        <MemoryRouter initialEntries={['/efforts']}>
          <StreamQueryBar
            query=":effort"
            defaultQuery=":effort"
            onQueryChange={(w) => {
              lastQuery = w
            }}
            scopeOptions={[]}
            execute={noopExecute}
            hasAppliedFilters={false}
            activeFilterCount={0}
          />
        </MemoryRouter>,
      )

      // Structural boilerplate pills hidden at rest and unified Composer | WQL controls present
      expect(screen.queryByTestId('token-slot-kind')).toBeNull()
      expect(screen.queryByTestId('token-slot-target')).toBeNull()
      expect(screen.queryByTestId(TEST_IDS.STREAM_FACET_FILTER_BADGE)).toBeNull()
      expect(screen.getByTestId('wql-inline-text-input')).toBeDefined()
      expect(screen.getByTestId('wql-mode-toggle')).toBeDefined()
      expect(screen.getByTestId('wql-mode-composer')).toBeDefined()
      expect(screen.getByTestId('wql-scope-toggle')).toBeDefined()

      // Switch to mobile Filter Sheet and render its guided FacetProperties header
      cleanup()
      render(<Bar compact query=":effort" defaultQuery=":effort" />)
      fireEvent.click(screen.getByTestId('stream-query-bar'))
      const req = usePaletteStore.getState().request
      expect(req?.wql?.hideResults).toBe(true)
      expect(typeof req?.header).toBe('function')

      const renderHeader = req!.header as (ctx: { query: string; onQueryChange: (w: string) => void }) => ReactElement
      render(
        <MemoryRouter initialEntries={['/efforts']}>
          {renderHeader({
            query: ':effort',
            onQueryChange: (w) => {
              lastQuery = w
            },
          })}
        </MemoryRouter>,
      )

      expect(screen.getByTestId(TEST_IDS.STREAM_MOBILE_FACETS)).toBeDefined()
      // "Edit in WQL bar" is retired from FacetProperties
      expect(screen.queryByText('Edit in WQL bar')).toBeNull()
      expect(screen.queryByTestId('conditions-jump-wql-text')).toBeNull()

      // Open Discipline accordion and verify explicit Include / Exclude / Off pills
      const disciplineSection = screen.getByTestId('conditions-section-discipline')
      const trigger = disciplineSection.querySelector('button')!
      if (trigger.getAttribute('aria-expanded') === 'false') {
        fireEvent.click(trigger)
      }

      const includePill = await waitFor(() =>
        screen.getByTestId(`${TEST_IDS.FACET_PILL_INCLUDE}-discipline:strength`),
      )
      const excludePill = screen.getByTestId(`${TEST_IDS.FACET_PILL_EXCLUDE}-discipline:strength`)
      const offPill = screen.getByTestId(`${TEST_IDS.FACET_PILL_OFF}-discipline:strength`)
      expect(includePill.textContent).toBe('Include')
      expect(excludePill.textContent).toBe('Exclude')
      expect(offPill.textContent).toBe('Off')

      fireEvent.click(includePill)
      expect(lastQuery).toContain('discipline:strength')

      fireEvent.click(excludePill)
      expect(lastQuery).toContain('!discipline:strength')

      // Freeform input keeps mobile 44px touch target class
      const textInput = screen.getByTestId('conditions-input-text')
      expect(textInput.className).toContain('max-lg:min-h-11')
    } finally {
      resetStorageForTesting()
    }
  })

  it('embeds guided FacetProperties inside the mobile filter sheet header', () => {
    render(<Bar compact hasAppliedFilters activeFilterCount={2} />)
    expect(screen.getByTestId(TEST_IDS.STREAM_FACET_FILTER_BADGE).textContent).toBe('2')
    fireEvent.click(screen.getByTestId('stream-query-bar'))
    const req = usePaletteStore.getState().request
    expect(req?.wql?.hideResults).toBe(true)
    expect(req?.header).toBeDefined()
  })

  it('WW-171: hides route-implied result:<uuid> clause pill and omits raw UUID from compact mobile summary', () => {
    const uuid = 'a1b2c3d4-e5f6-7890-abcd-ef1234567890'
    const defaultQuery = `:session{result:${uuid}}`
    render(<Bar query={defaultQuery} defaultQuery={defaultQuery} />)
    expect(screen.queryByTestId('token-slot-result')).toBeNull()
    expect(screen.getByTestId('stream-query-bar').textContent).not.toContain(uuid)

    cleanup()
    render(<Bar compact query={`:session{result:${uuid},effort:pull-ups}`} defaultQuery={defaultQuery} />)
    const summary = screen.getByTestId('stream-query-summary')
    expect(summary.textContent).not.toContain(uuid)
    expect(summary.textContent).toContain('pull-ups')
  })

  it('WW-191: hides route-implied owner:user pill on /pages and omits Owner:user from compact summary', () => {
    render(<Bar query=":page{owner:user}" defaultQuery=":page{owner:user}" />)
    expect(screen.queryByTestId('token-slot-owner')).toBeNull()

    cleanup()
    render(<Bar compact query=":page{owner:user}" defaultQuery=":page{owner:user}" />)
    const summary = screen.getByTestId('stream-query-summary')
    expect(summary.textContent).toBe('Pages')
    expect(summary.textContent).not.toContain('user')
  })

  it('WW-249: hides route-implied notebook chip on /notebook/:slug and omits raw slug from compact summary', () => {
    const defaultQuery = ':note{notebook:week-4-heavy-day}'
    render(<Bar query={defaultQuery} defaultQuery={defaultQuery} />)
    expect(screen.queryByTestId('token-slot-notebook')).toBeNull()
    expect(screen.getByTestId('stream-query-bar').textContent).not.toContain('week-4-heavy-day')

    cleanup()
    render(<Bar compact query=":note{notebook:week-4-heavy-day,tags:strength}" defaultQuery={defaultQuery} />)
    const summary = screen.getByTestId('stream-query-summary')
    expect(summary.textContent).not.toContain('week-4-heavy-day')
    expect(summary.textContent).toContain('strength')
  })

  it('WW-249: renders live notebook display title when notebook filter is visible and updates after rename', async () => {
    const { clearResolvedNotebookTitles, registerNotebookTitle } = await import('@/lib/notebookTitleStore')
    clearResolvedNotebookTitles()
    try {
      registerNotebookTitle('week-4-heavy-day', 'Week 4 Heavy Day')
      render(<Bar query=":note{notebook:week-4-heavy-day}" defaultQuery=":note{}" />)
      expect(screen.getByTestId('token-slot-value-notebook').textContent).toBe('Week 4 Heavy Day')

      act(() => {
        registerNotebookTitle('week-4-heavy-day', 'Week 4 Heavy Day (Renamed)')
      })
      expect(screen.getByTestId('token-slot-value-notebook').textContent).toBe('Week 4 Heavy Day (Renamed)')

      cleanup()
      render(<Bar compact query=":note{notebook:week-4-heavy-day}" defaultQuery=":note{}" />)
      expect(screen.getByTestId('stream-query-summary').textContent).toBe('Week 4 Heavy Day (Renamed)')
    } finally {
      cleanup()
      clearResolvedNotebookTitles()
    }
  })
})
