/**
 * routeWqlShortcuts — user-saved full-query shortcuts per library route
 * (the library group links, managed in the surface's own query settings).
 *
 * A shortcut is { id, label, icon, wql } plus one optional behaviour field:
 *   - plain  — navigating applies its FULL WQL to the route (URL `?q=`,
 *              history entry, drawer closes); grouping (`by {}`) is simply
 *              part of the saved query;
 *   - to     — a route action (the Feeds link): navigates to the target
 *              route, no query semantics.
 * The reserved ids are the built-in links (`all` landing, `feeds` route
 * action); until a route's list is first stored, the built-ins stand.
 * Matching compares whole queries semantically and ORDER-INSENSITIVELY:
 * the WHERE filter items and GROUP BY dimensions may be permuted and still
 * match (the serializer's canonical form over a sorted AST), while
 * negation, windows and pipes remain part of the query's identity — so a
 * base All link never matches a custom filter and an unmatched query is
 * Custom. Storage mirrors routeWqlConfig: one key per route id — browser
 * localStorage locally, a namespaced meta row on the server in api mode.
 * Writes verify persistence before reporting success: local mode re-reads
 * the shared backend (quota/private-mode failures are swallowed there), api
 * mode awaits the server row (a failed request must not claim saved).
 * Reactive: useRouteShortcuts re-reads on any successful write (panel/
 * Settings update live, no reload).
 */
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import type { Tag as TagRecord, TagTypeRecord } from '@bitcobblers/wod-wiki-core'
import {
  Activity,
  Bookmark,
  Calendar,
  ClipboardList,
  Clock,
  Dumbbell,
  Flame,
  Folder,
  FlaskConical,
  Heart,
  Library,
  Rss,
  Star,
  Tag,
  Plus,
  Wrench,
  type LucideIcon,
} from 'lucide-react'
import { isFindQuery, parseQuery, serialize, type AnyParsedQuery } from '@bitcobblers/wod-wiki-engine'
import { migrateLegacyStoredWql } from './routeWqlConfig'
import { LAYOUT_MODES, type LayoutMode } from './viewSettingsStorage'
import { LocalStore } from '@/services/storage/LocalStore'
import { remotePrefsMode, metaPrefBackend, metaSetPref } from '@/services/storage/metaStore'
import { storageService } from '@/services/storage'
import { DEFAULT_TAG_TYPES } from '@/services/storage/StorageService'

export interface WqlShortcut {
  id: string
  label: string
  /** One of SHORTCUT_ICONS keys — a finite vocabulary, validated on read. */
  icon: string
  /** Plain shortcut: full WQL; '' = the route landing (no `?q=`). */
  wql: string
  /** Route action: navigate to this path instead of applying a query. */
  to?: string
  /** Optional target stream layout bound to this saved view. */
  layout?: LayoutMode
}

const LEGACY_SHORTCUT_LAYOUTS: Record<string, LayoutMode> = {
  table: 'rows',
  stream: 'cards',
}

/** Validate/normalize a persisted or URL layout token. Unknown values return undefined. */
export function normalizeShortcutLayout(raw: unknown): LayoutMode | undefined {
  if (typeof raw !== 'string') return undefined
  const key = raw.trim().toLowerCase()
  if ((LAYOUT_MODES as readonly string[]).includes(key)) return key as LayoutMode
  return LEGACY_SHORTCUT_LAYOUTS[key]
}

/** Built-in landing link id — overridden in storage once customized. */
export const ALL_SHORTCUT_ID = 'all'

export const SHORTCUT_ICONS: Record<string, LucideIcon> = {
  bookmark: Bookmark,
  calendar: Calendar,
  'clipboard-list': ClipboardList,
  clock: Clock,
  dumbbell: Dumbbell,
  flame: Flame,
  folder: Folder,
  'flask-conical': FlaskConical,
  heart: Heart,
  library: Library,
  plus: Plus,
  rss: Rss,
  star: Star,
  tag: Tag,
  activity: Activity,
  wrench: Wrench,
}

export const ROUTE_SHORTCUTS_STORAGE_PREFIX = 'wodwiki.routeWqlShortcuts.v1'

// api mode: reads come from the hydrated server rows; LocalStore writes are
// bypassed (they swallow errors) — flushes go through metaSetPref instead.
const routeShortcutsStore = new LocalStore(ROUTE_SHORTCUTS_STORAGE_PREFIX, remotePrefsMode ? metaPrefBackend : undefined)

/** The built-in landing link (nav-tree label/icon vocabulary). */
export function defaultLandingShortcut(label: string, icon: string): WqlShortcut {
  return { id: ALL_SHORTCUT_ID, label, icon, wql: '' }
}

// ── Built-in library-group links ────────────────────────────────────────────
// ponytail: labels/icons duplicate the nav tree's zone vocabulary — five
// stable strings; if the tree's landing labels ever change, update here too
// (upgrade path: lift the labels into streamProfile and read them).

const LANDING_LABELS: Record<string, string> = {
  '/journal': 'My Notes',
  '/notebooks': 'All notebooks',
  '/notes': 'All notes',
  '/feeds': 'All feeds',
  '/pages': 'My Pages',
  '/playgrounds': 'All playgrounds',
  '/efforts': 'All Efforts',
  '/equipment': 'All Equipment',
  '/sessions': 'All Sessions',
  '/tags': 'All Tags',
}

const LANDING_ICONS: Record<string, string> = {
  '/journal': 'calendar',
  '/notebooks': 'library',
  '/notes': 'rss',
  '/feeds': 'rss',
  '/pages': 'clipboard-list',
  '/playgrounds': 'flask-conical',
  '/efforts': 'flame',
  '/equipment': 'dumbbell',
  '/sessions': 'clipboard-list',
  '/tags': 'tag',
}

const DEFAULT_TAG_TYPES_WQL = `:tag{type:${DEFAULT_TAG_TYPES.map(t => t.name).join(',')}}`

/** The built-in links for a route: the landing link plus route-specific presets. */
export function builtinShortcuts(routeId: string): WqlShortcut[] {
  const id = normalizeRouteId(routeId)
  if (id === '/notebooks') {
    return [
      defaultLandingShortcut('All notebooks', 'library'),
      { id: 'personal', label: 'Personal', icon: 'folder', wql: ':notebook{owner:user,published:false}' },
      { id: 'published', label: 'Published', icon: 'star', wql: ':notebook{owner:user,published:true}' },
      { id: 'subscribed', label: 'Subscribed', icon: 'bookmark', wql: ':notebook{subscribed:true}' },
    ]
  }
  if (id === '/journal') {
    return [
      defaultLandingShortcut('My Notes', 'calendar'),
      { id: 'all-notes', label: 'All Notes', icon: 'library', wql: ':note{}' },
      { id: 'playgrounds', label: 'Playgrounds', icon: 'flask-conical', wql: ':playground{}' },
      { id: 'completed', label: 'Completed', icon: 'activity', wql: ':note{has:session}' },
      { id: 'subscribed', label: 'Subscribed', icon: 'rss', wql: ':note{subscribed:true}' },
    ]
  }
  if (id === '/pages') {
    return [
      defaultLandingShortcut('My Pages', 'clipboard-list'),
      { id: 'guides', label: 'Guides', icon: 'bookmark', wql: ':note{source:guides}' },
      { id: 'notebooks', label: 'Notebooks', icon: 'library', wql: ':page{type:notebook}' },
    ]
  }
  if (id === '/efforts') {
    return [
      defaultLandingShortcut('All Efforts', 'flame'),
      { id: 'my-efforts', label: 'My Efforts', icon: 'activity', wql: ':effort{has:session}' },
      { id: 'by-tags', label: 'By Tags', icon: 'tag', wql: ':effort{} by {tag}' },
      { id: 'by-equipment', label: 'By Equipment', icon: 'dumbbell', wql: ':effort{} by {equipment}' },
    ]
  }
  if (id === '/equipment') {
    return [
      defaultLandingShortcut('All Equipment', 'dumbbell'),
      { id: 'my-equipment', label: 'My Equipment', icon: 'activity', wql: ':equipment{has:session}' },
      { id: 'by-tags', label: 'By Tags', icon: 'tag', wql: ':equipment{} by {tag}' },
      { id: 'by-equipment', label: 'By Equipment', icon: 'dumbbell', wql: ':equipment{} by {equipment}' },
    ]
  }
  if (id === '/tags') {
    return [
      defaultLandingShortcut('All Tags', 'tag'),
      { id: 'defaults', label: 'Defaults', icon: 'star', wql: DEFAULT_TAG_TYPES_WQL },
    ]
  }
  if (id === '/sessions') {
    return [
      defaultLandingShortcut('All Sessions', 'clipboard-list'),
      { id: 'recent-1d', label: 'Recent (last 1d)', icon: 'clock', wql: ':session{} last 1d' },
      { id: 'recent-7d', label: 'Last 7 days', icon: 'calendar', wql: ':session{} last 7d' },
    ]
  }
  return [defaultLandingShortcut(LANDING_LABELS[id] ?? 'Landing link', LANDING_ICONS[id] ?? 'bookmark')]
}

const DEFAULT_TAG_TYPE_NAMES = new Set(DEFAULT_TAG_TYPES.map((t) => t.name.toLowerCase()))

export function tagTypeShortcuts(types: readonly TagTypeRecord[]): WqlShortcut[] {
  return types.map(type => ({
    id: `tag-type-${type.name}`,
    label: type.label,
    icon: 'tag',
    wql: `:tag{type:${type.name}}`,
  }))
}

/**
 * Derive `/tags` sidebar saved views from registered tag types and actual tag
 * metadata (WW-253):
 * - When `tags` is provided, omit unused built-in defaults (e.g. `Category`
 *   when 0 tags have `type: 'category'`) so sidebar views never default to
 *   dead 0-of-N filters.
 * - Prepend `General` (`:tag{type:general}`) when untyped/`general` tags exist.
 * - Always keep user-created (non-default) tag types even before tags are added.
 */
export function buildTagTypeShortcuts(
  types: readonly TagTypeRecord[],
  tags?: readonly Pick<TagRecord, 'type'>[],
): WqlShortcut[] {
  if (!tags) return tagTypeShortcuts(types)

  const presentTypes = new Set<string>()
  for (const tag of tags) {
    const effective = typeof tag.type === 'string' && tag.type.trim()
      ? tag.type.trim().toLowerCase()
      : 'general'
    presentTypes.add(effective)
  }

  const shortcuts: WqlShortcut[] = []
  const hasRegisteredGeneral = types.some((t) => t.name.trim().toLowerCase() === 'general')
  if (presentTypes.has('general') && !hasRegisteredGeneral) {
    shortcuts.push({
      id: 'tag-type-general',
      label: 'General',
      icon: 'tag',
      wql: ':tag{type:general}',
    })
  }

  for (const type of types) {
    const normalized = type.name.trim().toLowerCase()
    if (!presentTypes.has(normalized) && DEFAULT_TAG_TYPE_NAMES.has(normalized)) continue
    shortcuts.push({
      id: `tag-type-${type.name}`,
      label: type.label,
      icon: 'tag',
      wql: `:tag{type:${type.name}}`,
    })
  }

  return shortcuts
}

/** Built-ins plus the registered tag-type filters on the Tags route. Stored
 *  shortcut lists remain authoritative, matching every other library route. */
export function useBuiltinRouteShortcuts(routeId: string): WqlShortcut[] {
  const staticShortcuts = useMemo(() => builtinShortcuts(routeId), [routeId])
  const [tagTypes, setTagTypes] = useState<TagTypeRecord[]>([])
  const [tags, setTags] = useState<TagRecord[] | undefined>(undefined)

  useEffect(() => {
    if (normalizeRouteId(routeId) !== '/tags') return
    let current = true
    void Promise.all([
      storageService.getAllTagTypes(),
      storageService.getAllTags().catch(() => undefined),
    ])
      .then(([types, loadedTags]) => {
        if (!current) return
        setTagTypes(types)
        setTags(loadedTags)
      })
      .catch(() => {
        if (!current) return
        setTagTypes([])
        setTags(undefined)
      })
    return () => {
      current = false
    }
  }, [routeId])

  return useMemo(
    () => normalizeRouteId(routeId) === '/tags'
      ? [...staticShortcuts, ...buildTagTypeShortcuts(tagTypes, tags)]
      : staticShortcuts,
    [routeId, staticShortcuts, tagTypes, tags],
  )
}

function normalizeRouteId(routeId: string): string {
  return routeId.startsWith('/') ? routeId : `/${routeId}`
}

/** Storage keys that moved in the ticket-09 route scheme — saved shortcut
 * lists resolve under the canonical route id (new key wins when both
 * exist), mirroring routeWqlConfig's LEGACY_STORAGE_ALIASES. */
const LEGACY_SHORTCUT_ROUTE_ALIASES: Record<string, string> = {
  '/notebooks': '/catalogs',
  '/notes': '/feeds',
}

/** Internal storage-id overrides. The feed-source list keeps the public
 *  `/feeds` URL but stores under a versioned key: shortcut lists saved
 *  under the retired notes-list `/feeds` surface migrate to `/notes` and
 *  must never leak into the new feed defaults (mirrors routeWqlConfig's
 *  STORAGE_ID_OVERRIDES). */
const STORAGE_ID_OVERRIDES: Record<string, string> = {
  '/feeds': '/feeds@2',
}

/** Map a public route to its shortcut storage id (versioned overrides applied). */
function storageRouteId(routeId: string): string {
  const id = normalizeRouteId(routeId)
  return STORAGE_ID_OVERRIDES[id] ?? id
}

/** Shape-level sanitize: non-object rows and unknown shapes (bad label/icon,
 *  duplicate ids, a non-path or protocol-relative `to` — `//host` would
 *  navigate off-site) are dropped, never turned into rows. WQL text is
 *  validated at the editor; an unparseable stored query degrades exactly
 *  like an unparseable URL `q` (the view falls back to the default), so it
 *  is not re-validated here. */
function sanitizeShortcuts(value: unknown): WqlShortcut[] {
  if (!Array.isArray(value)) return []
  const out: WqlShortcut[] = []
  const seen = new Set<string>()
  for (const raw of value) {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) continue
    const s = raw as Record<string, unknown>
    if (typeof s.id !== 'string' || !s.id.trim() || seen.has(s.id)) continue
    if (typeof s.label !== 'string' || !s.label.trim()) continue
    if (typeof s.icon !== 'string' || !SHORTCUT_ICONS[s.icon]) continue
    if (typeof s.wql !== 'string') continue
    if (s.to !== undefined && (typeof s.to !== 'string' || !/^\/(?!\/)/.test(s.to))) continue
    seen.add(s.id.trim())
    const layout = normalizeShortcutLayout(s.layout)
    out.push({
      id: s.id.trim(),
      label: s.label.trim(),
      icon: s.icon,
      // Retired-grammar shortcuts migrate on read — the stored text keeps
      // the user's scope instead of failing to parse.
      wql: migrateLegacyStoredWql(s.wql.trim()),
      ...(typeof s.to === 'string' ? { to: s.to } : {}),
      ...(layout ? { layout } : {}),
    })
  }
  return out
}

export function readRouteShortcuts(routeId: string, store: LocalStore = routeShortcutsStore): WqlShortcut[] {
  const id = storageRouteId(routeId)
  return sanitizeShortcuts(store.get(id, { alias: LEGACY_SHORTCUT_ROUTE_ALIASES[id] }))
}

/**
 * The route's live link list: the stored list once anything was stored,
 * the built-ins before that. The landing link is permanent — a stored
 * list without it (legacy rows written before it was protected) gets the
 * built-in landing re-added at the front, so no consumer (panel rows,
 * dialog upsert, Settings) can ever drop the default All link.
 */
export function resolveRouteShortcuts(
  routeId: string,
  store: LocalStore = routeShortcutsStore,
  builtins: WqlShortcut[] = builtinShortcuts(routeId),
): WqlShortcut[] {
  const id = storageRouteId(routeId)
  const legacyId = LEGACY_SHORTCUT_ROUTE_ALIASES[id]
  if (store.getRaw(id) != null || (legacyId != null && store.getRaw(legacyId) != null)) {
    const stored = readRouteShortcuts(routeId, store)
    if (stored.some(s => s.id === ALL_SHORTCUT_ID)) return stored
    return [builtins[0]!, ...stored]
  }
  return builtins
}

/**
 * Persist one route's shortcut list. Resolves false WITHOUT notifying when
 * persistence dropped the write (quota / private mode locally, failed
 * server request in api mode — resolved only after the row is stored) —
 * callers must treat false as not-saved, never claim success.
 */
export async function writeRouteShortcuts(
  routeId: string,
  shortcuts: readonly WqlShortcut[],
  store: LocalStore = routeShortcutsStore,
): Promise<boolean> {
  const id = storageRouteId(routeId)
  const clean = sanitizeShortcuts(shortcuts)
  if (remotePrefsMode) {
    try {
      await metaSetPref(store.qualify(id), JSON.stringify(clean))
    } catch (err) {
      console.error('[routeWqlShortcuts] server write failed:', err)
      return false
    }
    notifyRouteShortcuts()
    return true
  }
  store.set(id, clean)
  if (store.getRaw(id) !== JSON.stringify(clean)) return false
  notifyRouteShortcuts()
  return true
}

/** Discard the stored list — the built-in links stand again. Api mode
 *  throws on a failed server delete (no silent local-only reset); local
 *  mode keeps the browser-backend semantics. */
export async function resetRouteShortcuts(routeId: string, store: LocalStore = routeShortcutsStore): Promise<void> {
  const id = storageRouteId(routeId)
  const legacyId = LEGACY_SHORTCUT_ROUTE_ALIASES[id]
  if (remotePrefsMode) {
    await metaSetPref(store.qualify(id), null)
    if (legacyId) await metaSetPref(store.qualify(legacyId), null)
  } else {
    store.remove(id, legacyId)
  }
  notifyRouteShortcuts()
}

// ── Reactivity — version-counter store for useSyncExternalStore ─────────────

let shortcutsVersion = 0
const listeners = new Set<() => void>()

export function subscribeRouteShortcuts(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function routeShortcutsVersion(): number {
  return shortcutsVersion
}

function notifyRouteShortcuts(): void {
  shortcutsVersion++
  for (const listener of listeners) listener()
}

/** Live shortcut list for a route — re-reads after any successful write. */
export function useRouteShortcuts(routeId: string, store: LocalStore = routeShortcutsStore): WqlShortcut[] {
  useSyncExternalStore(subscribeRouteShortcuts, routeShortcutsVersion)
  const builtins = useBuiltinRouteShortcuts(routeId)
  return resolveRouteShortcuts(routeId, store, builtins)
}

// ── Matching ────────────────────────────────────────────────────────────────

export interface ShortcutMatchContext {
  /** Current pathname (route actions match by path prefix). */
  pathname: string
  /** Explicit routed query ('' on a landing — only the landing link matches). */
  query: string
  /** Effective active layout on the surface (URL override or persisted/default). */
  layout?: LayoutMode
  /** True when `?layout=` is explicitly set in the URL. */
  hasExplicitUrlLayout?: boolean
}

type ShortcutMatchKind = 'exact' | 'layout-dirty' | 'none'

/** Order-insensitive WHERE + GROUP BY while negation, windows and pipes
 *  keep their identity: sort the find AST's filter items (and each
 *  occurrence's values) and the group dimensions, then emit the serializer's
 *  canonical form. Non-find queries serialize as authored. */
function canonicalForm(parsed: AnyParsedQuery): string {
  if (!isFindQuery(parsed)) return serialize(parsed)
  return serialize({
    ...parsed,
    filters: (parsed.filters ?? [])
      .map(f => ({ ...f, values: [...(f.values ?? [])].sort((a, b) => a.value.localeCompare(b.value)) }))
      .sort((a, b) => a.key.localeCompare(b.key) || Number(a.negate) - Number(b.negate)
        || a.values.map(v => v.value).join('|').localeCompare(b.values.map(v => v.value).join('|'))),
    groupBy: [...(parsed.groupBy ?? [])].sort((a, b) => a.localeCompare(b)),
  })
}

/**
 * 3-state shortcut match:
 *   - `'exact'`: query matches AND layout matches (or unbound with no explicit URL `?layout=`).
 *   - `'layout-dirty'`: query matches, but active layout differs from `s.layout`
 *     (or an unbound shortcut has an explicit `?layout=` URL override) — keeps
 *     the saved view active while surfacing a 1-click "Save layout" update.
 *   - `'none'`: query (or route action pathname) does not match.
 */
export function matchShortcut(s: WqlShortcut, ctx: ShortcutMatchContext): ShortcutMatchKind {
  if (s.to) {
    return ctx.pathname === s.to || ctx.pathname.startsWith(`${s.to}/`) ? 'exact' : 'none'
  }
  if (!shortcutMatchesQuery(s.wql, ctx.query)) return 'none'
  if (s.layout) {
    return ctx.layout && ctx.layout !== s.layout ? 'layout-dirty' : 'exact'
  }
  if (ctx.hasExplicitUrlLayout && ctx.layout) {
    return 'layout-dirty'
  }
  return 'exact'
}

/**
 * Full-query shortcut match (boolean convenience over `matchShortcut`).
 * Returns true for both `'exact'` and `'layout-dirty'` matches.
 */
export function shortcutMatches(s: WqlShortcut, ctx: ShortcutMatchContext): boolean {
  return matchShortcut(s, ctx) !== 'none'
}

/**
 * Plain full-query equality helper (also the plain branch of
 * shortcutMatches): raw equality, then order-insensitive semantic equality
 * for parseable queries.
 */
export function shortcutMatchesQuery(wql: string, query: string): boolean {
  if (!wql.trim()) return query.trim() === ''
  if (query.trim() === '') return false
  if (query === wql) return true
  const pa = parseQuery(query)
  const pb = parseQuery(wql)
  return !pa.error && !pb.error && canonicalForm(pa) === canonicalForm(pb)
}
