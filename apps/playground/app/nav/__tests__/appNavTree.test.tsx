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

describe('appNavTree - Flattened listing zones', () => {
  afterEach(() => {
    cleanup()
  })

  it('derives L1 zones grouped into Workspace, Analytics, and Catalog sections', () => {
    const tree = buildAppNavTree(() => {})
    const l1 = tree.filter(item => item.level === 1).map(item => item.id)

    expect(l1).toEqual([
      'home',
      'notebooks',
      'journal',
      'pages',
      'dashboards',
      'sessions',
      'efforts',
      'equipment',
      'tags',
      'settings',
      'buy-me-a-coffee',
    ])
    expect(
      tree
        .filter(item => item.railGroup != null)
        .map(item => [item.id, item.railGroup]),
    ).toEqual([
      ['notebooks', 'workspace'],
      ['journal', 'workspace'],
      ['pages', 'workspace'],
      ['dashboards', 'analytics'],
      ['sessions', 'analytics'],
      ['efforts', 'catalog'],
      ['equipment', 'catalog'],
      ['tags', 'catalog'],
    ])
    expect(tree.find(item => item.id === 'notes')).toBeUndefined()
    expect(tree.find(item => item.id === 'feeds')).toBeUndefined()
  })

  it('derives L1 labels for the core domains', () => {
    const tree = buildAppNavTree(() => {})
    for (const [id, route, label] of [
      ['notebooks', ROUTE_PATTERNS.notebooks, 'Notebooks'],
      ['journal', ROUTE_PATTERNS.journal, 'Journal'],
      ['pages', ROUTE_PATTERNS.pages, 'Pages'],
      ['dashboards', ROUTE_PATTERNS.dashboards, 'Dashboards'],
    ] as const) {
      const zone = tree.find(item => item.id === id)!
      expect(zone).toBeDefined()
      expect(zone.label).toBe(label)
      expect(zone.action).toEqual({ type: 'route', to: route })
    }
  })
  it('lights Notebooks for notebooks routes and Journal for journal, day, and playground routes', () => {
    const tree = buildAppNavTree(() => {})
    const notebooks = tree.find(item => item.id === 'notebooks')!

    expect(notebooks.isActive!(mockLocation('/notebooks'))).toBe(true)
    expect(notebooks.isActive!(mockLocation('/notebook/dan-john'))).toBe(true)
    expect(notebooks.isActive!(mockLocation('/playground/example'))).toBe(false)
    // Journal has its own L1 zone now (including /playground/:id)
    expect(notebooks.isActive!(mockLocation('/journal'))).toBe(false)
    expect(notebooks.isActive!(mockLocation('/feeds'))).toBe(false)
    expect(notebooks.isActive!(mockLocation('/notes'))).toBe(false)
  })

  it('lights Journal for journal, day, and playground routes', () => {
    const tree = buildAppNavTree(() => {})
    const journal = tree.find(item => item.id === 'journal')!

    expect(journal.isActive!(mockLocation('/journal'))).toBe(true)
    expect(journal.isActive!(mockLocation('/day/2026-10-26'))).toBe(true)
    expect(journal.isActive!(mockLocation('/playground/example'))).toBe(true)
    expect(journal.isActive!(mockLocation('/notebooks'))).toBe(false)
    expect(journal.isActive!(mockLocation('/pages'))).toBe(false)
  })

  it('lights Pages only for pages and its rolled-up notes routes', () => {
    const tree = buildAppNavTree(() => {})
    const pages = tree.find(item => item.id === 'pages')!

    expect(pages.isActive!(mockLocation('/pages'))).toBe(true)
    expect(pages.isActive!(mockLocation('/page/guide-start'))).toBe(true)
    expect(pages.isActive!(mockLocation('/notes'))).toBe(true)
    expect(pages.isActive!(mockLocation('/note/123'))).toBe(true)
    expect(pages.isActive!(mockLocation('/sessions'))).toBe(false)
    expect(pages.isActive!(mockLocation('/results/res-42'))).toBe(false)
    expect(pages.isActive!(mockLocation('/efforts'))).toBe(false)
    expect(pages.isActive!(mockLocation('/equipment'))).toBe(false)
    expect(pages.isActive!(mockLocation('/tags'))).toBe(false)
    expect(pages.isActive!(mockLocation('/journal'))).toBe(false)
    expect(pages.isActive!(mockLocation('/notebooks'))).toBe(false)
  })

  it('activates each promoted library L1 across its detail routes', () => {
    const tree = buildAppNavTree(() => {})
    for (const [id, paths] of [
      ['efforts', ['/efforts', '/effort/run']],
      ['equipment', ['/equipment', '/equipment/barbell']],
      ['tags', ['/tags', '/t/domain/strength']],
    ] as const) {
      const zone = tree.find(item => item.id === id)!
      for (const path of paths) expect(zone.isActive!(mockLocation(path))).toBe(true)
      expect(zone.isActive!(mockLocation('/pages'))).toBe(false)
    }
  })
})


describe('appNavTree - Notebooks zone views (Journal / Playgrounds)', () => {
  afterEach(() => {
    cleanup()
  })

  it('renders the journal view panel on /journal — view rows and inclusive All row', () => {
    render(
      <MemoryRouter initialEntries={['/journal']}>
        <NavProvider tree={appNavTree}>
          <NavSidebar />
        </NavProvider>
      </MemoryRouter>,
    )
    expect(screen.getAllByText('Journal').length).toBeGreaterThan(0)

    // Journal view chrome renders the 5 built-in navs: My Notes, All Notes,
    // Playgrounds, Completed, Subscribed.
    expect(screen.getByText('My Notes')).toBeDefined()
    expect(screen.getByText('All Notes')).toBeDefined()
    expect(screen.getByText('Playgrounds')).toBeDefined()
    expect(screen.getByText('Completed')).toBeDefined()
    expect(screen.getByText('Subscribed')).toBeDefined()
  })

  it('renders the notebooks landing panel on /notebooks with predefined navs and without external jumps', () => {
    render(
      <MemoryRouter initialEntries={['/notebooks']}>
        <NavProvider tree={appNavTree}>
          <NavSidebar />
        </NavProvider>
      </MemoryRouter>,
    )

    expect(screen.getByText('All notebooks')).toBeDefined()
    expect(screen.getByText('Personal')).toBeDefined()
    expect(screen.getByText('Published')).toBeDefined()
    expect(screen.getByText('Subscribed')).toBeDefined()
    expect(screen.queryByText('Configure sources')).toBeNull()
    expect(screen.queryByText('Playgrounds')).toBeNull()
  })

  it('renders the journal view panel on /playground/:id (playgrounds folded into journal)', () => {
    render(
      <MemoryRouter initialEntries={['/playground/example']}>
        <NavProvider tree={appNavTree}>
          <NavSidebar />
        </NavProvider>
      </MemoryRouter>,
    )

    expect(screen.getByText('My Notes')).toBeDefined()
    expect(screen.getByText('Playgrounds')).toBeDefined()
  })

  it('binds each view panel to its own canonical route storage — saved shortcuts survive the zone fold', async () => {
    // A user who customized the journal landing link under /journal keeps it
    // even though Journal is no longer an L1 zone: the view panel resolves
    // the /journal shortcut key, not the notebooks one.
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
      expect(screen.getByText('Everything')).toBeDefined()
      expect(screen.queryByText('My Notes')).toBeNull()
    } finally {
      await resetRouteShortcuts(ROUTE_PATTERNS.journal)
    }
  })
})

describe('appNavTree - Pages L2 roll-up navigation', () => {
  afterEach(() => {
    cleanup()
  })

  it('defines L1 Pages item routed to /pages with the PagesZonePanel', () => {
    const tree = buildAppNavTree(() => {})
    const pages = tree.find(item => item.id === 'pages')

    expect(pages).toBeDefined()
    expect(pages?.label).toBe('Pages')
    expect(pages?.action).toEqual({ type: 'route', to: ROUTE_PATTERNS.pages })
    expect(pages?.panel).toBeDefined()
  })

  it('renders Pages L2 with My Pages, Guides, Notebooks, and clean Notes fallback', () => {
    const pagesView = render(
      <MemoryRouter initialEntries={['/pages']}>
        <NavProvider tree={appNavTree}>
          <NavSidebar />
        </NavProvider>
      </MemoryRouter>,
    )

    expect(screen.getAllByText('My Pages').length).toBeGreaterThan(0)
    expect(screen.getByText('Guides')).toBeDefined()
    expect(screen.getByText('Notebooks')).toBeDefined()
    expect(screen.queryByText('All Pages')).toBeNull()
    expect(screen.queryByText('Sessions')).toBeNull()
    expect(screen.queryByText('Efforts')).toBeNull()
    expect(screen.queryByText('Equipment')).toBeNull()
    expect(screen.queryByText('Tags')).toBeNull()
    // Exactly one active L2 row on /pages
    expect(pagesView.container.querySelectorAll('[aria-current="page"]').length).toBe(1)

    cleanup()
    const notesView = render(
      <MemoryRouter initialEntries={['/notes']}>
        <NavProvider tree={appNavTree}>
          <NavSidebar />
        </NavProvider>
      </MemoryRouter>,
    )
    expect(screen.getAllByText('All notes').length).toBeGreaterThan(0)
    expect(screen.getByText('All Pages')).toBeDefined()
    // Exactly one active L2 row on /notes (no duplicate "All notes" + "Notes")
    expect(notesView.container.querySelectorAll('[aria-current="page"]').length).toBe(1)

    cleanup()
    const orphanedHref = encodeURIComponent(':note{!notebook:*}')
    const orphanView = render(
      <MemoryRouter initialEntries={[`/notes?q=${orphanedHref}`]}>
        <NavProvider tree={appNavTree}>
          <NavSidebar />
        </NavProvider>
      </MemoryRouter>,
    )
    const orphanItem = screen.getByText('Orphaned notes').closest('[aria-current]')
    const notesItem = screen.getByText('Notes').closest('[aria-current]')
    expect(orphanItem?.getAttribute('aria-current')).toBe('page')
    expect(notesItem).toBeNull()
    expect(orphanView.container.querySelectorAll('[aria-current="page"]').length).toBe(1)
  })

  it('renders Sessions conditions with its own custom-query row on /sessions', () => {
    const query = ':session{effort:thruster}'
    render(
      <MemoryRouter initialEntries={[`/sessions?q=${encodeURIComponent(query)}`]}>
        <NavProvider tree={appNavTree}>
          <NavSidebar />
        </NavProvider>
      </MemoryRouter>,
    )

    expect(screen.getByTestId('conditions-nav-custom')).toBeDefined()
    expect(screen.getByLabelText(`Custom query: ${query}`)).toBeDefined()
    expect(screen.queryByText('Notes')).toBeNull()
    expect(screen.queryByText('Efforts')).toBeNull()
  })

  it('renders the Efforts saved-query panel without Pages variations', () => {
    render(
      <MemoryRouter initialEntries={['/efforts']}>
        <NavProvider tree={appNavTree}>
          <NavSidebar />
        </NavProvider>
      </MemoryRouter>,
    )

    expect(screen.getAllByText('All Efforts').length).toBeGreaterThan(0)
    expect(screen.queryByText('Notes')).toBeNull()
    expect(screen.queryByText('Sessions')).toBeNull()
  })
})
describe('appNavTree - Tags saved queries', () => {
  afterEach(() => {
    cleanup()
  })

  it('renders a default L2 query link for every registered tag type', async () => {
    const type = { id: 'type-navigation-test', name: 'navigation-test', label: 'Navigation Test', createdAt: 0 }
    await storageService.putTagType(type)
    try {
      render(
        <MemoryRouter initialEntries={['/tags']}>
          <NavProvider tree={appNavTree}>
            <NavSidebar />
          </NavProvider>
        </MemoryRouter>,
      )

      expect(screen.getAllByText('All Tags').length).toBeGreaterThan(0)
      expect(await screen.findByText('Navigation Test')).toBeDefined()
      expect(screen.getByTestId('nav-shortcut-tag-type-navigation-test')).toBeDefined()
    } finally {
      await storageService.deleteTagType(type.id)
    }
  })
})

describe('appNavTree - Settings navigation', () => {
  afterEach(() => {
    cleanup()
  })

  it('defines L1 settings item with L2 children in menu order: Profile, Appearance, Tags, Sound Profiles, Sync, Storage, System', () => {
    const tree = buildAppNavTree(() => {})
    const settings = tree.find(item => item.id === 'settings')

    expect(settings).toBeDefined()
    expect(settings?.label).toBe('Settings')
    expect(settings?.level).toBe(1)
    expect(settings?.action).toEqual({ type: 'route', to: ROUTE_PATTERNS.settingsAppearance })
    expect(settings?.children).toBeDefined()
    expect(settings?.children?.length).toBe(8)

    const [profile, feeds, appearance, tags, soundProfiles, sync, storage, system] = settings!.children!
    expect(feeds.id).toBe('settings-feeds')
    expect(feeds.label).toBe('Feeds & Sources')
    expect(feeds.action).toEqual({ type: 'route', to: ROUTE_PATTERNS.feeds })

    expect(appearance.id).toBe('settings-appearance')
    expect(appearance.label).toBe('Appearance')
    expect(appearance.action).toEqual({ type: 'route', to: ROUTE_PATTERNS.settingsAppearance })

    expect(profile.id).toBe('settings-profile')
    expect(profile.label).toBe('Profile')
    expect(profile.action).toEqual({ type: 'route', to: ROUTE_PATTERNS.settingsProfile })

    expect(storage.id).toBe('settings-storage')
    expect(storage.label).toBe('Storage')
    expect(storage.action).toEqual({ type: 'route', to: ROUTE_PATTERNS.settingsStorage })

    expect(sync.id).toBe('settings-sync')
    expect(sync.label).toBe('Sync')
    expect(sync.action).toEqual({ type: 'route', to: ROUTE_PATTERNS.settingsSync })

    expect(tags.id).toBe('settings-tags')
    expect(tags.label).toBe('Tag Types')
    expect(tags.action).toEqual({ type: 'route', to: ROUTE_PATTERNS.settingsTags })

    expect(soundProfiles.id).toBe('settings-sound-profiles')
    expect(soundProfiles.label).toBe('Sound Profiles')
    expect(soundProfiles.action).toEqual({ type: 'route', to: ROUTE_PATTERNS.settingsSoundProfiles })

    expect(system.id).toBe('settings-system')
    expect(system.label).toBe('System')
    expect(system.action).toEqual({ type: 'route', to: ROUTE_PATTERNS.settingsSystem })
  })

  it('activates settings L1 for /settings, /settings/appearance, and /settings/system', () => {
    const tree = buildAppNavTree(() => {})
    const settings = tree.find(item => item.id === 'settings')!

    expect(settings.isActive!(mockLocation('/settings'))).toBe(true)
    expect(settings.isActive!(mockLocation('/settings/appearance'))).toBe(true)
    expect(settings.isActive!(mockLocation('/settings/system'))).toBe(true)
    expect(settings.isActive!(mockLocation('/results/res-1'))).toBe(false)
  })
  it('activates appropriate L2 child based on route', () => {
    const tree = buildAppNavTree(() => {})
    const settings = tree.find(item => item.id === 'settings')!
    const [profile, _feeds, appearance, tags, soundProfiles, sync, storage, system] = settings.children!

    expect(appearance.isActive!(mockLocation('/settings'))).toBe(true)
    expect(appearance.isActive!(mockLocation('/settings/appearance'))).toBe(true)

    expect(profile.isActive!(mockLocation('/settings/profile'))).toBe(true)
    expect(profile.isActive!(mockLocation('/settings/appearance'))).toBe(false)

    expect(storage.isActive!(mockLocation('/settings/storage'))).toBe(true)
    expect(storage.isActive!(mockLocation('/settings/appearance'))).toBe(false)

    expect(sync.isActive!(mockLocation('/settings/sync'))).toBe(true)
    expect(sync.isActive!(mockLocation('/settings/appearance'))).toBe(false)

    expect(appearance.isActive!(mockLocation('/settings/system'))).toBe(false)
    expect(tags.isActive!(mockLocation('/settings/tags'))).toBe(true)
    expect(tags.isActive!(mockLocation('/settings/appearance'))).toBe(false)

    expect(soundProfiles.isActive!(mockLocation('/settings/sound-profiles'))).toBe(true)
    expect(soundProfiles.isActive!(mockLocation('/settings/appearance'))).toBe(false)


    expect(system.isActive!(mockLocation('/settings/system'))).toBe(true)
    expect(system.isActive!(mockLocation('/settings/appearance'))).toBe(false)
  })

  it('renders L2 menu items in NavSidebar when on /settings/appearance', () => {
    render(
      <MemoryRouter initialEntries={['/settings/appearance']}>
        <NavProvider tree={appNavTree}>
          <NavSidebar />
        </NavProvider>
      </MemoryRouter>,
    )

    expect(screen.getAllByText('Settings').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Appearance')[0]).toBeDefined()
    expect(screen.getAllByText('System')[0]).toBeDefined()
  })
})

describe('appNavTree - Buy Me a Coffee', () => {
  afterEach(() => {
    cleanup()
  })

  it('sits directly below Settings with an external support-link action', () => {
    const tree = buildAppNavTree(() => {})
    const coffee = tree.find(item => item.id === 'buy-me-a-coffee')

    expect(coffee).toBeDefined()
    expect(coffee?.label).toBe('Buy Me a Coffee')
    expect(coffee?.action).toEqual({
      type: 'external',
      href: 'https://www.buymeacoffee.com/sergeigolos',
    })
    // Sidebar order: the coffee row trails the Settings section.
    render(
      <MemoryRouter initialEntries={['/settings']}>
        <NavProvider tree={appNavTree}>
          <NavSidebar />
        </NavProvider>
      </MemoryRouter>,
    )
    expect(screen.getAllByText('Settings').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Appearance')[0]).toBeDefined()
    expect(screen.getAllByText('System')[0]).toBeDefined()
  })
})
describe('appNavTree - L2 rows and Catalogs', () => {
  afterEach(() => {
    cleanup()
  })

  it('renders flattened guide links in Home L2', () => {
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
    const home = tree.find(i => i.id === 'home')!
    expect(home.children?.[0]?.id).toBe('home-landing')
    expect(home.children?.[0]?.label).toBe('Home')
    expect(home.children?.[1]?.id).toBe('home-all-pages')
    expect(home.children?.[1]?.label).toBe('All pages')
    // Creation lives in the sticky header — no create row in the L2 panel.
    expect(home.children?.find(i => i.id === 'home-new-journal')).toBeUndefined()
    // Guide items are flattened directly under Home (no guide-group accordion)
    expect(home.children?.find(i => i.id === 'guide-group')).toBeUndefined()
    expect(home.children?.find(i => i.id === 'guide-/page/guide-start')).toBeDefined()
  })

  it('defines Notebooks on L1 above Notes routed to /notebooks', () => {
    const tree = buildAppNavTree(() => {})
    const notebooks = tree.find(i => i.id === 'notebooks')!
    expect(notebooks).toBeDefined()
    expect(notebooks.label).toBe('Notebooks')
    expect(notebooks.action).toEqual({ type: 'route', to: ROUTE_PATTERNS.notebooks })
  })

  it('renders no create action in the notebooks-zone view panels or the Efforts panel', () => {
    const tree = buildAppNavTree(() => {})

    for (const path of ['/journal', '/playgrounds', '/efforts']) {
      render(
        <MemoryRouter initialEntries={[path]}>
          <NavProvider tree={tree}>
            <NavSidebar />
          </NavProvider>
        </MemoryRouter>,
      )
      expect(screen.queryByText('New journal entry')).toBeNull()
      expect(screen.queryByText('New playground')).toBeNull()
      expect(screen.queryByText('New effort')).toBeNull()
      expect(screen.queryByText('+ Add')).toBeNull()
      cleanup()
    }
  })
})


