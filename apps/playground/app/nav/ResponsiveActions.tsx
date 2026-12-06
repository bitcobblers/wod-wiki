/**
 * ResponsiveActions — declare a page's actions once; render them inline on
 * desktop (lg+) and in the mobile header + bottom sheet below lg.
 *
 * Composition model (zero floating FABs on mobile):
 *   - `ResponsiveActionsProvider` mounts once in SidebarLayout and coordinates
 *     registered page actions, L3 secondary nav, and search.
 *   - `<ResponsiveActionsHeaderControls />` mounts inside the 64px mobile top
 *     header (`Navbar`), rendering `44×44px` icon buttons for Search (⌘K) and
 *     Page options (⋮) when overflow/L3 content exists — zero floating FABs
 *     ever occlude workout blocks, Run buttons, or session cards.
 *   - `<ResponsiveActionsDockPort />` mounts the unified Page options bottom
 *     sheet inside `<main>` lazily when opened, merging page overflow actions
 *     with `SecondaryNav` (L3 outline, connections, grouped actions) and global
 *     fallback actions.
 *   - `navbar={…}` pins a critical page action (e.g. Edit toggle, Create
 *     Equipment/Effort) to the mobile top header via `<NavbarActions />`; it
 *     still renders inline on desktop.
 *   - Standalone (no provider, e.g. Storybook/tests): renders inline on all
 *     viewports.
 */

import {
  Children,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { EllipsisVerticalIcon, MagnifyingGlassIcon, XMarkIcon } from '@heroicons/react/20/solid'
import { cn } from '@/lib/utils'
import { TEST_IDS } from '@/lib/testIds'
import { useIsMobile } from '../hooks/useIsMobile'
import { useVisualViewportRect } from '@bitcobblers/wod-wiki-ui'
import type { MenuSpec } from './menuModel'
import { useOptionalNav } from './NavContext'
import { NavigationDrawerProvider } from './NavigationDrawerContext'
import { SecondaryNav, useL3HasContent } from './SecondaryNav'
import { useMobileChromeYield } from './useMobileChromeYield'

// ── Registration ─────────────────────────────────────────────────────────────

interface ActionsRegistration {
  id: string
  primary?: ReactNode
  navbar?: ReactNode
  children?: ReactNode
  hasContent: boolean
  label: string
  fallback: boolean
}

interface ActionsRegistry {
  register: (entry: ActionsRegistration) => void
  unregister: (id: string) => void
}

interface DockContextValue {
  registrations: ActionsRegistration[]
  onSearch?: () => void
  secondarySpec?: MenuSpec
  pageAction?: ReactNode
  sheetOpen: boolean
  sheetId: string
  showOverflow: boolean
  sheetLabel: string
  yieldToOverlay: boolean
  toggleSheet: () => void
  closeSheet: () => void
  hasL3Content: boolean
  active?: ActionsRegistration
  globalActions?: ActionsRegistration
}

const RegistryContext = createContext<ActionsRegistry | null>(null)
const InsideActionsContext = createContext(false)
/** The active page's navbar-pinned action, rendered by `<NavbarActions />`. */
const NavbarActionsContext = createContext<ReactNode>(null)
const DockContext = createContext<DockContextValue | null>(null)

/** True when rendered inside a ResponsiveActionsProvider (app shell). */
export function useInResponsiveActionsProvider(): boolean {
  return useContext(RegistryContext) !== null
}

export interface ResponsiveActionsProps {
  /** The page's primary action — inline on desktop (on mobile, global + New
   *  lives in the bottom navigation bar). */
  primary?: ReactNode
  /** Action pinned to the app navbar on mobile (beside cast/search) instead of
   *  the overflow sheet; renders inline on desktop. */
  navbar?: ReactNode
  /** Remaining page actions — overflow bottom sheet on mobile, inline on desktop. */
  children?: ReactNode
  /** Accessible name for the mobile overflow group (defaults to 'Page options'). */
  label?: string
  /**
   * Global Page options: renders nothing inline; its children merge into
   * every page's mobile options sheet and serve as the sheet's sole contents
   * on pages that declare no actions.
   */
  fallback?: boolean
}

export function ResponsiveActions({
  primary,
  navbar,
  children,
  label,
  fallback = false,
}: ResponsiveActionsProps) {
  const registry = useContext(RegistryContext)
  const nested = useContext(InsideActionsContext)
  const isMobile = useIsMobile()
  const id = useId()

  const registers = registry !== null && !nested && isMobile && !fallback
  const fallbackRegisters = registry !== null && fallback

  const hasContent = Children.toArray(children).length > 0
  const registeredChildren = useMemo(() => (
    <InsideActionsContext.Provider value={true}>
      {children}
    </InsideActionsContext.Provider>
  ), [children])
  const canRegister = registers || fallbackRegisters
  const entryRef = useRef<ActionsRegistration | null>(null)
  entryRef.current = { id, primary, navbar, children: registeredChildren, hasContent, label: label ?? 'Page options', fallback }

  useEffect(() => {
    if (!canRegister) return
    registry!.register(entryRef.current!)
    return () => registry!.unregister(id)
  }, [canRegister, registry, id])

  useEffect(() => {
    if (canRegister) registry!.register(entryRef.current!)
  }, [canRegister, registry, primary, navbar, registeredChildren, hasContent, label, fallback])

  if (fallback) return null
  if (registry && isMobile && !nested) return null
  return (
    <InsideActionsContext.Provider value={true}>
      <div className="flex items-center gap-2">
        {navbar}
        {primary}
        {children}
      </div>
    </InsideActionsContext.Provider>
  )
}

// ── Provider + header controls + bottom sheet ───────────────────────────────

export interface ResponsiveActionsProviderProps {
  /** Opens the global search palette — wired to the mobile top header Search icon. */
  onSearch?: () => void
  /** Whether the provider renders the mobile sheet directly (default true). Set false
   *  when the layout shell mounts `<ResponsiveActionsDockPort />` inside `<main>`. */
  renderDock?: boolean
  /** Route-declared L3 secondary spec unified into the mobile bottom sheet. */
  secondarySpec?: MenuSpec
  /** Per-page L3 action row (e.g. Download Markdown) unified into the mobile bottom sheet. */
  pageAction?: ReactNode
  children?: ReactNode
}

export function ResponsiveActionsProvider({
  onSearch,
  renderDock = true,
  secondarySpec,
  pageAction,
  children,
}: ResponsiveActionsProviderProps) {
  const [registrations, setRegistrations] = useState<ActionsRegistration[]>([])
  const [localSheetOpen, setLocalSheetOpen] = useState(false)
  const sheetId = useId()
  const nav = useOptionalNav()
  const hasL3Content = useL3HasContent(secondarySpec, pageAction)
  const navRightDrawerOpen = Boolean(nav?.navState?.rightDrawerOpen)
  const navInspectorOpen = Boolean(nav?.navState?.inspectorDrawerOpen || nav?.peekTarget)
  const navDispatch = nav?.dispatch

  const yieldToOverlay = useMobileChromeYield({ forceYield: navInspectorOpen })

  useEffect(() => {
    if (yieldToOverlay && localSheetOpen) {
      setLocalSheetOpen(false)
    }
  }, [yieldToOverlay, localSheetOpen])

  const sheetOpen = localSheetOpen || navRightDrawerOpen

  const closeSheet = useCallback(() => {
    setLocalSheetOpen(false)
    if (navRightDrawerOpen) {
      navDispatch?.({ type: 'SET_RIGHT_DRAWER', open: false })
    }
  }, [navRightDrawerOpen, navDispatch])

  const toggleSheet = useCallback(() => {
    if (sheetOpen) {
      closeSheet()
    } else {
      setLocalSheetOpen(true)
    }
  }, [sheetOpen, closeSheet])

  const register = useCallback(
    (entry: ActionsRegistration) =>
      setRegistrations(prev => {
        const idx = prev.findIndex(r => r.id === entry.id)
        if (idx === -1) {
          return [...prev, entry]
        }
        const existing = prev[idx]
        if (
          existing.primary === entry.primary &&
          existing.navbar === entry.navbar &&
          existing.children === entry.children &&
          existing.hasContent === entry.hasContent &&
          existing.label === entry.label &&
          existing.fallback === entry.fallback
        ) {
          return prev
        }
        const next = [...prev]
        next[idx] = entry
        return next
      }),
    [],
  )
  const unregister = useCallback(
    (id: string) => setRegistrations(prev => prev.filter(r => r.id !== id)),
    [],
  )
  const registry = useMemo(() => ({ register, unregister }), [register, unregister])

  const active = useMemo(() => {
    for (let i = registrations.length - 1; i >= 0; i -= 1) {
      if (!registrations[i].fallback) return registrations[i]
    }
    return undefined
  }, [registrations])

  const globalActions = useMemo(() => {
    for (let i = registrations.length - 1; i >= 0; i -= 1) {
      if (registrations[i].fallback) return registrations[i]
    }
    return undefined
  }, [registrations])

  const activeNav = active?.navbar ?? null
  const showOverflow = Boolean(active?.hasContent || globalActions?.hasContent || hasL3Content)
  const sheetLabel = active?.hasContent
    ? active.label
    : globalActions?.hasContent
      ? globalActions.label
      : 'Page options'

  const dockValue = useMemo<DockContextValue>(
    () => ({
      registrations,
      onSearch,
      secondarySpec,
      pageAction,
      sheetOpen,
      sheetId,
      showOverflow,
      sheetLabel,
      yieldToOverlay,
      toggleSheet,
      closeSheet,
      hasL3Content,
      active,
      globalActions,
    }),
    [
      registrations,
      onSearch,
      secondarySpec,
      pageAction,
      sheetOpen,
      sheetId,
      showOverflow,
      sheetLabel,
      yieldToOverlay,
      toggleSheet,
      closeSheet,
      hasL3Content,
      active,
      globalActions,
    ],
  )

  return (
    <RegistryContext.Provider value={registry}>
      <NavbarActionsContext.Provider value={activeNav}>
        <DockContext.Provider value={dockValue}>
          {children}
          {renderDock && <ResponsiveActionsSheet ctx={dockValue} />}
        </DockContext.Provider>
      </NavbarActionsContext.Provider>
    </RegistryContext.Provider>
  )
}

/**
 * Mobile header action controls — renders `44×44px` Search and `⋮ Page options`
 * icon buttons cleanly inside the 64px top header bar (`<lg`), replacing the
 * old floating corner FAB stack.
 */
export function ResponsiveActionsHeaderControls() {
  const ctx = useContext(DockContext)
  const isMobile = useIsMobile()
  if (!ctx || !isMobile) return null
  const { onSearch, showOverflow, sheetOpen, sheetId, sheetLabel, toggleSheet, closeSheet } = ctx
  if (!onSearch && !showOverflow) return null

  return (
    <div className="lg:hidden flex shrink-0 items-center gap-0.5">
      {onSearch && (
        <button
          type="button"
          onClick={() => {
            closeSheet()
            onSearch()
          }}
          aria-label="Search"
          title="Search (⌘K)"
          data-testid={TEST_IDS.SEARCH_FAB}
          className={cn(
            'inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-muted-foreground',
            'hover:bg-muted/60 hover:text-foreground active:bg-muted/80 transition-colors',
            'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
          )}
        >
          <MagnifyingGlassIcon className="size-5" aria-hidden="true" />
          <span className="sr-only">Search</span>
        </button>
      )}
      {showOverflow && (
        <button
          type="button"
          onClick={toggleSheet}
          aria-label={sheetLabel}
          title={sheetLabel}
          aria-expanded={sheetOpen}
          aria-controls={sheetId}
          data-testid={TEST_IDS.ACTIONS_OVERFLOW}
          className={cn(
            'inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg transition-colors',
            sheetOpen
              ? 'bg-primary/12 text-primary'
              : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground active:bg-muted/80',
            'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
          )}
        >
          {sheetOpen ? (
            <XMarkIcon className="size-5" aria-hidden="true" />
          ) : (
            <EllipsisVerticalIcon className="size-5" aria-hidden="true" />
          )}
          <span className="sr-only">{sheetLabel}</span>
        </button>
      )}
    </div>
  )
}

/** Mounts the mobile Page options bottom sheet inside the shell's `<main>` landmark. */
export function ResponsiveActionsDockPort() {
  const ctx = useContext(DockContext)
  if (!ctx) return null
  return <ResponsiveActionsSheet ctx={ctx} />
}

/**
 * Navbar mount point for page-pinned actions — render beside the cast
 * button in the app header. Surfaces the active page's `navbar` action
 * below lg; renders nothing on desktop, where page headers own actions.
 */
export function NavbarActions() {
  const action = useContext(NavbarActionsContext)
  return action ? <>{action}</> : null
}

/**
 * Mobile Page Options Bottom Sheet — zero floating corner FABs; only mounts
 * visible sheet chrome when the user taps `⋮ Page options` in the top header.
 */
function ResponsiveActionsSheet({ ctx }: { ctx: DockContextValue }) {
  const isMobile = useIsMobile()
  const viewport = useVisualViewportRect()
  const nav = useOptionalNav()
  const resetAnalytics = nav?.analyticsControls?.onReset
  const sheetRef = useRef<HTMLDivElement>(null)

  const {
    sheetOpen,
    sheetId,
    showOverflow,
    sheetLabel,
    yieldToOverlay,
    closeSheet,
    hasL3Content,
    active,
    globalActions,
    secondarySpec,
    pageAction,
  } = ctx

  useLayoutEffect(() => {
    if (sheetOpen && showOverflow) {
      sheetRef.current?.focus({ preventScroll: true })
    }
  }, [sheetOpen, showOverflow])

  if (!isMobile || !showOverflow) return null

  const viewportHeightCss = viewport.height === null ? '100dvh' : `${viewport.height}px`

  return (
    <div
      data-testid={TEST_IDS.ACTIONS_DOCK}
      aria-hidden={yieldToOverlay || (!sheetOpen ? undefined : undefined)}
      className={cn(
        'lg:hidden',
        yieldToOverlay && 'invisible pointer-events-none',
      )}
    >
      {sheetOpen && (
        <button
          type="button"
          tabIndex={-1}
          aria-label="Close page options"
          className="fixed inset-0 z-40 bg-foreground/30 dark:bg-black/55 backdrop-blur-[2px] cursor-default"
          onClick={closeSheet}
        />
      )}
      <div
        id={sheetId}
        ref={sheetRef}
        role={sheetOpen ? 'dialog' : undefined}
        aria-modal={sheetOpen ? true : undefined}
        aria-label={sheetOpen ? sheetLabel : undefined}
        tabIndex={-1}
        hidden={!sheetOpen}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation()
            closeSheet()
          }
        }}
        className={cn(
          sheetOpen ? 'flex' : 'hidden',
          'fixed inset-x-0 bottom-0 z-50 w-full flex-col overflow-hidden rounded-t-2xl border-t border-border bg-card text-card-foreground shadow-2xl outline-none',
          '[&_button]:min-h-11 [&_button]:min-w-11 [&_summary]:min-h-11',
        )}
        style={{
          maxHeight: `calc(${viewportHeightCss} * 0.85)`,
          paddingBottom: 'env(safe-area-inset-bottom, 0px)',
        }}
      >
        <NavigationDrawerProvider close={closeSheet}>
          {/* Handle & Header */}
          <div className="shrink-0 border-b border-border/60 px-4 pt-2 pb-2.5">
            <div className="mx-auto mb-2 h-1.5 w-10 rounded-full bg-muted-foreground/30" aria-hidden="true" />
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground truncate">
                {sheetLabel}
              </span>
              <div className="flex items-center gap-1 shrink-0">
                {resetAnalytics && (
                  <button
                    type="button"
                    onClick={resetAnalytics}
                    data-testid={TEST_IDS.L3_DRAWER_RESET_BTN}
                    className="inline-flex min-h-11 items-center justify-center rounded-lg px-3 text-xs font-medium text-muted-foreground hover:bg-muted/60 hover:text-foreground transition-colors"
                  >
                    Reset
                  </button>
                )}
                <button
                  type="button"
                  onClick={closeSheet}
                  data-testid={TEST_IDS.L3_DRAWER_DONE_BTN}
                  className="inline-flex min-h-11 items-center justify-center rounded-lg bg-primary/12 px-3.5 text-xs font-semibold text-primary hover:bg-primary/20 transition-colors"
                >
                  Done
                </button>
              </div>
            </div>
          </div>

          {/* Scrollable Sheet Body */}
          <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-3">
            {active?.hasContent && (
              <div className="flex flex-col gap-2">
                {active.children}
              </div>
            )}

            {sheetOpen && hasL3Content && (
              <>
                {active?.hasContent && (
                  <div className="my-1 border-t border-border/60" aria-hidden="true" />
                )}
                <div data-testid={TEST_IDS.ACTIONS_SHEET_L3} className="-mx-2 flex flex-col">
                  <SecondaryNav spec={secondarySpec} pageAction={pageAction} />
                </div>
              </>
            )}

            {globalActions?.hasContent && (
              <>
                {(active?.hasContent || hasL3Content) && (
                  <div className="my-1 border-t border-border/60" aria-hidden="true" />
                )}
                <div className="flex flex-col gap-2">
                  {globalActions.children}
                </div>
              </>
            )}
          </div>
        </NavigationDrawerProvider>
      </div>
    </div>
  )
}
