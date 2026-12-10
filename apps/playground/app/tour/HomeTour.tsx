/**
 * HomeTour.tsx — the home page: heading hero with the interactive 3-phase
 * showcase (Plan It · Time It · Drill Down), followed by Library & Community
 * Feeds, offerings, Wod Wiki University guides, and the footer.
 */

import { lazy, Suspense, useEffect, useMemo, useRef, type ComponentProps, type ComponentType } from 'react'
import { Link } from 'react-router-dom'
import { GuideIndexFooter } from '../canvas/GuideIndexFooter'
import type { Quest } from '../hooks/usePageQuests'
import { useQuickStartAutoComplete } from '../hooks/useQuickStartAutoComplete'
import { useCompletionChallenge } from '../hooks/useCompletionChallenge'
import { useRunStartedChallenge } from '../hooks/useRunStartedChallenge'
import { useTourScrollQuests } from '../hooks/useTourScrollQuests'
import { usePlaygroundRun } from '../hooks/usePlaygroundRun'
import { useNav } from '../nav/NavContext'
import type { NavItemL3 } from '../nav/navTypes'
import { useSectionScrollSpy } from '../hooks/useSectionScrollSpy'
import { RingTargetsProvider } from './TourRing'
import { TourHeroHeading } from './TourHero'
import { TourFooter } from './TourFooter'
import { OfferingTiers } from '../components/molecules/OfferingTiers'
import type { FullscreenTimer } from '@/components/organisms/review/FullscreenTimer'
import { TourJumpSection, type TourJumpSectionFeedDeps } from './TourJumpSection'
import { ScrollTrackProvider, useTrackAnchor } from '../scroll/ScrollTrackProvider'
import { useScrollTelemetry } from '@/services/telemetry'
import { toast } from '@/hooks/use-toast'
import { useMediaQuery } from '../hooks/useMediaQuery'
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
  /** Test seam: controlled run lifecycle (defaults to the real hook). */
  usePlaygroundRun?: typeof usePlaygroundRun
  useQuickStartAutoComplete?: typeof useQuickStartAutoComplete
  useCompletionChallenge?: typeof useCompletionChallenge
  useRunStartedChallenge?: typeof useRunStartedChallenge
  useTourScrollQuests?: typeof useTourScrollQuests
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

function HomeTourInner({ theme, quests, editorSlot, deps, jumpFeedDeps }: HomeTourProps) {
  const qsAutoComplete = deps?.useQuickStartAutoComplete ?? useQuickStartAutoComplete
  const prefersReducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)')
  useScrollTelemetry('/')

  const heroRef = useRef<HTMLDivElement | null>(null)
  const heroSectionRef = useRef<HTMLElement | null>(null)
  useTrackAnchor('hero', heroSectionRef)

  // Arrival quest (`qs-arrive`) marks complete on mount.
  qsAutoComplete({
    pageRoute: '/',
    quests,
    initialSource: '',
    currentSource: '',
  })

  // ── L3 outline (right rail + ⋯ menu): links to the active home sections. ──
  const { setL3Items } = useNav()
  const outline = useMemo<NavItemL3[]>(() => [
    { id: 'tour-hero', label: 'Welcome', level: 3, action: { type: 'scroll', sectionId: 'tour-hero' } },
    { id: 'offerings', label: 'Who owns the Data?', level: 3, action: { type: 'scroll', sectionId: 'tour-section-offerings' } },
    { id: 'community-feeds', label: 'Library & Community Feeds', level: 3, action: { type: 'scroll', sectionId: 'tour-section-community-feeds' } },
    { id: 'university', label: 'Wod Wiki University', level: 3, action: { type: 'scroll', sectionId: 'tour-section-university' } },
  ], [])
  useEffect(() => {
    setL3Items(outline)
    return () => setL3Items([])
  }, [setL3Items, outline])

  const spyIds = useMemo(
    () => outline.map(item => (item.action.type === 'scroll' ? item.action.sectionId : item.id)),
    [outline],
  )
  useSectionScrollSpy(spyIds)

  const offeringsBlock = (
    <>
      <OfferingTiers index="03" />
      <p className="-mt-4 px-4 pb-8 text-center font-mono text-[10px] uppercase tracking-[0.3em] text-muted-foreground xl:text-[11px]">
        — or learn the language with examples{' '}
        <Link to="/syntax" className="inline-flex min-h-11 items-center text-foreground underline underline-offset-4 transition-colors hover:text-primary">
          on the syntax page →
        </Link>
      </p>
    </>
  )

  // Interactive 3-phase showcase (Plan It · Time It · Drill Down)
  const showcaseBlock = (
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
  )

  if (prefersReducedMotion) {
    return (
      <div data-testid={TEST_IDS.tour.HOME_TOUR} className="overflow-x-clip">
        <section id="tour-hero" data-testid={TEST_IDS.tour.HERO} className="flex flex-col items-center gap-3 px-5 pt-2.5 pb-4 text-center lg:gap-4 lg:px-10 lg:py-5">
          <TourHeroHeading />
          {showcaseBlock}
        </section>
        {offeringsBlock}
        <TourJumpSection feedDeps={jumpFeedDeps} index="04" />
        <GuideIndexFooter variant="university" />
        <TourFooter />
      </div>
    )
  }

  return (
    <div data-testid={TEST_IDS.tour.HOME_TOUR} className="overflow-x-clip">
      <div ref={heroRef} aria-hidden className="h-px" />

      <section
        ref={heroSectionRef}
        id="tour-hero"
        data-testid={TEST_IDS.tour.HERO}
        className="relative flex min-h-[calc(100svh-129px)] flex-col items-center justify-center gap-3 px-5 pt-2.5 pb-4 text-center lg:min-h-[calc(100svh-104px)] lg:gap-4 lg:px-10 lg:py-5 xl:gap-5 xl:py-6 2xl:px-16"
      >
        <TourHeroHeading />
        {showcaseBlock}
      </section>

      {offeringsBlock}

      <TourJumpSection feedDeps={jumpFeedDeps} index="04" />

      <GuideIndexFooter variant="university" />
      <TourFooter />
    </div>
  )
}

// ── Public component ───────────────────────────────────────────────────────

export function HomeTour(props: HomeTourProps) {
  return (
    <RingTargetsProvider>
      <ScrollTrackProvider>
        <HomeTourInner {...props} />
      </ScrollTrackProvider>
    </RingTargetsProvider>
  )
}
