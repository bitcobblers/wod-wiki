/**
 * AnalyzeZonePanel — consolidated L2 panel for the Analyze L1 zone.
 *
 * Groups Sessions (/sessions), Metric Explorer (/dashboards), and Saved /
 * Prebuilt Dashboards (/dashboard/:slug) into one cohesive analysis sidebar.
 */

import { useLocation, useNavigate } from 'react-router-dom'
import { TEST_IDS } from '@/lib/testIds'
import type { Location } from 'react-router-dom'
import { ClipboardList, Compass } from 'lucide-react'
import { SidebarItem, SidebarLabel, SidebarSection } from '@/components/organisms/layout/Sidebar'
import { ROUTE_PATTERNS } from '../../lib/routes'
import { SESSIONS_STREAM_PROFILE } from '../../views/stream/streamProfile'
import type { NavPanelProps } from '../navTypes'
import { startsWithAny } from '../appNavTree'
import { useCloseNavigationDrawer } from '../NavigationDrawerContext'
import { createConditionsNavPanel } from './ConditionsNavPanel'
import { DashboardsNavPanel } from './DashboardsNavPanel'

const SessionsConditionsPanel = createConditionsNavPanel({
  landingLabel: 'All Sessions',
  icon: ClipboardList,
  route: ROUTE_PATTERNS.sessions,
  profile: SESSIONS_STREAM_PROFILE,
  familyActive: (loc: Location) => startsWithAny(loc.pathname, '/sessions', '/session', '/results'),
  hideLandingRow: true,
})

export function AnalyzeZonePanel(props: NavPanelProps) {
  const location = useLocation()
  const navigate = useNavigate()
  const closeDrawer = useCloseNavigationDrawer()

  const pathname = location.pathname
  const hasQuery = Boolean(new URLSearchParams(location.search).get('q')?.trim())
  const onSessions = startsWithAny(pathname, '/sessions', '/session', '/results')
  const onExplorer = pathname === ROUTE_PATTERNS.dashboards

  const go = (to: string) => {
    void navigate(to)
    closeDrawer()
  }

  return (
    <div className="flex flex-col" data-testid={TEST_IDS.ANALYZE_ZONE_PANEL}>
      <SidebarSection data-testid={TEST_IDS.ANALYZE_ZONE_PLACES}>
        <SidebarItem
          current={onSessions && !hasQuery}
          data-testid={TEST_IDS.ANALYZE_PLACE_SESSIONS}
          onClick={() => go(ROUTE_PATTERNS.sessions)}
        >
          <ClipboardList data-slot="icon" aria-hidden="true" />
          <SidebarLabel>Sessions</SidebarLabel>
        </SidebarItem>
        <SidebarItem
          current={onExplorer}
          data-testid={TEST_IDS.ANALYZE_PLACE_EXPLORER}
          onClick={() => go(ROUTE_PATTERNS.dashboards)}
        >
          <Compass data-slot="icon" aria-hidden="true" />
          <SidebarLabel>Metric Explorer</SidebarLabel>
        </SidebarItem>
      </SidebarSection>

      {onSessions && (
        <div className="mt-2 border-t border-border/50 pt-1">
          <SessionsConditionsPanel {...props} />
        </div>
      )}

      <div className="mt-2 border-t border-border/50 pt-1">
        <DashboardsNavPanel {...props} hideExplorerRow />
      </div>
    </div>
  )
}
