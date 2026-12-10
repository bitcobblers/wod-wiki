/**
 * noteContextLinks — shared source-aware contextual links for note views.
 *
 * One place for per-view contextual L2 interlinking:
 *   - noteOwnership  — the note's source family → L1 zone id, owning-list "Up"
 *     link, and the sourceNote stamps journal copies carry in `sourceId`.
 *   - provenanceLink — resolve a stamped sourceId to a routable link.
 *   - container membership (Collections → `/notebook/:slug`, Pages → `/page/:slug`
 *     or `/day/:date`, 1-part links de-duplicated against Up/Source).
 *   - facet navigation (Tags → `/t/:type/:tag`, Efforts → `/effort/:slug`,
 *     Equipment → `/equipment/:slug`, all as 2-part rows whose secondary filter
 *     button opens `/notes?q=:note{...}`).
 *   - live outbound facet sync via `useLiveNoteFacets` (mutations stay out of L2).
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { History, RefreshCw, WifiOff } from 'lucide-react'
import { Button } from '@bitcobblers/wod-wiki-ui/primitives'
import {
  BUILTIN_NOTEBOOKS,
  isHiddenSystemNotebook,
  isNotebookLanding,
  notebookSlugFromId,
  orderPlacements,
  type NotebookLink,
  type NoteProvenance,
  type NoteRevision,
  type Page,
  type PageNote,
  type ScheduleItem,
  type Tag,
} from '@bitcobblers/wod-wiki-core'
import type { SeedStatementSummary } from '@bitcobblers/wod-wiki-engine'
import { WQL_TYPED_TAG_KEYS } from '@bitcobblers/wod-wiki-wql'
import { storage, storageService } from '@/services/storage'
import { subscribeNotebooks } from '@/services/NotebookService'
import { TEST_IDS } from '@/lib/testIds'
import { journalSchedule, subscribeSchedule } from '../../services/journalSchedule'
import type { BlockEffort, BlockEquipment, BlockIndexRow, Note } from '@/types/storage'
import type { HistoryRecord } from '@/types/history'
import { parseNoteId, noteRefToPath } from '@/lib/noteIdentity'
import { useOptionalEffortRegistry } from '../../contexts/EffortRegistryContext'
import { useOptionalEquipmentRegistry } from '../../contexts/EquipmentRegistryContext'
import { useNav } from '../../nav/NavContext'
import type { EntityPeekTarget } from '../../nav/navTypes'
import type { MenuSpec } from '../../nav/menuModel'
import {
  notebookPath,
  effortPath,
  effortsPath,
  equipmentPath,
  dayPath,
  notePath,
  pagePath,
  playgroundsPath,
  ROUTE_PATTERNS,
  notebookItemPath,
  tagPath,
} from '../../lib/routes'
import { playgroundRouteName } from '../../lib/entryMapper'
import { formatDateKey } from '../../services/dateUtils'
import {
  hydrateNotebookTitlesFromNotes,
  resolveNotebookDisplayTitle,
} from '@/lib/notebookTitleStore'
import {
  subscribeReferenceCatalogChanged,
  useLiveNoteFacets,
  type LiveNoteFacets,
} from './useLiveNoteFacets'

const TYPED_WQL_KEYS = new Set<string>(WQL_TYPED_TAG_KEYS)
const INTERNAL_NOTEBOOKS = new Set(['journal', 'playground', 'defaults', 'custom', 'guides', 'efforts', 'equipment', 'dashboards'])

/**
 * Routable path for a STORED note id. Composite ids keep their family route
 * (cat/name → /notebook/…, effort/<slug> → /effort/…, journal/<date> → /day/…);
 * bare ids (UUIDs — journal copies, V8 playground notes) have no family
 * route and open in the canonical editor /note/:id, never the `/` fallback.
 */
export function noteLinkPath(noteId: string): string {
  const ref = parseNoteId(noteId)
  if (ref.kind === 'workout' && !ref.category) return notePath(noteId)
  return noteRefToPath(ref)
}

function formatWqlValue(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return '""'
  if (/^[a-zA-Z0-9_.-]+$/.test(trimmed)) return trimmed
  return `"${trimmed.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
}

/** Canonical `/notes?q=:note{<key>:<value>}` filter URL for 2-part facet links. */
export function notesFacetFilterPath(key: string, value: string): string {
  const wql = `:note{${key}:${formatWqlValue(value)}}`
  return `${ROUTE_PATTERNS.notes}?q=${encodeURIComponent(wql)}`
}

/** Canonical EntityPeekTarget re-exported from navTypes (NotePeekTarget kept as alias). */
export type { EntityPeekTarget } from '../../nav/navTypes'
export type NotePeekTarget = EntityPeekTarget

export interface ContextNoteLink {
  id: string
  title: string
  to?: string
  onSelect?: () => void
  badge?: string
  filterTo?: string
  filterLabel?: string
}

export interface NoteContextData {
  /** Notebooks/collections this note belongs to (1-part → `/notebook/:slug`). */
  collections?: ContextNoteLink[]
  /** Scheduled journal dates for this note (1-part → `/day/:date`). */
  schedules?: ContextNoteLink[]
  /** Named pages this note is placed on (1-part → `/page/:slug`). */
  pages?: ContextNoteLink[]
  /** Non-effort/non-equipment tags on this note (2-part → `/t/:type/:tag` | `/notes?q=...`). */
  tags?: ContextNoteLink[]
  /** Efforts referenced by this note (2-part → `/effort/:slug` | `/notes?q=:note{effort:...}`). */
  efforts: ContextNoteLink[]
  /** Equipment referenced by this note (2-part → `/equipment/:slug` | `/notes?q=:note{equipment:...}`). */
  equipment?: ContextNoteLink[]
  /** Unrecognized labels in live content (click → Peek/Define | filter → `/notes?q=:note{text:...}`). */
  unrecognized?: ContextNoteLink[]
  /** Other notes sharing a workout-block content id (or using an effort/equipment). */
  related: ContextNoteLink[]
  /** Optional total count of related notes prior to slicing (drives `View all N in Notes →`). */
  relatedTotal?: number
  /** Optional `/notes?q=...` destination for `View all N in Notes →`. */
  relatedViewAllTo?: string
  /** Notes whose sourceNote stamp (`sourceId`) points at this note. */
  backlinks: ContextNoteLink[]
  /** Pinned `note_revisions` snapshots for version continuity. */
  revisions?: ContextNoteLink[]
}

/** Relationship-free context — pages whose L3 Connections are Up/calendar/recent only. */
export const EMPTY_NOTE_CONTEXT: NoteContextData = {
  collections: [],
  schedules: [],
  pages: [],
  tags: [],
  efforts: [],
  equipment: [],
  unrecognized: [],
  related: [],
  backlinks: [],
}

/** Cap related / Used in rows in L3 Connections before showing `View all N in Notes →`. */
export const MAX_RELATED = 5

// ── Source-aware ownership ───────────────────────────────────────────────────

/** L1 zone ids that exist in the nav tree. */
export type NoteZone = 'journal' | 'notebooks' | 'pages' | 'feeds' | 'efforts' | 'equipment' | null

export interface NoteOwnership {
  /** L1 zone id to light on the canonical /note/:id route (guarded against the tree). */
  zone: NoteZone
  /** Owning-list link ("Up") derived from the note's source; null when unknown. */
  up: ContextNoteLink | null
  /** sourceNote stamps journal copies may carry for this note (paths or ids). */
  stamps: string[]
}

/**
 * Source-aware ownership for a loaded entry.
 * Resolves L1 zone, owning-list "Up" link, and provenance stamps
 * across journal, playground, notebook, and page entities.
 */
export function noteOwnership(
  entry: Pick<HistoryRecord, 'id' | 'type' | 'sourceId' | 'journalDate' | 'slug' | 'pageId' | 'notebookId'> & {
    notebookIds?: readonly string[]
  },
): NoteOwnership {
  const id = entry.id
  const isPlayground = entry.type === 'playground' || entry.sourceId === 'playground' || entry.notebookId === 'notebook/playground' || id.startsWith('playground/')
  const ref = parseNoteId(id)

  if (isPlayground || ref.kind === 'playground') {
    const name = playgroundRouteName({ id, slug: entry.slug })
    return {
      zone: 'journal',
      up: { id: 'playgrounds', title: 'Playgrounds', to: playgroundsPath() },
      stamps: [`/playground/${name}`],
    }
  }
  if (ref.kind === 'workout') {
    if (ref.category === 'effort') {
      return {
        zone: 'efforts',
        up: { id: 'efforts', title: 'Efforts', to: effortsPath() },
        stamps: [effortPath(ref.id)],
      }
    }
    if (ref.category === 'equipment') {
      return {
        zone: 'equipment',
        up: { id: 'equipment', title: 'Equipment', to: ROUTE_PATTERNS.equipment },
        stamps: [equipmentPath(ref.id)],
      }
    }
    if (ref.category === 'notebook') {
      if (ref.id && isHiddenSystemNotebook(ref.id)) {
        return { zone: null, up: null, stamps: [] }
      }
      return {
        zone: 'notebooks',
        up: ref.id ? { id: ref.id, title: resolveNotebookDisplayTitle(ref.id), to: notebookPath(ref.id) } : null,
        stamps: [],
      }
    }
    if (ref.category) {
      if (isHiddenSystemNotebook(ref.category)) {
        return { zone: null, up: null, stamps: [] }
      }
      return {
        zone: 'notebooks',
        up: { id: ref.category, title: resolveNotebookDisplayTitle(ref.category), to: notebookPath(ref.category) },
        stamps: [notebookItemPath(ref.category, ref.id)],
      }
    }
  }
  const candidateNotebookIds = [
    ...(entry.notebookId ? [entry.notebookId] : []),
    ...(entry.notebookIds ?? []),
  ]
  for (const nbId of candidateNotebookIds) {
    const slug = notebookSlugFromId(nbId)
    if (slug && slug !== 'journal' && slug !== 'playground' && !isHiddenSystemNotebook(slug)) {
      return {
        zone: 'notebooks',
        up: { id: slug, title: resolveNotebookDisplayTitle(slug), to: notebookPath(slug) },
        stamps: [notebookItemPath(slug, id)],
      }
    }
  }
  if (entry.type === 'journal' || entry.journalDate || ref.kind === 'journal') {
    const date = entry.journalDate ?? (ref.kind === 'journal' ? ref.id : undefined)
    return {
      zone: 'journal',
      up: date ? { id: date, title: 'Journal', to: dayPath(date) } : { id: 'journal', title: 'Journal', to: ROUTE_PATTERNS.journal },
      stamps: [id],
    }
  }
  if (entry.type === 'page') {
    const slug = entry.pageId ?? entry.slug
    return {
      zone: 'pages',
      up: slug
        ? { id: slug, title: `/page/${slug}`, to: pagePath(slug) }
        : { id: 'pages', title: 'Pages', to: ROUTE_PATTERNS.pages },
      stamps: [],
    }
  }
  return { zone: null, up: null, stamps: [] }
}

/**
 * Resolve a stamped `sourceId` to a provenance link: app paths link
 * directly (that's what journal-copy stamping writes); bare values are note
 * ids the caller resolves through the content provider. Stamps are
 * user-editable storage data — decoding is throw-safe on malformed input.
 */
export function provenanceLink(sourceId: string): ContextNoteLink | null {
  if (!sourceId.startsWith('/')) return null
  const to = sourceId.split('#')[0]
  const pathOnly = to.split('?')[0] ?? to
  const segs = pathOnly.replace(/\/+$/, '').split('/').filter(Boolean)
  const rawLabel = segs[segs.length - 1]
  let label = rawLabel
  if (label) {
    try {
      label = decodeURIComponent(label)
    } catch {
      // Malformed percent-encoding in a stored stamp — keep the raw segment.
    }
  }
  return { id: to, title: label || to, to }
}

/**
 * Resolve structured `NoteProvenance` into an L3 link preserving `sourceVersion`
 * and clean `noteLinkPath` routing.
 */
export function versionedProvenanceLink(
  provenance: NoteProvenance | undefined | null,
  sourceTitle?: string,
): ContextNoteLink | null {
  if (!provenance?.sourceNoteId) return null
  const basePath = noteLinkPath(provenance.sourceNoteId)
  const to =
    provenance.sourceVersion !== undefined
      ? `${basePath}${basePath.includes('?') ? '&' : '?'}v=${provenance.sourceVersion}`
      : basePath
  return {
    id: `provenance:${provenance.sourceNoteId}:${provenance.sourceVersion ?? 'latest'}`,
    title: sourceTitle || provenance.sourceNoteId,
    to,
    ...(provenance.sourceVersion !== undefined ? { badge: `v${provenance.sourceVersion}` } : {}),
  }
}

/**
 * Build L3 links for pinned `note_revisions` snapshots (newest first).
 */
export function revisionLinks(
  revisions: readonly NoteRevision[],
  currentRevision?: number,
  onSelectRevision?: (revision: NoteRevision) => void,
): ContextNoteLink[] {
  return [...revisions]
    .sort((a, b) => b.version - a.version)
    .map((rev) => ({
      id: `${rev.noteId}:v${rev.version}`,
      title: `${rev.title || 'Snapshot'} · v${rev.version}`,
      badge: currentRevision !== undefined && rev.version < currentRevision ? 'Pinned' : undefined,
      ...(onSelectRevision ? { onSelect: () => onSelectRevision(rev) } : {}),
    }))
}

// ── Index-derived link builders (pure) ───────────────────────────────────────

/** 1-part collection links (`/notebook/:slug`) for any notebook/collection a note belongs to. */
export function collectionLinks(
  note: Pick<Note, 'id' | 'notebookId' | 'notebookIds' | 'sourceId' | 'tags'> | undefined,
  fallbackNoteId?: string,
  extraLinks?: readonly Pick<NotebookLink, 'notebookId' | 'targetKind'>[],
  titlesBySlug?: ReadonlyMap<string, string>,
): ContextNoteLink[] {
  const slugs: string[] = []
  const pushSlug = (raw: string | undefined) => {
    const clean = raw?.trim()
    if (!clean || INTERNAL_NOTEBOOKS.has(clean.toLowerCase()) || isHiddenSystemNotebook(clean)) return
    if (!slugs.includes(clean)) slugs.push(clean)
  }

  if (note?.notebookIds?.length) {
    for (const nbId of note.notebookIds) {
      pushSlug(notebookSlugFromId(nbId))
    }
  }
  if (note?.notebookId) {
    pushSlug(notebookSlugFromId(note.notebookId))
  }
  if (extraLinks) {
    for (const link of extraLinks) {
      if (link.targetKind && link.targetKind !== 'note') continue
      pushSlug(notebookSlugFromId(link.notebookId))
    }
  }
  if (note?.tags) {
    for (const tag of note.tags) {
      if (tag.startsWith('notebook:') || tag.startsWith('notebook/')) {
        pushSlug(tag.slice('notebook:'.length))
      }
    }
  }
  const src = note?.sourceId
  if (src?.startsWith('/notebook/')) {
    const seg = src.slice('/notebook/'.length).split('/')[0]
    if (seg) {
      try {
        pushSlug(decodeURIComponent(seg))
      } catch {
        pushSlug(seg)
      }
    }
  } else if (src?.startsWith('notebook:')) {
    const seg = src.slice('notebook:'.length).split('/')[0]
    if (seg && seg !== '_root') pushSlug(seg)
  }

  const targetId = note?.id ?? fallbackNoteId
  if (targetId) {
    const ref = parseNoteId(targetId)
    if (ref.kind === 'workout' && ref.category && ref.category !== 'notebook') {
      pushSlug(ref.category)
    } else if (targetId.startsWith('notebook/')) {
      const seg = targetId.slice('notebook/'.length).split('/')[0]
      pushSlug(seg)
    }
  }

  return slugs.map(slug => ({
    id: slug,
    title: titlesBySlug?.get(slug) || slug,
    to: notebookPath(slug),
  }))
}

/** 1-part schedule links (`/day/:date`) for M:N scheduled occurrences of a note. */
export function scheduleLinks(items: readonly Pick<ScheduleItem, 'id' | 'date' | 'status'>[]): ContextNoteLink[] {
  const sorted = [...items].sort((a, b) => a.date.localeCompare(b.date))
  const out: ContextNoteLink[] = []
  const seen = new Set<string>()
  for (const item of sorted) {
    const date = item.date?.trim()
    if (!date) continue
    const to = dayPath(date)
    if (seen.has(to)) continue
    seen.add(to)
    out.push({
      id: item.id,
      title: date,
      to,
      ...(item.status && item.status !== 'planned' ? { badge: item.status } : {}),
    })
  }
  return out
}

/** 1-part page placement links (`/page/:slug` and canonical `/day/:date`) for a note. */
export function pagePlacementLinks(
  links: readonly PageNote[],
  pagesById: ReadonlyMap<string, Page>,
): ContextNoteLink[] {
  const ordered = orderPlacements([...links])
  const out: ContextNoteLink[] = []
  const seen = new Set<string>()
  for (const link of ordered) {
    const page = pagesById.get(link.pageId)
    if (!page) continue
    if (page.date) {
      const to = dayPath(page.date)
      if (seen.has(to)) continue
      seen.add(to)
      out.push({
        id: page.id,
        title: page.date,
        to,
      })
      continue
    }
    if (page.slug) {
      if (
        page.slug.startsWith('playground/') ||
        page.slug.startsWith('e/') ||
        page.slug.startsWith('effort/') ||
        page.slug.startsWith('equipment/')
      ) {
        continue
      }
      const to = pagePath(page.slug)
      if (seen.has(to)) continue
      seen.add(to)
      out.push({
        id: page.id,
        title: page.title || `/page/${page.slug}`,
        to,
      })
    }
  }
  return out
}

/** 2-part tag links (`/t/:type/:tag` + `/notes?q=...`) for non-effort/non-equipment tags. */
export function tagLinks(tags: readonly Pick<Tag, 'label' | 'type'>[]): ContextNoteLink[] {
  const out: ContextNoteLink[] = []
  const seen = new Set<string>()
  for (const tag of tags) {
    const label = tag.label.trim()
    if (!label || label.startsWith('notebook:') || label.startsWith('notebook/')) continue
    const rawType = (tag.type ?? '').trim()
    const lowerType = rawType.toLowerCase()
    if (lowerType === 'effort' || lowerType === 'equipment') continue
    const type = rawType || 'general'
    const key = `${type.toLowerCase()}:${label.toLowerCase()}`
    if (seen.has(key)) continue
    seen.add(key)
    const filterKey = TYPED_WQL_KEYS.has(lowerType) && lowerType !== 'effort' && lowerType !== 'equipment'
      ? lowerType
      : 'tags'
    out.push({
      id: `${type}:${label}`,
      title: `#${label}`,
      to: tagPath(type, label),
      filterTo: notesFacetFilterPath(filterKey, label),
      filterLabel: `Filter notes by #${label}`,
    })
  }
  return out
}

/** Efforts referenced by a note, from its block_efforts rows (de-duped, in order).
 *  Slugs absent from the catalog link to the efforts search (`?q=slug`) —
 *  a direct detail route would 404 for an uncataloged effort. */
export function effortLinks(
  rows: BlockEffort[],
  knownSlugs?: ReadonlySet<string>,
  labelsBySlug?: ReadonlyMap<string, string>,
): ContextNoteLink[] {
  const seen = new Set<string>()
  const out: ContextNoteLink[] = []
  for (const row of rows) {
    if (!row.effortSlug || seen.has(row.effortSlug)) continue
    seen.add(row.effortSlug)
    const isKnown = !knownSlugs || knownSlugs.has(row.effortSlug)
    const title = labelsBySlug?.get(row.effortSlug) || row.effortSlug
    out.push({
      id: row.effortSlug,
      title,
      to: isKnown ? effortPath(row.effortSlug) : `${effortsPath()}?q=${encodeURIComponent(row.effortSlug)}`,
      filterTo: notesFacetFilterPath('effort', row.effortSlug),
      filterLabel: `Filter notes by ${title}`,
    })
  }
  return out
}

/** 2-part equipment links (`/equipment/:slug` + `/notes?q=:note{equipment:<slug>}`). */
export function equipmentLinks(
  rows: readonly Pick<BlockEquipment, 'equipmentSlug'>[],
  knownSlugs?: ReadonlySet<string>,
  labelsBySlug?: ReadonlyMap<string, string>,
): ContextNoteLink[] {
  const seen = new Set<string>()
  const out: ContextNoteLink[] = []
  for (const row of rows) {
    if (!row.equipmentSlug || seen.has(row.equipmentSlug)) continue
    seen.add(row.equipmentSlug)
    const isKnown = !knownSlugs || knownSlugs.has(row.equipmentSlug)
    const title = labelsBySlug?.get(row.equipmentSlug) || row.equipmentSlug
    out.push({
      id: row.equipmentSlug,
      title,
      to: isKnown
        ? equipmentPath(row.equipmentSlug)
        : `${ROUTE_PATTERNS.equipment}?q=${encodeURIComponent(`:equipment{text:${formatWqlValue(row.equipmentSlug)}}`)}`,
      filterTo: notesFacetFilterPath('equipment', row.equipmentSlug),
      filterLabel: `Filter notes by ${title}`,
    })
  }
  return out
}

/** Other notes sharing any of this note's workout-block content ids — "same
 * block ideas". Reads the full row set (this note's rows + sibling rows
 * fetched by-content by the hook), de-dupes by noteId, caps the list. Only
 * `wod` rows count: a frontmatter row sharing a content id is not a workout. */
export function relatedBlockLinks(rows: BlockIndexRow[], noteId: string, cap = MAX_RELATED): ContextNoteLink[] {
  const own = new Set(
    rows.filter(r => r.noteId === noteId && r.dataType === 'wod' && r.blockContentId)
      .map(r => r.blockContentId as string),
  )
  if (own.size === 0) return []
  const byNote = new Map<string, ContextNoteLink>()
  for (const row of rows) {
    if (row.dataType !== 'wod') continue
    if (!row.blockContentId || !own.has(row.blockContentId) || row.noteId === noteId) continue
    if (byNote.has(row.noteId)) continue
    byNote.set(row.noteId, {
      id: row.noteId,
      title: row.noteTitle || row.noteId,
      to: noteLinkPath(row.noteId),
    })
    if (byNote.size >= cap) break
  }
  return [...byNote.values()]
}

/**
 * Journal copies stamped with one of these sourceNote stamps. Matches exact
 * stamps and their `#segment` variants (entryOpenHref appends block anchors).
 */
export function backlinkNotes(notes: Note[], stamps: string[], excludeNoteId?: string): ContextNoteLink[] {
  if (stamps.length === 0) return []
  const matched = notes.filter(n =>
    n.id !== excludeNoteId && !!n.sourceId &&
    stamps.some(s => n.sourceId === s || n.sourceId.startsWith(`${s}#`)),
  )
  matched.sort((a, b) => b.createdAt - a.createdAt)
  return matched.map(n => ({
    id: n.id,
    title: n.title || n.id,
    to: noteLinkPath(n.id),
  }))
}

/** Notes whose scripts use an effort, from block_efforts by-effort rows. */
export function effortUsageLinks(rows: BlockEffort[], excludeNoteId?: string, notes?: readonly Pick<Note, 'id' | 'title'>[]): ContextNoteLink[] {
  const titles = notes ? new Map(notes.map(n => [n.id, n.title])) : undefined
  const byNote = new Map<string, ContextNoteLink>()
  for (const row of rows) {
    if (row.noteId === excludeNoteId || byNote.has(row.noteId)) continue
    byNote.set(row.noteId, {
      id: row.noteId,
      title: titles?.get(row.noteId) || row.noteId,
      to: noteLinkPath(row.noteId),
    })
  }
  return [...byNote.values()]
}

function liveFacetsToLinks(live: LiveNoteFacets): Pick<NoteContextData, 'tags' | 'efforts' | 'equipment'> {
  return {
    tags: tagLinks(live.tags.map(t => ({ label: t.label, type: t.type }))),
    efforts: live.efforts.map(e => ({
      id: e.slug,
      title: e.label || e.slug,
      to: effortPath(e.slug),
      filterTo: notesFacetFilterPath('effort', e.slug),
      filterLabel: `Filter notes by ${e.label || e.slug}`,
    })),
    equipment: live.equipment.map(eq => ({
      id: eq.slug,
      title: eq.label || eq.slug,
      to: equipmentPath(eq.slug),
      filterTo: notesFacetFilterPath('equipment', eq.slug),
      filterLabel: `Filter notes by ${eq.label || eq.slug}`,
    })),
  }
}

// ── Data hook ────────────────────────────────────────────────────────────────

export interface UseNoteContextLinksOptions {
  noteId: string
  /** sourceNote stamps journal copies may carry for this note. */
  stamps: string[]
  /** When the page IS an effort, also resolve notes whose scripts use it. */
  effortSlug?: string
  /** Live editor content — drives real-time Tags, Efforts, Equipment & Unrecognized rows. */
  liveContent?: string
  /** Bump when note placements, revisions, or metadata change so container links re-query IDB. */
  revision?: string | number
}

/** Load contextual container & relationship links from IDB and merge live content facets. */
export function useNoteContextLinks({
  noteId,
  stamps,
  effortSlug,
  liveContent,
  revision,
}: UseNoteContextLinksOptions): NoteContextData {
  const stampKey = stamps.join('\n')
  const effortCtx = useOptionalEffortRegistry()
  const equipmentCtx = useOptionalEquipmentRegistry()
  const effortsReady = effortCtx ? effortCtx.isReady : true
  const equipmentReady = equipmentCtx ? equipmentCtx.isReady : true
  const effortRevision = effortCtx?.revision ?? 0
  const equipmentRevision = equipmentCtx?.revision ?? 0
  const liveFacets = useLiveNoteFacets(liveContent, {
    enabled: liveContent !== undefined,
  })
  const [catalogVersion, setCatalogVersion] = useState(0)
  useEffect(() => subscribeReferenceCatalogChanged(() => setCatalogVersion(v => v + 1)), [])
  useEffect(() => subscribeNotebooks(() => setCatalogVersion(v => v + 1)), [])
  useEffect(() => subscribeSchedule(() => setCatalogVersion(v => v + 1)), [])

  // Key results by route identity (not revision) so incremental edits update smoothly without flashing empty.
  const [result, setResult] = useState<{ key: string; data: NoteContextData }>({ key: '', data: EMPTY_NOTE_CONTEXT })
  const identityKey = `${noteId}\u0000${stampKey}\u0000${effortSlug ?? ''}`
  const stored = result.key === identityKey ? result.data : EMPTY_NOTE_CONTEXT

  useEffect(() => {
    if (!noteId) return
    let cancelled = false
    const stampList = stampKey ? stampKey.split('\n') : []
    Promise.all([
      storageService.getNote(noteId).catch(() => undefined),
      storageService.getNotePages(noteId).catch(() => [] as PageNote[]),
      journalSchedule.listForNote(noteId).catch(() => [] as ScheduleItem[]),
      storageService.getTagsForNote(noteId).catch(() => [] as Tag[]),
      Promise.all([
        storage.readonly('notebook_links').getAllFromIndex('by-note', noteId).catch(() => [] as NotebookLink[]),
        storage.readonly('notebook_links').getAllFromIndex('by-target', ['note', noteId]).catch(() => [] as NotebookLink[]),
      ]).then(([byNote, byTarget]) => {
        const seen = new Set<string>()
        const merged: NotebookLink[] = []
        for (const link of [...byNote, ...byTarget]) {
          const key = link.id || `${link.notebookId}:${link.targetId ?? link.noteId ?? ''}`
          if (seen.has(key)) continue
          seen.add(key)
          merged.push(link)
        }
        return merged
      }),
      storageService.getAllFromIndex('block_efforts', 'by-note', noteId) as Promise<BlockEffort[]>,
      (storageService.getAllFromIndex('block_equipment', 'by-note', noteId) as Promise<BlockEquipment[]>).catch(
        () => [] as BlockEquipment[],
      ),
      storageService.getAllFromIndex('block_index', 'by-note', noteId) as Promise<BlockIndexRow[]>,
      storageService.getAllNotes(),
      storageService.getAllEfforts(),
      storageService.getAllEquipment().catch(() => [] as Array<{ slug: string; label?: string }>),
      effortSlug
        ? (storageService.getAllFromIndex('block_efforts', 'by-effort', effortSlug) as Promise<BlockEffort[]>)
        : Promise.resolve([]),
    ])
      .then(async ([
        noteRecord,
        notePageLinks,
        noteScheduleItems,
        noteTags,
        noteNotebookLinks,
        effortRows,
        equipmentRows,
        blockRows,
        notes,
        allEfforts,
        allEquipment,
        usageRows,
      ]) => {
        if (cancelled) return null
        const resolvedPages = await Promise.all(
          notePageLinks.map(l => storageService.getPage(l.pageId).catch(() => undefined)),
        )
        if (cancelled) return null
        const pagesById = new Map<string, Page>()
        for (const p of resolvedPages) {
          if (p) pagesById.set(p.id, p)
        }

        const knownEffortSlugs = new Set(allEfforts.map(e => e.slug))
        const effortLabels = new Map<string, string>(
          allEfforts.map((e): [string, string] => [e.slug, e.label || e.slug]),
        )
        const knownEquipmentSlugs = new Set(allEquipment.map(eq => eq.slug))
        const equipmentLabels = new Map<string, string>(
          allEquipment.map((eq): [string, string] => [eq.slug, eq.label || eq.slug]),
        )

        // Merge effort-typed and equipment-typed note_tags into canonical Efforts / Equipment
        // so `/t/effort/*` and `/t/equipment/*` never leak and facets never duplicate.
        const mergedEffortRows: BlockEffort[] = [...effortRows]
        const mergedEquipmentRows: Pick<BlockEquipment, 'equipmentSlug'>[] = [...equipmentRows]
        for (const t of noteTags) {
          const tType = t.type?.trim().toLowerCase()
          const slug = t.label.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
          if (!slug) continue
          if (tType === 'effort') {
            mergedEffortRows.push({ id: `tag:${slug}`, noteId, blockId: '', effortSlug: slug, createdAt: 0 })
          } else if (tType === 'equipment') {
            mergedEquipmentRows.push({ equipmentSlug: slug })
          }
        }

        const ownContentIds = [...new Set(
          blockRows.filter(r => r.dataType === 'wod' && r.blockContentId).map(r => r.blockContentId as string),
        )]
        const siblingRows = await Promise.all(
          ownContentIds.map(cid => storageService.getAllFromIndex('block_index', 'by-content', cid) as Promise<BlockIndexRow[]>),
        )
        if (cancelled) return null
        const related = relatedBlockLinks([...blockRows, ...siblingRows.flat()], noteId, Number.POSITIVE_INFINITY)
        if (effortSlug) {
          const seen = new Set(related.map(r => r.id))
          for (const usage of effortUsageLinks(usageRows, noteId, notes)) {
            if (!seen.has(usage.id)) {
              seen.add(usage.id)
              related.push(usage)
            }
          }
        }
        const notebookTitles = new Map<string, string>(
          BUILTIN_NOTEBOOKS.map(b => [b.slug, b.name]),
        )
        hydrateNotebookTitlesFromNotes(notes)
        for (const n of notes) {
          if (isNotebookLanding(n)) {
            const slug = notebookSlugFromId(n.id)
            if (n.title) notebookTitles.set(slug, n.title)
          }
        }

        // Partition date placements (`/day/:date`) into Schedules and named `/page/:slug` placements into Pages.
        const allPlacements = pagePlacementLinks(notePageLinks, pagesById)
        const schedules = scheduleLinks(noteScheduleItems)
        const scheduleUrls = new Set(schedules.map(s => s.to).filter((u): u is string => Boolean(u)))
        const namedPages: ContextNoteLink[] = []
        for (const placement of allPlacements) {
          if (placement.to?.startsWith('/day/')) {
            if (!scheduleUrls.has(placement.to)) {
              scheduleUrls.add(placement.to)
              schedules.push(placement)
            }
          } else {
            namedPages.push(placement)
          }
        }

        return {
          collections: collectionLinks(noteRecord, noteId, noteNotebookLinks, notebookTitles),
          schedules,
          pages: namedPages,
          tags: tagLinks(noteTags),
          efforts: effortLinks(mergedEffortRows, knownEffortSlugs, effortLabels),
          equipment: equipmentLinks(mergedEquipmentRows, knownEquipmentSlugs, equipmentLabels),
          unrecognized: [],
          related,
          relatedTotal: related.length,
          relatedViewAllTo: effortSlug ? notesFacetFilterPath('effort', effortSlug) : ROUTE_PATTERNS.notes,
          backlinks: backlinkNotes(notes, stampList, noteId),
        } satisfies NoteContextData
      })
      .then(next => {
        if (!cancelled && next) setResult({ key: identityKey, data: next })
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [noteId, stampKey, effortSlug, identityKey, revision, catalogVersion, effortRevision, equipmentRevision])

  return useMemo(() => {
    if (liveContent === undefined || !effortsReady || !equipmentReady || !liveFacets.ready) {
      return stored
    }
    const liveLinks = liveFacetsToLinks(liveFacets)
    return {
      ...stored,
      tags: liveLinks.tags,
      efforts: liveLinks.efforts,
      equipment: liveLinks.equipment,
      unrecognized: [],
    }
  }, [liveContent, effortsReady, equipmentReady, liveFacets, stored])
}

// ── L3 Connections registration ──────────────────────────────────────────────

export type PartialNoteContextData = Pick<NoteContextData, 'efforts' | 'related' | 'backlinks'> &
  Partial<
    Pick<
      NoteContextData,
      'collections' | 'schedules' | 'pages' | 'tags' | 'equipment' | 'unrecognized' | 'relatedTotal' | 'relatedViewAllTo' | 'revisions'
    >
  >

export interface NoteContextSpecOptions {
  data: PartialNoteContextData
  /** Owning-list link ("Up") — first section when present. */
  up?: ContextNoteLink | null
  /** Provenance link for a stamped sourceId — section after Up when present. */
  source?: ContextNoteLink | null
  /** Label override for the `related` section (e.g. "Used in" on effort pages). */
  relatedLabel?: string
  /** Cap for the `related` section before emitting `View all N in Notes →` (default 5). */
  relatedCap?: number
  /** Explicit `/notes?q=...` destination for `View all N in Notes →`. */
  relatedViewAllTo?: string
  /** Active route pathname — suppressed from relationship rows so an entity never self-links. */
  currentPath?: string
  /**
   * When set (e.g. on Note/Editor routes), clicking Efforts, Equipment, Tags,
   * Unrecognized terms, Notebooks, Related Notes, and Backlinks invokes peek
   * (`onSelect`) instead of hard-navigating away from the editor.
   */
  onPeekEntity?: (target: NotePeekTarget) => void
  /**
   * Convenience flag for `NoteContextNav`: automatically binds `onPeekEntity` to
   * `NavContext.openPeek` when available.
   */
  peekMode?: boolean
  /**
   * Calendar widget entry rendered right after Up/Source (journal and
   * notebook-date views); any renderable node (CalendarCard).
   */
  calendar?: ReactNode
  /**
   * Leading discovery sections (recent items, sibling lists) — placed after
   * Up/Source/calendar, before the relationship sections.
   */
  sections?: MenuSpec
  /** Trailing sections appended after the relationship sections (e.g.
   *  "recent efforts last"). */
  trailingSections?: MenuSpec
}

function parseTagPeekTarget(item: ContextNoteLink): NotePeekTarget {
  const colonIdx = item.id.indexOf(':')
  const cleanLabel = item.title.replace(/^#/, '')
  if (colonIdx > 0) {
    return {
      kind: 'tag',
      tagType: item.id.slice(0, colonIdx),
      label: item.id.slice(colonIdx + 1) || cleanLabel,
    }
  }
  return { kind: 'tag', label: cleanLabel }
}

/**
 * Pure L3 Connections spec builder so ordering, capping, separation, and peek
 * intent stay deterministically testable.
 *
 * - Keeps `Notebooks` | `Schedules` | `Pages` cleanly separated and de-duped
 *   against `up`, `source`, and `currentPath` (no self-links).
 * - Caps `related` / `Used in` at `relatedCap` (default 5) and appends an
 *   explicit `View all N in Notes →` link when count > cap.
 * - Wires `onSelect` peek callbacks for Efforts, Equipment, Tags, Unrecognized,
 *   Notebooks, Related Notes, and Backlinks when `onPeekEntity` is provided.
 */
export function buildNoteContextSpec({
  data,
  up,
  source,
  relatedLabel = 'Related workouts',
  relatedCap = MAX_RELATED,
  relatedViewAllTo,
  currentPath,
  onPeekEntity,
  calendar,
  sections,
  trailingSections,
}: NoteContextSpecOptions): MenuSpec {
  const spec: MenuSpec = []
  const excludedUrls = new Set<string>(
    [up?.to, source?.to, currentPath].filter((u): u is string => Boolean(u)),
  )

  // Partition any legacy `/day/:date` entries in `data.pages` cleanly into `Schedules`
  // when explicit `data.schedules` is provided or date placements exist alongside named pages.
  const schedulesCombined: ContextNoteLink[] = []
  const scheduleSeenUrls = new Set<string>()
  const pushSchedule = (item: ContextNoteLink) => {
    if (item.to && (excludedUrls.has(item.to) || scheduleSeenUrls.has(item.to))) return
    if (item.to) scheduleSeenUrls.add(item.to)
    schedulesCombined.push(item)
  }
  for (const s of data.schedules ?? []) pushSchedule(s)

  const pagesFiltered: ContextNoteLink[] = []
  for (const p of data.pages ?? []) {
    if (p.to && excludedUrls.has(p.to)) continue
    if (p.to?.startsWith('/day/')) {
      if (data.schedules !== undefined) {
        pushSchedule(p)
        continue
      }
      // When caller only populated `data.pages`, keep date entries separated in Schedules
      // unless excluded, while preserving named `/page/:slug` entries under Pages.
      pushSchedule(p)
      continue
    }
    pagesFiltered.push(p)
  }

  const mapEntry = (
    sectionId: string,
    item: ContextNoteLink,
    peekTarget?: NotePeekTarget,
  ) => {
    const usePeek = Boolean(onPeekEntity && peekTarget)
    return {
      kind: 'link' as const,
      id: `${sectionId}:${item.id}`,
      label: item.title,
      ...(item.to ? { to: item.to } : {}),
      ...(usePeek
        ? { onSelect: () => onPeekEntity!(peekTarget!) }
        : item.onSelect
          ? { onSelect: item.onSelect }
          : {}),
      ...(item.badge ? { badge: item.badge } : {}),
      ...(!usePeek && item.filterTo ? { filterTo: item.filterTo } : {}),
      ...(!usePeek && item.filterLabel ? { filterLabel: item.filterLabel } : {}),
    }
  }

  const section = (
    id: string,
    label: string,
    items: readonly ContextNoteLink[] | undefined,
    opts?: {
      dedupeContainers?: boolean
      toPeekTarget?: (item: ContextNoteLink) => NotePeekTarget
    },
  ) => {
    if (!items || items.length === 0) return
    const filtered = items.filter(item => {
      if (currentPath && item.to === currentPath) return false
      if (opts?.dedupeContainers && item.to && excludedUrls.has(item.to)) return false
      return true
    })
    if (filtered.length === 0) return
    spec.push({
      kind: 'section',
      id,
      label,
      entries: filtered.map(item => mapEntry(id, item, opts?.toPeekTarget?.(item))),
    })
  }

  section('note-context-up', 'Up', up ? [up] : [])
  section('note-context-source', 'Source', source ? [source] : [])
  if (calendar) spec.push({ kind: 'widget', id: 'note-context-calendar', render: () => calendar })
  if (sections) spec.push(...sections)
  section('note-context-collections', 'Notebooks', data.collections, {
    dedupeContainers: true,
    toPeekTarget: (item) => ({ kind: 'notebook', slug: item.id, title: item.title }),
  })
  section('note-context-schedules', 'Schedules', schedulesCombined)
  section('note-context-pages', 'Pages', pagesFiltered)
  section('note-context-tags', 'Tags', data.tags, {
    toPeekTarget: parseTagPeekTarget,
  })
  section('note-context-efforts', 'Efforts', data.efforts, {
    toPeekTarget: (item) => ({ kind: 'effort', slug: item.id, label: item.title }),
  })
  section('note-context-equipment', 'Equipment', data.equipment, {
    toPeekTarget: (item) => ({ kind: 'equipment', slug: item.id, label: item.title }),
  })
  section('note-context-unrecognized', 'Unrecognized', data.unrecognized, {
    toPeekTarget: (item) => ({ kind: 'unrecognized', term: item.title }),
  })

  // Related / Used in: cap at `relatedCap` (default 5) and append `View all N in Notes →` when count > cap.
  const relatedFiltered = (data.related ?? []).filter(item => !currentPath || item.to !== currentPath)
  if (relatedFiltered.length > 0) {
    const totalCount = Math.max(data.relatedTotal ?? relatedFiltered.length, relatedFiltered.length)
    const visible = relatedFiltered.slice(0, relatedCap)
    const entries = visible.map(item =>
      mapEntry('note-context-related', item, { kind: 'note', noteId: item.id, title: item.title }),
    )
    if (totalCount > relatedCap) {
      entries.push({
        kind: 'link' as const,
        id: 'note-context-related:view-all',
        label: `View all ${totalCount} in Notes →`,
        to: relatedViewAllTo ?? data.relatedViewAllTo ?? ROUTE_PATTERNS.notes,
      })
    }
    spec.push({
      kind: 'section',
      id: 'note-context-related',
      label: relatedLabel,
      entries,
    })
  }

  section('note-context-backlinks', 'Journal copies', data.backlinks, {
    toPeekTarget: (item) => ({ kind: 'note', noteId: item.id, title: item.title }),
  })
  section('note-context-revisions', 'Revisions', data.revisions)
  if (trailingSections) spec.push(...trailingSections)
  return spec
}

export interface NoteContextNavProps extends NoteContextSpecOptions {}

/** Publishes the note's relationships directly into L3 Connections via
 *  `setL3Connections` so L2 stays steady as Zone Places + Saved Views. */
export function NoteContextNav(props: NoteContextNavProps) {
  const { setL3Connections, openPeek } = useNav()
  const location = useLocation()
  const calendarRef = useRef(props.calendar)
  calendarRef.current = props.calendar
  const hasCalendar = Boolean(props.calendar)

  const resolvedPeekHandler = props.onPeekEntity ?? (props.peekMode ? openPeek : undefined)
  const peekRef = useRef(resolvedPeekHandler)
  peekRef.current = resolvedPeekHandler
  const hasPeek = Boolean(resolvedPeekHandler)
  const effectiveCurrentPath = props.currentPath ?? location.pathname

  const spec = useMemo(
    () =>
      buildNoteContextSpec({
        ...props,
        currentPath: effectiveCurrentPath,
        onPeekEntity: hasPeek ? (target) => peekRef.current?.(target) : undefined,
        calendar: hasCalendar ? <>{calendarRef.current}</> : undefined,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      props.data,
      props.up,
      props.source,
      props.relatedLabel,
      props.relatedCap,
      props.relatedViewAllTo,
      effectiveCurrentPath,
      hasPeek,
      hasCalendar,
      props.sections,
      props.trailingSections,
    ],
  )

  const lastPublishedSigRef = useRef<string | null>(null)
  const specSig = useMemo(
    () =>
      JSON.stringify([
        location.pathname,
        hasCalendar,
        hasPeek,
        spec.map((item) =>
          item.kind !== 'section'
            ? [item.kind, item.id, 'label' in item ? item.label : '']
            : [
                's',
                item.id,
                item.label,
                item.entries.map((entry) =>
                  entry.kind === 'link'
                    ? [
                        entry.id,
                        entry.label,
                        entry.to ?? '',
                        entry.onSelect ? '1' : '0',
                        entry.badge ?? '',
                        entry.filterTo ?? '',
                        entry.filterLabel ?? '',
                      ]
                    : [entry.kind, entry.id],
                ),
              ],
        ),
      ]),
    [location.pathname, hasCalendar, hasPeek, spec],
  )

  useEffect(() => {
    return () => {
      lastPublishedSigRef.current = null
      setL3Connections?.(undefined)
    }
  }, [location.pathname, setL3Connections])

  useEffect(() => {
    if (lastPublishedSigRef.current === specSig) return
    lastPublishedSigRef.current = specSig
    setL3Connections?.(spec)
  }, [spec, specSig, setL3Connections])

  return null
}

// ── L2 calendars ─────────────────────────────────────────────────────────────

/** Local YYYY-MM-DD keys of notes that belong to the journal (or, with a
 *  slug, to that notebook) and carry a domain date — CalendarCard dots. */
function noteDates(notes: Note[], notebookSlug?: string): Set<string> {
  const keys = new Set<string>()
  for (const note of notes) {
    if (note.date === undefined) continue
    const wanted = notebookSlug === undefined ? 'notebook/journal' : `notebook/${notebookSlug}`
    if (note.notebookId !== wanted && !note.notebookIds?.includes(wanted)) continue
    keys.add(formatDateKey(new Date(note.date)))
  }
  return keys
}

/** Journal entry dates for the note L2 calendar ("journal calendar when
 *  applicable"). */
export function useJournalEntryDates(): Set<string> {
  const [dates, setDates] = useState<Set<string>>(() => new Set())
  useEffect(() => {
    let cancelled = false
    storageService.getAllNotes().then((notes) => {
      if (!cancelled) setDates(noteDates(notes))
    }).catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])
  return dates
}

/** Dates with notes in one notebook — the notebook-date L2 calendar dots. */
export function useNotebookEntryDates(slug: string): Set<string> {
  const [dates, setDates] = useState<Set<string>>(() => new Set())
  useEffect(() => {
    let cancelled = false
    storageService.getAllNotes().then((notes) => {
      if (!cancelled) setDates(noteDates(notes, slug))
    }).catch(() => {})
    return () => {
      cancelled = true
    }
  }, [slug])
  return dates
}

// ── Distributed Notes: Lazy Body Offline Recovery & Version Continuity ────────

export interface LazyBodyCandidate {
  id?: string;
  title?: string;
  rawContent?: string;
  retention?: string;
  bodyVersion?: number;
  sourceRevision?: number;
  seedVersion?: number;
  upstreamStatus?: string;
  feedOrigin?: string;
  seedOrigin?: string;
  tags?: readonly string[];
}

/**
 * True when a cached/pinned feed note body version lags behind the synced
 * upstream `seedVersion` (falling back to `sourceRevision` when `seedVersion`
 * is unset). Preserved bodies on unsubscribed/removed feeds are never treated
 * as stale so their immutable local copy remains readable offline.
 */
export function isLazyBodyStale(note: LazyBodyCandidate | null | undefined): boolean {
  if (!note) return false
  if (
    (note.upstreamStatus === 'unsubscribed' || note.upstreamStatus === 'removed') &&
    (note.rawContent ?? '').trim().length > 0
  ) {
    return false
  }
  const targetVersion =
    typeof note.seedVersion === 'number' ? note.seedVersion : note.sourceRevision
  return (
    typeof note.bodyVersion === 'number' &&
    typeof targetVersion === 'number' &&
    note.bodyVersion < targetVersion
  )
}

/**
 * True when a feed/seed note needs lazy body hydration on open:
 * either `retention === 'indexed'` with empty body, or stale cached body.
 */
export function needsLazyBodyHydration(note: LazyBodyCandidate | null | undefined): boolean {
  if (!note) return false
  const isExternal =
    note.feedOrigin === 'feed' ||
    note.seedOrigin === 'seed' ||
    note.retention === 'indexed' ||
    note.retention === 'cached'
  if (!isExternal) return false
  if (
    (note.upstreamStatus === 'unsubscribed' || note.upstreamStatus === 'removed') &&
    (note.rawContent ?? '').trim().length > 0
  ) {
    return false
  }
  if (note.retention === 'indexed' && !(note.rawContent ?? '').trim()) return true
  return isLazyBodyStale(note)
}

export interface IndexedSummaryMetricLine {
  id: string
  label: string
  metrics: string[]
}

export interface IndexedSummaryData {
  noteId: string
  title: string
  tags: string[]
  efforts: string[]
  statementMetrics: IndexedSummaryMetricLine[]
  sourceRevision?: number
  bodyVersion?: number
  retention?: string
  errorMessage?: string
}

function formatStatementSummaryLine(
  stmt: SeedStatementSummary,
  idx: number,
  effortLabels: ReadonlyMap<string, string>,
): IndexedSummaryMetricLine {
  const label = stmt.effort
    ? (effortLabels.get(stmt.effort) || stmt.effort)
    : `Block ${stmt.blockId || idx + 1}`
  const metrics: string[] = []
  if (stmt.rounds !== undefined) metrics.push(`${stmt.rounds} rounds`)
  if (stmt.timer) metrics.push(stmt.timer)
  for (const m of stmt.metrics ?? []) {
    metrics.push(m.unit ? `${m.value} ${m.unit}` : `${m.type}: ${m.value}`)
  }
  return {
    id: `${stmt.blockId || 'stmt'}:${idx}`,
    label,
    metrics,
  }
}

export async function loadIndexedSummaryMetadata(
  note: LazyBodyCandidate & { id: string },
  options?: {
    remoteEfforts?: readonly string[]
    remoteTags?: readonly string[]
    remoteStatements?: readonly SeedStatementSummary[]
    errorMessage?: string
  },
): Promise<IndexedSummaryData> {
  const [noteTags, effortRows, allEfforts, blockRows] = await Promise.all([
    storageService.getTagsForNote(note.id).catch(() => [] as Tag[]),
    (storageService.getAllFromIndex('block_efforts', 'by-note', note.id) as Promise<BlockEffort[]>).catch(
      () => [] as BlockEffort[],
    ),
    storageService.getAllEfforts().catch(() => [] as Array<{ slug: string; label?: string }>),
    (
      storageService.getAllFromIndex('block_index' as 'block_efforts', 'by-note', note.id) as unknown as Promise<
        BlockIndexRow[]
      >
    ).catch(() => [] as BlockIndexRow[]),
  ])

  const effortLabels = new Map<string, string>(
    allEfforts.map((e): [string, string] => [e.slug, e.label || e.slug]),
  )
  const tagSet = new Set<string>()
  const effortSet = new Set<string>()

  const pushTag = (raw: string | undefined) => {
    const clean = raw?.trim()
    if (!clean || clean.startsWith('notebook:') || clean.startsWith('notebook/') || clean === 'preview:remote') return
    if (clean.startsWith('effort:')) {
      const slug = clean.slice('effort:'.length).trim()
      if (slug) effortSet.add(effortLabels.get(slug) || slug)
      return
    }
    tagSet.add(clean)
  }

  for (const t of note.tags ?? []) pushTag(t)
  for (const t of options?.remoteTags ?? []) pushTag(t)
  for (const t of noteTags) {
    if (t.type?.toLowerCase() === 'effort') {
      const slug = t.label.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
      if (slug) effortSet.add(effortLabels.get(slug) || t.label.trim())
    } else if (t.type?.toLowerCase() !== 'equipment') {
      pushTag(t.label)
    }
  }

  for (const row of effortRows) {
    if (row.effortSlug) effortSet.add(effortLabels.get(row.effortSlug) || row.effortSlug)
  }
  for (const slug of options?.remoteEfforts ?? []) {
    if (slug) effortSet.add(effortLabels.get(slug) || slug)
  }

  const statementMetrics: IndexedSummaryMetricLine[] = (options?.remoteStatements ?? [])
    .map((stmt, idx) => formatStatementSummaryLine(stmt, idx, effortLabels))
    .filter((line) => line.metrics.length > 0 || Boolean(line.label))

  if (statementMetrics.length === 0 && blockRows.length > 0) {
    for (let i = 0; i < blockRows.length; i++) {
      const row = blockRows[i]!
      const lineText = row.rawContent?.trim()
      if (!lineText) continue
      statementMetrics.push({
        id: row.id || `block:${i}`,
        label: row.blockId || `Block ${i + 1}`,
        metrics: lineText.split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 4),
      })
    }
  }

  return {
    noteId: note.id,
    title: note.title?.trim() || 'Untitled workout',
    tags: [...tagSet],
    efforts: [...effortSet],
    statementMetrics,
    sourceRevision: note.sourceRevision,
    bodyVersion: note.bodyVersion,
    retention: note.retention,
    errorMessage: options?.errorMessage,
  }
}

export function OfflineIndexedSummaryCard({
  summary,
  onRetry,
  onQueueSync,
  onBrowseFeeds,
  retrying,
}: {
  summary: IndexedSummaryData
  onRetry: () => void
  onQueueSync?: () => void
  onBrowseFeeds?: () => void
  retrying?: boolean
}) {
  const [syncQueued, setSyncQueued] = useState(false)

  useEffect(() => {
    if (!syncQueued || typeof window === 'undefined') return
    const handleOnline = () => {
      setSyncQueued(false)
      onRetry()
    }
    window.addEventListener('online', handleOnline)
    return () => {
      window.removeEventListener('online', handleOnline)
    }
  }, [syncQueued, onRetry])

  const versionDetail =
    typeof summary.bodyVersion === 'number' &&
    typeof summary.sourceRevision === 'number' &&
    summary.bodyVersion < summary.sourceRevision
      ? `Cached body v${summary.bodyVersion} is behind indexed v${summary.sourceRevision}.`
      : `Indexed metadata${summary.sourceRevision ? ` (v${summary.sourceRevision})` : ''} is available offline; full body downloads when online.`

  return (
    <div
      data-testid={TEST_IDS.OFFLINE_INDEXED_SUMMARY}
      className="mx-auto my-8 w-full max-w-xl rounded-xl border border-border bg-card p-6 shadow-sm space-y-4"
      role="region"
      aria-label="Offline Indexed Summary"
    >
      <div
        role="status"
        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/70 bg-muted/40 px-3 py-2 text-xs text-muted-foreground"
      >
        <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
          <WifiOff className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span>Offline Body · Metadata summary loaded from local index</span>
        </span>
        {syncQueued && (
          <span className="text-[11px] font-medium text-primary">
            Sync queued for reconnect
          </span>
        )}
      </div>

      <div className="space-y-1">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          Offline Indexed Summary
        </p>
        <h1 className="text-lg font-semibold text-foreground break-words">
          {summary.title}
        </h1>
        <p className="text-xs text-muted-foreground">{versionDetail}</p>
      </div>

      {summary.efforts.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Efforts
          </div>
          <div className="flex flex-wrap gap-1.5">
            {summary.efforts.map((effort) => (
              <span
                key={effort}
                className="inline-flex items-center rounded-full border border-border bg-muted/50 px-2.5 py-0.5 text-xs font-medium text-foreground"
              >
                {effort}
              </span>
            ))}
          </div>
        </div>
      )}

      {summary.tags.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Tags
          </div>
          <div className="flex flex-wrap gap-1.5">
            {summary.tags.map((tag) => (
              <span
                key={tag}
                className="inline-flex items-center rounded-full border border-border/70 bg-background px-2.5 py-0.5 text-xs text-muted-foreground"
              >
                {tag.startsWith('#') ? tag : `#${tag}`}
              </span>
            ))}
          </div>
        </div>
      )}

      {summary.statementMetrics.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Statement Metrics
          </div>
          <ul className="divide-y divide-border/50 rounded-lg border border-border/70 bg-muted/20 text-xs">
            {summary.statementMetrics.map((stmt) => (
              <li key={stmt.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                <span className="font-medium text-foreground">{stmt.label}</span>
                {stmt.metrics.length > 0 && (
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {stmt.metrics.join(' · ')}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {summary.errorMessage && (
        <p className="text-xs text-muted-foreground" role="status">
          {summary.errorMessage}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <Button
          type="button"
          variant="default"
          size="sm"
          disabled={retrying}
          data-testid={TEST_IDS.RETRY_LAZY_BODY_BTN}
          onClick={onRetry}
          className="gap-1.5"
        >
          <RefreshCw className={`size-3.5 ${retrying ? 'animate-spin' : ''}`} aria-hidden="true" />
          Retry Download
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={syncQueued}
          data-testid={TEST_IDS.QUEUE_LAZY_SYNC_BTN}
          onClick={() => {
            setSyncQueued(true)
            onQueueSync?.()
          }}
        >
          {syncQueued ? 'Queued for Sync' : 'Queue Sync'}
        </Button>
        {onBrowseFeeds && (
          <Button type="button" variant="outline" size="sm" onClick={onBrowseFeeds}>
            Browse feeds
          </Button>
        )}
      </div>
    </div>
  )
}

export function ChangedSinceRunBanner({
  currentRevision,
  pinnedRevision,
  snapshot,
  showSnapshot,
  onToggleSnapshot,
  latestHref,
  latestLabel,
  sessionsCount,
}: {
  currentRevision: number
  pinnedRevision: number
  snapshot?: NoteRevision | null
  showSnapshot: boolean
  onToggleSnapshot: () => void
  latestHref?: string
  latestLabel?: string
  sessionsCount?: number
}) {
  return (
    <div className="w-full space-y-2">
      <div className="flex flex-wrap items-center gap-2 rounded-md border border-border/70 bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
        <span
          data-testid={TEST_IDS.CHANGED_SINCE_RUN_PILL}
          className="inline-flex items-center gap-1.5 rounded-full border border-amber-700/30 bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-amber-900 dark:border-amber-400/30 dark:text-amber-200"
        >
          <History className="size-3 shrink-0" aria-hidden="true" />
          <span>Changed since run</span>
        </span>
        <span>
          {sessionsCount && sessionsCount > 1
            ? `${sessionsCount} recorded sessions ran on v${pinnedRevision}; note is now v${currentRevision}.`
            : `Recorded run used v${pinnedRevision}; note is now v${currentRevision}.`}
        </span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid={TEST_IDS.CHANGED_SINCE_RUN_INSPECT_BTN}
            onClick={onToggleSnapshot}
            className="inline-flex items-center rounded border border-border bg-background px-2 py-0.5 text-[11px] font-medium text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {showSnapshot ? `Hide v${pinnedRevision} snapshot` : `Inspect v${pinnedRevision} snapshot`}
          </button>
          {latestHref && (
            <Link
              to={latestHref}
              data-testid={TEST_IDS.CHANGED_SINCE_RUN_LATEST_LINK}
              className="inline-flex items-center rounded border border-border bg-background px-2 py-0.5 text-[11px] font-medium text-primary hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {latestLabel ?? `View latest (v${currentRevision})`}
            </Link>
          )}
        </div>
      </div>

      {showSnapshot && (
        <div
          data-testid={TEST_IDS.CHANGED_SINCE_RUN_SNAPSHOT_PANEL}
          className="rounded-md border border-border/70 bg-muted/20 p-3 space-y-1.5 text-xs"
        >
          {snapshot ? (
            <>
              <div className="font-semibold text-foreground">
                Pinned Snapshot v{snapshot.version}: {snapshot.title || 'Untitled'}
              </div>
              <pre className="max-h-48 overflow-auto whitespace-pre-wrap font-mono text-[11px] text-muted-foreground">
                {snapshot.rawContent}
              </pre>
            </>
          ) : (
            <div className="text-muted-foreground">
              Pinned snapshot v{pinnedRevision} metadata is recorded, but full revision text is unavailable locally.
            </div>
          )}
        </div>
      )}
    </div>
  )
}
