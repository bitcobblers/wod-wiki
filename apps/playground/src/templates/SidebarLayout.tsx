'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Drawer,
  DrawerBackdrop,
  DrawerClose,
  DrawerContent,
  DrawerTitle,
} from '@bitcobblers/wod-wiki-ui/primitives'
import { useLocation } from 'react-router-dom'
import { NavbarItem } from '@/components/organisms/layout/Navbar'
import { AppRail } from '../../app/nav/AppRail'
import { NavigationDrawerProvider } from '../../app/nav/NavigationDrawerContext'
import type { MenuSpec } from '../../app/nav/menuModel'
import { L3DrawerStateProvider, MobileQuerySlotProvider, MobileQuerySlotTarget } from '../panels/page-shells'
import { SecondaryNav, useL3HasContent } from '../../app/nav/SecondaryNav'
import { useNav } from '../../app/nav/NavContext'
import { PEEK_DOCKED_QUERY, hasForegroundModalAbove } from '../../app/nav/peekLayout'
import { parsePeekFromSearch } from '../../app/nav/peekUrl'
import { useIsMobile } from '../../app/hooks/useIsMobile'
import { cn } from '@/lib/utils'
import { TEST_IDS } from '@/lib/testIds'
import { ResponsiveActionsDockPort, ResponsiveActionsHeaderControls, ResponsiveActionsProvider } from '../../app/nav/ResponsiveActions'
import { MobileBottomNav } from '../../app/nav/MobileBottomNav'
import { MobileNavDrawer } from '../../app/nav/MobileNavDrawer'
import { useMobileChromeYield } from '../../app/nav/useMobileChromeYield'
import { useSurfaceBusy } from '@/agent/surfaceBridges'
import { feedProgressDetail, feedProgressLabel } from '@/services/feed/feedProgress'
import { useActiveImportLabel, useFeedImportPending, useFeedReadiness, useFeedSyncProgress } from '@/services/feed/feedReadiness'

const DESKTOP_2XL_QUERY = '(min-width: 1520px)'

function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(query).matches
      : false,
  )

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const mql = window.matchMedia(query)
    setMatches(mql.matches)
    if (typeof mql.addEventListener !== 'function') return
    const onChange = (e: MediaQueryListEvent) => setMatches(e.matches)
    mql.addEventListener('change', onChange)
    return () => mql.removeEventListener('change', onChange)
  }, [query])

  return matches
}

function OpenMenuIcon() {
  return (
    <svg data-slot="icon" viewBox="0 0 20 20" aria-hidden="true" className="[&>[data-slot=icon]]:size-5">
      <path d="M2 6.75C2 6.33579 2.33579 6 2.75 6H17.25C17.6642 6 18 6.33579 18 6.75C18 7.16421 17.6642 7.5 17.25 7.5H2.75C2.33579 7.5 2 7.16421 2 6.75ZM2 13.25C2 12.8358 2.33579 12.5 2.75 12.5H17.25C17.6642 12.5 18 12.8358 18 13.25C18 13.6642 17.6642 14 17.25 14H2.75C2.33579 14 2 13.6642 2 13.25Z" />
    </svg>
  )
}

function CloseMenuIcon() {
  return (
    <svg data-slot="icon" viewBox="0 0 20 20" aria-hidden="true" className="[&>[data-slot=icon]]:size-5">
      <path d="M6.28 5.22a.75.75 0 0 0-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 1 0 1.06 1.06L10 11.06l3.72 3.72a.75.75 0 1 0 1.06-1.06L11.06 10l3.72-3.72a.75.75 0 0 0-1.06-1.06L10 8.94 6.28 5.22Z" />
    </svg>
  )
}

function RightL3Drawer({
  open,
  close,
  showControlsFooter = false,
  onReset,
  children,
}: React.PropsWithChildren<{
  open: boolean
  close: () => void
  showControlsFooter?: boolean
  onReset?: () => void
}>) {
  const bodyRef = useRef<HTMLDivElement>(null)
  return (
    <Drawer
      side="end"
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) close()
      }}
    >
      <DrawerBackdrop className="bg-black/25 dark:bg-black/40 transition-none data-[closed]:hidden 2xl:hidden" />
      <DrawerContent
        initialFocus={() => bodyRef.current}
        data-testid={TEST_IDS.L3_RIGHT_DRAWER}
        aria-label="Page options panel"
        className="w-full lg:w-80 max-w-none h-dvh max-h-dvh p-0 gap-0 rounded-none border-0 lg:border-l lg:border-border/60 bg-card lg:shadow-2xl flex flex-col transition-none data-[closed]:hidden 2xl:hidden"
      >
        <NavigationDrawerProvider close={close}>
          <div className="flex items-center justify-between border-b border-border/40 px-4 py-2.5">
            <DrawerTitle className="text-xs font-bold uppercase tracking-[0.14em] text-muted-foreground">
              Page options
            </DrawerTitle>
            <DrawerClose
              render={
                <NavbarItem
                  aria-label="Close page options"
                  title="Close page options"
                />
              }
            >
              <CloseMenuIcon />
            </DrawerClose>
          </div>
          <div ref={bodyRef} tabIndex={-1} className="flex min-h-0 flex-1 flex-col overflow-y-auto outline-none">
            {children}
          </div>
          {showControlsFooter && (
            <div className="shrink-0 flex items-center gap-2 border-t border-border/50 bg-card p-3">
              {onReset && (
                <button
                  type="button"
                  onClick={onReset}
                  data-testid={TEST_IDS.L3_DRAWER_RESET_BTN}
                  className="h-10 max-lg:h-11 flex-1 rounded-lg border border-border bg-background px-3 text-sm font-medium text-foreground hover:bg-muted transition-colors"
                >
                  Reset
                </button>
              )}
              <button
                type="button"
                onClick={close}
                data-testid={TEST_IDS.L3_DRAWER_DONE_BTN}
                className="h-10 max-lg:h-11 flex-1 rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary/90 transition-colors"
              >
                Done
              </button>
            </div>
          )}
        </NavigationDrawerProvider>
      </DrawerContent>
    </Drawer>
  )
}

export function SidebarLayout({
  navbar,
  sidebar,
  onSearch,
  secondary,
  pageAction,
  peekSlot,
  /** Suppress the desktop L2 column only (mobile drawer keeps it) — set for
   * the canvas home and /guide/* pages, whose chapter list renders at the
   * end of the page instead (GuideIndexFooter). */
  hideDesktopSidebar,
  children,
}: React.PropsWithChildren<{
  navbar: React.ReactNode
  sidebar: React.ReactNode
  /** Opens the global search palette — wired to the icon rail's search button. */
  onSearch?: () => void
  /** Route-declared secondary nav (zone 4); the page index & connections merge in. */
  secondary?: MenuSpec
  /** Per-page action row appended to the L3 rail (e.g. Download Markdown) —
   * rendered in L3 Slot 3 ("Actions") across all breakpoints. */
  pageAction?: React.ReactNode
  /** Right-edge 340px Entity/Schedule Peek drawer rendered when `peekTarget` is active. */
  peekSlot?: React.ReactNode
  hideDesktopSidebar?: boolean
}>) {
  const [showSidebar, setShowSidebarLocal] = useState(false)
  const is2xl = useMediaQuery(DESKTOP_2XL_QUERY)
  const isXl = useMediaQuery(PEEK_DOCKED_QUERY)
  const isPeekDocked = isXl || is2xl
  const isMobile = useIsMobile()
  const peekSlotRef = useRef<HTMLDivElement>(null)
  const location = useLocation()
  const {
    navState,
    dispatch,
    peekTarget,
    closePeek,
    analyticsControls,
  } = useNav()

  // Keep local mobile sidebar state synchronized with NavContext.leftDrawerOpen /
  // SET_LEFT_DRAWER so WebMCP `ui_preferences` can open/close the drawer while
  // preserving explicit-close-only behavior across L1 route transitions inside
  // MobileSidebar (and staying resilient to no-op test dispatches).
  const setShowSidebar = useCallback(
    (open: boolean) => {
      setShowSidebarLocal(open)
      dispatch({ type: 'SET_LEFT_DRAWER', open })
    },
    [dispatch],
  )
  const prevNavLeftRef = useRef(Boolean(navState?.leftDrawerOpen))
  const prevPathRef = useRef(location.pathname)
  const ignoreNextNavCloseRef = useRef(false)
  useEffect(() => {
    const nextLeft = Boolean(navState?.leftDrawerOpen)
    const pathChanged = prevPathRef.current !== location.pathname
    if (pathChanged) {
      prevPathRef.current = location.pathname
      // NavProvider resets leftDrawerOpen to false on pathname changes; ignore
      // that automatic reset so MobileSidebar stays open across L1 switches
      // until explicitly dismissed.
      if (showSidebar && nextLeft) {
        ignoreNextNavCloseRef.current = true
      }
    }
    if (nextLeft !== prevNavLeftRef.current) {
      prevNavLeftRef.current = nextLeft
      if (!nextLeft && (pathChanged || ignoreNextNavCloseRef.current)) {
        ignoreNextNavCloseRef.current = false
        return
      }
      ignoreNextNavCloseRef.current = false
      setShowSidebarLocal(nextLeft)
    }
  }, [navState?.leftDrawerOpen, location.pathname, showSidebar])

  // The home route and guide chapters suppress the 240px L2 sidebar
  // (hideDesktopSidebar), so the xl cap — budgeted for rail + sidebar — would
  // strand the remainder as dead space. They render wide instead; every other
  // route keeps the cap.
  const isFullWidthRoute = location.pathname === '/' || Boolean(hideDesktopSidebar)
  const showRightDrawer = Boolean(navState?.rightDrawerOpen)
  const inspectorActive = Boolean(navState?.inspectorDrawerOpen || peekTarget)
  const showPeekSlot = Boolean(peekTarget && peekSlot)

  const setShowRightDrawer = useCallback(
    (open: boolean) => dispatch({ type: 'SET_RIGHT_DRAWER', open }),
    [dispatch],
  )
  const openRightDrawer = useCallback(() => setShowRightDrawer(true), [setShowRightDrawer])
  const closeRightDrawer = useCallback(() => setShowRightDrawer(false), [setShowRightDrawer])

  // L3 has content only on detail/board/guide routes (stream routes have 0px resting L3).
  const railHasContent = useL3HasContent(secondary, pageAction)

  const l3DrawerState = useMemo(
    () => ({ railHasContent, hasAppliedFilters: false, openRightDrawer }),
    [railHasContent, openRightDrawer],
  )

  // Dismiss open drawers on browser Back/Forward so the route never changes
  // hidden underneath an open overlay. For `?peek=`, only close when the
  // popped URL no longer carries `?peek=` so navigating Back/Forward between
  // two `?peek=` URLs transitions seamlessly without a 1-frame unmount/flicker.
  useEffect(() => {
    if (!showSidebar && !showRightDrawer && !peekTarget) return
    const onPopState = () => {
      setShowSidebar(false)
      setShowRightDrawer(false)
      if (!parsePeekFromSearch(window.location.search)) {
        closePeek?.()
      }
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [showSidebar, showRightDrawer, peekTarget, setShowSidebar, setShowRightDrawer, closePeek])

  // Keyboard shortcut `⌘.` / `Ctrl+.` toggles the L3 slide-over drawer when
  // the viewport is below `2xl` (1520px) and L3 has content.
  useEffect(() => {
    if (!railHasContent) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return
      if ((e.metaKey || e.ctrlKey) && e.key === '.' && !e.shiftKey && !e.altKey) {
        if (window.innerWidth >= 1520) return
        e.preventDefault()
        setShowRightDrawer(!showRightDrawer)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [railHasContent, showRightDrawer, setShowRightDrawer])

  // Esc dismisses an active peekSlot when not already handled by the drawer itself
  // or owned by a higher-layer foreground modal/palette.
  useEffect(() => {
    if (!showPeekSlot) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return
      if (e.key === 'Escape') {
        if (hasForegroundModalAbove(peekSlotRef.current, e.target)) return
        e.preventDefault()
        closePeek?.()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [showPeekSlot, closePeek])

  // Single-mount L3 rule: SecondaryNav mounts at most ONCE across all breakpoints:
  //   - 2xl+ (>=1520px): inline `<aside>` rail (when railHasContent && !inspectorActive)
  //   - lg–2xl (1024..1519px): RightL3Drawer ONLY when open
  //   - <lg (<1024px): unified bottom sheet inside ResponsiveActionsDock ONLY when open
  const mountInlineL3 = is2xl && railHasContent && !inspectorActive
  const mountDesktopL3Drawer = !is2xl && !isMobile && showRightDrawer

  return (
    <L3DrawerStateProvider value={l3DrawerState}>
    <MobileQuerySlotProvider>
    <ResponsiveActionsProvider
      onSearch={onSearch}
      renderDock={false}
      secondarySpec={secondary}
      pageAction={pageAction}
    >
    <div className="relative isolate flex min-h-svh w-full bg-background max-lg:flex-col lg:flex-row">
      <div className="flex flex-1 w-full max-lg:flex-col lg:flex-row">
        {/* Desktop shell nav container — non-landmark wrapper so AppRail (<nav aria-label="Primary">)
            and NavSidebar (<nav aria-label="...">) stay flat sibling landmarks (no nested <nav>). */}
        <div data-shell-nav="desktop" className="hidden lg:flex">
          <div className="w-[72px] shrink-0 sticky top-0 h-svh flex flex-col items-center border-r border-border/60 bg-background/72 backdrop-blur-sm z-40 py-3">
            <AppRail onSearch={onSearch ?? (() => {})} />
          </div>

          {/* overflow-hidden: SidebarBody is the single scroll owner; shell
              wrappers only size (min-h-0) so sticky sections resolve to it.
              Tighten L2 width at xl (1280–1519px) when the 340px peek/inspector
              rail is docked so the editor retains comfortable reading width. */}
          <div className={cn('w-60 shrink-0 sticky top-0 self-start h-svh min-h-0 overflow-hidden border-r border-border/60 bg-background/72 backdrop-blur-sm flex flex-col', inspectorActive && 'xl:max-2xl:w-52', hideDesktopSidebar && 'lg:hidden')}>
            {sidebar}
          </div>
        </div>
        <MobileNavDrawer open={showSidebar} close={() => setShowSidebar(false)} onSearch={onSearch}>
          {sidebar}
        </MobileNavDrawer>

        {/* Content column — on desktop, page headers (StickyPageHeader) own lg:top-0.
            On mobile, the 64px top header carries Menu + Breadcrumb + Sync +
            Page-pinned actions + Cast + Search + Page options (⋮), while the
            5-slot MobileBottomNav owns primary thumb-zone navigation. */}
        <div className={cn('flex flex-1 flex-col min-w-0 2xl:max-w-none', isFullWidthRoute || inspectorActive ? 'xl:max-w-none' : 'xl:max-w-[984px]')}>
          <header data-page-sticky-boundary="true" className="lg:hidden sticky top-0 z-20 flex h-16 min-h-16 items-center gap-0.5 border-b border-border/60 bg-card/95 px-1.5 backdrop-blur-md sm:gap-1 sm:px-4">
            <div className="shrink-0">
              <NavbarItem onClick={() => setShowSidebar(true)} aria-label="Open navigation" title="Open navigation" data-testid={TEST_IDS.MOBILE_NAV_OPEN}>
                <OpenMenuIcon />
                <span className="sr-only">Open navigation</span>
              </NavbarItem>
            </div>
            <div className="min-w-0 flex-1">{navbar}</div>
            <ResponsiveActionsHeaderControls />
          </header>

        <MainLandmark>
          <div className="grow w-full max-lg:pb-[calc(5.5rem+var(--thumb-dock-lift,0px)+env(safe-area-inset-bottom,0px))] lg:pb-0 lg:overflow-visible">
            {children}
          </div>
          {/* Mobile query bar docks cleanly above the 64px bottom navigation bar;
              the unified Page options bottom sheet mounts inside <main> only when opened. */}
          <MobileQueryFooter />
          <ResponsiveActionsDockPort />
        </MainLandmark>
        <MobileBottomNav onOpenMore={() => setShowSidebar(true)} moreOpen={showSidebar} />

        </div>

        {/* Right edge — 3-state mutually exclusive slot:
            1. Streams / empty L3: 0px (nothing rendered).
            2. Resting L3 at 2xl+: 240px inline `<aside aria-label="Page outline and actions">`.
            3. Active Inspector or Entity/Schedule Peek (shared 1280px `xl` threshold):
               - Below xl (<1280px): non-squeezing right modal overlay (z-[35] above
                 StickyPageHeader/MobileQueryFooter z-30, below AppRail z-40) with
                 backdrop scrim and NO 340px spacer squeezing main content.
               - At xl+ (>=1280px): side-by-side docked rail with real 340px spacer
                 and NO dimming backdrop so page/editor scroll & clicks stay live. */}
        {mountInlineL3 && (
          <aside
            aria-label="Page outline and actions"
            data-testid={TEST_IDS.L3_INLINE_RAIL}
            className="hidden 2xl:flex w-60 shrink-0 sticky top-0 h-svh flex-col overflow-y-auto bg-background/72 backdrop-blur-sm"
          >
            <SecondaryNav spec={secondary} pageAction={pageAction} />
          </aside>
        )}

        {isPeekDocked && inspectorActive && (
          <div
            aria-hidden="true"
            data-testid={TEST_IDS.INSPECTOR_DRAWER_RAIL_SPACER}
            className="hidden xl:block w-[340px] shrink-0"
          />
        )}

        {showPeekSlot && (
          isMobile ? (
            <div ref={peekSlotRef} data-testid={TEST_IDS.PEEK_DRAWER_SLOT} className="contents">
              {peekSlot}
            </div>
          ) : (
            <>
              {!isPeekDocked && (
                <button
                  type="button"
                  tabIndex={-1}
                  aria-label="Close peek drawer"
                  data-testid={TEST_IDS.PEEK_DRAWER_BACKDROP}
                  onClick={() => closePeek?.()}
                  className="xl:hidden fixed inset-0 lg:left-[72px] z-[34] bg-foreground/20 dark:bg-background/50 backdrop-blur-[1px]"
                />
              )}
              <div
                ref={peekSlotRef}
                data-testid={TEST_IDS.PEEK_DRAWER_SLOT}
                className="fixed right-0 top-0 bottom-0 z-[35] flex w-[340px] max-w-[92vw] flex-col overflow-hidden border-l border-border bg-card max-xl:shadow-2xl xl:shadow-none"
              >
                {peekSlot}
              </div>
            </>
          )
        )}

        {mountDesktopL3Drawer && (
          <RightL3Drawer
            open={showRightDrawer}
            close={closeRightDrawer}
            showControlsFooter={Boolean(analyticsControls)}
            onReset={analyticsControls?.onReset}
          >
            <SecondaryNav spec={secondary} pageAction={pageAction} />
          </RightL3Drawer>
        )}
      </div>
    </div>
    </ResponsiveActionsProvider>
    </MobileQuerySlotProvider>
    </L3DrawerStateProvider>
  )
}

export function MainLandmark({ children }: React.PropsWithChildren) {
  const location = useLocation()
  const surfaceBusy = useSurfaceBusy()
  const feedReadiness = useFeedReadiness()
  const importPending = useFeedImportPending()
  const activeImportLabel = useActiveImportLabel()
  const progress = useFeedSyncProgress()
  const isBusy = surfaceBusy || feedReadiness === 'preparing' || importPending
  const showImportPill = importPending && location.pathname !== '/'
  const detail = showImportPill ? feedProgressDetail(progress) : null

  return (
    <main
      aria-busy={isBusy}
      data-agent-status={isBusy ? 'loading' : 'ready'}
      className="flex flex-1 flex-col lg:min-w-0"
    >
      {children}
      {showImportPill && (
        <div
          role="status"
          aria-live="polite"
          data-testid={TEST_IDS.BOOT_IMPORT_PROGRESS}
          className="pointer-events-none fixed z-30 max-lg:bottom-[calc(4.75rem+var(--thumb-dock-lift,0px)+env(safe-area-inset-bottom,0px))] max-lg:left-3 max-lg:right-3 lg:bottom-4 lg:right-4 lg:left-auto flex items-center gap-2 rounded-lg border border-border bg-card/95 px-3 py-1.5 text-xs text-foreground shadow-sm"
        >
          <span className="truncate">{activeImportLabel ?? (progress ? feedProgressLabel(progress) : 'Importing library…')}</span>
          {detail && <span className="text-muted-foreground shrink-0">{detail}</span>}
        </div>
      )}
    </main>
  )
}

/** `py-2` (16px) + `border-t` (1px) around MobileQueryFooter when non-empty. */
const MOBILE_QUERY_FOOTER_CHROME_PX = 17

/**
 * MobileQueryFooter — the fixed bottom row of the mobile shell where pages
 * portal thumb-zone controls (stream routes: the WQL composer as a
 * full-width button row). Publishes its outer border-box height as
 * `--thumb-dock-lift` so ResponsiveActionsDock stacks cleanly above it,
 * and renders a flow spacer so scrolled-to-bottom content clears it.
 * Collapses to nothing when no page portals in.
 */
function MobileQueryFooter() {
  const barRef = useRef<HTMLDivElement>(null)
  const [innerHeight, setInnerHeight] = useState(0)
  const nav = useNav()
  const peekOpen = Boolean(nav?.navState?.inspectorDrawerOpen || nav?.peekTarget)
  const yielded = useMobileChromeYield({
    forceYield: peekOpen,
    ignoreContainerRef: barRef,
  })

  useEffect(() => {
    const el = barRef.current
    if (!el) return
    const observer = new ResizeObserver((entries) => {
      const h = Math.round(entries[0]?.contentRect.height ?? 0)
      setInnerHeight((prev) => (prev === h ? prev : h))
    })
    observer.observe(el, { box: 'content-box' })
    const initial = Math.round(el.getBoundingClientRect().height)
    setInnerHeight((prev) => (prev === initial ? prev : initial))
    return () => observer.disconnect()
  }, [])

  const lift = innerHeight > 0 ? innerHeight + MOBILE_QUERY_FOOTER_CHROME_PX : 0

  useEffect(() => {
    document.documentElement.style.setProperty('--thumb-dock-lift', `${lift}px`)
    return () => document.documentElement.style.setProperty('--thumb-dock-lift', '0px')
  }, [lift])

  return (
    <>
      <div
        aria-hidden={yielded || undefined}
        className={cn(
          'lg:hidden fixed inset-x-0 z-20 transition-opacity duration-150 ease-out',
          lift > 0 && 'bg-card/95 backdrop-blur-md border-t border-border/60 px-3 py-2',
          yielded && 'invisible pointer-events-none opacity-0',
        )}
        style={{
          bottom: 'calc(4rem + env(safe-area-inset-bottom, 0px))',
        }}
      >
        <div ref={barRef} className="w-full min-w-0">
          <MobileQuerySlotTarget className="flex w-full min-w-0" />
        </div>
      </div>
      <div className="lg:hidden" aria-hidden="true" style={{ height: lift }} />
    </>
  )
}
