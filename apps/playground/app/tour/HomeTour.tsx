/**
 * HomeTour.tsx — the home page: heading hero with the interactive 3-phase
 * showcase (Plan It · Time It · Drill Down) and an on-the-fly live dashboard
 * builder fed by completed runs, followed by three sequential numbered sections
 * (01 Start & Community Feeds, 02 Own Your Data, 03 Guides & Reference) and the
 * footer.
 */

import { lazy, Suspense, useCallback, useEffect, useMemo, useState, type ComponentProps, type ComponentType } from 'react'
import { ArrowDown, Layers } from 'lucide-react'
import type { RowsRun } from '@bitcobblers/wod-wiki-wql'
import type { Quest } from '../hooks/usePageQuests'
import { useQuickStartAutoComplete } from '../hooks/useQuickStartAutoComplete'
import type { useCompletionChallenge } from '../hooks/useCompletionChallenge'
import type { useRunStartedChallenge } from '../hooks/useRunStartedChallenge'
import type { useTourScrollQuests } from '../hooks/useTourScrollQuests'
import type { usePlaygroundRun } from '../hooks/usePlaygroundRun'
import { useNav } from '../nav/NavContext'
import { useSectionScrollSpy } from '../hooks/useSectionScrollSpy'
import { TourHeroHeading } from './TourHero'
import { TourFooter } from './TourFooter'
import { TourJumpSection, type TourJumpSectionFeedDeps } from './TourJumpSection'
import { HomeOwnershipSection } from './HomeOwnershipSection'
import { HomeGuidesSection } from './HomeGuidesSection'
import { buildHomeOutline } from './homePageModel'
import {
  LiveRunDashboardBuilder,
  rowsRunToLiveSnapshot,
  type LiveRunSnapshot,
} from './LiveRunDashboardBuilder'
import type { FullscreenTimer } from '@/components/organisms/review/FullscreenTimer'
import { useScrollTelemetry } from '@/services/telemetry'
import type { toast } from '@/hooks/use-toast'
import { TEST_IDS } from '@/lib/testIds'
import type { NoteEditorProps } from '@/components/organisms/editor/NoteEditor'

const LazyLandingShowcase = lazy(() =>
  import('../pages/landing-proto/LandingShowcase').then((m) => ({ default: m.LandingShowcase })),
)

function LandingShowcaseFallback() {
  return (
    <div
      role="status"
      aria-label="Loading interactive workout showcase"
      className="flex w-full flex-col"
    >
      <div className="flex h-[min(64dvh,540px)] min-h-[430px] w-full flex-col overflow-hidden rounded-2xl border border-border/60 bg-card/40 lg:h-[min(70vh,640px)] lg:min-h-[500px]">
        <div className="flex min-h-8 shrink-0 items-center justify-between border-b border-border/50 bg-muted/25 px-3.5 py-1 lg:min-h-11">
          <span className="h-3 w-16 rounded bg-muted/70" aria-hidden="true" />
          <div className="flex items-center gap-1.5 lg:hidden" aria-hidden="true">
            <span className="h-1.5 w-6 rounded-full bg-border" />
            <span className="h-1.5 w-2 rounded-full bg-border" />
            <span className="h-1.5 w-2 rounded-full bg-border" />
          </div>
          <span className="hidden h-6 w-20 rounded-full bg-muted/70 lg:block" aria-hidden="true" />
        </div>
        <div className="flex min-h-0 flex-1 items-center justify-center text-xs text-muted-foreground">
          Loading interactive workout…
        </div>
        <div className="flex min-h-11 shrink-0 items-center justify-between border-t border-border/50 bg-card/60 px-2.5 py-1 lg:hidden" aria-hidden="true">
          <span className="h-7 w-28 rounded-lg bg-muted/60" />
          <span className="h-8 w-20 rounded-full bg-muted/70" />
        </div>
      </div>
    </div>
  )
}

// ── Props ───────────────────────────────────────────────────────────────────

export interface HomeTourDeps {
  /** Kept for caller compatibility; unused after hero simplification. */
  usePlaygroundRun?: typeof usePlaygroundRun
  useQuickStartAutoComplete?: typeof useQuickStartAutoComplete
  /** Kept for caller compatibility; unused after hero simplification. */
  useCompletionChallenge?: typeof useCompletionChallenge
  /** Kept for caller compatibility; unused after hero simplification. */
  useRunStartedChallenge?: typeof useRunStartedChallenge
  /** Kept for caller compatibility; unused after hero simplification. */
  useTourScrollQuests?: typeof useTourScrollQuests
  /** Kept for caller compatibility; unused after hero simplification. */
  toast?: (props: Parameters<typeof toast>[0]) => unknown
}

export interface HomeTourProps {
  wodFiles: Record<string, string>
  theme: string
  /** Quick-start quests from the home canvas markdown. */
  quests: Quest[]
  /** Test seam: replaces the CodeMirror editor inside the showcase. */
  editorSlot?: ComponentType<NoteEditorProps>
  /** Test seam: kept for compatibility with HomeTour test callers. */
  timerSlot?: ComponentType<ComponentProps<typeof FullscreenTimer>>
  /** Test seam: hook/toast overrides (production defaults). */
  deps?: HomeTourDeps
  /** Test seam: forwarded to TourJumpSection's feed services. */
  jumpFeedDeps?: Partial<TourJumpSectionFeedDeps>
}

export function HomeTour({ theme, quests, editorSlot, deps, jumpFeedDeps }: HomeTourProps) {
  const qsAutoComplete = deps?.useQuickStartAutoComplete ?? useQuickStartAutoComplete
  useScrollTelemetry('/')

  const [completedRuns, setCompletedRuns] = useState<readonly LiveRunSnapshot[]>([])

  const handleRunCompleted = useCallback((run: RowsRun) => {
    setCompletedRuns((prev) => [...prev, rowsRunToLiveSnapshot(run, prev.length + 1)])
  }, [])

  const handleClearLiveRuns = useCallback(() => {
    setCompletedRuns([])
  }, [])

  // Arrival quest (`qs-arrive`) marks complete on mount.
  qsAutoComplete({
    pageRoute: '/',
    quests,
    initialSource: '',
    currentSource: '',
  })

  // ── L3 outline (right rail + ⋯ menu): links to the active home sections. ──
  const { setL3Items } = useNav()
  const outline = useMemo(() => buildHomeOutline(), [])
  useEffect(() => {
    setL3Items(outline)
    return () => setL3Items([])
  }, [setL3Items, outline])

  const spyIds = useMemo(
    () => outline.map((item) => (item.action.type === 'scroll' ? item.action.sectionId : item.id)),
    [outline],
  )
  useSectionScrollSpy(spyIds)

  return (
    <div data-testid={TEST_IDS.tour.HOME_TOUR} className="overflow-x-clip">
      <section
        id="tour-hero"
        data-testid={TEST_IDS.tour.HERO}
        className="relative flex flex-col items-center gap-6 px-5 pt-2.5 pb-8 text-center lg:px-10 lg:py-6 2xl:px-16"
      >
        <TourHeroHeading />
        <div
          id="tour-landing-showcase"
          data-testid={TEST_IDS.tour.LANDING_SHOWCASE}
          className="w-full max-w-7xl text-left"
        >
          <Suspense fallback={<LandingShowcaseFallback />}>
            <LazyLandingShowcase
              showWalkthrough={false}
              theme={theme === 'dark' ? 'dark' : 'vs'}
              editorSlot={editorSlot}
              mobileBleedClassName="-mx-5 px-5 lg:mx-0 lg:px-0"
              onRunCompleted={handleRunCompleted}
            />
          </Suspense>
        </div>

        <a
          href="#tour-live-dashboard"
          className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-border/70 bg-card px-3.5 text-xs font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <Layers className="size-3.5 text-primary" aria-hidden="true" />
          <span>
            {completedRuns.length > 0
              ? `${completedRuns.length} completed ${completedRuns.length === 1 ? 'run' : 'runs'} ready to graph below`
              : 'Scroll down to build live graphs from your runs'}
          </span>
          <ArrowDown className="size-3.5" aria-hidden="true" />
        </a>

        <LiveRunDashboardBuilder
          liveRuns={completedRuns}
          onClearLiveRuns={handleClearLiveRuns}
        />
      </section>

      <TourJumpSection feedDeps={jumpFeedDeps} index="01" />
      <HomeOwnershipSection index="02" />
      <HomeGuidesSection index="03" />
      <TourFooter />
    </div>
  )
}
