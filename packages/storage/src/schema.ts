/** Fresh schema shared by browser, SQL and in-memory adapters. */

import type { StoreName } from './contract';

// DOMAIN_PROJECTION_VERSION lives in ./domain (re-exported by the package
// index) — deliberately not re-exported here to avoid a star-export
// ambiguity between ./schema and ./domain.

// V30 adds the browser-local sync journal stores (sync_outbox/sync_state in
// IndexedDBStorage) to the versioned browser schema. SQL/API StoreDefs are
// UNCHANGED — the sync tables are layered separately (_wodwiki_sync_*) — so
// SQL databases at v29 pass the StoreDef equality guard and migrate forward
// without touching rows (see sql/store.ts initializeStore).
//
// V31 adds the `equipment` definition store and the `block_equipment`
// containment-link store. Both are pure additions (no existing store's
// keyPath, indexes or row shape changes), so initializeStore migrates v30
// SQL databases by creating the two tables; every existing row survives.
//
// V32 is the user-scope sync cutover: no store/index/row shape changes —
// the version bump marks the PAYLOAD semantics change (shared user policy,
// policy-compliant snapshots/bootstraps). On upgrade the IndexedDB adapter
// atomically converts any legacy full-data outbox: pending deletes and
// user-scoped clears precede one terminal user snapshot. Legacy wipes
// preserve peer seed rows and history. Seed-derived puts are omitted;
// deletion intent still reaches independently converted targets. Old
// full-data targets are NOT migrated in place by
// ordinary sync — the CLI converts them into fresh wod-wiki-v32 targets.
//
// V34 adds the `by-type` index on `notes` so kind-filtered vault reads
// (`dashboard`, `journal`, `playground`) resolve via O(k) index lookups
// instead of full-corpus scans (WW-001).
//
// V35 adds `schedule_items` (M:N calendar scheduling without cloning Notes),
// `note_revisions` (immutable Note snapshots whenever a Session-bearing Note
// is edited), and additive `sessions` indexes (`by-session-date`,
// `by-schedule-item`) for Journal Session overlays and attribution.
//
// V36 adds the `by-seed-chunk` index (`seedChunkId`) on `notes` so small seed
// chunks (such as `canvas`) and per-notebook counts resolve via O(k) index
// lookups instead of full-corpus scans (WW-036).
// V37 adds multi-user principal scoping (ADR 0015): `principal_meta` and
// `access_grants` stores, `by-owner` indexes across all user-owned stores
// (including revisions and field catalog), `by-subject` / `by-subject-date` /
// `by-subject-timestamp` on sessions/events, and owner-scoped unique indexes
// on `page`, `tags`, `tag_types`, and notebook landings (`notes.by-owner-slug`).
export const DB_VERSION = 37;

/**
 * Typed field metadata — column type per extracted field path, shared with
 * the API so its SQL DDL derives DOUBLE PRECISION / INTEGER / BOOLEAN /
 * TEXT from this table instead of a hardcoded per-index allowlist.
 *
 * Extraction rule (API side): a primary-key column `k<i>` takes the type of
 * STORE_DEFS store's keyPath[i]; an index column `i_<index>_<part>` takes the
 * type of that index's keyPath[part] here. Anything absent defaults to TEXT.
 * Civil-date strings stay TEXT on purpose (page.date is 'YYYY-MM-DD');
 * instants are epoch-ms numbers (notes.date, createdAt, timestamp).
 */
export type StorageColumnType = 'number' | 'text' | 'boolean';

export const COLUMN_TYPES: Record<StoreName, Record<string, StorageColumnType>> = {
  notes: { date: 'number', createdAt: 'number' },
  page: { createdAt: 'number' }, // page.date is a civil 'YYYY-MM-DD' string → TEXT
  page_notes: { position: 'number', createdAt: 'number' },
  tags: { createdAt: 'number' },
  tag_types: { createdAt: 'number' },
  note_tags: {},
  block_revisions: { version: 'number', savedAt: 'number' },
  note_revisions: { version: 'number', savedAt: 'number' },
  schedule_items: { position: 'number', createdAt: 'number', updatedAt: 'number' },
  sessions: {
    blockVersion: 'number',
    startTime: 'number',
    endTime: 'number',
    duration: 'number',
    roundsCompleted: 'number',
    totalRounds: 'number',
    repsCompleted: 'number',
    completed: 'boolean',
    createdAt: 'number',
  },
  attachments: { createdAt: 'number' },
  events: {
    timestamp: 'number',
    blockVersion: 'number',
    line: 'number',
    sourceStatementId: 'number',
    stackLevel: 'number',
    'timeSpan.started': 'number',
    'timeSpan.ended': 'number',
  },
  field_catalog: {},
  field_sources: {},
  field_values: {},
  field_catalog_meta: {},
  efforts: { 'baseAttributes.met': 'number' },
  equipment: {},
  block_index: {
    blockVersion: 'number',
    sourceRevision: 'number',
    from: 'number',
    to: 'number',
    position: 'number',
    createdAt: 'number',
    isStatic: 'boolean',
  },
  block_efforts: { createdAt: 'number', isStatic: 'boolean' },
  block_equipment: { createdAt: 'number', isStatic: 'boolean' },
  notebook_links: { createdAt: 'number' },
  property_overrides: { updatedAt: 'number' },
  meta: {},
  memberships: { createdAt: 'number' },
  principal_meta: { updatedAt: 'number' },
  access_grants: { createdAt: 'number', updatedAt: 'number', expiresAt: 'number', revokedAt: 'number' },
};

export interface IndexDef {
  name: string;
  keyPath: string[];
  unique?: boolean;
  multiEntry?: boolean;
}

export interface StoreDef {
  name: StoreName;
  keyPath: string[];
  indexes: IndexDef[];
  /** System stores survive wipe() (identity must not be reset with data). */
  system?: boolean;
}

export const STORE_DEFS: StoreDef[] = [
  // 1. notes
  { name: 'notes', keyPath: ['id'], indexes: [
    { name: 'by-date', keyPath: ['date'] },
    { name: 'by-created', keyPath: ['createdAt'] },
    { name: 'by-type', keyPath: ['type'] },
    { name: 'by-seed-chunk', keyPath: ['seedChunkId'] },
    { name: 'by-user', keyPath: ['userId'] },
    { name: 'by-owner', keyPath: ['ownerId'] },
    { name: 'by-owner-slug', keyPath: ['ownerId', 'slug'], unique: true },
  ] },
  // 2. page
  { name: 'page', keyPath: ['id'], indexes: [
    { name: 'by-date', keyPath: ['date'] },
    { name: 'by-slug', keyPath: ['slug'] },
    { name: 'by-user', keyPath: ['userId'] },
    { name: 'by-owner', keyPath: ['ownerId'] },
    { name: 'by-owner-date', keyPath: ['ownerId', 'date'], unique: true },
    { name: 'by-owner-slug', keyPath: ['ownerId', 'slug'], unique: true },
  ] },
  // 2b. page_notes (V22)
  { name: 'page_notes', keyPath: ['id'], indexes: [
    { name: 'by-page', keyPath: ['pageId'] },
    { name: 'by-note', keyPath: ['noteId'] },
    { name: 'by-page-note', keyPath: ['pageId', 'noteId'], unique: true },
    { name: 'by-user', keyPath: ['userId'] },
    { name: 'by-owner', keyPath: ['ownerId'] },
  ] },
  // 3. tags
  { name: 'tags', keyPath: ['id'], indexes: [
    { name: 'by-label', keyPath: ['label'] },
    { name: 'by-type', keyPath: ['type'] },
    { name: 'by-user', keyPath: ['userId'] },
    { name: 'by-owner', keyPath: ['ownerId'] },
    { name: 'by-owner-label', keyPath: ['ownerId', 'label'], unique: true },
  ] },
  // 3a. tag_types (V23)
  { name: 'tag_types', keyPath: ['id'], indexes: [
    { name: 'by-name', keyPath: ['name'] },
    { name: 'by-user', keyPath: ['userId'] },
    { name: 'by-owner', keyPath: ['ownerId'] },
    { name: 'by-owner-name', keyPath: ['ownerId', 'name'], unique: true },
  ] },
  // 4. note_tags
  { name: 'note_tags', keyPath: ['id'], indexes: [
    { name: 'by-note', keyPath: ['noteId'] },
    { name: 'by-tag', keyPath: ['tagId'] },
    { name: 'by-note-tag', keyPath: ['noteId', 'tagId'], unique: true },
    { name: 'by-user', keyPath: ['userId'] },
    { name: 'by-owner', keyPath: ['ownerId'] },
  ] },
  { name: 'block_revisions', keyPath: ['noteId', 'blockId', 'version'], indexes: [
    { name: 'by-note', keyPath: ['noteId'] },
    { name: 'by-block', keyPath: ['noteId', 'blockId'] },
    { name: 'by-owner', keyPath: ['ownerId'] },
  ] },
  { name: 'note_revisions', keyPath: ['noteId', 'version'], indexes: [
    { name: 'by-note', keyPath: ['noteId'] },
    { name: 'by-owner', keyPath: ['ownerId'] },
  ] },
  // 6. sessions
  { name: 'sessions', keyPath: ['id'], indexes: [
    { name: 'by-note', keyPath: ['noteId'] },
    { name: 'by-completed', keyPath: ['createdAt'] },
    { name: 'by-content', keyPath: ['blockContentId'] },
    { name: 'by-block', keyPath: ['blockId'] },
    { name: 'by-page', keyPath: ['pageId'] },
    { name: 'by-session-date', keyPath: ['sessionDate'] },
    { name: 'by-schedule-item', keyPath: ['scheduleItemId'] },
    { name: 'by-origin', keyPath: ['origin'] },
    { name: 'by-user', keyPath: ['userId'] },
    { name: 'by-owner', keyPath: ['ownerId'] },
    { name: 'by-subject', keyPath: ['subjectId'] },
    { name: 'by-subject-date', keyPath: ['subjectId', 'sessionDate'] },
  ] },
  // 8. attachments
  { name: 'attachments', keyPath: ['id'], indexes: [
    { name: 'by-note', keyPath: ['noteId'] },
    { name: 'by-time', keyPath: ['createdAt'] },
    { name: 'by-page', keyPath: ['pageId'] },
    { name: 'by-result', keyPath: ['resultId'] },
    { name: 'by-user', keyPath: ['userId'] },
    { name: 'by-owner', keyPath: ['ownerId'] },
  ] },
  // 9. events
  { name: 'events', keyPath: ['id'], indexes: [
    { name: 'by-timestamp', keyPath: ['timestamp'] },
    { name: 'by-result-grain', keyPath: ['resultId', 'grain'] },
    { name: 'by-content-grain', keyPath: ['blockContentId', 'grain'] },
    { name: 'by-effort', keyPath: ['effortSlug'] },
    { name: 'by-outputType', keyPath: ['outputType'] },
    { name: 'by-grain', keyPath: ['grain'] },
    { name: 'by-metric-date', keyPath: ['metricDateKeys'], multiEntry: true },
    { name: 'by-user', keyPath: ['userId'] },
    { name: 'by-owner', keyPath: ['ownerId'] },
    { name: 'by-subject', keyPath: ['subjectId'] },
    { name: 'by-subject-timestamp', keyPath: ['subjectId', 'timestamp'] },
  ] },
  // 10. field catalog
  { name: 'field_catalog', keyPath: ['id'], indexes: [
    { name: 'by-path', keyPath: ['path'] },
    { name: 'by-owner', keyPath: ['ownerId'] },
  ] },
  { name: 'field_sources', keyPath: ['id'], indexes: [
    { name: 'by-owner', keyPath: ['ownerId'] },
  ] },
  { name: 'field_values', keyPath: ['key'], indexes: [
    { name: 'by-field', keyPath: ['fieldId'] },
    { name: 'by-owner', keyPath: ['ownerId'] },
  ] },
  { name: 'field_catalog_meta', keyPath: ['id'], indexes: [
    { name: 'by-owner', keyPath: ['ownerId'] },
  ] },
  // 11. efforts
  { name: 'efforts', keyPath: ['slug'], indexes: [
    { name: 'by-discipline', keyPath: ['baseAttributes.discipline'] },
    { name: 'by-source', keyPath: ['registrySource'] },
    { name: 'by-user', keyPath: ['userId'] },
    { name: 'by-owner', keyPath: ['ownerId'] },
  ] },
  // 11b. equipment (V31) — canonical equipment definitions, keyed by slug
  { name: 'equipment', keyPath: ['slug'], indexes: [
    { name: 'by-source', keyPath: ['registrySource'] },
    { name: 'by-user', keyPath: ['userId'] },
    { name: 'by-owner', keyPath: ['ownerId'] },
  ] },
  // 12. block_index
  { name: 'block_index', keyPath: ['id'], indexes: [
    { name: 'by-note', keyPath: ['noteId'] },
    { name: 'by-content', keyPath: ['blockContentId'] },
    { name: 'by-type', keyPath: ['dataType'] },
    { name: 'by-source', keyPath: ['sourceId'] },
    { name: 'by-user', keyPath: ['userId'] },
    { name: 'by-owner', keyPath: ['ownerId'] },
  ] },
  // 13. block_efforts
  { name: 'block_efforts', keyPath: ['id'], indexes: [
    { name: 'by-note', keyPath: ['noteId'] },
    { name: 'by-effort', keyPath: ['effortSlug'] },
    { name: 'by-block', keyPath: ['blockContentId'] },
    { name: 'by-user', keyPath: ['userId'] },
    { name: 'by-owner', keyPath: ['ownerId'] },
  ] },
  // 13b. block_equipment (V31) — containment links, mirroring block_efforts
  { name: 'block_equipment', keyPath: ['id'], indexes: [
    { name: 'by-note', keyPath: ['noteId'] },
    { name: 'by-equipment', keyPath: ['equipmentSlug'] },
    { name: 'by-block', keyPath: ['blockContentId'] },
    { name: 'by-user', keyPath: ['userId'] },
    { name: 'by-owner', keyPath: ['ownerId'] },
  ] },
  // 13c. notebook_links (V33) — many-to-many Note & Session <-> Notebook links
  { name: 'notebook_links', keyPath: ['id'], indexes: [
    { name: 'by-notebook', keyPath: ['notebookId'] },
    { name: 'by-note', keyPath: ['noteId'] },
    { name: 'by-target', keyPath: ['targetKind', 'targetId'] },
    { name: 'by-notebook-target', keyPath: ['notebookId', 'targetKind', 'targetId'], unique: true },
    { name: 'by-user', keyPath: ['userId'] },
    { name: 'by-owner', keyPath: ['ownerId'] },
  ] },
  // 13d. property_overrides (V33) — Notebook-scoped Property Note overrides
  { name: 'property_overrides', keyPath: ['id'], indexes: [
    { name: 'by-notebook', keyPath: ['notebookId'] },
    { name: 'by-kind-slug', keyPath: ['kind', 'slug'] },
    { name: 'by-owner-note', keyPath: ['ownerNoteId'] },
    { name: 'by-user', keyPath: ['userId'] },
    { name: 'by-owner', keyPath: ['ownerId'] },
  ] },
  // 13e. schedule_items (V35) — M:N scheduling link from calendar dates to Notes
  { name: 'schedule_items', keyPath: ['id'], indexes: [
    { name: 'by-date', keyPath: ['date'] },
    { name: 'by-note', keyPath: ['noteId'] },
    { name: 'by-page', keyPath: ['pageId'] },
    { name: 'by-date-note', keyPath: ['date', 'noteId'] },
    { name: 'by-user', keyPath: ['userId'] },
    { name: 'by-owner', keyPath: ['ownerId'] },
  ] },
  // 14. meta
  { name: 'meta', keyPath: ['key'], indexes: [] },
  // 15. memberships (V25, system — survives wipe; truth lives in
  // localStorage locally, in the SQL table on the API)
  { name: 'memberships', keyPath: ['id'], indexes: [], system: true },
  // 16. principal_meta (V37) — per-principal settings/checkpoints
  { name: 'principal_meta', keyPath: ['ownerId', 'key'], indexes: [
    { name: 'by-owner', keyPath: ['ownerId'] },
  ] },
  // 17. access_grants (V37) — directional capability grants between Principals
  { name: 'access_grants', keyPath: ['id'], indexes: [
    { name: 'by-grantor', keyPath: ['grantorId'] },
    { name: 'by-grantee', keyPath: ['granteeId'] },
    { name: 'by-target-notebook', keyPath: ['target.notebookId'] },
    { name: 'by-target-subject', keyPath: ['target.subjectId'] },
  ] },
];
