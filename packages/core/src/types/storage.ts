import type { StoredOutputStatement } from './results';
import type { FeedId, FeedOrigin } from './feed';
import type { PrincipalId, ResourceVisibility } from './access';
import type { TagContribution } from '../models/Tag';

export type NoteBlockKind = 'wod' | 'query' | 'widget' | 'embed';

export interface NoteBlock {
  id: string;
  kind: NoteBlockKind;
  version: number;
  sourceRevision: number;
  from: number;
  to: number;
  dialect?: 'time' | 'log';
  sport?: string;
}

export interface BlockRevision {
  noteId: string;
  blockId: string;
  version: number;
  kind: NoteBlockKind;
  rawContent: string;
  savedAt: number;
  dialect?: 'time' | 'log';
  sport?: string;
  ownerId?: PrincipalId;
  userId?: string;
}
// ---------------------------------------------------------------------------
// Note — root container
// ---------------------------------------------------------------------------
export type NoteKind =
  | 'note'
  | 'journal'
  | 'playground'
  | 'page'
  | 'effort'
  | 'equipment'
  | 'tag'
  | 'tag-type'
  | 'guide'
  | 'dashboard'
  | (string & {});

export const PROPERTY_NOTE_KINDS = ['effort', 'equipment', 'tag', 'tag-type'] as const;
export const SYSTEM_CONTENT_NOTE_KINDS = ['guide', 'dashboard'] as const;
export const USER_STREAM_NOTE_KINDS = ['note', 'journal', 'playground', 'page'] as const;

export type PropertyNoteKind = (typeof PROPERTY_NOTE_KINDS)[number];
export type SystemContentNoteKind = (typeof SYSTEM_CONTENT_NOTE_KINDS)[number];
export type SystemNoteKind = PropertyNoteKind | SystemContentNoteKind;
export type UserStreamNoteKind = (typeof USER_STREAM_NOTE_KINDS)[number];

const PROPERTY_NOTE_KIND_SET: ReadonlySet<string> = new Set(PROPERTY_NOTE_KINDS);
const SYSTEM_CONTENT_NOTE_KIND_SET: ReadonlySet<string> = new Set(SYSTEM_CONTENT_NOTE_KINDS);
const USER_STREAM_NOTE_KIND_SET: ReadonlySet<string> = new Set(USER_STREAM_NOTE_KINDS);

/** True when `type` is a Property Note kind (`effort`, `equipment`, `tag`, `tag-type`). */
export function isPropertyNoteKind(type?: string | null): type is PropertyNoteKind {
  if (typeof type !== 'string') return false;
  return PROPERTY_NOTE_KIND_SET.has(type.trim());
}

/** True when `type` is a system or reference note kind (`effort`, `equipment`, `tag`, `tag-type`, `guide`, `dashboard`). */
export function isSystemNoteKind(type?: string | null): type is SystemNoteKind {
  if (typeof type !== 'string') return false;
  const normalized = type.trim();
  return PROPERTY_NOTE_KIND_SET.has(normalized) || SYSTEM_CONTENT_NOTE_KIND_SET.has(normalized);
}

/** True when `type` (defaulting omitted `Note.type` to `'note'`) is a user stream note kind (`note`, `journal`, `playground`, `page`). */
export function isUserStreamNoteKind(type?: string | null): boolean {
  if (type === undefined || type === null) return true;
  if (typeof type !== 'string') return false;
  const normalized = type.trim();
  if (!normalized) return false;
  return USER_STREAM_NOTE_KIND_SET.has(normalized);
}

export interface NoteProvenance {
  /** Canonical UUID of the original Note at the time of cloning/execution. */
  sourceNoteId: string;
  /** Upstream seed/manifest version or source revision captured when cloned. */
  sourceVersion?: number;
  /** Git commit hash of the upstream publication when available. */
  sourceCommit?: string;
  /** Registered Feed id that delivered the upstream Note. */
  feedSourceId?: FeedId;
  /** Source Notebook id ('notebook/<slug>') for scoped override inheritance. */
  sourceNotebookId?: string;
  /** Original corpus path fallback if the upstream Note is later removed. */
  sourcePath?: string;
  /** Epoch-ms timestamp when the clone was created. */
  clonedAt: number;
}

export type NoteRetention = 'indexed' | 'cached' | 'schedule-pinned' | 'session-pinned';
export type NoteUpstreamStatus = 'live' | 'unsubscribed' | 'removed';

export interface Note {
  id: string; // UUID — canonical storage identity
  title: string; // Display name
  rawContent: string;
  sourceRevision: number;
  blocks: Record<string, NoteBlock>;
  date?: number; // Domain date of the record (e.g. workout date, publish date)
  createdAt: number; // Creation timestamp
  type?: NoteKind;
  sourceId?: string;
  /** Canonical notebook identifier ('notebook/{slug}', e.g. 'notebook/journal', 'notebook/playground', 'notebook/guides'). */
  notebookId?: string;
  /** Many-to-many Notebook memberships linked to this Note (kept in sync with `notebook_links`). */
  notebookIds?: string[];
  /** Structured lineage back to an upstream read-only Note when cloned into the Journal or a user Notebook. */
  provenance?: NoteProvenance;
  tags?: string[];
  /** Artifact provenance — which published bundle this note came from.
   *  Persisted field names; the artifact they describe is a **Seed**. */
  seedOrigin?: 'seed' | 'user';
  seedVersion?: number;
  seedChunkId?: string;
  /** Feed provenance — 'feed' for a note a feed delivered, 'user' for one the
   *  user owns. The two agree: a feed-delivered note is seed-delivered, and
   *  vice versa. */
  feedOrigin?: FeedOrigin;
  /** The registered feed that delivered this note (the feed's own id).
   *  Read from here alone — never from the seed stamps. */
  feedSourceId?: FeedId;
  /** Authored corpus path used for deterministic identity and routing. */
  sourcePath?: string;
  /** Git commit hash in which this note was published or changed. */
  seedCommit?: string;
  /** Whether a user-owned notebook landing note (`notebook/{slug}`) publishes its member notes to the outbound Feed. */
  public?: boolean;
  /** Generalized visibility tier (`'private' | 'shared' | 'public'`). `public: true` implies `'public'`. */
  visibility?: ResourceVisibility;
  /** Owning Principal identifier (`'default'` locally, `'system'` for bundled seed notes, or opaque multi-user ID). */
  ownerId?: PrincipalId;
  /** Legacy storage-stamped owner alias (mirrors `ownerId`). */
  userId?: string;
  /** Optional authoring Principal when created inside a group-owned Notebook. */
  createdById?: PrincipalId;
  /** Canonical bare slug stored on Notebook landing notes for unique `(ownerId, slug)` indexing. */
  slug?: string;
  /** Local retention tier for external/feed notes ('indexed' remote preview,
   *  'cached' locally materialized, or 'session-pinned' immutable archival copy). */
  retention?: NoteRetention;
  /** `sourceRevision` matching the currently stored `rawContent` when `retention`
   *  is `'cached'` or `'indexed'`, allowing metadata to advance (`v1 -> v2`)
   *  while the body hydrates lazily on next open. */
  bodyVersion?: number;
  /** Lifecycle state of the upstream feed record when known. */
  upstreamStatus?: NoteUpstreamStatus;
}

// ---------------------------------------------------------------------------
// Page — named/slug-addressable grouped collection of notes
// ---------------------------------------------------------------------------
export interface Page {
  id: string;
  date?: string; // YYYY-MM-DD (publish/calendar date)
  slug?: string;
  title?: string;
  createdAt: number;
  ownerId?: PrincipalId;
  userId?: string;
}

// ---------------------------------------------------------------------------
// PageNote — N:M junction linking a Note to a Page
// ---------------------------------------------------------------------------
export interface PageNote {
  id: string; // UUID
  pageId: string;
  noteId: string;
  position?: number;
  createdAt: number;
  ownerId?: PrincipalId;
  userId?: string;
}

// ---------------------------------------------------------------------------
// Tag / NoteTag — normalized note tagging
// ---------------------------------------------------------------------------
export type TagType = 'playground' | 'qualification' | 'notebook' | 'general' | (string & {});

export interface TagTypeRecord {
  id: string;
  name: string;
  label: string;
  color?: string;
  /**
   * Category-wide default metrics/summaries contributed to referencing
   * notes — the executable projection of the category note's frontmatter
   * (`metrics.*` / `summaries.*`), mirrored on every commit. Same shapes as
   * `Tag.contributions`; summary rules use `type: 'summaries.<key>'`.
   */
  contributions?: TagContribution[];
  createdAt: number;
  ownerId?: PrincipalId;
  userId?: string;
}

/**
 * A tag: a named bundle a script can reference with `#slug`.
 *
 * Keeping the contributions on the tag means the meaning lives in one place
 * instead of being repeated on every line that wants the tag.
 */
export interface Tag {
  id: string;
  label: string;
  type?: TagType;
  /**
   * What this tag contributes when referenced from script content: metrics,
   * other tags, and functions.
   */
  contributions?: TagContribution[];
  createdAt: number;
  ownerId?: PrincipalId;
  userId?: string;
}

export interface NoteTag {
  id: string;
  noteId: string;
  tagId: string;
  ownerId?: PrincipalId;
  userId?: string;
}

// ---------------------------------------------------------------------------
// BlockIndexRow — derived block index for WQL content queries
// ---------------------------------------------------------------------------
export interface BlockIndexRow {
  /** Current occurrence key `${noteId}:${blockId}`. */
  id: string;
  noteId: string;
  blockId: string;
  blockVersion: number;
  sourceRevision: number;
  from: number;
  to: number;
  position?: number;
  dataType: NoteBlock['kind'];
  blockContentId?: string;
  rawContent: string;
  noteTitle: string;
  createdAt: number;
  isStatic?: boolean;
  sourceId?: string;
  sourcePath?: string;
  routeId?: string;
  notebookId?: string;
  /** Compact prescribed CodeStatement summaries attached during metadata-full subscription ingestion. */
  statements?: Array<{
    blockId?: string;
    effort?: string;
    equipment?: string[];
    metrics?: Array<{ type: string; value: number | string; unit?: string }>;
    rounds?: number;
    timer?: string;
  }>;
}

// ---------------------------------------------------------------------------
// Session — execution log (renamed from WorkoutResult; table results -> sessions in DB V20)
// ---------------------------------------------------------------------------
export type ResultOrigin = 'journal' | 'playground' | 'user';

export interface Session {
  id: string;
  noteId: string;
  /** Note `sourceRevision` pinned when this Session ran (matches NoteRevision [noteId, version]). */
  noteSourceRevision?: number;
  blockId: string;
  blockVersion: number;
  blockContentId?: string;
  origin?: ResultOrigin;
  pageId?: string;
  /** Mutable civil 'YYYY-MM-DD' training-day attribution on the Journal overlay. */
  sessionDate?: string;
  /** Optional pairing to a planned ScheduleItem fulfilled by this Session (1:N). */
  scheduleItemId?: string;
  /** Born in-progress at run start, completed or partial when finalization commits. */
  status?: 'in-progress' | 'completed' | 'partial';

  /** When workout started */
  startTime: number;

  /** When workout ended */
  endTime: number;

  /** Total elapsed time (ms) */
  duration: number;

  /** Rounds completed (for rounds-based workouts) */
  roundsCompleted?: number;

  /** Total rounds (for rounds-based workouts) */
  totalRounds?: number;

  /** Reps completed (for rep-based workouts) */
  repsCompleted?: number;

  /** Whether workout was completed or stopped early */
  completed: boolean;

  createdAt: number;

  /** Whether this Session's telemetry is published when its parent Note belongs to a public Notebook. */
  public?: boolean;
  /** Generalized visibility tier (`'private' | 'shared' | 'public'`). */
  visibility?: ResourceVisibility;
  /** Owning Principal identifier. */
  ownerId?: PrincipalId;
  /** Legacy storage-stamped owner alias. */
  userId?: string;
  /** Principal whose performance this Session represents (defaults to `ownerId`). */
  subjectId?: PrincipalId;
  /** Optional Principal who recorded/logged this Session (for delegated logging). */
  recordedById?: PrincipalId;
  /** Many-to-many Notebook memberships this Session is attached/promoted to. */
  notebookIds?: string[];
}


// ---------------------------------------------------------------------------
// NotebookLink — N:M junction linking Notes and Sessions to Notebooks (V33)
// ---------------------------------------------------------------------------
export type NotebookLinkTargetKind = 'note' | 'session';

export interface NotebookLink {
  /** Deterministic key `${notebookId}:${targetKind}:${targetId}`. */
  id: string;
  notebookId: string;
  targetKind: NotebookLinkTargetKind;
  targetId: string;
  /** Owning Note UUID (`targetId` when `targetKind === 'note'`, `session.noteId` when `'session'`). */
  noteId: string;
  createdAt: number;
  ownerId?: PrincipalId;
  userId?: string;
}

// ---------------------------------------------------------------------------
// ScopedPropertyOverride — Notebook-scoped Property Note overrides (V33)
// ---------------------------------------------------------------------------
export type OverridePropertyKind = 'effort' | 'equipment' | 'tag' | 'tag-type';

export interface ScopedPropertyOverride {
  /** Composite key `${notebookId}:${kind}:${slug}`. */
  id: string;
  notebookId: string;
  kind: OverridePropertyKind;
  slug: string;
  label: string;
  ownerNoteId: string;
  rawContent: string;
  /** Parsed entity payload (`IEffort`, `IEquipment`, `Tag`, or `TagTypeRecord`). */
  payload?: Record<string, unknown>;
  seedOrigin?: 'seed' | 'user';
  feedSourceId?: FeedId;
  updatedAt: number;
  ownerId?: PrincipalId;
  userId?: string;
}
// ---------------------------------------------------------------------------
// Attachment — external temporal data blobs (GPS / HR)
// ---------------------------------------------------------------------------
export interface Attachment {
  id: string;
  noteId: string;
  pageId?: string;
  resultId?: string;
  mimeType: string;
  label: string;
  data: ArrayBuffer | string;
  timeSpan: {
    start: number;
    end: number;
  };
  createdAt: number;
  ownerId?: PrincipalId;
  userId?: string;
}

// ---------------------------------------------------------------------------
// AnalyticsDataPoint — de-normalized metric for cross-workout queries
// ---------------------------------------------------------------------------
export interface AnalyticsDataPoint {
  id: string;
  noteId: string;
  blockContentId?: string;
  origin?: ResultOrigin;
  pageId?: string;
  grain?: 'event' | 'summary';
  effortSlug?: string;
  discipline?: string;
  intensityTier?: string;
  grade?: string;
  /** User-authored categorical dims (custom property metrics and grouped
   *  partitions) — normalized key → value, resolved by factTagValue after
   *  the structural switch so `by {coach}` / `{coach:greg}` work. */
  dimensions?: Record<string, string>;
  blockId: string;
  blockVersion: number;
  resultId: string;
  type: string;
  value: unknown;
  unit?: string;
  label: string;
  metricKey?: string;
  metricLabel?: string;
  metricUnit?: string;
  /** Typed field reference provenance (ticket 11) — normalized path + kind
   *  of the variant this observation belongs to. */
  fieldRef?: { path: string; kind: string; dimension?: string };
  /** The observation's own civil date (YYYY-MM-DD) when it is date-only
   *  (ticket 12) — grouping uses this instead of a fabricated instant. */
  metricDate?: string;
  /** Temporal kind of the observation's anchor (ticket 12). */
  temporalKind?: 'instant' | 'civil-date';
  /** Ticket 14 provenance carried onto the fact (ticket 16 selection). */
  representationKind?: 'direct' | 'calculated' | 'substitute_summary';
  summaryCoverage?: SummaryCoverage;
  reducerStats?: ReducerStats;
  timestamp: number;
  createdAt: number;
}


// ---------------------------------------------------------------------------
// EventRecord — THE single stored record for all workout data (V21).
// Statement rows are the archival source: sessions hold execution metadata
// only, and display/replay shapes are reconstructed from these rows.
// ---------------------------------------------------------------------------

/** Store-row kind: 'event' = raw statement row, 'summary' = folded row.
 *  Authorship lives on `origin` (engine-authored summaries are finalize-owned;
 *  user-authored summaries — wellness — are reconcile-owned). Ticket 005. */
export type EventGrain = 'event' | 'summary';

/** Known producer values for the open `outputType` vocabulary (ticket 002:
 *  open string + known-values module; unknowns are stored and returned,
 *  matched only by kind-agnostic logic). */
export const KNOWN_OUTPUT_TYPES = [
  'segment',
  'system',
  'load',
  'event',
  'compiler',
  'completion',
  'analytics',
  'wellness',
] as const;
// EventRecord — THE single stored record for all workout data (renamed from UnifiedEventRecord)
// ---------------------------------------------------------------------------
export interface EventRecord {
  /**
   * Event rows:    `${resultId}:${seq}` — immutable, append-only.
   * Summary rows:  `${resultId}:summary:${metricKey}[:k=v…]` — deterministic
   *                content key; re-finalize overwrites cleanly (ticket 002).
   * Wellness rows: `wellness:${noteId}:${key}` — reconcile-owned upserts.
   */
  id: string;
  resultId: string;
  noteId: string;
  /** Content-stable cross-workout join key (promoted, ticket 003 amendment). */
  blockContentId?: string;
  pageId?: string;
  origin?: ResultOrigin;
  /** Canonical time — when the workout happened, never when derived. */
  timestamp: number;
  grain: EventGrain;
  effortSlug?: string;
  /** Open vocabulary — see KNOWN_OUTPUT_TYPES. */
  outputType: string;
  /** Typed metric array; EXACTLY ONE entry when grain:'summary'. Summary
   *  fold identity (canonicalKey, groupTags, effort metadata) lives in
   *  metrics[0].metadata — shape-uniform with events. */
  metrics: StoredOutputStatement['metrics'];
  timeSpan?: { started: number; ended?: number };
  sourceBlockKey?: string;
  sourceStatementId?: number;
  line?: number;
  text?: string;
  dialect?: string;
  stackLevel?: number;
  completionReason?: string;
  blockType?: string;
  isContainer?: boolean;
  blockId?: string;
  blockVersion?: number;
  /** Per-metric temporal anchors (ticket 12) — parallel to `metrics` when
   *  the producing statement carries its own instants/dates:
   *  'instant' = recorded occurrence instant; 'civil-date' = recorded civil
   *  date (date-only wellness), never a fabricated midnight. The row
   *  timestamp remains the V16 fetch anchor until the by-metricDate index
   *  (ticket 14); it must not relocate a metric whose own date differs. */
  metricTemporal?: MetricTemporal[];
  /** Ticket 14: civil-date keys (d:YYYY-MM-DD) of every metricTemporal with
   *  temporalKind 'civil-date' — the multiEntry `by-metric-date` index
   *  source. Kept distinct from the instant index on purpose: a date-only
   *  observation is never a midnight instant. */
  metricDateKeys?: string[];
  /** Ticket 14 provenance: how this row represents the underlying
   *  observations — directly recorded, calculated, or a substitute summary. */
  representationKind?: 'direct' | 'calculated' | 'substitute_summary';
  /** Ticket 14: the temporal/production scope a substitute summary covers. */
  summaryCoverage?: SummaryCoverage;
  /** Ticket 14: retained reducer statistics for substitution proofs. */
  reducerStats?: ReducerStats;
  /** Owning Principal identifier. */
  ownerId?: PrincipalId;
  /** Legacy storage-stamped owner alias. */
  userId?: string;
  /** Principal whose performance/wellness observation this row belongs to (defaults to `ownerId`). */
  subjectId?: PrincipalId;
}

/** Scope descriptor of a substitute summary's coverage (ticket 14). */
export interface SummaryCoverage {
  scope: 'workout' | 'effort' | 'partition';
  effortSlug?: string;
  /** Partition identity (group-tag pairs, key-sorted). */
  groupTags?: Record<string, string>;
}

/** Retained statistics for substitution proofs (ticket 16 consumes).
 *  `observedCount` is the true represented observation count — never
 *  invented for legacy rows that lack it (undefined = insufficient
 *  evidence, not 1). */
export interface ReducerStats {
  observedCount?: number;
  sum?: number;
  min?: number;
  max?: number;
}

export interface MetricTemporal {
  temporalKind: 'instant' | 'civil-date';
  /** Occurrence instant (ms epoch) when temporalKind === 'instant'. */
  instant?: number;
  /** Civil YYYY-MM-DD when temporalKind === 'civil-date'. */
  civilDate?: string;
}

// ---------------------------------------------------------------------------
// Field Catalog — V17 derived stores (wayfinder datadog-analytics tickets
// 14/15). The catalog is a derived index of saved data: reference counts
// track supporting source records, rows prune at zero, and deltas commit
// atomically with the source mutation.
// ---------------------------------------------------------------------------

/** One typed field identity in the catalog. `id` is the collision-free
 *  typed key (see fieldRefKey in fields/fieldIdentity). */
export interface FieldCatalogEntry {
  id: string;
  /** Normalized full path — the ordered prefix-lookup key for typeahead. */
  path: string;
  kind: string;
  /** Physical/named dimension of a numeric variant, when known. */
  dimension?: string;
  /** Observed original spellings → supporting-source counts (provenance,
   *  not identity); a spelling disappears when its final support does. */
  spellings: Record<string, number>;
  /** Observed effective units → supporting-source counts. */
  units: Record<string, number>;
  /** Number of source records currently supporting this identity. */
  sourceCount: number;
  firstSeen: number;
  lastSeen: number;
}

/** One field identity a source record supports, with everything needed to
 *  reverse the contribution (per-source unit/spelling/value evidence). */
export interface FieldContribution {
  fieldId: string;
  path: string;
  kind: string;
  unit?: string;
  /** Original spelling this source used. */
  spelling?: string;
  /** Categorical value (string/boolean fields only) — original spelling. */
  value?: string;
}

/** The contribution set of one stable source record — the reversal record
 *  that makes re-saves idempotent and deletions reversible. Contributions
 *  are attributed to their owning row id, so streaming appends, finalize
 *  replacement, and cascade deletes reverse exactly the affected rows. */
export interface FieldSourceRecord {
  /** `${entityKind}:${recordId}` — e.g. `result:r1`, `note:n1`. */
  id: string;
  contributions: Array<FieldContribution & { rowId: string }>;
}

/** One observed categorical value of a field (string/boolean only). */
export interface FieldValueRecord {
  key: string | [string, string]; // `${fieldId}\u0000${value}` scalar key — value keeps original spelling
  fieldId: string;
  value: string;
  sourceCount: number;
}

/** Backfill progress/completion marker (field_catalog_meta store). */
export interface CatalogBackfillState {
  id: 'backfill';
  status: 'initializing' | 'complete';
  /** Last processed source key per source store (resume cursor). */
  cursor?: { results?: string; notes?: string; events?: string };
  revision: number;
  updatedAt: number;
}

export interface BlockEffort {
  id: string;
  noteId: string;
  blockId: string;
  blockContentId?: string;
  effortSlug: string;
  isStatic?: boolean;
  sourcePath?: string;
  createdAt: number;
}

/** Containment link block → canonical equipment, mirroring BlockEffort. */
export interface BlockEquipment {
  id: string;
  noteId: string;
  blockId: string;
  blockContentId?: string;
  equipmentSlug: string;
  isStatic?: boolean;
  sourcePath?: string;
  createdAt: number;
}

export interface Membership {
  id: string;
  displayName: string;
  picture?: string;
  weight?: number;
  weightUnit?: 'kg' | 'lb';
  height?: number;
  heightUnit?: 'cm' | 'in';
  birthDate?: string;
  createdAt: number;
  updatedAt?: number;
}

// ---------------------------------------------------------------------------
// ScheduleItem — M:N scheduling link from calendar dates to Notes (V35)
// ---------------------------------------------------------------------------
export type ScheduleStatus = 'planned' | 'completed' | 'skipped' | 'moved';

export interface ScheduleItem {
  id: string;
  /** Local civil 'YYYY-MM-DD' training date. */
  date: string;
  noteId: string;
  /** Backing Journal Day Page UUID (`page` store) when present. */
  pageId?: string;
  /** Provenance Notebook identifier captured when scheduled. */
  sourceNotebookId?: string;
  /** Graceful fallback title when a scheduled remote Note is uncached offline. */
  fallbackTitle?: string;
  /** Optional single workout block within a multi-block Note. */
  blockId?: string;
  position: number;
  /** Optional session slot label (e.g. 'AM', 'PM', 'Warm-up'). */
  slot?: string;
  status: ScheduleStatus;
  /** Lightweight Day Cue stored on the instance without mutating the Note. */
  notes?: string;
  /** Previous date when rescheduled via status 'moved'. */
  movedFromDate?: string;
  createdAt: number;
  updatedAt: number;
  ownerId?: PrincipalId;
  userId?: string;
  /** Principal who placed this ScheduleItem (differs from `ownerId` for delegated scheduling). */
  assignedById?: PrincipalId;
}

// ---------------------------------------------------------------------------
// NoteRevision — immutable snapshot written when a Session-bearing Note changes (V35)
// ---------------------------------------------------------------------------
export interface NoteRevision {
  noteId: string;
  version: number;
  title: string;
  rawContent: string;
  tags?: string[];
  type?: NoteKind;
  notebookIds?: string[];
  blocks: Record<string, NoteBlock>;
  savedAt: number;
  ownerId?: PrincipalId;
  userId?: string;
}
