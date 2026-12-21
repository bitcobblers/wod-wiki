import { describe, it, expect, afterEach } from 'bun:test'
import { act, render, screen, cleanup, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { TEST_IDS } from '@/lib/testIds'
import { LibraryRow } from './LibraryRow'
import type { Entry } from '../../lib/entryMapper'

afterEach(() => {
  cleanup()
})

describe('LibraryRow — field projection adaptation', () => {
  const testEntry: Entry = {
    id: 'test-1',
    kind: 'note',
    sourceNotebook: 'journal',
    sourceNote: 'test-1',
    title: 'Journal Entry Title',
    subtitle: 'Morning Session',
    detail: 'Push-up, Pull-up, Squat',
    date: '2026-09-02',
  }

  it('labels note-kind rows by their source in the All view (playground/guide flavors)', () => {
    render(
      <MemoryRouter>
        <LibraryRow entry={{ ...testEntry, id: 'pg-1', sourceNotebook: 'playground' }} />
      </MemoryRouter>,
    )
    expect(screen.getByText('Playground')).toBeDefined()

    cleanup()
    render(
      <MemoryRouter>
        <LibraryRow entry={{ ...testEntry, id: 'g-1', sourceNotebook: 'guides' }} />
      </MemoryRouter>,
    )
    expect(screen.getByText('Guide')).toBeDefined()

    cleanup()
    render(<MemoryRouter><LibraryRow entry={testEntry} /></MemoryRouter>)
    // Journal notes keep the plain Note label.
    expect(screen.getByText('Note')).toBeDefined()
  })

  it('renders all details when visibleFieldIds is omitted (default behavior)', () => {
    render(
      <MemoryRouter>
        <LibraryRow entry={testEntry} dateLabel="2026-09-02" />
      </MemoryRouter>,
    )

    expect(screen.getByText('Journal Entry Title')).toBeDefined()
    expect(screen.getByText('Morning Session')).toBeDefined()
    expect(screen.getByText('Push-up, Pull-up, Squat')).toBeDefined()
    expect(screen.getByTestId('library-row-date')).toBeDefined()
  })

  it('hides date when date is not in visibleFieldIds', () => {
    render(
      <MemoryRouter>
        <LibraryRow
          entry={testEntry}
          dateLabel="2026-09-02"
          visibleFieldIds={['title', 'sourceNotebook']}
        />
      </MemoryRouter>,
    )

    expect(screen.getByText('Journal Entry Title')).toBeDefined()
    expect(screen.queryByTestId('library-row-date')).toBeNull()
  })

  it('hides subtitle when neither catalog nor protocol is visible', () => {
    render(
      <MemoryRouter>
        <LibraryRow
          entry={testEntry}
          visibleFieldIds={['title', 'excerpt']}
        />
      </MemoryRouter>,
    )

    expect(screen.getByText('Journal Entry Title')).toBeDefined()
    expect(screen.queryByText('Morning Session')).toBeNull()
    expect(screen.getByText('Push-up, Pull-up, Squat')).toBeDefined()
  })

  it('renders new kinds (effort, result, segment)', () => {
    const effortEntry: Entry = {
      id: 'eff-1',
      kind: 'effort',
      sourceNotebook: 'canonical',
      sourceNote: 'eff-1',
      title: 'Thruster',
      date: null,
    }

    render(
      <MemoryRouter>
        <LibraryRow entry={effortEntry} />
      </MemoryRouter>,
    )

    expect(screen.getByText('Thruster')).toBeDefined()
    expect(screen.getByText('Effort')).toBeDefined()
  })

  it('renders a clickable link to /e/:slug for segment entries with effortSlug', () => {
    const segmentEntry: Entry = {
      id: 'res-123:0',
      kind: 'segment',
      sourceNotebook: 'results',
      sourceNote: 'res-123',
      title: 'Thruster',
      date: '2026-08-15',
      execution: {
        resultId: 'res-123',
        noteId: 'crossfit-girls/fran',
        timestamp: 1700000000000,
        outputType: 'segment',
        effortSlug: 'thruster',
      },
    }

    render(
      <MemoryRouter>
        <LibraryRow entry={segmentEntry} />
      </MemoryRouter>,
    )

    const effortLink = screen.getByTestId('library-row-effort-link')
    expect(effortLink).toBeDefined()
    expect(effortLink.getAttribute('href')).toBe('/effort/thruster')

    let stopped = false
    const event = new MouseEvent('click', { bubbles: true, cancelable: true })
    event.stopPropagation = () => { stopped = true }
    effortLink.dispatchEvent(event)
    expect(stopped).toBe(true)
  })

  it('disables Subscribe button and sets aria-busy + Subscribing… label when subscribing (WW-086)', () => {
    const feedEntry: Entry = {
      id: 'feed:sport-crossfit',
      kind: 'feed',
      feedId: 'sport-crossfit',
      subscribed: false,
      sourceNotebook: 'feeds',
      sourceNote: 'sport-crossfit',
      title: 'CrossFit',
      date: null,
    }

    render(
      <MemoryRouter>
        <LibraryRow entry={feedEntry} onToggleSubscribe={() => {}} subscribing />
      </MemoryRouter>,
    )

    const btn = screen.getByTestId('row-subscribe-sport-crossfit') as HTMLButtonElement
    expect(btn.disabled).toBe(true)
    expect(btn.getAttribute('aria-busy')).toBe('true')
    expect(btn.textContent).toContain('Subscribing…')
  })

  it('differentiates personal notebook notes, read-only feed notes, and archived local copies cleanly', () => {
    const ownedNote: Entry = {
      id: 'user-1',
      kind: 'note',
      sourceNotebook: 'strength-block',
      sourceNote: 'user-1',
      title: 'Heavy Squat Day',
      date: '2026-10-01',
      editable: true,
      ownership: { kind: 'user', editable: true, canPublish: true },
    }
    const feedNote: Entry = {
      id: 'feed-1',
      kind: 'note',
      sourceNotebook: 'girls',
      sourceNote: 'fran',
      title: 'Fran',
      date: null,
      feedId: 'sport-crossfit',
      editable: false,
      ownership: { kind: 'feed', editable: false, canPublish: false, feedSourceId: 'sport-crossfit', upstreamStatus: 'live' },
    }
    const archivedNote: Entry = {
      id: 'arch-1',
      kind: 'note',
      sourceNotebook: 'kettlebell',
      sourceNote: 'simple',
      title: 'Simple & Sinister',
      date: null,
      feedId: 'sport-kettlebell',
      editable: false,
      ownership: { kind: 'feed-archived', editable: false, canPublish: false, feedSourceId: 'sport-kettlebell', upstreamStatus: 'unsubscribed' },
    }

    const { container } = render(
      <MemoryRouter>
        <LibraryRow entry={ownedNote} />
        <LibraryRow entry={feedNote} />
        <LibraryRow entry={archivedNote} />
      </MemoryRouter>,
    )

    expect(screen.getByText('My Note')).toBeDefined()
    expect(screen.getByText('CrossFit')).toBeDefined()
    expect(screen.getByText('Upstream Removed')).toBeDefined()
    expect(screen.queryByText('Notebook')).toBeNull()
    expect(container.innerHTML).not.toContain('text-[9px]')
    expect(container.innerHTML).not.toContain('text-[10px]')
    expect(container.innerHTML).not.toContain('sm:opacity-0')
  })

  it('renders System badge and hides Private/publish/edit/delete controls for read-only system notebooks', () => {
    const systemNotebook: Entry = {
      id: 'notebook:guides',
      kind: 'notebook',
      feedId: 'local',
      sourceNotebook: 'guides',
      sourceNote: 'guides',
      title: 'Guides',
      date: null,
      isPublic: false,
    }

    render(
      <MemoryRouter>
        <LibraryRow
          entry={systemNotebook}
          onTogglePublicNotebook={() => {}}
          onEditNotebook={() => {}}
          onDeleteNotebook={() => {}}
        />
      </MemoryRouter>,
    )

    expect(screen.getByText('System')).toBeDefined()
    expect(screen.queryByTestId('library-row-visibility-guides')).toBeNull()
    expect(screen.queryByText('Private')).toBeNull()
    expect(screen.queryByTestId(TEST_IDS.LIBRARY_ROW_OVERFLOW)).toBeNull()
    expect(screen.queryByTestId('row-toggle-public-guides')).toBeNull()
    expect(screen.queryByTestId('notebook-edit-guides')).toBeNull()
    expect(screen.queryByTestId('notebook-delete-guides')).toBeNull()
  })

  it('gates Make Public, Edit, and Delete on non-publishable built-in notebooks while keeping user custom notebook controls', () => {
    const journalNotebook: Entry = {
      id: 'notebook:journal',
      kind: 'notebook',
      feedId: 'local',
      sourceNotebook: 'journal',
      sourceNote: 'journal',
      title: 'Journal',
      date: null,
      isPublic: false,
    }
    const customNotebook: Entry = {
      id: 'notebook:strength-block',
      kind: 'notebook',
      feedId: 'local',
      sourceNotebook: 'strength-block',
      sourceNote: 'strength-block',
      title: 'Strength Block',
      date: null,
      isPublic: false,
    }

    render(
      <MemoryRouter>
        <LibraryRow
          entry={journalNotebook}
          onTogglePublicNotebook={() => {}}
          onEditNotebook={() => {}}
          onDeleteNotebook={() => {}}
        />
      </MemoryRouter>,
    )

    expect(screen.getByTestId('library-row-visibility-journal').textContent).toContain('Private')
    // WW-128 / WW-176: Journal exposes Make Public and Edit while keeping Delete strictly disabled
    fireEvent.click(screen.getByTestId(TEST_IDS.LIBRARY_ROW_OVERFLOW))
    expect(screen.getByTestId('row-toggle-public-journal')).toBeDefined()
    expect(screen.getByTestId('notebook-edit-journal')).toBeDefined()
    expect(screen.queryByTestId('notebook-delete-journal')).toBeNull()

    cleanup()

    const playgroundNotebook: Entry = {
      id: 'notebook:playground',
      kind: 'notebook',
      feedId: 'local',
      sourceNotebook: 'playground',
      sourceNote: 'playground',
      title: 'Playground',
      date: null,
      isPublic: false,
    }
    render(
      <MemoryRouter>
        <LibraryRow
          entry={playgroundNotebook}
          onTogglePublicNotebook={() => {}}
          onEditNotebook={() => {}}
          onDeleteNotebook={() => {}}
        />
      </MemoryRouter>,
    )
    fireEvent.click(screen.getByTestId(TEST_IDS.LIBRARY_ROW_OVERFLOW))
    expect(screen.getByTestId('row-toggle-public-playground')).toBeDefined()
    expect(screen.queryByTestId('notebook-edit-playground')).toBeNull()
    expect(screen.queryByTestId('notebook-delete-playground')).toBeNull()

    cleanup()

    const deleted: Entry[] = []
    render(
      <MemoryRouter>
        <LibraryRow
          entry={customNotebook}
          onTogglePublicNotebook={() => {}}
          onEditNotebook={() => {}}
          onDeleteNotebook={(e) => deleted.push(e)}
        />
      </MemoryRouter>,
    )

    expect(screen.getByTestId('library-row-visibility-strength-block').textContent).toContain('Private')
    fireEvent.click(screen.getByTestId(TEST_IDS.LIBRARY_ROW_OVERFLOW))
    expect(screen.getByTestId('row-toggle-public-strength-block')).toBeDefined()
    expect(screen.getByTestId('notebook-edit-strength-block')).toBeDefined()
    fireEvent.click(screen.getByTestId('notebook-delete-strength-block'))
    expect(deleted).toHaveLength(1)
    expect(deleted[0]!.id).toBe('notebook:strength-block')
  })

  it('WW-118: renders row title as a native Link anchor pointing to entryOpenHref', () => {
    render(
      <MemoryRouter>
        <LibraryRow entry={testEntry} />
      </MemoryRouter>,
    )

    const link = screen.getByRole('link', { name: 'Journal Entry Title' })
    expect(link.getAttribute('href')).toBe('/note/test-1')
  })

  it('WW-128: exposes Make Public / Make Private for user-owned local notebooks while keeping system notebooks gated', () => {
    const toggled: Entry[] = []
    const privateCustom: Entry = {
      id: 'notebook/my-conditioning',
      kind: 'notebook',
      feedId: 'local',
      notebookId: 'notebook/my-conditioning',
      sourceNotebook: 'my-conditioning',
      sourceNote: 'my-conditioning',
      title: 'My Conditioning',
      date: null,
      isPublic: false,
    }
    const publicCustom: Entry = {
      ...privateCustom,
      isPublic: true,
    }
    const systemDefaults: Entry = {
      id: 'notebook/defaults',
      kind: 'notebook',
      feedId: 'local',
      notebookId: 'notebook/defaults',
      sourceNotebook: 'defaults',
      sourceNote: 'defaults',
      title: 'Defaults',
      date: null,
      isPublic: false,
    }

    render(
      <MemoryRouter>
        <LibraryRow entry={privateCustom} onTogglePublicNotebook={(e) => toggled.push(e)} />
      </MemoryRouter>,
    )
    fireEvent.click(screen.getByTestId(TEST_IDS.LIBRARY_ROW_OVERFLOW))
    const makePublic = screen.getByTestId('row-toggle-public-my-conditioning')
    expect(makePublic.textContent).toContain('Make Public')
    fireEvent.click(makePublic)
    expect(toggled).toHaveLength(1)

    cleanup()

    render(
      <MemoryRouter>
        <LibraryRow entry={publicCustom} onTogglePublicNotebook={(e) => toggled.push(e)} />
      </MemoryRouter>,
    )
    fireEvent.click(screen.getByTestId(TEST_IDS.LIBRARY_ROW_OVERFLOW))
    const makePrivate = screen.getByTestId('row-toggle-public-my-conditioning')
    expect(makePrivate.textContent).toContain('Make Private')
    fireEvent.click(makePrivate)
    expect(toggled).toHaveLength(2)

    cleanup()

    render(
      <MemoryRouter>
        <LibraryRow entry={systemDefaults} onTogglePublicNotebook={(e) => toggled.push(e)} />
      </MemoryRouter>,
    )
    expect(screen.queryByTestId(TEST_IDS.LIBRARY_ROW_OVERFLOW)).toBeNull()
    expect(screen.queryByTestId('row-toggle-public-defaults')).toBeNull()

    // WW-128: Journal, Playground, and Custom local notebooks also expose Make Public / Make Private
    for (const slug of ['journal', 'playground', 'custom'] as const) {
      cleanup()
      const defaultLocal: Entry = {
        id: `notebook/${slug}`,
        kind: 'notebook',
        feedId: 'local',
        notebookId: `notebook/${slug}`,
        sourceNotebook: slug,
        sourceNote: slug,
        title: slug.charAt(0).toUpperCase() + slug.slice(1),
        date: null,
        isPublic: false,
      }
      render(
        <MemoryRouter>
          <LibraryRow entry={defaultLocal} onTogglePublicNotebook={(e) => toggled.push(e)} />
        </MemoryRouter>,
      )
      fireEvent.click(screen.getByTestId(TEST_IDS.LIBRARY_ROW_OVERFLOW))
      const btn = screen.getByTestId(`row-toggle-public-${slug}`)
      expect(btn.textContent).toContain('Make Public')
    }
  })

  it('WW-166: renders Delete session in Actions menu for result entries when onDeleteSession is provided', () => {
    const deleted: Entry[] = []
    const sessionEntry: Entry = {
      id: 'sess-ww166',
      kind: 'result',
      sourceNotebook: 'results',
      sourceNote: 'sess-ww166',
      title: 'Cindy',
      date: '2026-11-29',
      execution: {
        resultId: 'sess-ww166',
        noteId: 'note-cindy',
        timestamp: Date.now(),
        outputType: 'all',
      },
    }

    render(
      <MemoryRouter>
        <LibraryRow
          entry={sessionEntry}
          onAddToToday={() => {}}
          onDeleteSession={(e) => deleted.push(e)}
        />
      </MemoryRouter>,
    )

    fireEvent.click(screen.getByTestId(TEST_IDS.LIBRARY_ROW_OVERFLOW))
    const delBtn = screen.getByTestId(TEST_IDS.LIBRARY_ACTION_DELETE_SESSION)
    expect(delBtn.textContent).toContain('Delete session')
    fireEvent.click(delBtn)
    expect(deleted).toHaveLength(1)
    expect(deleted[0]!.id).toBe('sess-ww166')
  })

  it('WW-132: blocks synchronous re-entrant Publish / Export click inside onPublishFeed, handles rejection, and unmounts cleanly', async () => {
    const { act } = await import('@testing-library/react')
    const localFeed: Entry = {
      id: 'feed-local',
      kind: 'feed',
      feedId: 'local',
      sourceNotebook: 'feeds',
      sourceNote: 'local',
      title: 'My Published Feed',
      date: null,
    }

    let calls = 0
    let btn!: HTMLButtonElement
    const firstDeferred = Promise.withResolvers<void>()
    const secondDeferred = Promise.withResolvers<void>()
    const onPublishFeed = () => {
      calls += 1
      if (calls === 1) {
        // Synchronous re-entrant click before onPublishFeed returns a Promise
        fireEvent.click(btn)
        return firstDeferred.promise
      }
      return secondDeferred.promise
    }

    const { unmount } = render(
      <MemoryRouter>
        <LibraryRow entry={localFeed} onPublishFeed={onPublishFeed} />
      </MemoryRouter>,
    )

    btn = screen.getByTestId(TEST_IDS.LIBRARY_PUBLISH_LOCAL_FEED) as HTMLButtonElement
    await act(async () => {
      fireEvent.click(btn)
    })

    expect(calls).toBe(1)
    expect(btn.disabled).toBe(true)
    expect(btn.getAttribute('aria-busy')).toBe('true')
    expect(btn.textContent).toContain('Exporting…')

    // Rejection resets state and allows retry without unhandled rejection
    await act(async () => {
      firstDeferred.reject(new Error('Export failed'))
      await Promise.resolve()
    })

    expect(btn.disabled).toBe(false)
    expect(btn.getAttribute('aria-busy')).toBe('false')
    expect(btn.textContent).toContain('Publish / Export')

    // Retry and unmount while in-flight
    await act(async () => {
      fireEvent.click(btn)
    })
    expect(calls).toBe(2)
    expect(btn.disabled).toBe(true)

    unmount()
    await act(async () => {
      secondDeferred.resolve()
      await Promise.resolve()
    })
  })

  it('WW-132: deduplicates synchronous double-clicks on fast-failing onPublishFeed without unhandled rejection', async () => {
    const localFeed: Entry = {
      id: 'feed-local',
      kind: 'feed',
      sourceNotebook: 'feeds',
      sourceNote: 'local',
      feedId: 'local',
      title: 'My Published Feed',
      date: null,
    }
    let calls = 0
    const onPublishFeed = () => {
      calls += 1
      return Promise.reject(new Error('No public notebooks found to publish'))
    }

    const { rerender } = render(
      <MemoryRouter>
        <LibraryRow entry={localFeed} onPublishFeed={onPublishFeed} />
      </MemoryRouter>,
    )

    const btn = screen.getByTestId(TEST_IDS.LIBRARY_PUBLISH_LOCAL_FEED) as HTMLButtonElement
    await act(async () => {
      btn.click()
      btn.click()
      await Promise.resolve()
    })

    expect(calls).toBe(1)
    expect(btn.disabled).toBe(false)
    expect(btn.getAttribute('aria-busy')).toBe('false')

    rerender(
      <MemoryRouter>
        <LibraryRow entry={localFeed} onPublishFeed={onPublishFeed} publishing />
      </MemoryRouter>,
    )
    expect(btn.disabled).toBe(true)
    expect(btn.getAttribute('aria-busy')).toBe('true')
    await act(async () => {
      fireEvent.click(btn)
    })
    expect(calls).toBe(1)
  })

  it('WW-273: renders stop-propagated /note/<id> source-note backlink for result entries with execution.noteId', () => {
    const resultEntry: Entry = {
      id: 'res-fran-1',
      kind: 'result',
      sourceNotebook: 'results',
      sourceNote: 'res-fran-1',
      title: 'KB Fran Benchmark',
      date: '2026-10-24',
      execution: {
        resultId: 'res-fran-1',
        noteId: 'note-fran',
        timestamp: 1700000000000,
        outputType: 'result',
      },
    }

    render(
      <MemoryRouter>
        <LibraryRow entry={resultEntry} />
      </MemoryRouter>,
    )

    const sourceLink = screen.getByTestId(TEST_IDS.LIBRARY_ROW_SOURCE_NOTE_LINK)
    expect(sourceLink.getAttribute('href')).toBe('/note/note-fran')

    let stopped = false
    const event = new MouseEvent('click', { bubbles: true, cancelable: true })
    event.stopPropagation = () => { stopped = true }
    sourceLink.dispatchEvent(event)
    expect(stopped).toBe(true)
  })

  it('WW-273: omits source-note backlink when result entry has no execution.noteId', () => {
    const adHocResult: Entry = {
      id: 'res-adhoc-1',
      kind: 'result',
      sourceNotebook: 'results',
      sourceNote: 'res-adhoc-1',
      title: 'Quick Timer',
      date: '2026-10-24',
      execution: {
        resultId: 'res-adhoc-1',
        noteId: '',
        timestamp: 1700000000000,
        outputType: 'result',
      },
    }

    render(
      <MemoryRouter>
        <LibraryRow entry={adHocResult} />
      </MemoryRouter>,
    )

    expect(screen.queryByTestId(TEST_IDS.LIBRARY_ROW_SOURCE_NOTE_LINK)).toBeNull()
  })

  it('keeps primary title as direct <Link> when onPeek is provided and exposes secondary Eye peek + Space/Shift+Enter', () => {
    const peeked: Entry[] = []
    render(
      <MemoryRouter>
        <LibraryRow
          entry={testEntry}
          onPeek={(e) => peeked.push(e)}
          onRunStart={() => {}}
        />
      </MemoryRouter>,
    )

    // Primary title is a real <Link>, never a <button>
    const titleLink = screen.getByRole('link', { name: 'Journal Entry Title' })
    expect(titleLink.getAttribute('href')).toBe('/note/test-1')

    // Secondary Eye quick peek button with touch-safe classes
    const peekBtn = screen.getByRole('button', { name: 'Peek Journal Entry Title' })
    expect(peekBtn.className).toContain('max-lg:min-h-11')
    expect(peekBtn.className).toContain('max-lg:min-w-11')
    fireEvent.click(peekBtn)
    expect(peeked).toHaveLength(1)
    expect(peeked[0]?.id).toBe('test-1')

    // Keyboard Space & Shift+Enter on primary link trigger peek
    fireEvent.keyDown(titleLink, { key: ' ' })
    expect(peeked).toHaveLength(2)
    fireEvent.keyDown(titleLink, { key: 'Enter', shiftKey: true })
    expect(peeked).toHaveLength(3)

    // Plain Enter does NOT hijack direct navigation
    fireEvent.keyDown(titleLink, { key: 'Enter' })
    expect(peeked).toHaveLength(3)
  })

  it('omits secondary Eye peek button for non-peekable container entries like dashboard', () => {
    const dashEntry: Entry = {
      id: 'dash-1',
      kind: 'dashboard',
      sourceNotebook: 'dashboards',
      sourceNote: 'training-load',
      title: 'Training Load',
      date: null,
    }
    render(
      <MemoryRouter>
        <LibraryRow entry={dashEntry} onPeek={() => {}} />
      </MemoryRouter>,
    )

    expect(screen.getByRole('link', { name: 'Training Load' })).toBeDefined()
    expect(screen.queryByRole('button', { name: 'Peek Training Load' })).toBeNull()
  })

  it('supports peekPrimary working-context mode with real <Link> and Cmd/Ctrl+Click passthrough', () => {
    const peeked: Entry[] = []
    render(
      <MemoryRouter>
        <LibraryRow entry={testEntry} onPeek={(e) => peeked.push(e)} peekPrimary />
      </MemoryRouter>,
    )

    const titleLink = screen.getByRole('link', { name: 'Journal Entry Title' })
    expect(titleLink.getAttribute('href')).toBe('/note/test-1')

    // Cmd/Ctrl+Click bypasses peek
    fireEvent.click(titleLink, { metaKey: true })
    fireEvent.click(titleLink, { ctrlKey: true })
    expect(peeked).toHaveLength(0)

    // Plain click opens peek
    fireEvent.click(titleLink)
    expect(peeked).toHaveLength(1)
  })
})

