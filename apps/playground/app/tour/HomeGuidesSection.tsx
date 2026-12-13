/**
 * HomeGuidesSection.tsx — Section 03 ("Guides & Reference") on the home page.
 *
 * Thin view over `buildHomeGuideDirectory`: groups all guide chapters into 3
 * scannable learning tracks alongside a direct `/syntax` reference CTA, with
 * zero fabricated video thumbnails or lightboxes.
 */

import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, BookOpen } from 'lucide-react'
import { TEST_IDS } from '@/lib/testIds'
import { useCanvasRoutes, type CanvasRoute } from '../canvas/canvasRoutes'
import { TaglineHeader } from './TaglineHeader'
import { buildHomeGuideDirectory } from './homePageModel'

export function HomeGuidesSection({
  index = '03',
  routes: routesProp,
}: {
  index?: string
  routes?: readonly CanvasRoute[]
} = {}) {
  const contextRoutes = useCanvasRoutes()
  const routes = routesProp ?? contextRoutes

  const tracks = useMemo(() => buildHomeGuideDirectory(routes), [routes])

  return (
    <section
      id="tour-section-university"
      data-testid={TEST_IDS.tour.SECTION_UNIVERSITY}
      aria-label="Guides and reference"
      className="flex flex-col border-t border-border bg-muted/20 pb-14 xl:pb-20"
    >
      <TaglineHeader
        index={index}
        before="Guides & "
        accentText="Reference"
        after=""
        accent=""
        blurb="Short, runnable chapters from your first workout to WQL analytics, Turso sync, and publishing feeds."
        action={
          <Link
            to="/syntax"
            data-testid={TEST_IDS.tour.GUIDE_SYNTAX_LINK}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border bg-card px-4 text-sm font-medium text-foreground transition-colors hover:border-primary/40 hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <BookOpen className="size-4 text-muted-foreground" aria-hidden />
            <span>Syntax reference</span>
            <ArrowRight className="size-3.5 text-muted-foreground" aria-hidden />
          </Link>
        }
      />

      {tracks.length > 0 && (
        <nav
          aria-label="Guides and reference directory"
          className="mx-auto w-full max-w-7xl px-5 lg:px-10 2xl:px-16"
        >
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
            {tracks.map((track) => (
              <div
                key={track.id}
                data-testid={TEST_IDS.tour.GUIDE_TRACK}
                className="flex flex-col overflow-hidden rounded-xl border border-border bg-card"
              >
                <div className="border-b border-border bg-muted/30 px-5 py-4">
                  <h3 className="text-sm font-semibold text-foreground">{track.title}</h3>
                  <p className="mt-1 text-xs leading-5 text-muted-foreground">{track.summary}</p>
                </div>

                <ul className="flex flex-1 flex-col divide-y divide-border/70">
                  {track.chapters.map((chapter) => (
                    <li key={chapter.id}>
                      <Link
                        to={chapter.to}
                        data-testid={TEST_IDS.tour.GUIDE_LINK}
                        className="group flex min-h-11 items-start gap-3 px-5 py-3.5 transition-colors hover:bg-muted/40 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary"
                      >
                        <span className="mt-0.5 font-mono text-xs text-muted-foreground">
                          {chapter.chapterNumber}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center justify-between gap-2 text-sm font-medium text-foreground group-hover:text-primary">
                            <span>{chapter.title}</span>
                            <ArrowRight
                              className="size-3.5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                              aria-hidden
                            />
                          </span>
                          <span className="mt-0.5 block text-xs leading-5 text-muted-foreground">
                            {chapter.description}
                          </span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </nav>
      )}
    </section>
  )
}
