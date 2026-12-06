/**
 * MobileBottomNav — 5-slot gym-floor bottom navigation bar (<1024px).
 *
 * Replaces the old 3-FAB corner stack with tactile, zero-occlusion navigation:
 *   1. Journal  (/journal)
 *   2. Library  (/notes — Notes & Notebooks)
 *   3. + New    (prominent center primary action → openCreateJournal)
 *   4. Analyze  (/sessions — Sessions & Dashboards)
 *   5. More     (opens the single-column drill-down navigation drawer)
 *
 * Auto-yields cleanly during live fullscreen workout timers, mobile editor
 * decks, or virtual keyboards.
 */
import { useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { BarChart3, BookOpen, Calendar, Menu, Plus } from 'lucide-react'
import { cn } from '@/lib/utils'
import { TEST_IDS } from '@/lib/testIds'
import { ROUTE_PATTERNS } from '../lib/routes'
import { useOptionalNav } from './NavContext'
import { useMobileChromeYield } from './useMobileChromeYield'
import { startsWithAny } from './appNavTree'

export interface MobileBottomNavProps {
  onOpenMore: () => void
  moreOpen?: boolean
}

export function MobileBottomNav({ onOpenMore, moreOpen = false }: MobileBottomNavProps) {
  const navigate = useNavigate()
  const location = useLocation()
  const nav = useOptionalNav()
  const navRef = useRef<HTMLElement>(null)
  const peekOpen = Boolean(nav?.navState?.inspectorDrawerOpen || nav?.peekTarget)
  const yielded = useMobileChromeYield({
    forceYield: peekOpen,
    ignoreContainerRef: navRef,
  })

  const pathname = location.pathname
  const isJournal = startsWithAny(pathname, '/journal', '/day', '/playground')
  const isLibrary = startsWithAny(pathname, '/notes', '/note', '/notebooks', '/notebook', '/pages', '/page', '/canvas')
  const isAnalyze = startsWithAny(pathname, '/sessions', '/session', '/results', '/dashboards', '/dashboard')
  const isMore =
    moreOpen ||
    startsWithAny(pathname, '/efforts', '/effort', '/equipment', '/tags', '/t', '/settings', '/feeds', '/feed')

  const tabClass = (active: boolean) =>
    cn(
      'flex min-h-11 min-w-11 flex-1 flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1 text-[11px] font-medium transition-colors',
      'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
      active
        ? 'text-primary font-semibold'
        : 'text-muted-foreground hover:text-foreground active:text-foreground',
    )

  return (
    <nav
      ref={navRef}
      aria-label="Mobile navigation"
      aria-hidden={yielded || undefined}
      data-testid={TEST_IDS.MOBILE_BOTTOM_NAV}
      className={cn(
        'lg:hidden fixed inset-x-0 bottom-0 z-30 border-t border-border bg-card/95 backdrop-blur-md',
        'pb-[env(safe-area-inset-bottom,0px)] transition-opacity duration-150 ease-out',
        yielded && 'invisible pointer-events-none opacity-0',
      )}
    >
      <div className="mx-auto flex h-16 max-w-lg items-center justify-around gap-1 px-2">
        <button
          type="button"
          onClick={() => void navigate(ROUTE_PATTERNS.journal)}
          aria-current={isJournal ? 'page' : undefined}
          data-testid={TEST_IDS.MOBILE_BOTTOM_NAV_JOURNAL}
          className={tabClass(isJournal)}
        >
          <span
            className={cn(
              'flex h-7 w-10 items-center justify-center rounded-full transition-colors',
              isJournal && 'bg-primary/12',
            )}
          >
            <Calendar className="size-5 shrink-0" aria-hidden="true" />
          </span>
          <span className="leading-none">Journal</span>
        </button>

        <button
          type="button"
          onClick={() => void navigate(ROUTE_PATTERNS.notes)}
          aria-current={isLibrary ? 'page' : undefined}
          data-testid={TEST_IDS.MOBILE_BOTTOM_NAV_LIBRARY}
          className={tabClass(isLibrary)}
        >
          <span
            className={cn(
              'flex h-7 w-10 items-center justify-center rounded-full transition-colors',
              isLibrary && 'bg-primary/12',
            )}
          >
            <BookOpen className="size-5 shrink-0" aria-hidden="true" />
          </span>
          <span className="leading-none">Library</span>
        </button>

        <div className="flex flex-1 items-center justify-center">
          <button
            type="button"
            onClick={() => nav?.openCreateJournal()}
            aria-label="New entry"
            title="New entry"
            data-testid={TEST_IDS.MOBILE_BOTTOM_NAV_CREATE}
            className={cn(
              'inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-full px-3.5',
              'bg-primary text-primary-foreground shadow-sm',
              'hover:bg-primary/90 active:scale-95 transition-all',
              'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
            )}
          >
            <Plus className="size-5 shrink-0" strokeWidth={2.5} aria-hidden="true" />
            <span className="text-xs font-semibold leading-none">New</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => void navigate(ROUTE_PATTERNS.sessions)}
          aria-current={isAnalyze ? 'page' : undefined}
          data-testid={TEST_IDS.MOBILE_BOTTOM_NAV_ANALYZE}
          className={tabClass(isAnalyze)}
        >
          <span
            className={cn(
              'flex h-7 w-10 items-center justify-center rounded-full transition-colors',
              isAnalyze && 'bg-primary/12',
            )}
          >
            <BarChart3 className="size-5 shrink-0" aria-hidden="true" />
          </span>
          <span className="leading-none">Analyze</span>
        </button>

        <button
          type="button"
          onClick={onOpenMore}
          aria-expanded={moreOpen}
          aria-controls={TEST_IDS.MOBILE_NAV_DRAWER}
          data-testid={TEST_IDS.MOBILE_BOTTOM_NAV_MORE}
          className={tabClass(isMore)}
        >
          <span
            className={cn(
              'flex h-7 w-10 items-center justify-center rounded-full transition-colors',
              isMore && 'bg-primary/12',
            )}
          >
            <Menu className="size-5 shrink-0" aria-hidden="true" />
          </span>
          <span className="leading-none">More</span>
        </button>
      </div>
    </nav>
  )
}
