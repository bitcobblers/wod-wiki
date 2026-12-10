/**
 * NavSidebar — shell zone 2: steady Zone Places & Saved Views sidebar.
 *
 * Rendering layers (top → bottom):
 *   1. Context heading (active L1 label)
 *   2. Steady L2 panel (children list or custom zone panel for the active L1)
 *   3. Optional route-declared navSpec links (if any)
 *
 * L2 stays anchored to the active L1 zone on every route — detail pages publish
 * their entity relationships into L3 (`l3Connections`) instead of wiping L2.
 * L1 destinations live in AppRail (icon ribbon), shared by desktop and the
 * mobile drawer.
 */

import { Suspense } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import type { Location } from 'react-router-dom'
import { PinOff } from 'lucide-react'
import { cn } from '@/lib/utils'

import {
  Sidebar,
  SidebarBody,
  SidebarHeader,
  SidebarHeading,
  SidebarItem,
  SidebarLabel,
  SidebarSection,
} from '@/components/organisms/layout/Sidebar'
import { SidebarAccordion } from '@/components/organisms/layout/SidebarAccordion'

import { useNav } from './NavContext'
import { executeNavAction } from './navTypes'
import { useCloseNavigationDrawer } from './NavigationDrawerContext'
import type { NavItem, NavActionDeps, NavState } from './navTypes'
import { MenuList, useResolvedMenu } from './MenuList'
import type { MenuSpec } from './menuModel'

// ─── helpers ─────────────────────────────────────────────────────────────────

function useNavDeps(): NavActionDeps {
  const navigate = useNavigate()
  const { scrollToSection } = useNav()

  return {
    navigate: (to, opts) => {
      void navigate(to, { replace: opts?.replace })
    },
    setQueryParam: (_params, _replace) => {
      // Sidebar clicks on L3 section items use scrollToSection instead.
      // URL query params are updated by the page's IntersectionObserver.
    },
    scrollToSection,
  }
}

function useNavAction() {
  const deps = useNavDeps()
  const closeDrawer = useCloseNavigationDrawer()

  return (item: NavItem) => {
    closeDrawer()
    executeNavAction(item.action, deps)
  }
}

export function isItemActive(item: NavItem, navState: NavState, location: Location): boolean {
  if (item.isActive) return item.isActive(location as unknown as Location, navState)
  if (item.action.type === 'route') {
    return item.action.to === '/'
      ? location.pathname === '/' || location.pathname === ''
      : location.pathname === item.action.to
  }
  if (item.action.type === 'scroll') return navState.activeL3Id === item.action.sectionId
  if (item.action.type === 'query') return navState.activeL3Id === item.id
  return false
}

// ─── L2 children list renderer ────────────────────────────────────────────────

function L2ChildrenList({ items }: { items: NavItem[] }) {
  const { navState } = useNav()
  const location = useLocation()
  const handleAction = useNavAction()

  const hasStaticGroups = items.some(child => child.staticGroup && child.children && child.children.length > 0)

  if (hasStaticGroups) {
    return (
      <div className="flex flex-col gap-5">
        {items.map(child => {
          if (child.staticGroup && child.children && child.children.length > 0) {
            return (
              <SidebarSection key={child.id} data-testid={child.id}>
                <SidebarHeading className="text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">
                  {child.label}
                </SidebarHeading>
                {child.children.map(gc => {
                  const gcActive = isItemActive(gc, navState, location)
                  return (
                    <SidebarItem
                      key={gc.id}
                      onClick={() => handleAction(gc)}
                      current={gcActive}
                    >
                      {gc.icon && <gc.icon data-slot="icon" aria-hidden="true" />}
                      <SidebarLabel>{gc.label}</SidebarLabel>
                    </SidebarItem>
                  )
                })}
              </SidebarSection>
            )
          }
          const active = isItemActive(child, navState, location)
          return (
            <SidebarItem
              key={child.id}
              onClick={() => handleAction(child)}
              current={active}
            >
              {child.icon && <child.icon data-slot="icon" aria-hidden="true" />}
              <SidebarLabel>{child.label}</SidebarLabel>
            </SidebarItem>
          )
        })}
      </div>
    )
  }

  return (
    <SidebarSection>
      {items.map(child => {
        const active = isItemActive(child, navState, location)

        // Accordion group (e.g. Syntax with sub-pages)
        if (child.children && child.children.length > 0) {
          return (
            <SidebarAccordion
              key={child.id}
              title={child.label}
              count={child.children.length}
              defaultOpen={child.children.some(gc => isItemActive(gc, navState, location))}
              collapsible={child.id !== 'syntax-group'}
              buttonClassName="text-xs font-bold tracking-[0.14em] text-muted-foreground"
            >
              {child.children.map(gc => {
                const gcActive = isItemActive(gc, navState, location)
                return (
                  <SidebarItem
                    key={gc.id}
                    onClick={() => handleAction(gc)}
                    current={gcActive}
                  >
                    {gc.icon && <gc.icon data-slot="icon" />}
                    <SidebarLabel>{gc.label}</SidebarLabel>
                  </SidebarItem>
                )
              })}
            </SidebarAccordion>
          )
        }

        // Flat item
        return (
          <div key={child.id} className="group relative flex min-w-0 items-center">
            <SidebarItem
              onClick={child.disabled ? undefined : () => handleAction(child)}
              current={active}
              disabled={child.disabled}
              aria-label={child.disabled ? `${child.label} (coming soon)` : undefined}
              className={cn('min-w-0 flex-1', child.disabled && 'opacity-60')}
            >
              {child.icon && <child.icon data-slot="icon" />}
              <SidebarLabel>{child.disabled ? '+' : child.label}</SidebarLabel>
            </SidebarItem>
            {child.onTogglePin && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  child.onTogglePin?.()
                }}
                title={child.pinned ? 'Unpin from sidebar' : 'Pin to sidebar'}
                aria-label={child.pinned ? `Unpin ${child.label}` : `Pin ${child.label}`}
                className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 p-1 max-lg:min-h-11 max-lg:min-w-11 flex items-center justify-center text-muted-foreground hover:text-foreground transition-opacity"
              >
                <PinOff className="size-3.5" />
              </button>
            )}
          </div>
        )
      })}
    </SidebarSection>
  )
}

// ─── Main component ───────────────────────────────────────────────────────────

export function NavSidebar({ navSpec }: { navSpec?: MenuSpec }) {
  const { tree, navState, dispatch } = useNav()
  const location = useLocation()
  const resolvedNav = useResolvedMenu(navSpec)

  // Find which L1 is currently active (fall back to location match on initial render)
  const activeL1 =
    (tree ?? []).find(item => item?.id === navState.activeL1Id) ??
    (tree ?? []).find(item => item != null && isItemActive(item, navState, location)) ??
    null

  // Render the steady L2 zone for the active L1 — never replaced by route
  // context links (detail relationships publish to L3 `l3Connections` instead).
  const renderL2 = () => {
    if (!activeL1) return null

    // Custom panel (Journal, Notebooks, Pages, Efforts, Equipment, Tags, Dashboards, Sessions)
    if (activeL1.panel) {
      const Panel = activeL1.panel
      return (
        <div className="border-b border-border/40 pb-2 mb-2">
          <Suspense fallback={null}>
            <Panel item={activeL1} navState={navState} dispatch={dispatch} />
          </Suspense>
        </div>
      )
    }

    // Children list (Home docs/guides, Settings)
    if (activeL1.children && activeL1.children.length > 0) {
      return (
        <div className="border-b border-border/40 pb-2 mb-2">
          <L2ChildrenList items={activeL1.children} />
        </div>
      )
    }

    return null
  }

  return (
    <Sidebar aria-label={activeL1 ? `${activeL1.label} places` : 'Workspace'}>
      {/* ── Context heading ───────────────────────────────────────────────── */}
      {/* Names the active section above its L2 panel; the L1 icon rail
          (AppRail) carries destinations on both desktop and mobile drawer. */}
      <SidebarHeader>
        <div className="px-2 pt-3 pb-1 text-xs font-bold uppercase tracking-[0.14em] text-muted-foreground">
          {activeL1?.label ?? 'Wod Wiki'}
        </div>
      </SidebarHeader>

      {/* ── Body ─────────────────────────────────────────────────────────── */}
      <SidebarBody>
        {/* Steady L2 — active zone panel or static children */}
        {renderL2()}
        {resolvedNav.length > 0 && (
          <div className="pt-1">
            <MenuList entries={resolvedNav} />
          </div>
        )}
      </SidebarBody>
    </Sidebar>
  )
}
