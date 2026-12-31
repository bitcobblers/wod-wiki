/**
 * generate-static-shells — GitHub Pages deep-link recovery (#709).
 *
 * GitHub Pages serves a hard 404 for any path without its own file, so a
 * shared link like https://wod.wiki/journal or https://wod.wiki/guide/syntax
 * would otherwise show 404 to unfurlers/crawlers/link-checkers (the
 * sessionStorage 404.html fallback only rescues JS browsers). This post-build
 * step copies the built SPA shell into a nested index.html per *finite*
 * parameter-less app route from `ROUTE_PATTERNS` plus public canvas/guide
 * pages (frontmatter `route:`), injecting route-specific `<title>`,
 * description, and Open Graph / canonical metadata so those paths return 200
 * with a meaningful preview. Parameterized routes (`/day/:date`, `/note/:id`,
 * `/playground/:id`, `/effort/:slug`) cannot be enumerated and still recover
 * via 404.html. Retired patterns (such as `/collections`) are never emitted.
 *
 * Metadata-only shells by locked design (2026-07-22): no prerendered route
 * content; one static branded og:image on every shell.
 *
 * Runs after `vite build` has produced playground/dist/index.html (chained in
 * the `build:app` script). Idempotent.
 */
import { Glob } from 'bun'
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { ROUTE_PATTERNS } from '../apps/playground/src/lib/routePatterns'

const ROOT = join(import.meta.dir, '..')
// The corpus lives in the sibling wod-wiki-seed repo; this post-build step
// reads it from the synced seed artifact (sync-seed runs before vite build).
const SEED_CHUNKS = join(ROOT, 'apps', 'playground', 'public', 'seed')
const DIST = join(ROOT, 'apps', 'playground', 'dist')
const SITE_URL = (process.env.SITE_URL ?? 'https://wod.wiki').replace(/\/+$/, '')
const OG_IMAGE = `${SITE_URL}/images/wod-wiki-og.png`

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/** Parse a leading frontmatter block (`---\n...\n---`) into a meta map + body. */
function parseFrontmatter(raw: string): { meta: Record<string, string>; body: string } {
  const meta: Record<string, string> = {}
  if (!raw.startsWith('---')) return { meta, body: raw }
  const end = raw.indexOf('\n---', 3)
  const head = end === -1 ? raw.slice(3) : raw.slice(3, end).trim()
  for (const line of head.split('\n')) {
    const i = line.indexOf(':')
    if (i <= 0) continue
    meta[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^['"]|['"]$/g, '')
  }
  const body = end === -1 ? '' : raw.slice(end + 4)
  return { meta, body }
}

function firstTitle(body: string): string | null {
  const m = body.match(/^\s*#+\s+(.+)$/m)
  if (!m) return null
  const t = m[1]!.replace(/\{.*$/, '').trim()
  return t || null
}

function firstDescription(body: string): string | null {
  let started = false
  for (const line of body.split('\n')) {
    const t = line.trim()
    if (/^#/.test(t)) { started = true; continue }
    if (!started || !t) continue
    if (t.startsWith('```') || t.startsWith('{{') || /^[-*_>]/.test(t)) continue
    return t.replace(/[*_`]/g, '').slice(0, 200)
  }
  return null
}

/** Build the shell for one route from the built index.html template. */
export function buildShell(template: string, title: string, desc: string, route: string): string {
  const pageTitle = `${title} — Wod.Wiki`
  const meta =
    `<meta name="description" content="${escapeHtml(desc)}" />\n` +
    `    <link rel="canonical" href="${SITE_URL}${route}" />\n` +
    `    <meta property="og:type" content="website" />\n` +
    `    <meta property="og:site_name" content="Wod.Wiki" />\n` +
    `    <meta property="og:title" content="${escapeHtml(title)}" />\n` +
    `    <meta property="og:description" content="${escapeHtml(desc)}" />\n` +
    `    <meta property="og:url" content="${SITE_URL}${route}" />\n` +
    `    <meta property="og:image" content="${OG_IMAGE}" />\n` +
    `    <meta name="twitter:card" content="summary" />\n  `
  return template
    .replace(/<title>.*?<\/title>/, `<title>${escapeHtml(pageTitle)}</title>`)
    .replace('</head>', `${meta}</head>`)
}

interface SeedRowRef {
  path: string
  content: string
}

/** Read every `{path, content}` row from the content-hashed seed note chunks matching a glob (e.g. `canvas.*.json`). */
function* readChunkRows(chunkGlob: string): Generator<SeedRowRef> {
  for (const file of new Glob(`*/chunks/${chunkGlob}`).scanSync(SEED_CHUNKS)) {
    const rows = JSON.parse(readFileSync(join(SEED_CHUNKS, file), 'utf8')) as SeedRowRef[]
    yield* rows
  }
}

export interface StaticShellRoute {
  route: string
  title: string
  desc: string
}

const DEFAULT_ROUTE_DESC = 'Query and explore your training data on Wod.Wiki.'

/** Per-route preview metadata for finite, parameter-less app routes. */
export const FINITE_ROUTE_META: Record<string, { title: string; desc: string }> = {
  '/playground': { title: 'Playground', desc: 'Explore playground workout entries on Wod.Wiki.' },
  '/notes': { title: 'Notes', desc: 'Browse and search your workout notes and notebooks on Wod.Wiki.' },
  '/journal': { title: 'Journal', desc: 'Plan, log, and review daily training entries in your Wod.Wiki journal.' },
  '/plan': { title: 'Plan a workout', desc: 'Plan your next training session on Wod.Wiki.' },
  '/ai-first': { title: 'AI-First Workout Authoring', desc: 'Author structured workouts with AI assistance on Wod.Wiki.' },
  '/feeds': { title: 'Feeds', desc: 'Discover and subscribe to published workout catalogs on Wod.Wiki.' },
  '/notebooks': { title: 'Notebooks', desc: 'Organize and browse your workout notebooks on Wod.Wiki.' },
  '/subscribe': { title: 'Subscribe to a catalog', desc: 'Review a published workout catalog before importing or subscribing.' },
  '/pages': { title: 'Pages', desc: 'Browse your note-built pages and coaching views on Wod.Wiki.' },
  '/tags': { title: 'Tags', desc: 'Explore workout tags and tag categories on Wod.Wiki.' },
  '/sessions': { title: 'Sessions', desc: 'Review completed workout sessions and results on Wod.Wiki.' },
  '/load': { title: 'Load Archive', desc: 'Import a Wod.Wiki .zip archive into your local workspace.' },
  '/load/journal': { title: 'Load Journal Archive', desc: 'Import a journal .zip archive into Wod.Wiki.' },
  '/efforts': { title: 'Efforts', desc: 'Browse and manage movement and effort definitions on Wod.Wiki.' },
  '/equipment': { title: 'Equipment', desc: 'Browse and manage gym equipment on Wod.Wiki.' },
  '/dashboards': { title: 'Dashboards', desc: 'Query and visualize your training data with WQL dashboards on Wod.Wiki.' },
  '/settings': { title: 'Settings', desc: 'Configure appearance, profile, storage, sync, and system preferences on Wod.Wiki.' },
  '/settings/appearance': { title: 'Appearance Settings', desc: 'Customize theme and appearance preferences on Wod.Wiki.' },
  '/settings/profile': { title: 'Profile Settings', desc: 'Manage your athlete profile and units on Wod.Wiki.' },
  '/settings/storage': { title: 'Storage Settings', desc: 'Manage local storage, backups, and archives on Wod.Wiki.' },
  '/settings/sync': { title: 'Sync Settings', desc: 'Configure notebook and feed synchronization on Wod.Wiki.' },
  '/settings/system': { title: 'System Settings', desc: 'Inspect and configure system settings on Wod.Wiki.' },
  '/settings/queries': { title: 'Query Settings', desc: 'Manage saved WQL queries on Wod.Wiki.' },
  '/settings/tags': { title: 'Tag Settings', desc: 'Manage tag categories and defaults on Wod.Wiki.' },
  '/settings/sound-profiles': { title: 'Sound Profiles', desc: 'Configure timer sound profiles on Wod.Wiki.' },
}

/** Finite, parameter-less non-root ROUTE_PATTERNS entries (#1119). */
export function collectFiniteAppRouteShells(): StaticShellRoute[] {
  const routes = new Set<string>()
  for (const pattern of Object.values(ROUTE_PATTERNS) as string[]) {
    if (pattern === '/' || pattern.includes(':') || pattern.includes('*')) continue
    routes.add(pattern)
  }
  return [...routes].sort().map((route) => {
    const meta = FINITE_ROUTE_META[route]
    const fallbackTitle = route.split('/').filter(Boolean).map((s) => s.charAt(0).toUpperCase() + s.slice(1)).join(' ')
    return {
      route,
      title: meta?.title ?? fallbackTitle,
      desc: meta?.desc ?? DEFAULT_ROUTE_DESC,
    }
  })
}

/** Collect { route, title, desc } for every finite public content route. */
export function collectRoutes(): StaticShellRoute[] {
  const byRoute = new Map<string, StaticShellRoute>()
  for (const entry of collectFiniteAppRouteShells()) {
    byRoute.set(entry.route, entry)
  }

  // Canvas/guide pages: frontmatter `route:` + `template: canvas` (the whole
  // `canvas` chunk is the markdown/canvas corpus).
  for (const { content } of readChunkRows('canvas.*.json')) {
    const { meta, body } = parseFrontmatter(content)
    if (String(meta['template']) !== 'canvas' || !meta['route']) continue
    const route = meta['route'].startsWith('/') ? meta['route'] : `/${meta['route']}`
    const title = firstTitle(body) ?? 'Wod.Wiki guide'
    const desc = firstDescription(body) ?? DEFAULT_ROUTE_DESC
    if (!byRoute.has(route)) byRoute.set(route, { route, title, desc })
  }

  return [...byRoute.values()]
}

function main(): void {
  if (!existsSync(join(DIST, 'index.html'))) {
    console.warn('[static-shells] playground/dist/index.html missing — did vite build run first? Skipping.')
    return
  }
  const template = readFileSync(join(DIST, 'index.html'), 'utf8')
  const routes = collectRoutes()
  let written = 0
  for (const { route, title, desc } of routes) {
    if (route === '/' || route === '') continue
    const rel = route.replace(/^\/+/, '')
    const file = join(DIST, rel, 'index.html')
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, buildShell(template, title, desc, route))
    written++
  }
  console.log(`[static-shells] wrote ${written} route shells (template source: playground/dist/index.html)`)
}

if (import.meta.main) {
  main()
}
