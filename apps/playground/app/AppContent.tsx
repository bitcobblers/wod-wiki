/**
 * AppContent — the routed page surface. Resolves the current RouteView,
 * renders the page for the active PageKind through the `renderInner` record,
 * and wraps it in the canvas shell when the view calls for one. All routing
 * classification stays in lib/routeView (see docs/adr/app-route-view.md).
 */
import { useState, useMemo, useEffect, useCallback, useRef, lazy, Suspense } from 'react'
import type { RefObject, ReactNode } from 'react'
import { useNavigate, useLocation, useParams } from 'react-router-dom'
import { SidebarLayout } from '@/templates/SidebarLayout'
import { Navbar } from '@/components/organisms/layout/Navbar'
import { NavSidebar } from './nav/NavSidebar'
import { useRouteView } from './lib/useRouteView'
import { useSelectWorkout } from './lib/useSelectWorkout'
import { NavbarActions, ResponsiveActions } from './nav/ResponsiveActions'
import { SyncActivityIndicators, SyncActivityNotifier } from './nav/SyncActivityUi'
import type { PageKind } from './lib/routeView'
import { usePaletteStore } from '@/components/organisms/command-palette/palette-store'
import type { ResourceKind } from './components/organisms/journal/CreateJournalNoteDialog'
import { CreateReferenceFromLabelHost } from './components/organisms/references/CreateReferenceFromLabelDialog'
import { formatHumanQuerySummary } from '@bitcobblers/wod-wiki-ui'
import { usePageScrollSync } from './hooks/usePageScrollSync'
import { useIsMobile } from './hooks/useIsMobile'
import { useNav } from './nav/NavContext'
import { registerActivePeekBridge, setSurfaceBusy } from '@/agent/surfaceBridges'
import { useTheme } from '@/contexts/ThemeProvider'
import { useCanvasRoutes } from './canvas/canvasRoutes'
import { TextFilterStrip } from './views/queriable-list/TextFilterStrip'
import { HomeView } from './views/HomeView'
import { resolveStreamProfile } from './views/stream/streamProfile'
import { applyRouteWqlConfig, useAppliedRouteWqlConfig } from './lib/routeWqlConfig'
import { CastButtonRpc } from '@/components/organisms/cast/CastButtonRpc'
import { GlobalHaltedRunBar } from './components/organisms/GlobalHaltedRunBar'
import { CanvasPage } from '@/panels/page-shells'
import { ChallengeHeaderBadge } from './components/molecules/ChallengeHeaderBadge'
import { getChallengeSectionMap } from './canvas/parseCanvasMarkdown'
import { PageActions } from './pages/shared/PageActions'
import { MobileNewEntryCombo, resolveNewEntryRoute, routeSupportsCreation } from './pages/shared/NewEntryCombo'
import { PageDownloadAction } from './pages/shared/PageToolbar'
import { mapIndexToL3 } from './pages/shared/pageUtils'
import { useWorkoutItems, EMPTY_WOD_FILES } from './lib/workoutIndex'
import { useNotebookTitlesVersion } from '@/lib/notebookTitleStore'
import { resolveDashboardDisplayTitle, useDashboardTitlesVersion } from './services/dashboardNotes'
import { createPlaygroundPage } from './services/createPlaygroundPage'
import { playgroundPath } from './lib/routes'
import { appendTimerBlock } from './pages/shared/pageUtils'
import { useSeedContent } from '@/services/content/seedContent'
import type { HostRoute } from './host/types'

const EntityPeekDrawer = lazy(() => import('./components/organisms/EntityPeekDrawer').then((m) => ({ default: m.EntityPeekDrawer })))
const PaletteShell = lazy(() => import('@/components/organisms/command-palette/PaletteShell').then((m) => ({ default: m.PaletteShell })))
const CreateJournalNoteDialog = lazy(() => import('./components/organisms/journal/CreateJournalNoteDialog').then((m) => ({ default: m.CreateJournalNoteDialog })))

const FeedDetailPage = lazy(() => import('./pages/FeedDetailPage').then((m) => ({ default: m.FeedDetailPage })))
const NotebookItemPage = lazy(() => import('./pages/NotebookItemPage').then((m) => ({ default: m.NotebookItemPage })))
const EffortDetailPage = lazy(() => import('./pages/EffortDetailPage').then((m) => ({ default: m.EffortDetailPage })))
const EquipmentDetailPage = lazy(() => import('./pages/EquipmentDetailPage').then((m) => ({ default: m.EquipmentDetailPage })))
const TagsPage = lazy(() => import('./pages/TagsPage').then((m) => ({ default: m.TagsPage })))
const AnalyticsExplorerPage = lazy(() => import('./views/analytics/AnalyticsExplorerPage').then((m) => ({ default: m.AnalyticsExplorerPage })))
const DashboardViewPage = lazy(() => import('./views/dashboards/DashboardViewPage').then((m) => ({ default: m.DashboardViewPage })))
const SessionResultsPage = lazy(() => import('./pages/SessionResultsPage').then((m) => ({ default: m.SessionResultsPage })))
const ScrollCanvasPage = lazy(() => import('./canvas/ScrollCanvasPage').then((m) => ({ default: m.ScrollCanvasPage })))
const MarkdownCanvasPage = lazy(() => import('./canvas/MarkdownCanvasPage').then((m) => ({ default: m.MarkdownCanvasPage })))
const PlaygroundNotePage = lazy(() => import('./pages/PlaygroundNotePage').then((m) => ({ default: m.PlaygroundNotePage })))
const JournalDatePage = lazy(() => import('./pages/JournalDatePage').then((m) => ({ default: m.JournalDatePage })))
const NamedPagePage = lazy(() => import('./pages/NamedPagePage').then((m) => ({ default: m.NamedPagePage })))
const NoteByIdPage = lazy(() => import('./pages/NoteByIdPage').then((m) => ({ default: m.NoteByIdPage })))
const NotebookDatePage = lazy(() => import('./pages/NotebookDatePage').then((m) => ({ default: m.NotebookDatePage })))
const WorkoutEditorPage = lazy(() => import('./pages/WorkoutEditorPage').then((m) => ({ default: m.WorkoutEditorPage })))
const QueriableStreamView = lazy(() => import('./views/stream/QueriableStreamView').then((m) => ({ default: m.QueriableStreamView })))
const SettingsPage = lazy(() => import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })))

function RouteLoadingFallback() {
  useEffect(() => setSurfaceBusy(true), [])
  return <div className="flex flex-1 items-center justify-center p-8 text-sm text-muted-foreground">Loading…</div>
}

export function AppContent({
  searchHandlerRef,
  hostRoute,
}: {
  searchHandlerRef: RefObject<(() => void) | null>
  hostRoute?: HostRoute
}) {
  const navigate = useNavigate()
  const location = useLocation()
  const routeParams = useParams()

  const { theme } = useTheme()
  const isMobile = useIsMobile()

  // Route classification + view derivation live in the pure `routeView` module;
  // `useRouteView` is its React adapter. `handleSelectWorkout` is the shared
  // navigation callback for nav onRun closures and page onSelect handlers.
  // See docs/adr/app-route-view.md.
  const view = useRouteView()
  const isCanvasPage = view.page === 'canvas'
  const seedFiles = useSeedContent(isCanvasPage)
  const wodFiles = seedFiles ?? EMPTY_WOD_FILES
  const workoutItems = useWorkoutItems(isCanvasPage)
  const canvasRouteList = useCanvasRoutes()
  const handleSelectWorkout = useSelectWorkout()
  const { workout: currentWorkout, nav: currentNavLinks } = view

  // Global creation wizard dialog; prefilled from current route context or explicit trigger options.
  const [journalCreateOpen, setJournalCreateOpen] = useState(false)
  const [journalCreateKind, setJournalCreateKind] = useState<ResourceKind>('journal')
  const [journalCreateMode, setJournalCreateMode] = useState<'blank' | 'notebook' | 'source'>('blank')
  const [journalCreateDateOverride, setJournalCreateDateOverride] = useState<string | undefined>(undefined)
  const [journalCreateNotebookSlug, setJournalCreateNotebookSlug] = useState<string | undefined>(undefined)
  const routeCreateContext = useMemo(() => resolveNewEntryRoute(location.pathname), [location.pathname])
  const openJournalCreate = useCallback(
    (opts?: {
      kind?: ResourceKind
      mode?: 'blank' | 'notebook' | 'source'
      date?: string
      notebookSlug?: string
    }) => {
      const ctx = resolveNewEntryRoute(location.pathname)
      setJournalCreateKind(opts?.kind ?? ctx.defaultKind)
      setJournalCreateMode(opts?.mode ?? 'blank')
      setJournalCreateDateOverride(opts?.date ?? ctx.defaultDate)
      setJournalCreateNotebookSlug(opts?.notebookSlug ?? ctx.notebookSlug)
      setJournalCreateOpen(true)
    },
    [location.pathname],
  )
  const journalCreateDate = journalCreateDateOverride ?? routeCreateContext.defaultDate
  // General layout shell state: breadcrumb (active L1 › page identity) and
  // the L3 index channel (canvas pages publish here; note pages publish via
  // useNotePageNav — bare shells, so the writers never overlap).
  const {
    tree: l1Items,
    navState,
    peekTarget,
    openPeek,
    closePeek,
    setL3Items,
    setL3Actions,
    setSecondarySpec,
    registerCreateJournal,
  } = useNav()
  const peekTargetRef = useRef(peekTarget ?? null)
  peekTargetRef.current = peekTarget ?? null
  const handleClosePeek = useCallback(() => {
    closePeek?.()
  }, [closePeek])

  useEffect(() => {
    if (!openPeek || !closePeek) return
    return registerActivePeekBridge({
      getTarget: () => peekTargetRef.current,
      openPeek: (target) => {
        peekTargetRef.current = target
        openPeek(target)
      },
      closePeek: () => {
        peekTargetRef.current = null
        closePeek()
      },
    })
  }, [openPeek, closePeek])
  const activeL1Id = (navState as { activeL1Id?: string | null })?.activeL1Id ?? null
  const activeL1 = (l1Items ?? []).find(item => item?.id === activeL1Id) ?? null
  // Shell title first; bare pages fall back to the route-derived workout name
  // (journal date, workout/effort/feed/dashboard slug) — on mobile the navbar
  // crumb is the ONLY page identity, since the page header is hidden below lg.
  const dashboardTitlesVersion = useDashboardTitlesVersion()
  const crumbTitle = useMemo(() => {
    if (hostRoute?.title) return hostRoute.title
    if (view.shell.title) return view.shell.title
    if (dashboardTitlesVersion >= 0 && location.pathname.startsWith('/dashboard/')) {
      const rawSlug = decodeURIComponent(location.pathname.split('/')[2] ?? '')
      if (rawSlug) return resolveDashboardDisplayTitle(rawSlug)
    }
    return currentWorkout.name
  }, [hostRoute?.title, view.shell.title, location.pathname, currentWorkout.name, dashboardTitlesVersion])
  // Stream surfaces resolve their profile once per path — the view reads it
  // directly. L2 owns navigation/recent items; L3 owns filters and view controls.
  // The user's config is applied LIVE: a save in the page's own query
  // settings updates the open page without a reload.
  const notebookTitlesVersion = useNotebookTitlesVersion()
  const rawStreamProfile = useMemo(
    () => (notebookTitlesVersion >= 0 && view.page === 'library' ? resolveStreamProfile(location.pathname) : undefined),
    [view.page, location.pathname, notebookTitlesVersion],
  )
  const streamProfile = useAppliedRouteWqlConfig(rawStreamProfile)
  // Route-declared secondary spec (canvas pages may declare one).
  const secondarySpec = view.shell.secondary

  useEffect(() => {
    setSecondarySpec(secondarySpec)
    return () => setSecondarySpec(undefined)
  }, [secondarySpec, setSecondarySpec])

  useEffect(() => {
    return registerCreateJournal(openJournalCreate)
  }, [registerCreateJournal, openJournalCreate])

  useEffect(() => {
    const params = new URLSearchParams(location.search)
    if (params.get('create') === '1' || params.get('new') === '1') {
      const mode = params.get('mode') === 'source' ? 'source' : 'blank'
      openJournalCreate({ mode })
      params.delete('create')
      params.delete('new')
      params.delete('mode')
      const search = params.toString() ? `?${params.toString()}` : ''
      void navigate(`${location.pathname}${search}`, { replace: true })
    }
  }, [location.pathname, location.search, openJournalCreate, navigate])
  const canvasWorkout = view.page === 'canvas'
    ? view.canvasPage?.sections.find(section => section.examples?.length)?.examples?.[0]?.source
    : undefined
  const handleCanvasAddTimer = useCallback(async () => {
    if (!canvasWorkout) return
    const pageId = await createPlaygroundPage(appendTimerBlock(canvasWorkout))
    void navigate(playgroundPath(pageId))
  }, [canvasWorkout, navigate])
  useEffect(() => {
    if (!view.shell.withIndex || currentNavLinks.length === 0) return
    setL3Items(mapIndexToL3(currentNavLinks))
    return () => setL3Items([])
  }, [view.shell.withIndex, currentNavLinks, setL3Items])

  useEffect(() => {
    if (!view.shell.withIndex || !canvasWorkout) return
    setL3Actions?.([{
      id: 'canvas-add-timer',
      label: 'Add timer',
      onRun: () => void handleCanvasAddTimer(),
    }])
    return () => setL3Actions?.([])
  }, [view.shell.withIndex, canvasWorkout, handleCanvasAddTimer, setL3Actions])
  // Open the palette for global search (Ctrl/Cmd+/ or Ctrl/Cmd+K — WQL mode, issue #834).
  // The mounted stream composer registers a getter for its LIVE draft — the
  // exact text, invalid included (invalid drafts never reach the URL, so a
  // URL/default seed would be lossy). No stream mounted → route default.
  const streamDraftRef = useRef<() => string | null>(() => null)
  const streamApplyRef = useRef<((wql: string) => void) | null>(null)
  const registerStreamDraft = useCallback(
    (getDraft: () => string | null, applyDraft?: (wql: string) => void) => {
      streamDraftRef.current = getDraft
      streamApplyRef.current = applyDraft ?? null
      return () => {
        if (streamDraftRef.current === getDraft) {
          streamDraftRef.current = () => null
          streamApplyRef.current = null
        }
      }
    },
    [],
  )
  const openSearchPalette = useCallback(() => {
    const streamDraft = streamDraftRef.current()
    const applyDraft = streamApplyRef.current
    void (async () => {
      const [wqlMod, dataSourcesMod, settingsMod] = await Promise.all([
        import('./services/wqlSearchSource'),
        import('./services/paletteDataSources'),
        import('./components/organisms/wql/PaletteQuerySettings'),
      ])
      const PaletteSettingsPanel = settingsMod.PaletteQuerySettings
      const result = await usePaletteStore.getState().open({
        wql: {
          initialQuery: streamDraft ?? wqlMod.searchPaletteQuery(),
          defaultMode: 'find',
          execute: wqlMod.paletteExecute,
          preferredChoices: wqlMod.palettePreferredChoices(),
          scopeLabel: streamDraft ? formatHumanQuerySummary(streamDraft) : undefined,
          onApply: applyDraft ?? undefined,
          // The palette's own surface settings, rendered inside the palette.
          settings: {
            panel: <PaletteSettingsPanel />,
          },
        },
        sources: [
          wqlMod.wqlSearchSource(),
          wqlMod.withWqlText(dataSourcesMod.canvasRouteSource(canvasRouteList)),
          wqlMod.withWqlText(dataSourcesMod.constructSource()),
        ],
      })
      if (result.dismissed) return
      wqlMod.navigatePaletteResult(result.item, (to) => {
        void navigate(to)
      })
    })()
  }, [navigate, canvasRouteList])

  // Keep the parent's searchHandlerRef up-to-date so the nav tree CallAction always
  // fires the latest callback (workoutItems may change after initial mount).
  useEffect(() => {
    if (searchHandlerRef) {
      searchHandlerRef.current = openSearchPalette
    }
  }, [openSearchPalette, searchHandlerRef])

  // Keyboard shortcut: Ctrl/Cmd+/ or Ctrl/Cmd+K opens global search.
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if ((e.key === '/' || e.key.toLowerCase() === 'k') && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        e.stopPropagation()
        openSearchPalette()
      }
    }
    window.addEventListener('keydown', down, true)
    return () => window.removeEventListener('keydown', down, true)
  }, [openSearchPalette])

  const [isSystemDark, setIsSystemDark] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches
  )

  const { handleViewCreated, scrollToSection } = usePageScrollSync(currentNavLinks)

  useEffect(() => {
    if (theme !== 'system') return
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')
    const listener = (e: MediaQueryListEvent) => setIsSystemDark(e.matches)
    mediaQuery.addEventListener('change', listener)
    return () => mediaQuery.removeEventListener('change', listener)
  }, [theme])

  const actualTheme = useMemo(() => {
    if (theme === 'system') {
      return isSystemDark ? 'vs-dark' : 'vs'
    }
    return theme === 'dark' ? 'vs-dark' : 'vs'
  }, [theme, isSystemDark])
  // Route → page dispatch (Phase 2). `renderInner` maps each PageKind to its exact
  // page element (props + `key` preserved verbatim from the old ternary); `renderShell`
  // wraps it in the CanvasPage shell when `view.shell` calls for it. Both close over
  // AppContent state, so no callback plumbing is needed. See docs/adr/app-route-view.md.
  const renderInner: Record<PageKind, () => ReactNode> = {
    feedDetail: () => (
      <FeedDetailPage
        feedSlug={view.feedDetailMatch ? decodeURIComponent(view.feedDetailMatch) : undefined}
      />
    ),
    notebookItem: () => (
      <NotebookItemPage
        slug={decodeURIComponent(view.notebookItemMatch![0])}
        itemDate={decodeURIComponent(view.notebookItemMatch![1])}
        item={decodeURIComponent(view.notebookItemMatch![2])}
        theme={actualTheme}
        onViewCreated={handleViewCreated}
        onScrollToSection={scrollToSection}
      />
    ),
    effortDetail: () => (
      <EffortDetailPage
        key={`${routeParams.slug ?? routeParams.tag ?? 'new'}:${new URLSearchParams(location.search).get('mode') ?? ''}`}
      />
    ),
    equipmentDetail: () => (
      <EquipmentDetailPage
        key={`${routeParams.slug ?? routeParams.tag ?? 'new'}:${new URLSearchParams(location.search).get('mode') ?? ''}`}
      />
    ),
    tagDetail: () => (
      <TagsPage
        key={`${routeParams.type ?? ''}/${routeParams.tag ?? ''}`}
        initialType={routeParams.type}
        initialTag={routeParams.tag}
      />
    ),
    dashboardExplorer: () => (
      <AnalyticsExplorerPage
        actions={isMobile ? undefined : <PageActions mode="notebook-readonly" showCreate currentWorkout={currentWorkout} index={[]} />}
      />
    ),
    dashboardView: () => <DashboardViewPage />,
    sessionResults: () => <SessionResultsPage />,

    home: () => <HomeView wodFiles={EMPTY_WOD_FILES} theme={actualTheme} />,
    canvas: () =>
      view.canvasPage!.scroll ? (
        <ScrollCanvasPage
          page={view.canvasPage!}
          wodFiles={wodFiles}
          theme={actualTheme}
          workoutItems={workoutItems}
          onSelect={handleSelectWorkout}
          onScrollToSection={scrollToSection}
        />
      ) : (
        <MarkdownCanvasPage
          page={view.canvasPage!}
          wodFiles={wodFiles}
          theme={actualTheme}
          workoutItems={workoutItems}
          onSelect={handleSelectWorkout}
          onScrollToSection={scrollToSection}
        />
      ),
    playground: () => (
      <PlaygroundNotePage key={view.effectivePlaygroundId} theme={actualTheme} onViewCreated={handleViewCreated} onScrollToSection={scrollToSection} onSearch={openSearchPalette} />
    ),
    day: () => (
      <JournalDatePage key={view.day} journalDate={view.day!} theme={actualTheme} onViewCreated={handleViewCreated} />
    ),
    note: () =>
      view.namedPageSlug ? (
        <NamedPagePage key={view.namedPageSlug} slug={view.namedPageSlug} />
      ) : (
        <NoteByIdPage key={view.note} noteId={view.note!} theme={actualTheme} />
      ),
    notebookDate: () => (
      <NotebookDatePage key={`${view.notebookDate!.slug}/${view.notebookDate!.date}`} slug={view.notebookDate!.slug} date={view.notebookDate!.date} theme={actualTheme} />
    ),
    workout: () => (
      <WorkoutEditorPage
        key={`${view.workout.category}/${view.workout.name}`}
        category={view.workout.category}
        name={view.workout.name}
        mdContent={view.workout.content}
        theme={actualTheme}
        onViewCreated={handleViewCreated}
      />
    ),
    library: () => {
      const profile = streamProfile ?? applyRouteWqlConfig(resolveStreamProfile(location.pathname))
      return (
        <QueriableStreamView
          key={profile.route}
          profile={profile}
          registerStreamDraft={registerStreamDraft}
          actions={isMobile ? undefined : <PageActions mode="notebook-readonly" showCreate={routeSupportsCreation(location.pathname)} currentWorkout={currentWorkout} index={[]} />}
        />
      )
    },
    settings: () => <SettingsPage />,
  }

  // Canvas home drops the desktop L2 sidebar so the landing tour spans full width.
  // Dedicated Guides chapters keep the Guides L2 chapter list visible.
  // Host routes hide the desktop L2 sidebar unless their active L1 zone declares L2 children or a panel.
  const hideDesktopSidebar = hostRoute
    ? !(activeL1 && (activeL1.panel || (activeL1.children && activeL1.children.length > 0)))
    : view.page === 'home'

  // Guides only: the home page doesn't mount the Syntax Challenges badge —
  // its quests drive the tour and the outro chapter list instead.
  const accessoryPage = view.page === 'canvas' ? view.canvasPage : null
  const canvasTitleAccessory = accessoryPage
    ? (
      <>
        {accessoryPage.quests.length > 0 && (
          <ChallengeHeaderBadge
            pageRoute={accessoryPage.route}
            quests={accessoryPage.quests}
            challengeSectionMap={getChallengeSectionMap(accessoryPage)}
            onScrollToSection={scrollToSection}
          />
        )}
      </>
    )
    : undefined

  const paletteOpen = usePaletteStore((s) => s.isOpen)
  const [peekMounted, setPeekMounted] = useState(Boolean(peekTarget))
  const [paletteMounted, setPaletteMounted] = useState(paletteOpen)
  const [journalCreateMounted, setJournalCreateMounted] = useState(false)

  useEffect(() => {
    if (peekTarget) setPeekMounted(true)
  }, [peekTarget])

  useEffect(() => {
    if (paletteOpen) setPaletteMounted(true)
  }, [paletteOpen])

  useEffect(() => {
    if (journalCreateOpen) setJournalCreateMounted(true)
  }, [journalCreateOpen])

  const renderShell = (inner: ReactNode): ReactNode => {
    if (view.shell.wrap === 'bare') return inner
    const subheader =
      view.shell.subheader === 'filter-notebook-workouts'
        ? <TextFilterStrip placeholder="Filter notebook notes… Press / to start filtering" />
        : undefined
    return (
      <CanvasPage
        title={view.shell.title}
        titleAccessory={canvasTitleAccessory}
        subheader={subheader}
        index={view.shell.withIndex ? currentNavLinks : undefined}
        actions={view.shell.actionsMode
          ? (
            <ResponsiveActions
              primary={routeSupportsCreation(location.pathname) ? <MobileNewEntryCombo /> : undefined}
              label="Page actions"
            >
              {!isMobile && (
                <PageActions
                  mode={view.shell.actionsMode}
                  currentWorkout={currentWorkout}
                  index={currentNavLinks}
                  showCreate={routeSupportsCreation(location.pathname)}
                />
              )}
            </ResponsiveActions>
          )
          : undefined}
      >
        {inner}
      </CanvasPage>
    )
  }

  return (
    <SidebarLayout
      navbar={
        <Navbar>
          <nav aria-label="Breadcrumb" className="flex min-w-0 flex-1 items-center gap-1 text-sm">
            {activeL1 && (
              <button
                type="button"
                aria-current={
                  !crumbTitle || crumbTitle.toLowerCase() === activeL1.label.toLowerCase()
                    ? 'page'
                    : undefined
                }
                onClick={() => activeL1?.action?.type === 'route' && navigate(activeL1.action.to)}
                className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-lg px-1.5 shrink-0 text-muted-foreground hover:bg-muted/60 hover:text-foreground transition-colors motion-reduce:transition-none"
              >
                {activeL1.label}
              </button>
            )}
            {activeL1 && !!crumbTitle && crumbTitle.toLowerCase() !== activeL1.label.toLowerCase() && (
              <span aria-hidden="true" className="text-muted-foreground/50 shrink-0">›</span>
            )}
            {crumbTitle && crumbTitle.toLowerCase() !== activeL1?.label.toLowerCase() && (
              <span aria-current="page" className="min-w-0 truncate text-sm font-semibold text-foreground">
                {crumbTitle}
              </span>
            )}
            {canvasTitleAccessory}
          </nav>
          {/* Cast, sync status, and page-pinned actions (Edit toggle, Create CTA)
              stay in the mobile header alongside Search & Page options (⋮). */}
          <div className="ml-auto flex shrink-0 items-center gap-0.5">
            <SyncActivityIndicators />
            <NavbarActions />
            <CastButtonRpc />
          </div>
        </Navbar>
      }
      sidebar={<NavSidebar navSpec={view.shell.nav} />}
      hideDesktopSidebar={hideDesktopSidebar}
      secondary={secondarySpec}
      pageAction={currentWorkout.content !== '' ? <PageDownloadAction currentWorkout={currentWorkout} /> : undefined}
      peekSlot={
        peekMounted || peekTarget ? (
          <Suspense fallback={null}>
            <EntityPeekDrawer
              target={peekTarget ?? null}
              onClose={handleClosePeek}
              layout="slot"
            />
          </Suspense>
        ) : null
      }
      onSearch={openSearchPalette}
    >
      {(journalCreateMounted || journalCreateOpen) && (
        <Suspense fallback={null}>
          <CreateJournalNoteDialog
            open={journalCreateOpen}
            onOpenChange={setJournalCreateOpen}
            defaultKind={journalCreateKind}
            defaultDate={journalCreateDate}
            defaultNotebookSlug={journalCreateNotebookSlug ?? routeCreateContext.notebookSlug}
            defaultMode={journalCreateMode}
          />
        </Suspense>
      )}
      <div className="flex flex-col h-full min-h-[calc(100vh-theme(spacing.20))]">
        <div className="flex-1 flex flex-col min-h-0">
          <GlobalHaltedRunBar />
          {hostRoute ? (
            <Suspense fallback={<RouteLoadingFallback />}>{hostRoute.element}</Suspense>
          ) : (
            renderShell(<Suspense fallback={<RouteLoadingFallback />}>{renderInner[view.page]()}</Suspense>)
          )}
        </div>
      </div>

      {(paletteMounted || paletteOpen) && (
        <Suspense fallback={null}>
          <PaletteShell />
        </Suspense>
      )}
      <CreateReferenceFromLabelHost />
      <SyncActivityNotifier />
    </SidebarLayout>
  )
}
