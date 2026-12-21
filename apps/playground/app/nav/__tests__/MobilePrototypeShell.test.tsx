import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom'
import { NuqsAdapter } from 'nuqs/adapters/react-router/v7'
import { TEST_IDS } from '@/lib/testIds'
import { SidebarLayout } from '@/templates/SidebarLayout'
import { Navbar } from '@/components/organisms/layout/Navbar'
import { appNavTree } from '../appNavTree'
import { NavProvider, useNav } from '../NavContext'
import { NavSidebar } from '../NavSidebar'
import { EntityPeekDrawer } from '../../components/organisms/EntityPeekDrawer'
import { CalendarAgendaView } from '../../views/stream/CalendarAgendaView'
import { CalendarPlannerView } from '../../views/stream/CalendarPlannerView'
import { PropertyTable } from '../../views/stream/PropertyTable'
import type { Entry } from '../../lib/entryMapper'

const originalMatchMedia = window.matchMedia

function setViewport(isMobile: boolean) {
  window.matchMedia = ((query: string) => ({
    matches: isMobile && query.includes('1023px'),
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as typeof window.matchMedia
}

afterEach(() => {
  cleanup()
  window.matchMedia = originalMatchMedia
})

describe('Mobile Prototype Shell (Bottom Nav, Drill-Down Drawer, Detent Sheets & Zero Overflow)', () => {
  it('renders 5-slot MobileBottomNav, removes nested <nav> in Navbar, and opens single-column drill-down drawer via More', () => {
    setViewport(true)
    const { container } = render(
      <MemoryRouter initialEntries={['/journal']}>
        <NuqsAdapter>
          <NavProvider tree={appNavTree}>
            <SidebarLayout
              navbar={
                <Navbar>
                  <nav aria-label="Breadcrumb">
                    <span>Journal</span>
                  </nav>
                </Navbar>
              }
              sidebar={<NavSidebar />}
              onSearch={() => {}}
            >
              <div>Page Body</div>
            </SidebarLayout>
          </NavProvider>
        </NuqsAdapter>
      </MemoryRouter>,
    )

    // Zero nested <nav> landmarks (Navbar renders <div>, not unlabeled <nav>)
    expect(container.querySelectorAll('nav nav')).toHaveLength(0)

    // 5-slot mobile bottom bar with ≥44px targets
    const bottomNav = screen.getByTestId(TEST_IDS.MOBILE_BOTTOM_NAV)
    expect(within(bottomNav).getByTestId(TEST_IDS.MOBILE_BOTTOM_NAV_JOURNAL)).toBeTruthy()
    expect(within(bottomNav).getByTestId(TEST_IDS.MOBILE_BOTTOM_NAV_LIBRARY)).toBeTruthy()
    expect(within(bottomNav).getByTestId(TEST_IDS.MOBILE_BOTTOM_NAV_CREATE)).toBeTruthy()
    expect(within(bottomNav).getByTestId(TEST_IDS.MOBILE_BOTTOM_NAV_ANALYZE)).toBeTruthy()
    const moreBtn = within(bottomNav).getByTestId(TEST_IDS.MOBILE_BOTTOM_NAV_MORE)
    expect(moreBtn.className).toContain('min-h-11')

    // Open single-column drill-down drawer via More
    fireEvent.click(moreBtn)
    const drawer = screen.getByTestId(TEST_IDS.MOBILE_NAV_DRAWER)
    expect(within(drawer).getByText('Buy Me a Coffee')).toBeTruthy()
    expect(within(drawer).getByRole('group', { name: 'Theme' })).toBeTruthy()
    expect(within(drawer).getByRole('group', { name: 'Weight units' })).toBeTruthy()

    // Drill into Catalog L2 and return via 44×44px < Back button
    fireEvent.click(within(drawer).getByTestId('nav-l1-catalog'))
    const backBtn = within(drawer).getByTestId(TEST_IDS.MOBILE_NAV_BACK)
    expect(backBtn.className).toContain('min-h-11')
    expect(backBtn.className).toContain('min-w-11')
    fireEvent.click(backBtn)
    expect(within(drawer).getByRole('group', { name: 'Theme' })).toBeTruthy()
  })

  it('renders EntityPeekDrawer as a full-width detent bottom sheet on mobile with ?peek= URL push and Back dismissal', async () => {
    setViewport(true)

    function MobilePeekHarness() {
      const { peekTarget, openPeek, closePeek } = useNav()
      const location = useLocation()
      const navigate = useNavigate()
      return (
        <div>
          <span data-testid="current-url">{`${location.pathname}${location.search}`}</span>
          <button
            type="button"
            onClick={() => openPeek?.({ kind: 'effort', slug: 'back-squat', label: 'Back Squat' })}
          >
            Peek Effort
          </button>
          <button type="button" onClick={() => void navigate(-1)}>
            Browser Back
          </button>
          <EntityPeekDrawer target={peekTarget ?? null} onClose={() => closePeek?.()} />
        </div>
      )
    }

    render(
      <MemoryRouter initialEntries={['/efforts']}>
        <NuqsAdapter>
          <NavProvider tree={appNavTree}>
            <MobilePeekHarness />
          </NavProvider>
        </NuqsAdapter>
      </MemoryRouter>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Peek Effort' }))

    const sheet = await screen.findByTestId(TEST_IDS.ENTITY_PEEK_DRAWER)
    expect(sheet.getAttribute('role')).toBe('dialog')
    expect(sheet.getAttribute('aria-modal')).toBe('true')
    expect(sheet.getAttribute('data-detent')).toBe('compact')
    expect(sheet.textContent).not.toContain('Press Esc to close')

    // URL pushed ?peek=effort:back-squat
    await waitFor(() => {
      expect(screen.getByTestId('current-url').textContent).toBe('/efforts?peek=effort:back-squat')
    })

    // Tapping drag handle toggles compact (65dvh) <-> expanded (92dvh)
    const handle = screen.getByTestId(TEST_IDS.MOBILE_PEEK_HANDLE)
    fireEvent.pointerDown(handle, { clientY: 300 })
    fireEvent.pointerUp(handle, { clientY: 300 })
    expect(sheet.getAttribute('data-detent')).toBe('expanded')

    // Browser Back pops ?peek= and closes sheet without leaving /efforts
    fireEvent.click(screen.getByRole('button', { name: 'Browser Back' }))
    await waitFor(() => {
      expect(screen.queryByTestId(TEST_IDS.ENTITY_PEEK_DRAWER)).toBeNull()
      expect(screen.getByTestId('current-url').textContent).toBe('/efforts')
    })
  })

  it('navigates directly via real Link on CalendarAgendaView and mobile PlannerPhone rows with secondary Eye peek button', () => {
    setViewport(true)
    const entries: Entry[] = [
      {
        id: 'note-1',
        kind: 'note',
        sourceNotebook: 'journal',
        sourceNote: 'note-1',
        title: 'Heavy Squat Day',
        date: '2026-11-23',
        scheduledDates: ['2026-11-23'],
        overlayKind: 'planned',
        scheduleItemId: 'sched-1',
      },
    ]

    const onInspectAgenda = vi.fn()
    const { unmount } = render(
      <MemoryRouter initialEntries={['/journal?layout=agenda&month=2026-11']}>
        <CalendarAgendaView
          entries={entries}
          stickyOffset={0}
          monthParam="2026-11"
          onInspectEntry={onInspectAgenda}
        />
      </MemoryRouter>,
    )

    const agendaLink = screen.getByRole('link', { name: 'Heavy Squat Day' })
    expect(agendaLink.getAttribute('href')).toBe('/note/note-1')
    fireEvent.click(screen.getByRole('button', { name: 'Peek Heavy Squat Day' }))
    expect(onInspectAgenda).toHaveBeenCalledTimes(1)
    expect(onInspectAgenda).toHaveBeenCalledWith(entries[0])
    unmount()

    const onInspectPlanner = vi.fn()
    render(
      <MemoryRouter initialEntries={['/journal?layout=planner&month=2026-11']}>
        <CalendarPlannerView
          entries={entries}
          monthParam="2026-11"
          onInspectEntry={onInspectPlanner}
        />
      </MemoryRouter>,
    )

    const plannerLink = screen.getByRole('link', { name: 'Heavy Squat Day' })
    expect(plannerLink.getAttribute('href')).toBe('/note/note-1')
    fireEvent.click(screen.getByRole('button', { name: 'Peek Heavy Squat Day' }))
    expect(onInspectPlanner).toHaveBeenCalledTimes(1)
    expect(onInspectPlanner).toHaveBeenCalledWith(entries[0])
  })

  it('renders PropertyTable as zero-overflow full-width Link cards on mobile and invokes onRowClick on tap', () => {
    setViewport(true)
    const onRowClick = vi.fn()
    const entries: Entry[] = [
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
          met: 7.5,
          intensityTier: 'high',
        },
      },
    ]

    const { container } = render(
      <MemoryRouter>
        <PropertyTable entries={entries} level="effort" onRowClick={onRowClick} />
      </MemoryRouter>,
    )

    // No horizontal HTML <table> on mobile
    expect(container.querySelector('table')).toBeNull()
    const row = screen.getByTestId('property-table-row-eff-1')
    expect(row.tagName).toBe('A')
    expect(row.getAttribute('href')).toBe('/effort/back-squat')
    expect(row.textContent).toContain('Back Squat')
    expect(row.textContent).toContain('strength')
    expect(row.textContent).toContain('MET 7.5')

    fireEvent.click(row)
    expect(onRowClick).toHaveBeenCalledTimes(1)
    expect(onRowClick).toHaveBeenCalledWith(entries[0])
  })
})
