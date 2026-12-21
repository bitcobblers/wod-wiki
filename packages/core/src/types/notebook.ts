/**
 * Notebook Types
 *
 * Every notebook carries a canonical `notebook/{slug}` identifier
 * (including the predefined default notebooks `notebook/journal`,
 * `notebook/playground`, and `notebook/guides`).
 */
import type { FeedId } from './feed';
import type { NoteRetention, NoteUpstreamStatus } from './storage';
import {
  DEFAULT_PRINCIPAL_ID,
  SYSTEM_PRINCIPAL_ID,
  type AccessCapability,
  type PrincipalId,
} from './access';

/** Predefined default notebook slugs always present in the application. */
export const DEFAULT_NOTEBOOK_SLUGS = ['journal', 'playground', 'defaults', 'custom', 'guides'] as const;
export type DefaultNotebookSlug = (typeof DEFAULT_NOTEBOOK_SLUGS)[number];
export type NotebookId = `notebook/${string}`;

export const READONLY_SYSTEM_NOTEBOOK_SLUGS = ['defaults', 'guides', 'efforts', 'equipment', 'dashboards'] as const;
export const NON_PUBLISHABLE_NOTEBOOK_SLUGS = ['defaults', 'guides', 'efforts', 'equipment', 'dashboards'] as const;
export const HIDDEN_SYSTEM_NOTEBOOK_SLUGS = ['defaults', 'custom', 'guides', 'efforts', 'equipment', 'dashboards'] as const;

const READONLY_SET: ReadonlySet<string> = new Set(READONLY_SYSTEM_NOTEBOOK_SLUGS);
const NON_PUBLISHABLE_SET: ReadonlySet<string> = new Set(NON_PUBLISHABLE_NOTEBOOK_SLUGS);
const HIDDEN_SYSTEM_SET: ReadonlySet<string> = new Set(HIDDEN_SYSTEM_NOTEBOOK_SLUGS);

export function isSystemReadOnlyNotebook(slugOrId: string): boolean {
  return READONLY_SET.has(notebookSlugFromId(slugOrId));
}

export function isNonPublishableNotebook(slugOrId: string): boolean {
  return NON_PUBLISHABLE_SET.has(notebookSlugFromId(slugOrId));
}

export function isHiddenSystemNotebook(slugOrId: string): boolean {
  return HIDDEN_SYSTEM_SET.has(notebookSlugFromId(slugOrId));
}
/** Where a notebook comes from. 'feed' = delivered by a feed (the feed that
 *  delivers it is named by `feedEntryId`); 'user' = the user owns it;
 *  'default' = one of the predefined notebooks. */
export type NotebookOrigin = 'default' | 'user' | 'feed';

/** Prefix for owner-qualified multi-user Notebook IDs (`nb:<ownerId>:<slug>`). */
export const SCOPED_NOTEBOOK_PREFIX = 'nb:';

/** True when `id` is an owner-qualified multi-user Notebook ID (`nb:<ownerId>:<slug>`). */
export function isScopedNotebookId(id: string): boolean {
  const trimmed = id.trim();
  if (!trimmed.startsWith(SCOPED_NOTEBOOK_PREFIX)) return false;
  const rest = trimmed.slice(SCOPED_NOTEBOOK_PREFIX.length);
  const sep = rest.lastIndexOf(':');
  return sep > 0 && sep < rest.length - 1;
}

/** Parse either `'notebook/<slug>'`, `'notebook:<slug>'`, `'nb:<ownerId>:<slug>'`, or bare slug. */
export function parseScopedNotebookId(slugOrId: string): { ownerId?: PrincipalId; slug: string } {
  const trimmed = slugOrId.trim();
  if (isScopedNotebookId(trimmed)) {
    const rest = trimmed.slice(SCOPED_NOTEBOOK_PREFIX.length);
    const sep = rest.lastIndexOf(':');
    return {
      ownerId: rest.slice(0, sep),
      slug: rest.slice(sep + 1),
    };
  }
  if (trimmed.startsWith('notebook/')) return { slug: trimmed.slice('notebook/'.length) };
  if (trimmed.startsWith('notebook:')) return { slug: trimmed.slice('notebook:'.length) };
  return { slug: trimmed };
}

/** Extract the bare slug from `'notebook/{slug}'`, `'notebook:{slug}'`, `'nb:{ownerId}:{slug}'`, or bare identifier. */
export function notebookSlugFromId(slugOrId: string): string {
  return parseScopedNotebookId(slugOrId).slug;
}

/** Normalize any notebook slug or id to the canonical `notebook/{slug}` form. */
export function toNotebookId(slugOrId: string): NotebookId {
  return `notebook/${notebookSlugFromId(slugOrId)}`;
}

/** Build an owner-qualified Notebook ID for multi-user principals (`nb:<ownerId>:<slug>`),
 *  or canonical `'notebook/<slug>'` for default/system single-user principals. */
export function toScopedNotebookId(slugOrId: string, ownerId?: PrincipalId): string {
  const parsed = parseScopedNotebookId(slugOrId);
  const resolvedOwner = ownerId?.trim() || parsed.ownerId;
  if (
    !resolvedOwner ||
    resolvedOwner === DEFAULT_PRINCIPAL_ID ||
    resolvedOwner === SYSTEM_PRINCIPAL_ID ||
    isSystemReadOnlyNotebook(parsed.slug)
  ) {
    return `notebook/${parsed.slug}`;
  }
  return `${SCOPED_NOTEBOOK_PREFIX}${resolvedOwner}:${parsed.slug}`;
}

export type NoteOwnershipKind = 'user' | 'shared' | 'feed' | 'system' | 'feed-archived';

export interface ResolvedNoteOwnership {
  kind: NoteOwnershipKind;
  /** True when the actor can edit this note in place (`'user'`, or `'shared'` with `'note:write'`). */
  editable: boolean;
  /** Only `'user'` notes outside non-publishable notebooks can publish. */
  canPublish: boolean;
  /** True when a `'shared'` note may be forked/cloned by the actor. */
  canFork?: boolean;
  ownerId?: PrincipalId;
  feedSourceId?: string;
  sourceNotebookId?: string;
  upstreamStatus?: NoteUpstreamStatus;
}

export interface NoteOwnershipActorContext {
  actorId?: PrincipalId;
  grantedCapabilities?: readonly AccessCapability[];
}

export interface NoteOwnershipInput {
  id?: string;
  type?: string | null;
  ownerId?: PrincipalId | null;
  userId?: string | null;
  seedOrigin?: string | null;
  feedOrigin?: string | null;
  feedSourceId?: string | null;
  sourceNotebookId?: string | null;
  notebookId?: string | null;
  notebookIds?: readonly string[] | null;
  sourceId?: string | null;
  sourcePath?: string | null;
  seedChunkId?: string | null;
  retention?: NoteRetention | null;
  upstreamStatus?: NoteUpstreamStatus | null;
  provenance?: {
    sourceNoteId?: string;
    feedSourceId?: string;
    sourceNotebookId?: string;
  } | null;
}

function hasExplicitSystemOrFeedStamp(
  note: NoteOwnershipInput,
  feedSourceId: string | undefined,
  isRemotePreview: boolean,
): boolean {
  return Boolean(
    note.seedOrigin === 'seed' ||
      note.feedOrigin === 'feed' ||
      isRemotePreview ||
      note.retention === 'cached' ||
      note.retention === 'session-pinned' ||
      feedSourceId ||
      note.seedChunkId ||
      note.sourcePath?.startsWith('markdown/') ||
      note.sourceId?.startsWith('notebook:') ||
      note.sourceId?.startsWith('guides:') ||
      note.sourceId === 'efforts' ||
      note.sourceId === 'equipment' ||
      note.sourceId === 'dashboards' ||
      (note.notebookId?.trim() && isSystemReadOnlyNotebook(note.notebookId)) ||
      note.notebookIds?.some((id) => Boolean(id?.trim()) && isSystemReadOnlyNotebook(id)),
  );
}

function isUserLocalJournalOrPlayground(note: NoteOwnershipInput): boolean {
  return Boolean(
    (note.type === 'journal' || note.type === 'playground') &&
      note.seedOrigin !== 'seed' &&
      note.feedOrigin !== 'feed' &&
      !note.retention &&
      !note.id?.startsWith('remote:') &&
      !note.feedSourceId &&
      !(note.notebookId?.trim() && isSystemReadOnlyNotebook(note.notebookId)) &&
      !note.notebookIds?.some((id) => Boolean(id?.trim()) && isSystemReadOnlyNotebook(id)),
  );
}

function inferSystemNotebookForNoteType(type?: string | null): NotebookId | undefined {
  switch (type) {
    case 'guide':
      return 'notebook/guides';
    case 'effort':
      return 'notebook/efforts';
    case 'equipment':
      return 'notebook/equipment';
    case 'tag':
    case 'tag-type':
      return 'notebook/defaults';
    default:
      return undefined;
  }
}

function inferSourceNotebookId(
  note: NoteOwnershipInput,
  resolvedNotebookId?: string,
): NotebookId | undefined {
  if (note.provenance?.sourceNotebookId?.trim()) {
    return toNotebookId(note.provenance.sourceNotebookId);
  }
  if (note.sourceNotebookId?.trim()) {
    return toNotebookId(note.sourceNotebookId);
  }
  if (resolvedNotebookId?.trim()) {
    return toNotebookId(resolvedNotebookId);
  }
  if (note.notebookId?.trim()) {
    return toNotebookId(note.notebookId);
  }
  if (isUserLocalJournalOrPlayground(note)) {
    return note.type === 'playground' ? 'notebook/playground' : 'notebook/journal';
  }
  if (note.sourceId?.startsWith('notebook:')) {
    const rest = note.sourceId.slice('notebook:'.length);
    const slug = rest.split('/')[0];
    if (slug && slug !== '_root') return toNotebookId(slug);
  }
  if (note.sourceId?.startsWith('guides:')) return 'notebook/guides';
  if (note.sourceId === 'efforts') return 'notebook/efforts';
  if (note.sourceId === 'equipment') return 'notebook/equipment';
  if (note.sourceId === 'dashboards') return 'notebook/dashboards';
  if (note.sourcePath) {
    const nbMatch = /^markdown\/notebooks\/([^/]+)\//.exec(note.sourcePath);
    if (nbMatch?.[1]) return toNotebookId(nbMatch[1]);
    if (note.sourcePath.startsWith('markdown/efforts/')) return 'notebook/efforts';
    if (note.sourcePath.startsWith('markdown/equipment/')) return 'notebook/equipment';
    if (note.sourcePath.startsWith('markdown/dashboards/')) return 'notebook/dashboards';
    if (note.sourcePath.startsWith('markdown/canvas/')) return 'notebook/guides';
  }
  if (note.seedChunkId?.startsWith('notebook.')) {
    const slug = note.seedChunkId.slice('notebook.'.length);
    if (slug && slug !== '_root') return toNotebookId(slug);
  }
  if (note.seedChunkId === 'efforts') return 'notebook/efforts';
  if (note.seedChunkId === 'equipment') return 'notebook/equipment';
  if (note.seedChunkId === 'dashboards') return 'notebook/dashboards';
  if (note.seedChunkId === 'canvas') return 'notebook/guides';
  if (note.notebookIds?.length) {
    const nonDefault = note.notebookIds
      .map((id) => id.trim())
      .filter(Boolean)
      .map((id) => toNotebookId(id))
      .find((id) => id !== 'notebook/journal' && id !== 'notebook/playground');
    return nonDefault ?? toNotebookId(note.notebookIds[0]!);
  }
  if (note.seedOrigin !== 'user') {
    const systemNbForType = inferSystemNotebookForNoteType(note.type);
    if (systemNbForType) return systemNbForType;
  }
  return undefined;
}

/**
 * Pure ownership classifier distinguishing user-authored notes, live feed
 * notes, system reference notes, and archived feed notes whose upstream feed
 * was unsubscribed or removed.
 */
export function resolveNoteOwnership(
  note: NoteOwnershipInput,
  notebookOrigin?: NotebookOrigin,
  resolvedNotebookId?: string,
  actorContext?: NoteOwnershipActorContext,
): ResolvedNoteOwnership {
  const feedSourceId =
    note.feedSourceId?.trim() ||
    note.provenance?.feedSourceId?.trim() ||
    undefined;
  const noteOwnerId = note.ownerId?.trim() || note.userId?.trim() || undefined;
  const actorId = actorContext?.actorId?.trim() || undefined;
  const localDefaultNb: NotebookId | undefined = isUserLocalJournalOrPlayground(note)
    ? note.type === 'playground'
      ? 'notebook/playground'
      : 'notebook/journal'
    : undefined;
  const sourceNotebookId = inferSourceNotebookId(note, resolvedNotebookId);
  const targetNb = resolvedNotebookId?.trim()
    ? toNotebookId(resolvedNotebookId)
    : note.notebookId?.trim()
      ? toNotebookId(note.notebookId)
      : (localDefaultNb ?? sourceNotebookId);

  const isRemotePreview =
    Boolean(note.id?.startsWith('remote:')) || note.retention === 'indexed';
  const hasFeedStamp =
    note.feedOrigin === 'feed' ||
    note.seedOrigin === 'seed' ||
    isRemotePreview;
  const isArchivedExternal =
    (note.upstreamStatus === 'unsubscribed' || note.upstreamStatus === 'removed') &&
    (hasFeedStamp || note.retention === 'session-pinned' || note.retention === 'schedule-pinned' || Boolean(feedSourceId));
  const isSystemNb = Boolean(targetNb && isSystemReadOnlyNotebook(targetNb));
  const isUserForkInUserNb =
    note.seedOrigin === 'user' &&
    note.feedOrigin !== 'feed' &&
    !isRemotePreview &&
    note.retention !== 'session-pinned' &&
    note.retention !== 'schedule-pinned' &&
    note.retention !== 'cached';
  const isIntrinsicUserDashboard =
    note.type === 'dashboard' &&
    !hasExplicitSystemOrFeedStamp(note, feedSourceId, isRemotePreview) &&
    (targetNb === 'notebook/dashboards' || !targetNb);
  const isOwnedByOtherPrincipal = Boolean(
    actorId &&
      noteOwnerId &&
      noteOwnerId !== actorId &&
      noteOwnerId !== SYSTEM_PRINCIPAL_ID,
  );

  let kind: NoteOwnershipKind;
  if (isArchivedExternal) {
    kind = 'feed-archived';
  } else if (isIntrinsicUserDashboard) {
    kind = isOwnedByOtherPrincipal ? 'shared' : 'user';
  } else if (isRemotePreview) {
    kind = isSystemNb && (!feedSourceId || feedSourceId === 'core') ? 'system' : 'feed';
  } else if (
    isSystemNb &&
    (!feedSourceId || feedSourceId === 'core') &&
    !(notebookOrigin === 'user' && isUserForkInUserNb)
  ) {
    kind = 'system';
  } else if (hasFeedStamp || notebookOrigin === 'feed') {
    kind = isSystemNb && (!feedSourceId || feedSourceId === 'core') ? 'system' : 'feed';
  } else if (isSystemNb) {
    kind = 'system';
  } else if (isOwnedByOtherPrincipal) {
    kind = 'shared';
  } else {
    kind = 'user';
  }

  const granted = actorContext?.grantedCapabilities;
  const editable =
    kind === 'user' ||
    (kind === 'shared' && Boolean(granted?.includes('note:write') || granted?.includes('notebook:write')));
  const canFork =
    kind === 'shared' ? (granted ? granted.includes('note:fork') : true) : undefined;

  let canPublish = false;
  if (kind === 'user') {
    const candidateNotebooks: string[] = [];
    if (resolvedNotebookId?.trim()) candidateNotebooks.push(toNotebookId(resolvedNotebookId));
    if (note.notebookId?.trim()) candidateNotebooks.push(toNotebookId(note.notebookId));
    for (const id of note.notebookIds ?? []) {
      if (id?.trim()) candidateNotebooks.push(toNotebookId(id));
    }
    canPublish = candidateNotebooks.some((nb) => !isNonPublishableNotebook(nb));
  }

  const upstreamStatus: NoteUpstreamStatus | undefined =
    note.upstreamStatus ??
    (kind === 'feed' ? 'live' : undefined);

  return {
    kind,
    editable,
    canPublish,
    ...(canFork !== undefined ? { canFork } : {}),
    ...(noteOwnerId ? { ownerId: noteOwnerId } : {}),
    ...(feedSourceId ? { feedSourceId } : {}),
    ...(sourceNotebookId ? { sourceNotebookId } : {}),
    ...(upstreamStatus ? { upstreamStatus } : {}),
  };
}

/** Application-level editability rule (ticket 05): a note is editable when
 *  its NOTEBOOK is user-owned. `notebookOrigin` is the origin of the note's
 *  resolved notebook (`notebookOfItem` + the notebook registry) — feed-delivered
 *  notebooks are read-only, and a note cloned into a user-owned notebook
 *  (e.g. `notebook/defaults`) is editable even though it keeps its seed/feed
 *  provenance stamps. Without a resolved notebook origin the decision falls
 *  back to the note's own stamps, which match the registry answer for every
 *  importer-written row. */
export function isNoteEditable(
  note: NoteOwnershipInput,
  notebookOrigin?: NotebookOrigin,
  resolvedNotebookId?: string,
  actorContext?: NoteOwnershipActorContext,
): boolean {
  if (actorContext?.actorId) {
    return resolveNoteOwnership(note, notebookOrigin, resolvedNotebookId, actorContext).editable;
  }
  const isRemotePreview =
    Boolean(note.id?.startsWith('remote:')) || note.retention === 'indexed';
  if (isRemotePreview) return false;
  if (note.upstreamStatus === 'unsubscribed' || note.upstreamStatus === 'removed') return false;
  if (note.retention === 'session-pinned' && (note.seedOrigin === 'seed' || note.feedOrigin === 'feed')) {
    return false;
  }
  const feedSourceId =
    note.feedSourceId?.trim() ||
    note.provenance?.feedSourceId?.trim() ||
    undefined;
  const inferredTypeNb =
    !note.notebookIds?.length && note.seedOrigin !== 'user'
      ? inferSystemNotebookForNoteType(note.type)
      : undefined;
  const targetNb = resolvedNotebookId ?? note.notebookId ?? inferredTypeNb;
  if (
    note.type === 'dashboard' &&
    !hasExplicitSystemOrFeedStamp(note, feedSourceId, isRemotePreview) &&
    (targetNb === 'notebook/dashboards' || !targetNb)
  ) {
    return true;
  }
  if (targetNb && isSystemReadOnlyNotebook(targetNb)) return false;
  if (notebookOrigin) return notebookOrigin !== 'feed';
  return note.seedOrigin !== 'seed' && note.feedOrigin !== 'feed';
}

export interface BuiltinNotebookSpec {
  slug: string;
  notebookId: NotebookId;
  name: string;
  description: string;
  icon: string;
  href: string;
  readOnly?: boolean;
  publishable?: boolean;
  hidden?: boolean;
  feedEntryId?: FeedId;
  seedChunkId?: string;
}

/** Single source of truth for always-present built-in and core reference notebooks. */
export const BUILTIN_NOTEBOOKS: readonly BuiltinNotebookSpec[] = [
  {
    slug: 'journal',
    notebookId: 'notebook/journal',
    name: 'Journal',
    description: 'Private training log tracking all created notes and sessions across journal and playground.',
    icon: 'J',
    href: '/journal',
    readOnly: false,
    publishable: false,
  },
  {
    slug: 'playground',
    notebookId: 'notebook/playground',
    name: 'Playground',
    description: 'Scratchpad workouts and timer experiments.',
    icon: 'P',
    href: '/journal?q=%3Aplayground%7B%7D',
    readOnly: false,
    publishable: false,
  },
  {
    slug: 'defaults',
    notebookId: 'notebook/defaults',
    name: 'Defaults',
    description: 'Read-only base primitives: Tags, Efforts, Equipment, and shared dynamic properties.',
    icon: 'D',
    href: '/notebook/defaults',
    readOnly: true,
    publishable: false,
    hidden: true,
  },
  {
    slug: 'custom',
    notebookId: 'notebook/custom',
    name: 'Custom',
    description: 'User overrides and custom Tags, Efforts, Equipment, and starter workouts.',
    icon: 'C',
    href: '/notebook/custom',
    readOnly: false,
    publishable: false,
    hidden: true,
  },
  {
    slug: 'guides',
    notebookId: 'notebook/guides',
    name: 'Guides',
    description: 'Pre-subscribed read-only Whiteboard Language and WQL guides.',
    icon: 'G',
    href: '/notebook/guides',
    readOnly: true,
    publishable: false,
    hidden: true,
    feedEntryId: 'core',
    seedChunkId: 'canvas',
  },
  {
    slug: 'efforts',
    notebookId: 'notebook/efforts',
    name: 'Efforts',
    description: 'The effort library — every effort the parser and analytics resolve, across the canonical disciplines.',
    icon: '🏋️',
    href: '/efforts',
    hidden: true,
    feedEntryId: 'core',
    seedChunkId: 'efforts',
  },
  {
    slug: 'equipment',
    notebookId: 'notebook/equipment',
    name: 'Equipment',
    description: 'The equipment library — gear definitions the language resolves.',
    icon: '🔧',
    href: '/equipment',
    hidden: true,
    feedEntryId: 'core',
    seedChunkId: 'equipment',
  },
  {
    slug: 'dashboards',
    notebookId: 'notebook/dashboards',
    name: 'Dashboards',
    description: 'Prebuilt WQL dashboards — query compositions ready to open.',
    icon: '📊',
    href: '/dashboards',
    hidden: true,
    feedEntryId: 'core',
    seedChunkId: 'dashboards',
  },
] as const;

export interface Notebook {
  /** Canonical `notebook/{slug}` identifier. */
  id: NotebookId | string;
  /** Bare slug segment (e.g. 'journal', 'playground', 'guides', 'crossfit-girls'). */
  slug: string;
  /** Canonical `notebook/{slug}` identifier. */
  notebookId: NotebookId;
  name: string;
  description: string;
  icon: string;
  origin: NotebookOrigin;
  /** Registered feed entry id — the feed that publishes this notebook. */
  feedEntryId?: FeedId;
  /** Seed manifest chunk id when delivered by a seed. */
  seedChunkId?: string;
  createdAt: number;
}
export const NOTEBOOK_TAG_PREFIX = 'notebook:';

export const toNotebookTag = (notebookId: string): string =>
  `${NOTEBOOK_TAG_PREFIX}${notebookId}`;

export const fromNotebookTag = (tag: string): string | null =>
  tag.startsWith(NOTEBOOK_TAG_PREFIX) ? tag.slice(NOTEBOOK_TAG_PREFIX.length) : null;

export const isNotebookTag = (tag: string): boolean =>
  tag.startsWith(NOTEBOOK_TAG_PREFIX);

/** True when a note row is a Notebook landing page (`notebook/{slug}` or `nb:{ownerId}:{slug}`). */
export function isNotebookLanding(note: { id: string; notebookId?: string | null }): boolean {
  return (
    (note.id.startsWith('notebook/') || isScopedNotebookId(note.id)) &&
    note.notebookId === note.id
  );
}

/** Built-in notebook slugs whose user-facing metadata (title, description, icon, README) is editable while slug/id remain fixed and non-deletable. */
export const EDITABLE_BUILTIN_NOTEBOOK_SLUGS = ['journal'] as const;

const EDITABLE_BUILTIN_NOTEBOOK_SET: ReadonlySet<string> = new Set(EDITABLE_BUILTIN_NOTEBOOK_SLUGS);

/** True when a built-in notebook slug or `notebook/{slug}` ID allows metadata edits while staying non-deletable. */
export function isEditableBuiltInNotebook(slugOrId: string): boolean {
  return EDITABLE_BUILTIN_NOTEBOOK_SET.has(notebookSlugFromId(slugOrId));
}

/**
 * Resolve the display title for a notebook slug/ID and optional persisted landing title.
 *
 * - Editable built-in notebooks (`journal`) use a non-empty persisted title unless it is the bare
 *   lowercase slug (WW-170 self-heal: `'journal'` -> `'Journal'`), falling back to the built-in label.
 * - Non-editable built-in notebooks always keep their canonical `BUILTIN_NOTEBOOKS` name.
 * - User notebooks keep their trimmed stored title or fall back to the normalized slug.
 */
export function resolveNotebookName(slugOrId: string, storedTitle?: string | null): string {
  const slug = notebookSlugFromId(slugOrId);
  const builtin = BUILTIN_NOTEBOOKS.find((b) => b.slug === slug);
  const trimmed = storedTitle?.trim() ?? '';
  if (builtin) {
    if (isEditableBuiltInNotebook(slug) && trimmed && trimmed !== slug) {
      return trimmed;
    }
    return builtin.name;
  }
  return trimmed || slug;
}

export interface NotebookCapabilities {
  slug: string;
  isBuiltIn: boolean;
  isSystem: boolean;
  canEdit: boolean;
  canDelete: boolean;
  canTogglePublic: boolean;
}

/** Unified capability policy for Notebook edit, delete, and public-publish controls. */
export function getNotebookCapabilities(input: {
  slug?: string | null;
  notebookId?: string | null;
  id?: string | null;
  origin?: NotebookOrigin | string | null;
  feedId?: string | null;
}): NotebookCapabilities {
  const raw = input.slug ?? input.notebookId ?? input.id ?? '';
  const slug = notebookSlugFromId(raw);
  const isBuiltIn = BUILTIN_NOTEBOOKS.some((b) => b.slug === slug);
  const isEditableBuiltIn = isEditableBuiltInNotebook(slug);
  const isSystem = isSystemReadOnlyNotebook(slug);
  const isUserOrigin = input.origin === 'user' || (!input.origin && input.feedId === 'local');
  const isLocalOwned = isUserOrigin || input.origin === 'default';
  return {
    slug,
    isBuiltIn,
    isSystem,
    canEdit: !isSystem && ((isUserOrigin && !isBuiltIn) || (isLocalOwned && isEditableBuiltIn)),
    canDelete: isUserOrigin && !isBuiltIn && !isSystem,
    canTogglePublic: isLocalOwned && !isNonPublishableNotebook(slug) && !isSystem,
  };
}

/** Count distinct non-landing member notes per `notebook/{slug}` across note fields and `notebook_links`. */
export function countNotesByNotebook<
  T extends { id: string; notebookId?: string | null; notebookIds?: readonly string[] | null },
>(
  notes: readonly T[],
  links: readonly { notebookId: string; targetKind?: string; targetId?: string; noteId?: string }[] = [],
  resolveIds?: (note: T) => readonly string[],
): Map<NotebookId, number> {
  const membership = new Map<NotebookId, Set<string>>();
  const landingIds = new Set<string>();
  for (const n of notes) {
    if (isNotebookLanding(n)) landingIds.add(n.id);
  }
  const addMember = (rawNbId: string | null | undefined, noteId: string) => {
    if (!rawNbId || !noteId || landingIds.has(noteId)) return;
    const nbId = toNotebookId(rawNbId);
    let set = membership.get(nbId);
    if (!set) {
      set = new Set<string>();
      membership.set(nbId, set);
    }
    set.add(noteId);
  };
  for (const link of links) {
    if (link.targetKind && link.targetKind !== 'note') continue;
    const targetId = link.targetId ?? link.noteId;
    if (targetId) addMember(link.notebookId, targetId);
  }
  for (const note of notes) {
    if (isNotebookLanding(note)) continue;
    const ids = resolveIds
      ? resolveIds(note)
      : [note.notebookId, ...(note.notebookIds ?? [])].filter((v): v is string => Boolean(v));
    for (const nbId of ids) {
      addMember(nbId, note.id);
    }
  }
  const counts = new Map<NotebookId, number>();
  for (const [nbId, set] of membership) {
    counts.set(nbId, set.size);
  }
  return counts;
}
