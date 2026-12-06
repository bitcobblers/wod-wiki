/**
 * LibraryZonePanel — consolidated L2 panel for the Library L1 zone.
 *
 * Brings All Notes (/notes), Notebooks (/notebooks), Pages (/pages), and
 * Feeds & Sources (/feeds) together in one calm L2 place switcher, while
 * keeping each sub-surface's route-keyed ConditionsNavPanel (saved WQL views +
 * Recent items) bound to its own canonical route. Guide chapters now live in
 * the dedicated Guides L1 zone so they never flood Library or Pages L2.
 */

import { useLocation, useNavigate } from 'react-router-dom'
import type { Location } from 'react-router-dom'
import { File, FileQuestion, FileText, Library, Rss } from 'lucide-react'
import { SidebarItem, SidebarLabel, SidebarSection } from '@/components/organisms/layout/Sidebar'
import { TEST_IDS } from '@/lib/testIds'
import { ROUTE_PATTERNS } from '../../lib/routes'
import {
  FEEDS_STREAM_PROFILE,
  NOTEBOOKS_STREAM_PROFILE,
  NOTES_STREAM_PROFILE,
  PAGES_STREAM_PROFILE,
} from '../../views/stream/streamProfile'
import type { NavItem, NavPanelProps } from '../navTypes'
import { startsWithAny } from '../appNavTree'
import { useCloseNavigationDrawer } from '../NavigationDrawerContext'
import { createConditionsNavPanel } from './ConditionsNavPanel'

const ORPHANED_NOTES_WQL = ':note{!notebook:*}'

function isOrphanedNotesLocation(loc: Location): boolean {
  if (loc.pathname !== ROUTE_PATTERNS.notes) return false
  return new URLSearchParams(loc.search).get('q')?.trim() === ORPHANED_NOTES_WQL
}

const ORPHANED_NOTES_CHILD: NavItem = {
  id: TEST_IDS.PAGES_SUB_ORPHANED_NOTES,
  label: 'Orphaned notes',
  level: 2,
  icon: FileQuestion,
  action: {
    type: 'route',
    to: `${ROUTE_PATTERNS.notes}?q=${encodeURIComponent(ORPHANED_NOTES_WQL)}`,
  },
  isActive: isOrphanedNotesLocation,
}

const NotesConditionsPanel = createConditionsNavPanel({
  landingLabel: 'All notes',
  icon: FileText,
  route: ROUTE_PATTERNS.notes,
  profile: NOTES_STREAM_PROFILE,
  extraChildren: [ORPHANED_NOTES_CHILD],
  familyActive: (loc: Location) =>
    (loc.pathname === '/notes' && !isOrphanedNotesLocation(loc)) ||
    (loc.pathname.startsWith('/note/') && !loc.pathname.startsWith('/notebook')),
  hideLandingRow: true,
})

const NotebooksConditionsPanel = createConditionsNavPanel({
  landingLabel: 'All notebooks',
  icon: Library,
  route: ROUTE_PATTERNS.notebooks,
  profile: NOTEBOOKS_STREAM_PROFILE,
  familyActive: (loc: Location) => startsWithAny(loc.pathname, '/notebooks', '/notebook'),
  hideLandingRow: true,
})

const PagesConditionsPanel = createConditionsNavPanel({
  landingLabel: 'My Pages',
  icon: File,
  route: ROUTE_PATTERNS.pages,
  profile: PAGES_STREAM_PROFILE,
  familyActive: (loc: Location) =>
    startsWithAny(loc.pathname, '/pages', '/canvas') ||
    (startsWithAny(loc.pathname, '/page') && !loc.pathname.startsWith('/page/guide-')),
  hideLandingRow: true,
})

const FeedsConditionsPanel = createConditionsNavPanel({
  landingLabel: 'All feeds',
  icon: Rss,
  route: ROUTE_PATTERNS.feeds,
  profile: FEEDS_STREAM_PROFILE,
  familyActive: (loc: Location) => startsWithAny(loc.pathname, '/feeds', '/feed'),
  hideLandingRow: true,
})

export function LibraryZonePanel(props: NavPanelProps) {
  const location = useLocation()
  const navigate = useNavigate()
  const closeDrawer = useCloseNavigationDrawer()

  const pathname = location.pathname
  const hasQuery = Boolean(new URLSearchParams(location.search).get('q')?.trim())
  const onNotebooks = startsWithAny(pathname, '/notebooks', '/notebook')
  const onFeeds = startsWithAny(pathname, '/feeds', '/feed')
  const onPages =
    startsWithAny(pathname, '/pages', '/canvas') ||
    (startsWithAny(pathname, '/page') && !pathname.startsWith('/page/guide-'))
  const onNotes = !onNotebooks && !onFeeds && !onPages

  const go = (to: string) => {
    void navigate(to)
    closeDrawer()
  }

  return (
    <div className="flex flex-col" data-testid={TEST_IDS.LIBRARY_ZONE_PANEL}>
      <SidebarSection data-testid={TEST_IDS.LIBRARY_ZONE_PLACES}>
        <SidebarItem
          current={onNotes && !hasQuery}
          data-testid={TEST_IDS.LIBRARY_PLACE_NOTES}
          onClick={() => go(ROUTE_PATTERNS.notes)}
        >
          <FileText data-slot="icon" aria-hidden="true" />
          <SidebarLabel>All Notes</SidebarLabel>
        </SidebarItem>
        <SidebarItem
          current={onNotebooks && !hasQuery}
          data-testid={TEST_IDS.LIBRARY_PLACE_NOTEBOOKS}
          onClick={() => go(ROUTE_PATTERNS.notebooks)}
        >
          <Library data-slot="icon" aria-hidden="true" />
          <SidebarLabel>Notebooks</SidebarLabel>
        </SidebarItem>
        <SidebarItem
          current={onPages && !hasQuery}
          data-testid={TEST_IDS.LIBRARY_PLACE_PAGES}
          onClick={() => go(ROUTE_PATTERNS.pages)}
        >
          <File data-slot="icon" aria-hidden="true" />
          <SidebarLabel>Pages</SidebarLabel>
        </SidebarItem>
        <SidebarItem
          current={onFeeds && !hasQuery}
          data-testid={TEST_IDS.LIBRARY_PLACE_FEEDS}
          onClick={() => go(ROUTE_PATTERNS.feeds)}
        >
          <Rss data-slot="icon" aria-hidden="true" />
          <SidebarLabel>Feeds &amp; Sources</SidebarLabel>
        </SidebarItem>
      </SidebarSection>

      <div className="mt-2 border-t border-border/50 pt-1">
        {onNotebooks ? (
          <NotebooksConditionsPanel {...props} />
        ) : onFeeds ? (
          <FeedsConditionsPanel {...props} />
        ) : onPages ? (
          <PagesConditionsPanel {...props} />
        ) : (
          <NotesConditionsPanel {...props} />
        )}
      </div>
    </div>
  )
}
