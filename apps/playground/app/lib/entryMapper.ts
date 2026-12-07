/**
 * toEntry — the pure mapper from the engine's `Note[]` to the Library's
 * `Entry[]`. This is the single place that touches `sourceId` discrimination
 * (per the spec); the rest of the Library never inspects `Note.sourceId`.
 *
 * Entry shape is locked by #807: identity = `{ sourceNotebook, sourceNote }`,
 * kind = `Note` plus execution/effort/dashboard/equipment specializations.
 * Every notebook member — journal note, corpus note, dated program post —
 * is a note (ticket 05); notes carry a journal-date when they have one.
 */
import type { BlockIndexRow, Note } from '@/types/storage'
import type { IEffort, RowsRun, RowsQueryResult } from '@bitcobblers/wod-wiki-wql'
import { isNoteEditable, notebookOfItem, notebookOriginOfItem, notebooksOfItem, selectSplitSegmentEvents } from '@bitcobblers/wod-wiki-wql'
import {
  createMetricOwnershipLedger,
  formatDurationMMSS,
  getNotebookCapabilities,
  isStructuralContainerEffort,
  resolveNoteOwnership,
  type EventRecord,
  type IMetric,
  type NotePlacement,
  type ResolvedNoteOwnership,
  type StoredOutputStatement,
} from '@bitcobblers/wod-wiki-core'
import { UnitRegistry } from '@bitcobblers/wod-wiki-lang'
import { formatDateKey } from '../services/dateUtils'
import { parseNoteId } from '@/lib/noteIdentity'
import { formatPlaygroundPageTitle } from '@/lib/playgroundDisplay'
/** Presentation kinds. Corpus notes and dated posts are notes in a
 *  notebook (ticket 05) — there is no separate session/post kind; the
 *  notebook the note belongs to (`notebookId`) and its corpus route carry
 *  the distinction the old kinds encoded. */
export type EntryKind = 'note' | 'result' | 'segment' | 'effort' | 'event' | 'dashboard' | 'equipment' | 'tag' | 'feed' | 'notebook'

/** Block-level payload on an Entry produced from a :block hit (#855):
 *  the card shows the parent note's identity plus the block's own type and
 *  a content preview, so count and presentation describe the same entity. */
export interface EntryBlock {
  /** Section id of the block within its note — the open-at-block anchor. */
  blockId: string
  dataType: string
  /** Up to 3 non-empty preview lines from the block's raw content. */
  preview: string[]
}

/** Payload carried when an Entry represents an executed session or segment */
export interface EntryExecutionData {
  resultId: string
  noteId: string
  timestamp: number
  outputType: string
  effortSlug?: string
  elapsedMs?: number
  reps?: number
  loadLbs?: number
  volumeUnit?: string
  sessionLoadAu?: number
  distanceMeters?: number
  tis?: number
  rpe?: number
  prCount?: number
  segmentCount?: number
  events?: EventRecord[]
  metrics?: StoredOutputStatement['metrics']
}

/** Payload carried when an Entry represents a registered effort */
export interface EntryEffortData {
  slug: string
  label: string
  discipline?: string
  met?: number
  intensityTier?: string
  aliases?: string[]
  registrySource?: string
}

export interface Entry {
  id: string
  kind: EntryKind
  sourceNotebook: string
  sourceNote: string
  /** Original Note.sourceId (undefined for journal notes). Carried on the
   *  Entry so the Library can pass it through to derived records (e.g. the
   *  `sourceId` of a cloned "Add to today" journal note). The Library never
   *  inspects this for kind classification; that's the mapper's job. */
  sourceId?: string
  title: string
  /** YYYY-MM-DD for date-grouped stream; null for undated shelf sessions & efforts. */
  date: string | null
  /** Creation instant — the chronological tiebreaker for undated entries (feed). */
  createdAt?: number
  subtitle?: string
  detail?: string
  tags?: string[]
  /** Preview lines from the authored Note source. */
  excerpt?: string[]
  /** First validated workout occurrence and its unfenced Run source. */
  wodBlock?: { blockId: string; blockVersion: number; blockContentId: string; content: string }
  blockContentId?: string
  /** Set when the Entry represents one block (:block), not a whole note. */
  block?: EntryBlock
  execution?: EntryExecutionData
  effort?: EntryEffortData
  /** The note's page id — the Page UUID (hydrated from page_notes by the
   *  search layer). Route decisions NEVER use this; Open uses
   *  {@link Entry.pageSlug}. */
  pageId?: string
  /** Named Page.slug — the /page/:slug route slug. Sources: projected note
   *  slug fields at map time, page_notes hydration in entrySearch. */
  pageSlug?: string
  /** Every page the note is placed on, in canonical placement order —
   *  hydrated from the `page_notes` junction in entrySearch. `pageId` and
   *  `pageSlug` above are the deterministic primary projections of this
   *  list, never the membership itself. */
  placements?: NotePlacement[]
  /** Original Note.sourcePath (e.g. `markdown/notebooks/girls/fran.md`) —
   *  route data for corpus surfaces (dashboards/efforts/feeds), never a title. */
  sourcePath?: string
  /** Executor-exact `Note.type` — what the WQL `type:` / `page:` / source
   *  playground-legacy predicates match. Distinct from the presentation
   *  `kind` (a notebook page maps to kind 'note', never a type value). */
  noteType?: string
  /** Canonical `notebook/{slug}` identifier ('notebook/journal', 'notebook/playground', 'notebook/guides', etc.). */
  notebookId?: string
  /** M:N user Notebook memberships (`[]` for unfiled/orphaned Notes). */
  notebookIds?: string[]
  /** Scheduled civil dates from V35 schedule_items (`YYYY-MM-DD[]`) for multi-date Calendar/Planner projection. */
  scheduledDates?: string[]
  /** Day-overlay presentation status on Planner / Agenda / Day views. */
  overlayKind?: 'planned' | 'logged' | 'skipped'
  scheduleItemId?: string
  scheduleSlot?: string
  scheduleNotes?: string
  scheduleStatus?: 'planned' | 'completed' | 'moved' | 'skipped'
  pairedSessions?: Array<{ sessionId: string; duration?: number; completed?: boolean; startTime: number }>
  adHocSessionId?: string
  adHocSessionDate?: string
  noteSourceRevision?: number
  scheduleCount?: number
  sessionCount?: number
  /** Application-level editability flag — follows notebook ownership:
   *  feed-delivered notebooks are read-only; user-owned notebooks
   *  (including `notebook/defaults`) are editable. */
  editable?: boolean
  /** The note's junction tags WITH their configured type — the property
   *  plane `by {<type>}` grouping resolves against (domain, equipment, any
   *  custom tag type). Flat `tags` above stays label-only. */
  typedTags?: Array<{ label: string; type?: string }>
  /** Publishing feed source id (e.g. 'core', 'seed-crossfit', or 'local'). */
  feedId?: string
  /** True when the entry is subscribed (for feed / notebook rows). */
  subscribed?: boolean
  /** True when a notebook or note is marked public for outbound Feed publishing. */
  isPublic?: boolean
  /** True when a feed source has unpublished local changes or remote updates. */
  unpublishedChanges?: boolean
  updateAvailable?: boolean
  /** True when this Note entry is a zero-import remote preview (`remote:<feedId>:<uuid>`). */
  isRemotePreview?: boolean
  /** Resolved 3-state authorship & upstream lifecycle metadata. */
  ownership?: ResolvedNoteOwnership
  /** Seed chunk id for notebook rows (`notebook.<slug>`). */
  seedChunkId?: string
}

const UUID_RE = /^(?:uuid-|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$)/i

/** A route slug: a non-empty string that is not a storage UUID. */
function namedSlug(value: unknown): string | undefined {
  return typeof value === 'string' && value && !UUID_RE.test(value) ? value : undefined
}

function isNotebookNote(note: Note): boolean {
  return !!note.sourceId?.startsWith('notebook:')
    || note.sourcePath?.startsWith('markdown/notebooks/') === true
}

/** Dashboard note: typed (post-repair/new vault dashboards), sourceId-stamped,
 *  or a legacy sourceless seed row addressed by its corpus path. */
function isDashboardNote(note: Note): boolean {
  return note.type === 'dashboard'
    || note.sourceId === 'dashboards'
    || note.sourcePath?.startsWith('markdown/dashboards/') === true
}

function overridePropertySlug(id: string, kind: 'effort' | 'equipment'): string | undefined {
  const match = new RegExp(`^override/[^/]+/${kind}/(.+)$`).exec(id)
  return match?.[1] || undefined
}

/** Effort-corpus note (the note twin of the IEffort registry entry). */
function isEffortNote(note: Note): boolean {
  return (
    note.type === 'effort'
    || note.sourceId === 'efforts'
    || note.sourcePath?.startsWith('markdown/efforts/') === true
    || overridePropertySlug(note.id, 'effort') !== undefined
  )
}

/** Equipment note (gear definitions; new source — legacy rows are sourceless). */
function isEquipmentNote(note: Note): boolean {
  return (
    note.type === 'equipment'
    || note.sourceId === 'equipment'
    || note.sourcePath?.startsWith('markdown/equipment/') === true
    || overridePropertySlug(note.id, 'equipment') !== undefined
  )
}

/** Synthetic tag-plane row (`:tag{}`) — the tag catalogue record rendered as
 *  one note-shaped result (runFindTag). Identity is `tag/{type}/{label}`;
 *  the row carries what the tag contributes in its body. */
function isTagRow(note: Note): boolean {
  return note.type === 'tag' && note.id.startsWith('tag/')
}

/** The tag row's `/t/:type/:tag` segments — [type, label]. */
export function tagRowSegments(note: Pick<Note, 'id'>): { type: string; label: string } | undefined {
  const match = /^tag\/([^/]+)\/(.+)$/.exec(note.id)
  return match ? { type: match[1]!, label: match[2]! } : undefined
}

/** Slug of a corpus note — `<slug>.md` (dashboards/equipment) or
 *  `<discipline>/<slug>.md` (efforts); `undefined` for UUID-keyed rows. */
function corpusSlug(note: Note, depth: 1 | 2): string | undefined {
  const stem = note.sourcePath?.replace(/^markdown\/[^/]+\//, '').replace(/\.md$/, '')
  if (!stem) return undefined
  const segs = stem.split('/')
  return segs.length === depth ? segs[depth - 1] : undefined
}

function frontmatterSlug(rawContent?: string): string | undefined {
  if (!rawContent) return undefined
  const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(rawContent)
  if (!fm) return undefined
  const match = /^slug:\s*["']?([^\r\n"']+)["']?\s*$/m.exec(fm[1]!)
  return namedSlug(match?.[1]?.trim())
}

/** Notebook route (slug/item) from the sourceId declaration
 *  (`notebook:<slug>[/<item>]`, mirroring the executor's route derivation)
 *  with the imported-note fallback to the corpus path
 *  `markdown/notebooks/<slug>/<item>.md` (README = landing). Never derived
 *  from the note UUID or title. */
function notebookRoute(note: Note): { slug: string; item: string } {
  const sourceId = note.sourceId
  if (sourceId?.startsWith('notebook:')) {
    const route = sourceId.slice('notebook:'.length)
    if (route && route !== '_root') {
      const slash = route.indexOf('/')
      return slash === -1
        ? { slug: route, item: '' }
        : { slug: route.slice(0, slash), item: route.slice(slash + 1) }
    }
  }
  const m = /^markdown\/notebooks\/([^/]+)\/(.+)\.md$/.exec(note.sourcePath ?? '')
  if (m) {
    return { slug: m[1]!, item: m[2]!.toLowerCase() === 'readme' ? '' : m[2]! }
  }
  // Legacy path-keyed ids (`<slug>/<item>`) predate sourceId. UUID ids
  // carry no route — degrade to the journal note editor.
  const stem = note.id
  if (UUID_RE.test(stem)) return { slug: '', item: '' }
  const [slug, ...rest] = stem.split('/')
  return { slug: slug!, item: rest.join('/') }
}

/** Playground entries: the intake convention is sourceId 'playground'; legacy
 *  playground pages carry type 'playground' (or a `playground/` composite id)
 *  with no sourceId. */
function isPlaygroundNote(note: Note): boolean {
  return note.sourceId === 'playground' || note.type === 'playground' || note.id.startsWith('playground/')
}

/** Route-visible name of a playground note — the `/playground/:id` segment
 *  (the id itself for UUID-keyed notes). */
export function playgroundRouteName(note: { id: string; slug?: string }): string {
  const raw = note.slug ?? note.id
  return raw.startsWith('playground/') ? raw.slice('playground/'.length) : raw
}

function parseRemoteFeedId(noteId: string): string | undefined {
  if (!noteId.startsWith('remote:')) return undefined
  const rest = noteId.slice('remote:'.length)
  const sep = rest.indexOf(':')
  return sep > 0 ? rest.slice(0, sep) : undefined
}

export function toEntry(note: Note): Entry {
  // Executor-exact metadata (the fields WQL note-plane filters match) rides
  // on every mapped entry so facet consumers never re-derive presentation
  // approximations. One wrap — the branch logic below stays untouched.
  const base = toEntryBase(note)
  const nbOrigin = notebookOriginOfItem(note)
  const resolvedNb = base.notebookId ?? notebookOfItem(note)
  const isRemotePreview = note.id.startsWith('remote:') || note.retention === 'indexed'
  const remoteFeedId = isRemotePreview ? parseRemoteFeedId(note.id) : undefined
  const ownership = resolveNoteOwnership(note, nbOrigin, resolvedNb)
  const editable = isRemotePreview
    ? false
    : (base.editable ?? (ownership.editable && isNoteEditable(note, nbOrigin, resolvedNb)))

  const resolvedNbIds = note.notebookIds !== undefined ? note.notebookIds : notebooksOfItem(note)
  return {
    ...base,
    noteType: note.type,
    notebookId: resolvedNb,
    ...(resolvedNbIds.length > 0 || note.notebookIds !== undefined ? { notebookIds: resolvedNbIds } : {}),
    feedId: base.feedId ?? note.feedSourceId ?? remoteFeedId ?? (nbOrigin === 'user' ? 'local' : 'core'),
    editable,
    ownership,
    ...(note.public !== undefined ? { isPublic: note.public } : {}),
    ...(isRemotePreview ? { isRemotePreview: true, editable: false } : {}),
    ...(note.seedChunkId ? { seedChunkId: note.seedChunkId } : {}),
  }
}

function toEntryBase(note: Note): Entry {
  const id = note.id
  const title = note.title
  const tags = note.tags && note.tags.length > 0 ? note.tags : undefined

  if (note.type === 'feed' && id.startsWith('feed/')) {
    const feedSlug = id.slice('feed/'.length)
    const tagList = note.tags ?? []
    return {
      id,
      kind: 'feed',
      sourceNotebook: 'feeds',
      sourceNote: feedSlug,
      sourceId: note.sourceId,
      sourcePath: note.sourcePath,
      title,
      date: null,
      createdAt: note.createdAt,
      subtitle: note.sourcePath,
      detail: note.rawContent.split('\n')[0] || undefined,
      feedId: feedSlug,
      subscribed: tagList.includes('subscribed:true'),
      unpublishedChanges: tagList.includes('status:unpublished'),
      updateAvailable: tagList.includes('status:update-available'),
      editable: false,
      ...(tags ? { tags } : {}),
    }
  }

  if (note.type === 'notebook' && (id.startsWith('notebook/') || id.startsWith('feed-notebook/'))) {
    const slug = note.notebookId ? note.notebookId.replace(/^notebook\//, '') : id.split('/').at(-1) ?? id
    const tagList = note.tags ?? []
    const countTag = tagList.find((t) => t.startsWith('count:'))
    const count = countTag ? Number(countTag.slice('count:'.length)) : 0
    const feedSlug = note.feedSourceId ?? 'local'
    const caps = getNotebookCapabilities({
      slug,
      notebookId: note.notebookId ?? `notebook/${slug}`,
      feedId: feedSlug,
    })
    return {
      id,
      kind: 'notebook',
      sourceNotebook: slug,
      sourceNote: slug,
      sourceId: note.sourceId,
      sourcePath: note.sourcePath,
      notebookId: `notebook/${slug}`,
      title,
      date: null,
      createdAt: note.createdAt,
      subtitle: `${feedSlug} · ${count} note${count === 1 ? '' : 's'}`,
      detail: note.rawContent || undefined,
      feedId: feedSlug,
      subscribed: tagList.includes('subscribed:true'),
      isPublic: note.public === true || tagList.includes('visibility:public'),
      seedChunkId: note.seedChunkId ?? `notebook.${slug}`,
      editable: caps.canEdit,
      ...(tags ? { tags } : {}),
    }
  }

  if (isPlaygroundNote(note)) {
    return {
      id,
      kind: 'note',
      sourceNotebook: 'playground',
      sourceNote: playgroundRouteName(note),
      sourceId: note.sourceId,
      title: formatPlaygroundPageTitle(title || playgroundRouteName(note)),
      date: null,
      createdAt: note.createdAt,
      ...(tags ? { tags } : {}),
    }
  }

  if (isNotebookNote(note)) {
    // Route identity (slug/item) comes from the sourceId route or corpus
    // path — never from a UUID noteId. Dated items carry their date as the
    // item's first segment (`<date>/<item>`).
    const { slug, item } = notebookRoute(note)
    const isLanding = !item
    const segs = item.split('/')
    const date = segs.length > 1 && /^\d{4}-\d{2}-\d{2}$/.test(segs[0]!) ? segs[0]! : null
    return {
      id,
      kind: 'note',
      sourceNotebook: slug,
      sourceNote: isLanding ? '' : item,
      sourceId: note.sourceId,
      sourcePath: note.sourcePath,
      title,
      date: date ?? (note.date ? formatDateKey(new Date(note.date)) : null),
      createdAt: note.createdAt,
      subtitle: slug,
      ...(tags ? { tags } : {}),
    }
  }

  // Dashboard note — its own kind so All-view rows carry the dashboard icon
  // and open at /d/<slug> instead of masquerading as journal entries.
  if (isDashboardNote(note)) {
    const slug = corpusSlug(note, 1) ?? id
    return {
      id,
      kind: 'dashboard',
      sourceNotebook: 'dashboards',
      sourceNote: slug,
      sourceId: note.sourceId,
      sourcePath: note.sourcePath,
      title,
      date: null,
      createdAt: note.createdAt,
      subtitle: 'dashboards',
      ...(tags ? { tags } : {}),
    }
  }

  // Effort-corpus note — the note twin of the registry entry; opens at
  // /effort/<slug> like a registry effort. Never classified as journal.
  if (isEffortNote(note)) {
    const slug =
      overridePropertySlug(id, 'effort')
      ?? corpusSlug(note, 2)
      ?? corpusSlug(note, 1)
      ?? frontmatterSlug(note.rawContent)
      ?? (id.startsWith('effort/') ? id.slice('effort/'.length) : id)
    const discipline = note.sourcePath?.match(/^markdown\/efforts\/([^/]+)\//)?.[1]
    return {
      id,
      kind: 'effort',
      sourceNotebook: 'efforts',
      sourceNote: slug,
      sourceId: note.sourceId,
      sourcePath: note.sourcePath,
      title,
      date: null,
      createdAt: note.createdAt,
      subtitle: discipline,
      effort: { slug, label: title },
      ...(tags ? { tags } : {}),
    }
  }

  // Equipment note — gear definitions; opens at /equipment/<slug>.
  if (isEquipmentNote(note)) {
    const slug =
      overridePropertySlug(id, 'equipment')
      ?? corpusSlug(note, 1)
      ?? corpusSlug(note, 2)
      ?? frontmatterSlug(note.rawContent)
      ?? (id.startsWith('equipment/') ? id.slice('equipment/'.length) : id)
    return {
      id,
      kind: 'equipment',
      sourceNotebook: 'equipment',
      sourceNote: slug,
      sourceId: note.sourceId,
      sourcePath: note.sourcePath,
      title,
      date: null,
      createdAt: note.createdAt,
      subtitle: 'equipment',
      ...(tags ? { tags } : {}),
    }
  }

  // Synthetic tag-plane row — one tag per row; the contribution summary the
  // executor wrote into the body is what the row shows it carries.
  if (isTagRow(note)) {
    const segments = tagRowSegments(note)
    return {
      id,
      kind: 'tag',
      sourceNotebook: 'tags',
      sourceNote: segments?.label ?? title,
      title: title || segments?.label || id,
      date: null,
      createdAt: note.createdAt,
      subtitle: ('tagType' in note && typeof note.tagType === 'string' ? note.tagType : undefined) ?? segments?.type,
      detail: note.rawContent || undefined,
      ...(tags ? { tags } : {}),
    }
  }

  // Guide (canvas-corpus) note: sourceId `guides:<declared-route>` — the
  // /page/ slug (pageSlug) is the declared route minus the leading slash and
  // the page/ prefix (guides declare /page/guide-*); sourceNote stays the
  // declared path.
  if (note.sourceId?.startsWith('guides:')) {
    const declared = note.sourceId.slice('guides:'.length) || id
    return {
      id,
      kind: 'note',
      sourceNotebook: 'guides',
      sourceNote: declared,
      sourceId: note.sourceId,
      sourcePath: note.sourcePath,
      pageSlug: namedSlug(declared.replace(/^\//, '').replace(/^page\//, '')),
      title,
      date: null,
      createdAt: note.createdAt,
      ...(tags ? { tags } : {}),
    }
  }

  // Journal note
  let journalDate: string | null = null
  if ('journalDate' in note && typeof note.journalDate === 'string') {
    journalDate = note.journalDate
  } else if ('date' in note && typeof note.date === 'string') {
    journalDate = note.date
  } else if (note.type === 'journal' && 'date' in note && typeof note.date === 'number' && Number.isFinite(note.date)) {
    // A journal post's row carries the day it BELONGS to: the create path
    // stamps the local midnight of the chosen day, the same convention the
    // notebook corpus uses. Without this the note falls through to its
    // CREATION time — a note written for Oct 22 would be listed on the day
    // it was typed, not the day it is about. Only journal posts read their
    // row date: a collection member's date is the workout's own date, not a
    // placement.
    journalDate = formatDateKey(new Date(note.date))
  } else if ('targetDate' in note && Boolean(note.targetDate) && (typeof note.targetDate === 'number' || typeof note.targetDate === 'string')) {
    journalDate = formatDateKey(new Date(note.targetDate))
  } else if (note.createdAt) {
    journalDate = formatDateKey(new Date(note.createdAt))
  }
  return {
    id,
    kind: 'note',
    sourceNotebook: 'journal',
    sourceNote: id,
    sourceId: note.sourceId,
    sourcePath: note.sourcePath,
    pageId: 'pageId' in note && typeof note.pageId === 'string' ? note.pageId : undefined,
    pageSlug: 'slug' in note ? namedSlug(note.slug) : undefined,
    title,
    date: journalDate,
    createdAt: note.createdAt,
    ...(tags ? { tags } : {}),
  }
}

/** Synthesize a minimal Note for a block hit — the input to {@link toEntry}
 *  for block-level results. Lives here so entryMapper stays the single place
 *  that touches sourceId classification. */
export function noteFromBlock(block: {
  noteId: string
  noteTitle: string
  createdAt: number
  sourceId?: string
  sourcePath?: string
}): Note {
  return {
    id: block.noteId,
    title: block.noteTitle,
    createdAt: block.createdAt,
    type: 'note',
    sourceId: block.sourceId,
    sourcePath: block.sourcePath,
    rawContent: '',
    sourceRevision: 1,
    blocks: {},
  }
}

const PREVIEW_LINE_CAP = 3
const PREVIEW_CHAR_CAP = 120

/** First non-empty lines of a block's raw content, each truncated — the
 *  card preview that makes a block hit inspectable without opening it. */
export function blockPreview(rawContent: string): string[] {
  return rawContent
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean)
    .slice(0, PREVIEW_LINE_CAP)
    .map(line => (line.length > PREVIEW_CHAR_CAP ? `${line.slice(0, PREVIEW_CHAR_CAP - 1)}…` : line))
}

/**
 * Map one :block hit to an Entry (#855). The Entry keeps the PARENT
 * note's identity (id, kind, notebook, date — Open/Add-to-today act on the
 * parent) and carries the block's own type/preview/anchor on `entry.block`.
 */
export function blockToEntry(block: BlockIndexRow): Entry {
  const base = toEntry(noteFromBlock(block))
  return {
    ...base,
    blockContentId: block.blockContentId ?? base.blockContentId,
    block: {
      blockId: block.blockId,
      dataType: block.dataType,
      preview: blockPreview(block.rawContent),
    },
  }
}

export function formatEffortName(slug: string): string {
  if (!slug) return ''
  return slug
    .split('-')
    .map(word => {
      const lower = word.toLowerCase()
      if (lower === 'c2b') return 'C2B'
      if (lower === 't2b') return 'T2B'
      if (lower === 'ghd') return 'GHD'
      if (lower === 'hspu') return 'HSPU'
      return word.charAt(0).toUpperCase() + word.slice(1)
    })
    .join(' ')
}

export function formatDuration(ms: number): string {
  return formatDurationMMSS(ms)
}


function deriveTitleFromNoteId(noteId: string): string {
  if (!noteId) return 'Workout Session'
  if (UUID_RE.test(noteId)) return 'Workout Session'
  const ref = parseNoteId(noteId)
  if (ref.kind === 'journal') {
    return ref.id ? `Journal: ${ref.id}` : 'Journal Entry'
  }
  if (ref.kind === 'workout') {
    if (UUID_RE.test(ref.id)) return 'Workout Session'
    return formatEffortName(ref.id) || ref.id
  }
  return ref.id && !UUID_RE.test(ref.id) ? formatEffortName(ref.id) : (UUID_RE.test(noteId) ? 'Workout Session' : noteId)
}

export function effortToEntry(effort: IEffort): Entry {
  const discipline = effort.baseAttributes?.discipline
  const met = effort.baseAttributes?.met != null ? `MET ${effort.baseAttributes.met.toFixed(1)}` : undefined
  const intensity = effort.baseAttributes?.intensityTier
  const subtitleParts = [discipline, met, intensity].filter(Boolean)

  return {
    id: effort.slug,
    kind: 'effort',
    sourceNotebook: effort.registrySource ?? 'effort',
    sourceNote: effort.slug,
    title: effort.label,
    date: null,
    subtitle: subtitleParts.join(' • '),
    detail: effort.aliases && effort.aliases.length > 0 ? `Aliases: ${effort.aliases.join(', ')}` : undefined,
    effort: {
      slug: effort.slug,
      label: effort.label,
      discipline: effort.baseAttributes?.discipline,
      met: effort.baseAttributes?.met,
      intensityTier: effort.baseAttributes?.intensityTier,
      aliases: effort.aliases,
      registrySource: effort.registrySource,
    },
  }
}
interface MetricLike {
  type?: string
  name?: string
  value?: unknown
  unit?: string
  image?: string
  metadata?: Record<string, unknown>
}

const VOLUME_UNITS = UnitRegistry.standard().extend({
  canonical: 'pood',
  dimension: 'mass',
  aliases: ['poods', 'pd'],
})

function normalizeMassDisplayUnit(rawUnit: string | undefined): string | null {
  if (!rawUnit || !rawUnit.trim()) return null
  const def = VOLUME_UNITS.get(rawUnit.trim())
  if (!def || def.dimension !== 'mass' || def.canonical === 'bw') return null
  return def.canonical === 'lb' ? 'lbs' : def.canonical
}

function extractMetricValueAndUnit(m: MetricLike): { val: number; rawUnit?: string } | null {
  if (typeof m.value === 'number') {
    if (!Number.isFinite(m.value)) return null
    return { val: m.value, rawUnit: typeof m.unit === 'string' ? m.unit : undefined }
  }
  if (m.value && typeof m.value === 'object') {
    const obj = m.value as { amount?: unknown; unit?: unknown }
    const val = typeof obj.amount === 'number' ? obj.amount : Number(obj.amount)
    if (!Number.isFinite(val)) return null
    const rawUnit =
      typeof obj.unit === 'string' && obj.unit
        ? obj.unit
        : typeof m.unit === 'string'
          ? m.unit
          : undefined
    return { val, rawUnit }
  }
  const parsed = Number(m.value)
  if (!Number.isFinite(parsed)) return null
  return { val: parsed, rawUnit: typeof m.unit === 'string' ? m.unit : undefined }
}

function classifyMetric(m: MetricLike) {
  const type = (m.type ?? '').toLowerCase()
  const name = ('name' in m && typeof m.name === 'string' ? m.name : '').toLowerCase()
  const canonicalKey =
    typeof m.metadata?.canonicalKey === 'string' ? m.metadata.canonicalKey.toLowerCase() : ''

  const extracted = extractMetricValueAndUnit(m)
  if (!extracted) return null
  const { val, rawUnit } = extracted
  const trimmedUnit = rawUnit?.trim()

  if (
    trimmedUnit?.toUpperCase() === 'AU' ||
    type === 'sessionload' ||
    type === 'session-load' ||
    name === 'sessionload' ||
    canonicalKey === 'sessionload'
  ) {
    return { kind: 'sessionLoad' as const, val }
  }

  if (type === 'rep' || name === 'reps' || name === 'rep') {
    return { kind: 'rep' as const, val }
  }

  if (
    type === 'volume' ||
    type === 'totalvolume' ||
    name === 'volume' ||
    name === 'totalvolume' ||
    canonicalKey === 'totalvolume'
  ) {
    const massUnit = trimmedUnit ? normalizeMassDisplayUnit(trimmedUnit) : 'lbs'
    if (massUnit) return { kind: 'volume' as const, val, unit: massUnit }
    return null
  }

  if (
    type === 'weight' ||
    type === 'resistance' ||
    type === 'load' ||
    name === 'load' ||
    name === 'weight' ||
    name === 'resistance'
  ) {
    if (trimmedUnit) {
      const massUnit = normalizeMassDisplayUnit(trimmedUnit)
      if (massUnit) return { kind: 'load' as const, val, unit: massUnit }
      return null
    }
    if (
      type === 'weight' ||
      type === 'resistance' ||
      name === 'weight' ||
      name === 'resistance'
    ) {
      return { kind: 'load' as const, val, unit: 'lbs' }
    }
    return null
  }

  if (type === 'distance' || name === 'distance') return { kind: 'distance' as const, val }
  if (type === 'tis' || name === 'tis') return { kind: 'tis' as const, val }
  if (type === 'elapsed' || name === 'elapsed' || canonicalKey === 'elapsed') {
    const unit = trimmedUnit?.toLowerCase()
    const elapsedMs = unit === 's' || unit === 'sec' || unit === 'seconds' ? val * 1000 : val
    return { kind: 'elapsed' as const, val: elapsedMs }
  }
  if (type === 'duration' || name === 'duration') return { kind: 'duration' as const, val }
  return null
}

function isGroupedAnalyticsEvent(event: EventRecord, metric: MetricLike): boolean {
  if (event.effortSlug) return true
  const scope = event.summaryCoverage?.scope
  if (scope === 'effort' || scope === 'partition') return true
  const meta = metric.metadata
  if (!meta) return false
  return typeof meta.effortSlug === 'string' || (typeof meta.groupTags === 'object' && meta.groupTags !== null)
}

function formatMetricAmount(value: number): string {
  return Number.isInteger(value)
    ? value.toLocaleString()
    : Number(value.toFixed(1)).toLocaleString()
}

function extractRunMetrics(run: RowsRun) {
  let minStart = Infinity
  let maxEnd = -Infinity
  let totalReps = 0
  let segmentLoadTotal = 0
  let segmentLoadUnit: string | undefined
  let workoutVolume: { val: number; unit: string } | undefined
  let workoutElapsedMs: number | undefined
  let sessionLoadAu: number | undefined
  let maxTis = 0
  let segmentCount = 0
  const effortSlugs = new Set<string>()
  const splitSegmentSet = new Set(selectSplitSegmentEvents(run.events))

  for (const event of run.events) {
    const isNonStructuralSegment = splitSegmentSet.has(event)
    if (isNonStructuralSegment) {
      segmentCount++
      if (event.timeSpan?.started != null) {
        if (event.timeSpan.started < minStart) minStart = event.timeSpan.started
        if (event.timeSpan.ended != null && event.timeSpan.ended > maxEnd) {
          maxEnd = event.timeSpan.ended
        }
      }
    }
    if (event.effortSlug && !isStructuralContainerEffort(event.effortSlug)) {
      effortSlugs.add(event.effortSlug)
    }
    if (Array.isArray(event.metrics)) {
      let eventExplicitVolume: { val: number; unit: string } | undefined
      let eventLoad: { val: number; unit: string } | undefined
      let eventReps = 0
      let visibleMetrics: readonly MetricLike[]
      try {
        visibleMetrics = createMetricOwnershipLedger(event.metrics as unknown as readonly IMetric[]).visible() as readonly MetricLike[]
      } catch {
        visibleMetrics = event.metrics as MetricLike[]
      }
      for (const m of visibleMetrics) {
        const classified = classifyMetric(m)
        if (!classified) continue
        if (classified.kind === 'sessionLoad') {
          if (classified.val > 0) sessionLoadAu = classified.val
        } else if (classified.kind === 'tis') {
          if (classified.val > maxTis) maxTis = classified.val
        } else if (event.outputType === 'analytics') {
          if (classified.kind === 'volume' && classified.val > 0 && !isGroupedAnalyticsEvent(event, m)) {
            workoutVolume = { val: classified.val, unit: classified.unit }
          } else if (classified.kind === 'elapsed' && classified.val > 0 && !isGroupedAnalyticsEvent(event, m)) {
            workoutElapsedMs = classified.val
          }
        } else if (isNonStructuralSegment) {
          if (classified.kind === 'rep') {
            totalReps += classified.val
            eventReps += classified.val
          } else if (classified.kind === 'volume' && classified.val > 0) {
            eventExplicitVolume = { val: classified.val, unit: classified.unit }
          } else if (classified.kind === 'load' && classified.val > 0) {
            eventLoad = { val: classified.val, unit: classified.unit }
          }
        }
      }
      if (isNonStructuralSegment) {
        if (eventExplicitVolume) {
          segmentLoadTotal += eventExplicitVolume.val
          segmentLoadUnit ??= eventExplicitVolume.unit
        } else if (eventLoad && eventReps > 0) {
          segmentLoadTotal += eventReps * eventLoad.val
          segmentLoadUnit ??= eventLoad.unit
        }
      }
    }
  }
  const authoritativeMs =
    typeof run.durationMs === 'number' && Number.isFinite(run.durationMs) && run.durationMs > 0
      ? run.durationMs
      : undefined
  const spanMs = (Number.isFinite(minStart) && Number.isFinite(maxEnd) && maxEnd > minStart)
    ? maxEnd - minStart
    : undefined
  const elapsedMs = authoritativeMs ?? workoutElapsedMs ?? spanMs

  const summaryVolume =
    typeof run.summary?.totalVolume === 'number' &&
    Number.isFinite(run.summary.totalVolume) &&
    run.summary.totalVolume > 0
      ? { val: run.summary.totalVolume, unit: run.summary.volumeUnit ?? 'lbs' }
      : undefined

  const resolvedVolume =
    workoutVolume ??
    summaryVolume ??
    (segmentLoadTotal > 0 ? { val: segmentLoadTotal, unit: segmentLoadUnit ?? 'lbs' } : undefined)

  const summaryRpe = run.summary?.rpe
  const summaryPrCount = run.summary?.prCount
  const authoritativeElapsed = run.summary?.elapsedMs ?? elapsedMs

  return {
    elapsedMs: authoritativeElapsed,
    reps: totalReps > 0 ? totalReps : undefined,
    loadLbs: resolvedVolume?.val,
    volumeUnit: resolvedVolume?.unit,
    sessionLoadAu,
    tis: maxTis > 0 ? maxTis : undefined,
    rpe: summaryRpe,
    prCount: summaryPrCount,
    segmentCount: segmentCount > 0 ? segmentCount : undefined,
    effortSlugs: Array.from(effortSlugs),
  }
}

export function rowsRunToEntry(run: RowsRun, options?: { noteTitle?: string }): Entry {
  const metrics = extractRunMetrics(run)
  const subtitleParts: string[] = []

  if (metrics.elapsedMs != null) {
    subtitleParts.push(formatDuration(metrics.elapsedMs))
  }
  if (metrics.tis != null) {
    subtitleParts.push(`TIS Score: ${metrics.tis.toFixed(1)}`)
  }
  if (metrics.loadLbs != null) {
    subtitleParts.push(`Volume: ${formatMetricAmount(metrics.loadLbs)} ${metrics.volumeUnit ?? 'lbs'}`)
  }
  if (metrics.sessionLoadAu != null) {
    subtitleParts.push(`Load: ${formatMetricAmount(metrics.sessionLoadAu)} AU`)
  }
  if (metrics.reps != null) {
    subtitleParts.push(`${metrics.reps} ${metrics.reps === 1 ? 'rep' : 'reps'}`)
  }
  if (metrics.segmentCount != null) {
    subtitleParts.push(`${metrics.segmentCount} ${metrics.segmentCount === 1 ? 'split' : 'splits'}`)
  }
  if (metrics.rpe != null) {
    subtitleParts.push(`RPE ${metrics.rpe}/10`)
  }
  if (metrics.prCount != null && metrics.prCount > 0) {
    subtitleParts.push(`${metrics.prCount} PR`)
  }

  const movements = metrics.effortSlugs.map(formatEffortName)
  const dateStr = formatDateKey(new Date(run.timestamp))
  const blockContentId = run.events.find(e => !!e.blockContentId)?.blockContentId

  if (run.timestamp) {
    const timeStr = new Date(run.timestamp).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
    if (timeStr && timeStr !== 'Invalid Date') {
      subtitleParts.unshift(timeStr)
    }
  }

  const baseTitle = options?.noteTitle && !UUID_RE.test(options.noteTitle)
    ? options.noteTitle
    : deriveTitleFromNoteId(run.noteId)

  return {
    id: run.resultId,
    kind: 'result',
    sourceNotebook: 'results',
    sourceNote: run.resultId,
    title: baseTitle,
    date: dateStr,
    blockContentId,
    subtitle: subtitleParts.join(' • '),
    detail: movements.length > 0 ? movements.join(', ') : undefined,
    execution: {
      resultId: run.resultId,
      noteId: run.noteId,
      timestamp: run.timestamp,
      outputType: 'all',
      elapsedMs: metrics.elapsedMs,
      reps: metrics.reps,
      loadLbs: metrics.loadLbs,
      volumeUnit: metrics.volumeUnit,
      sessionLoadAu: metrics.sessionLoadAu,
      tis: metrics.tis,
      rpe: metrics.rpe,
      prCount: metrics.prCount,
      segmentCount: metrics.segmentCount,
      events: run.events,
    },
  }
}

function resolveSegmentTitle(event: EventRecord, elapsedMs: number | undefined): string {
  const blockKey = (event.sourceBlockKey ?? '').toLowerCase()
  if (blockKey.startsWith('waiting-to-start')) return 'Start'
  if (blockKey.startsWith('session-root') || event.stackLevel === 0) return 'Session'
  if (blockKey.startsWith('rest')) return 'Rest'

  if (Array.isArray(event.metrics)) {
    for (const m of event.metrics as MetricLike[]) {
      const mType = (m.type ?? '').toLowerCase()
      if (mType === 'current-round') {
        const img = typeof m.image === 'string' ? m.image.trim() : ''
        if (/^completed\b/i.test(img)) {
          return img
        }
        const roundVal = typeof m.value === 'number' ? m.value : Number(m.value)
        if (Number.isFinite(roundVal) && roundVal > 0) {
          return `Round ${roundVal}`
        }
      }
    }

    for (const m of event.metrics as MetricLike[]) {
      const mType = (m.type ?? '').toLowerCase()
      if (mType === 'effort' || mType === 'action' || mType === 'label') {
        const rawText = typeof m.value === 'string' ? m.value.trim() : typeof m.image === 'string' ? m.image.trim() : ''
        if (!rawText) continue
        const lower = rawText.toLowerCase()
        if (lower === 'ready to start') return 'Start'
        if (lower === 'session' || lower === 'session completed') return 'Session'
        if (lower !== 'completed' && lower !== 'statement') {
          return rawText
        }
      }
    }
  }

  if (elapsedMs === 0) return 'Start'
  return 'Segment'
}

export function unifiedEventToEntry(
  event: EventRecord,
  options?: { index?: number },
): Entry {
  let elapsedMs: number | undefined
  if (event.timeSpan?.started != null && event.timeSpan?.ended != null) {
    elapsedMs = event.timeSpan.ended - event.timeSpan.started
  }
  let reps: number | undefined
  let loadLbs: number | undefined
  let volumeUnit: string | undefined
  let sessionLoadAu: number | undefined
  let distanceMeters: number | undefined
  let tis: number | undefined

  if (Array.isArray(event.metrics)) {
    for (const m of event.metrics as MetricLike[]) {
      const classified = classifyMetric(m)
      if (!classified) continue
      if (classified.kind === 'rep') reps = classified.val
      else if (classified.kind === 'load' || classified.kind === 'volume') {
        loadLbs = classified.val
        volumeUnit = classified.unit
      } else if (classified.kind === 'sessionLoad') sessionLoadAu = classified.val
      else if (classified.kind === 'distance') distanceMeters = classified.val
      else if (classified.kind === 'tis') tis = classified.val
      else if (classified.kind === 'duration' && !elapsedMs) elapsedMs = classified.val
    }
  }

  const kind: EntryKind = event.outputType === 'segment' ? 'segment' : 'event'
  const index = options?.index ?? 0
  const title = event.effortSlug
    ? formatEffortName(event.effortSlug)
    : event.outputType === 'segment'
      ? resolveSegmentTitle(event, elapsedMs)
      : `${event.outputType.charAt(0).toUpperCase() + event.outputType.slice(1)} ${index + 1}`

  const subtitleParts: string[] = []
  if (elapsedMs != null) {
    subtitleParts.push(formatDuration(elapsedMs))
  }
  const unitLabel = volumeUnit ?? 'lbs'
  if (reps != null && loadLbs != null) {
    subtitleParts.push(`${reps} reps @ ${loadLbs} ${unitLabel}`)
  } else if (reps != null) {
    subtitleParts.push(`${reps} reps`)
  } else if (loadLbs != null) {
    subtitleParts.push(`${loadLbs} ${unitLabel}`)
  }
  if (sessionLoadAu != null && loadLbs == null) {
    subtitleParts.push(`Load: ${formatMetricAmount(sessionLoadAu)} AU`)
  }
  if (distanceMeters != null) {
    subtitleParts.push(`${distanceMeters}m`)
  }
  if (tis != null) {
    subtitleParts.push(`TIS Score: ${tis.toFixed(1)}`)
  }

  const dateStr = formatDateKey(new Date(event.timestamp))

  return {
    id: event.id,
    kind,
    sourceNotebook: 'results',
    sourceNote: event.id,
    title,
    date: dateStr,
    blockContentId: event.blockContentId,
    subtitle: subtitleParts.join(' • '),
    detail: event.effortSlug ? formatEffortName(event.effortSlug) : undefined,
    execution: {
      resultId: event.resultId,
      noteId: event.noteId,
      timestamp: event.timestamp,
      outputType: event.outputType,
      effortSlug: event.effortSlug,
      elapsedMs,
      reps,
      loadLbs,
      volumeUnit,
      sessionLoadAu,
      distanceMeters,
      tis,
      metrics: event.metrics,
    },
  }
}

export function rowsQueryResultToEntries(
  result: RowsQueryResult,
  options?: { noteTitles?: Map<string, string> },
): Entry[] {
  if (!result || result.error || !result.runs) return []

  const planeFilter = result.parsed?.filters?.find(f => f.key === 'plane' && !f.negate);
  const target = result.parsed?.outputType ?? planeFilter?.values[0]?.value;

  if (target === 'segment') {
    const entries: Entry[] = []
    for (const run of result.runs) {
      let idx = 0
      for (const event of run.events) {
        if (event.outputType === 'segment') {
          entries.push(unifiedEventToEntry(event, { index: idx++ }))
        }
      }
    }
    return entries
  }

  if (target && target !== 'all') {
    const entries: Entry[] = []
    for (const run of result.runs) {
      let idx = 0
      for (const event of run.events) {
        if (event.outputType === target) {
          entries.push(unifiedEventToEntry(event, { index: idx++ }))
        }
      }
    }
    return entries
  }

  return result.runs.map(run =>
    rowsRunToEntry(run, { noteTitle: options?.noteTitles?.get(run.noteId) }),
  )
}
