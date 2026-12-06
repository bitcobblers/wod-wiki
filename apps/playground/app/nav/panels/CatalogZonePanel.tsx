/**
 * CatalogZonePanel — consolidated L2 panel for the Catalog L1 zone.
 *
 * Groups Efforts (/efforts), Equipment (/equipment), and Tags (/tags) into
 * one calm L2 place switcher with mutually exclusive active detection and
 * route-keyed ConditionsNavPanels (including collapsible long Tags lists).
 */

import { useLocation, useNavigate } from 'react-router-dom'
import { TEST_IDS } from '@/lib/testIds'
import type { Location } from 'react-router-dom'
import { Dumbbell, Flame, Tag } from 'lucide-react'
import { SidebarItem, SidebarLabel, SidebarSection } from '@/components/organisms/layout/Sidebar'
import { ROUTE_PATTERNS, isEffortsPath, isEquipmentPath } from '../../lib/routes'
import {
  EFFORTS_STREAM_PROFILE,
  EQUIPMENT_STREAM_PROFILE,
  TAGS_STREAM_PROFILE,
} from '../../views/stream/streamProfile'
import type { NavPanelProps } from '../navTypes'
import { startsWithAny } from '../appNavTree'
import { useCloseNavigationDrawer } from '../NavigationDrawerContext'
import { createConditionsNavPanel } from './ConditionsNavPanel'

const EffortsConditionsPanel = createConditionsNavPanel({
  landingLabel: 'All Efforts',
  icon: Flame,
  route: ROUTE_PATTERNS.efforts,
  profile: EFFORTS_STREAM_PROFILE,
  familyActive: (loc: Location) => isEffortsPath(loc.pathname),
  hideLandingRow: true,
})

const EquipmentConditionsPanel = createConditionsNavPanel({
  landingLabel: 'All Equipment',
  icon: Dumbbell,
  route: ROUTE_PATTERNS.equipment,
  profile: EQUIPMENT_STREAM_PROFILE,
  familyActive: (loc: Location) => isEquipmentPath(loc.pathname),
  hideLandingRow: true,
})

const TagsConditionsPanel = createConditionsNavPanel({
  landingLabel: 'All Tags',
  icon: Tag,
  route: ROUTE_PATTERNS.tags,
  profile: TAGS_STREAM_PROFILE,
  familyActive: (loc: Location) =>
    !isEffortsPath(loc.pathname) &&
    !isEquipmentPath(loc.pathname) &&
    startsWithAny(loc.pathname, '/tags', '/t'),
  hideLandingRow: true,
  collapseAfter: 5,
})

export function CatalogZonePanel(props: NavPanelProps) {
  const location = useLocation()
  const navigate = useNavigate()
  const closeDrawer = useCloseNavigationDrawer()

  const pathname = location.pathname
  const hasQuery = Boolean(new URLSearchParams(location.search).get('q')?.trim())
  const onEfforts = isEffortsPath(pathname)
  const onEquipment = !onEfforts && isEquipmentPath(pathname)
  const onTags = !onEfforts && !onEquipment && startsWithAny(pathname, '/tags', '/t')

  const go = (to: string) => {
    void navigate(to)
    closeDrawer()
  }

  return (
    <div className="flex flex-col" data-testid={TEST_IDS.CATALOG_ZONE_PANEL}>
      <SidebarSection data-testid={TEST_IDS.CATALOG_ZONE_PLACES}>
        <SidebarItem
          current={onEfforts && !hasQuery}
          data-testid={TEST_IDS.CATALOG_PLACE_EFFORTS}
          onClick={() => go(ROUTE_PATTERNS.efforts)}
        >
          <Flame data-slot="icon" aria-hidden="true" />
          <SidebarLabel>Efforts</SidebarLabel>
        </SidebarItem>
        <SidebarItem
          current={onEquipment && !hasQuery}
          data-testid={TEST_IDS.CATALOG_PLACE_EQUIPMENT}
          onClick={() => go(ROUTE_PATTERNS.equipment)}
        >
          <Dumbbell data-slot="icon" aria-hidden="true" />
          <SidebarLabel>Equipment</SidebarLabel>
        </SidebarItem>
        <SidebarItem
          current={onTags && !hasQuery}
          data-testid={TEST_IDS.CATALOG_PLACE_TAGS}
          onClick={() => go(ROUTE_PATTERNS.tags)}
        >
          <Tag data-slot="icon" aria-hidden="true" />
          <SidebarLabel>Tags</SidebarLabel>
        </SidebarItem>
      </SidebarSection>

      <div className="mt-2 border-t border-border/50 pt-1">
        {onEquipment ? (
          <EquipmentConditionsPanel {...props} />
        ) : onTags ? (
          <TagsConditionsPanel {...props} />
        ) : (
          <EffortsConditionsPanel {...props} />
        )}
      </div>
    </div>
  )
}
