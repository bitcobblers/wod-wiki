import type {
  BlockEffort,
  BlockEquipment,
  BlockIndexRow,
  EventRecord,
  NoteBlock,
  NoteKind,
  OverridePropertyKind,
  Session,
} from '@bitcobblers/wod-wiki-core';
import { KNOWN_SECTION_WIDGETS } from '@bitcobblers/wod-wiki-core';

export const SEED_SCHEMA = 10;
export const SUPPORTED_SEED_SCHEMAS = [9, SEED_SCHEMA] as const;

/** Returns true when a manifest or checkpoint schema version is supported (v9 or v10). */
export function isSupportedSeedSchema(schema: unknown): schema is 9 | typeof SEED_SCHEMA {
  return typeof schema === 'number' && (schema === 9 || schema === SEED_SCHEMA);
}
export const SEED_REGISTERED_WIDGETS = KNOWN_SECTION_WIDGETS;
export const SEED_NAMESPACE = '1b671a64-40d5-491e-99b0-da01ff1f3341';

/** Source and all current derived rows commit as one chunk. */
export interface SeedRow {
  path: string;
  content: string;
  blocks: Record<string, NoteBlock>;
  blockIndex: BlockIndexRow[];
  blockEfforts: BlockEffort[];
  blockEquipment: BlockEquipment[];
  telemetry?: { sessions: Session[]; events: EventRecord[] };
  commit?: string;
  uuid?: string;
  version?: number;
}

export type FeedOfflinePolicy = 'index-only' | 'offline-full';

export interface SeedMetricValue {
  type: string;
  value: number | string;
  unit?: string;
}

export interface SeedStatementSummary {
  blockId: string;
  effort?: string;
  equipment?: string[];
  metrics?: SeedMetricValue[];
  rounds?: number;
  timer?: string;
}

export interface SeedRecordVersionRef {
  version: number;
  commit?: string;
  sha256: string;
  recordPath: string;
  savedAt?: number;
}

export interface SeedRecordRef {
  uuid: string;
  path: string;
  recordPath?: string;
  /** Optional relative path or http(s) URL to raw portable Markdown (.md). */
  rawUrl?: string;
  commit: string;
  version: number;
  sha256: string;
  title?: string;
  date?: number;
  type?: NoteKind;
  tags?: string[];
  efforts?: string[];
  equipment?: string[];
  statements?: SeedStatementSummary[];
  versions?: SeedRecordVersionRef[];
}

export type FeedHeadCapability = 'dynamic-delta';

export interface FeedHeadNotebookDigest {
  slug: string;
  notebookId: string;
  version: number;
  indexSha256: string;
  overridesSha256?: string;
  count: number;
  pages?: number;
  latestDelta?: string;
  deltaFloor?: number;
  updatedAt?: string;
}

export interface FeedHeadManifest {
  schema: number;
  feedVersion: number;
  manifestSha256?: string;
  builtAt: string;
  capabilities?: Array<'dynamic-delta'>;
  notebooks: Record<string, FeedHeadNotebookDigest>;
}

export interface NotebookIndexPageRef {
  page: number;
  path: string;
  sha256: string;
  count: number;
  bytes?: number;
}

export interface NotebookIndexMeta {
  notebookId: string;
  slug: string;
  version: number;
  indexSha256: string;
  overridesSha256?: string;
  count: number;
  pages: NotebookIndexPageRef[];
  overrides?: NotebookOverrideEntry[];
  updatedAt?: string;
}

export interface NotebookIndexPage {
  notebookId: string;
  page: number;
  sha256?: string;
  records: SeedRecordRef[];
}

export interface NotebookIndexDelta {
  notebookId: string;
  fromVersion: number;
  toVersion: number;
  builtAt: string;
  upsert: SeedRecordRef[];
  remove: string[];
  overrides?: NotebookOverrideEntry[];
}

export interface NotebookOverrideEntry {
  kind: OverridePropertyKind;
  slug: string;
  label: string;
  rawContent: string;
  sha256?: string;
}

export interface NotebookIndexSummary {
  notebookId: string;
  label: string;
  category?: string;
  description?: string;
  indexPath: string;
  version: number;
  commit: string;
  updatedAt?: string;
  builtAt: string;
  sha256: string;
  bytes: number;
  /** Optional lightweight index size in bytes when distinct from offline bundle bytes. */
  indexBytes?: number;
  /** Optional offline chunk bundle size in bytes. */
  chunkBytes?: number;
  count: number;
  /** Total Property Note overrides scoped to this Notebook (`effort`, `equipment`, `tag`, `tag-type`). */
  overrideCount?: number;
  /** Breakdown of Property Note overrides by kind. */
  overrideCounts?: Partial<Record<OverridePropertyKind, number>>;
}

export interface NotebookIndex extends NotebookIndexSummary {
  records: SeedRecordRef[];
  /** Scoped Property Note overrides delivered by this Notebook. */
  overrides?: NotebookOverrideEntry[];
}

export type ChunkKind = 'notes';
export interface ManifestChunk {
  id: string;
  path: string;
  sha256: string;
  bytes: number;
  count: number;
  kind?: ChunkKind;
  records?: SeedRecordRef[];
}
export interface SeedManifest {
  name?: string;
  description?: string;
  repositoryUrl?: string;
  /** Optional relative path to a subscriber-facing feed README.md inside the published directory. */
  readmePath?: string;
  schema: number;
  version: number;
  versionLabel?: string;
  commit?: string;
  dirty?: boolean;
  builtAt: string;
  chunks: ManifestChunk[];
  notebooks?: NotebookIndexSummary[];
  /** Optional total index bytes across notebooks. */
  indexBytes?: number;
  /** Optional total offline chunk bytes across chunks. */
  chunkBytes?: number;
}
export type SeedPrecedenceTier = 'core' | 'community' | 'imported' | 'user';
export const SEED_PRECEDENCE_RANK: Readonly<Record<SeedPrecedenceTier, number>> = {
  core: 0,
  community: 1,
  imported: 2,
  user: 3,
};
export function seedSourceTier(sourceIdOrMetaKey?: string | null, explicitTier?: SeedPrecedenceTier): SeedPrecedenceTier {
  if (explicitTier) return explicitTier;
  if (!sourceIdOrMetaKey) return 'core';
  if (sourceIdOrMetaKey === 'user') return 'user';
  const id = sourceIdOrMetaKey.startsWith('seed:') ? sourceIdOrMetaKey.slice(5) : sourceIdOrMetaKey;
  if (id === 'core' || id === 'efforts' || id === 'equipment') return 'core';
  if (id === 'community' || id.startsWith('community-') || id === 'common') return 'community';
  return 'imported';
}
export function seedPrecedenceRank(sourceIdOrMetaKey?: string | null, explicitTier?: SeedPrecedenceTier): number {
  return SEED_PRECEDENCE_RANK[seedSourceTier(sourceIdOrMetaKey, explicitTier)];
}
export interface SeedMetaRecord {
  key: string;
  schema: number;
  seedVersion: number;
  builtAt: string;
  importedAt: number;
  chunks: Record<string, { sha256: string; version?: number; builtAt?: string; importedAt?: number; noteIds?: string[] }>;
  claim?: { owner: string; at: number } | null;
  tier?: SeedPrecedenceTier;
}
export const SEED_BROADCAST_CHANNEL = 'wodwiki.seed';
export const FEED_INDEX_META_PREFIX = 'feed:index:';
export function feedIndexMetaKey(feedId: string, notebookId: string): string {
  return `${FEED_INDEX_META_PREFIX}${feedId}:${notebookId}`;
}
export const EFFORTS_CHUNK_ID = 'efforts';
export const EQUIPMENT_CHUNK_ID = 'equipment';
export const CANVAS_CHUNK_ID = 'canvas';
export const DASHBOARDS_CHUNK_ID = 'dashboards';
export function seedMetaKey(sourceId: string): string { return `seed:${sourceId}`; }
/**
 * The feed identifier a checkpoint key names — the key's source id. The
 * checkpoint key keeps its seed spelling (`seed:<id>`, a persisted wire
 * format) and the broadcast channel keeps its own, so a feed's checkpoint
 * IS the checkpoint its id writes.
 */
export function feedIdOfMetaKey(metaKey: string): string {
  return metaKey.startsWith('seed:') ? metaKey.slice(5) : metaKey;
}
export function emptySeedMeta(key: string): SeedMetaRecord {
  return { key, schema: SEED_SCHEMA, seedVersion: 0, builtAt: '', importedAt: 0, chunks: {}, claim: null };
}
/** The notebook slug a notebook chunk id names — `notebook.<slug>`; the
 *  `_root` landing (a file directly under `markdown/notebooks/`) names no
 *  notebook. */
export function notebookSlugForChunkId(chunkId: string): string | undefined {
  const value = /^notebook\.(.+)$/.exec(chunkId)?.[1];
  return value && value !== '_root' ? value : undefined;
}
export function canvasRouteSlug(content: string): string | null {
  const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(content);
  if (fm?.[1] && !/^template:\s*canvas\s*$/m.test(fm[1])) return null;
  return fm?.[1]?.match(/^route:\s*(\S+)\s*$/m)?.[1]?.replace(/^\//, '') || null;
}
export function seedNoteSourceId(path: string, content: string, chunkId: string): string | undefined {
  const parts = path.split('/');
  const stem = (parts.at(-1) ?? '').replace(/\.md$/i, '');
  const under = parts.slice(2).map((p) => p.replace(/\.md$/i, '')).join('/');
  if (chunkId === CANVAS_CHUNK_ID) return `guides:${canvasRouteSlug(content) ?? under}`;
  if (chunkId === DASHBOARDS_CHUNK_ID) return 'dashboards';
  if (chunkId === EFFORTS_CHUNK_ID) return 'efforts';
  if (chunkId === EQUIPMENT_CHUNK_ID) return 'equipment';
  if (chunkId.startsWith('notebook.')) {
    const slug = notebookSlugForChunkId(chunkId);
    // `under` is `<slug>/<item>` or `<slug>/<date>/<item>` — one notebook
    // source-id shape for plain and dated notebooks alike.
    return !slug ? 'notebook:_root' : stem.toLowerCase() === 'readme' ? `notebook:${slug}` : `notebook:${under}`;
  }
  return undefined;
}
