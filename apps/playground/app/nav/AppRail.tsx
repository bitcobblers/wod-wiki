/**
 * AppRail — 72px labeled icon rail (general layout, leftmost column).
 *
 * Carries the brand Home trigger, the 5 labeled task-oriented L1 zones
 * (Journal, Library, Analyze, Catalog, Guides), and the bottom utility cluster
 * (Find, Quick Settings popover, Settings) inside a single `<nav aria-label="Primary">`
 * landmark so there are no fragmented links outside navigation semantics.
 */

import { Fragment, type ComponentType } from 'react'
import { Settings } from 'lucide-react'
import { MagnifyingGlassIcon } from '@heroicons/react/20/solid'
import { useNavigate, useLocation } from 'react-router-dom'
import type { Location } from 'react-router-dom'
import { cn } from '@/lib/utils'
import { TEST_IDS } from '@/lib/testIds'
import { WodWikiMark } from '@/components/atoms/WodWikiBrand'

import { useNav } from './NavContext'
import { executeNavAction } from './navTypes'
import { isItemActive } from './NavSidebar'
import { useCloseNavigationDrawer } from './NavigationDrawerContext'
import type { NavItem, NavActionDeps } from './navTypes'
import { APP_VERSION } from '../lib/appVersion'
import { QuickUtilityPopover } from './QuickUtilityPopover'
import { useWodHost } from '../host/WodHostContext'

export function AppRail({
  onSearch,
  onCreate: _onCreate,
  variant = 'rail',
}: {
  onSearch: () => void
  onCreate?: () => void
  variant?: 'rail' | 'mobile-list'
}) {
  const { tree, navState, dispatch } = useNav()
  const host = useWodHost()
  const navigate = useNavigate()
  const location = useLocation()
  const homeTarget = host.defaultHomeRoute ?? '/'
  const brandLabel = host.brandLabel ? `${host.brandLabel} home` : 'Wod Wiki home'
  // Mobile drawer: settings is an external flow — dismiss explicitly (no-op on
  // desktop, where the seam defaults to nothing). Create/search close earlier
  // in the drawer's wrappers; L1 destinations intentionally keep it open.
  const closeDrawer = useCloseNavigationDrawer()

  const deps: NavActionDeps = {
    navigate: (to, opts) => {
      void navigate(to, { replace: opts?.replace })
    },
    setQueryParam: () => {},
    scrollToSection: () => {},
  }

  const isMobileList = variant === 'mobile-list'
  const loc = location as unknown as Location

  // Primary task zones (Home owns the top brand mark; Settings sits in the
  // bottom utility cluster).
  const items = (tree ?? []).filter(
    (item): item is NavItem =>
      item != null &&
      item.icon != null &&
      item.id !== 'home' &&
      item.id !== 'settings',
  )

  // Single-winner active L1 resolution directly from current location so no
  // stale highlight pill can linger after navigating from /equipment, /tags,
  // or nested detail routes.
  const matchedTreeItem = (tree ?? []).find(
    (item) => item != null && isItemActive(item, navState, loc),
  )
  const activeL1Id =
    matchedTreeItem?.id ??
    (location.pathname === '/' || location.pathname === ''
      ? 'home'
      : location.pathname.startsWith('/settings')
        ? 'settings'
        : null)

  const isHomeActive = activeL1Id === 'home'
  const isSettingsActive = activeL1Id === 'settings'

  const mobileRowClass = (active: boolean) =>
    cn(
      'flex w-full min-h-11 items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring',
      active
        ? 'bg-primary/12 font-semibold text-primary'
        : 'font-medium text-muted-foreground hover:bg-muted/60 hover:text-foreground',
    )

  const railButtonClass = (active: boolean) =>
    cn(
      'group relative flex w-[60px] flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1.5 transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring',
      active
        ? 'bg-primary/12 text-primary font-semibold'
        : 'text-muted-foreground font-medium hover:bg-muted/60 hover:text-foreground',
    )

  return (
    <nav
      aria-label="Primary"
      className={
        isMobileList
          ? 'flex h-full w-full flex-col gap-0.5'
          : 'flex h-full w-full flex-col items-center'
      }
    >
      {/* Brand logo — single Home trigger */}
      <div
        className={
          isMobileList
            ? 'w-full'
            : 'flex w-full flex-col items-center -mt-3 pt-3 pb-2.5 bg-muted/35'
        }
      >
        <button
          type="button"
          onClick={() => {
            closeDrawer()
            dispatch({ type: 'SET_ACTIVE_L1', id: host.defaultHomeRoute ? null : 'home' })
            void navigate(homeTarget)
          }}
          title={brandLabel}
          aria-label={brandLabel}
          aria-current={isHomeActive ? 'page' : undefined}
          data-testid={TEST_IDS.NAV_L1_HOME}
          className={
            isMobileList
              ? cn(mobileRowClass(isHomeActive), 'shrink-0')
              : cn(
                  'group relative grid size-10 shrink-0 place-items-center rounded-xl transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring',
                  isHomeActive
                    ? 'bg-primary/12 text-primary ring-1 ring-primary/25'
                    : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                )
          }
        >
          {host.brandSlot ?? (
            <WodWikiMark
              size={isMobileList ? 24 : 32}
              className={cn(
                'shrink-0 shadow-xs shadow-black/15',
                isMobileList ? 'size-6 rounded-[6px]' : 'size-8 rounded-[8px]',
              )}
            />
          )}
          {isMobileList ? (
            <span className="min-w-0 flex-1 truncate">{host.brandLabel ?? 'Home'}</span>
          ) : (
            <>
              <span className="sr-only">{brandLabel}</span>
              {/* Positioned below the brand icon inside the rail column so it never overlaps L2 headings. */}
              <span
                role="tooltip"
                className="pointer-events-none absolute top-full left-1/2 -translate-x-1/2 z-50 mt-1.5 w-max rounded-md border border-border bg-popover px-2 py-1 text-xs text-popover-foreground opacity-0 shadow-md transition-opacity motion-reduce:transition-none group-focus-within:opacity-100 group-hover:opacity-100"
              >
                {brandLabel}
              </span>
            </>
          )}
        </button>
      </div>

      {items.length > 0 && (
        <hr
          aria-orientation="horizontal"
          data-testid={TEST_IDS.NAV_L1_DIVIDER_HOME}
          className={
            isMobileList
              ? 'my-1.5 h-px w-full shrink-0 border-0 bg-border/80'
              : 'm-0 h-px w-full shrink-0 border-0 bg-border/85'
          }
        />
      )}

      {/* 5 Labeled Primary Destinations */}
      <div
        className={
          isMobileList
            ? 'flex w-full flex-col gap-0.5'
            : 'flex w-full flex-col items-center gap-1 pt-2'
        }
      >
        {items.map((item, idx) => {
          const Icon = item.icon as unknown as ComponentType<{ className?: string }>
          const active = activeL1Id === item.id
          const prevGroup = idx > 0 ? items[idx - 1]?.railGroup : undefined
          const showDivider =
            idx > 0 &&
            item.railGroup != null &&
            prevGroup != null &&
            item.railGroup !== prevGroup
          return (
            <Fragment key={item.id}>
              {showDivider && (
                <hr
                  aria-orientation="horizontal"
                  data-testid={`nav-l1-divider-${item.railGroup}`}
                  className={
                    isMobileList
                      ? 'my-1.5 h-px w-full shrink-0 border-0 bg-border/80'
                      : 'my-1.5 h-px w-full shrink-0 border-0 bg-border/75'
                  }
                />
              )}
              <button
                type="button"
                onClick={() => {
                  const hasL2 = Boolean(item.panel || (item.children && item.children.length > 0))
                  if (!isMobileList || !hasL2 || active) {
                    closeDrawer()
                  }
                  dispatch({ type: 'SET_ACTIVE_L1', id: item.id })
                  executeNavAction(item.action, deps)
                }}
                title={item.label}
                aria-label={item.label}
                aria-current={active ? 'page' : undefined}
                data-testid={`nav-l1-${item.id}`}
                className={isMobileList ? mobileRowClass(active) : railButtonClass(active)}
              >
                <Icon
                  className={isMobileList ? 'size-4 shrink-0' : 'size-5 shrink-0'}
                  aria-hidden="true"
                />
                <span
                  className={
                    isMobileList
                      ? 'min-w-0 flex-1 truncate'
                      : 'w-full truncate text-center text-xs leading-tight'
                  }
                >
                  {item.label}
                </span>
              </button>
            </Fragment>
          )
        })}
      </div>

      <div className="flex-1 min-h-2" />

      {/* Bottom Utility Footer: Find (⌘K), Quick Utility Popover, Settings */}
      <hr
        aria-orientation="horizontal"
        className={
          isMobileList
            ? 'my-1.5 h-px w-full shrink-0 border-0 bg-border/80'
            : 'm-0 h-px w-full shrink-0 border-0 bg-border/85'
        }
      />

      <div
        className={
          isMobileList
            ? 'flex w-full flex-col gap-0.5'
            : 'flex w-full flex-col items-center gap-1 -mb-3 pt-2.5 pb-3 bg-muted/35'
        }
      >
        <button
          type="button"
          onClick={onSearch}
          title="Find (⌘K)"
          aria-label="Find"
          data-testid={TEST_IDS.NAV_L1_SEARCH}
          className={isMobileList ? mobileRowClass(false) : railButtonClass(false)}
        >
          <MagnifyingGlassIcon
            className={isMobileList ? 'size-4 shrink-0' : 'size-[18px] shrink-0'}
            aria-hidden="true"
          />
          <span className={isMobileList ? 'min-w-0 flex-1 truncate' : 'text-xs leading-none'}>
            Find
          </span>
        </button>

        <QuickUtilityPopover variant={variant} />

        <button
          type="button"
          onClick={() => {
            closeDrawer()
            dispatch({ type: 'SET_ACTIVE_L1', id: 'settings' })
            void navigate('/settings/appearance')
          }}
          title="Settings"
          aria-label="Settings"
          aria-current={isSettingsActive ? 'page' : undefined}
          data-testid="nav-settings"
          className={isMobileList ? mobileRowClass(isSettingsActive) : railButtonClass(isSettingsActive)}
        >
          <Settings
            className={isMobileList ? 'size-4 shrink-0' : 'size-[18px] shrink-0'}
            aria-hidden="true"
          />
          <span className={isMobileList ? 'min-w-0 flex-1 truncate' : 'text-xs leading-none'}>
            Settings
          </span>
          {!isMobileList && (
            /* Hover/focus popover anchored at bottom edge so it never overlaps L2 sidebar headings. */
            <span
              role="tooltip"
              className="pointer-events-none absolute bottom-0 left-full z-50 ml-3 w-max rounded-md border border-border bg-popover px-2 py-1 text-xs text-popover-foreground opacity-0 shadow-md transition-opacity motion-reduce:transition-none group-focus-within:opacity-100 group-hover:opacity-100"
            >
              Settings (v{APP_VERSION})
            </span>
          )}
        </button>

        {host.accountSlot && (
          <div className={isMobileList ? 'w-full pt-1' : 'flex w-full flex-col items-center pt-1'}>
            {host.accountSlot}
          </div>
        )}
      </div>
    </nav>
  )
}
