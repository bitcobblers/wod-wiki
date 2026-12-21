import type { Note } from './types/storage';
import type { ResourceVisibility } from './types/access';
import {
  isHiddenSystemNotebook,
  isNonPublishableNotebook,
  isNotebookLanding,
  isScopedNotebookId,
  isSystemReadOnlyNotebook,
  notebookSlugFromId,
  resolveNotebookName,
  resolveNoteOwnership,
  toNotebookId,
  type NotebookId,
  type NoteOwnershipInput,
  type ResolvedNoteOwnership,
} from './types/notebook';

export type PublicationVisibility =
  | 'Private'
  | 'Shared'
  | 'Published Note'
  | 'Published Note + Data';

export type PublicationStatusLabel =
  | PublicationVisibility
  | 'Shared Notebook'
  | 'Subscribed Feed'
  | 'Archived Feed'
  | 'System';

export interface PublicationVisibilitySummary {
  visibility: PublicationVisibility;
  /** Unambiguous status label that never labels non-owned notes (`kind !== 'user'`) as `'Private'`. */
  displayLabel?: PublicationStatusLabel;
  ownership?: ResolvedNoteOwnership;
  canPublish?: boolean;
  notebookPublic: boolean;
  publicSessions: number;
  totalSessions: number;
  notebookId?: string;
  notebookIds?: string[];
  publicNotebookIds?: string[];
}

export interface PromotionNotebookRow {
  id: NotebookId;
  slug: string;
  title: string;
  isPublic: boolean;
  canPublish: boolean;
}

export interface WritableNotebookTarget {
  id: NotebookId;
  slug: string;
  name: string;
}

/**
 * Single visibility predicate for user-facing notebook curation and fork/clone pickers.
 * Excludes all hidden system notebooks (including `notebook/custom`) and read-only system notebooks.
 */
export function isUserVisibleNotebookTarget(slugOrId: string): boolean {
  return !isHiddenSystemNotebook(slugOrId) && !isSystemReadOnlyNotebook(slugOrId);
}

export function isPublishableNotebookLanding(
  note: Pick<Note, 'id' | 'notebookId' | 'feedOrigin' | 'seedOrigin' | 'retention' | 'upstreamStatus'>,
): boolean {
  return (
    (note.id.startsWith('notebook/') || isScopedNotebookId(note.id)) &&
    note.notebookId === note.id &&
    !isNonPublishableNotebook(note.id) &&
    resolveNoteOwnership(note).kind === 'user'
  );
}

/**
 * Pure projection of user-visible notebooks for NotePromotionSheet:
 * includes publishable landing notes and linked non-Journal memberships that pass
 * `isUserVisibleNotebookTarget`, unconditionally hiding all hidden/read-only system notebooks.
 */
export function projectPromotionNotebookRows(
  allNotes: readonly Note[],
  linkedNotebookIds: readonly NotebookId[],
): PromotionNotebookRow[] {
  const landingById = new Map<NotebookId, Note>();
  const byId = new Map<NotebookId, PromotionNotebookRow>();

  for (const n of allNotes) {
    if (isNotebookLanding(n)) {
      landingById.set(toNotebookId(n.id), n);
    }
    if (isPublishableNotebookLanding(n)) {
      const nbId = toNotebookId(n.id);
      if (!isUserVisibleNotebookTarget(nbId)) continue;
      const slug = notebookSlugFromId(nbId);
      byId.set(nbId, {
        id: nbId,
        slug,
        title: n.title || slug,
        isPublic: n.public === true,
        canPublish: true,
      });
    }
  }

  for (const linked of linkedNotebookIds) {
    const nbId = toNotebookId(linked);
    if (nbId === 'notebook/journal' || !isUserVisibleNotebookTarget(nbId)) continue;
    if (!byId.has(nbId)) {
      const landing = landingById.get(nbId);
      const slug = notebookSlugFromId(nbId);
      byId.set(nbId, {
        id: nbId,
        slug,
        title: landing?.title || (slug.charAt(0).toUpperCase() + slug.slice(1)),
        isPublic: landing?.public === true,
        canPublish: !isNonPublishableNotebook(nbId),
      });
    }
  }

  return [...byId.values()];
}

/**
 * Pure projection of writable destination notebooks for fork/clone pickers:
 * seeds `notebook/journal` (`Journal`) first, followed by user-visible publishable
 * notebook landings sorted alphabetically. Never surfaces hidden or read-only system notebooks.
 */
export function projectWritableNotebookTargets(
  allNotes: readonly Note[],
): WritableNotebookTarget[] {
  const byId = new Map<NotebookId, WritableNotebookTarget>();
  byId.set('notebook/journal', { id: 'notebook/journal', slug: 'journal', name: 'Journal' });

  for (const n of allNotes) {
    if (!isPublishableNotebookLanding(n)) continue;
    const id = toNotebookId(n.id);
    if (!isUserVisibleNotebookTarget(id)) continue;
    const slug = notebookSlugFromId(id);
    byId.set(id, { id, slug, name: resolveNotebookName(slug, n.title) });
  }

  return Array.from(byId.values()).sort((a, b) => {
    if (a.id === 'notebook/journal') return -1;
    if (b.id === 'notebook/journal') return 1;
    return a.name.localeCompare(b.name);
  });
}

export function derivePublicationStatusLabel(
  visibility: PublicationVisibility,
  ownership?: Pick<ResolvedNoteOwnership, 'kind'>,
): PublicationStatusLabel {
  if (!ownership || ownership.kind === 'user') return visibility;
  if (ownership.kind === 'shared') return 'Shared Notebook';
  if (ownership.kind === 'feed') return 'Subscribed Feed';
  if (ownership.kind === 'feed-archived') return 'Archived Feed';
  return 'System';
}

export function derivePublicationVisibility(input: {
  notebookPublic?: boolean;
  notebookShared?: boolean;
  resourceVisibility?: ResourceVisibility;
  publicSessions: number;
  totalSessions: number;
  notebookId?: string;
  notebookIds?: string[];
  publicNotebookIds?: string[];
  ownership?: ResolvedNoteOwnership;
  note?: NoteOwnershipInput;
}): PublicationVisibilitySummary {
  const ownership =
    input.ownership ??
    (input.note ? resolveNoteOwnership(input.note, undefined, input.notebookId) : undefined);
  const nonOwned = Boolean(ownership && ownership.kind !== 'user');
  const notebookPublic = nonOwned
    ? false
    : input.notebookPublic === true || input.resourceVisibility === 'public';
  const notebookShared = nonOwned
    ? false
    : input.notebookShared === true || input.resourceVisibility === 'shared';
  const publicSessions = nonOwned ? 0 : Math.max(0, Math.trunc(input.publicSessions));
  const totalSessions = Math.max(publicSessions, Math.trunc(input.totalSessions));
  const visibility: PublicationVisibility = notebookPublic
    ? publicSessions > 0
      ? 'Published Note + Data'
      : 'Published Note'
    : notebookShared
      ? 'Shared'
      : 'Private';
  const displayLabel = derivePublicationStatusLabel(visibility, ownership);
  const canPublish = ownership ? ownership.canPublish : !nonOwned;

  return {
    visibility,
    displayLabel,
    ...(ownership ? { ownership } : {}),
    canPublish,
    notebookPublic,
    publicSessions,
    totalSessions,
    ...(input.notebookId ? { notebookId: input.notebookId } : {}),
    ...(input.notebookIds ? { notebookIds: input.notebookIds } : {}),
    ...(input.publicNotebookIds ? { publicNotebookIds: input.publicNotebookIds } : {}),
  };
}
