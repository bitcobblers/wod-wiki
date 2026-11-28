/**
 * layoutMeta — shared layout labels, icons, and route-constrained layout
 * resolution for StreamViewPopover, ConditionsNavPanel, and SaveWqlShortcutDialog.
 */
import {
  CalendarDays,
  CalendarRange,
  LayoutGrid,
  List,
  Table2,
} from 'lucide-react'
import { LAYOUT_MODES, type LayoutMode } from '../../lib/viewSettingsStorage'

export const LAYOUT_LABEL: Record<LayoutMode, string> = {
  cards: 'Cards',
  rows: 'Table',
  feed: 'Feed',
  agenda: 'Agenda',
  planner: 'Planner',
}

export function LayoutIcon({
  mode,
  className = 'size-3.5',
}: {
  mode: LayoutMode
  className?: string
}) {
  switch (mode) {
    case 'cards':
      return <LayoutGrid className={className} aria-hidden="true" />
    case 'rows':
      return <Table2 className={className} aria-hidden="true" />
    case 'feed':
      return <List className={className} aria-hidden="true" />
    case 'agenda':
      return <CalendarDays className={className} aria-hidden="true" />
    case 'planner':
      return <CalendarRange className={className} aria-hidden="true" />
  }
}

export interface LayoutCapableProfile {
  availableLayouts?: readonly LayoutMode[]
  calendarCapable?: boolean
}

/**
 * Resolve the layouts a stream route offers. Honors an explicit
 * `profile.availableLayouts` list when present; otherwise falls back to
 * `calendarCapable` (matching QueriableStreamView).
 */
export function resolveAvailableLayouts(
  profile?: LayoutCapableProfile,
): readonly LayoutMode[] {
  if (profile?.availableLayouts && profile.availableLayouts.length > 0) {
    return profile.availableLayouts
  }
  return profile?.calendarCapable
    ? LAYOUT_MODES
    : LAYOUT_MODES.filter((mode) => mode !== 'agenda' && mode !== 'planner')
}
