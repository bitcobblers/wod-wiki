import { describe, it, expect, afterEach } from 'bun:test'
import { render, screen, cleanup } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { Location } from 'react-router-dom'
import { buildAppNavTree, appNavTree } from '../appNavTree'
import type { CanvasRoute } from '../../canvas/canvasRoutes'
import { ROUTE_PATTERNS } from '../../lib/routes'
import { resetRouteShortcuts, writeRouteShortcuts } from '../../lib/routeWqlShortcuts'
import { NavProvider } from '../NavContext'
import { NavSidebar } from '../NavSidebar'
import { storageService } from '@/services/storage'

function mockLocation(pathname: string): Location {
  return {
    pathname,
    search: '',
    hash: '',
    state: null,
    key: 'test',
  }
}

describe('appNavTree - 5-Zone Labeled L1 IA Consolidation', () => {
  afterEach(() => {
    cleanup()
  })

  it('derives the 5 primary L1 task zones (Journal, Library, Analyze, Catalog, Guides) plus Home and Settings', () => {
    const tree = buildAppNavTree(() => {})
    const l1 = tree.filter(item => item.level === 1).map(item => item.id)

    expect(l1).toEqual([
      'home',
      'journal',
      'library',
      'analyze',
      'catalog',
      'guides',
      'settings',
    ])
    expect(
      tree
        .filter(item => item.railGroup != null)
        .map(item => [item.id, item.railGroup]),
    ).toEqual([
      ['journal', 'workspace'],
      ['library', 'workspace'],
      ['analyze', 'analytics'],
      ['catalog', 'catalog'],
      ['guides', 'learn'],
    ])
    // Support link moved out of L1 into Settings -> System / About
    expect(tree.find(item => item.id === 'buy-me-a-coffee')).toBeUndefined()
  })

  it('maps canonical default routes and labels for all 5 task zones', () => {
    const tree = buildAppNavTree(() => {})
    for (const [id, route, label] of [
      ['journal', ROUTE_PATTERNS.journal, 'Journal'],
      ['library', ROUTE_PATTERNS.notes, 'Library'],
      ['analyze', ROUTE_PATTERNS.sessions, 'Analyze'],
      ['catalog', ROUTE_PATTERNS.efforts, 'Catalog'],
      ['guides', '/page/guide-start', 'Guides'],
    ] as const) {
      const zone = tree.find(item => item.id === id)!
      expect(zone).toBeDefined()
      expect(zone.label).toBe(label)
      expect(zone.action).toEqual({ type: 'route', to: route })
    }
  })

  it('keeps all L1 route-activation predicates mutually exclusive', () => {
    const tree = buildAppNavTree(() => {})
    const cases: Array<[string, string]> = [
      ['/', 'home'],
      ['/journal', 'journal'],
      ['/day/2026-10-26', 'journal'],
      ['/playground/example', 'journal'],
      ['/notes', 'library'],
      ['/note/123', 'library'],
      ['/notebooks', 'library'],
      ['/notebook/dan-john', 'library'],
      ['/pages', 'library'],
      ['/page/custom-page', 'library'],
      ['/feeds', 'library'],
      ['/feed/core', 'library'],
      ['/sessions', 'analyze'],
      ['/results/res-42', 'analyze'],
      ['/dashboards', 'analyze'],
      ['/dashboard/strength', 'analyze'],
      ['/efforts', 'catalog'],
      ['/effort/run', 'catalog'],
      ['/t/effort/back-squat', 'catalog'],
      ['/equipment', 'catalog'],
      ['/equipment/barbell', 'catalog'],
      ['/t/equipment/kettlebell', 'catalog'],
      ['/tags', 'catalog'],
      ['/t/domain/strength', 'catalog'],
      ['/page/guide-start', 'guides'],
      ['/page/guide-wql', 'guides'],
      ['/settings/appearance', 'settings'],
      ['/settings/library/calcs', 'settings'],
    ]

    for (const [pathname, expectedId] of cases) {
      const matches = tree.filter(item => item.isActive?.(mockLocation(pathname))).map(i => i.id)
      expect(matches).toEqual([expectedId])
    }
  })
})

describe('appNavTree - Journal & Library L2 panels', () => {
  afterEach(() => {
    cleanup()
  })

  it('renders the journal view panel on /journal and /playground/:id with saved shortcuts', async () => {
    render(
      <MemoryRouter initialEntries={['/journal']}>
        <NavProvider tree={appNavTree}>
          <NavSidebar />
        </NavProvider>
      </MemoryRouter>,
    )
    expect(screen.getAllByText('Journal').length).toBeGreaterThan(0)
    expect(await screen.findByText('My Notes')).toBeDefined()
    expect(screen.getByText('All Notes')).toBeDefined()
    expect(screen.getByText('Playgrounds')).toBeDefined()
    expect(screen.getByText('Completed')).toBeDefined()
    expect(screen.getByText('Subscribed')).toBeDefined()

    cleanup()
    render(
      <MemoryRouter initialEntries={['/playground/example']}>
        <NavProvider tree={appNavTree}>
          <NavSidebar />
        </NavProvider>
      </MemoryRouter>,
    )
    expect(await screen.findByText('My Notes')).toBeDefined()
    expect(screen.getByText('Playgrounds')).toBeDefined()
  })

  it('binds each view panel to its own canonical route storage — saved shortcuts survive consolidation', async () => {
    await writeRouteShortcuts(ROUTE_PATTERNS.journal, [
      { id: 'all', label: 'Everything', icon: 'calendar', wql: '' },
    ])
    try {
      render(
        <MemoryRouter initialEntries={['/journal']}>
          <NavProvider tree={appNavTree}>
            <NavSidebar />
          </NavProvider>
        </MemoryRouter>,
      )
      expect(await screen.findByText('Everything')).toBeDefined()
      expect(screen.queryByText('My Notes')).toBeNull()
    } finally {
      await resetRouteShortcuts(ROUTE_PATTERNS.journal)
    }
  })

  it('renders Library L2 with All Notes, Notebooks, Pages, and Feeds & Sources (without guide chapters flooding it)', async () => {
    const dummyRoutes = [
      {
        route: '/page/guide-start',
        page: { frontmatter: { type: 'guide' }, sections: [{ heading: 'Getting Started' }] } as unknown as CanvasRoute['page'],
      },
      {
        route: '/page/guide-wql',
        page: { frontmatter: { type: 'guide' }, sections: [{ heading: 'WQL Basics' }] } as unknown as CanvasRoute['page'],
      },
    ]
    const tree = buildAppNavTree(() => {}, dummyRoutes)

    const notesView = render(
      <MemoryRouter initialEntries={['/notes']}>
        <NavProvider tree={tree}>
          <NavSidebar />
        </NavProvider>
      </MemoryRouter>,
    )
    expect((await screen.findByTestId('library-place-notes')).getAttribute('aria-current')).toBe('page')
    expect(screen.getByTestId('library-place-notebooks')).toBeDefined()
    expect(screen.getByTestId('library-place-pages')).toBeDefined()
    expect(screen.getByTestId('library-place-feeds')).toBeDefined()
    expect(screen.getByText('Orphaned notes')).toBeDefined()
    // Guide chapters do NOT flood Library L2
    expect(screen.queryByText('Getting Started')).toBeNull()
    expect(screen.queryByText('WQL Basics')).toBeNull()
    expect(notesView.container.querySelectorAll('[aria-current="page"]').length).toBe(1)

    cleanup()
    const notebooksView = render(
      <MemoryRouter initialEntries={['/notebooks']}>
        <NavProvider tree={tree}>
          <NavSidebar />
        </NavProvider>
      </MemoryRouter>,
    )
    expect((await screen.findByTestId('library-place-notebooks')).getAttribute('aria-current')).toBe('page')
    expect(screen.getByText('Personal')).toBeDefined()
    expect(screen.getByText('Published')).toBeDefined()
    expect(screen.getByText('Subscribed')).toBeDefined()
    expect(notebooksView.container.querySelectorAll('[aria-current="page"]').length).toBe(1)

    cleanup()
    const orphanedHref = encodeURIComponent(':note{!notebook:*}')
    const orphanView = render(
      <MemoryRouter initialEntries={[`/notes?q=${orphanedHref}`]}>
        <NavProvider tree={tree}>
          <NavSidebar />
        </NavProvider>
      </MemoryRouter>,
    )
    const orphanItem = (await screen.findByText('Orphaned notes')).closest('[aria-current]')
    expect(orphanItem?.getAttribute('aria-current')).toBe('page')
    expect(orphanView.container.querySelectorAll('[aria-current="page"]').length).toBe(1)
  })
})

describe('appNavTree - Analyze, Catalog & Guides L2 panels', () => {
  afterEach(() => {
    cleanup()
  })

  it('renders Analyze L2 with Sessions, Metric Explorer, and custom query row on /sessions', async () => {
    const query = ':session{effort:thruster}'
    render(
      <MemoryRouter initialEntries={[`/sessions?q=${encodeURIComponent(query)}`]}>
        <NavProvider tree={appNavTree}>
          <NavSidebar />
        </NavProvider>
      </MemoryRouter>,
    )

    expect(await screen.findByTestId('analyze-place-sessions')).toBeDefined()
    expect(screen.getByTestId('analyze-place-explorer')).toBeDefined()
    expect(screen.getByTestId('conditions-nav-custom')).toBeDefined()
    expect(screen.getByLabelText(`Custom query: ${query}`)).toBeDefined()
  })

  it('renders Catalog L2 with Efforts, Equipment, Tags and collapsible overflow for long Tags lists', async () => {
    const type = { id: 'type-navigation-test', name: 'navigation-test', label: 'Navigation Test', createdAt: 0 }
    await storageService.putTagType(type)
    try {
      const tagsView = render(
        <MemoryRouter initialEntries={['/tags']}>
          <NavProvider tree={appNavTree}>
            <NavSidebar />
          </NavProvider>
        </MemoryRouter>,
      )

      expect(await screen.findByTestId('catalog-place-efforts')).toBeDefined()
      expect(screen.getByTestId('catalog-place-equipment')).toBeDefined()
      expect(screen.getByTestId('catalog-place-tags').getAttribute('aria-current')).toBe('page')
      expect(await screen.findByText('Navigation Test')).toBeDefined()
      expect(screen.getByTestId('nav-shortcut-tag-type-navigation-test')).toBeDefined()
      expect(tagsView.container.querySelectorAll('[aria-current="page"]').length).toBe(1)
    } finally {
      await storageService.deleteTagType(type.id)
    }
  })

  it('renders dedicated Guides L2 chapters when on a guide route', () => {
    const dummyRoutes = [
      {
        route: '/page/guide-start',
        page: { frontmatter: { type: 'guide' }, sections: [{ heading: 'Getting Started' }] } as unknown as CanvasRoute['page'],
      },
      {
        route: '/page/guide-wql',
        page: { frontmatter: { type: 'guide' }, sections: [{ heading: 'WQL Basics' }] } as unknown as CanvasRoute['page'],
      },
    ]
    const tree = buildAppNavTree(() => {}, dummyRoutes)

    render(
      <MemoryRouter initialEntries={['/page/guide-start']}>
        <NavProvider tree={tree}>
          <NavSidebar />
        </NavProvider>
      </MemoryRouter>,
    )

    expect(screen.getByText('Getting Started')).toBeDefined()
    expect(screen.getByText('WQL Basics')).toBeDefined()
  })
})

describe('appNavTree - Settings L2 grouped into 3 calm sections of <=3 items', () => {
  afterEach(() => {
    cleanup()
  })

  it('groups Settings into Preferences, Data & Sync, and System (each <= 3 items)', () => {
    const tree = buildAppNavTree(() => {})
    const settings = tree.find(item => item.id === 'settings')!

    expect(settings).toBeDefined()
    expect(settings.label).toBe('Settings')
    expect(settings.action).toEqual({ type: 'route', to: ROUTE_PATTERNS.settingsAppearance })
    expect(settings.children?.map(g => g.label)).toEqual([
      'Preferences',
      'Data & Sync',
      'System',
    ])
    for (const group of settings.children!) {
      expect(group.staticGroup).toBe(true)
      expect(group.children!.length).toBeGreaterThan(0)
      expect(group.children!.length).toBeLessThanOrEqual(3)
    }

    const allSettingsItems = settings.children!.flatMap(g => g.children ?? [])
    expect(allSettingsItems.map(i => i.id)).toEqual([
      'settings-appearance',
      'settings-profile',
      'settings-sound-profiles',
      'settings-storage',
      'settings-sync',
      'settings-queries',
      'settings-tags',
      'settings-calcs',
      'settings-system',
    ])
    // Feeds & Sources now lives in Library, not Settings
    expect(allSettingsItems.find(i => i.id === 'settings-feeds')).toBeUndefined()
  })

  it('renders the 3 grouped Settings sections in NavSidebar when on /settings/appearance', () => {
    render(
      <MemoryRouter initialEntries={['/settings/appearance']}>
        <NavProvider tree={appNavTree}>
          <NavSidebar />
        </NavProvider>
      </MemoryRouter>,
    )

    expect(screen.getByTestId('settings-group-preferences')).toBeDefined()
    expect(screen.getByTestId('settings-group-data-sync')).toBeDefined()
    expect(screen.getByTestId('settings-group-system')).toBeDefined()
    expect(screen.getByText('Preferences')).toBeDefined()
    expect(screen.getByText('Data & Sync')).toBeDefined()
    expect(screen.getAllByText('System').length).toBeGreaterThan(0)
    expect(screen.getByText('Appearance').closest('button')?.getAttribute('aria-current')).toBe('page')
  })
})
