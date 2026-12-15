import { afterEach, describe, expect, it } from 'bun:test'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { TEST_IDS } from '@/lib/testIds'
import type { Entry } from '../../lib/entryMapper'
import type { StreamGroup } from '../../lib/entryGrouping'
import { PropertyTable } from './PropertyTable'
import { StreamFeed } from './StreamFeed'

const originalMatchMedia = window.matchMedia

function setMobileViewport(matches: boolean) {
  window.matchMedia = ((query: string) => ({
    matches,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as typeof window.matchMedia
}

const RESULT_WITH_NOTE: Entry = {
  id: 'res-fran-1',
  kind: 'result',
  sourceNotebook: 'results',
  sourceNote: 'res-fran-1',
  title: 'KB Fran Benchmark',
  date: '2026-10-24',
  execution: {
    resultId: 'res-fran-1',
    noteId: 'note-fran',
    timestamp: Date.parse('2026-10-24T10:00:00Z'),
    outputType: 'result',
  },
}

const RESULT_WITHOUT_NOTE: Entry = {
  id: 'res-adhoc-1',
  kind: 'result',
  sourceNotebook: 'results',
  sourceNote: 'res-adhoc-1',
  title: 'Ad-hoc Timer',
  date: '2026-10-24',
  execution: {
    resultId: 'res-adhoc-1',
    noteId: '',
    timestamp: Date.parse('2026-10-24T11:00:00Z'),
    outputType: 'result',
  },
}

afterEach(() => {
  cleanup()
  window.matchMedia = originalMatchMedia
})

describe('Sessions Table & Feed source-note provenance backlinks (WW-273)', () => {
  it('PropertyTable desktop renders stop-propagated /note/<id> link for result entries with noteId and omits for ad-hoc', () => {
    setMobileViewport(false)
    render(
      <MemoryRouter>
        <PropertyTable entries={[RESULT_WITH_NOTE, RESULT_WITHOUT_NOTE]} level="result" />
      </MemoryRouter>,
    )

    const links = screen.getAllByTestId(TEST_IDS.LIBRARY_ROW_SOURCE_NOTE_LINK)
    expect(links).toHaveLength(1)
    expect(links[0]!.getAttribute('href')).toBe('/note/note-fran')

    let stopped = false
    const event = new MouseEvent('click', { bubbles: true, cancelable: true })
    event.stopPropagation = () => { stopped = true }
    links[0]!.dispatchEvent(event)
    expect(stopped).toBe(true)
  })

  it('PropertyTable mobile renders /note/<id> link outside any ancestor button', () => {
    setMobileViewport(true)
    render(
      <MemoryRouter>
        <PropertyTable entries={[RESULT_WITH_NOTE, RESULT_WITHOUT_NOTE]} level="result" />
      </MemoryRouter>,
    )

    const links = screen.getAllByTestId(TEST_IDS.LIBRARY_ROW_SOURCE_NOTE_LINK)
    expect(links).toHaveLength(1)
    expect(links[0]!.getAttribute('href')).toBe('/note/note-fran')
    expect(links[0]!.closest('button')).toBeNull()
  })

  it('StreamFeed renders /note/<id> source-note action link with >=44px touch target for result entries with noteId', () => {
    const groups: StreamGroup[] = [
      {
        id: 'group-2026-10-24',
        key: '2026-10-24',
        label: 'Oct 24, 2026',
        isToday: false,
        entries: [RESULT_WITH_NOTE, RESULT_WITHOUT_NOTE],
      },
    ]

    render(
      <MemoryRouter>
        <StreamFeed
          groups={groups}
          batch={{
            visible: [RESULT_WITH_NOTE, RESULT_WITHOUT_NOTE],
            total: 2,
            hasMore: false,
            sentinelRef: { current: null },
            growTo: () => {},
          }}
          onRunEntry={() => {}}
          stickyOffset={0}
        />
      </MemoryRouter>,
    )

    const links = screen.getAllByTestId(TEST_IDS.LIBRARY_ROW_SOURCE_NOTE_LINK)
    expect(links).toHaveLength(1)
    expect(links[0]!.getAttribute('href')).toBe('/note/note-fran')
    expect(links[0]!.className).toContain('min-h-[44px]')
  })
})
