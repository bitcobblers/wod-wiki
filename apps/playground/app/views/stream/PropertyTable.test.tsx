import { describe, it, expect, mock, afterEach } from 'bun:test'
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { TEST_IDS } from '@/lib/testIds'
import { groupEntriesByDimension } from '../../lib/entryGrouping'
import { PropertyTable } from './PropertyTable'
import type { Entry } from '../../lib/entryMapper'

describe('PropertyTable component', () => {
afterEach(() => {
  cleanup()
})

  const sampleEntries: Entry[] = [
    {
      id: 'eff-1',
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
        aliases: ['BS', 'Squat'],
      },
    },
    {
      id: 'eff-2',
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

  it('sticks the column-header row to top-0 inside its horizontal scroll container and truncates wide text cells', () => {
    const { container } = render(
      <MemoryRouter>
        <PropertyTable entries={sampleEntries} level="effort" stickyHeaderTop={61} />
      </MemoryRouter>,
    )
    const thead = container.querySelector('thead') as HTMLElement
    expect(thead.className).toContain('sticky')
    expect(thead.className).toContain('top-0')
    expect(thead.style.top).toBe('')
    const aliasesCell = screen.getAllByTestId('property-table-cell-aliases')[0]!
    expect(aliasesCell.className).toContain('truncate')
    expect(aliasesCell.className).toContain('max-w-[20rem]')
  })

  it('keeps the header non-sticky without stickyHeaderTop', () => {
    const { container } = render(
      <MemoryRouter>
        <PropertyTable entries={sampleEntries} level="effort" />
      </MemoryRouter>,
    )
    const thead = container.querySelector('thead') as HTMLElement
    expect(thead.className).not.toContain('sticky')
    expect(thead.style.top).toBe('')
  })

  it('renders table headers for all default visible fields for effort level', () => {
    render(
      <MemoryRouter>
        <PropertyTable entries={sampleEntries} level="effort" />
      </MemoryRouter>,
    )

    expect(screen.getByTestId('property-table')).toBeDefined()
    expect(screen.getByTestId('property-table-header-label')).toBeDefined()
    expect(screen.getByTestId('property-table-header-canonicalSlug')).toBeDefined()
    expect(screen.getByTestId('property-table-header-discipline')).toBeDefined()
    expect(screen.getByTestId('property-table-header-met')).toBeDefined()
    expect(screen.getByTestId('property-table-header-intensityTier')).toBeDefined()
    expect(screen.getByTestId('property-table-header-aliases')).toBeDefined()
  })

  it('adapts columns dynamically when visibleFieldIds is customized', () => {
    render(
      <MemoryRouter>
        <PropertyTable
          entries={sampleEntries}
          level="effort"
          visibleFieldIds={['label', 'discipline']}
        />
      </MemoryRouter>,
    )

    expect(screen.getByTestId('property-table-header-label')).toBeDefined()
    expect(screen.getByTestId('property-table-header-discipline')).toBeDefined()
    expect(screen.queryByTestId('property-table-header-met')).toBeNull()
    expect(screen.queryByTestId('property-table-header-aliases')).toBeNull()
  })

  it('renders rows with projected values', () => {
    render(
      <MemoryRouter>
        <PropertyTable
          entries={sampleEntries}
          level="effort"
          visibleFieldIds={['label', 'discipline', 'met']}
        />
      </MemoryRouter>,
    )

    expect(screen.getByTestId('property-table-row-eff-1')).toBeDefined()
    expect(screen.getByTestId('property-table-row-eff-2')).toBeDefined()

    expect(screen.getByText('Back Squat')).toBeDefined()
    expect(screen.getByText('strength')).toBeDefined()
    expect(screen.getByText('6.0')).toBeDefined()

    expect(screen.getByText('Pull-up')).toBeDefined()
    expect(screen.getByText('gymnastics')).toBeDefined()
    expect(screen.getByText('5.0')).toBeDefined()
  })

  it('fires onRowClick when a row is clicked', () => {
    const handleRowClick = mock()
    render(
      <MemoryRouter>
        <PropertyTable
          entries={sampleEntries}
          level="effort"
          onRowClick={handleRowClick}
        />
      </MemoryRouter>,
    )

    const row = screen.getByTestId('property-table-row-eff-1')
    fireEvent.click(row)

    expect(handleRowClick).toHaveBeenCalledTimes(1)
    expect(handleRowClick).toHaveBeenCalledWith(sampleEntries[0])
  })

  it('renders custom empty message when no entries are provided', () => {
    render(
      <MemoryRouter>
        <PropertyTable entries={[]} level="effort" emptyMessage="No movements found." />
      </MemoryRouter>,
    )

    expect(screen.getByText('No movements found.')).toBeDefined()
  })

  it('renders clickable effort link for segment rows with effortSlug', () => {
    const segmentEntries: Entry[] = [
      {
        id: 'seg-1',
        kind: 'segment',
        sourceNotebook: 'results',
        sourceNote: 'seg-1',
        title: 'Round 1',
        date: '2026-08-15',
        execution: {
          resultId: 'res-1',
          noteId: 'fran',
          timestamp: 1700000000000,
          outputType: 'segment',
          effortSlug: 'thruster',
        },
      },
    ]

    const handleRowClick = mock(() => {})
    render(
      <MemoryRouter>
        <PropertyTable entries={segmentEntries} level="segment" onRowClick={handleRowClick} />
      </MemoryRouter>,
    )

    const effortLink = screen.getByTestId('property-table-effort-link')
    expect(effortLink).toBeDefined()
    expect(effortLink.getAttribute('href')).toBe('/effort/thruster')

    fireEvent.click(effortLink)
    expect(handleRowClick).not.toHaveBeenCalled()
  })

  it('sorts entries when clicking column headers', () => {
    render(
      <MemoryRouter>
        <PropertyTable entries={sampleEntries} level="effort" />
      </MemoryRouter>,
    )

    const header = screen.getByTestId('property-table-header-label')
    // Default order: Back Squat, Pull-up
    let rows = screen.getAllByTestId(/^property-table-row-/)
    expect(rows[0].getAttribute('data-testid')).toBe('property-table-row-eff-1')
    expect(rows[1].getAttribute('data-testid')).toBe('property-table-row-eff-2')

    // Click once: sort asc (Back Squat, Pull-up)
    fireEvent.click(header)
    rows = screen.getAllByTestId(/^property-table-row-/)
    expect(rows[0].getAttribute('data-testid')).toBe('property-table-row-eff-1')

    // Click again: sort desc (Pull-up, Back Squat)
    fireEvent.click(header)
    rows = screen.getAllByTestId(/^property-table-row-/)
    expect(rows[0].getAttribute('data-testid')).toBe('property-table-row-eff-2')
    expect(rows[1].getAttribute('data-testid')).toBe('property-table-row-eff-1')
  })

  it('WW-118: renders primary catalog titles as native Link anchors with href', () => {
    const handleRowClick = mock()
    render(
      <MemoryRouter>
        <PropertyTable entries={sampleEntries} level="effort" onRowClick={handleRowClick} />
      </MemoryRouter>,
    )

    const link = screen.getByRole('link', { name: 'Back Squat' })
    expect(link.getAttribute('href')).toBe('/effort/back-squat')
    fireEvent.click(link)
    expect(handleRowClick).not.toHaveBeenCalled()
  })

  it('navigates directly on title Link/row click while supporting Space, Shift+Enter, and explicit Eye button for Peek', () => {
    const peeked: Entry[] = []
    render(
      <MemoryRouter>
        <PropertyTable
          entries={sampleEntries}
          level="effort"
          onPeekRow={(entry) => peeked.push(entry)}
        />
      </MemoryRouter>,
    )

    // Primary title is always a native <Link>, never a <button>
    const titleLink = screen.getByRole('link', { name: 'Back Squat' })
    expect(titleLink.getAttribute('href')).toBe('/effort/back-squat')
    fireEvent.click(titleLink)
    expect(peeked).toHaveLength(0)

    // Explicit Eye peek button has min-h-8 desktop and min-h-11 mobile/coarse targets (no size-6)
    const peekBtn = screen.getByTestId('property-table-peek-eff-1')
    expect(peekBtn.getAttribute('aria-label')).toBe('Peek Back Squat')
    expect(peekBtn.className).toContain('min-h-8')
    expect(peekBtn.className).toContain('max-lg:min-h-11')
    expect(peekBtn.className).not.toContain('size-6')
    fireEvent.click(peekBtn)
    expect(peeked).toHaveLength(1)
    expect(peeked[0]?.id).toBe('eff-1')

    // Pressing Space on focused row peeks
    const row2 = screen.getByTestId('property-table-row-eff-2')
    expect(row2.getAttribute('tabindex')).toBe('0')
    fireEvent.keyDown(row2, { key: ' ' })
    expect(peeked).toHaveLength(2)
    expect(peeked[1]?.id).toBe('eff-2')

    // Pressing Shift+Enter on focused row peeks
    fireEvent.keyDown(row2, { key: 'Enter', shiftKey: true })
    expect(peeked).toHaveLength(3)
    expect(peeked[2]?.id).toBe('eff-2')

    // Plain Enter does not trigger peek
    fireEvent.keyDown(row2, { key: 'Enter' })
    expect(peeked).toHaveLength(3)
  })

  it('renders mobile cards (<1024px) as real <Link> anchors with sibling touch-safe Eye peek button', () => {
    const originalMatchMedia = window.matchMedia
    window.matchMedia = ((query: string) => ({
      matches: query.includes('1023px') || query.includes('max-width'),
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    })) as typeof window.matchMedia

    try {
      const peeked: Entry[] = []
      render(
        <MemoryRouter>
          <PropertyTable
            entries={sampleEntries}
            level="effort"
            onPeekRow={(entry) => peeked.push(entry)}
          />
        </MemoryRouter>,
      )

      const link = screen.getByRole('link', { name: /Back Squat/ })
      expect(link.getAttribute('href')).toBe('/effort/back-squat')
      const peekBtn = screen.getByRole('button', { name: 'Peek Back Squat' })
      expect(peekBtn.className).toContain('min-h-11')
      expect(peekBtn.className).toContain('min-w-11')
      fireEvent.click(peekBtn)
      expect(peeked).toHaveLength(1)
      expect(peeked[0]?.id).toBe('eff-1')
    } finally {
      window.matchMedia = originalMatchMedia
    }
  })

  it('WW-174: renders grouped sections with colgroup headers in group order and sorts within each group', () => {
    const datedNotes: Entry[] = [
      {
        id: 'note-old-1',
        kind: 'note',
        sourceNotebook: 'journal',
        sourceNote: 'note-old-1',
        title: 'Zebra Conditioning',
        date: '2026-10-10',
      },
      {
        id: 'note-new-1',
        kind: 'note',
        sourceNotebook: 'journal',
        sourceNote: 'note-new-1',
        title: 'Beta Lifting',
        date: '2026-10-18',
      },
      {
        id: 'note-new-2',
        kind: 'note',
        sourceNotebook: 'journal',
        sourceNote: 'note-new-2',
        title: 'Alpha Warmup',
        date: '2026-10-18',
      },
    ]
    const groups = groupEntriesByDimension(datedNotes, ['date'])

    render(
      <MemoryRouter>
        <PropertyTable entries={datedNotes} groups={groups} level="note" />
      </MemoryRouter>,
    )

    const groupHeaders = screen.getAllByTestId(TEST_IDS.PROPERTY_TABLE_GROUP_HEADER)
    expect(groupHeaders).toHaveLength(2)
    expect(groupHeaders[0].getAttribute('data-group-key')).toBe('2026-10-18')
    expect(groupHeaders[1].getAttribute('data-group-key')).toBe('2026-10-10')
    expect(within(groupHeaders[0]).getByRole('columnheader').getAttribute('scope')).toBe('colgroup')

    // Rows follow grouped order (2026-10-18 entries first, then 2026-10-10), not raw ID order
    let rows = screen.getAllByTestId(/^property-table-row-/)
    expect(rows.map((r) => r.getAttribute('data-testid'))).toEqual([
      'property-table-row-note-new-1',
      'property-table-row-note-new-2',
      'property-table-row-note-old-1',
    ])

    // Clicking Title sorts ascending WITHIN each group without moving 2026-10-10 ahead of 2026-10-18
    fireEvent.click(screen.getByTestId('property-table-header-title'))
    rows = screen.getAllByTestId(/^property-table-row-/)
    expect(rows.map((r) => r.getAttribute('data-testid'))).toEqual([
      'property-table-row-note-new-2',
      'property-table-row-note-new-1',
      'property-table-row-note-old-1',
    ])
  })
})
