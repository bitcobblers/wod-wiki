/**
 * appNavTree — the authoritative 5-zone L1 + L2 navigation tree for WOD Wiki.
 *
 * L3 (page-index / scroll anchors / connections / actions) is injected
 * dynamically by each route component via useSetNavL3() or AppContent.
 *
 * Structure:
 *   Top brand trigger: Home (/)
 *   5 Labeled L1 Task Zones:
 *     1. Journal  (/journal — daily schedule, log, playgrounds)
 *     2. Library  (/notes default — All Notes, Notebooks, Pages, Feeds & Sources)
 *     3. Analyze  (/sessions default — Sessions, Metric Explorer, Dashboards)
 *     4. Catalog  (/efforts default — Efforts, Equipment, Tags)
 *     5. Guides   (/page/guide-start — dedicated learning chapters)
 *   Bottom utility footer: Find (⌘K), Quick Settings popover, Settings
 *     Settings L2 is grouped into 3 calm sections of <=3 items:
 *     Preferences, Data & Sync, System.
 */

import { lazy } from 'react'
import { HomeIcon, CodeBracketIcon } from '@heroicons/react/20/solid'
import {
  BookOpen,
  Calculator,
  Calendar,
  ChartBarIcon,
  CloudDownload,
  Database,
  Flame,
  Library,
  Paintbrush,
  Settings,
  Sliders,
  Tag,
  UserRound,
  Volume2,
} from 'lucide-react'
import type { NavItem } from './navTypes'
import type { Location } from 'react-router-dom'
import { ROUTE_PATTERNS, isEffortsPath, isEquipmentPath } from '../lib/routes'
import type { HostNavItem } from '../host/types'

const JournalViewConditionsPanel = lazy(() =>
  import('./panels/NotebookZonePanel').then((m) => ({ default: m.JournalViewConditionsPanel })),
)
const LibraryZonePanel = lazy(() =>
  import('./panels/LibraryZonePanel').then((m) => ({ default: m.LibraryZonePanel })),
)
const AnalyzeZonePanel = lazy(() =>
  import('./panels/AnalyzeZonePanel').then((m) => ({ default: m.AnalyzeZonePanel })),
)
const CatalogZonePanel = lazy(() =>
  import('./panels/CatalogZonePanel').then((m) => ({ default: m.CatalogZonePanel })),
)
import type { CanvasRoute } from '../canvas/canvasRoutes'
import { isGuidePinned, setGuidePinned } from '../lib/pinnedGuidesStorage'

// ─── Guide chapters (Guides L1 + GuideIndexFooter) ────────────────────────────

// Sidebar order for the consolidated learning guide.
const guideOrder: Record<string, number> = {
  '/page/guide-start': 0,
  '/page/guide-protocols': 1,
  '/page/guide-structure': 2,
  '/page/guide-metrics': 3,
  '/page/guide-clock': 4,
  '/page/guide-wql': 5,
  '/page/guide-dashboards': 6,
  '/page/guide-sessions': 7,
  '/page/guide-metrics-summaries': 8,
  '/page/guide-turso-sync': 9,
  '/page/guide-github-feeds': 10,
}

/** Guide chapters as NavItems — Guides L2 and GuideIndexFooter both consume this. */
export function guideChildrenFrom(routes: CanvasRoute[]): NavItem[] {
  return routes
    .filter(r => !r.route.startsWith('/notebook'))
    .filter(r => r.page.frontmatter?.type === 'guide')
    .filter(r => isGuidePinned(r.route))
    .sort((a, b) => (guideOrder[a.route] ?? 99) - (guideOrder[b.route] ?? 99))
    .map(r => ({
      id: `guide-${r.route}`,
      label: r.page.sections[0]?.heading ?? 'Untitled',
      level: 2 as const,
      icon: CodeBracketIcon,
      action: { type: 'route' as const, to: r.route },
      isActive: (loc: Location) => loc.pathname === r.route,
      pinned: true,
      onTogglePin: () => {
        setGuidePinned(r.route, false)
      },
    }))
}

function buildGuidesChildren(routes: CanvasRoute[]): NavItem[] {
  const chapters = routes
    .filter(r => !r.route.startsWith('/notebook'))
    .filter(r => r.page.frontmatter?.type === 'guide')
    .sort((a, b) => (guideOrder[a.route] ?? 99) - (guideOrder[b.route] ?? 99))
    .map(r => ({
      id: `guide-${r.route}`,
      label: r.page.sections[0]?.heading ?? 'Untitled',
      level: 2 as const,
      icon: CodeBracketIcon,
      action: { type: 'route' as const, to: r.route },
      isActive: (loc: Location) => loc.pathname === r.route,
    }))

  if (chapters.length > 0) return chapters

  return [
    {
      id: 'guide-/page/guide-start',
      label: 'Getting Started',
      level: 2,
      icon: BookOpen,
      action: { type: 'route', to: '/page/guide-start' },
      isActive: (loc: Location) => loc.pathname === '/page/guide-start',
    },
  ]
}

function buildHomeChildren(): NavItem[] {
  return [
    {
      id: 'home-landing',
      label: 'Home',
      level: 2,
      icon: HomeIcon,
      action: { type: 'route', to: ROUTE_PATTERNS.home },
      isActive: (loc: Location) =>
        loc.pathname === '/' || loc.pathname === '' || loc.pathname === ROUTE_PATTERNS.home,
    },
    {
      id: 'home-guides',
      label: 'Getting Started Guide',
      level: 2,
      icon: BookOpen,
      action: { type: 'route', to: '/page/guide-start' },
      isActive: (loc: Location) => loc.pathname === '/page/guide-start',
    },
  ]
}

/** Route-family test shared by the zone specs and the L2 zone panels. */
export const startsWithAny = (pathname: string, ...prefixes: string[]): boolean =>
  prefixes.some(p => pathname === p || pathname.startsWith(`${p}/`))

const isGuideRoute = (pathname: string): boolean =>
  pathname.startsWith('/page/guide-') ||
  pathname === ROUTE_PATTERNS.aiFirst ||
  pathname.startsWith('/ai-first/')

// ─── App nav tree ─────────────────────────────────────────────────────────────

/**
 * @param _openSearch - retained for the global keyboard shortcut (Ctrl+/)
 * @param canvasRoutes - the seeded canvas route table (hydrated from IndexedDB);
 *   the Guides L2 chapters derive from it.
 */
export function buildAppNavTree(
  _openSearch: () => void,
  canvasRoutes: CanvasRoute[] = [],
  extraNavItems: readonly HostNavItem[] = [],
): NavItem[] {
  const homeChildren = buildHomeChildren()
  const guidesChildren = buildGuidesChildren(canvasRoutes)
  const firstGuideRoute =
    guidesChildren[0]?.action?.type === 'route' ? guidesChildren[0].action.to : '/page/guide-start'

  const mappedHostItems: NavItem[] = extraNavItems.map((hostItem) => {
    const prefixes = [hostItem.to, ...(hostItem.matchPaths ?? [])]
    const children: NavItem[] | undefined = hostItem.children?.map((child) => {
      const childPrefixes = [child.to, ...(child.matchPaths ?? [])]
      return {
        id: child.id,
        label: child.label,
        level: 2 as const,
        ...(child.icon ? { icon: child.icon } : {}),
        action: { type: 'route' as const, to: child.to },
        isActive: (loc: Location) => startsWithAny(loc.pathname, ...childPrefixes),
      }
    })
    return {
      id: hostItem.id,
      label: hostItem.label,
      level: 1 as const,
      railGroup: hostItem.railGroup ?? 'host',
      icon: hostItem.icon,
      action: { type: 'route' as const, to: hostItem.to },
      isActive: (loc: Location) =>
        startsWithAny(loc.pathname, ...prefixes) ||
        Boolean(children?.some((c) => c.isActive?.(loc))),
      ...(children && children.length > 0 ? { children } : {}),
    }
  })

  return [
    {
      id: 'home',
      label: 'Home',
      level: 1,
      icon: HomeIcon,
      action: { type: 'route', to: ROUTE_PATTERNS.home },
      isActive: (loc) =>
        loc.pathname === '/' ||
        loc.pathname === '' ||
        loc.pathname === ROUTE_PATTERNS.home,
      children: homeChildren,
    },

    // 1. Journal — daily schedule, log, upcoming/past days, playgrounds
    {
      id: 'journal',
      label: 'Journal',
      level: 1,
      railGroup: 'workspace',
      icon: Calendar,
      action: { type: 'route', to: ROUTE_PATTERNS.journal },
      isActive: (loc: Location) => startsWithAny(loc.pathname, '/journal', '/day', '/playground'),
      applyFooter: true,
      panel: JournalViewConditionsPanel,
    },

    // 2. Library — All Notes (default), Notebooks, Pages, Feeds & Sources
    {
      id: 'library',
      label: 'Library',
      level: 1,
      railGroup: 'workspace',
      icon: Library,
      action: { type: 'route', to: ROUTE_PATTERNS.notes },
      isActive: (loc: Location) =>
        !isGuideRoute(loc.pathname) &&
        startsWithAny(
          loc.pathname,
          '/notes',
          '/note',
          '/notebooks',
          '/notebook',
          '/pages',
          '/page',
          '/canvas',
          '/feeds',
          '/feed',
        ),
      applyFooter: true,
      panel: LibraryZonePanel,
    },

    // 3. Analyze — Sessions, Metric Explorer, Dashboards
    {
      id: 'analyze',
      label: 'Analyze',
      level: 1,
      railGroup: 'analytics',
      icon: ChartBarIcon,
      action: { type: 'route', to: ROUTE_PATTERNS.sessions },
      isActive: (loc: Location) =>
        startsWithAny(loc.pathname, '/sessions', '/session', '/results', '/dashboards', '/dashboard'),
      applyFooter: true,
      panel: AnalyzeZonePanel,
    },

    // 4. Catalog — Efforts, Equipment, Tags
    {
      id: 'catalog',
      label: 'Catalog',
      level: 1,
      railGroup: 'catalog',
      icon: Flame,
      action: { type: 'route', to: ROUTE_PATTERNS.efforts },
      isActive: (loc: Location) =>
        isEffortsPath(loc.pathname) ||
        isEquipmentPath(loc.pathname) ||
        startsWithAny(loc.pathname, '/tags', '/t'),
      applyFooter: true,
      panel: CatalogZonePanel,
    },

    // 5. Guides — dedicated learning & syntax reference zone
    {
      id: 'guides',
      label: 'Guides',
      level: 1,
      railGroup: 'learn',
      icon: BookOpen,
      action: { type: 'route', to: firstGuideRoute },
      isActive: (loc: Location) => isGuideRoute(loc.pathname),
      children: guidesChildren,
    },

    ...mappedHostItems,

    // Settings — grouped into 3 calm sections of <=3 items
    {
      id: 'settings',
      label: 'Settings',
      level: 1,
      icon: Settings,
      action: { type: 'route', to: ROUTE_PATTERNS.settingsAppearance },
      isActive: (loc: Location) => startsWithAny(loc.pathname, '/settings'),
      children: [
        {
          id: 'settings-group-preferences',
          label: 'Preferences',
          level: 2,
          staticGroup: true,
          action: { type: 'none' },
          children: [
            {
              id: 'settings-appearance',
              label: 'Appearance',
              level: 2,
              icon: Paintbrush,
              action: { type: 'route', to: ROUTE_PATTERNS.settingsAppearance },
              isActive: (loc: Location) =>
                loc.pathname === ROUTE_PATTERNS.settings ||
                loc.pathname === ROUTE_PATTERNS.settingsAppearance,
            },
            {
              id: 'settings-profile',
              label: 'Profile',
              level: 2,
              icon: UserRound,
              action: { type: 'route', to: ROUTE_PATTERNS.settingsProfile },
              isActive: (loc: Location) => loc.pathname === ROUTE_PATTERNS.settingsProfile,
            },
            {
              id: 'settings-sound-profiles',
              label: 'Sound Profiles',
              level: 2,
              icon: Volume2,
              action: { type: 'route', to: ROUTE_PATTERNS.settingsSoundProfiles },
              isActive: (loc: Location) => loc.pathname === ROUTE_PATTERNS.settingsSoundProfiles,
            },
          ],
        },
        {
          id: 'settings-group-data-sync',
          label: 'Data & Sync',
          level: 2,
          staticGroup: true,
          action: { type: 'none' },
          children: [
            {
              id: 'settings-storage',
              label: 'Storage',
              level: 2,
              icon: Database,
              action: { type: 'route', to: ROUTE_PATTERNS.settingsStorage },
              isActive: (loc: Location) => loc.pathname === ROUTE_PATTERNS.settingsStorage,
            },
            {
              id: 'settings-sync',
              label: 'Sync',
              level: 2,
              icon: CloudDownload,
              action: { type: 'route', to: ROUTE_PATTERNS.settingsSync },
              isActive: (loc: Location) => loc.pathname === ROUTE_PATTERNS.settingsSync,
            },
            {
              id: 'settings-queries',
              label: 'Saved Queries',
              level: 2,
              icon: CodeBracketIcon,
              action: { type: 'route', to: ROUTE_PATTERNS.settingsQueries },
              isActive: (loc: Location) => loc.pathname === ROUTE_PATTERNS.settingsQueries,
            },
          ],
        },
        {
          id: 'settings-group-system',
          label: 'System',
          level: 2,
          staticGroup: true,
          action: { type: 'none' },
          children: [
            {
              id: 'settings-tags',
              label: 'Tag Types',
              level: 2,
              icon: Tag,
              action: { type: 'route', to: ROUTE_PATTERNS.settingsTags },
              isActive: (loc: Location) => loc.pathname === ROUTE_PATTERNS.settingsTags,
            },
            {
              id: 'settings-calcs',
              label: 'Calculations',
              level: 2,
              icon: Calculator,
              action: { type: 'route', to: '/settings/library/calcs' },
              isActive: (loc: Location) => loc.pathname === '/settings/library/calcs',
            },
            {
              id: 'settings-system',
              label: 'System',
              level: 2,
              icon: Sliders,
              action: { type: 'route', to: ROUTE_PATTERNS.settingsSystem },
              isActive: (loc: Location) => loc.pathname === ROUTE_PATTERNS.settingsSystem,
            },
          ],
        },
      ],
    },
  ]
}

/** Static default tree (no search handler, no canvas children) — kept for tests / storybook. */
export const appNavTree: NavItem[] = buildAppNavTree(() => {})
