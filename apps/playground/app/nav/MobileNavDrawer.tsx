/**
 * MobileNavDrawer — single-column full-width drill-down navigation drawer (<1024px).
 *
 * Replaces the cramped 2-column (156px + 219px) mobile split with:
 *   - Root view: cleanly grouped L1 destinations (Workspace, Analyze, Catalog,
 *     Guides & App) with zero label truncation + a Quick Utilities footer
 *     (Mineral Light / Arctic Frost Dark theme toggle + kg/lb unit toggle).
 *   - Drill-down L2 view: full-width L2 panel (views, saved filters, notebooks,
 *     calendar, settings) with a `44×44px` `< Back` button and direct landing
 *     link.
 */
import React, { type ComponentType, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import type { Location } from 'react-router-dom'
import {
  ArrowUpRight,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Moon,
  Rss,
  Search,
  Settings,
  Sun,
  X,
} from 'lucide-react'
import {
  Drawer,
  DrawerBackdrop,
  DrawerClose,
  DrawerContent,
  DrawerTitle,
} from '@bitcobblers/wod-wiki-ui/primitives'
import { useAnalyticsUnitPreference } from '@bitcobblers/wod-wiki-ui'
import { cn } from '@/lib/utils'
import { TEST_IDS } from '@/lib/testIds'
import { useTheme } from '@/contexts/ThemeProvider'
import { WodWikiMark } from '@/components/atoms/WodWikiBrand'
import { BUY_ME_A_COFFEE_URL, BuyMeACoffeeIcon } from '../components/atoms/BuyMeACoffee'
import { ROUTE_PATTERNS } from '../lib/routes'
import { useNav } from './NavContext'
import { NavigationDrawerProvider } from './NavigationDrawerContext'
import { isItemActive } from './NavSidebar'
import { executeNavAction, type NavActionDeps, type NavItem } from './navTypes'
import { useWodHost } from '../host/WodHostContext'

export interface MobileNavDrawerProps {
  open: boolean
  close: () => void
  onSearch?: () => void
  children?: React.ReactNode
}

function itemHasL2(item: NavItem): boolean {
  return Boolean(item.panel || (item.children && item.children.length > 0))
}

function resolveEffectiveDark(theme: 'light' | 'dark' | 'system'): boolean {
  if (theme === 'dark') return true
  if (theme === 'light') return false
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches
  }
  return false
}

export function MobileNavDrawer({
  open,
  close,
  onSearch,
  children,
}: MobileNavDrawerProps) {
  const { tree, navState, dispatch } = useNav()
  const host = useWodHost()
  const navigate = useNavigate()
  const location = useLocation()
  const homeTarget = host.defaultHomeRoute ?? '/'
  const brandLabel = host.brandLabel ?? 'Home'
  const { theme, setTheme } = useTheme()
  const { unit, setUnit } = useAnalyticsUnitPreference()

  const [drilledId, setDrilledId] = useState<string | null>(null)
  const bodyRef = useRef<HTMLDivElement>(null)

  // Always start at root level when opening the drawer
  useEffect(() => {
    if (open) {
      setDrilledId(null)
    }
  }, [open])

  const deps: NavActionDeps = useMemo(
    () => ({
      navigate: (to, opts) => {
        void navigate(to, { replace: opts?.replace })
      },
      setQueryParam: () => {},
      scrollToSection: () => {},
    }),
    [navigate],
  )

  const byId = useMemo(() => {
    const map = new Map<string, NavItem>()
    for (const item of tree ?? []) {
      if (item) map.set(item.id, item)
    }
    return map
  }, [tree])

  const drilledItem = drilledId ? byId.get(drilledId) ?? null : null
  const hasTree = (tree ?? []).length > 0

  const homeItem = byId.get('home') ?? null
  const settingsItem = byId.get('settings') ?? null

  const workspaceItems = useMemo(
    () =>
      ['journal', 'library', 'notebooks', 'pages']
        .map((id) => byId.get(id))
        .filter((item): item is NavItem => Boolean(item)),
    [byId],
  )
  const analyzeItems = useMemo(
    () =>
      ['analyze', 'sessions', 'dashboards']
        .map((id) => byId.get(id))
        .filter((item): item is NavItem => Boolean(item)),
    [byId],
  )
  const catalogItems = useMemo(
    () =>
      ['catalog', 'efforts', 'equipment', 'tags']
        .map((id) => byId.get(id))
        .filter((item): item is NavItem => Boolean(item)),
    [byId],
  )
  const guidesItem = byId.get('guides') ?? null
  const remainingItems = useMemo(() => {
    const known = new Set([
      'home',
      'journal',
      'library',
      'notebooks',
      'pages',
      'analyze',
      'sessions',
      'dashboards',
      'catalog',
      'efforts',
      'equipment',
      'tags',
      'guides',
      'settings',
      'buy-me-a-coffee',
    ])
    return (tree ?? []).filter((item): item is NavItem => Boolean(item && !known.has(item.id)))
  }, [tree])

  const isHomeActive = homeItem
    ? isItemActive(homeItem, navState, location as unknown as Location)
    : location.pathname === '/' || location.pathname === ''
  const isSettingsActive = location.pathname.startsWith('/settings')
  const isFeedsActive = location.pathname === '/feeds' || location.pathname.startsWith('/feed/')
  const isDark = resolveEffectiveDark(theme)

  const handleSelectL1 = (item: NavItem) => {
    if (itemHasL2(item)) {
      dispatch({ type: 'SET_ACTIVE_L1', id: item.id })
      setDrilledId(item.id)
      return
    }
    dispatch({ type: 'SET_ACTIVE_L1', id: item.id })
    executeNavAction(item.action, deps)
    close()
  }

  const renderSectionRow = (item: NavItem, labelOverride?: string) => {
    const Icon = item.icon as unknown as ComponentType<{ className?: string }> | undefined
    const active = isItemActive(item, navState, location as unknown as Location)
    const hasL2 = itemHasL2(item)
    const displayLabel = labelOverride ?? item.label

    return (
      <button
        key={item.id}
        type="button"
        onClick={() => handleSelectL1(item)}
        aria-current={active ? 'page' : undefined}
        data-testid={`nav-l1-${item.id}`}
        className={cn(
          'flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition-colors',
          'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
          active
            ? 'bg-primary/12 font-semibold text-primary'
            : 'font-medium text-foreground hover:bg-muted/60 active:bg-muted',
        )}
      >
        {Icon && (
          <Icon
            className={cn(
              'size-5 shrink-0',
              active ? 'text-primary' : 'text-muted-foreground',
            )}
            aria-hidden="true"
          />
        )}
        <span className="min-w-0 flex-1">{displayLabel}</span>
        {hasL2 && (
          <ChevronRight
            className="size-4 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
        )}
      </button>
    )
  }

  return (
    <Drawer
      side="start"
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) close()
      }}
    >
      <DrawerBackdrop className="bg-foreground/35 dark:bg-black/55 backdrop-blur-[2px] transition-none data-[closed]:hidden lg:hidden" />
      <DrawerContent
        initialFocus={() => bodyRef.current}
        data-testid={TEST_IDS.MOBILE_NAV_DRAWER}
        className="w-full max-w-sm h-dvh max-h-dvh p-0 gap-0 rounded-none border-r border-border bg-card text-card-foreground shadow-2xl transition-none data-[closed]:hidden lg:hidden"
      >
        <DrawerTitle className="sr-only">Navigation</DrawerTitle>
        <NavigationDrawerProvider close={close}>
          <div className="flex h-full min-h-0 flex-col bg-card">
            {/* Drawer Header */}
            {drilledItem ? (
              <div className="flex h-16 shrink-0 items-center gap-1 border-b border-border/60 px-2">
                <button
                  type="button"
                  onClick={() => setDrilledId(null)}
                  aria-label="Back to menu"
                  data-testid={TEST_IDS.MOBILE_NAV_BACK}
                  className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted/60 hover:text-foreground transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  <ChevronLeft className="size-5" aria-hidden="true" />
                </button>
                <span className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">
                  {drilledItem.id === 'home' ? 'Guides' : drilledItem.label}
                </span>
                {drilledItem.action.type === 'route' && (
                  <button
                    type="button"
                    onClick={() => {
                      executeNavAction(drilledItem.action, deps)
                      close()
                    }}
                    className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-primary hover:bg-primary/10 transition-colors"
                  >
                    <span>Open</span>
                    <ArrowUpRight className="size-3.5" aria-hidden="true" />
                  </button>
                )}
                <DrawerClose
                  render={
                    <button
                      type="button"
                      data-variant="ghost"
                      aria-label="Close navigation"
                      title="Close navigation"
                      data-testid={TEST_IDS.MOBILE_NAV_CLOSE}
                      className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg border-0 bg-transparent p-0 text-muted-foreground hover:bg-muted/60 hover:text-foreground transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                    />
                  }
                >
                  <X className="size-5" aria-hidden="true" />
                </DrawerClose>
              </div>
            ) : (
              <div className="flex h-16 shrink-0 items-center justify-between gap-2 border-b border-border/60 px-3">
                <button
                  type="button"
                  onClick={() => {
                    dispatch({ type: 'SET_ACTIVE_L1', id: host.defaultHomeRoute ? null : 'home' })
                    void navigate(homeTarget)
                    close()
                  }}
                  aria-label={host.brandLabel ? `${host.brandLabel} home` : 'Wod Wiki home'}
                  aria-current={isHomeActive ? 'page' : undefined}
                  data-testid={TEST_IDS.NAV_L1_HOME}
                  className={cn(
                    'flex min-h-11 items-center gap-2.5 rounded-lg px-2 text-left transition-colors',
                    isHomeActive
                      ? 'text-primary font-semibold'
                      : 'text-foreground font-semibold hover:bg-muted/60',
                  )}
                >
                  {host.brandSlot ?? (
                    <WodWikiMark size={26} className="size-6.5 shrink-0 rounded-[6px] shadow-2xs" />
                  )}
                  <span className="text-sm font-bold tracking-tight">{brandLabel}</span>
                </button>
                <DrawerClose
                  render={
                    <button
                      type="button"
                      data-variant="ghost"
                      aria-label="Close navigation"
                      title="Close navigation"
                      data-testid={TEST_IDS.MOBILE_NAV_CLOSE}
                      className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg border-0 bg-transparent p-0 text-muted-foreground hover:bg-muted/60 hover:text-foreground transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                    />
                  }
                >
                  <X className="size-5" aria-hidden="true" />
                </DrawerClose>
              </div>
            )}

            {/* Drawer Body — Root single-column menu OR Drilled full-width L2 panel */}
            <div
              ref={bodyRef}
              tabIndex={-1}
              className="flex min-h-0 flex-1 flex-col overflow-y-auto outline-none"
            >
              {drilledItem ? (
                <div className="flex min-h-0 flex-1 flex-col">{children}</div>
              ) : !hasTree ? (
                <div className="flex min-h-0 flex-1 flex-col">
                  <div className="flex-1">{children}</div>
                  <div className="border-t border-border/60 p-3">
                    <button
                      type="button"
                      onClick={() => {
                        close()
                        void navigate(ROUTE_PATTERNS.settingsAppearance)
                      }}
                      data-testid={TEST_IDS.NAV_SETTINGS}
                      className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm font-medium text-foreground hover:bg-muted/60"
                    >
                      <Settings className="size-5 text-muted-foreground" aria-hidden="true" />
                      <span>Settings</span>
                    </button>
                  </div>
                </div>
              ) : (
                <nav aria-label="Primary" className="flex flex-col gap-5 px-3 py-4">
                  {/* Workspace / Library */}
                  {workspaceItems.length > 0 && (
                    <section aria-label="Workspace" className="flex flex-col gap-0.5">
                      <h3 className="px-3 pb-1 text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                        Workspace
                      </h3>
                      {workspaceItems.map((item) => renderSectionRow(item))}
                      <button
                        type="button"
                        onClick={() => {
                          void navigate(ROUTE_PATTERNS.feeds)
                          close()
                        }}
                        aria-current={isFeedsActive ? 'page' : undefined}
                        className={cn(
                          'flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition-colors',
                          isFeedsActive
                            ? 'bg-primary/12 font-semibold text-primary'
                            : 'font-medium text-foreground hover:bg-muted/60 active:bg-muted',
                        )}
                      >
                        <Rss
                          className={cn('size-5 shrink-0', isFeedsActive ? 'text-primary' : 'text-muted-foreground')}
                          aria-hidden="true"
                        />
                        <span className="min-w-0 flex-1">Feeds</span>
                      </button>
                    </section>
                  )}

                  {/* Analyze */}
                  {analyzeItems.length > 0 && (
                    <section aria-label="Analyze" className="flex flex-col gap-0.5">
                      <h3 className="px-3 pb-1 text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                        Analyze
                      </h3>
                      {analyzeItems.map((item) => renderSectionRow(item))}
                    </section>
                  )}

                  {/* Catalog */}
                  {catalogItems.length > 0 && (
                    <section aria-label="Catalog" className="flex flex-col gap-0.5">
                      <h3 className="px-3 pb-1 text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                        Catalog
                      </h3>
                      {catalogItems.map((item) => renderSectionRow(item))}
                    </section>
                  )}

                  {/* Any extra tree items */}
                  {remainingItems.length > 0 && (
                    <section aria-label={host.brandLabel ?? 'More sections'} className="flex flex-col gap-0.5">
                      {host.brandLabel && (
                        <h3 className="px-3 pb-1 text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                          {host.brandLabel}
                        </h3>
                      )}
                      {remainingItems.map((item) => renderSectionRow(item))}
                    </section>
                  )}

                  {/* Resources, Search & Settings */}
                  <section aria-label="Resources and settings" className="flex flex-col gap-0.5 border-t border-border/60 pt-3">
                    {guidesItem ? (
                      renderSectionRow(guidesItem)
                    ) : homeItem && itemHasL2(homeItem) ? (
                      <button
                        type="button"
                        onClick={() => handleSelectL1(homeItem)}
                        className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-foreground hover:bg-muted/60 active:bg-muted transition-colors"
                      >
                        <BookOpen className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
                        <span className="min-w-0 flex-1">Guides</span>
                        <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                      </button>
                    ) : null}

                    <button
                      type="button"
                      onClick={() => {
                        close()
                        onSearch?.()
                      }}
                      data-testid={TEST_IDS.NAV_L1_SEARCH}
                      className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-foreground hover:bg-muted/60 active:bg-muted transition-colors"
                    >
                      <Search className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
                      <span className="min-w-0 flex-1">Find</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (settingsItem && itemHasL2(settingsItem)) {
                          handleSelectL1(settingsItem)
                        } else {
                          close()
                          void navigate(ROUTE_PATTERNS.settingsAppearance)
                        }
                      }}
                      aria-current={isSettingsActive ? 'page' : undefined}
                      data-testid={TEST_IDS.NAV_SETTINGS}
                      className={cn(
                        'flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition-colors',
                        isSettingsActive
                          ? 'bg-primary/12 font-semibold text-primary'
                          : 'font-medium text-foreground hover:bg-muted/60 active:bg-muted',
                      )}
                    >
                      <Settings
                        className={cn('size-5 shrink-0', isSettingsActive ? 'text-primary' : 'text-muted-foreground')}
                        aria-hidden="true"
                      />
                      <span className="min-w-0 flex-1">Settings</span>
                      {settingsItem && itemHasL2(settingsItem) && (
                        <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                      )}
                    </button>

                    {!host.hidePromoLinks && (
                      <a
                        href={BUY_ME_A_COFFEE_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-muted-foreground hover:bg-muted/60 hover:text-foreground transition-colors"
                      >
                        <BuyMeACoffeeIcon className="size-5 shrink-0" />
                        <span className="min-w-0 flex-1">Buy Me a Coffee</span>
                        <ArrowUpRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                      </a>
                    )}

                    {host.accountSlot && (
                      <div className="pt-2">
                        {host.accountSlot}
                      </div>
                    )}
                  </section>
                </nav>
              )}
            </div>

            {/* Quick Utilities Footer — Theme & Units */}
            {!drilledItem && (
              <div
                aria-label="Quick utilities"
                className="shrink-0 border-t border-border bg-muted/30 px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))]"
              >
                <div className="flex items-center justify-between gap-2">
                  {/* Theme light / dark toggle */}
                  <div
                    role="group"
                    aria-label="Theme"
                    className="flex flex-1 items-center rounded-lg border border-border bg-background p-0.5"
                  >
                    <button
                      type="button"
                      onClick={() => setTheme('light')}
                      aria-pressed={!isDark}
                      className={cn(
                        'inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-md px-2 text-xs font-semibold transition-colors',
                        !isDark
                          ? 'bg-primary text-primary-foreground shadow-2xs'
                          : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      <Sun className="size-3.5 shrink-0" aria-hidden="true" />
                      <span>Light</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setTheme('dark')}
                      aria-pressed={isDark}
                      className={cn(
                        'inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-md px-2 text-xs font-semibold transition-colors',
                        isDark
                          ? 'bg-primary text-primary-foreground shadow-2xs'
                          : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      <Moon className="size-3.5 shrink-0" aria-hidden="true" />
                      <span>Dark</span>
                    </button>
                  </div>

                  {/* Units kg / lb toggle */}
                  <div
                    role="group"
                    aria-label="Weight units"
                    className="flex items-center rounded-lg border border-border bg-background p-0.5"
                  >
                    <button
                      type="button"
                      onClick={() => setUnit('kg')}
                      aria-pressed={unit === 'kg'}
                      className={cn(
                        'inline-flex min-h-11 min-w-11 items-center justify-center rounded-md px-2.5 font-mono text-xs font-semibold transition-colors',
                        unit === 'kg'
                          ? 'bg-primary text-primary-foreground shadow-2xs'
                          : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      kg
                    </button>
                    <button
                      type="button"
                      onClick={() => setUnit('lb')}
                      aria-pressed={unit === 'lb'}
                      className={cn(
                        'inline-flex min-h-11 min-w-11 items-center justify-center rounded-md px-2.5 font-mono text-xs font-semibold transition-colors',
                        unit === 'lb'
                          ? 'bg-primary text-primary-foreground shadow-2xs'
                          : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      lb
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </NavigationDrawerProvider>
      </DrawerContent>
    </Drawer>
  )
}
