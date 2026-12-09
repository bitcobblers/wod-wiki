import {
  toNotebookId,
  type BlockEffort,
  type BlockEquipment,
  type BlockIndexRow,
  type Note,
  type NoteTag,
  type Tag,
} from '@bitcobblers/wod-wiki-core';
import {
  applyNotebookIndexOverrides,
  applySeedChunk,
  applySeedChunks,
  backfillFeedProvenance,
  migrateNotebookVocabulary,
  reconcileRemovedFeedRecords,
  removeFeedNotebookContent,
  removeFeedSourceContentById,
  removeSeedSourceContent,
  seedNoteId,
  snapshotNoteRevisionIfHasSessionsInTx,
  type NotebookOverrideEntry,
  type RemoveSeedSourceResult,
  type SeedChunkResult,
  type SeedChunkWrite,
  type SeedRecordRef,
  type SeedStatementSummary,
} from '@bitcobblers/wod-wiki-engine';
import type { SeedMetaRecord } from '@/types/seed';
import type { IStorage } from '@/services/storage/IStorage';
import { InMemoryStorage } from '@/services/storage/InMemoryStorage';
export type { SeedChunkWrite, SeedChunkResult, RemoveSeedSourceResult } from '@bitcobblers/wod-wiki-engine';

export interface FeedImportStorage {
  readonly storageInstance?: IStorage;
  getSeedMeta(key: string): Promise<SeedMetaRecord | undefined>;
  putSeedMeta(meta: SeedMetaRecord, expected?: SeedMetaRecord | null): Promise<void>;
  applyChunk(write: SeedChunkWrite): Promise<SeedChunkResult>;
  applyChunks?(writes: SeedChunkWrite[]): Promise<SeedChunkResult>;
  /**
   * Stamp feed provenance on notes imported before the feed stamp existed —
   * a deterministic, idempotent repair driven by the existing checkpoints.
   * Returns the number of notes stamped.
   */
  backfillFeedProvenance(): Promise<number>;
  /**
   * Migrate the retired collection/feed wire identities (chunk ids,
   * sourceIds, corpus paths, the dropped `catalog` field, note type 'feed')
   * to the notebook vocabulary. Deterministic and idempotent; runs before
   * the first notebook-vocabulary sync. Returns the number of rows rewritten.
   */
  migrateNotebookVocabulary(): Promise<number>;
  /**
   * Delete one feed's non-pinned imported rows and its checkpoint row in ONE
   * transaction. Notes with `retention === 'session-pinned'` or attached
   * `sessions` rows are preserved and stamped `upstreamStatus: 'unsubscribed'`.
   */
  removeSourceContent(meta: SeedMetaRecord): Promise<RemoveSeedSourceResult>;
  removeSourceContentById?(sourceId: string): Promise<RemoveSeedSourceResult>;
  removeNotebookContent?(feedId: string, chunkId: string): Promise<RemoveSeedSourceResult>;
  reconcileRemovedRecords?(
    feedId: string,
    notebookId: string,
    liveUuids: ReadonlySet<string>,
  ): Promise<RemoveSeedSourceResult>;
  applyNotebookIndexOverrides?(
    feedId: string,
    notebookId: string,
    overrides?: readonly NotebookOverrideEntry[],
    importedAt?: number,
  ): Promise<{ upserted: number; deleted: number }>;
  ingestNotebookMetadataBatch?(input: {
    feedId: string;
    notebookId: string;
    slug: string;
    records: readonly SeedRecordRef[];
    importedAt?: number;
  }): Promise<{ added: number; updated: number; snapshottedRevisions: number }>;
  removeFeedRecordsByUuids?(
    feedId: string,
    notebookId: string,
    uuids: readonly string[],
  ): Promise<RemoveSeedSourceResult>;
  getNoteCommits?(noteIds: string[]): Promise<Map<string, string | undefined>>;
  getMeta?<T = unknown>(key: string): Promise<T | undefined>;
  putMeta?<T = unknown>(row: T): Promise<void>;
  deleteMeta?(key: string): Promise<void>;
  getAllMeta?(): Promise<unknown[]>;
}
export class IndexedDBFeedImportStorage implements FeedImportStorage {
  // The instance is required, never defaulted: '@/services/storage' touches
  // localStorage at module load, so importing it here would make this module
  // unusable inside the feed-sync Web Worker (feedSync.worker.ts injects its
  // own IndexedDBStorage). Main-thread callers use mainThreadFeedImportStorage().
  constructor(readonly storageInstance: IStorage) {}
  async getSeedMeta(key: string): Promise<SeedMetaRecord | undefined> {
    return await this.storageInstance.readonly('meta').get(key) as SeedMetaRecord | undefined;
  }
  async getMeta<T = unknown>(key: string): Promise<T | undefined> {
    return await this.storageInstance.readonly('meta').get(key) as T | undefined;
  }
  async putMeta<T = unknown>(row: T): Promise<void> {
    await this.storageInstance.transaction(['meta'], 'readwrite', async (tx) => {
      await tx.readwrite('meta').put(row);
    });
  }
  async deleteMeta(key: string): Promise<void> {
    await this.storageInstance.transaction(['meta'], 'readwrite', async (tx) => {
      await tx.readwrite('meta').delete(key);
    });
  }
  async getAllMeta(): Promise<unknown[]> {
    return await this.storageInstance.readonly('meta').getAll();
  }
  async getNoteCommits(noteIds: string[]): Promise<Map<string, string | undefined>> {
    const notes = await this.storageInstance.readonly('notes').getMany(noteIds);
    const map = new Map<string, string | undefined>();
    for (let i = 0; i < noteIds.length; i++) {
      const note = notes[i] as { seedCommit?: string } | undefined;
      map.set(noteIds[i], note?.seedCommit);
    }
    return map;
  }
  async putSeedMeta(meta: SeedMetaRecord, expected?: SeedMetaRecord | null): Promise<void> {
    await this.storageInstance.transaction(['meta'], 'readwrite', async (tx) => {
      const store = tx.readwrite('meta');
      const current = await store.get(meta.key);
      if (expected !== undefined && JSON.stringify(current ?? null) !== JSON.stringify(expected)) throw new Error('Seed checkpoint changed during claim');
      await store.put(meta);
    });
  }
  applyChunk(write: SeedChunkWrite): Promise<SeedChunkResult> {
    return applySeedChunk(this.storageInstance, write);
  }
  applyChunks(writes: SeedChunkWrite[]): Promise<SeedChunkResult> {
    return applySeedChunks(this.storageInstance, writes);
  }
  backfillFeedProvenance(): Promise<number> {
    return backfillFeedProvenance(this.storageInstance);
  }
  migrateNotebookVocabulary(): Promise<number> {
    return migrateNotebookVocabulary(this.storageInstance);
  }
  async removeSourceContent(meta: SeedMetaRecord): Promise<RemoveSeedSourceResult> {
    return removeSeedSourceContent(this.storageInstance, meta);
  }
  async removeSourceContentById(sourceId: string): Promise<RemoveSeedSourceResult> {
    return removeFeedSourceContentById(this.storageInstance, sourceId);
  }
  async removeNotebookContent(feedId: string, chunkId: string): Promise<RemoveSeedSourceResult> {
    return removeFeedNotebookContent(this.storageInstance, feedId, chunkId);
  }
  async reconcileRemovedRecords(
    feedId: string,
    notebookId: string,
    liveUuids: ReadonlySet<string>,
  ): Promise<RemoveSeedSourceResult> {
    return reconcileRemovedFeedRecords(this.storageInstance, feedId, notebookId, liveUuids);
  }
  async applyNotebookIndexOverrides(
    feedId: string,
    notebookId: string,
    overrides?: readonly NotebookOverrideEntry[],
    importedAt?: number,
  ): Promise<{ upserted: number; deleted: number }> {
    return applyNotebookIndexOverrides(this.storageInstance, {
      feedId,
      notebookId,
      overrides,
      importedAt,
    });
  }
  async ingestNotebookMetadataBatch(input: {
    feedId: string;
    notebookId: string;
    slug: string;
    records: readonly SeedRecordRef[];
    importedAt?: number;
  }): Promise<{ added: number; updated: number; snapshottedRevisions: number }> {
    return ingestNotebookMetadataRecords(this.storageInstance, input);
  }
  async removeFeedRecordsByUuids(
    feedId: string,
    notebookId: string,
    uuids: readonly string[],
  ): Promise<RemoveSeedSourceResult> {
    return removeFeedRecordsByUuidsInStorage(this.storageInstance, feedId, notebookId, uuids);
  }
}

function titleFromRecordPath(path: string): string {
  const base = (path.split('/').at(-1) ?? path).replace(/\.md$/i, '');
  return base.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function parseIndexedTagToken(raw: string): { label: string; type?: string } | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith('notebook:') || trimmed.startsWith('notebook/')) return null;
  const colonIdx = trimmed.indexOf(':');
  if (colonIdx > 0) {
    const type = trimmed.slice(0, colonIdx).trim();
    const label = trimmed.slice(colonIdx + 1).trim();
    if (!label) return null;
    return { label, ...(type ? { type } : {}) };
  }
  return { label: trimmed };
}

function summarizeStatementText(stmts: readonly SeedStatementSummary[]): string {
  const lines: string[] = [];
  for (const stmt of stmts) {
    const parts: string[] = [];
    if (stmt.timer) parts.push(stmt.timer);
    if (stmt.rounds !== undefined) parts.push(`${stmt.rounds} rounds`);
    if (stmt.effort) parts.push(stmt.effort);
    if (stmt.metrics?.length) {
      for (const m of stmt.metrics) {
        parts.push(m.unit ? `${m.value} ${m.unit} ${m.type}` : `${m.value} ${m.type}`);
      }
    }
    if (parts.length > 0) lines.push(parts.join(' '));
  }
  return lines.join('\n');
}

async function clearRowsForNote<T>(
  store: { getAllFromIndex(idx: string, key: string): Promise<T[]>; getAll(): Promise<T[]>; delete(key: IDBValidKey): Promise<void> },
  noteId: string,
  keyOf: (row: T) => IDBValidKey | undefined,
): Promise<void> {
  let rows: T[];
  try {
    rows = await store.getAllFromIndex('by-note', noteId);
  } catch {
    rows = await store.getAll();
  }
  for (const row of rows) {
    const rec = row as unknown as Record<string, unknown> | undefined;
    if (!rec || rec['noteId'] !== noteId) continue;
    const key = keyOf(row);
    if (key !== undefined) await store.delete(key);
  }
}

/**
 * Ingest a micro-batch of Metadata-Full / Body-Lazy `SeedRecordRef` rows directly
 * into `notes` (lightweight `retention: 'indexed'` stubs with `rawContent: ''`),
 * `note_tags`, `tags`, `block_efforts`, `block_equipment`, and `block_index`.
 * Enforces Decision-5 out-of-phase revision protection when `sourceRevision`
 * advances on a Note that already has recorded `sessions`.
 */
export async function ingestNotebookMetadataRecords(
  storage: IStorage,
  input: {
    feedId: string;
    notebookId: string;
    slug: string;
    records: readonly SeedRecordRef[];
    importedAt?: number;
  },
): Promise<{ added: number; updated: number; snapshottedRevisions: number }> {
  if (input.records.length === 0) {
    return { added: 0, updated: 0, snapshottedRevisions: 0 };
  }
  const now = input.importedAt ?? Date.now();
  const canonicalNotebookId = toNotebookId(input.slug);

  // Precompute deterministic tag IDs before opening the IDB transaction so
  // native IndexedDB never auto-commits across WebCrypto microtasks.
  const tagIdByLabel = new Map<string, string>();
  for (const rec of input.records) {
    for (const rawTag of rec.tags ?? []) {
      const parsed = parseIndexedTagToken(rawTag);
      if (!parsed || tagIdByLabel.has(parsed.label)) continue;
      tagIdByLabel.set(parsed.label, await seedNoteId(`tag:${parsed.label}`));
    }
  }

  return storage.transaction(
    ['notes', 'note_revisions', 'sessions', 'block_index', 'block_efforts', 'block_equipment', 'tags', 'note_tags'],
    'readwrite',
    async (tx) => {
      const notesStore = tx.readwrite('notes');
      const blockIndexStore = tx.readwrite('block_index');
      const blockEffortsStore = tx.readwrite('block_efforts');
      const blockEquipmentStore = tx.readwrite('block_equipment');
      const tagsStore = tx.readwrite('tags');
      const noteTagsStore = tx.readwrite('note_tags');

      const noteIds = input.records.map((r) => r.uuid);
      const existingRows = await notesStore.getMany(noteIds);
      const existingById = new Map<string, Note>();
      for (let i = 0; i < noteIds.length; i++) {
        const row = existingRows[i];
        if (row) existingById.set(noteIds[i]!, row);
      }

      const allTags = tagIdByLabel.size > 0 ? await tagsStore.getAll() : [];
      const tagsByLabel = new Map(allTags.map((t) => [t.label, t]));
      const changedTags: Tag[] = [];

      let added = 0;
      let updated = 0;
      let snapshottedRevisions = 0;

      for (const rec of input.records) {
        const noteId = rec.uuid;
        const existing = existingById.get(noteId);
        if (
          existing &&
          existing.seedOrigin !== 'seed' &&
          existing.feedOrigin !== 'feed' &&
          !existing.retention
        ) {
          continue;
        }

        const incomingVersion = rec.version || 1;
        const title = rec.title?.trim() || titleFromRecordPath(rec.path);
        const itemRel = rec.path.replace(/^markdown\/notebooks\/[^/]+\//, '').replace(/\.md$/i, '');
        const sourceId = `notebook:${input.slug}/${itemRel}`;
        const createdAt = existing?.createdAt ?? rec.date ?? now;

        const hasCachedBody = Boolean(
          existing &&
          (existing.retention === 'cached' ||
            existing.retention === 'session-pinned' ||
            existing.retention === 'schedule-pinned') &&
          existing.rawContent.length > 0,
        );
        const existingUpstreamVersion = existing
          ? (existing.seedVersion ?? existing.bodyVersion ?? existing.sourceRevision)
          : 0;
        const isOutOfPhaseAdvance = Boolean(existing && existingUpstreamVersion < incomingVersion);

        if (isOutOfPhaseAdvance && existing) {
          const snap = await snapshotNoteRevisionIfHasSessionsInTx(tx, existing, now);
          if (snap) snapshottedRevisions += 1;
        }

        const alreadyUpToDateBody = Boolean(
          hasCachedBody &&
          existing &&
          existingUpstreamVersion === incomingVersion &&
          (existing.bodyVersion === undefined || existing.bodyVersion >= incomingVersion),
        );

        const nextBodyVersion = hasCachedBody && existing
          ? (existing.bodyVersion ?? existingUpstreamVersion)
          : undefined;

        const nextSourceRevision = existing
          ? isOutOfPhaseAdvance
            ? Math.max(existing.sourceRevision + 1, incomingVersion)
            : Math.max(existing.sourceRevision, incomingVersion)
          : incomingVersion;
        const nextBlocks = hasCachedBody && existing
          ? isOutOfPhaseAdvance
            ? Object.fromEntries(
                Object.entries(existing.blocks).map(([k, blk]) => [
                  k,
                  { ...blk, sourceRevision: nextSourceRevision },
                ]),
              )
            : existing.blocks
          : {};
        const nextNote: Note = {
          id: noteId,
          title,
          rawContent: hasCachedBody && existing ? existing.rawContent : '',
          sourceRevision: nextSourceRevision,
          blocks: nextBlocks,
          ...(rec.date !== undefined ? { date: rec.date } : existing?.date !== undefined ? { date: existing.date } : {}),
          createdAt,
          type: rec.type ?? existing?.type ?? 'note',
          ...(rec.tags ? { tags: [...rec.tags] } : existing?.tags ? { tags: [...existing.tags] } : {}),
          notebookId: canonicalNotebookId,
          notebookIds: [canonicalNotebookId],
          sourceId,
          sourcePath: rec.path,
          feedOrigin: 'feed',
          feedSourceId: input.feedId,
          seedOrigin: 'seed',
          seedChunkId: input.notebookId,
          seedVersion: incomingVersion,
          ...(rec.commit ? { seedCommit: rec.commit } : existing?.seedCommit ? { seedCommit: existing.seedCommit } : {}),
          retention: hasCachedBody && existing ? existing.retention : 'indexed',
          ...(nextBodyVersion !== undefined ? { bodyVersion: nextBodyVersion } : {}),
          upstreamStatus: 'live',
        };

        await notesStore.put(nextNote);
        if (!existing) added += 1;
        else if (
          existing.sourceRevision !== nextNote.sourceRevision ||
          existing.title !== nextNote.title ||
          existing.type !== nextNote.type ||
          existing.upstreamStatus !== nextNote.upstreamStatus ||
          JSON.stringify(existing.tags ?? []) !== JSON.stringify(nextNote.tags ?? [])
        ) {
          updated += 1;
        }

        if (alreadyUpToDateBody) {
          continue;
        }

        // Refresh derived WQL index stores (note_tags, block_index, block_efforts, block_equipment)
        await clearRowsForNote(noteTagsStore, noteId, (r) => r.id);
        await clearRowsForNote(blockIndexStore, noteId, (r) => r.id);
        await clearRowsForNote(blockEffortsStore, noteId, (r) => r.id);
        await clearRowsForNote(blockEquipmentStore, noteId, (r) => r.id);

        const noteTagLinks: NoteTag[] = [];
        const seenTagIds = new Set<string>();
        for (const rawTag of rec.tags ?? []) {
          const parsed = parseIndexedTagToken(rawTag);
          if (!parsed) continue;
          let tag = tagsByLabel.get(parsed.label);
          if (!tag) {
            tag = {
              id: tagIdByLabel.get(parsed.label)!,
              label: parsed.label,
              ...(parsed.type ? { type: parsed.type } : {}),
              createdAt: now,
            };
            tagsByLabel.set(parsed.label, tag);
            changedTags.push(tag);
          } else if (parsed.type && !tag.type) {
            tag = { ...tag, type: parsed.type };
            tagsByLabel.set(parsed.label, tag);
            changedTags.push(tag);
          }
          if (!seenTagIds.has(tag.id)) {
            seenTagIds.add(tag.id);
            noteTagLinks.push({ id: `${noteId}:${tag.id}`, noteId, tagId: tag.id });
          }
        }
        if (noteTagLinks.length > 0) await noteTagsStore.putMany(noteTagLinks);

        const blockRows: BlockIndexRow[] = [];
        const effortRows: BlockEffort[] = [];
        const equipmentRows: BlockEquipment[] = [];
        const seenEfforts = new Set<string>();
        const seenEquipment = new Set<string>();
        const stmtsByBlock = new Map<string, SeedStatementSummary[]>();
        for (const stmt of rec.statements ?? []) {
          const list = stmtsByBlock.get(stmt.blockId);
          if (list) list.push(stmt);
          else stmtsByBlock.set(stmt.blockId, [stmt]);
        }

        let pos = 0;
        for (const [blockId, stmts] of stmtsByBlock) {
          const summaryRaw = summarizeStatementText(stmts);
          blockRows.push({
            id: `${noteId}:${blockId}`,
            noteId,
            blockId,
            blockVersion: 1,
            sourceRevision: nextSourceRevision,
            from: 0,
            to: Math.max(1, summaryRaw.length),
            position: pos++,
            dataType: 'wod',
            rawContent: summaryRaw,
            noteTitle: title,
            createdAt,
            isStatic: true,
            sourceId,
            sourcePath: rec.path,
            notebookId: canonicalNotebookId,
            ...(stmts.length > 0 ? { statements: [...stmts] } : {}),
          });
          for (const stmt of stmts) {
            if (stmt.effort && stmt.effort.trim()) {
              const effSlug = stmt.effort.trim();
              const effKey = `${blockId}:${effSlug}`;
              if (!seenEfforts.has(effKey)) {
                seenEfforts.add(effKey);
                effortRows.push({
                  id: `${noteId}:${blockId}:${effSlug}`,
                  noteId,
                  blockId,
                  effortSlug: effSlug,
                  isStatic: true,
                  sourcePath: rec.path,
                  createdAt,
                });
              }
            }
            for (const eq of stmt.equipment ?? []) {
              const eqSlug = eq.trim();
              if (!eqSlug) continue;
              const eqKey = `${blockId}:${eqSlug}`;
              if (!seenEquipment.has(eqKey)) {
                seenEquipment.add(eqKey);
                equipmentRows.push({
                  id: `${noteId}:${blockId}:${eqSlug}`,
                  noteId,
                  blockId,
                  equipmentSlug: eqSlug,
                  isStatic: true,
                  sourcePath: rec.path,
                  createdAt,
                });
              }
            }
          }
        }

        // Top-level efforts / equipment fallback when statements omit them or are empty
        const fallbackBlockId = rec.statements?.[0]?.blockId ?? 'block-0';
        const missingTopEfforts = (rec.efforts ?? []).filter(
          (e) => e.trim() && !effortRows.some((r) => r.effortSlug === e.trim()),
        );
        const missingTopEquipment = (rec.equipment ?? []).filter(
          (eq) => eq.trim() && !equipmentRows.some((r) => r.equipmentSlug === eq.trim()),
        );
        if ((missingTopEfforts.length > 0 || missingTopEquipment.length > 0) && !stmtsByBlock.has(fallbackBlockId)) {
          blockRows.push({
            id: `${noteId}:${fallbackBlockId}`,
            noteId,
            blockId: fallbackBlockId,
            blockVersion: 1,
            sourceRevision: nextSourceRevision,
            from: 0,
            to: 1,
            position: pos,
            dataType: 'wod',
            rawContent: '',
            noteTitle: title,
            createdAt,
            isStatic: true,
            sourceId,
            sourcePath: rec.path,
            notebookId: canonicalNotebookId,
          });
        }
        for (const rawEff of missingTopEfforts) {
          const effSlug = rawEff.trim();
          const effKey = `${fallbackBlockId}:${effSlug}`;
          if (!seenEfforts.has(effKey)) {
            seenEfforts.add(effKey);
            effortRows.push({
              id: `${noteId}:${fallbackBlockId}:${effSlug}`,
              noteId,
              blockId: fallbackBlockId,
              effortSlug: effSlug,
              isStatic: true,
              sourcePath: rec.path,
              createdAt,
            });
          }
        }
        for (const rawEq of missingTopEquipment) {
          const eqSlug = rawEq.trim();
          const eqKey = `${fallbackBlockId}:${eqSlug}`;
          if (!seenEquipment.has(eqKey)) {
            seenEquipment.add(eqKey);
            equipmentRows.push({
              id: `${noteId}:${fallbackBlockId}:${eqSlug}`,
              noteId,
              blockId: fallbackBlockId,
              equipmentSlug: eqSlug,
              isStatic: true,
              sourcePath: rec.path,
              createdAt,
            });
          }
        }

        if (blockRows.length > 0) await blockIndexStore.putMany(blockRows);
        if (effortRows.length > 0) await blockEffortsStore.putMany(effortRows);
        if (equipmentRows.length > 0) await blockEquipmentStore.putMany(equipmentRows);
      }

      if (changedTags.length > 0) await tagsStore.putMany(changedTags);

      return { added, updated, snapshottedRevisions };
    },
  );
}

async function hasNoteSessionsOrSchedules(
  tx: { readonly(store: 'sessions' | 'schedule_items'): { countFromIndex(idx: string, key: string): Promise<number>; getAllFromIndex(idx: string, key: string): Promise<Array<{ noteId: string }>>; getAll(): Promise<Array<{ noteId: string }>> } },
  noteId: string,
): Promise<{ hasSessions: boolean; hasSchedules: boolean }> {
  let hasSessions: boolean;
  try {
    const store = tx.readonly('sessions');
    hasSessions = typeof store.countFromIndex === 'function'
      ? (await store.countFromIndex('by-note', noteId)) > 0
      : (await store.getAllFromIndex('by-note', noteId)).length > 0;
  } catch {
    hasSessions = (await tx.readonly('sessions').getAll()).some((s) => s.noteId === noteId);
  }
  let hasSchedules = false;
  if (!hasSessions) {
    try {
      const store = tx.readonly('schedule_items');
      hasSchedules = typeof store.countFromIndex === 'function'
        ? (await store.countFromIndex('by-note', noteId)) > 0
        : (await store.getAllFromIndex('by-note', noteId)).length > 0;
    } catch {
      try {
        hasSchedules = (await tx.readonly('schedule_items').getAll()).some((s) => s.noteId === noteId);
      } catch {
        hasSchedules = false;
      }
    }
  }
  return { hasSessions, hasSchedules };
}

export async function removeFeedRecordsByUuidsInStorage(
  storage: IStorage,
  feedId: string,
  notebookId: string,
  uuids: readonly string[],
): Promise<RemoveSeedSourceResult> {
  if (uuids.length === 0) return { deleted: 0, preservedPinned: 0 };
  return storage.transaction(
    ['notes', 'attachments', 'tags', 'note_tags', 'block_index', 'block_efforts', 'block_equipment', 'page_notes', 'schedule_items', 'sessions'],
    'readwrite',
    async (tx) => {
      const notesStore = tx.readwrite('notes');
      const attachmentsStore = tx.readwrite('attachments');
      const noteTagsStore = tx.readwrite('note_tags');
      const tagsStore = tx.readwrite('tags');
      const blockIndexStore = tx.readwrite('block_index');
      const blockEffortsStore = tx.readwrite('block_efforts');
      const blockEquipmentStore = tx.readwrite('block_equipment');
      const pageNotesStore = tx.readwrite('page_notes');

      let deleted = 0;
      let preservedPinned = 0;
      const touchedTagIds = new Set<string>();

      for (const uuid of uuids) {
        const note = await notesStore.get(uuid);
        if (!note || note.seedOrigin !== 'seed') continue;
        if (note.feedSourceId !== feedId || note.seedChunkId !== notebookId) continue;
        const { hasSessions, hasSchedules } = await hasNoteSessionsOrSchedules(tx, note.id);
        const isSessionPinned = note.retention === 'session-pinned' || hasSessions;
        const isSchedulePinned = !isSessionPinned && (note.retention === 'schedule-pinned' || hasSchedules);
        if (isSessionPinned || isSchedulePinned) {
          await notesStore.put({
            ...note,
            retention: isSessionPinned ? 'session-pinned' : 'schedule-pinned',
            upstreamStatus: 'removed',
          });
          preservedPinned += 1;
          continue;
        }
        await notesStore.delete(note.id);
        await clearRowsForNote(attachmentsStore, note.id, (r) => r.id);
        const links = await noteTagsStore.getAllFromIndex('by-note', note.id).catch(() => []);
        for (const link of links) {
          touchedTagIds.add(link.tagId);
          await noteTagsStore.delete(link.id);
        }
        await clearRowsForNote(blockIndexStore, note.id, (r) => r.id);
        await clearRowsForNote(blockEffortsStore, note.id, (r) => r.id);
        await clearRowsForNote(blockEquipmentStore, note.id, (r) => r.id);
        await clearRowsForNote(pageNotesStore, note.id, (r) => r.id);
        deleted += 1;
      }

      for (const tagId of touchedTagIds) {
        const remaining = await noteTagsStore.countFromIndex('by-tag', tagId).catch(() => 0);
        if (remaining > 0) continue;
        const tag = await tagsStore.get(tagId);
        if (!tag || (tag.contributions && tag.contributions.length > 0)) continue;
        const refNote = await notesStore.get(`t/${tag.type ?? 'tag'}/${tag.label}`);
        if (!refNote) await tagsStore.delete(tagId);
      }

      return { deleted, preservedPinned };
    },
  );
}
export class InMemoryFeedStorage extends IndexedDBFeedImportStorage {
  applyCount = 0;
  constructor() { super(new InMemoryStorage()); }
  async applyChunk(write: SeedChunkWrite): Promise<SeedChunkResult> {
    const result = await super.applyChunk(write);
    this.applyCount++;
    return result;
  }
  async applyChunks(writes: SeedChunkWrite[]): Promise<SeedChunkResult> {
    if (this.applyChunk !== InMemoryFeedStorage.prototype.applyChunk) {
      const total: SeedChunkResult = { totalNotes: 0, totalEfforts: 0, totalEquipment: 0, totalBlocks: 0, skippedUserOwned: 0, deleted: 0, preservedPinned: 0, addedNotes: 0, updatedNotes: 0 };
      for (const w of writes) {
        const part = await this.applyChunk(w);
        total.totalNotes += part.totalNotes;
        total.totalEfforts += part.totalEfforts;
        total.totalEquipment += part.totalEquipment;
        total.totalBlocks += part.totalBlocks;
        total.skippedUserOwned += part.skippedUserOwned;
        total.deleted += part.deleted;
        total.preservedPinned = (total.preservedPinned ?? 0) + (part.preservedPinned ?? 0);
        total.addedNotes += part.addedNotes;
        total.updatedNotes += part.updatedNotes;
      }
      return total;
    }
    const result = await super.applyChunks(writes);
    this.applyCount++;
    return result;
  }
}
