import { v7 as uuidv7 } from 'uuid';

import type { INotePersistence, NoteMutation } from '@/services/persistence';
import { notePersistence } from '@/services/persistence';
import { waitForAllPendingNoteSaves } from '@/services/persistence/pendingNoteSaves';
import { IndexedDBContentProvider } from '@/services/content/IndexedDBContentProvider';
import type { HistoryRecord } from '@/types/history';
import type { NoteBlock } from '@/types/storage';
import { reconcileNoteBlocks, mapNoteBlockChanges, KNOWN_SECTION_WIDGETS } from '@bitcobblers/wod-wiki-core';
import type { WidgetOpResult } from '@bitcobblers/wod-wiki-wql';

import { normalizeNoteTitle } from '@/lib/noteTitle';
import { parseJournalDate } from './parseJournalDate';
import { journalSchedule } from './journalSchedule';

export interface CreateJournalNoteInput {
  /** Optional - dashboard and other non-journal notes carry no date. */
  journalDate?: string;
  title: string;
  rawContent: string;
  tags?: string[];
  slug?: string;
  sourceId?: string;
  type?: 'note' | 'playground' | 'journal' | 'dashboard';
  /** Explicit Notebook memberships (defaults to [] when unfiled on Journal). */
  notebookIds?: string[];
}

export type UpdateJournalNoteMetadata = Partial<
  Pick<NonNullable<NoteMutation['metadata']>, 'title' | 'slug'>
>;

export interface JournalNotes {
  create(input: CreateJournalNoteInput): Promise<HistoryRecord>;
  getById(noteId: string): Promise<HistoryRecord>;
  resolve(idOrSlug: string): Promise<HistoryRecord>;
  listByDate(journalDate: string): Promise<HistoryRecord[]>;
  update(
    note: Pick<HistoryRecord, 'id' | 'rawContent' | 'blocks' | 'sourceRevision'>,
    rawContent: string,
    lineage?: Pick<Extract<WidgetOpResult, { ok: true }>, 'changes' | 'retainedBlocks'>,
    metadata?: UpdateJournalNoteMetadata,
  ): Promise<HistoryRecord>;
  moveToDate(noteId: string, journalDate: string): Promise<HistoryRecord>;
  delete(noteId: string): Promise<void>;
}

export interface JournalNotesDependencies {
  persistence: Pick<INotePersistence, 'createNote' | 'getNote' | 'listNotes' | 'mutateNote' | 'deleteNote'>;
  /** The atomic placement operations (content provider). A move detaches
   *  exactly one source page and attaches the destination in a single
   *  transaction — the additive metadata patch path never detaches, so a
   *  date change routed through it would leave the note on both dates. */
  moveRecordPlacement?: (noteId: string, fromPageId: string, target: { date: string } | { slug: string }) => Promise<HistoryRecord>;
  addRecordPlacement?: (noteId: string, target: { date: string } | { slug: string }) => Promise<HistoryRecord>;
  onScheduleNote?: (noteId: string, journalDate: string) => Promise<void>;
  listOverlayNotes?: (journalDate: string) => Promise<HistoryRecord[]>;
  uuid?: () => string;
}

function dateTimestamp(journalDate: string): number {
  const parsed = parseJournalDate(journalDate);
  if (!parsed) throw new Error(`Invalid journal date: ${journalDate}`);
  return parsed.date.getTime();
}
export function createJournalNotes({
  persistence,
  moveRecordPlacement,
  addRecordPlacement,
  onScheduleNote,
  listOverlayNotes,
  uuid = uuidv7,
}: JournalNotesDependencies): JournalNotes {
  // Serialize per-note mutations: asynchronous reads before the write transaction
  // can otherwise let an older keystroke overwrite the final edit.
  const updateQueue = new Map<string, Promise<unknown>>();

  return {
    async create(input) {
      const targetDate = input.journalDate ? dateTimestamp(input.journalDate) : Date.now();
      const created = await persistence.createNote({
        id: uuid(),
        title: normalizeNoteTitle(input.title),
        rawContent: input.rawContent,
        tags: input.tags ?? [],
        targetDate,
        journalDate: input.journalDate || undefined,
        type: input.type ?? 'journal',
        slug: input.slug,
        sourceId: input.sourceId,
        notebookIds: input.notebookIds ?? [],
      });
      if (input.journalDate && input.type !== 'dashboard' && input.type !== 'playground' && onScheduleNote) {
        await onScheduleNote(created.id, input.journalDate).catch(() => {});
      }
      return created;
    },

    getById(noteId) {
      return persistence.getNote({ id: noteId }, {
        projection: 'workbench',
        resultSelection: { mode: 'all-for-note' },
        includeSections: true,
        includeAttachments: true,
      });
    },

    resolve(idOrSlug) {
      return persistence.getNote(idOrSlug, {
        projection: 'workbench',
        resultSelection: { mode: 'all-for-note' },
        includeSections: true,
        includeAttachments: true,
      });
    },

    async listByDate(journalDate) {
      dateTimestamp(journalDate);
      if (listOverlayNotes) {
        return listOverlayNotes(journalDate);
      }
      const notes = await persistence.listNotes({
        journalDate,
        kind: 'journal',
        projection: 'summary',
      });
      return notes.sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
    },

    update(note, rawContent, lineage, metadata) {
      const noteId = note.id;
      const heading = normalizeNoteTitle(rawContent.match(/^#\s+(.+)$/m)?.[1]?.trim());
      const effectiveTitle = metadata?.title !== undefined ? normalizeNoteTitle(metadata.title) : heading;
      const nextMetadata: NonNullable<NoteMutation['metadata']> = {
        ...(effectiveTitle ? { title: effectiveTitle } : {}),
        ...(metadata?.slug !== undefined ? { slug: metadata.slug } : {}),
      };
      const hasMetadata = Object.keys(nextMetadata).length > 0;
      const revision = note.sourceRevision;
      if (revision === undefined) return Promise.reject(new Error('Loaded Note source revision is required'));
      let from = 0;
      while (from < note.rawContent.length && from < rawContent.length && note.rawContent[from] === rawContent[from]) from++;
      let oldTo = note.rawContent.length;
      let newTo = rawContent.length;
      while (oldTo > from && newTo > from && note.rawContent[oldTo - 1] === rawContent[newTo - 1]) { oldTo--; newTo--; }
      const mapped: Record<string, NoteBlock> = mapNoteBlockChanges(note.blocks ?? {}, lineage?.changes ?? [{ from, to: oldTo, insert: rawContent.slice(from, newTo) }]);
      for (const retained of lineage?.retainedBlocks ?? []) {
        const block = Object.values(note.blocks ?? {}).find(block => block.from === retained.from && block.to === retained.to);
        if (block) mapped[block.id] = { ...block, from: retained.nextFrom, to: retained.nextTo };
      }
      const blocks = reconcileNoteBlocks(rawContent, { sourceRevision: revision, registeredWidgets: KNOWN_SECTION_WIDGETS, blocks: mapped });
      const write = async () => persistence.mutateNote({ id: noteId }, {
        rawContent, blocks, expectedSourceRevision: revision,
        metadata: hasMetadata ? nextMetadata : undefined,
      });
      // Chain onto this note's pending write so a rejection never wedges it.
      const prev = updateQueue.get(noteId) ?? Promise.resolve();
      const next = prev.then(write, write);
      updateQueue.set(noteId, next);
      // Settled entries are dropped so the map cannot grow unbounded. Both
      // outcomes handled here so a failed write never surfaces as an
      // unhandled rejection from this internal cleanup chain.
      const cleanup = () => {
        if (updateQueue.get(noteId) === next) updateQueue.delete(noteId);
      };
      next.then(cleanup, cleanup);
      return next;
    },

    async moveToDate(noteId, journalDate) {
      // Validate the route date shape first — a malformed or impossible date
      // must not reach the store (throws).
      const targetDate = dateTimestamp(journalDate);
      if (moveRecordPlacement && addRecordPlacement) {
        // The atomic move: detach exactly one source page and attach the
        // destination in a single transaction. The note's primary calendar
        // placement is the source; every other placement survives the move.
        const entry = await persistence.getNote({ id: noteId }, { projection: 'summary' });
        const source = entry.placements?.find((placement) => placement.date);
        return source
          ? moveRecordPlacement(noteId, source.pageId, { date: journalDate })
          : addRecordPlacement(noteId, { date: journalDate });
      }
      // ponytail: seam-only fallback for tests without injected placement
      // ops — the app singleton always injects the real move operation.
      return persistence.mutateNote({ id: noteId }, {
        metadata: {
          journalDate,
          targetDate,
        },
      });
    },

    delete(noteId) {
      return persistence.deleteNote({ id: noteId });
    },
  };
}

const placementProvider = new IndexedDBContentProvider();
export const journalNotes = createJournalNotes({
  persistence: notePersistence,
  moveRecordPlacement: (noteId, fromPageId, target) => placementProvider.moveRecordPlacement(noteId, fromPageId, target),
  addRecordPlacement: (noteId, target) => placementProvider.addRecordPlacement(noteId, target),
  onScheduleNote: async (noteId, journalDate) => {
    await journalSchedule.scheduleNote({ noteId, date: journalDate });
  },
  listOverlayNotes: async (journalDate) => {
    await waitForAllPendingNoteSaves();
    const [overlay, placedNotes] = await Promise.all([
      journalSchedule.getDayOverlay(journalDate).catch(() => undefined),
      notePersistence.listNotes({ journalDate, projection: 'summary' }).catch(() => []),
    ]);
    const byId = new Map<string, HistoryRecord>();
    for (const note of placedNotes) byId.set(note.id, note);
    if (overlay) {
      const scheduledNotes = overlay.planned.map((entry) => entry.note).filter(Boolean);
      for (const note of scheduledNotes) {
        if (!note || byId.has(note.id)) continue;
        byId.set(note.id, {
          id: note.id,
          title: note.title,
          createdAt: note.createdAt,
          updatedAt: note.createdAt,
          targetDate: note.date ?? dateTimestamp(journalDate),
          journalDate,
          rawContent: note.rawContent,
          sourceRevision: note.sourceRevision,
          blocks: note.blocks,
          tags: note.tags ?? [],
          schemaVersion: 1,
          type: note.type ?? 'note',
          sourceId: note.sourceId,
          notebookId: note.notebookId,
          notebookIds: note.notebookIds,
          provenance: note.provenance,
          seedOrigin: note.seedOrigin,
        });
      }
    }
    return Array.from(byId.values()).sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
  },
});
