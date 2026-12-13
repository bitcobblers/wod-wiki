/**
 * HomeGuidesSection.test.tsx — Tier 2a component tests for section 03
 * ("Guides & Reference") on the home page.
 */

import { afterEach, describe, expect, it } from 'bun:test'
import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { TEST_IDS } from '@/lib/testIds'
import type { CanvasRoute } from '../canvas/canvasRoutes'
import { HomeGuidesSection } from './HomeGuidesSection'

function makeGuideRoute(route: string, title: string, description: string): CanvasRoute {
  return {
    route,
    file: `guides/${route.replace('/page/', '')}.md`,
    page: {
      frontmatter: { type: 'guide', title, description },
      sections: [{ heading: title, id: 'top', blocks: [] }],
      quests: [],
      title,
    },
  } as unknown as CanvasRoute
}

const CANONICAL_11_GUIDE_ROUTES: CanvasRoute[] = [
  makeGuideRoute('/page/guide-start', 'First Workout', 'Write and run your first structured workout.'),
  makeGuideRoute('/page/guide-protocols', 'Protocols', 'Timers, EMOMs, AMRAPs, and intervals.'),
  makeGuideRoute('/page/guide-structure', 'Structure', 'Nest blocks and rounds cleanly.'),
  makeGuideRoute('/page/guide-metrics', 'Metrics', 'Reps, loads, distances, and custom units.'),
  makeGuideRoute('/page/guide-clock', 'Live Clock', 'Run workouts on the shared browser clock.'),
  makeGuideRoute('/page/guide-wql', 'WQL Queries', 'Search and aggregate your training log.'),
  makeGuideRoute('/page/guide-dashboards', 'Dashboards', 'Bind live WQL widgets to dashboards.'),
  makeGuideRoute('/page/guide-sessions', 'Sessions', 'Compose multi-block training sessions.'),
  makeGuideRoute('/page/guide-metrics-summaries', 'Summaries', 'Inspect splits and session rollups.'),
  makeGuideRoute('/page/guide-turso-sync', 'Turso Backup & Sync', 'Sync local notes to your own Turso database.'),
  makeGuideRoute('/page/guide-github-feeds', 'Publish Feeds on GitHub', 'Compile and host static feeds on GitHub Pages.'),
]

describe('HomeGuidesSection', () => {
  afterEach(() => {
    cleanup()
  })

  it('renders section 03 with 3 learning tracks, all 11 guide chapter links, /syntax CTA, and zero video placeholders', () => {
    render(
      <MemoryRouter>
        <HomeGuidesSection index="03" routes={CANONICAL_11_GUIDE_ROUTES} />
      </MemoryRouter>,
    )

    const section = screen.getByTestId(TEST_IDS.tour.SECTION_UNIVERSITY)
    expect(section.id).toBe('tour-section-university')
    expect(section.textContent).toContain('03')

    const tracks = within(section).getAllByTestId(TEST_IDS.tour.GUIDE_TRACK)
    expect(tracks).toHaveLength(3)
    expect(tracks[0].textContent).toContain('Start & Language')
    expect(tracks[1].textContent).toContain('Clock, WQL & Analytics')
    expect(tracks[2].textContent).toContain('Sync & Publishing')

    const chapterLinks = within(section).getAllByTestId(TEST_IDS.tour.GUIDE_LINK)
    expect(chapterLinks).toHaveLength(11)
    expect(chapterLinks[0].getAttribute('href')).toBe('/page/guide-start')
    expect(chapterLinks[0].textContent).toContain('01')
    expect(chapterLinks[0].textContent).toContain('First Workout')
    expect(chapterLinks[9].getAttribute('href')).toBe('/page/guide-turso-sync')
    expect(chapterLinks[10].getAttribute('href')).toBe('/page/guide-github-feeds')

    const syntaxLink = within(section).getByTestId(TEST_IDS.tour.GUIDE_SYNTAX_LINK)
    expect(syntaxLink.getAttribute('href')).toBe('/syntax')

    // Zero fabricated YouTube placeholders or video lightboxes
    expect(screen.queryByTestId('guide-watch')).toBeNull()
    expect(screen.queryByTestId('youtube-lightbox')).toBeNull()
    expect(section.innerHTML).not.toContain('dQw4w9WgXcQ')
  })
})
