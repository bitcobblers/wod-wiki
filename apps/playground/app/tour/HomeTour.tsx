/**
 * HomeTour.tsx — the home page: heading hero with the interactive 3-phase
 * showcase (Plan It · Time It · Drill Down), followed by three sequential
 * numbered sections (01 Start & Community Feeds, 02 Own Your Data, 03 Guides &
 * Reference) and the footer.
 */

import { lazy, Suspense, useEffect, useMemo, type ComponentProps, type ComponentType } from 'react'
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
import type { FullscreenTimer } from '@/components/organisms/review/FullscreenTimer'
import { useScrollTelemetry } from '@/services/telemetry'
import type { toast } from '@/hooks/use-toast'
import { useMediaQuery } from '../hooks/useMediaQuery'
import { TEST_IDS } from '@/lib/testIds'
import { cn } from '@/lib/utils'
import type { NoteEditorProps } from '@/components/organisms/editor/NoteEditor'

const LazyLandingShowcase = lazy(() =>
  import('../pages/landing-proto/LandingShowcase').then((m) => ({ default: m.LandingShowcase })),
)

function LandingShowcaseFallback() {
  return (
    <div
      role="status"
      aria-label="Loading interactive workout showcase"
      className="flex w-full flex-col gap-2"
    >
      <div className="flex h-[min(49dvh,412px)] min-h-[348px] w-full items-center justify-center rounded-2xl border border-border/60 bg-card/40 text-xs text-muted-foreground lg:h-[520px]">
        Loading interactive workout…
      </div>
      <div className="flex items-center justify-center gap-1.5 pt-1 lg:hidden" aria-hidden="true">
        <span className="h-1.5 w-6 rounded-full bg-border" />
        <span className="h-1.5 w-2 rounded-full bg-border" />
        <span className="h-1.5 w-2 rounded-full bg-border" />
      </div>
      <div
        aria-hidden="true"
        className="h-[62px] w-full rounded-xl border border-border/60 bg-card/40 lg:hidden"
      />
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
  const prefersReducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)')
  useScrollTelemetry('/')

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
        className={cn(
          'flex flex-col items-center gap-3 px-5 pt-2.5 pb-4 text-center lg:gap-4 lg:px-10 lg:py-5',
          !prefersReducedMotion &&
            'relative min-h-[calc(100svh-129px)] justify-center lg:min-h-[calc(100svh-104px)] xl:gap-5 xl:py-6 2xl:px-16',
        )}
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
            />
          </Suspense>
        </div>
      </section>

      <TourJumpSection feedDeps={jumpFeedDeps} index="01" />
      <HomeOwnershipSection index="02" />
      <HomeGuidesSection index="03" />
      <TourFooter />
    </div>
  )
}
