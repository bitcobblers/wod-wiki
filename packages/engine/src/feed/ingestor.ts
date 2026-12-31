/**
 * VaultIngestor & PublicationManager — transactional Note/Telemetry ingestion,
 * zero-import remote preview, single-Note cloning, and Publication Visibility
 * controls over IStorage.
 */

import {
  BUILTIN_NOTEBOOKS,
  KNOWN_SECTION_WIDGETS,
  blockContentId,
  derivePublicationVisibility,
  isNonPublishableNotebook,
  isPublishableNotebookLanding,
  isSystemReadOnlyNotebook,
  notebookSlugFromId,
  parseDocumentSections,
  parseNoteBundleFromJsonl,
  reconcileNoteBlocks,
  serializeNoteBundleToJsonl,
  toNotebookId,
  type BlockEffort,
  type BlockEquipment,
  type BlockIndexRow,
  type BlockRevision,
  type EventRecord,
  type Note,
  type NoteBlock,
  type NoteKind,
  type NoteProvenance,
  type NoteTag,
  type NoteTelemetryBundle,
  type NotebookLink,
  type PublicationVisibilitySummary,
  type Session,
  type Tag,
} from '@bitcobblers/wod-wiki-core';
import {
  bundledEfforts,
  createReferenceIndex,
  extractStatementRefs,
  parseScript,
  type ReferenceIndex,
} from '@bitcobblers/wod-wiki-lang';
import type { IReadWriteStore, IStorage } from '@bitcobblers/wod-wiki-storage';
import { notebookOfItem, notebooksOfItem } from '@bitcobblers/wod-wiki-wql';
import { getNoteNotebooks, makeNotebookLinkId } from '../notebook/membership';
import { snapshotNoteRevisionIfHasSessionsInTx } from '../notebook/schedule';
import {
  composeNoteMarkdown,
  csvToTelemetryBundle,
  extractTypedTags,
  parseFrontmatterDateMs,
  parseNoteMarkdown,
  readFrontmatterMeta,
  telemetryBundleToCsv,
} from '../exchange';
import {
  SEED_REGISTERED_WIDGETS,
  notebookSlugForChunkId,
  type NotebookIndex,
  type NotebookOverrideEntry,
  type SeedRecordRef,
  type SeedRow,
  type SeedStatementSummary,
} from '../seed/contract';
import { seedNoteId } from '../seed/runtime';
import { assertNotebookIndex, assertSeedRow } from '../seed/validation';
import {
  advanceFeedNoteRevisionInTx,
  applyNotebookIndexOverrides,
  listFeedSubscriptionsHeadless,
  readFeedRegistryHeadless,
  reconcileRemovedFeedNoteIdsInTx,
  reconcileRemovedFeedRecords,
  type RetentionNote,
} from './lifecycle';
import { decodeUtf8, FeedTreeError, HttpFeedTree, type FeedTreeReader, type FetchLike } from './tree';

function mintUuidV4(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

// ── Publication Visibility management over IStorage ─────────────────────────

export async function getNotePublicationSummary(
  storage: IStorage,
  noteId: string,
): Promise<PublicationVisibilitySummary> {
  const note = await storage.readonly('notes').get(noteId);
  if (!note) {
    return derivePublicationVisibility({ notebookPublic: false, publicSessions: 0, totalSessions: 0 });
  }

  if (isPublishableNotebookLanding(note)) {
    const notebookPublic = note.public === true;
    const [allNotes, allSessions] = await Promise.all([
      storage.readonly('notes').getAll(),
      storage.readonly('sessions').getAll(),
    ]);
    let linkedNoteIds = new Set<string>();
    try {
      const links = await storage.readonly('notebook_links').getAllFromIndex('by-notebook', note.id);
      linkedNoteIds = new Set(links.filter((l) => l.targetKind === 'note').map((l) => l.noteId));
    } catch {
      // Optional index on lightweight mocks
    }
    const memberIds = new Set(
      allNotes
        .filter((n) => !isPublishableNotebookLanding(n) && (linkedNoteIds.has(n.id) || notebooksOfItem(n).includes(toNotebookId(note.id))))
        .map((n) => n.id),
    );
    const nbSessions = allSessions.filter((s) => memberIds.has(s.noteId));
    const pubCount = nbSessions.filter((s) => s.public === true).length;
    return derivePublicationVisibility({
      notebookPublic,
      publicSessions: pubCount,
      totalSessions: nbSessions.length,
      notebookId: note.id,
      notebookIds: [note.id],
      publicNotebookIds: notebookPublic ? [note.id] : [],
    });
  }

  const linkedNotebooks = await getNoteNotebooks(storage, note.id);
  const candidateNotebooks = linkedNotebooks.length > 0
    ? linkedNotebooks
    : (note.notebookId ? [toNotebookId(note.notebookId)] : notebooksOfItem(note));

  const publicNotebookIds: string[] = [];
  for (const nbId of candidateNotebooks) {
    if (isNonPublishableNotebook(nbId)) continue;
    const landing = await storage.readonly('notes').get(nbId);
    if (landing && isPublishableNotebookLanding(landing) && landing.public === true) {
      publicNotebookIds.push(nbId);
    }
  }
  const notebookPublic = publicNotebookIds.length > 0;
  const primaryNbId =
    publicNotebookIds[0] ??
    candidateNotebooks.find((id) => !isNonPublishableNotebook(id)) ??
    candidateNotebooks[0] ??
    notebookOfItem(note);

  let noteSessions: Session[];
  try {
    noteSessions = await storage.readonly('sessions').getAllFromIndex('by-note', noteId);
  } catch {
    noteSessions = (await storage.readonly('sessions').getAll()).filter((s) => s.noteId === noteId);
  }
  const publicSessions = noteSessions.filter((s) => s.public === true).length;
  return derivePublicationVisibility({
    notebookPublic,
    publicSessions,
    totalSessions: noteSessions.length,
    notebookId: primaryNbId,
    notebookIds: [...candidateNotebooks],
    publicNotebookIds,
  });
}

export async function setNotebookPublic(
  storage: IStorage,
  notebookIdOrSlug: string,
  isPublic: boolean,
): Promise<Note> {
  const notebookId = toNotebookId(notebookIdOrSlug);
  if (isNonPublishableNotebook(notebookId)) {
    throw new Error(`Notebook '${notebookId}' is private or system-managed and cannot be published.`);
  }
  return storage.transaction(['notes'], 'readwrite', async (tx) => {
    const store = tx.readwrite('notes');
    const existing = await store.get(notebookId);
    if (existing && (existing.feedOrigin === 'feed' || existing.seedOrigin === 'seed')) {
      throw new Error(`Subscribed feed notebooks cannot be published directly (${notebookId}). Clone into a user notebook first.`);
    }
    const slug = notebookSlugFromId(notebookId);
    const builtin = BUILTIN_NOTEBOOKS.find((b) => b.slug === slug);
    const canonicalTitle = builtin?.name ?? slug;
    const canonicalRawContent = builtin
      ? `---\ndescription: ${JSON.stringify(builtin.description)}\nicon: ${JSON.stringify(builtin.icon)}\n---\n\n# ${builtin.name}\n`
      : `# ${slug}\n`;
    const needsTitleHeal = Boolean(builtin && (!existing?.title || existing.title === builtin.slug));
    const needsRawHeal = Boolean(
      existing && needsTitleHeal && existing.rawContent.trim() === `# ${builtin!.slug}`,
    );
    const base: Note = existing
      ? {
          ...existing,
          ...(needsTitleHeal ? { title: builtin!.name } : {}),
          ...(needsRawHeal
            ? {
                rawContent: canonicalRawContent,
                sourceRevision: (existing.sourceRevision ?? 0) + 1,
              }
            : {}),
        }
      : {
          id: notebookId,
          title: canonicalTitle,
          rawContent: canonicalRawContent,
          sourceRevision: 1,
          blocks: {},
          createdAt: Date.now(),
          notebookId,
          seedOrigin: 'user',
        };
    const updated: Note = {
      ...base,
      notebookId,
      public: isPublic,
    };
    await store.put(updated);
    return updated;
  });
}

export async function setSessionPublic(
  storage: IStorage,
  sessionId: string,
  isPublic: boolean,
): Promise<Session> {
  return storage.transaction(['sessions'], 'readwrite', async (tx) => {
    const store = tx.readwrite('sessions');
    const existing = await store.get(sessionId);
    if (!existing) {
      throw new Error(`Session not found: ${sessionId}`);
    }
    const updated: Session = { ...existing, public: isPublic };
    await store.put(updated);
    return updated;
  });
}

// ── Zero-import Remote Preview & Single-Record Clone ────────────────────────

let cachedDefaultReferenceIndex: ReferenceIndex | null = null;
function defaultLazyReferenceIndex(): ReferenceIndex {
  if (!cachedDefaultReferenceIndex) {
    cachedDefaultReferenceIndex = createReferenceIndex({
      efforts: [...bundledEfforts],
      equipment: [],
    });
  }
  return cachedDefaultReferenceIndex;
}

function titleFromMarkdown(path: string, markdown: string): string {
  const fm = readFrontmatterMeta(markdown);
  const fmTitle = typeof fm['title'] === 'string' ? fm['title'].trim().replace(/^["']|["']$/g, '') : '';
  if (fmTitle) return fmTitle;
  const heading = markdown.match(/^#\s+(.+)$/m)?.[1]?.trim();
  if (heading) return heading;
  return (path.split('/').at(-1) ?? path)
    .replace(/\.md$/i, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function notebookSlugFromFeedPath(path: string): string | undefined {
  const match = /^markdown\/notebooks\/([^/]+)\//.exec(path);
  return match?.[1] && match[1] !== '_root' ? match[1] : undefined;
}

export interface CompileMarkdownSeedRowInput {
  path: string;
  markdown: string;
  uuid?: string;
  commit?: string;
  version?: number;
  title?: string;
  date?: number;
  sourceId?: string;
  routeId?: string;
  createdAt?: number;
  referenceIndex?: ReferenceIndex;
}

/**
 * Compile a raw portable `.md` document into a validated `SeedRow` lazily
 * in-client (headless; zero DOM/React/Node fs dependencies).
 */
export async function compileSeedRowFromMarkdown(
  input: CompileMarkdownSeedRowInput,
): Promise<SeedRow> {
  const path = input.path.replace(/^\/+/, '');
  if (!path || path.split('/').includes('..')) {
    throw new Error(`Invalid seed markdown path: '${input.path}'`);
  }
  const content = input.markdown;
  const uuid = input.uuid || (await seedNoteId(path));
  const fm = readFrontmatterMeta(content);
  const title = input.title?.trim() || titleFromMarkdown(path, content);
  const rawDate = typeof fm['date'] === 'string' ? fm['date'] : undefined;
  const parsedDate = parseFrontmatterDateMs(rawDate);
  const createdAt = input.date ?? parsedDate ?? input.createdAt ?? 0;

  let ordinal = 0;
  const blocks: Record<string, NoteBlock> = reconcileNoteBlocks(content, {
    sourceRevision: 1,
    registeredWidgets: SEED_REGISTERED_WIDGETS,
    createId: () => `seed:${path}:${ordinal++}`,
  });

  const sections = parseDocumentSections(content, { registeredWidgets: SEED_REGISTERED_WIDGETS });
  const blockIndex: BlockIndexRow[] = Object.values(blocks).map((block, position) => {
    const section = sections.find((s) => s.from === block.from && s.to === block.to);
    const fingerprint =
      block.kind === 'wod'
        ? blockContentId(section?.scriptBlock?.content ?? content.slice(block.from, block.to))
        : undefined;
    return {
      id: `${uuid}:${block.id}`,
      noteId: uuid,
      blockId: block.id,
      blockVersion: 1,
      sourceRevision: 1,
      from: block.from,
      to: block.to,
      position,
      dataType: block.kind,
      ...(fingerprint ? { blockContentId: fingerprint } : {}),
      rawContent: content.slice(block.from, block.to),
      noteTitle: title,
      createdAt,
      isStatic: true,
      ...(input.sourceId ? { sourceId: input.sourceId } : {}),
      sourcePath: path,
      ...(input.routeId ? { routeId: input.routeId } : {}),
    };
  });

  const referenceIndex = input.referenceIndex ?? defaultLazyReferenceIndex();
  const blockEfforts: BlockEffort[] = [];
  const blockEquipment: BlockEquipment[] = [];

  for (const proj of blockIndex) {
    if (proj.dataType !== 'wod' || !proj.rawContent) continue;
    const sec = parseDocumentSections(proj.rawContent, { registeredWidgets: SEED_REGISTERED_WIDGETS }).find(
      (s) => s.scriptBlock,
    );
    const parsed = parseScript(sec?.scriptBlock?.content ?? proj.rawContent, { references: referenceIndex });
    const refs = extractStatementRefs(parsed.statements);

    const seenEfforts = new Set<string>();
    for (const rawSlug of refs.efforts) {
      const canonical = referenceIndex.resolveEffort(rawSlug)?.slug;
      if (!canonical || seenEfforts.has(canonical)) continue;
      seenEfforts.add(canonical);
      blockEfforts.push({
        id: `${proj.id}:${canonical}`,
        noteId: uuid,
        blockId: proj.blockId,
        ...(proj.blockContentId ? { blockContentId: proj.blockContentId } : {}),
        effortSlug: canonical,
        isStatic: true,
        sourcePath: path,
        createdAt,
      });
    }

    const seenEquipment = new Set<string>();
    for (const rawSlug of refs.equipment) {
      const canonical = referenceIndex.resolveEquipment(rawSlug)?.slug;
      if (!canonical || seenEquipment.has(canonical)) continue;
      seenEquipment.add(canonical);
      blockEquipment.push({
        id: `${proj.id}:${canonical}`,
        noteId: uuid,
        blockId: proj.blockId,
        ...(proj.blockContentId ? { blockContentId: proj.blockContentId } : {}),
        equipmentSlug: canonical,
        isStatic: true,
        sourcePath: path,
        createdAt,
      });
    }
  }

  return assertSeedRow({
    path,
    content,
    blocks,
    blockIndex,
    blockEfforts,
    blockEquipment,
    uuid,
    commit: input.commit ?? '',
    version: input.version ?? 1,
  });
}

async function readTextFromReaderOrUrl(
  reader: FeedTreeReader,
  target: string,
  fetchImpl?: FetchLike,
): Promise<string> {
  if (/^https?:\/\//i.test(target)) {
    const parsed = new URL(target);
    if (parsed.username || parsed.password) {
      throw new FeedTreeError('permission', 'Disallowed credentials in feed URL');
    }
    const doFetch = fetchImpl ?? ((input, init) => globalThis.fetch(input, init));
    const res = await doFetch(parsed.toString());
    if (res.status === 404) {
      throw new FeedTreeError('not-found', `HTTP 404 for ${parsed.toString()}`);
    }
    if (!res.ok) {
      throw new FeedTreeError('permission', `HTTP ${res.status} fetching ${parsed.toString()}`);
    }
    return await res.text();
  }
  return decodeUtf8(await reader.read(target));
}

export async function previewRemoteNotebook(
  reader: FeedTreeReader,
  indexPath: string,
): Promise<NotebookIndex> {
  const raw = decodeUtf8(await reader.read(indexPath));
  return assertNotebookIndex(JSON.parse(raw));
}

export async function previewRemoteRecord(
  reader: FeedTreeReader,
  recordOrPath: string | SeedRecordRef,
  options?: { fetchImpl?: FetchLike },
): Promise<SeedRow> {
  if (typeof recordOrPath === 'string') {
    if (/\.md$/i.test(recordOrPath)) {
      const markdown = await readTextFromReaderOrUrl(reader, recordOrPath, options?.fetchImpl);
      return compileSeedRowFromMarkdown({ path: recordOrPath, markdown });
    }
    const raw = await readTextFromReaderOrUrl(reader, recordOrPath, options?.fetchImpl);
    return assertSeedRow(JSON.parse(raw));
  }

  if (recordOrPath.recordPath) {
    try {
      const raw = await readTextFromReaderOrUrl(reader, recordOrPath.recordPath, options?.fetchImpl);
      return assertSeedRow(JSON.parse(raw));
    } catch (err) {
      const hasMarkdownFallback = Boolean(recordOrPath.rawUrl || /\.md$/i.test(recordOrPath.path));
      const isNotFound = err instanceof FeedTreeError && err.code === 'not-found';
      if (!isNotFound || !hasMarkdownFallback) throw err;
    }
  }

  const rawTarget = recordOrPath.rawUrl ?? recordOrPath.path;
  const markdown = await readTextFromReaderOrUrl(reader, rawTarget, options?.fetchImpl);
  return compileSeedRowFromMarkdown({
    path: recordOrPath.path,
    markdown,
    uuid: recordOrPath.uuid,
    commit: recordOrPath.commit,
    version: recordOrPath.version,
    title: recordOrPath.title,
    date: recordOrPath.date,
  });
}

export async function cloneRemoteRecord(
  storage: IStorage,
  reader: FeedTreeReader,
  input: {
    feedId: string;
    record: SeedRecordRef;
    targetNotebookId: string;
    sourceNotebookId?: string;
    includePublicTelemetry?: boolean;
  },
): Promise<Note> {
  const targetNotebookId = toNotebookId(input.targetNotebookId);
  if (isSystemReadOnlyNotebook(targetNotebookId)) {
    throw new Error(`Target notebook '${targetNotebookId}' is read-only`);
  }
  const seedRow = await previewRemoteRecord(reader, input.record);
  const newNoteId = mintUuidV4();
  const now = Date.now();

  const sourceRevision = 1;
  const blocks: Record<string, NoteBlock> = {};
  const revisions: BlockRevision[] = [];
  const blockIndex: BlockIndexRow[] = [];

  for (const [key, block] of Object.entries(seedRow.blocks)) {
    blocks[key] = { ...block, version: 1, sourceRevision: 1 };
    revisions.push({
      noteId: newNoteId,
      blockId: block.id,
      version: 1,
      kind: block.kind,
      rawContent: seedRow.content.slice(block.from, block.to),
      savedAt: now,
      ...(block.dialect ? { dialect: block.dialect } : {}),
      ...(block.sport ? { sport: block.sport } : {}),
    });
  }

  for (const proj of seedRow.blockIndex) {
    blockIndex.push({
      ...proj,
      id: `${newNoteId}:${proj.blockId}`,
      noteId: newNoteId,
      blockVersion: 1,
      sourceRevision: 1,
      isStatic: false,
      notebookId: targetNotebookId,
    });
  }

  const blockEfforts: BlockEffort[] = seedRow.blockEfforts.map((eff) => ({
    ...eff,
    id: `${newNoteId}:${eff.blockId}:${eff.effortSlug}`,
    noteId: newNoteId,
    isStatic: false,
  }));

  const blockEquipment: BlockEquipment[] = seedRow.blockEquipment.map((eq) => ({
    ...eq,
    id: `${newNoteId}:${eq.blockId}:${eq.equipmentSlug}`,
    noteId: newNoteId,
    isStatic: false,
  }));

  const inferredNbSlug = notebookSlugFromFeedPath(seedRow.path);
  const sourceNotebookId = input.sourceNotebookId
    ? toNotebookId(input.sourceNotebookId)
    : inferredNbSlug
      ? toNotebookId(inferredNbSlug)
      : undefined;
  const sourceNoteId = input.record.uuid || seedRow.uuid || (await seedNoteId(seedRow.path));
  const sourceVersion = input.record.version ?? seedRow.version;
  const sourceCommit = (input.record.commit || seedRow.commit) || undefined;
  const provenance: NoteProvenance = {
    sourceNoteId,
    ...(sourceVersion !== undefined ? { sourceVersion } : {}),
    ...(sourceCommit ? { sourceCommit } : {}),
    feedSourceId: input.feedId,
    ...(sourceNotebookId ? { sourceNotebookId } : {}),
    sourcePath: seedRow.path,
    clonedAt: now,
  };

  const clonedNote: Note = {
    id: newNoteId,
    title: input.record.title || seedRow.blockIndex[0]?.noteTitle || 'Cloned Note',
    rawContent: seedRow.content,
    sourceRevision,
    blocks,
    ...(input.record.date !== undefined ? { date: input.record.date } : {}),
    createdAt: now,
    notebookId: targetNotebookId,
    notebookIds: [targetNotebookId],
    provenance,
    sourceId: `feed:${input.feedId}/${seedRow.path}`,
    sourcePath: seedRow.path,
    seedOrigin: 'user',
  };

  const clonedSessions: Session[] = [];
  const clonedEvents: EventRecord[] = [];
  if (input.includePublicTelemetry !== false && seedRow.telemetry) {
    const sessionIdMap = new Map<string, string>();
    for (const s of seedRow.telemetry.sessions) {
      const nextSid = mintUuidV4();
      sessionIdMap.set(s.id, nextSid);
      clonedSessions.push({
        ...s,
        id: nextSid,
        noteId: newNoteId,
        public: false,
      });
    }
    for (const ev of seedRow.telemetry.events) {
      const nextSid = sessionIdMap.get(ev.resultId);
      if (!nextSid) continue;
      clonedEvents.push({
        ...ev,
        id: `${nextSid}:${ev.id}`,
        resultId: nextSid,
        noteId: newNoteId,
      });
    }
  }

  const notebookLink: NotebookLink = {
    id: makeNotebookLinkId(targetNotebookId, 'note', newNoteId),
    notebookId: targetNotebookId,
    targetKind: 'note',
    targetId: newNoteId,
    noteId: newNoteId,
    createdAt: now,
  };

  await storage.transaction(
    ['notes', 'block_revisions', 'block_index', 'block_efforts', 'block_equipment', 'sessions', 'events', 'notebook_links'],
    'readwrite',
    async (tx) => {
      const landing = await tx.readonly('notes').get(targetNotebookId);
      if (landing && (landing.feedOrigin === 'feed' || landing.seedOrigin === 'seed')) {
        throw new Error(`Target notebook '${targetNotebookId}' is read-only`);
      }
      await tx.readwrite('notes').put(clonedNote);
      await tx.readwrite('notebook_links').put(notebookLink);
      if (revisions.length > 0) await tx.readwrite('block_revisions').putMany(revisions);
      if (blockIndex.length > 0) await tx.readwrite('block_index').putMany(blockIndex);
      if (blockEfforts.length > 0) await tx.readwrite('block_efforts').putMany(blockEfforts);
      if (blockEquipment.length > 0) await tx.readwrite('block_equipment').putMany(blockEquipment);
      if (clonedSessions.length > 0) await tx.readwrite('sessions').putMany(clonedSessions);
      if (clonedEvents.length > 0) await tx.readwrite('events').putMany(clonedEvents);
    },
  );

  return clonedNote;
}

async function clearRowsByNoteIndex<T>(
  store: IReadWriteStore<T>,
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
 * Persist an on-demand fetched/compiled remote workout under its canonical
 * UUID with `retention: 'cached'` and `upstreamStatus: 'live'`.
 * Never overwrites user-authored notes or `session-pinned` local copies.
 */
export async function materializeCachedRemoteRecord(
  storage: IStorage,
  input: {
    feedId?: string;
    notebookId?: string;
    notebookSlug?: string;
    record?: SeedRecordRef;
    seedRow: SeedRow;
    retention?: 'cached' | 'schedule-pinned' | 'session-pinned';
    upstreamStatus?: 'live' | 'unsubscribed' | 'removed';
  },
): Promise<RetentionNote> {
  const canonicalId = input.record?.uuid || input.seedRow.uuid || (await seedNoteId(input.seedRow.path));
  const inferredNbSlug = input.notebookSlug ?? notebookSlugFromFeedPath(input.seedRow.path);
  const notebookId = input.notebookId
    ? toNotebookId(input.notebookId)
    : inferredNbSlug
      ? toNotebookId(inferredNbSlug)
      : undefined;
  const seedChunkId = inferredNbSlug
    ? `notebook.${inferredNbSlug}`
    : notebookId
      ? `notebook.${notebookId.replace(/^notebook\//, '')}`
      : undefined;
  const version = input.record?.version ?? input.seedRow.version ?? 1;
  const title =
    input.record?.title ||
    input.seedRow.blockIndex[0]?.noteTitle ||
    titleFromMarkdown(input.seedRow.path, input.seedRow.content);
  const commit = (input.record?.commit || input.seedRow.commit) || undefined;
  const now = Date.now();

  return storage.transaction(
    ['notes', 'block_revisions', 'note_revisions', 'sessions', 'block_index', 'block_efforts', 'block_equipment', 'tags', 'note_tags'],
    'readwrite',
    async (tx) => {
      const notesStore = tx.readwrite('notes');
      const existing = (await notesStore.get(canonicalId)) as RetentionNote | undefined;
      if (existing) {
        const isUserOwned =
          existing.seedOrigin !== 'seed' && existing.feedOrigin !== 'feed' && !existing.retention;
        const isPinned = existing.retention === 'session-pinned' || existing.retention === 'schedule-pinned';
        const isOutOfPhaseUpgrade =
          isPinned &&
          existing.bodyVersion !== undefined &&
          version > existing.bodyVersion;
        if (isUserOwned || (isPinned && !isOutOfPhaseUpgrade)) {
          return existing;
        }
        if (isOutOfPhaseUpgrade) {
          await snapshotNoteRevisionIfHasSessionsInTx(tx, existing, now);
        }
        if (
          existing.rawContent === input.seedRow.content &&
          Object.keys(existing.blocks).length > 0 &&
          existing.retention === 'cached'
        ) {
          if (
            existing.upstreamStatus !== (input.upstreamStatus ?? 'live') ||
            existing.bodyVersion !== version ||
            (input.feedId && existing.feedSourceId !== input.feedId)
          ) {
            const refreshed: RetentionNote = {
              ...existing,
              bodyVersion: version,
              ...(input.feedId ? { feedOrigin: 'feed', feedSourceId: input.feedId } : {}),
              upstreamStatus: input.upstreamStatus ?? 'live',
            };
            await notesStore.put(refreshed);
            return refreshed;
          }
          return existing;
        }
      }

      const sourceRevision = existing
        ? Math.max(existing.sourceRevision + 1, version)
        : 1;
      const blocks: Record<string, NoteBlock> = {};
      const revisions: BlockRevision[] = [];
      const revStore = tx.readwrite('block_revisions');
      const isInitialBlockPopulation = !existing || Object.keys(existing.blocks).length === 0;
      const blockVer = isInitialBlockPopulation ? 1 : sourceRevision;

      for (const [key, block] of Object.entries(input.seedRow.blocks)) {
        blocks[key] = { ...block, version: blockVer, sourceRevision };
        const existingRev = await revStore.get([canonicalId, block.id, blockVer]).catch(() => undefined);
        if (!existingRev) {
          revisions.push({
            noteId: canonicalId,
            blockId: block.id,
            version: blockVer,
            kind: block.kind,
            rawContent: input.seedRow.content.slice(block.from, block.to),
            savedAt: now,
            ...(block.dialect ? { dialect: block.dialect } : {}),
            ...(block.sport ? { sport: block.sport } : {}),
          });
        }
      }

      const cachedSourceId = input.feedId ? `feed:${input.feedId}/${input.seedRow.path}` : input.seedRow.path;
      const blockIndexStore = tx.readwrite('block_index');
      const blockEffortsStore = tx.readwrite('block_efforts');
      const blockEquipmentStore = tx.readwrite('block_equipment');
      await clearRowsByNoteIndex(blockIndexStore, canonicalId, (r) => r.id);
      await clearRowsByNoteIndex(blockEffortsStore, canonicalId, (r) => r.id);
      await clearRowsByNoteIndex(blockEquipmentStore, canonicalId, (r) => r.id);

      const wodBlocksCount = input.seedRow.blockIndex.filter((b) => b.dataType === 'wod').length;
      const blockIndex: BlockIndexRow[] = input.seedRow.blockIndex.map((proj) => {
        let statements = proj.statements;
        if (!statements && proj.dataType === 'wod' && input.record?.statements?.length) {
          const matching = input.record.statements.filter((s) => s.blockId === proj.blockId);
          statements = matching.length > 0 ? matching : (wodBlocksCount === 1 ? [...input.record.statements] : undefined);
        }
        return {
          ...proj,
          id: `${canonicalId}:${proj.blockId}`,
          noteId: canonicalId,
          blockVersion: blockVer,
          sourceRevision,
          isStatic: true,
          sourceId: cachedSourceId,
          sourcePath: input.seedRow.path,
          ...(notebookId ? { notebookId } : {}),
          ...(statements?.length ? { statements } : {}),
        };
      });
      const blockEfforts: BlockEffort[] = input.seedRow.blockEfforts.map((eff) => ({
        ...eff,
        id: `${canonicalId}:${eff.blockId}:${eff.effortSlug}`,
        noteId: canonicalId,
        isStatic: true,
      }));
      const blockEquipment: BlockEquipment[] = input.seedRow.blockEquipment.map((eq) => ({
        ...eq,
        id: `${canonicalId}:${eq.blockId}:${eq.equipmentSlug}`,
        noteId: canonicalId,
        isStatic: true,
      }));

      const nextRetention =
        existing?.retention === 'session-pinned' || existing?.retention === 'schedule-pinned'
          ? existing.retention
          : (input.retention ?? 'cached');
      const cachedNote: RetentionNote = {
        id: canonicalId,
        title,
        rawContent: input.seedRow.content,
        sourceRevision,
        bodyVersion: version,
        blocks,
        ...(input.record?.type ? { type: input.record.type } : existing?.type ? { type: existing.type } : {}),
        ...(input.record?.tags?.length ? { tags: [...input.record.tags] } : existing?.tags?.length ? { tags: [...existing.tags] } : {}),
        ...(input.record?.date !== undefined ? { date: input.record.date } : existing?.date !== undefined ? { date: existing.date } : {}),
        createdAt: existing?.createdAt ?? input.record?.date ?? now,
        ...(notebookId ? { notebookId, notebookIds: [notebookId] } : existing?.notebookId ? { notebookId: existing.notebookId } : {}),
        ...(input.feedId ? { feedOrigin: 'feed' as const, feedSourceId: input.feedId } : existing?.feedOrigin ? { feedOrigin: existing.feedOrigin, feedSourceId: existing.feedSourceId } : {}),
        seedOrigin: 'seed',
        ...(seedChunkId ? { seedChunkId } : existing?.seedChunkId ? { seedChunkId: existing.seedChunkId } : {}),
        seedVersion: version,
        ...(commit ? { seedCommit: commit } : {}),
        sourceId: cachedSourceId,
        sourcePath: input.seedRow.path,
        retention: nextRetention,
        upstreamStatus: input.upstreamStatus ?? 'live',
      };

      await notesStore.put(cachedNote);
      if (revisions.length > 0) await revStore.putMany(revisions);
      if (blockIndex.length > 0) await blockIndexStore.putMany(blockIndex);
      if (blockEfforts.length > 0) await blockEffortsStore.putMany(blockEfforts);
      if (blockEquipment.length > 0) await blockEquipmentStore.putMany(blockEquipment);

      const noteTagsStore = tx.readwrite('note_tags');
      const tagsStore = tx.readwrite('tags');
      await clearRowsByNoteIndex(noteTagsStore, canonicalId, (r) => r.id);
      const extractedTags = extractTypedTags(input.seedRow.content);
      if (extractedTags.length > 0) {
        const allTags = await tagsStore.getAll();
        const tagsByLabel = new Map(allTags.map((t) => [t.label, t]));
        const changedTags: Tag[] = [];
        const newLinks: NoteTag[] = [];
        const seenTagIds = new Set<string>();
        for (const item of extractedTags) {
          let tag = tagsByLabel.get(item.label);
          if (!tag) {
            const tagId = await seedNoteId(`tag:${item.label}`);
            tag = { id: tagId, label: item.label, ...(item.type ? { type: item.type } : {}), createdAt: now };
            tagsByLabel.set(item.label, tag);
            changedTags.push(tag);
          } else if (item.type && !tag.type) {
            tag = { ...tag, type: item.type };
            tagsByLabel.set(item.label, tag);
            changedTags.push(tag);
          }
          if (!seenTagIds.has(tag.id)) {
            seenTagIds.add(tag.id);
            newLinks.push({ id: `${canonicalId}:${tag.id}`, noteId: canonicalId, tagId: tag.id });
          }
        }
        if (changedTags.length > 0) await tagsStore.putMany(changedTags);
        if (newLinks.length > 0) await noteTagsStore.putMany(newLinks);
      }

      return cachedNote;
    },
  );
}

export interface HydrateNoteBodyResult {
  /** The note with its body loaded — the same Note when no hydration was needed. */
  note: RetentionNote;
  /** True when a lazily-deferred body was fetched from the upstream feed and persisted this call. */
  hydrated: boolean;
}

/** A body-lazy feed record: metadata is stored but the Markdown body was never downloaded. */
export function isLazyFeedNote(note: Note): boolean {
  return note.rawContent.length === 0 && note.feedOrigin === 'feed' && Boolean(note.feedSourceId);
}

/** Resolves a feed's base URL from the persisted subscription or custom-feed registry. */
async function resolveFeedUrlForNote(storage: IStorage, feedId: string): Promise<string | undefined> {
  const subscriptions = await listFeedSubscriptionsHeadless(storage);
  const fromSubscription = subscriptions[feedId]?.url?.trim();
  if (fromSubscription) return fromSubscription;
  const registry = await readFeedRegistryHeadless(storage);
  return registry.customFeeds.find((feed) => feed.id === feedId)?.url?.trim() || undefined;
}

/**
 * Hydrates the lazily-deferred body of an index-only Feed Note (`retention:
 * 'indexed'`, empty `rawContent`) by fetching its versioned record from the
 * upstream feed and materializing the cached body in place — the same
 * transition an on-demand note open performs. Clone/fork flows call this
 * before copying content so a metadata-only (index-only) subscription never
 * yields an empty user copy.
 *
 * Notes that already carry a body, and non-feed notes, pass through
 * untouched. When the body is missing but cannot be fetched (no configured
 * feed URL, network failure) a descriptive error is thrown instead of
 * silently cloning an empty Note.
 */
export async function hydrateIndexedNoteBody(
  storage: IStorage,
  source: RetentionNote | Note | string,
  options: { fetchImpl?: FetchLike } = {},
): Promise<HydrateNoteBodyResult> {
  const note: RetentionNote | undefined =
    typeof source === 'string'
      ? ((await storage.readonly('notes').get(source)) as RetentionNote | undefined)
      : (source as RetentionNote);
  if (!note) {
    const missingId = typeof source === 'string' ? source : source.id;
    throw new Error(`Note not found: ${missingId}`);
  }
  if (!isLazyFeedNote(note)) {
    return { note, hydrated: false };
  }

  const feedId = note.feedSourceId!;
  const feedUrl = await resolveFeedUrlForNote(storage, feedId);
  if (!feedUrl) {
    throw new Error(
      `Feed Note "${note.title}" (${note.id}) has no downloaded body and its feed URL is not configured — open the Note once or subscribe offline-full before cloning it.`,
    );
  }

  const version = note.seedVersion ?? note.sourceRevision ?? 1;
  const record: SeedRecordRef = {
    uuid: note.id,
    path: note.sourcePath ?? '',
    recordPath: `records/${note.id}@v${version}.json`,
    commit: note.seedCommit ?? '',
    version,
    sha256: '',
    title: note.title,
    ...(note.date !== undefined ? { date: note.date } : {}),
    ...(note.type ? { type: note.type } : {}),
    ...(note.tags?.length ? { tags: [...note.tags] } : {}),
  };
  const tree = new HttpFeedTree(feedUrl, options.fetchImpl);
  let seedRow: SeedRow;
  try {
    seedRow = await previewRemoteRecord(tree, record);
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    throw new Error(
      `Feed Note "${note.title}" (${note.id}) has no downloaded body and its record could not be fetched from feed "${feedId}": ${reason}`,
      { cause: err },
    );
  }

  const notebookSlug =
    (note.seedChunkId ? notebookSlugForChunkId(note.seedChunkId) : undefined) ??
    (note.notebookIds?.[0] ? notebookSlugFromId(note.notebookIds[0]) : undefined) ??
    notebookSlugFromFeedPath(record.path);
  const hydrated = await materializeCachedRemoteRecord(storage, {
    feedId,
    ...(notebookSlug ? { notebookSlug } : {}),
    record,
    seedRow,
    retention: 'cached',
    upstreamStatus: 'live',
  });
  return { note: hydrated, hydrated: true };
}

export const DEFAULT_METADATA_INGEST_BATCH_SIZE = 40;

export interface IngestNotebookMetadataIndexInput {
  feedId: string;
  notebookId: string;
  records: readonly SeedRecordRef[];
  remove?: readonly string[];
  liveUuids?: ReadonlySet<string>;
  overrides?: readonly NotebookOverrideEntry[];
  batchSize?: number;
  importedAt?: number;
  onBatch?: (progress: { processed: number; total: number }) => void;
}

export interface IngestNotebookMetadataIndexResult {
  upsertedNotes: number;
  updatedNotes: number;
  snapshottedRevisions: number;
  skippedUserOwned: number;
  deletedNotes: number;
  preservedPinned: number;
  blockIndexRows: number;
  blockEffortRows: number;
  blockEquipmentRows: number;
  noteTagRows: number;
  overridesUpserted: number;
  overridesDeleted: number;
}

function deriveNotebookSourceIdFromPath(path: string, nbSlug: string): string {
  if (path.startsWith('markdown/notebooks/')) {
    const rel = path.slice('markdown/notebooks/'.length).replace(/\.md$/i, '');
    const segs = rel.split('/');
    const stem = segs.at(-1) ?? '';
    if (segs.length === 2 && stem.toLowerCase() === 'readme') {
      return `notebook:${segs[0]}`;
    }
    return `notebook:${rel}`;
  }
  const stem = (path.split('/').at(-1) ?? 'note').replace(/\.md$/i, '');
  return `notebook:${nbSlug}/${stem}`;
}

function summarizeStatementGroup(stmts: readonly SeedStatementSummary[]): string {
  return stmts
    .map((s) => {
      const parts: string[] = [];
      if (s.timer) parts.push(s.timer);
      if (s.rounds !== undefined) parts.push(`${s.rounds} rounds`);
      if (s.metrics?.length) {
        for (const m of s.metrics) {
          parts.push(m.unit ? `${m.value}${m.unit}` : String(m.value));
        }
      }
      if (s.equipment?.length) parts.push(s.equipment.join(', '));
      if (s.effort) parts.push(s.effort);
      return parts.join(' ');
    })
    .filter(Boolean)
    .join('\n');
}

async function clearStaticRowsByNote<T extends { isStatic?: boolean }>(
  store: IReadWriteStore<T>,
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
    if (row.isStatic === false) continue;
    const key = keyOf(row);
    if (key !== undefined) await store.delete(key);
  }
}

/**
 * Headless Metadata-Full / Body-Lazy index ingestion: writes lightweight `Note`
 * stubs (`retention: 'indexed'`, `rawContent: ''`, `bodyVersion: undefined`,
 * `sourceRevision: rec.version`, `type: rec.type ?? 'note'`, `tags: rec.tags`),
 * `note_tags`, `block_efforts`, `block_equipment`, `block_index` summary rows,
 * and `property_overrides` in micro-batches (default batch size 40) without
 * needing `chunks/*.json`.
 *
 * Advances out-of-phase existing Notes via Decision-5 (`snapshotNoteRevisionIfHasSessionsInTx`
 * before bumping `sourceRevision`, keeping `bodyVersion` at the cached body's version).
 */
export async function ingestNotebookMetadataIndex(
  storage: IStorage,
  input: IngestNotebookMetadataIndexInput,
): Promise<IngestNotebookMetadataIndexResult> {
  const result: IngestNotebookMetadataIndexResult = {
    upsertedNotes: 0,
    updatedNotes: 0,
    snapshottedRevisions: 0,
    skippedUserOwned: 0,
    deletedNotes: 0,
    preservedPinned: 0,
    blockIndexRows: 0,
    blockEffortRows: 0,
    blockEquipmentRows: 0,
    noteTagRows: 0,
    overridesUpserted: 0,
    overridesDeleted: 0,
  };

  const nbSlug = notebookSlugForChunkId(input.notebookId) ?? notebookSlugFromId(input.notebookId);
  if (!nbSlug) return result;
  const canonicalNotebookId = toNotebookId(nbSlug);
  const seedChunkId = `notebook.${nbSlug}`;
  const batchSize = Math.max(1, input.batchSize ?? DEFAULT_METADATA_INGEST_BATCH_SIZE);
  const now = input.importedAt ?? Date.now();

  if (input.overrides !== undefined) {
    const ovRes = await applyNotebookIndexOverrides(storage, {
      feedId: input.feedId,
      notebookId: canonicalNotebookId,
      overrides: input.overrides,
      importedAt: now,
    });
    result.overridesUpserted = ovRes.upserted;
    result.overridesDeleted = ovRes.deleted;
  }

  let processed = 0;
  for (let offset = 0; offset < input.records.length; offset += batchSize) {
    const batch = input.records.slice(offset, offset + batchSize);
    await storage.transaction(
      [
        'notes',
        'note_revisions',
        'sessions',
        'block_index',
        'block_efforts',
        'block_equipment',
        'tags',
        'note_tags',
      ],
      'readwrite',
      async (tx) => {
        const notesStore = tx.readwrite('notes');
        const blockIndexStore = tx.readwrite('block_index');
        const blockEffortsStore = tx.readwrite('block_efforts');
        const blockEquipmentStore = tx.readwrite('block_equipment');
        const tagsStore = tx.readwrite('tags');
        const noteTagsStore = tx.readwrite('note_tags');

        const allTags = await tagsStore.getAll();
        const tagsByLabel = new Map<string, Tag>(allTags.map((t) => [t.label, t]));
        const newTagsToPut: Tag[] = [];

        const batchNotesToPut: RetentionNote[] = [];
        const batchBlockIndex: BlockIndexRow[] = [];
        const batchBlockEfforts: BlockEffort[] = [];
        const batchBlockEquipment: BlockEquipment[] = [];
        const batchNoteTags: NoteTag[] = [];

        for (const rec of batch) {
          const noteId = rec.uuid;
          const incomingVersion = rec.version ?? 1;
          const existing = (await notesStore.get(noteId)) as RetentionNote | undefined;
          if (existing) {
            const isUserOwned =
              existing.seedOrigin !== 'seed' && existing.feedOrigin !== 'feed' && !existing.retention;
            if (isUserOwned) {
              result.skippedUserOwned++;
              continue;
            }
          }

          const title = rec.title?.trim() || titleFromMarkdown(rec.path, '');
          const sourceId = deriveNotebookSourceIdFromPath(rec.path, nbSlug);
          const noteType: NoteKind = rec.type ?? 'note';
          const cleanTags = rec.tags
            ? [...new Set(rec.tags.map((t) => t.trim()).filter(Boolean))]
            : [];
          const createdAt = rec.date ?? existing?.createdAt ?? now;

          let skipDerivedUpdate = false;
          if (!existing) {
            const stub: RetentionNote = {
              id: noteId,
              title,
              rawContent: '',
              sourceRevision: incomingVersion,
              blocks: {},
              ...(rec.date !== undefined ? { date: rec.date } : {}),
              createdAt,
              type: noteType,
              ...(cleanTags.length > 0 ? { tags: cleanTags } : {}),
              notebookId: canonicalNotebookId,
              notebookIds: [canonicalNotebookId],
              feedOrigin: 'feed',
              feedSourceId: input.feedId,
              seedOrigin: 'seed',
              seedChunkId,
              seedVersion: incomingVersion,
              ...(rec.commit ? { seedCommit: rec.commit } : {}),
              sourceId,
              sourcePath: rec.path,
              retention: 'indexed',
              upstreamStatus: 'live',
            };
            batchNotesToPut.push(stub);
            result.upsertedNotes++;
          } else {
            skipDerivedUpdate =
              existing.retention !== 'indexed' &&
              existing.rawContent.length > 0 &&
              existing.bodyVersion === incomingVersion;
            const adv = await advanceFeedNoteRevisionInTx(
              tx,
              existing,
              {
                version: incomingVersion,
                title,
                type: noteType,
                ...(rec.tags !== undefined ? { tags: cleanTags } : {}),
                ...(rec.date !== undefined ? { date: rec.date } : {}),
                ...(rec.commit ? { commit: rec.commit } : {}),
                upstreamStatus: 'live',
                notebookId: canonicalNotebookId,
                seedChunkId,
                sourceId,
                sourcePath: rec.path,
                feedSourceId: input.feedId,
              },
              now,
            );
            if (adv.snapshotted) result.snapshottedRevisions++;
            if (adv.changed) {
              batchNotesToPut.push(adv.note);
              result.updatedNotes++;
            }
          }

          if (skipDerivedUpdate) {
            continue;
          }

          // Refresh note_tags from SeedRecordRef.tags
          await clearRowsByNoteIndex(noteTagsStore, noteId, (r) => r.id);
          const seenTagIds = new Set<string>();
          for (const label of cleanTags) {
            let tag = tagsByLabel.get(label);
            if (!tag) {
              const tagId = await seedNoteId(`tag:${label}`);
              tag = { id: tagId, label, createdAt: now };
              tagsByLabel.set(label, tag);
              newTagsToPut.push(tag);
            }
            if (!seenTagIds.has(tag.id)) {
              seenTagIds.add(tag.id);
              batchNoteTags.push({ id: `${noteId}:${tag.id}`, noteId, tagId: tag.id });
              result.noteTagRows++;
            }
          }

          // Refresh static block_index, block_efforts, block_equipment summary rows
          await clearStaticRowsByNote(blockIndexStore, noteId, (r) => r.id);
          await clearStaticRowsByNote(blockEffortsStore, noteId, (r) => r.id);
          await clearStaticRowsByNote(blockEquipmentStore, noteId, (r) => r.id);

          const stmtsByBlock = new Map<string, SeedStatementSummary[]>();
          for (const stmt of rec.statements ?? []) {
            const arr = stmtsByBlock.get(stmt.blockId) ?? [];
            arr.push(stmt);
            stmtsByBlock.set(stmt.blockId, arr);
          }
          if (stmtsByBlock.size === 0 && ((rec.efforts?.length ?? 0) > 0 || (rec.equipment?.length ?? 0) > 0)) {
            stmtsByBlock.set('wod-0', []);
          }

          let position = 0;
          let firstBlockId: string | undefined;
          for (const [blockId, stmts] of stmtsByBlock.entries()) {
            if (!firstBlockId) firstBlockId = blockId;
            const summaryText = summarizeStatementGroup(stmts);
            batchBlockIndex.push({
              id: `${noteId}:${blockId}`,
              noteId,
              blockId,
              blockVersion: 1,
              sourceRevision: incomingVersion,
              from: 0,
              to: Math.max(1, summaryText.length),
              position: position++,
              dataType: 'wod',
              rawContent: summaryText,
              noteTitle: title,
              createdAt,
              isStatic: true,
              sourceId,
              sourcePath: rec.path,
              notebookId: canonicalNotebookId,
              ...(stmts.length > 0 ? { statements: [...stmts] } : {}),
            });
            result.blockIndexRows++;
          }

          const seenEffortLinks = new Set<string>();
          const seenEquipLinks = new Set<string>();
          const linkedEfforts = new Set<string>();
          const linkedEquip = new Set<string>();

          for (const stmt of rec.statements ?? []) {
            if (stmt.effort) {
              const linkId = `${noteId}:${stmt.blockId}:${stmt.effort}`;
              if (!seenEffortLinks.has(linkId)) {
                seenEffortLinks.add(linkId);
                linkedEfforts.add(stmt.effort);
                batchBlockEfforts.push({
                  id: linkId,
                  noteId,
                  blockId: stmt.blockId,
                  effortSlug: stmt.effort,
                  isStatic: true,
                  sourcePath: rec.path,
                  createdAt,
                });
                result.blockEffortRows++;
              }
            }
            for (const eqSlug of stmt.equipment ?? []) {
              const linkId = `${noteId}:${stmt.blockId}:${eqSlug}`;
              if (!seenEquipLinks.has(linkId)) {
                seenEquipLinks.add(linkId);
                linkedEquip.add(eqSlug);
                batchBlockEquipment.push({
                  id: linkId,
                  noteId,
                  blockId: stmt.blockId,
                  equipmentSlug: eqSlug,
                  isStatic: true,
                  sourcePath: rec.path,
                  createdAt,
                });
                result.blockEquipmentRows++;
              }
            }
          }

          const fallbackBlockId = firstBlockId ?? 'wod-0';
          for (const effSlug of rec.efforts ?? []) {
            if (linkedEfforts.has(effSlug)) continue;
            const linkId = `${noteId}:${fallbackBlockId}:${effSlug}`;
            if (!seenEffortLinks.has(linkId)) {
              seenEffortLinks.add(linkId);
              batchBlockEfforts.push({
                id: linkId,
                noteId,
                blockId: fallbackBlockId,
                effortSlug: effSlug,
                isStatic: true,
                sourcePath: rec.path,
                createdAt,
              });
              result.blockEffortRows++;
            }
          }
          for (const eqSlug of rec.equipment ?? []) {
            if (linkedEquip.has(eqSlug)) continue;
            const linkId = `${noteId}:${fallbackBlockId}:${eqSlug}`;
            if (!seenEquipLinks.has(linkId)) {
              seenEquipLinks.add(linkId);
              batchBlockEquipment.push({
                id: linkId,
                noteId,
                blockId: fallbackBlockId,
                equipmentSlug: eqSlug,
                isStatic: true,
                sourcePath: rec.path,
                createdAt,
              });
              result.blockEquipmentRows++;
            }
          }
        }

        if (batchNotesToPut.length > 0) await notesStore.putMany(batchNotesToPut);
        if (newTagsToPut.length > 0) await tagsStore.putMany(newTagsToPut);
        if (batchNoteTags.length > 0) await noteTagsStore.putMany(batchNoteTags);
        if (batchBlockIndex.length > 0) await blockIndexStore.putMany(batchBlockIndex);
        if (batchBlockEfforts.length > 0) await blockEffortsStore.putMany(batchBlockEfforts);
        if (batchBlockEquipment.length > 0) await blockEquipmentStore.putMany(batchBlockEquipment);
      },
    );

    processed += batch.length;
    input.onBatch?.({ processed, total: input.records.length });
    if (offset + batchSize < input.records.length) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  }

  if (input.remove && input.remove.length > 0) {
    const remRes = await storage.transaction(
      ['notes', 'attachments', 'tags', 'note_tags', 'block_index', 'block_efforts', 'block_equipment', 'page_notes', 'schedule_items', 'sessions'],
      'readwrite',
      async (tx) => reconcileRemovedFeedNoteIdsInTx(tx, input.feedId, seedChunkId, input.remove!),
    );
    result.deletedNotes += remRes.deleted;
    result.preservedPinned += remRes.preservedPinned;
  }

  if (input.liveUuids) {
    const recRes = await reconcileRemovedFeedRecords(storage, input.feedId, seedChunkId, input.liveUuids);
    result.deletedNotes += recRes.deleted;
    result.preservedPinned += recRes.preservedPinned;
  }

  return result;
}

// ── Symmetric Portable Files Export & Import (.md + .jsonl / .csv) ──────────

export interface PortableFileEntry {
  path: string;
  content?: string;
  bytes?: Uint8Array;
}

const portableTextDecoder = new TextDecoder();

function decodePortableFileContent(entry: PortableFileEntry): string {
  if (typeof entry.content === 'string') return entry.content;
  if (entry.bytes instanceof Uint8Array) return portableTextDecoder.decode(entry.bytes);
  throw new Error(`PortableFileEntry '${entry.path}' is missing both 'content' and 'bytes'.`);
}

export interface PortabilityImportReport {
  notesImported: number;
  revisionsImported: number;
  sessionsImported: number;
  eventsImported: number;
  errors: string[];
}

export async function exportPortableFilesFromStorage(
  storage: IStorage,
  options: {
    noteIds?: readonly string[];
    telemetryFormat?: 'jsonl' | 'csv' | 'both';
  } = {},
): Promise<PortableFileEntry[]> {
  const telemetryFormat = options.telemetryFormat ?? 'jsonl';
  const [allNotes, allSessions, allEvents, allRevisions] = await Promise.all([
    storage.readonly('notes').getAll(),
    storage.readonly('sessions').getAll(),
    storage.readonly('events').getAll(),
    storage.readonly('block_revisions').getAll(),
  ]);

  const wantedIds = options.noteIds ? new Set(options.noteIds) : null;
  const notes = allNotes.filter((n) => {
    if (wantedIds) return wantedIds.has(n.id);
    return n.seedOrigin !== 'seed' && n.feedOrigin !== 'feed';
  });

  const sessionsByNote = new Map<string, Session[]>();
  for (const s of allSessions) {
    const arr = sessionsByNote.get(s.noteId) ?? [];
    arr.push(s);
    sessionsByNote.set(s.noteId, arr);
  }
  const eventsBySession = new Map<string, EventRecord[]>();
  for (const ev of allEvents) {
    const arr = eventsBySession.get(ev.resultId) ?? [];
    arr.push(ev);
    eventsBySession.set(ev.resultId, arr);
  }
  const revisionsByNote = new Map<string, BlockRevision[]>();
  for (const rev of allRevisions) {
    const arr = revisionsByNote.get(rev.noteId) ?? [];
    arr.push(rev);
    revisionsByNote.set(rev.noteId, arr);
  }

  const files: PortableFileEntry[] = [];
  const usedPaths = new Set<string>();

  for (const note of notes) {
    const baseStem = note.id.replace(/[^a-zA-Z0-9-_]/g, '_');
    let stem = baseStem;
    let i = 2;
    while (usedPaths.has(stem)) stem = `${baseStem}_${i++}`;
    usedPaths.add(stem);

    files.push({
      path: `${stem}.md`,
      content: composeNoteMarkdown(note),
    });

    const sessions = sessionsByNote.get(note.id) ?? [];
    const revisions = revisionsByNote.get(note.id) ?? [];
    const events = sessions.flatMap((s) => eventsBySession.get(s.id) ?? []);

    if (sessions.length > 0 || revisions.length > 0) {
      const bundle: NoteTelemetryBundle = {
        revisions,
        sessions,
        events,
      };
      if (telemetryFormat === 'jsonl' || telemetryFormat === 'both') {
        files.push({
          path: `${stem}.jsonl`,
          content: serializeNoteBundleToJsonl(bundle) + '\n',
        });
      }
      if (telemetryFormat === 'csv' || telemetryFormat === 'both') {
        files.push({
          path: `${stem}.csv`,
          content: telemetryBundleToCsv(bundle),
        });
      }
    }
  }

  return files;
}

export async function ingestPortableFilesIntoStorage(
  storage: IStorage,
  files: readonly PortableFileEntry[],
  options: { defaultNotebookId?: string; now?: number } = {},
): Promise<PortabilityImportReport> {
  const now = options.now ?? Date.now();
  const errors: string[] = [];
  let notesImported = 0;
  let revisionsImported = 0;
  let sessionsImported = 0;
  let eventsImported = 0;

  const mdFiles = files.filter((f) => /\.md$/i.test(f.path) && !/(?:^|\/)README\.md$/i.test(f.path));
  const jsonlFiles = files.filter((f) => /\.jsonl$/i.test(f.path));
  const jsonlStems = new Set(jsonlFiles.map((f) => f.path.replace(/\.jsonl$/i, '')));
  const csvFiles = files.filter(
    (f) => /\.csv$/i.test(f.path) && !jsonlStems.has(f.path.replace(/\.csv$/i, '')),
  );
  const telemetryBundles: NoteTelemetryBundle[] = [];
  for (const jf of jsonlFiles) {
    const parsed = parseNoteBundleFromJsonl(decodePortableFileContent(jf));
    errors.push(...parsed.errors.map((e) => `${jf.path}: ${e}`));
    telemetryBundles.push(...parsed.bundles);
  }
  for (const cf of csvFiles) {
    const parsed = csvToTelemetryBundle(decodePortableFileContent(cf));
    errors.push(...parsed.errors.map((e) => `${cf.path}: ${e}`));
    telemetryBundles.push(...parsed.bundles);
  }

  await storage.transaction(
    ['notes', 'block_revisions', 'block_index', 'tags', 'note_tags', 'sessions', 'events'],
    'readwrite',
    async (tx) => {
      const noteStore = tx.readwrite('notes');
      const revStore = tx.readwrite('block_revisions');
      const idxStore = tx.readwrite('block_index');
      const tagStore = tx.readwrite('tags');
      const noteTagStore = tx.readwrite('note_tags');
      const sessionStore = tx.readwrite('sessions');
      const eventStore = tx.readwrite('events');

      // 1. Restore revisions first so historical session pins remain intact
      for (const bundle of telemetryBundles) {
        if (bundle.revisions && bundle.revisions.length > 0) {
          await revStore.putMany(bundle.revisions);
          revisionsImported += bundle.revisions.length;
        }
      }

      // 2. Ingest Markdown notes
      for (const mf of mdFiles) {
        try {
          const fallbackTitle = (mf.path.split('/').at(-1) ?? 'Imported Note').replace(/\.md$/i, '');
          const parsed = parseNoteMarkdown(decodePortableFileContent(mf), { fallbackTitle });
          const noteId = parsed.id ?? (await seedNoteId(`import:${mf.path}:${now}`));
          const existing = await noteStore.get(noteId);
          const nextRev =
            existing && existing.rawContent !== parsed.rawContent
              ? existing.sourceRevision + 1
              : (existing?.sourceRevision ?? 1);
          const blocks =
            existing && existing.rawContent === parsed.rawContent
              ? existing.blocks
              : reconcileNoteBlocks(parsed.rawContent, {
                  sourceRevision: nextRev,
                  blocks: existing?.blocks,
                  registeredWidgets: KNOWN_SECTION_WIDGETS,
                });

          const noteRow: Note = {
            ...(existing ?? {}),
            id: noteId,
            title: parsed.title,
            rawContent: parsed.rawContent,
            sourceRevision: nextRev,
            blocks,
            ...(parsed.date !== undefined ? { date: parsed.date } : {}),
            createdAt: existing?.createdAt ?? parsed.date ?? now,
            ...(parsed.notebookId
              ? { notebookId: parsed.notebookId }
              : options.defaultNotebookId
                ? { notebookId: toNotebookId(options.defaultNotebookId) }
                : {}),
            ...(parsed.public !== undefined ? { public: parsed.public } : {}),
            tags: parsed.tags,
            seedOrigin: 'user',
          };
          await noteStore.put(noteRow);

          // Ensure current block revisions & block_index exist
          const sections = parseDocumentSections(noteRow.rawContent, { registeredWidgets: KNOWN_SECTION_WIDGETS });
          for (const [pos, b] of Object.values(blocks).entries()) {
            const existingRev = await revStore.get([noteId, b.id, b.version]);
            if (!existingRev) {
              await revStore.put({
                noteId,
                blockId: b.id,
                version: b.version,
                kind: b.kind,
                rawContent: noteRow.rawContent.slice(b.from, b.to),
                savedAt: now,
                ...(b.dialect ? { dialect: b.dialect } : {}),
                ...(b.sport ? { sport: b.sport } : {}),
              });
            }
            const sec = sections.find((s) => s.from === b.from && s.to === b.to);
            await idxStore.put({
              id: `${noteId}:${b.id}`,
              noteId,
              blockId: b.id,
              blockVersion: b.version,
              sourceRevision: nextRev,
              from: b.from,
              to: b.to,
              position: pos,
              dataType: b.kind,
              ...(b.kind === 'wod'
                ? { blockContentId: blockContentId(sec?.scriptBlock?.content ?? noteRow.rawContent.slice(b.from, b.to)) }
                : {}),
              rawContent: noteRow.rawContent.slice(b.from, b.to),
              noteTitle: noteRow.title,
              createdAt: noteRow.date ?? noteRow.createdAt,
              isStatic: false,
              ...(noteRow.notebookId ? { notebookId: noteRow.notebookId } : {}),
            });
          }

          // Link typed tags
          if (parsed.typedTags.length > 0) {
            const allTags = await tagStore.getAll();
            for (const item of parsed.typedTags) {
              const tagType = item.type ?? 'general';
              let tag = allTags.find((t) => t.label === item.label && (t.type ?? 'general') === tagType);
              if (!tag) {
                tag = { id: mintUuidV4(), label: item.label, type: tagType, createdAt: now } satisfies Tag;
                await tagStore.put(tag);
                allTags.push(tag);
              }
              const linkId = `${noteId}:${tag.id}`;
              await noteTagStore.put({ id: linkId, noteId, tagId: tag.id } satisfies NoteTag);
            }
          }

          notesImported++;
        } catch (err) {
          errors.push(`${mf.path}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }

      // 3. Ingest JSONL / CSV telemetry bundles (including optional embedded note fallback)
      for (const bundle of telemetryBundles) {
        if (bundle.note) {
          const existing = await noteStore.get(bundle.note.id);
          if (!existing) {
            const blocks =
              bundle.note.blocks ??
              reconcileNoteBlocks(bundle.note.rawContent, {
                sourceRevision: bundle.note.sourceRevision ?? 1,
                registeredWidgets: KNOWN_SECTION_WIDGETS,
              });
            await noteStore.put({
              id: bundle.note.id,
              title: bundle.note.title,
              rawContent: bundle.note.rawContent,
              sourceRevision: bundle.note.sourceRevision ?? 1,
              blocks,
              date: bundle.note.targetDate,
              createdAt: bundle.note.createdAt,
              tags: bundle.note.tags ?? [],
              ...(bundle.note.type ? { type: bundle.note.type } : {}),
              ...(bundle.note.sourceId ? { sourceId: bundle.note.sourceId } : {}),
              seedOrigin: 'user',
            });
            for (const b of Object.values(blocks)) {
              const hasRev = await revStore.get([bundle.note.id, b.id, b.version]);
              if (!hasRev) {
                await revStore.put({
                  noteId: bundle.note.id,
                  blockId: b.id,
                  version: b.version,
                  kind: b.kind,
                  rawContent: bundle.note.rawContent.slice(b.from, b.to),
                  savedAt: now,
                  ...(b.dialect ? { dialect: b.dialect } : {}),
                  ...(b.sport ? { sport: b.sport } : {}),
                });
              }
            }
            notesImported++;
          }
        }

        for (const session of bundle.sessions) {
          try {
            const parent = await noteStore.get(session.noteId);
            if (!parent) {
              throw new Error(`Parent note ${session.noteId} does not exist`);
            }
            const rev = await revStore.get([session.noteId, session.blockId, session.blockVersion]);
            if (!rev || rev.kind !== 'wod') {
              throw new Error(
                `Pinned wod BlockRevision [${session.noteId}, ${session.blockId}, ${session.blockVersion}] does not exist`,
              );
            }
            const sessionEvents = bundle.events.filter((ev) => ev.resultId === session.id);
            for (const ev of sessionEvents) {
              if (
                ev.noteId !== session.noteId ||
                ev.blockId !== session.blockId ||
                ev.blockVersion !== session.blockVersion ||
                ev.blockContentId !== session.blockContentId
              ) {
                throw new Error(`Event ${ev.id} does not match session ${session.id} identity`);
              }
            }
            await sessionStore.put(session);
            if (sessionEvents.length > 0) {
              await eventStore.putMany(sessionEvents);
              eventsImported += sessionEvents.length;
            }
            sessionsImported++;
          } catch (err) {
            errors.push(
              `Failed to import session ${session.id}: ${err instanceof Error ? err.message : String(err)}`,
            );
          }
        }
      }
    },
  );

  return {
    notesImported,
    revisionsImported,
    sessionsImported,
    eventsImported,
    errors,
  };
}
