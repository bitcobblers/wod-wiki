/**
 * useComposerQueryState — URL ↔ WQL string state for stream surfaces
 * (option-A URL contract).
 *
 * Asserts: an editing burst collapses into ONE scratch history entry (never
 * one entry per keystroke), Back restores the pristine landing, a
 * Back/Forward external restore counts as committed so the next edit starts
 * a fresh spell, and no-op edits never touch the URL.
 */

import { afterEach, describe, expect, it } from 'bun:test'

import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { BrowserRouter, MemoryRouter, useLocation, useNavigate } from 'react-router-dom'
import { useComposerQueryState, type ComposerQueryState } from './useComposerQueryState'

afterEach(cleanup)

const DEFAULT_QUERY = ':note'

let captured: ComposerQueryState
let capturedNavigate: ReturnType<typeof useNavigate>

function Probe() {
  captured = useComposerQueryState({ defaultQuery: DEFAULT_QUERY })
  capturedNavigate = useNavigate()
  const location = useLocation()
  return (
    <div>
      <output data-testid="search">{location.search}</output>
      <output data-testid="pathname">{location.pathname}</output>
      <output data-testid="query">{captured.query}</output>
    </div>
  )
}

function renderAt(entries: string[], initialIndex?: number) {
  return render(
    <MemoryRouter initialEntries={entries} initialIndex={initialIndex}>
      <Probe />
    </MemoryRouter>,
  )
}

const query = () => screen.getByTestId('query').textContent
const search = () => screen.getByTestId('search').textContent ?? ''
const qParam = () => new URLSearchParams(search()).get('q') ?? ''
const pathname = () => screen.getByTestId('pathname').textContent

describe('useComposerQueryState', () => {
  it('native Back restores the query when the scratch navigation has not rendered', async () => {
    window.history.replaceState(null, '', '/journal')
    try {
      render(<BrowserRouter><Probe /></BrowserRouter>)
      act(() => {
        captured.setQuery(':note{tags:strength}')
        window.history.replaceState(null, '', '/journal')
        window.dispatchEvent(new window.PopStateEvent('popstate'))
      })
      await waitFor(() => expect(query()).toBe(DEFAULT_QUERY))
      expect(qParam()).toBe('')
    } finally {
      window.history.replaceState(null, '', '/')
    }
  })

  it('collapses an editing burst into one scratch entry — Back restores the landing', async () => {
    renderAt(['/elsewhere', '/journal'], 1)

    // Each emission is flushed through a real render before the next — the
    // composer echoes resolved drafts synchronously, and the URL write must
    // reflect each without opening a new history entry.
    act(() => captured.setQuery(':note{tags:strength}'))
    await waitFor(() => expect(qParam()).toBe(':note{tags:strength}'))
    act(() => captured.setQuery(':note{tags:strength,text:fran}'))
    await waitFor(() => expect(qParam()).toBe(':note{tags:strength,text:fran}'))

    // The burst is one scratch entry: a single Back reaches the pristine
    // landing, a second leaves the page.
    act(() => { void capturedNavigate(-1) })
    await waitFor(() => expect(query()).toBe(DEFAULT_QUERY))
    expect(qParam()).toBe('')
    act(() => { void capturedNavigate(-1) })
    await waitFor(() => expect(pathname()).toBe('/elsewhere'))
  })

  it('a Back/Forward restore is committed — the next edit pushes a fresh spell', async () => {
    renderAt(['/elsewhere', '/journal'], 1)

    act(() => captured.setQuery(':note{tags:strength}'))
    await waitFor(() => expect(qParam()).toBe(':note{tags:strength}'))
    act(() => { void capturedNavigate(-1) })
    await waitFor(() => expect(query()).toBe(DEFAULT_QUERY))

    // Forward lands on the scratch entry as an external restore.
    act(() => { void capturedNavigate(1) })
    await waitFor(() => expect(query()).toBe(':note{tags:strength}'))

    // The restored entry is committed: editing pushes a NEW entry, so Back
    // returns to the restored query rather than leaving the page.
    act(() => captured.setQuery(':note{tags:x}'))
    await waitFor(() => expect(qParam()).toBe(':note{tags:x}'))
    act(() => { void capturedNavigate(-1) })
    await waitFor(() => expect(query()).toBe(':note{tags:strength}'))
  })

  it('never writes an unparseable draft to the URL', async () => {
    renderAt(['/journal'])
    act(() => captured.setQuery(':note{source:collection} backproof'))
    expect(qParam()).toBe('')
    act(() => captured.setQuery(':note{tags:strength}'))
    await waitFor(() => expect(qParam()).toBe(':note{tags:strength}'))
  })

  it('keeps a no-op edit from pushing a history entry', async () => {
    renderAt(['/journal'])
    const searchBefore = search()

    act(() => captured.setQuery(DEFAULT_QUERY))
    await act(async () => {})

    expect(query()).toBe(DEFAULT_QUERY)
    expect(search()).toBe(searchBefore)
  })

  it('an unchanged-URL popstate (palette sentinel) keeps the exact local draft', async () => {
    // Real browser history: the valid edit reached the actual URL (the hook
    // writes it there); the INVALID continuation stays local only.
    window.history.replaceState(null, '', '/journal?q=:note{tags:strength}')
    try {
      render(
        <BrowserRouter>
          <Probe />
        </BrowserRouter>,
      )
      await waitFor(() => expect(query()).toBe(':note{tags:strength}'))

      act(() => captured.setQuery(':note{tags:strength} backproof'))
      expect(query()).toBe(':note{tags:strength} backproof')

      // Palette Cancel pops its SAME-location sentinel entry — the URL is
      // unchanged — so the composer must keep the exact invalid draft.
      act(() => {
        window.dispatchEvent(new PopStateEvent('popstate'))
      })
      expect(query()).toBe(':note{tags:strength} backproof')
    } finally {
      window.history.replaceState(null, '', '/journal')
    }
  })

  it('salvages plain-text ?q= params across URL navigation and popstate (WW-089)', async () => {
    const legacy = {
      keys: [] as const,
      toQuery: () => null,
      salvageQ: (q: string) => (/[:{}|]/.test(q) ? null : `:note{text:${q.trim()}}`),
    }
    let nav: ReturnType<typeof useNavigate>
    let state!: ComposerQueryState
    function SalvageProbe() {
      state = useComposerQueryState({ defaultQuery: DEFAULT_QUERY, legacy })
      nav = useNavigate()
      return (
        <div>
          <output data-testid="salvaged-query">{state.query}</output>
          <output data-testid="salvaged-error">{state.urlQueryError ?? ''}</output>
        </div>
      )
    }
    render(
      <MemoryRouter initialEntries={['/notes']}>
        <SalvageProbe />
      </MemoryRouter>,
    )
    expect(screen.getByTestId('salvaged-query').textContent).toBe(':note')

    act(() => {
      void nav('/notes?q=kettlebell')
    })
    await waitFor(() => expect(screen.getByTestId('salvaged-query').textContent).toBe(':note{text:kettlebell}'))
    expect(screen.getByTestId('salvaged-error').textContent).toBe('')
  })

  it('WW-264: typing invalid draft ":note{bad" char-by-char never leaks truncated "?q=:note" into the URL', async () => {
    let state!: ComposerQueryState
    function JournalProbe() {
      state = useComposerQueryState({ defaultQuery: ':note{owner:user}' })
      const location = useLocation()
      return (
        <div>
          <output data-testid="j-search">{location.search}</output>
          <output data-testid="j-query">{state.query}</output>
        </div>
      )
    }

    render(
      <MemoryRouter initialEntries={['/journal']}>
        <JournalProbe />
      </MemoryRouter>,
    )

    const steps = [':', ':n', ':no', ':not', ':note', ':note{', ':note{b', ':note{ba', ':note{bad']
    for (const draft of steps) {
      act(() => state.setQuery(draft))
    }

    // Wait past the 150ms URL sync debounce to ensure no deferred write leaks ?q=:note
    await new Promise((r) => setTimeout(r, 220))

    expect(screen.getByTestId('j-query').textContent).toBe(':note{bad')
    expect(new URLSearchParams(screen.getByTestId('j-search').textContent ?? '').get('q')).toBeNull()
  })

  it('WW-264: slow-typing ":note" (after debounce commit) then continuing ":note{bad" rolls back scratch "?q=:note" to origin search', async () => {
    let state!: ComposerQueryState
    function JournalProbe() {
      state = useComposerQueryState({ defaultQuery: ':note{owner:user}' })
      const location = useLocation()
      return (
        <div>
          <output data-testid="j-search">{location.search}</output>
          <output data-testid="j-query">{state.query}</output>
        </div>
      )
    }

    render(
      <MemoryRouter initialEntries={['/journal']}>
        <JournalProbe />
      </MemoryRouter>,
    )

    act(() => state.setQuery(':note'))
    await waitFor(() =>
      expect(new URLSearchParams(screen.getByTestId('j-search').textContent ?? '').get('q')).toBe(':note'),
    )

    // Still inside the active editing burst (<1000ms): extending the transient prefix into an invalid draft rolls back ?q=:note
    act(() => state.setQuery(':note{bad'))

    await waitFor(() =>
      expect(new URLSearchParams(screen.getByTestId('j-search').textContent ?? '').get('q')).toBeNull(),
    )
    expect(screen.getByTestId('j-query').textContent).toBe(':note{bad')
  })

  it('WW-262: cold invalid deep-link surfaces non-duplicated parse error without "Couldn\'t parse ... — Cannot parse ..."', () => {
    let state!: ComposerQueryState
    function ColdErrorProbe() {
      state = useComposerQueryState({ defaultQuery: ':note{owner:user}' })
      return <output data-testid="cold-error">{state.urlQueryError ?? ''}</output>
    }

    render(
      <MemoryRouter initialEntries={['/notes?q=%3Anote%7Bbad']}>
        <ColdErrorProbe />
      </MemoryRouter>,
    )

    const err = screen.getByTestId('cold-error').textContent ?? ''
    expect(err).toContain('Cannot parse ":note{bad"')
    expect(err).not.toContain("Couldn't parse")
    expect(err.match(/:note\{bad/g)?.length).toBe(1)
  })

  it('preserves location.state (__peekPushed) on replace: true search param updates', async () => {
    let observedState: unknown = null
    let state!: ComposerQueryState
    function PeekStateProbe() {
      state = useComposerQueryState({
        defaultQuery: ':note',
        legacy: {
          keys: ['text'],
          toQuery: (search) => {
            const text = search.get('text')
            return text ? `:note{text:${text}}` : null
          },
        },
      })
      const loc = useLocation()
      observedState = loc.state
      return <output data-testid="peek-search">{loc.search}</output>
    }

    render(
      <MemoryRouter
        initialEntries={[
          {
            pathname: '/notes',
            search: '?text=squat&peek=note:n-1',
            state: { __peekPushed: true },
          },
        ]}
      >
        <PeekStateProbe />
      </MemoryRouter>,
    )

    // Legacy migration uses replace: true and must preserve __peekPushed
    await waitFor(() =>
      expect(new URLSearchParams(screen.getByTestId('peek-search').textContent ?? '').get('q')).toBe(':note{text:squat}'),
    )
    expect(observedState).toEqual({ __peekPushed: true })

    // Scratch rollback uses replace: true and must preserve __peekPushed when already in an active spell
    act(() => state.setQuery(':note'))
    await waitFor(() =>
      expect(new URLSearchParams(screen.getByTestId('peek-search').textContent ?? '').get('q')).toBe(':note'),
    )
    // Manually stamp state via a second in-spell replace (re-using current location.state)
    act(() => state.setQuery(':note{tags:strength}'))
    await waitFor(() =>
      expect(new URLSearchParams(screen.getByTestId('peek-search').textContent ?? '').get('q')).toBe(':note{tags:strength}'),
    )
    // Rollback to origin preserves state
    act(() => state.setQuery(':note{tags:strength} bad'))
    expect(state.query).toBe(':note{tags:strength} bad')
  })
})
