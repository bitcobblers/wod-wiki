/**
 * useExplorerQueryState — URL ↔ WQL string state for the Analytics Explorer
 * route (string-state rework, wayfinder ticket 013; option-A URL contract).
 *
 * Asserts: defaults land, q hydrates draft + submitted, edits replace q in
 * place (one scratch entry per editing spell), submit() converts the entry
 * into the deliberate checkpoint and refuses invalid queries, back/forward
 * restores and re-submits across checkpoints, weeks round-trips with
 * replace semantics, no-op edits never touch the URL.
 */

import { afterEach, describe, expect, it } from 'bun:test'

import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { parseQuery } from '@bitcobblers/wod-wiki-engine'
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom'
import {
  useExplorerQueryState,
  DEFAULT_EXPLORER_QUERY,
  type ExplorerQueryState,
} from './useExplorerQueryState'

afterEach(cleanup)

let captured: ExplorerQueryState
let capturedNavigate: ReturnType<typeof useNavigate>

function Probe({ defaultQuery }: { defaultQuery?: string } = {}) {
  captured = useExplorerQueryState(
    defaultQuery ? { defaultQuery, runOnLanding: true } : {},
  )
  capturedNavigate = useNavigate()
  const location = useLocation()
  return (
    <div>
      <output data-testid="search">{location.search}</output>
      <output data-testid="pathname">{location.pathname}</output>
      <output data-testid="draft">{captured.draft}</output>
      <output data-testid="submitted">{captured.submitted}</output>
      <output data-testid="weeks">{captured.weeks}</output>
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

const draft = () => screen.getByTestId('draft').textContent
const search = () => screen.getByTestId('search').textContent ?? ''
const qParam = () => new URLSearchParams(search()).get('q') ?? ''
const submitted = () => screen.getByTestId('submitted').textContent ?? ''
const weeks = () => screen.getByTestId('weeks').textContent ?? ''

const AGG = 'sum:totalVolume{discipline:strength} by {week}'

describe('useExplorerQueryState', () => {
  it('falls back to explorer defaults when no params are present', () => {
    renderAt(['/dashboards'])
    expect(draft()).toBe(DEFAULT_EXPLORER_QUERY)
    expect(submitted()).toBe('')
    expect(weeks()).toBe('all')
  })

  it('hydrates the draft and the submitted snapshot from the q parameter on mount', () => {
    renderAt([`/dashboards?q=${encodeURIComponent(AGG)}`])
    expect(draft()).toBe(AGG)
    expect(submitted()).toBe(AGG)
  })

  it('serializes draft edits into the q parameter', async () => {
    renderAt(['/dashboards'])
    act(() => captured.setDraft('sum:tis{}'))
    await waitFor(() => expect(qParam()).toBe('sum:tis{}'))
  })

  it('replaces the URL within an editing spell — one scratch entry, no per-keystroke history', async () => {
    renderAt(['/elsewhere', '/dashboards'], 1)

    act(() => captured.setDraft('sum:tis{}'))
    await waitFor(() => expect(qParam()).toBe('sum:tis{}'))
    act(() => captured.setDraft('sum:tis{} by {week}'))
    await waitFor(() => expect(qParam()).toBe('sum:tis{} by {week}'))

    // Both edits collapsed into one scratch entry: a single Back reaches the
    // pristine landing (restore semantics), a second leaves the explorer.
    act(() => { void capturedNavigate(-1) })
    await waitFor(() => expect(draft()).toBe(DEFAULT_EXPLORER_QUERY))
    expect(submitted()).toBe('')
    act(() => { void capturedNavigate(-1) })
    await waitFor(() => expect(screen.getByTestId('pathname').textContent).toBe('/elsewhere'))
  })

  it('keeps submitted untouched while editing; submit() snaps the current draft as the checkpoint', async () => {
    renderAt(['/elsewhere', '/dashboards'], 1)
    act(() => captured.setDraft('sum:tis{}'))
    await waitFor(() => expect(qParam()).toBe('sum:tis{}'))
    // Editing the draft must not run anything.
    expect(submitted()).toBe('')

    act(() => captured.submit())
    expect(submitted()).toBe('sum:tis{}')
    // The checkpoint converts the scratch entry in place: the URL is unchanged…
    expect(qParam()).toBe('sum:tis{}')
    // …and Back reaches the pristine landing instead of a junk draft entry.
    act(() => { void capturedNavigate(-1) })
    await waitFor(() => expect(draft()).toBe(DEFAULT_EXPLORER_QUERY))
    expect(submitted()).toBe('')
  })

  it('refuses invalid queries: submit() neither runs nor rewrites the URL', async () => {
    renderAt(['/dashboards'])
    const searchBefore = search()

    act(() => captured.submit('sum:'))
    expect(submitted()).toBe('')
    expect(search()).toBe(searchBefore)
  })

  it('submit(wql) snaps an explicit query (sidebar / examples path)', async () => {
    renderAt(['/dashboards'])
    act(() => {
      captured.setDraft('sum:sessionLoad{}')
      captured.submit('sum:sessionLoad{}')
    })
    await waitFor(() => expect(qParam()).toBe('sum:sessionLoad{}'))
    expect(submitted()).toBe('sum:sessionLoad{}')
  })

  it('restores the exact query state on browser back/forward and re-submits it', async () => {
    renderAt(['/dashboards'])

    // State A must differ from the seeded default — an edit to the default's
    // own WQL is a no-op and writes no URL.
    act(() => {
      captured.setDraft('sum:sessionLoad{}')
      captured.submit('sum:sessionLoad{}')
    })
    await waitFor(() => expect(qParam()).toBe('sum:sessionLoad{}'))

    // The edit after checkpoint A opens the scratch spell; the URL mirrors
    // the draft, but the run snapshot is still A.
    act(() => captured.setDraft('sum:tis{}'))
    await waitFor(() => expect(qParam()).toBe('sum:tis{}'))
    expect(draft()).toBe('sum:tis{}')
    expect(submitted()).toBe('sum:sessionLoad{}')

    // Forward scratch spell collapsed on submit: Back lands on the A checkpoint…
    act(() => captured.submit())
    await waitFor(() => expect(submitted()).toBe('sum:tis{}'))
    act(() => { void capturedNavigate(-1) })
    await waitFor(() => expect(draft()).toBe('sum:sessionLoad{}'))
    // …and popstate re-submits the restored query (legacy behavior).
    await waitFor(() => expect(submitted()).toBe('sum:sessionLoad{}'))

    // Forward returns to the B checkpoint and re-runs it.
    act(() => { void capturedNavigate(1) })
    await waitFor(() => expect(draft()).toBe('sum:tis{}'))
    await waitFor(() => expect(submitted()).toBe('sum:tis{}'))
  })

  it('an unsubmitted editing spell restores as a draft without re-running the previous checkpoint', async () => {
    renderAt(['/dashboards'])

    act(() => {
      captured.setDraft('sum:sessionLoad{}')
      captured.submit('sum:sessionLoad{}')
    })
    await waitFor(() => expect(submitted()).toBe('sum:sessionLoad{}'))

    // Edit but never run, then go back: the checkpoint is one entry behind.
    act(() => captured.setDraft('sum:tis{}'))
    await waitFor(() => expect(qParam()).toBe('sum:tis{}'))
    act(() => { void capturedNavigate(-1) })
    await waitFor(() => expect(draft()).toBe('sum:sessionLoad{}'))
    await waitFor(() => expect(submitted()).toBe('sum:sessionLoad{}'))
  })

  it('setWeeks writes ?weeks= with history replace, preserving q', async () => {
    renderAt(['/elsewhere', `/dashboards?q=${encodeURIComponent(AGG)}`], 1)

    act(() => captured.setWeeks(8))
    await waitFor(() => expect(weeks()).toBe('8'))
    expect(qParam()).toBe(AGG)

    // Replace semantics: back leaves the page instead of undoing the range change.
    act(() => { void capturedNavigate(-1) })
    await waitFor(() => expect(screen.getByTestId('pathname').textContent).toBe('/elsewhere'))
  })

  it('parses weeks from the URL and falls back to all for invalid values', () => {
    renderAt(['/dashboards?weeks=4'])
    expect(weeks()).toBe('4')
    cleanup()
    renderAt(['/dashboards?weeks=all'])
    expect(weeks()).toBe('all')
    cleanup()
    renderAt(['/dashboards?weeks=7'])
    expect(weeks()).toBe('all')
  })

  it('keeps a no-op edit without pushing a history entry', async () => {
    renderAt(['/dashboards'])
    const searchBefore = search()

    act(() => captured.setDraft(DEFAULT_EXPLORER_QUERY))

    expect(draft()).toBe(DEFAULT_EXPLORER_QUERY)
    await act(async () => {})
    expect(search()).toBe(searchBefore)
  })

  it('preserves an unparseable ?q= in draft and invalidUrlQuery while keeping submitted valid, and revertDraft restores cleanly', () => {
    renderAt([`/dashboards?q=${encodeURIComponent('sum:tis{} )))garbage((((')}`])
    expect(draft()).toBe('sum:tis{} )))garbage((((')
    expect(captured.invalidUrlQuery).toBe('sum:tis{} )))garbage((((')
    expect(submitted()).toBe('')

    act(() => captured.revertDraft())
    expect(draft()).toBe(DEFAULT_EXPLORER_QUERY)
    expect(captured.invalidUrlQuery).toBeNull()
    expect(qParam()).toBe('')
  })

  it('revertDraft restores the last valid submitted query after editing into an invalid draft', async () => {
    renderAt(['/dashboards'])
    act(() => {
      captured.setDraft('sum:tis{}')
      captured.submit('sum:tis{}')
    })
    await waitFor(() => expect(submitted()).toBe('sum:tis{}'))

    act(() => captured.setDraft('sum:'))
    expect(draft()).toBe('sum:')
    expect(submitted()).toBe('sum:tis{}')

    act(() => captured.revertDraft())
    expect(draft()).toBe('sum:tis{}')
    expect(submitted()).toBe('sum:tis{}')
    expect(qParam()).toBe('sum:tis{}')
  })

  it('WW-396: keeps an unparseable draft when the router echoes the last valid write with no delay', async () => {
    renderAt(['/dashboards'])
    const typed = 'sum:totalVolume{} by {w'
    expect(parseQuery(typed).error).toBeTruthy()

    act(() => {
      captured.setDraft('sum:sessionLoad{}')
      captured.setDraft(typed)
    })

    await waitFor(() => expect(qParam()).toBe('sum:sessionLoad{}'))
    await act(async () => {})
    expect(draft()).toBe(typed)
  })

  it('re-seeds a bare landing when the landing default changes', async () => {
    renderAt(['/dashboards'])
    expect(draft()).toBe(DEFAULT_EXPLORER_QUERY)
    cleanup()

    // A changed default (the surface's own query settings saved one) applies
    // to a landing with no `?q=` of its own.
    const { rerender } = render(
      <MemoryRouter initialEntries={['/dashboards']}>
        <Probe defaultQuery="sum:totalVolume{}" />
      </MemoryRouter>,
    )
    rerender(
      <MemoryRouter initialEntries={['/dashboards']}>
        <Probe defaultQuery="sum:sessionLoad{}" />
      </MemoryRouter>,
    )
    await waitFor(() => expect(draft()).toBe('sum:sessionLoad{}'))
  })

  it('leaves an explicit q alone when the landing default changes', async () => {
    const q = 'sum:tis{}'
    const { rerender } = render(
      <MemoryRouter initialEntries={[`/dashboards?q=${encodeURIComponent(q)}`]}>
        <Probe defaultQuery="sum:totalVolume{}" />
      </MemoryRouter>,
    )
    expect(draft()).toBe(q)

    rerender(
      <MemoryRouter initialEntries={[`/dashboards?q=${encodeURIComponent(q)}`]}>
        <Probe defaultQuery="sum:sessionLoad{}" />
      </MemoryRouter>,
    )
    await act(async () => {})
    expect(draft()).toBe(q)
  })

  it('WW-211: preserves ?weeks= when setWeeks, setDraft, and submit run in one synchronous tick on fresh /dashboards', async () => {
    renderAt(['/dashboards'])
    act(() => {
      captured.setWeeks(8)
      captured.setDraft('sum:totalReps{} by {week}')
      captured.submit('sum:totalReps{} by {week}')
    })

    await waitFor(() => {
      const sp = new URLSearchParams(search())
      expect(sp.get('weeks')).toBe('8')
      expect(sp.get('q')).toBe('sum:totalReps{} by {week}')
    })
    expect(weeks()).toBe('8')
    expect(submitted()).toBe('sum:totalReps{} by {week}')
  })

  it('WW-211: preserves ?weeks= when submitting the landing default query in the same tick', async () => {
    renderAt(['/dashboards'])
    act(() => {
      captured.setWeeks(4)
      captured.setDraft(DEFAULT_EXPLORER_QUERY)
      captured.submit(DEFAULT_EXPLORER_QUERY)
    })

    await waitFor(() => {
      const sp = new URLSearchParams(search())
      expect(sp.get('weeks')).toBe('4')
      expect(sp.get('q')).toBe(DEFAULT_EXPLORER_QUERY)
    })
    expect(weeks()).toBe('4')
  })
})
