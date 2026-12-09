import {
  notebookSlugFromId,
  toNotebookId,
  type Note,
  type NoteKind,
  type NoteRevision,
  type NoteUpstreamStatus,
  type ScopedPropertyOverride,
  type Tag,
  type TagContribution,
  type TagTypeRecord,
} from '@bitcobblers/wod-wiki-core';
import {
  documentToEffort,
  documentToEquipment,
  documentToTag,
  parseEffortFile,
  parseEquipmentFile,
} from '@bitcobblers/wod-wiki-lang';
import type { IStorage, IStorageTransaction } from '@bitcobblers/wod-wiki-storage';
import { readFrontmatterMeta } from '../exchange';
import { makeScopedOverrideId } from '../notebook/propertyInheritance';
import { snapshotNoteRevisionIfHasSessionsInTx } from '../notebook/schedule';
import {
  FEED_INDEX_META_PREFIX,
  emptySeedMeta,
  notebookSlugForChunkId,
  seedMetaKey,
  seedPrecedenceRank,
  type FeedOfflinePolicy,
  type NotebookOverrideEntry,
  type SeedMetaRecord,
} from '../seed/contract';

export const FEED_SUBSCRIPTIONS_META_KEY = 'feed:subscriptions';
export const FEED_REGISTRY_META_KEY = 'feed:registry';

export interface FeedSubscriptionEntry {
  subscribed: boolean;
  notebookIds?: string[] | null;
  offlinePolicy?: FeedOfflinePolicy;
  offlineNotebookIds?: string[];
  autoSync?: boolean;
  checkedAt?: number | null;
  hidden?: boolean;
  url?: string;
  name?: string;
  updatedAt: number;
}

export interface FeedSubscriptionsMetaRecord {
  key: typeof FEED_SUBSCRIPTIONS_META_KEY;
  entries: Record<string, FeedSubscriptionEntry>;
  migratedFromLocalStorage?: boolean;
}

export interface RegisteredCustomFeedEntry {
  id: string;
  label: string;
  url: string;
  repositoryUrl?: string;
  addedAt?: number;
}

export interface FeedRegistryMetaRecord {
  key: typeof FEED_REGISTRY_META_KEY;
  customFeeds: RegisteredCustomFeedEntry[];
  hiddenFeedIds: string[];
  updatedAt: number;
  migratedFromLocalStorage?: boolean;
}

export interface RemoveSeedSourceResult {
  deleted: number;
  preservedPinned: number;
}

export type RetentionNote = Note & {
  retention?: 'indexed' | 'cached' | 'schedule-pinned' | 'session-pinned';
  upstreamStatus?: NoteUpstreamStatus;
};

async function noteHasSessions(tx: IStorageTransaction, noteId: string): Promise<boolean> {
  const sessionStore = tx.readonly('sessions');
  try {
    if (typeof sessionStore.countFromIndex === 'function') {
      return (await sessionStore.countFromIndex('by-note', noteId)) > 0;
    }
    const rows = await sessionStore.getAllFromIndex('by-note', noteId);
    return rows.length > 0;
  } catch {
    const all = await sessionStore.getAll();
    return all.some((s) => s.noteId === noteId);
  }
}

async function noteHasScheduleItems(tx: IStorageTransaction, noteId: string): Promise<boolean> {
  try {
    const schedStore = tx.readonly('schedule_items');
    if (typeof schedStore.countFromIndex === 'function') {
      return (await schedStore.countFromIndex('by-note', noteId)) > 0;
    }
    const rows = await schedStore.getAllFromIndex('by-note', noteId);
    return rows.length > 0;
  } catch {
    try {
      const all = await tx.readonly('schedule_items').getAll();
      return all.some((s) => s.noteId === noteId);
    } catch {
      return false;
    }
  }
}

/**
 * Remove one seed/feed source's imported notes, tags, index rows, bundled
 * definitions (falling back to the next highest-precedence checkpoint),
 * property overrides, and checkpoint record. User-authored notes and
 * pinned feed notes (`retention` `'session-pinned'` or `'schedule-pinned'`,
 * or attached `sessions` / `schedule_items` rows) are never deleted.
 */
export async function removeSeedSourceContent(
  storage: IStorage,
  meta: SeedMetaRecord,
): Promise<RemoveSeedSourceResult> {
  return storage.transaction(
    [
      'notes',
      'attachments',
      'tags',
      'note_tags',
      'block_index',
      'block_efforts',
      'block_equipment',
      'page_notes',
      'schedule_items',
      'efforts',
      'equipment',
      'property_overrides',
      'sessions',
      'meta',
    ],
    'readwrite',
    async (tx) => {
      const removedSourceId = meta.key.startsWith('seed:') ? meta.key.slice(5) : meta.key;
      const chunkKeys = Object.keys(meta.chunks);
      const isWholeFeedSweep = chunkKeys.length === 0 || Object.values(meta.chunks).length > 0;

      const targetIds = new Set<string>();
      const legacyChunks: string[] = [];
      for (const [chunkId, chunk] of Object.entries(meta.chunks)) {
        if (chunk.noteIds?.length) {
          for (const id of chunk.noteIds) targetIds.add(id);
        } else {
          legacyChunks.push(chunkId);
        }
      }
      const allNotes = (legacyChunks.length || isWholeFeedSweep)
        ? await tx.readwrite('notes').getAll()
        : [];
      if (legacyChunks.length) {
        for (const note of allNotes) {
          if (note.seedOrigin === 'seed' && note.seedChunkId && legacyChunks.includes(note.seedChunkId)) {
            targetIds.add(note.id);
          }
        }
      }
      if (isWholeFeedSweep) {
        for (const note of allNotes) {
          const rNote = note as RetentionNote;
          if (
            note.seedOrigin === 'seed' &&
            note.feedSourceId === removedSourceId &&
            (chunkKeys.length === 0 ||
              rNote.retention === 'indexed' ||
              rNote.retention === 'cached' ||
              rNote.retention === 'schedule-pinned' ||
              rNote.retention === 'session-pinned')
          ) {
            targetIds.add(note.id);
          }
        }
      }

      const metaStore = tx.readwrite('meta');
      const otherCheckpoints: Array<{
        key: string;
        sourceId: string;
        rank: number;
        meta: SeedMetaRecord;
        noteIds: Set<string>;
      }> = [];
      const indexKeysToDelete: string[] = [];
      const indexPrefix = `${FEED_INDEX_META_PREFIX}${removedSourceId}:`;
      for (const row of await metaStore.getAll()) {
        const key = (row as { key?: unknown } | undefined)?.key;
        if (typeof key === 'string' && key.startsWith(indexPrefix)) {
          indexKeysToDelete.push(key);
        }
        const other = row as unknown as SeedMetaRecord | undefined;
        if (!other || typeof other.key !== 'string' || !other.key.startsWith('seed:') || other.key === meta.key) {
          continue;
        }
        const noteIds = new Set<string>();
        for (const chunk of Object.values(other.chunks ?? {})) {
          for (const id of chunk.noteIds ?? []) noteIds.add(id);
        }
        otherCheckpoints.push({
          key: other.key,
          sourceId: other.key.slice(5),
          rank: seedPrecedenceRank(other.key, other.tier),
          meta: other,
          noteIds,
        });
      }
      otherCheckpoints.sort((a, b) => b.rank - a.rank);
      const isClaimedByOther = (noteId: string): boolean => otherCheckpoints.some((cp) => cp.noteIds.has(noteId));

      const notes = tx.readwrite('notes');
      let deleted = 0;
      let preservedPinned = 0;
      const removedPaths = new Set<string>();
      const touchedTagIds = new Set<string>();

      for (const id of targetIds) {
        if (isClaimedByOther(id)) continue;
        const note = (await notes.get(id)) as RetentionNote | undefined;
        if (!note || note.seedOrigin !== 'seed') continue;
        const ownedByFeedStamp =
          note.feedSourceId === removedSourceId &&
          (chunkKeys.length === 0 ||
            note.retention === 'indexed' ||
            note.retention === 'cached' ||
            note.retention === 'schedule-pinned' ||
            note.retention === 'session-pinned');
        if (!ownedByFeedStamp && note.seedChunkId && !meta.chunks[note.seedChunkId]) continue;

        const outcome = await deleteOrPreserveFeedNote(
          tx,
          note,
          'unsubscribed',
          touchedTagIds,
          removedPaths,
        );
        if (outcome === 'pinned') preservedPinned++;
        else deleted++;
      }

      await pruneOrphanTags(tx, touchedTagIds);

      const defFamilies = [
        { storeName: 'efforts' as const, familyPathPrefix: 'markdown/efforts/', parse: parseEffortFile },
        { storeName: 'equipment' as const, familyPathPrefix: 'markdown/equipment/', parse: parseEquipmentFile },
      ];
      for (const { storeName, familyPathPrefix, parse } of defFamilies) {
        const store = tx.readwrite(storeName);
        for (const row of await store.getAll()) {
          if (row.registrySource !== 'bundled') continue;
          const owned =
            row.sourceId === removedSourceId ||
            (row.ownerNoteId !== undefined && targetIds.has(row.ownerNoteId) && (!row.sourceId || row.sourceId === storeName)) ||
            (row.sourcePath !== undefined && row.sourcePath.startsWith(familyPathPrefix) && removedPaths.has(row.sourcePath));
          if (!owned) continue;

          let restored = false;
          for (const cp of otherCheckpoints) {
            const candidateIds = cp.meta.chunks?.[storeName]?.noteIds ?? [];
            for (const candidateId of candidateIds) {
              const candidateNote = await notes.get(candidateId);
              if (!candidateNote || candidateNote.seedOrigin !== 'seed') continue;
              const parsed = parse(candidateNote.rawContent);
              if (parsed && parsed.slug === row.slug) {
                await (store as unknown as { put(v: unknown): Promise<unknown> }).put({
                  ...parsed,
                  registrySource: 'bundled' as const,
                  ownerNoteId: candidateNote.id,
                  sourceId: cp.sourceId,
                  feedSourceId: cp.sourceId,
                  sourcePath: candidateNote.sourcePath ?? '',
                });
                restored = true;
                break;
              }
            }
            if (restored) break;
          }
          if (!restored) await store.delete(row.slug);
        }
      }

      try {
        const overrideStore = tx.readwrite('property_overrides');
        for (const ov of await overrideStore.getAll()) {
          if (ov.seedOrigin === 'seed' && ov.feedSourceId === removedSourceId) {
            await overrideStore.delete(ov.id);
          }
        }
      } catch {
        // Optional store
      }

      for (const idxKey of indexKeysToDelete) {
        await metaStore.delete(idxKey);
      }
      await metaStore.delete(meta.key);
      return { deleted, preservedPinned };
    },
  );
}

async function pruneOrphanTags(
  tx: IStorageTransaction,
  touchedTagIds: ReadonlySet<string>,
): Promise<void> {
  if (touchedTagIds.size === 0) return;
  const notes = tx.readwrite('notes');
  const noteTags = tx.readwrite('note_tags');
  const tagsStore = tx.readwrite('tags');
  for (const tagId of touchedTagIds) {
    const remainingLinks = await noteTags.countFromIndex('by-tag', tagId);
    if (remainingLinks > 0) continue;
    const tag = await tagsStore.get(tagId);
    if (!tag) continue;
    if (tag.contributions && tag.contributions.length > 0) continue;
    const refNote = await notes.get(`t/${tag.type ?? 'tag'}/${tag.label}`);
    if (refNote) continue;
    await tagsStore.delete(tagId);
  }
}

async function deleteOrPreserveFeedNote(
  tx: IStorageTransaction,
  note: RetentionNote,
  upstreamStatus: 'unsubscribed' | 'removed',
  touchedTagIds: Set<string>,
  removedPaths?: Set<string>,
): Promise<'deleted' | 'pinned'> {
  const notes = tx.readwrite('notes');
  const hasSessions = await noteHasSessions(tx, note.id);
  const isSessionPinned = note.retention === 'session-pinned' || hasSessions;
  const hasSchedules = !isSessionPinned && (await noteHasScheduleItems(tx, note.id));
  const isSchedulePinned = note.retention === 'schedule-pinned' || hasSchedules;

  if (isSessionPinned || isSchedulePinned) {
    await notes.put({
      ...note,
      retention: isSessionPinned ? 'session-pinned' : 'schedule-pinned',
      upstreamStatus,
    } as RetentionNote);
    return 'pinned';
  }

  if (note.sourcePath && removedPaths) removedPaths.add(note.sourcePath);
  await notes.delete(note.id);

  const attachments = tx.readwrite('attachments');
  for (const attachment of await attachments.getAllFromIndex('by-note', note.id)) {
    await attachments.delete(attachment.id);
  }
  const noteTags = tx.readwrite('note_tags');
  for (const link of await noteTags.getAllFromIndex('by-note', note.id)) {
    touchedTagIds.add(link.tagId);
    await noteTags.delete(link.id);
  }
  const blockIndex = tx.readwrite('block_index');
  for (const row of await blockIndex.getAllFromIndex('by-note', note.id)) await blockIndex.delete(row.id);
  const blockEfforts = tx.readwrite('block_efforts');
  for (const row of await blockEfforts.getAllFromIndex('by-note', note.id)) await blockEfforts.delete(row.id);
  const blockEquipment = tx.readwrite('block_equipment');
  for (const row of await blockEquipment.getAllFromIndex('by-note', note.id)) await blockEquipment.delete(row.id);
  const pageNotes = tx.readwrite('page_notes');
  for (const link of await pageNotes.getAllFromIndex('by-note', note.id)) await pageNotes.delete(link.id);
  return 'deleted';
}

export async function removeFeedSourceContentById(
  storage: IStorage,
  sourceId: string,
): Promise<RemoveSeedSourceResult> {
  const meta = (await storage.readonly('meta').get(seedMetaKey(sourceId))) as SeedMetaRecord | undefined;
  return removeSeedSourceContent(storage, meta ?? emptySeedMeta(seedMetaKey(sourceId)));
}

/**
 * Remove one notebook's cached notes and cached index from `storage` for a feed,
 * preserving any `session-pinned` or `sessions`-attached notes and stamping them
 * `upstreamStatus: 'unsubscribed'`.
 */
export async function removeFeedNotebookContent(
  storage: IStorage,
  feedId: string,
  chunkId: string,
): Promise<RemoveSeedSourceResult> {
  const nbSlug = notebookSlugForChunkId(chunkId) ?? notebookSlugFromId(chunkId);
  const targetNbId = nbSlug ? toNotebookId(nbSlug) : undefined;
  return storage.transaction(
    ['notes', 'attachments', 'tags', 'note_tags', 'block_index', 'block_efforts', 'block_equipment', 'page_notes', 'schedule_items', 'sessions', 'property_overrides', 'meta'],
    'readwrite',
    async (tx) => {
      const notes = tx.readwrite('notes');
      const allNotes = await notes.getAll();
      let deleted = 0;
      let preservedPinned = 0;
      const touchedTagIds = new Set<string>();

      for (const rawNote of allNotes) {
        const note = rawNote as RetentionNote;
        if (note.seedOrigin !== 'seed') continue;
        if (note.feedSourceId !== feedId || note.seedChunkId !== chunkId) continue;
        const outcome = await deleteOrPreserveFeedNote(tx, note, 'unsubscribed', touchedTagIds);
        if (outcome === 'pinned') preservedPinned++;
        else deleted++;
      }

      if (targetNbId) {
        try {
          const overrideStore = tx.readwrite('property_overrides');
          for (const ov of await overrideStore.getAllFromIndex('by-notebook', targetNbId)) {
            if (ov.seedOrigin === 'seed' && ov.feedSourceId === feedId) {
              await overrideStore.delete(ov.id);
            }
          }
        } catch {
          // Optional index or store on lightweight test doubles
        }
      }

      await pruneOrphanTags(tx, touchedTagIds);
      await tx.readwrite('meta').delete(`${FEED_INDEX_META_PREFIX}${feedId}:${chunkId}`);
      return { deleted, preservedPinned };
    },
  );
}

function tagContributionsFromParsed(parsed: {
  metrics: Record<string, string | number | readonly string[]>;
  summaries: Record<string, string>;
  widgets?: Record<string, string>;
  tags: string[];
  functions: string[];
}): TagContribution[] {
  const contributions: TagContribution[] = [];
  for (const [mKey, mVal] of Object.entries(parsed.metrics)) {
    if (typeof mVal !== 'string' && typeof mVal !== 'number') continue;
    const strVal = String(mVal).trim();
    const qtyMatch = strVal.match(/^([+-]?\d+(?:\.\d+)?)\s*([A-Za-z%/][\w%/.-]*)$/);
    if (qtyMatch) {
      contributions.push({ kind: 'metric', type: mKey, value: Number(qtyMatch[1]), unit: qtyMatch[2] });
    } else {
      contributions.push({ kind: 'metric', type: mKey, value: mVal });
    }
  }
  for (const [sKey, sExpr] of Object.entries(parsed.summaries)) {
    contributions.push({ kind: 'metric', type: `summaries.${sKey}`, value: sExpr });
  }
  for (const [wKey, wSpec] of Object.entries(parsed.widgets ?? {})) {
    contributions.push({ kind: 'metric', type: `widgets.${wKey}`, value: wSpec });
  }
  for (const tSlug of parsed.tags) {
    contributions.push({ kind: 'tag', slug: tSlug });
  }
  for (const fnName of parsed.functions) {
    contributions.push({ kind: 'function', name: fnName });
  }
  return contributions;
}

/**
 * Ingest lightweight per-notebook Property Note overrides from a `NotebookIndex`
 * into `property_overrides` (works in both `index-only` and `offline-full` modes).
 * User-origin overrides are never overwritten, and stale seed overrides for that
 * `(feedId, notebookId)` are pruned cleanly.
 */
export async function applyNotebookIndexOverrides(
  storage: IStorage,
  input: {
    feedId: string;
    notebookId: string;
    overrides?: readonly NotebookOverrideEntry[];
    importedAt?: number;
  },
): Promise<{ upserted: number; deleted: number }> {
  const nbSlug = notebookSlugForChunkId(input.notebookId) ?? notebookSlugFromId(input.notebookId);
  if (!nbSlug) return { upserted: 0, deleted: 0 };
  const scope = toNotebookId(nbSlug);
  const now = input.importedAt ?? Date.now();
  const entries = input.overrides ?? [];

  return storage.transaction(['property_overrides'], 'readwrite', async (tx) => {
    const store = tx.readwrite('property_overrides');
    let existing: ScopedPropertyOverride[];
    try {
      existing = await store.getAllFromIndex('by-notebook', scope);
    } catch {
      existing = (await store.getAll()).filter((ov) => ov.notebookId === scope);
    }
    const existingById = new Map(existing.map((ov) => [ov.id, ov]));
    const wantedIds = new Set<string>();
    const toPut: ScopedPropertyOverride[] = [];

    for (const entry of entries) {
      const cleanSlug = entry.slug.trim().toLowerCase();
      if (!cleanSlug) continue;
      const ovId = makeScopedOverrideId(scope, entry.kind, cleanSlug);
      wantedIds.add(ovId);
      const prior = existingById.get(ovId);
      // User-origin overrides are untouchable on feed sync.
      if (prior && prior.seedOrigin !== 'seed') continue;

      const ownerNoteId = `override/${nbSlug}/${entry.kind}/${cleanSlug}`;
      let payload: Record<string, unknown> | undefined;
      let label = entry.label || cleanSlug;

      if (entry.kind === 'effort') {
        const parsed = documentToEffort(entry.rawContent);
        if (parsed.errors.length === 0) {
          label = parsed.effort.label || label;
          payload = {
            ...parsed.effort,
            slug: cleanSlug,
            label,
            ownerNoteId,
            sourceId: scope,
          } as unknown as Record<string, unknown>;
        }
      } else if (entry.kind === 'equipment') {
        const parsed = documentToEquipment(entry.rawContent);
        if (parsed.errors.length === 0) {
          label = parsed.equipment.label || label;
          payload = {
            ...parsed.equipment,
            slug: cleanSlug,
            label,
            ownerNoteId,
            sourceId: scope,
          } as unknown as Record<string, unknown>;
        }
      } else if (entry.kind === 'tag') {
        const parsed = documentToTag(entry.rawContent, 'tag');
        if (parsed.errors.length === 0) {
          const resolvedCat = parsed.tag.category || 'tag';
          label = parsed.tag.label || label;
          const tagRow: Tag = {
            id: parsed.tag.id || `${input.feedId}:${ownerNoteId}`,
            label: cleanSlug,
            ...(resolvedCat !== 'tag' ? { type: resolvedCat } : {}),
            contributions: tagContributionsFromParsed(parsed.tag),
            createdAt: now,
          };
          payload = tagRow as unknown as Record<string, unknown>;
        }
      } else {
        const parsed = documentToTag(entry.rawContent, 'tag');
        const fm = readFrontmatterMeta(entry.rawContent);
        const contributions = tagContributionsFromParsed(parsed.tag);
        label = (typeof fm['label'] === 'string' && fm['label'].trim()) || label;
        const ttRow: TagTypeRecord = {
          id: `${input.feedId}:${ownerNoteId}`,
          name: cleanSlug,
          label,
          ...(typeof fm['color'] === 'string' && fm['color'].trim() ? { color: fm['color'].trim() } : {}),
          ...(contributions.length > 0 ? { contributions } : {}),
          createdAt: now,
        };
        payload = ttRow as unknown as Record<string, unknown>;
      }

      toPut.push({
        id: ovId,
        notebookId: scope,
        kind: entry.kind,
        slug: cleanSlug,
        label,
        ownerNoteId,
        rawContent: entry.rawContent,
        ...(payload ? { payload } : {}),
        seedOrigin: 'seed',
        feedSourceId: input.feedId,
        updatedAt: now,
      });
    }

    if (toPut.length > 0) {
      await store.putMany(toPut);
    }

    let deleted = 0;
    for (const prior of existing) {
      if (
        prior.seedOrigin === 'seed' &&
        prior.feedSourceId === input.feedId &&
        prior.notebookId === scope &&
        !wantedIds.has(prior.id)
      ) {
        await store.delete(prior.id);
        deleted++;
      }
    }

    return { upserted: toPut.length, deleted };
  });
}

/**
 * Reconcile locally cached notes for an index-only feed notebook when the
 * upstream index changes: removes disappeared unpinned cached notes and stamps
 * any `session-pinned` / `sessions`-attached copies with `upstreamStatus: 'removed'`.
 */
export async function reconcileRemovedFeedRecords(
  storage: IStorage,
  feedId: string,
  notebookId: string,
  liveUuids: ReadonlySet<string>,
): Promise<RemoveSeedSourceResult> {
  return storage.transaction(
    ['notes', 'attachments', 'tags', 'note_tags', 'block_index', 'block_efforts', 'block_equipment', 'page_notes', 'schedule_items', 'sessions'],
    'readwrite',
    async (tx) => {
      const notes = tx.readwrite('notes');
      const allNotes = await notes.getAll();
      let deleted = 0;
      let preservedPinned = 0;
      const touchedTagIds = new Set<string>();

      for (const rawNote of allNotes) {
        const note = rawNote as RetentionNote;
        if (note.seedOrigin !== 'seed') continue;
        if (note.feedSourceId !== feedId || note.seedChunkId !== notebookId) continue;
        if (liveUuids.has(note.id)) continue;
        const outcome = await deleteOrPreserveFeedNote(tx, note, 'removed', touchedTagIds);
        if (outcome === 'pinned') preservedPinned++;
        else deleted++;
      }

      await pruneOrphanTags(tx, touchedTagIds);
      return { deleted, preservedPinned };
    },
  );
}

/**
 * Remove or preserve-if-pinned a specific list of feed Note UUIDs (used by
 * T1 `NotebookIndexDelta.remove` processing).
 */
export async function reconcileRemovedFeedNoteIdsInTx(
  tx: IStorageTransaction,
  feedId: string,
  notebookId: string,
  removeIds: readonly string[],
): Promise<{ deleted: number; preservedPinned: number }> {
  if (removeIds.length === 0) return { deleted: 0, preservedPinned: 0 };
  const notes = tx.readwrite('notes');
  const touchedTagIds = new Set<string>();
  let deleted = 0;
  let preservedPinned = 0;

  for (const id of removeIds) {
    const note = (await notes.get(id)) as RetentionNote | undefined;
    if (!note || note.seedOrigin !== 'seed') continue;
    if (note.feedSourceId !== feedId) continue;
    if (note.seedChunkId && note.seedChunkId !== notebookId && note.notebookId !== notebookId) continue;
    const outcome = await deleteOrPreserveFeedNote(tx, note, 'removed', touchedTagIds);
    if (outcome === 'pinned') preservedPinned++;
    else deleted++;
  }

  await pruneOrphanTags(tx, touchedTagIds);
  return { deleted, preservedPinned };
}

export interface AdvanceFeedNoteVersionInput {
  version: number;
  title?: string;
  type?: NoteKind;
  tags?: string[];
  date?: number;
  commit?: string;
  upstreamStatus?: NoteUpstreamStatus;
  notebookId?: string;
  seedChunkId?: string;
  sourceId?: string;
  sourcePath?: string;
  feedSourceId?: string;
}

export interface AdvanceFeedNoteVersionResult {
  note: RetentionNote;
  snapshotted: boolean;
  revision?: NoteRevision;
  changed: boolean;
}

/**
 * Decision-5 out-of-phase update helper: when advancing an existing feed Note
 * from `v1` to `v2`, if local `sessions` exist for `noteId`, snapshot `v1`
 * into `note_revisions` (`snapshotNoteRevisionIfHasSessionsInTx`) before
 * advancing `Note.sourceRevision` to `v2` (leaving `bodyVersion` at `v1` if
 * body stays lazy until opened).
 */
export async function advanceFeedNoteRevisionInTx(
  tx: IStorageTransaction,
  existing: RetentionNote,
  incoming: AdvanceFeedNoteVersionInput,
  now = Date.now(),
): Promise<AdvanceFeedNoteVersionResult> {
  const currentUpstreamVersion = existing.seedVersion ?? existing.sourceRevision;
  const isAdvancing = incoming.version > currentUpstreamVersion;
  let snapshot: NoteRevision | undefined;
  if (isAdvancing) {
    snapshot = await snapshotNoteRevisionIfHasSessionsInTx(tx, existing, now);
  }

  const hasLocalBody = existing.retention !== 'indexed' && existing.rawContent.length > 0;
  const nextBodyVersion = isAdvancing
    ? (hasLocalBody ? (existing.bodyVersion ?? currentUpstreamVersion) : undefined)
    : existing.bodyVersion;

  const nextSourceRevision = isAdvancing
    ? Math.max(existing.sourceRevision + 1, incoming.version)
    : existing.sourceRevision;
  const nextSeedVersion = Math.max(existing.seedVersion ?? 0, incoming.version);
  const nextBlocks =
    nextSourceRevision !== existing.sourceRevision
      ? Object.fromEntries(
          Object.entries(existing.blocks ?? {}).map(([blockId, block]) => [
            blockId,
            { ...block, sourceRevision: nextSourceRevision },
          ]),
        )
      : existing.blocks;
  const nextTitle = incoming.title ?? existing.title;
  const nextType = incoming.type ?? existing.type ?? 'note';
  const nextTags = incoming.tags !== undefined ? [...incoming.tags] : existing.tags;
  const nextDate = incoming.date !== undefined ? incoming.date : existing.date;
  const nextCommit = incoming.commit !== undefined && incoming.commit !== ''
    ? incoming.commit
    : existing.seedCommit;
  const nextUpstreamStatus = incoming.upstreamStatus ?? 'live';

  const updated: RetentionNote = {
    ...existing,
    title: nextTitle,
    type: nextType,
    blocks: nextBlocks,
    ...(nextTags !== undefined ? { tags: nextTags } : {}),
    ...(nextDate !== undefined ? { date: nextDate } : {}),
    sourceRevision: nextSourceRevision,
    seedVersion: nextSeedVersion,
    ...(nextCommit ? { seedCommit: nextCommit } : {}),
    ...(incoming.notebookId ? { notebookId: incoming.notebookId, notebookIds: [incoming.notebookId] } : {}),
    ...(incoming.seedChunkId ? { seedChunkId: incoming.seedChunkId } : {}),
    ...(incoming.sourceId ? { sourceId: incoming.sourceId } : {}),
    ...(incoming.sourcePath ? { sourcePath: incoming.sourcePath } : {}),
    ...(incoming.feedSourceId ? { feedOrigin: 'feed' as const, feedSourceId: incoming.feedSourceId } : {}),
    upstreamStatus: nextUpstreamStatus,
  };

  if (nextBodyVersion !== undefined) {
    updated.bodyVersion = nextBodyVersion;
  } else {
    delete updated.bodyVersion;
  }

  const changed =
    existing.sourceRevision !== updated.sourceRevision ||
    existing.bodyVersion !== updated.bodyVersion ||
    existing.seedVersion !== updated.seedVersion ||
    existing.title !== updated.title ||
    existing.type !== updated.type ||
    existing.date !== updated.date ||
    existing.seedCommit !== updated.seedCommit ||
    existing.upstreamStatus !== updated.upstreamStatus ||
    JSON.stringify(existing.tags ?? []) !== JSON.stringify(updated.tags ?? []);

  return {
    note: updated,
    snapshotted: Boolean(snapshot),
    ...(snapshot ? { revision: snapshot } : {}),
    changed,
  };
}

/**
 * Standalone transactional Decision-5 update helper advancing `noteId` to
 * `incoming.version` while snapshotting any prior Session-bearing version
 * into `note_revisions`.
 */
export async function advanceFeedNoteRevision(
  storage: IStorage,
  noteId: string,
  incoming: AdvanceFeedNoteVersionInput,
  now = Date.now(),
): Promise<AdvanceFeedNoteVersionResult | undefined> {
  return storage.transaction(['notes', 'note_revisions', 'sessions'], 'readwrite', async (tx) => {
    const notesStore = tx.readwrite('notes');
    const existing = (await notesStore.get(noteId)) as RetentionNote | undefined;
    if (!existing) return undefined;
    const isUserOwned = existing.seedOrigin !== 'seed' && existing.feedOrigin !== 'feed' && !existing.retention;
    if (isUserOwned) {
      return { note: existing, snapshotted: false, changed: false };
    }
    const res = await advanceFeedNoteRevisionInTx(tx, existing, incoming, now);
    if (res.changed) {
      await notesStore.put(res.note);
    }
    return res;
  });
}

export async function readFeedRegistryHeadless(storage: IStorage): Promise<FeedRegistryMetaRecord> {
  const row = (await storage.readonly('meta').get(FEED_REGISTRY_META_KEY)) as
    | FeedRegistryMetaRecord
    | undefined;
  return {
    key: FEED_REGISTRY_META_KEY,
    customFeeds: Array.isArray(row?.customFeeds) ? [...row.customFeeds] : [],
    hiddenFeedIds: Array.isArray(row?.hiddenFeedIds) ? [...row.hiddenFeedIds] : [],
    updatedAt: typeof row?.updatedAt === 'number' ? row.updatedAt : 0,
    ...(row?.migratedFromLocalStorage ? { migratedFromLocalStorage: true } : {}),
  };
}

export async function writeFeedRegistryHeadless(
  storage: IStorage,
  next: Omit<FeedRegistryMetaRecord, 'key'>,
): Promise<FeedRegistryMetaRecord> {
  const record: FeedRegistryMetaRecord = {
    key: FEED_REGISTRY_META_KEY,
    customFeeds: next.customFeeds,
    hiddenFeedIds: next.hiddenFeedIds,
    updatedAt: next.updatedAt,
    ...(next.migratedFromLocalStorage ? { migratedFromLocalStorage: true } : {}),
  };
  await storage.transaction(['meta'], 'readwrite', async (tx) => {
    await tx.readwrite('meta').put(record as unknown as Record<string, unknown>);
  });
  return record;
}

async function readFeedSubscriptionsMap(storage: IStorage): Promise<Record<string, FeedSubscriptionEntry>> {
  const row = (await storage.readonly('meta').get(FEED_SUBSCRIPTIONS_META_KEY)) as
    | FeedSubscriptionsMetaRecord
    | undefined;
  return { ...(row?.entries ?? {}) };
}

async function writeFeedSubscriptionEntry(
  storage: IStorage,
  sourceId: string,
  entry: FeedSubscriptionEntry,
): Promise<void> {
  await storage.transaction(['meta'], 'readwrite', async (tx) => {
    const metaStore = tx.readwrite('meta');
    const existing = (await metaStore.get(FEED_SUBSCRIPTIONS_META_KEY)) as
      | FeedSubscriptionsMetaRecord
      | undefined;
    const entries = { ...(existing?.entries ?? {}), [sourceId]: entry };
    await metaStore.put({
      key: FEED_SUBSCRIPTIONS_META_KEY,
      entries,
      ...(existing?.migratedFromLocalStorage ? { migratedFromLocalStorage: true } : {}),
    } as unknown as Record<string, unknown>);
  });
}

export async function listFeedSubscriptionsHeadless(
  storage: IStorage,
): Promise<Record<string, FeedSubscriptionEntry>> {
  return readFeedSubscriptionsMap(storage);
}

export async function subscribeFeedSourceHeadless(
  storage: IStorage,
  sourceId: string,
  options?: {
    notebookIds?: string[];
    offlinePolicy?: FeedOfflinePolicy;
    autoSync?: boolean;
    url?: string;
    name?: string;
  },
): Promise<{
  sourceId: string;
  subscribed: true;
  notebookIds: string[] | null;
  offlinePolicy: FeedOfflinePolicy;
}> {
  const notebookIds = options?.notebookIds && options.notebookIds.length > 0 ? options.notebookIds : null;
  const existingMap = await readFeedSubscriptionsMap(storage);
  const prev = existingMap[sourceId];
  const offlinePolicy: FeedOfflinePolicy =
    sourceId === 'core'
      ? 'offline-full'
      : options?.offlinePolicy ?? prev?.offlinePolicy ?? 'index-only';
  await writeFeedSubscriptionEntry(storage, sourceId, {
    ...prev,
    subscribed: true,
    notebookIds,
    offlinePolicy,
    ...(options?.autoSync !== undefined ? { autoSync: options.autoSync } : {}),
    hidden: false,
    ...(options?.url ? { url: options.url } : {}),
    ...(options?.name ? { name: options.name } : {}),
    updatedAt: Date.now(),
  });
  return { sourceId, subscribed: true, notebookIds, offlinePolicy };
}

export async function unsubscribeFeedSourceHeadless(
  storage: IStorage,
  sourceId: string,
): Promise<{
  sourceId: string;
  unsubscribed: true;
  deletedNotes: number;
  deleted: number;
  preservedPinned: number;
}> {
  if (sourceId === 'core') {
    throw new Error('Core feed cannot be unsubscribed.');
  }
  const { deleted, preservedPinned } = await removeFeedSourceContentById(storage, sourceId);
  const existingMap = await readFeedSubscriptionsMap(storage);
  const prev = existingMap[sourceId];
  await writeFeedSubscriptionEntry(storage, sourceId, {
    ...prev,
    subscribed: false,
    autoSync: false,
    hidden: false,
    updatedAt: Date.now(),
  });
  return { sourceId, unsubscribed: true, deletedNotes: deleted, deleted, preservedPinned };
}

export async function deleteFeedSourceHeadless(
  storage: IStorage,
  sourceId: string,
): Promise<{
  sourceId: string;
  deleted: true;
  deletedNotes: number;
  preservedPinned: number;
}> {
  if (sourceId === 'core') {
    throw new Error('Core feed cannot be deleted.');
  }
  const { deleted, preservedPinned } = await removeFeedSourceContentById(storage, sourceId);
  const existingMap = await readFeedSubscriptionsMap(storage);
  const prev = existingMap[sourceId];
  await writeFeedSubscriptionEntry(storage, sourceId, {
    ...prev,
    subscribed: false,
    autoSync: false,
    hidden: true,
    updatedAt: Date.now(),
  });
  const registry = await readFeedRegistryHeadless(storage);
  const isCustom = registry.customFeeds.some((f) => f.id === sourceId);
  await writeFeedRegistryHeadless(storage, {
    customFeeds: isCustom ? registry.customFeeds.filter((f) => f.id !== sourceId) : registry.customFeeds,
    hiddenFeedIds: isCustom || registry.hiddenFeedIds.includes(sourceId)
      ? registry.hiddenFeedIds
      : [...registry.hiddenFeedIds, sourceId],
    updatedAt: Date.now(),
    migratedFromLocalStorage: registry.migratedFromLocalStorage,
  });
  await storage.transaction(['meta'], 'readwrite', async (tx) => {
    await tx.readwrite('meta').delete(`catalog:${sourceId}`);
  });
  return { sourceId, deleted: true, deletedNotes: deleted, preservedPinned };
}
