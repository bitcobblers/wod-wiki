import { mapNoteBlockChanges, reconcileNoteBlocks, validateNoteBlocks, type BlockRevision, type Note, type NoteBlock, type NoteTag, type OverridePropertyKind, type Page, type PageNote, type ScopedPropertyOverride, type Tag } from '@bitcobblers/wod-wiki-core';
import type { EventRecord, IStorage, IReadWriteStore, Session } from '@bitcobblers/wod-wiki-storage';
import { userDeletedSeedNoteId } from '@bitcobblers/wod-wiki-storage';
import type { IEffort, IEquipment } from '@bitcobblers/wod-wiki-lang';
import { parseEffortFile, parseEquipmentFile } from '@bitcobblers/wod-wiki-lang';
import { hasLegacyIdentity, migrateLegacyChunkId, migrateLegacyRow, WQL_TYPED_TAG_KEYS } from '@bitcobblers/wod-wiki-wql';
import { extractTypedTags, readFrontmatterMeta } from '../exchange';
import { DASHBOARDS_CHUNK_ID, EFFORTS_CHUNK_ID, EQUIPMENT_CHUNK_ID, SEED_NAMESPACE, SEED_REGISTERED_WIDGETS, feedIdOfMetaKey, isSupportedSeedSchema, notebookSlugForChunkId, seedNoteSourceId, seedPrecedenceRank, type SeedManifest, type SeedMetaRecord, type SeedRow } from './contract';
import { assertSeedManifest, assertSeedRows } from './validation';
import { makeScopedOverrideId } from '../notebook/propertyInheritance';
export async function seedNoteId(path: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(`${SEED_NAMESPACE}:${path}`));
  const bytes = new Uint8Array(digest.slice(0, 16));
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function equal(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  const ak = Object.keys(a).filter((key) => Reflect.get(a, key) !== undefined), bk = Object.keys(b).filter((key) => Reflect.get(b, key) !== undefined);
  return ak.length === bk.length && ak.every((key) => key in b && equal(Reflect.get(a, key), Reflect.get(b, key)));
}
function titleFromPath(path: string): string {
  return (path.split('/').at(-1) ?? path).replace(/\.md$/, '').replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}
const shouldUpgradeTypedTag = (currentType: string | undefined, incomingType: string | undefined): boolean => {
  if (!incomingType) return false;
  if (!currentType) return true;
  const currentIdx = (WQL_TYPED_TAG_KEYS as readonly string[]).indexOf(currentType);
  const incomingIdx = (WQL_TYPED_TAG_KEYS as readonly string[]).indexOf(incomingType);
  return currentIdx !== -1 && incomingIdx !== -1 && incomingIdx < currentIdx;
};

function refreshedBlocks(existing: Note, rawContent: string, sourceRevision: number): Record<string, NoteBlock> {
  const old = existing.rawContent;
  let from = 0, endOld = old.length, endNew = rawContent.length;
  while (from < endOld && from < endNew && old[from] === rawContent[from]) from++;
  while (endOld > from && endNew > from && old[endOld - 1] === rawContent[endNew - 1]) { endOld--; endNew--; }
  const intersect = Object.values(existing.blocks).filter((b) => from < b.to && endOld > b.from);
  // A source-only refresh proves lineage only outside blocks or within one occurrence.
  const trusted = intersect.length <= 1 ? existing.blocks : Object.fromEntries(Object.entries(existing.blocks).filter(([, b]) => !intersect.includes(b)));
  const mapped = mapNoteBlockChanges(trusted, [{ from, to: endOld, insert: rawContent.slice(from, endNew) }]);
  let ordinal = 0;
  return reconcileNoteBlocks(rawContent, { sourceRevision, blocks: mapped, registeredWidgets: SEED_REGISTERED_WIDGETS, createId: () => `seed:${existing.id}:r${sourceRevision}:${ordinal++}` });
}

export interface SeedChunkWrite {
  chunkId: string | null;
  rows: SeedRow[];
  manifest: SeedManifest;
  expectedMeta: SeedMetaRecord | undefined;
  meta: SeedMetaRecord;
  /** Optional list of subscribed `notebook.<slug>` chunk ids when scoping `efforts`/`equipment` overrides. */
  targetNotebookIds?: string[];
}
export interface SeedChunkResult {
  totalNotes: number;
  totalEfforts: number;
  totalEquipment: number;
  totalBlocks: number;
  skippedUserOwned: number;
  deleted: number;
  /** Session-pinned feed notes preserved instead of deleted during sweep/unsubscribe. */
  preservedPinned?: number;
  /** Committed canonical notes that did not exist before this chunk. */
  addedNotes: number;
  /** Committed canonical notes whose content changed in this chunk. */
  updatedNotes: number;
}

type RetentionNote = Note & {
  retention?: 'indexed' | 'cached' | 'schedule-pinned' | 'session-pinned';
  upstreamStatus?: 'live' | 'unsubscribed' | 'removed';
};

interface SeedCheckpointRef {
  key: string;
  sourceId: string;
  rank: number;
  meta: SeedMetaRecord;
  noteIds: Set<string>;
}

/**
 * Materialize one family's bundled definition projections from the chunk's
 * markdown rows. Collisions across seed sources resolve deterministically by
 * tier precedence (`core` < `community` < `imported` < `user`): a higher or
 * equal tier overrides lower tiers, while lower tiers are shadowed without
 * throwing or destroying their checkpoint. Tombstones restore the highest
 * remaining seed tier when one exists, or delete the projection otherwise.
 */
async function applyDefinitionChunk<T extends IEffort | IEquipment>(
  defStore: IReadWriteStore<T>,
  noteStore: IReadWriteStore<Note>,
  parse: (raw: string) => T | null,
  family: string,
  seedSource: string,
  incomingRank: number,
  otherCheckpoints: SeedCheckpointRef[],
  priorIds: string[],
  rows: SeedRow[],
  ids: string[],
  owned: Set<string>,
  existingById: Map<string, Note | undefined>,
  allIds: string[],
): Promise<number> {
  const priorIdSet = new Set(priorIds);
  const maxOtherRankForNote = (noteId: string): number => {
    let max = -1;
    for (const cp of otherCheckpoints) {
      if (cp.noteIds.has(noteId) && cp.rank > max) max = cp.rank;
    }
    return max;
  };
  const projections: T[] = [];
  // The feed that delivered these definitions — the source's own id.
  const feedSourceId = seedSource;
  for (const [i, row] of rows.entries()) {
    if (!owned.has(ids[i])) continue;
    const parsed = parse(row.content);
    if (!parsed) continue;
    projections.push({ ...parsed, registrySource: 'bundled' as const, ownerNoteId: ids[i], sourceId: feedSourceId, sourcePath: row.path });
  }
  const prior = await defStore.getMany(projections.map((p) => p.slug));
  const changed = projections.filter((p, i) => {
    const before = prior[i];
    if (!before) return true;
    if (before.registrySource !== 'bundled') return false;
    let beforeRank: number;
    if (before.ownerNoteId === p.ownerNoteId || (before.ownerNoteId && priorIdSet.has(before.ownerNoteId) && maxOtherRankForNote(before.ownerNoteId) < incomingRank)) {
      beforeRank = incomingRank;
    } else {
      const cpRank = before.ownerNoteId ? maxOtherRankForNote(before.ownerNoteId) : -1;
      beforeRank = cpRank >= 0 ? cpRank : seedPrecedenceRank(before.sourceId);
    }
    return incomingRank >= beforeRank && !equal(p, before);
  });
  if (changed.length) await defStore.putMany(changed);
  const wantedSlugs = new Set(projections.map((p) => p.slug));
  const removedBySlug = new Map<string, string>();
  for (const id of allIds) {
    const note = existingById.get(id);
    if (!note || note.seedOrigin !== 'seed') continue;
    const slug = parse(note.rawContent)?.slug;
    if (slug && !wantedSlugs.has(slug)) removedBySlug.set(slug, id);
  }
  const removedSlugs = [...removedBySlug.keys()];
  if (removedSlugs.length) {
    const old = await defStore.getMany(removedSlugs);
    for (const [i, row] of old.entries()) {
      const slug = removedSlugs[i];
      if (!row || row.registrySource !== 'bundled') continue;
      const removedNoteId = removedBySlug.get(slug);
      const isOwnedByThisSource = row.ownerNoteId === removedNoteId && (!row.sourceId || row.sourceId === seedSource || row.sourceId === family);
      if (!isOwnedByThisSource) continue;
      let restored = false;
      for (const cp of otherCheckpoints) {
        const candidateIds = cp.meta.chunks?.[family]?.noteIds ?? [];
        if (!candidateIds.length) continue;
        const candidateNotes = await noteStore.getMany(candidateIds);
        for (const candidateNote of candidateNotes) {
          if (!candidateNote || candidateNote.seedOrigin !== 'seed') continue;
          const parsed = parse(candidateNote.rawContent);
          if (parsed && parsed.slug === slug) {
            await defStore.put({
              ...parsed,
              registrySource: 'bundled' as const,
              ownerNoteId: candidateNote.id,
              sourceId: cp.sourceId,
              sourcePath: candidateNote.sourcePath ?? '',
            });
            restored = true;
            break;
          }
        }
        if (restored) break;
      }
      if (!restored) {
        await defStore.delete(slug);
      }
    }
  }
  return changed.length;
}

async function putChanged<T>(store: IReadWriteStore<T>, values: T[], keys: IDBValidKey[]): Promise<void> {
  if (!values.length) return;
  const prior = await store.getMany(keys);
  const changed = values.filter((value, i) => !equal(value, prior[i]));
  if (changed.length) await store.putMany(changed);
}

interface PreparedSeedChunkWrite {
  write: SeedChunkWrite;
  ids: string[];
  pagesBySlug: Map<string, string>;
  linkIds: Map<string, string>;
  tagIds: Map<string, string>;
}

const SEED_TX_STORES: Parameters<IStorage['transaction']>[0] = [
  'notes', 'block_revisions', 'block_index', 'block_efforts', 'block_equipment',
  'page', 'page_notes', 'tags', 'note_tags', 'efforts', 'equipment',
  'property_overrides', 'meta', 'sessions', 'events',
];

async function prepareSeedChunkWrite(write: SeedChunkWrite): Promise<PreparedSeedChunkWrite> {
  assertSeedManifest(write.manifest);
  assertSeedRows(write.rows);
  const ids = await Promise.all(write.rows.map((row) => seedNoteId(row.path)));
  const pagesBySlug = new Map<string, string>();
  const linkIds = new Map<string, string>();
  const tagIds = new Map<string, string>();
  for (const [i, row] of write.rows.entries()) {
    const slug = readFrontmatterMeta(row.content)['slug'];
    if (typeof slug === 'string' && slug.trim()) {
      pagesBySlug.set(slug, await seedNoteId(`page:${slug}`));
      linkIds.set(ids[i], await seedNoteId(`pagenote:${slug}:${row.path}`));
    }
    for (const { label } of extractTypedTags(row.content)) {
      if (!tagIds.has(label)) tagIds.set(label, await seedNoteId(`tag:${label}`));
    }
  }
  return { write, ids, pagesBySlug, linkIds, tagIds };
}

/**
 * Apply seed chunk writes, committing each chunk in its own transaction with a
 * macrotask yield between chunks so concurrent user writes can interleave
 * without waiting behind a multi-second bulk import lock.
 */
export async function applySeedChunks(storage: IStorage, writes: SeedChunkWrite[]): Promise<SeedChunkResult> {
  const empty: SeedChunkResult = { totalNotes: 0, totalEfforts: 0, totalEquipment: 0, totalBlocks: 0, skippedUserOwned: 0, deleted: 0, preservedPinned: 0, addedNotes: 0, updatedNotes: 0 };
  if (!writes.length) return empty;
  const prepared = await Promise.all(writes.map(prepareSeedChunkWrite));
  const total: SeedChunkResult = { ...empty };
  for (let i = 0; i < prepared.length; i++) {
    const item = prepared[i]!;
    const part = await storage.transaction(SEED_TX_STORES, 'readwrite', (tx) =>
      applyPreparedSeedChunkInTx(tx, item),
    );
    total.totalNotes += part.totalNotes;
    total.totalEfforts += part.totalEfforts;
    total.totalEquipment += part.totalEquipment;
    total.totalBlocks += part.totalBlocks;
    total.skippedUserOwned += part.skippedUserOwned;
    total.deleted += part.deleted;
    total.preservedPinned = (total.preservedPinned ?? 0) + (part.preservedPinned ?? 0);
    total.addedNotes += part.addedNotes;
    total.updatedNotes += part.updatedNotes;
    if (i + 1 < prepared.length) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  }
  return total;
}

export async function applySeedChunk(storage: IStorage, write: SeedChunkWrite): Promise<SeedChunkResult> {
  return applySeedChunks(storage, [write]);
}

async function applyPreparedSeedChunkInTx(
  tx: Parameters<Parameters<IStorage['transaction']>[2]>[0],
  prepared: PreparedSeedChunkWrite,
): Promise<SeedChunkResult> {
  const { write, ids, pagesBySlug, linkIds, tagIds } = prepared;
  const result: SeedChunkResult = { totalNotes: 0, totalEfforts: 0, totalEquipment: 0, totalBlocks: 0, skippedUserOwned: 0, deleted: 0, preservedPinned: 0, addedNotes: 0, updatedNotes: 0 };
    const metaStore = tx.readwrite('meta');
    // Durable user deletion intent (StorageService.deleteNote tombstones):
    // seed rows the user deleted through the app are never re-created by
    // re-import; the tombstones ship in every user-scope snapshot so fresh
    // devices suppress too.
    const userDeleted = new Set<string>();
    for (const row of await metaStore.getAll()) {
      const suppressed = userDeletedSeedNoteId((row as { key?: unknown } | null)?.key);
      if (suppressed !== undefined) userDeleted.add(suppressed);
    }
    const actualMeta = await metaStore.get(write.meta.key);
    if (!equal(actualMeta, write.expectedMeta)) throw new Error('Seed checkpoint changed during import');
    if (!isSupportedSeedSchema(write.meta.schema) || (!isSupportedSeedSchema(write.manifest.schema) && !Array.isArray(write.manifest.notebooks))) {
      throw new Error('Incompatible seed schema; recreate artifacts');
    }
    const noteStore = tx.readwrite('notes');
    const priorIds = write.chunkId ? write.expectedMeta?.chunks[write.chunkId]?.noteIds ?? [] : [];
    // Declared membership comes from the chunk meta written with this call,
    // not the fetched rows: granular imports fetch only changed records, so
    // rows can be a strict subset of the notebook.
    const declared = new Set((write.chunkId ? write.meta.chunks[write.chunkId]?.noteIds : undefined) ?? ids);
    const goneIds = priorIds.filter((id) => !declared.has(id));
    const allIds = [...new Set([...ids, ...goneIds])];
    const stored = await noteStore.getMany(allIds);
    const existingById = new Map(allIds.map((id, i) => [id, stored[i]]));
    const seedSource = write.meta.key.startsWith('seed:') ? write.meta.key.slice(5) : write.meta.key;
    // The feed that delivered this chunk — the checkpoint's source in the
    // feed vocabulary. The feed id and the seed id name the SAME source, so
    // the feed stamp and the seed stamps describe one import event.
    const feedSourceId = feedIdOfMetaKey(write.meta.key);
    const incomingRank = seedPrecedenceRank(write.meta.key, write.meta.tier);
    const otherCheckpoints: SeedCheckpointRef[] = [];
    for (const row of await metaStore.getAll()) {
      const meta = row as unknown as SeedMetaRecord | undefined;
      if (!meta || typeof meta.key !== 'string' || !meta.key.startsWith('seed:') || meta.key === write.meta.key) continue;
      const noteIds = new Set<string>();
      for (const chunk of Object.values(meta.chunks ?? {})) {
        for (const noteId of chunk.noteIds ?? []) noteIds.add(noteId);
      }
      otherCheckpoints.push({
        key: meta.key,
        sourceId: meta.key.slice(5),
        rank: seedPrecedenceRank(meta.key, meta.tier),
        meta,
        noteIds,
      });
    }
    otherCheckpoints.sort((a, b) => b.rank - a.rank);
    const maxOtherRankForNote = (noteId: string): number => {
      let max = -1;
      for (const cp of otherCheckpoints) {
        if (cp.noteIds.has(noteId) && cp.rank > max) max = cp.rank;
      }
      return max;
    };
    const ownedIds = allIds.filter((id) => {
      // Durable user deletion intent (StorageService.deleteNote tombstone):
      // a seed note the user deleted through the app is never re-created by
      // re-import — the tombstone ships in every user-scope snapshot, so
      // fresh devices suppress it too.
      if (userDeleted.has(id)) return false;
      const note = existingById.get(id);
      if (!note) return declared.has(id);
      if (note.seedOrigin !== 'seed') return false;
      const otherRank = maxOtherRankForNote(id);
      if (declared.has(id)) return incomingRank >= otherRank;
      return otherRank < 0 && note.seedChunkId === write.chunkId;
    });
    const owned = new Set(ownedIds);
    const revisionStore = tx.readwrite('block_revisions');
    const historyIds = ids.filter((id, i) => owned.has(id) && existingById.get(id)?.rawContent !== write.rows[i].content);
    const histories = await revisionStore.getAllFromIndexMany('by-note', historyIds);
    const history = new Map(historyIds.map((id, i) => [id, histories[i]]));
    const indexStore = tx.readwrite('block_index'), effortLinks = tx.readwrite('block_efforts'), equipmentLinks = tx.readwrite('block_equipment');
    const tagLinks = tx.readwrite('note_tags'), pageLinks = tx.readwrite('page_notes');
    const currentIndexes = await indexStore.getAllFromIndexMany('by-note', ownedIds);
    const currentEfforts = await effortLinks.getAllFromIndexMany('by-note', ownedIds);
    const currentEquipment = await equipmentLinks.getAllFromIndexMany('by-note', ownedIds);
    const currentTags = await tagLinks.getAllFromIndexMany('by-note', ownedIds);
    const currentPages = await pageLinks.getAllFromIndexMany('by-note', ownedIds);
    const slot = new Map(ownedIds.map((id, i) => [id, i]));
    const tagsStore = tx.readwrite('tags');
    const labels = [...tagIds.keys()];
    const matches = await tagsStore.getAllFromIndexMany('by-label', labels);
    const tagsByLabel = new Map(labels.map((label, i) => [label, matches[i][0]]));
    const changedTags: Tag[] = [], changedNotes: Note[] = [], revisions: BlockRevision[] = [], pages: Page[] = [], pageNotes: PageNote[] = [], noteTags: NoteTag[] = [];
    const blocks: SeedRow['blockIndex'] = [], blockEfforts: SeedRow['blockEfforts'] = [], blockEquipment: SeedRow['blockEquipment'] = [];
    const sessionStore = tx.readwrite('sessions'), eventStore = tx.readwrite('events');
    const pinnedNoteIds = new Set<string>();
    if (ownedIds.length > 0) {
      let existingSessionsByNote: Session[][];
      try {
        existingSessionsByNote = await sessionStore.getAllFromIndexMany('by-note', ownedIds);
      } catch {
        const allSessions = await sessionStore.getAll();
        existingSessionsByNote = ownedIds.map((nid) => allSessions.filter((s) => s.noteId === nid));
      }
      for (let i = 0; i < ownedIds.length; i++) {
        const nid = ownedIds[i]!;
        const existing = existingById.get(nid) as RetentionNote | undefined;
        if (existing?.retention === 'session-pinned' || (existingSessionsByNote[i]?.length ?? 0) > 0) {
          pinnedNoteIds.add(nid);
        }
      }
    }
    const telemetrySessionIds = write.rows.flatMap((row) => row.telemetry?.sessions.map((session) => session.id) ?? []);
    const storedTelemetrySessions = await sessionStore.getMany(telemetrySessionIds);
    const existingTelemetrySessions = new Map(telemetrySessionIds.map((sessionId, i) => [sessionId, storedTelemetrySessions[i]]));
    const sessions: Session[] = [], events: EventRecord[] = [];
    for (const [i, row] of write.rows.entries()) {
      const id = ids[i], existing = existingById.get(id);
      if (!owned.has(id)) {
        if (existing && existing.seedOrigin !== 'seed') result.skippedUserOwned++;
        continue;
      }
      // Count only rows this transaction actually commits: new canonical
      // notes vs changed content. User-owned skips, deletions, and pure
      // metadata rewrites (unchanged rawContent) are never counted.
      if (!existing) result.addedNotes++;
      else if (existing.rawContent !== row.content) result.updatedNotes++;
      validateNoteBlocks(row.content, row.blocks, 1, { registeredWidgets: SEED_REGISTERED_WIDGETS });
      const sourceRevision = existing ? existing.sourceRevision + (existing.rawContent === row.content ? 0 : 1) : 1;
      let ordinal = 0;
      const retainedHistory = history.get(id) ?? [];
      const map = !existing
        ? retainedHistory.length ? reconcileNoteBlocks(row.content, { sourceRevision, registeredWidgets: SEED_REGISTERED_WIDGETS, createId: () => `seed:${id}:new${retainedHistory.length}:${ordinal++}` }) : structuredClone(row.blocks)
        : existing.rawContent === row.content ? structuredClone(existing.blocks) : refreshedBlocks(existing, row.content, sourceRevision);
      for (const block of Object.values(map)) {
        const saved = (history.get(id) ?? []).filter((r) => r.blockId === block.id).sort((a, b) => b.version - a.version)[0];
        const source = row.content.slice(block.from, block.to);
        if (existing?.rawContent === row.content) continue;
        const same = saved && saved.kind === block.kind && saved.rawContent === source && saved.dialect === block.dialect && saved.sport === block.sport;
        block.version = !existing ? 1 : same ? saved.version : (saved?.version ?? 0) + 1;
        if (!existing || !same) revisions.push({ noteId: id, blockId: block.id, version: block.version, kind: block.kind, rawContent: source, savedAt: write.meta.importedAt, ...(block.dialect ? { dialect: block.dialect } : {}), ...(block.sport ? { sport: block.sport } : {}) });
      }
      validateNoteBlocks(row.content, map, sourceRevision, { registeredWidgets: SEED_REGISTERED_WIDGETS });
      const fm = readFrontmatterMeta(row.content);
      const title = typeof fm['title'] === 'string' && fm['title'].trim() ? fm['title'].trim() : titleFromPath(row.path);
      const sourceId = write.chunkId ? seedNoteSourceId(row.path, row.content, write.chunkId) : undefined;
      if (!sourceId) throw new Error(`Unknown seed source family ${write.chunkId}`);
      // Strict civil-date validation at the trust boundary: engines differ on
      // out-of-range ISO days (JS rolls 2026-02-30 into March 2), so the UTC
      // components are round-tripped. A shaped-but-impossible date rejects the
      // chunk instead of silently placing the post on another day; absent or
      // non-ISO values stay undated (createdAt placement).
      const dateMatch = typeof fm['date'] === 'string' ? fm['date'].match(/^(\d{4})-(\d{2})-(\d{2})$/) : null;
      let date: number | undefined;
      if (dateMatch) {
        const ts = Date.parse(`${fm['date']}T12:00:00Z`);
        const real = Number.isFinite(ts)
          && new Date(ts).getUTCMonth() === Number(dateMatch[2]) - 1
          && new Date(ts).getUTCDate() === Number(dateMatch[3]);
        if (!real) throw new Error(`invalid frontmatter date '${fm['date']}' in '${row.path}' — expected a real calendar day (YYYY-MM-DD)`);
        date = ts;
      }
      const seedCommit = row.commit ?? write.manifest.commit;
      const existingRetention = existing as RetentionNote | undefined;
      const resolvedPin =
        pinnedNoteIds.has(id) || existingRetention?.retention === 'session-pinned'
          ? ('session-pinned' as const)
          : existingRetention?.retention === 'schedule-pinned'
            ? ('schedule-pinned' as const)
            : undefined;
      const parsedBuiltAt = typeof write.manifest.builtAt === 'string' ? Date.parse(write.manifest.builtAt) : Number.NaN;
      const seedCreatedAt =
        write.manifest.version === 0
          ? 0
          : Number.isFinite(parsedBuiltAt) && parsedBuiltAt >= 946_684_800_000
            ? parsedBuiltAt
            : Number.isFinite(write.meta.importedAt) && write.meta.importedAt >= 946_684_800_000
              ? write.meta.importedAt
              : Date.now();
      const note: RetentionNote = {
        ...existing,
        id,
        title,
        rawContent: row.content,
        sourceRevision,
        blocks: map,
        createdAt: seedCreatedAt,
        ...(date === undefined ? {} : { date }),
        type: write.chunkId === DASHBOARDS_CHUNK_ID ? 'dashboard' : 'note',
        sourceId,
        seedOrigin: 'seed',
        seedVersion: write.manifest.version,
        seedChunkId: write.chunkId ?? undefined,
        feedOrigin: 'feed',
        feedSourceId,
        sourcePath: row.path,
        ...(seedCommit ? { seedCommit } : {}),
        ...(resolvedPin ? { retention: resolvedPin } : existingRetention?.retention ? { retention: existingRetention.retention } : {}),
        ...(resolvedPin || existingRetention?.upstreamStatus ? { upstreamStatus: 'live' as const } : {}),
      };
      if (date === undefined) delete note.date;
      if (!equal(note, existing)) changedNotes.push(note);
      const byRange = new Map(Object.values(map).map((b) => [`${b.from}:${b.to}`, b]));
      const compiledById = new Map(row.blockIndex.map((b) => [b.blockId, b]));
      const remap = new Map<string, string>();
      for (const compiled of row.blockIndex) {
        const block = byRange.get(`${compiled.from}:${compiled.to}`);
        if (!block || block.kind !== compiled.dataType) throw new Error('Orphan seed projection');
        remap.set(compiled.blockId, block.id);
        const projection = { ...compiled, id: `${id}:${block.id}`, noteId: id, blockId: block.id, blockVersion: block.version, sourceRevision, noteTitle: title, sourceId, sourcePath: row.path, rawContent: row.content.slice(block.from, block.to) };
        const prior = currentIndexes[slot.get(id)!].find((b) => b.id === projection.id);
        if (!prior || prior.isStatic === true) blocks.push(projection);
      }
      const resolvedSessions = new Map<string, Session>();
      const userRecordedSessions = new Set<string>();
      for (const compiled of row.telemetry?.sessions ?? []) {
        if (compiledById.get(compiled.blockId)?.dataType !== 'wod') throw new Error('Orphan seed session pin');
        const prior = existingTelemetrySessions.get(compiled.id);
        if (prior && prior.noteId !== id) throw new Error(`Seed session ${compiled.id} belongs to another note`);
        // A session the user recorded (explicit origin or any non-seed session id)
        // is never overwritten by feed telemetry — skip it and its events so a
        // re-import can never destroy user workout history.
        if (prior && (prior.origin || !prior.id.startsWith('seed:'))) {
          userRecordedSessions.add(compiled.id);
          continue;
        }
        const blockId = prior?.blockId ?? remap.get(compiled.blockId);
        if (!blockId) throw new Error('Orphan seed session pin');
        const block = map[blockId];
        if (!prior && !block) throw new Error('Orphan seed session pin');
        const session: Session = {
          ...compiled,
          noteId: id,
          blockId,
          blockVersion: prior?.blockVersion ?? block!.version,
          blockContentId: prior?.blockContentId ?? compiledById.get(compiled.blockId)?.blockContentId,
        };
        sessions.push(session);
        resolvedSessions.set(session.id, session);
      }
      for (const compiled of row.telemetry?.events ?? []) {
        if (userRecordedSessions.has(compiled.resultId)) continue;
        const session = resolvedSessions.get(compiled.resultId);
        if (!session) throw new Error('Orphan seed event result');
        events.push({
          ...compiled,
          noteId: id,
          blockId: session.blockId,
          blockVersion: session.blockVersion,
          blockContentId: session.blockContentId,
        });
      }
      for (const compiled of row.blockEfforts) {
        const blockId = remap.get(compiled.blockId);
        if (!blockId || compiledById.get(compiled.blockId)?.dataType !== 'wod') throw new Error('Orphan seed effort link');
        const link = { ...compiled, id: `${id}:${blockId}:${compiled.effortSlug}`, noteId: id, blockId, sourcePath: row.path };
        const prior = currentEfforts[slot.get(id)!].find((b) => b.id === link.id);
        if (!prior || prior.isStatic === true) blockEfforts.push(prior ? { ...link, createdAt: prior.createdAt } : link);
      }
      for (const compiled of row.blockEquipment) {
        const blockId = remap.get(compiled.blockId);
        if (!blockId || compiledById.get(compiled.blockId)?.dataType !== 'wod') throw new Error('Orphan seed equipment link');
        const link = { ...compiled, id: `${id}:${blockId}:${compiled.equipmentSlug}`, noteId: id, blockId, sourcePath: row.path };
        const prior = currentEquipment[slot.get(id)!].find((b) => b.id === link.id);
        if (!prior || prior.isStatic === true) blockEquipment.push(prior ? { ...link, createdAt: prior.createdAt } : link);
      }
      const n = slot.get(id)!;
      const wantedTags = new Set<string>();
      for (const item of extractTypedTags(row.content)) {
        let tag = tagsByLabel.get(item.label);
        if (!tag) { tag = { id: tagIds.get(item.label)!, label: item.label, type: item.type, createdAt: write.meta.importedAt }; changedTags.push(tag); tagsByLabel.set(item.label, tag); }
        else if (shouldUpgradeTypedTag(tag.type, item.type)) { tag = { ...tag, type: item.type }; changedTags.push(tag); tagsByLabel.set(item.label, tag); }
        if (wantedTags.has(tag.id)) continue;
        wantedTags.add(tag.id);
        const link = currentTags[n].find((l) => l.tagId === tag.id);
        if (!link) noteTags.push({ id: `${id}:${tag.id}`, noteId: id, tagId: tag.id });
      }
      for (const link of currentTags[n]) if (!wantedTags.has(link.tagId)) await tagLinks.delete(link.id);
      const slug = fm['slug'];
      if (typeof slug === 'string' && pagesBySlug.has(slug)) {
        const pageId = pagesBySlug.get(slug)!;
        pages.push({ id: pageId, slug, title: titleFromPath(row.path), createdAt: seedCreatedAt });
        pageNotes.push({ id: linkIds.get(id)!, pageId, noteId: id, createdAt: seedCreatedAt });
      }
      result.totalNotes++;
      result.totalBlocks += Object.keys(map).length;
    }
    const preservedGoneIds = new Set(
      goneIds.filter(
        (id) =>
          owned.has(id) &&
          (pinnedNoteIds.has(id) || (existingById.get(id) as RetentionNote | undefined)?.retention === 'schedule-pinned'),
      ),
    );
    const wantedBlocks = new Set(blocks.map((b) => b.id)), wantedEfforts = new Set(blockEfforts.map((b) => b.id)), wantedEquipment = new Set(blockEquipment.map((b) => b.id));
    for (const rows of currentIndexes) for (const row of rows) if (row.isStatic === true && !wantedBlocks.has(row.id) && !preservedGoneIds.has(row.noteId)) await indexStore.delete(row.id);
    for (const rows of currentEfforts) for (const row of rows) if (row.isStatic === true && !wantedEfforts.has(row.id) && !preservedGoneIds.has(row.noteId)) await effortLinks.delete(row.id);
    for (const rows of currentEquipment) for (const row of rows) if (row.isStatic === true && !wantedEquipment.has(row.id) && !preservedGoneIds.has(row.noteId)) await equipmentLinks.delete(row.id);
    for (const id of goneIds) {
      if (!owned.has(id)) continue;
      const existing = existingById.get(id) as RetentionNote | undefined;
      if (!existing) continue;
      // Defense-in-depth: user-origin rows are untouchable on import delete/sync.
      if (existing.seedOrigin !== 'seed') continue;
      const preservedRetention =
        pinnedNoteIds.has(id) || existing.retention === 'session-pinned'
          ? ('session-pinned' as const)
          : existing.retention === 'schedule-pinned'
            ? ('schedule-pinned' as const)
            : undefined;
      if (preservedRetention) {
        const preserved: RetentionNote = {
          ...existing,
          retention: preservedRetention,
          upstreamStatus: 'removed',
        };
        if (!equal(preserved, existing)) changedNotes.push(preserved);
        result.preservedPinned = (result.preservedPinned ?? 0) + 1;
        continue;
      }
      const n = slot.get(id)!;
      await noteStore.delete(id);
      for (const link of currentTags[n]) await tagLinks.delete(link.id);
      for (const link of currentPages[n]) await pageLinks.delete(link.id);
      result.deleted++;
    }
    const recordSeedPropertyOverrides = async <T extends IEffort | IEquipment>(
      kind: OverridePropertyKind,
      parse: (raw: string) => T | null,
    ): Promise<void> => {
      let overrideStore: IReadWriteStore<ScopedPropertyOverride> | undefined;
      try {
        overrideStore = tx.readwrite('property_overrides');
      } catch {
        return;
      }
      const targetNbChunkIds = write.targetNotebookIds
        ? write.targetNotebookIds.filter((cId) => cId.startsWith('notebook.'))
        : [
            ...new Set([
              ...write.manifest.chunks.filter((c) => c.id.startsWith('notebook.')).map((c) => c.id),
              ...(write.manifest.notebooks ?? []).filter((n) => n.notebookId.startsWith('notebook.')).map((n) => n.notebookId),
            ]),
          ];
      const scopes: string[] =
        feedSourceId === 'core'
          ? ['notebook/defaults']
          : [
              `feed:${feedSourceId}`,
              ...targetNbChunkIds
                .map((cId) => notebookSlugForChunkId(cId))
                .filter((slug): slug is string => Boolean(slug))
                .map((slug) => `notebook/${slug}`),
            ];
      const existingAll = await overrideStore.getAll();
      const existingByOvId = new Map(existingAll.map((ov) => [ov.id, ov]));
      const wantedIds = new Set<string>();
      const toPut: ScopedPropertyOverride[] = [];
      for (const [idx, row] of write.rows.entries()) {
        const parsed = parse(row.content);
        if (!parsed) continue;
        for (const scope of scopes) {
          const ovId = makeScopedOverrideId(scope, kind, parsed.slug);
          wantedIds.add(ovId);
          const priorOv = existingByOvId.get(ovId);
          // User-origin property overrides are untouchable on seed/feed import.
          if (priorOv && priorOv.seedOrigin !== 'seed') continue;
          const candidate: ScopedPropertyOverride = {
            id: ovId,
            notebookId: scope,
            kind,
            slug: parsed.slug,
            label: parsed.label,
            ownerNoteId: ids[idx],
            rawContent: row.content,
            payload: parsed as unknown as Record<string, unknown>,
            seedOrigin: 'seed',
            feedSourceId,
            updatedAt: write.meta.importedAt,
          };
          if (!priorOv || !equal(priorOv, candidate)) toPut.push(candidate);
        }
      }
      if (toPut.length > 0) await overrideStore.putMany(toPut);
      for (const existingOv of existingAll) {
        if (
          existingOv.seedOrigin === 'seed' &&
          existingOv.feedSourceId === feedSourceId &&
          existingOv.kind === kind &&
          !wantedIds.has(existingOv.id) &&
          (!existingOv.ownerNoteId || !declared.has(existingOv.ownerNoteId))
        ) {
          await overrideStore.delete(existingOv.id);
        }
      }
    };
    if (write.chunkId === EFFORTS_CHUNK_ID) {
      result.totalEfforts = await applyDefinitionChunk(tx.readwrite('efforts'), noteStore, parseEffortFile, 'efforts', seedSource, incomingRank, otherCheckpoints, priorIds, write.rows, ids, owned, existingById, allIds);
      await recordSeedPropertyOverrides('effort', parseEffortFile);
    }
    if (write.chunkId === EQUIPMENT_CHUNK_ID) {
      result.totalEquipment = await applyDefinitionChunk(tx.readwrite('equipment'), noteStore, parseEquipmentFile, 'equipment', seedSource, incomingRank, otherCheckpoints, priorIds, write.rows, ids, owned, existingById, allIds);
      await recordSeedPropertyOverrides('equipment', parseEquipmentFile);
    }
    if (changedNotes.length) await noteStore.putMany(changedNotes);
    if (revisions.length) await revisionStore.putMany(revisions);
    await putChanged(indexStore, blocks, blocks.map((b) => b.id));
    await putChanged(effortLinks, blockEfforts, blockEfforts.map((b) => b.id));
    await putChanged(equipmentLinks, blockEquipment, blockEquipment.map((b) => b.id));
    await putChanged(sessionStore, sessions, sessions.map((session) => session.id));
    await putChanged(eventStore, events, events.map((event) => event.id));
    if (changedTags.length) await tagsStore.putMany([...new Map(changedTags.map((t) => [t.id, t])).values()]);
    if (noteTags.length) await tagLinks.putMany(noteTags);
    await putChanged(tx.readwrite('page'), pages, pages.map((p) => p.id));
    await putChanged(pageLinks, pageNotes, pageNotes.map((p) => p.id));
    await metaStore.put(write.meta);
    return result;
}

/** One checkpoint's claim on a note: the feed that delivered it, the chunk
 *  it came from, and the checkpoint's precedence rank. */
interface FeedClaim {
  sourceId: string;
  chunkId: string;
  rank: number;
  key: string;
}

/**
 * The feed that owns a note, from the checkpoints that claim it.
 *
 * The chunk the note was written from names its feed most precisely; when
 * no claim carries that chunk, the highest-precedence checkpoint wins, and
 * the lowest checkpoint key breaks a tie. Deterministic either way: the
 * same checkpoints always name the same feed.
 */
function owningFeed(claims: FeedClaim[], note: Note): FeedClaim {
  const byChunk = note.seedChunkId ? claims.filter((claim) => claim.chunkId === note.seedChunkId) : [];
  const pool = byChunk.length > 0 ? byChunk : claims;
  return [...pool].sort((a, b) => b.rank - a.rank || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))[0]!;
}

/**
 * Stamp feed provenance on notes imported before the feed stamp existed.
 *
 * The checkpoint metadata is the source of truth: every `seed:<sourceId>`
 * checkpoint records the notes its chunks delivered, so the feed that
 * delivered a note is the checkpoint that owns it — no republication and no
 * read-time derivation from the seed stamps.
 *
 * - A note the user owns (`seedOrigin: 'user'`) is never stamped: the
 *   user's copy stays the user's.
 * - Content is never rewritten — only the provenance and the revision move.
 * - The stamp advances the note's revision, because the provenance is part
 *   of the note: an unchanged revision would let a peer keep its older,
 *   unstamped copy (equal revisions merge by arrival order, not by
 *   content).
 * - A stamped note is never stamped again: the repair is idempotent.
 *
 * Returns the number of notes stamped.
 */
export async function backfillFeedProvenance(storage: IStorage): Promise<number> {
  return storage.transaction(['meta', 'notes', 'block_index'], 'readwrite', async (tx) => {
    const metaStore = tx.readwrite('meta');
    const claims = new Map<string, FeedClaim[]>();
    for (const row of await metaStore.getAll()) {
      const meta = row as unknown as SeedMetaRecord | undefined;
      if (!meta || typeof meta.key !== 'string' || !meta.key.startsWith('seed:')) continue;
      const sourceId = meta.key.slice('seed:'.length);
      const rank = seedPrecedenceRank(meta.key, meta.tier);
      for (const [chunkId, chunk] of Object.entries(meta.chunks ?? {})) {
        for (const noteId of chunk.noteIds ?? []) {
          const list = claims.get(noteId) ?? [];
          list.push({ sourceId, chunkId, rank, key: meta.key });
          claims.set(noteId, list);
        }
      }
    }
    if (claims.size === 0) return 0;
    const noteStore = tx.readwrite('notes');
    const indexStore = tx.readwrite('block_index');
    const ids = [...claims.keys()];
    const stored = await noteStore.getMany(ids);
    const repaired: { id: string; sourceRevision: number }[] = [];
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i]!;
      const note = stored[i] as Note | undefined;
      // Only seed-delivered notes carry a feed, and only an unstamped one
      // needs the repair.
      if (!note || note.seedOrigin !== 'seed' || note.feedSourceId) continue;
      const owner = owningFeed(claims.get(id)!, note);
      const sourceRevision = note.sourceRevision + 1;
      const blocks = Object.fromEntries(
        Object.entries(note.blocks).map(([blockId, block]) => [blockId, { ...block, sourceRevision }]),
      );
      await noteStore.put({ ...note, blocks, sourceRevision, feedOrigin: 'feed', feedSourceId: owner.sourceId });
      repaired.push({ id, sourceRevision });
    }
    // The block projections carry the note's revision — keep them in step.
    if (repaired.length > 0) {
      const revisions = new Map(repaired.map((entry) => [entry.id, entry.sourceRevision]));
      const projections = await indexStore.getAllFromIndexMany('by-note', repaired.map((entry) => entry.id));
      const changed = projections.flatMap((rows) => rows.flatMap((row) => {
        const revision = revisions.get(row.noteId);
        return revision !== undefined && row.sourceRevision !== revision ? [{ ...row, sourceRevision: revision }] : [];
      }));
      if (changed.length > 0) await indexStore.putMany(changed);
    }
    return repaired.length;
  });
}

/**
 * One-time migration of the retired collection/feed wire identities to the
 * notebook vocabulary (ticket 12): checkpoint chunk keys, note rows, and the
 * block projections/effort/equipment links that carry source identities.
 *
 * Pure rewrites via the shared `notebookVocabulary` helpers — content is
 * never touched, only addressing. Idempotent: already-migrated rows pass
 * `hasLegacyIdentity`, so a re-run writes nothing. Must run BEFORE the first
 * sync against a notebook-vocabulary manifest: the new chunk ids
 * (`notebook.<slug>`) claim the same notes the old ids (`collection.<slug>`
 * / `feed.<slug>`) delivered, and the checkpoint membership is how ownership
 * is proven. Returns the number of rows rewritten.
 */
export async function migrateNotebookVocabulary(storage: IStorage): Promise<number> {
  return storage.transaction(['meta', 'notes', 'block_index', 'block_efforts', 'block_equipment'], 'readwrite', async (tx) => {
    let migrated = 0;
    // 1. Checkpoint chunk keys — the membership proof itself migrates.
    const metaStore = tx.readwrite('meta');
    for (const row of await metaStore.getAll()) {
      const meta = row as SeedMetaRecord | undefined;
      if (!meta || typeof meta.key !== 'string' || !meta.key.startsWith('seed:')) continue;
      const chunks = meta.chunks ?? {};
      let renamed = false;
      const next: SeedMetaRecord['chunks'] = {};
      for (const [chunkId, chunk] of Object.entries(chunks)) {
        const id = migrateLegacyChunkId(chunkId);
        if (id !== chunkId) renamed = true;
        next[id] = next[id] && next[id] !== chunk
          ? { ...next[id], noteIds: [...new Set([...(next[id].noteIds ?? []), ...(chunk.noteIds ?? [])])] }
          : chunk;
      }
      if (renamed) { await metaStore.put({ ...meta, chunks: next }); migrated++; }
    }
    // 2. Rows carrying source identities (notes, block projections, links).
    for (const storeName of ['notes', 'block_index', 'block_efforts', 'block_equipment'] as const) {
      const store = tx.readwrite(storeName);
      for (const row of await store.getAll()) {
        const record = row as unknown as Record<string, unknown>;
        if (!hasLegacyIdentity(record)) continue;
        await store.put(migrateLegacyRow(record) as unknown as typeof row);
        migrated++;
      }
    }
    return migrated;
  });
}

