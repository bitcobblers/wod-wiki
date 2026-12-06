import { afterEach, describe, expect, it, mock } from 'bun:test'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { Entry } from '../../lib/entryMapper'
import { shortMonthLabel } from '../../lib/calendarModel'
import { CalendarAgendaView, formatEntryCount } from './CalendarAgendaView'
import { CalendarPlannerView } from './CalendarPlannerView'

afterEach(cleanup)

function makeDatedEntry(id: string, date: string, title: string): Entry {
  return {
    id,
    kind: 'note',
    sourceNotebook: 'journal',
    sourceNote: id,
    title,
    date,
    editable: true,
  }
}

describe('CalendarAgendaView entry-count pluralization (WW-011)', () => {
  it('formats singular vs plural entry counts cleanly', () => {
    expect(formatEntryCount(0)).toBe('0 entries')
    expect(formatEntryCount(1)).toBe('1 entry')
    expect(formatEntryCount(2)).toBe('2 entries')
  })

  it('uses "1 entry" vs "2 entries" on day-cell aria-label and title attributes', () => {
    const now = new Date()
    const year = now.getFullYear()
    const monthIndex = now.getMonth()
    const monthStr = String(monthIndex + 1).padStart(2, '0')
    const shortMonth = shortMonthLabel(new Date(year, monthIndex, 1))

    const entries: Entry[] = [
      makeDatedEntry('n-1', `${year}-${monthStr}-05`, 'Single Entry Day'),
      makeDatedEntry('n-2', `${year}-${monthStr}-10`, 'First Entry'),
      makeDatedEntry('n-3', `${year}-${monthStr}-10`, 'Second Entry'),
    ]

    const { container } = render(
      <MemoryRouter>
        <CalendarAgendaView entries={entries} stickyOffset={0} />
      </MemoryRouter>,
    )

    const day5Button = container.querySelector(`button[aria-label="5 ${shortMonth} — 1 entry"]`)
    expect(day5Button).not.toBeNull()
    expect(day5Button?.getAttribute('title')).toBe(`5 ${shortMonth} — 1 entry`)

    const day10Button = container.querySelector(`button[aria-label="10 ${shortMonth} — 2 entries"]`)
    expect(day10Button).not.toBeNull()
    expect(day10Button?.getAttribute('title')).toBe(`10 ${shortMonth} — 2 entries`)

    const day1Button = container.querySelector(`button[aria-label="1 ${shortMonth} — 0 entries"]`)
    expect(day1Button).not.toBeNull()
    expect(day1Button?.getAttribute('title')).toBe(`1 ${shortMonth} — 0 entries`)

    expect(container.querySelector('[aria-label*="— 1 entries"]')).toBeNull()
  })
})

describe('Calendar empty-search floating overlay', () => {
  it('keeps the Planner calendar grid rendered and floats the empty-search card on top', () => {
    const clearFilters = mock(() => {})
    render(
      <MemoryRouter>
        <CalendarPlannerView
          entries={[]}
          monthParam="2026-11"
          emptyMessage="No entries match your search."
          emptyRemedies={[{ id: 'clear-filters', label: 'Clear filters (2)', apply: clearFilters }]}
        />
      </MemoryRouter>,
    )

    expect(screen.getByTestId('calendar-planner-view')).toBeDefined()
    expect(screen.getAllByTestId('calendar-planner-week').length).toBeGreaterThanOrEqual(4)
    expect(screen.getAllByTestId('calendar-planner-cell').length % 7).toBe(0)

    const overlay = screen.getByTestId('calendar-empty-overlay')
    expect(overlay.textContent).toContain('No entries match your search.')

    const clearBtn = screen.getByRole('button', { name: 'Clear filters (2)' })
    fireEvent.click(clearBtn)
    expect(clearFilters).toHaveBeenCalledTimes(1)
  })

  it('keeps the Agenda calendar chrome and density ribbon rendered and floats the empty-search card on top', () => {
    const clearFilters = mock(() => {})
    const { container } = render(
      <MemoryRouter>
        <CalendarAgendaView
          entries={[]}
          stickyOffset={0}
          monthParam="2026-11"
          emptyMessage="No entries match your search."
          emptyRemedies={[{ id: 'clear-filters', label: 'Clear filters (2)', apply: clearFilters }]}
        />
      </MemoryRouter>,
    )

    expect(screen.getByTestId('calendar-agenda-view')).toBeDefined()
    // Density ribbon remains rendered for the 30 days of November 2026
    expect(container.querySelector('button[aria-label="1 Nov — 0 entries"]')).not.toBeNull()
    expect(container.querySelector('button[aria-label="30 Nov — 0 entries"]')).not.toBeNull()

    const overlay = screen.getByTestId('calendar-empty-overlay')
    expect(overlay.textContent).toContain('No entries match your search.')

    fireEvent.click(screen.getByRole('button', { name: 'Clear filters (2)' }))
    expect(clearFilters).toHaveBeenCalledTimes(1)
  })
})

describe('CalendarAgendaView & CalendarPlannerView peek-first clicks', () => {
  it('invokes onInspectEntry when clicking a scheduled workout in Agenda instead of hard-routing via Link', () => {
    const inspected: Entry[] = []
    const scheduledEntry: Entry = {
      ...makeDatedEntry('n-agenda-1', '2026-12-06', 'Fran Benchmark'),
      scheduleItemId: 'sched-agenda-1',
      overlayKind: 'planned',
    }

    render(
      <MemoryRouter initialEntries={['/journal?layout=agenda&month=2026-12']}>
        <CalendarAgendaView
          entries={[scheduledEntry]}
          stickyOffset={0}
          monthParam="2026-12"
          onInspectEntry={(entry) => inspected.push(entry)}
        />
      </MemoryRouter>,
    )

    const titleBtn = screen.getByRole('button', { name: 'Fran Benchmark' })
    fireEvent.click(titleBtn)
    expect(inspected).toHaveLength(1)
    expect(inspected[0]?.scheduleItemId).toBe('sched-agenda-1')
  })

  it('invokes onInspectEntry on mobile PlannerPhone when tapping a workout row', () => {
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
      const inspected: Entry[] = []
      const scheduledEntry: Entry = {
        ...makeDatedEntry('n-phone-1', '2026-12-06', 'Cindy AMRAP'),
        scheduleItemId: 'sched-phone-1',
        overlayKind: 'planned',
      }

      render(
        <MemoryRouter initialEntries={['/journal?layout=planner&month=2026-12']}>
          <CalendarPlannerView
            entries={[scheduledEntry]}
            monthParam="2026-12"
            onInspectEntry={(entry) => inspected.push(entry)}
          />
        </MemoryRouter>,
      )

      const titleBtn = screen.getByRole('button', { name: 'Cindy AMRAP' })
      fireEvent.click(titleBtn)
      expect(inspected).toHaveLength(1)
      expect(inspected[0]?.scheduleItemId).toBe('sched-phone-1')
    } finally {
      window.matchMedia = originalMatchMedia
    }
  })
})
