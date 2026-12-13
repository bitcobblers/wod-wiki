import { describe, expect, it } from 'bun:test'
import type { CanvasRoute } from '../canvas/canvasRoutes'
import {
  HOME_SECTIONS,
  buildHomeOutline,
  buildHomeGuideDirectory,
  buildOwnershipTiersModel,
} from './homePageModel'

function makeGuideRoute(route: string, heading: string, description: string): CanvasRoute {
  return {
    route,
    page: {
      route,
      template: 'canvas',
      frontmatter: {
        type: 'guide',
        title: heading,
        description,
      },
      sections: [
        {
          id: 'intro',
          heading,
          prose: description,
        },
      ],
      quests: [],
    } as unknown as CanvasRoute['page'],
  }
}

const ALL_ELEVEN_GUIDES: CanvasRoute[] = [
  makeGuideRoute('/page/guide-github-feeds', 'Publish Feeds on GitHub', 'Ship a static feed on GitHub Pages.'),
  makeGuideRoute('/page/guide-clock', 'Live Clock', 'Run workouts on a timer.'),
  makeGuideRoute('/page/guide-start', 'First Workout', 'Write your first fenced workout.'),
  makeGuideRoute('/page/guide-metrics-summaries', 'Metrics & Summaries', 'Define reusable summaries.'),
  makeGuideRoute('/page/guide-protocols', 'Protocols', 'AMRAP, EMOM, Tabata, and caps.'),
  makeGuideRoute('/page/guide-wql', 'WQL Queries', 'Query your training history.'),
  makeGuideRoute('/page/guide-structure', 'Structure', 'Rounds, sets, and nesting.'),
  makeGuideRoute('/page/guide-turso-sync', 'Turso Backup & Sync', 'Sync with your own Turso database.'),
  makeGuideRoute('/page/guide-dashboards', 'Dashboards', 'Visualize trends over time.'),
  makeGuideRoute('/page/guide-metrics', 'Metrics', 'Planned vs recorded values.'),
  makeGuideRoute('/page/guide-sessions', 'Full Sessions', 'Compose multi-block sessions.'),
]

describe('homePageModel', () => {
  describe('HOME_SECTIONS and buildHomeOutline', () => {
    it('numbers the 3 post-hero sections sequentially 01, 02, 03', () => {
      expect(HOME_SECTIONS.map((s) => s.index)).toEqual(['01', '02', '03'])
      expect(HOME_SECTIONS.map((s) => s.sectionId)).toEqual([
        'tour-section-community-feeds',
        'tour-section-offerings',
        'tour-section-university',
      ])
    })

    it('builds the L3 outline matching hero + section IDs in exact order', () => {
      const outline = buildHomeOutline()
      expect(outline.map((item) => (item.action.type === 'scroll' ? item.action.sectionId : item.id))).toEqual([
        'tour-hero',
        'tour-section-community-feeds',
        'tour-section-offerings',
        'tour-section-university',
      ])
      expect(outline.map((item) => item.label)).toEqual([
        'Welcome',
        'Start & Community Feeds',
        'Own Your Data',
        'Guides & Reference',
      ])
    })
  })

  describe('buildHomeGuideDirectory', () => {
    it('groups all 11 guide chapters into 3 ordered tracks without loss', () => {
      const tracks = buildHomeGuideDirectory(ALL_ELEVEN_GUIDES)
      expect(tracks.map((t) => t.title)).toEqual([
        'Start & Language',
        'Clock, WQL & Analytics',
        'Sync & Publishing',
      ])

      const allChapters = tracks.flatMap((t) => t.chapters)
      expect(allChapters).toHaveLength(11)
      expect(allChapters.map((c) => c.to)).toEqual([
        '/page/guide-start',
        '/page/guide-protocols',
        '/page/guide-structure',
        '/page/guide-metrics',
        '/page/guide-clock',
        '/page/guide-wql',
        '/page/guide-dashboards',
        '/page/guide-sessions',
        '/page/guide-metrics-summaries',
        '/page/guide-turso-sync',
        '/page/guide-github-feeds',
      ])
      expect(allChapters.map((c) => c.chapterNumber)).toEqual([
        '01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11',
      ])
      expect(allChapters[0]?.title).toBe('First Workout')
      expect(allChapters[0]?.description).toBe('Write your first fenced workout.')
    })

    it('ignores non-guide and notebook canvas routes', () => {
      const nonGuide: CanvasRoute = {
        route: '/notebook/custom',
        page: {
          route: '/notebook/custom',
          template: 'canvas',
          frontmatter: { type: 'guide', title: 'Notebook Guide' },
          sections: [{ id: 'a', heading: 'Notebook Guide', prose: '' }],
          quests: [],
        } as unknown as CanvasRoute['page'],
      }
      const reference: CanvasRoute = {
        route: '/page/syntax-ref',
        page: {
          route: '/page/syntax-ref',
          template: 'canvas',
          frontmatter: { type: 'reference', title: 'Syntax Ref' },
          sections: [{ id: 'a', heading: 'Syntax Ref', prose: '' }],
          quests: [],
        } as unknown as CanvasRoute['page'],
      }
      const tracks = buildHomeGuideDirectory([nonGuide, reference, ALL_ELEVEN_GUIDES[2]!])
      expect(tracks.flatMap((t) => t.chapters).map((c) => c.to)).toEqual(['/page/guide-start'])
    })

    it('appends unknown future guide chapters to a fallback track without losing them', () => {
      const future = makeGuideRoute('/page/guide-teams', 'Team Programming', 'Coordinate team programming.')
      const tracks = buildHomeGuideDirectory([...ALL_ELEVEN_GUIDES, future])
      const allChapters = tracks.flatMap((t) => t.chapters)
      expect(allChapters).toHaveLength(12)
      expect(allChapters[11]).toMatchObject({
        chapterNumber: '12',
        title: 'Team Programming',
        to: '/page/guide-teams',
      })
    })
  })

  describe('buildOwnershipTiersModel', () => {
    it('returns 3 tiers reflecting local IndexedDB state and never marks managed hosting as shipped', () => {
      const model = buildOwnershipTiersModel({
        noteCount: 14,
        isSyncEnabled: false,
        storageMode: 'browser',
      })

      expect(model.tiers.map((t) => t.id)).toEqual(['browser', 'self-hosted', 'managed'])
      expect(model.status.engineLabel).toBe('IndexedDB (local browser)')
      expect(model.status.noteCountLabel).toBe('14 notes')
      expect(model.status.settingsHref).toBe('/settings/storage')
      expect(model.status.guideLinks.map((l) => l.to)).toEqual([
        '/page/guide-turso-sync',
        '/page/guide-github-feeds',
      ])

      const [browser, selfHosted, managed] = model.tiers
      expect(browser.active).toBe(true)
      expect(browser.badge).toBe('Active')
      expect(selfHosted.active).toBe(false)
      expect(managed.active).toBe(false)
      expect(managed.status).toBe('planned')
      expect(managed.badge).toBe('Planned')
      expect(managed.cta?.label).toBe('Share interest in survey')
    })

    it('reflects Turso sync host and API server mode accurately', () => {
      const turso = buildOwnershipTiersModel({
        noteCount: 1,
        isSyncEnabled: true,
        storageMode: 'turso',
        tursoHost: 'my-db.turso.io',
      })
      expect(turso.status.engineLabel).toBe('Turso synced · my-db.turso.io')
      expect(turso.status.noteCountLabel).toBe('1 note')
      expect(turso.tiers[0].badge).toBe('Active · Turso synced')

      const api = buildOwnershipTiersModel({
        noteCount: null,
        isSyncEnabled: false,
        storageMode: 'api',
      })
      expect(api.status.engineLabel).toBe('Self-hosted API server')
      expect(api.status.noteCountLabel).toBe('Reading local notes…')
      expect(api.tiers[0].active).toBe(false)
      expect(api.tiers[1].active).toBe(true)
      expect(api.tiers[1].badge).toBe('Active')
      expect(api.tiers[2].status).toBe('planned')
    })
  })
})
