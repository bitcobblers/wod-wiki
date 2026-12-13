/**
 * homePageModel.ts — pure headless derivation for the home page structure
 * below `#tour-hero`: section registry + L3 outline, 3-track guide directory,
 * and 3-tier data-ownership comparison model. Zero React or DOM imports.
 */

import type { CanvasRoute } from '../canvas/canvasRoutes'
import type { NavItemL3 } from '../nav/navTypes'
import { ROUTE_PATTERNS } from '../lib/routes'

// ── Section registry & L3 outline ──────────────────────────────────────────

export interface HomeSectionSpec {
  readonly index: '01' | '02' | '03'
  readonly id: 'community-feeds' | 'offerings' | 'university'
  readonly sectionId: 'tour-section-community-feeds' | 'tour-section-offerings' | 'tour-section-university'
  readonly navLabel: string
}

export const HOME_SECTIONS: readonly HomeSectionSpec[] = [
  {
    index: '01',
    id: 'community-feeds',
    sectionId: 'tour-section-community-feeds',
    navLabel: 'Start & Community Feeds',
  },
  {
    index: '02',
    id: 'offerings',
    sectionId: 'tour-section-offerings',
    navLabel: 'Own Your Data',
  },
  {
    index: '03',
    id: 'university',
    sectionId: 'tour-section-university',
    navLabel: 'Guides & Reference',
  },
] as const

export function buildHomeOutline(): NavItemL3[] {
  return [
    {
      id: 'tour-hero',
      label: 'Welcome',
      level: 3,
      action: { type: 'scroll', sectionId: 'tour-hero' },
    },
    ...HOME_SECTIONS.map((section): NavItemL3 => ({
      id: section.id,
      label: section.navLabel,
      level: 3,
      action: { type: 'scroll', sectionId: section.sectionId },
    })),
  ]
}

// ── Guide directory (3 learning tracks, lossless fallback) ─────────────────

export interface HomeGuideChapter {
  readonly id: string
  readonly chapterNumber: string
  readonly title: string
  readonly description: string
  readonly to: string
}

export interface HomeGuideTrack {
  readonly id: string
  readonly title: string
  readonly summary: string
  readonly chapters: readonly HomeGuideChapter[]
}

interface TrackDefinition {
  readonly id: string
  readonly title: string
  readonly summary: string
  readonly routes: readonly string[]
}

const GUIDE_TRACK_DEFINITIONS: readonly TrackDefinition[] = [
  {
    id: 'start-language',
    title: 'Start & Language',
    summary: 'Write structured workouts, protocols, and custom metrics in Markdown.',
    routes: [
      '/page/guide-start',
      '/page/guide-protocols',
      '/page/guide-structure',
      '/page/guide-metrics',
    ],
  },
  {
    id: 'clock-wql-analytics',
    title: 'Clock, WQL & Analytics',
    summary: 'Run workouts on a live clock, compose full sessions, and query your history.',
    routes: [
      '/page/guide-clock',
      '/page/guide-wql',
      '/page/guide-dashboards',
      '/page/guide-sessions',
      '/page/guide-metrics-summaries',
    ],
  },
  {
    id: 'sync-publishing',
    title: 'Sync & Publishing',
    summary: 'Back up to your own Turso database and publish static feeds on GitHub Pages.',
    routes: [
      '/page/guide-turso-sync',
      '/page/guide-github-feeds',
    ],
  },
]

function formatChapterNumber(position: number): string {
  return String(position).padStart(2, '0')
}

function toGuideChapter(route: CanvasRoute, position: number): HomeGuideChapter {
  const heading = route.page.sections[0]?.heading?.trim()
  const frontmatterTitle = route.page.frontmatter?.title
  const title = heading || (typeof frontmatterTitle === 'string' && frontmatterTitle.trim()) || 'Untitled'
  const rawDescription = route.page.frontmatter?.description
  const description =
    typeof rawDescription === 'string' && rawDescription.trim().length > 0
      ? rawDescription.trim()
      : route.route

  return {
    id: `guide-${route.route}`,
    chapterNumber: formatChapterNumber(position),
    title,
    description,
    to: route.route,
  }
}

/**
 * Group guide canvas routes into 3 canonical learning tracks in strict
 * chapter order. Any future guide route not listed in the track map is
 * appended to a fallback track so chapters are never silently dropped.
 */
export function buildHomeGuideDirectory(routes: readonly CanvasRoute[]): HomeGuideTrack[] {
  const guideRoutes = routes.filter(
    (r) => !r.route.startsWith('/notebook') && r.page.frontmatter?.type === 'guide',
  )
  if (guideRoutes.length === 0) return []

  const byRoute = new Map<string, CanvasRoute>()
  for (const r of guideRoutes) {
    if (!byRoute.has(r.route)) byRoute.set(r.route, r)
  }

  const covered = new Set<string>()
  const tracks: HomeGuideTrack[] = []
  let chapterIndex = 1

  for (const def of GUIDE_TRACK_DEFINITIONS) {
    const chapters: HomeGuideChapter[] = []
    for (const routeKey of def.routes) {
      const match = byRoute.get(routeKey)
      if (!match || covered.has(routeKey)) continue
      covered.add(routeKey)
      chapters.push(toGuideChapter(match, chapterIndex++))
    }
    if (chapters.length > 0) {
      tracks.push({
        id: def.id,
        title: def.title,
        summary: def.summary,
        chapters,
      })
    }
  }

  const unmapped = guideRoutes.filter((r) => !covered.has(r.route))
  if (unmapped.length > 0) {
    tracks.push({
      id: 'more-guides',
      title: 'More Guides',
      summary: 'Additional WOD Wiki learning chapters.',
      chapters: unmapped.map((r) => toGuideChapter(r, chapterIndex++)),
    })
  }

  return tracks
}

// ── Data ownership comparison model ────────────────────────────────────────

export type OwnershipStorageMode = 'browser' | 'turso' | 'turso-invalid' | 'api'

export interface OwnershipStatusInput {
  readonly noteCount: number | null
  readonly isSyncEnabled: boolean
  readonly storageMode: OwnershipStorageMode
  readonly tursoHost?: string | null
}

export interface OwnershipLink {
  readonly label: string
  readonly to?: string
  readonly href?: string
  readonly external?: boolean
}

export interface OwnershipTierSpec {
  readonly id: 'browser' | 'self-hosted' | 'managed'
  readonly title: string
  readonly badge: string
  readonly active: boolean
  readonly status: 'available' | 'planned'
  readonly summary: string
  readonly highlights: readonly string[]
  readonly links: readonly OwnershipLink[]
  readonly cta?: {
    readonly label: string
    readonly href: string
  }
}

export interface OwnershipSectionModel {
  readonly heading: {
    readonly before: string
    readonly accentText: string
    readonly after: string
  }
  readonly blurb: string
  readonly status: {
    readonly engineLabel: string
    readonly noteCountLabel: string
    readonly settingsHref: string
    readonly settingsLabel: string
    readonly guideLinks: readonly { readonly label: string; readonly to: string }[]
  }
  readonly tiers: readonly [OwnershipTierSpec, OwnershipTierSpec, OwnershipTierSpec]
}

const REPO_URL = 'https://github.com/bitcobblers/wod-wiki'
const HOSTED_SURVEY_URL = 'https://forms.gle/6YHpxwAJh6PAsyAQ6'
const TURSO_GUIDE_PATH = '/page/guide-turso-sync'
const GITHUB_GUIDE_PATH = '/page/guide-github-feeds'

function formatNoteCount(count: number | null): string {
  if (count === null) return 'Reading local notes…'
  return count === 1 ? '1 note' : `${count.toLocaleString()} notes`
}

function resolveEngineLabel(input: OwnershipStatusInput): string {
  if (input.storageMode === 'api') return 'Self-hosted API server'
  if (input.storageMode === 'turso' || input.isSyncEnabled) {
    return input.tursoHost ? `Turso synced · ${input.tursoHost}` : 'Turso synced'
  }
  if (input.storageMode === 'turso-invalid') {
    return 'IndexedDB (local browser) · Turso config invalid'
  }
  return 'IndexedDB (local browser)'
}

export function buildOwnershipTiersModel(input: OwnershipStatusInput): OwnershipSectionModel {
  const isApi = input.storageMode === 'api'
  const isSynced = !isApi && (input.storageMode === 'turso' || input.isSyncEnabled)

  const browserTier: OwnershipTierSpec = {
    id: 'browser',
    title: 'Browser-local',
    badge: isApi ? 'Available' : isSynced ? 'Active · Turso synced' : 'Active',
    active: !isApi,
    status: 'available',
    summary:
      'Runs offline-first in IndexedDB with no account required. Back up to your own Turso database or publish static feeds to GitHub Pages whenever you are ready.',
    highlights: [
      'Plain Markdown notes stored directly in this browser.',
      'Optional Turso backup keeps your own database synced across devices.',
      'Export notebooks as versioned static feeds on GitHub Pages.',
    ],
    links: [
      { label: 'Storage & sync settings', to: ROUTE_PATTERNS.settingsStorage },
      { label: 'Turso backup & sync guide', to: TURSO_GUIDE_PATH },
      { label: 'Publish feeds on GitHub', to: GITHUB_GUIDE_PATH },
    ],
  }

  const selfHostedTier: OwnershipTierSpec = {
    id: 'self-hosted',
    title: 'Self-hosted',
    badge: isApi ? 'Active' : 'Docker · CLI',
    active: isApi,
    status: 'available',
    summary:
      'Run locally with wod server or deploy via Docker with your own SQLite, Turso, or Postgres backend and full CLI/MCP tooling.',
    highlights: [
      'Local CLI (wod server) or Docker deployment under your control.',
      'Centralized SQLite, Turso, or Postgres storage for you or your gym.',
      'Bring your own LLM tools via wod mcp, /api/mcp, and JSON CLI.',
    ],
    links: [
      { label: 'View source on GitHub', href: REPO_URL, external: true },
    ],
  }

  const managedTier: OwnershipTierSpec = {
    id: 'managed',
    title: 'Managed hosting',
    badge: 'Planned',
    active: false,
    status: 'planned',
    summary:
      'Hosted sync, public athlete profiles, and coaching dashboards run for you — currently in planning while local and self-hosted workflows lead.',
    highlights: [
      'Managed database sync across browser, mobile, and displays.',
      'Public athlete profile with subscribed and published feeds.',
      'Coaching programming views, gym boards, and athlete rollups.',
    ],
    links: [],
    cta: {
      label: 'Share interest in survey',
      href: HOSTED_SURVEY_URL,
    },
  }

  return {
    heading: {
      before: 'Own your ',
      accentText: 'data.',
      after: '',
    },
    blurb:
      'Your training log stays plain Markdown under your control. Start locally in the browser, self-host with Docker or the CLI, or tell us what you want from managed hosting.',
    status: {
      engineLabel: resolveEngineLabel(input),
      noteCountLabel: formatNoteCount(input.noteCount),
      settingsHref: ROUTE_PATTERNS.settingsStorage,
      settingsLabel: 'Storage & sync settings',
      guideLinks: [
        { label: 'Turso backup & sync', to: TURSO_GUIDE_PATH },
        { label: 'Publish feeds on GitHub', to: GITHUB_GUIDE_PATH },
      ],
    },
    tiers: [browserTier, selfHostedTier, managedTier],
  }
}
