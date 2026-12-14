/**
 * NotebookLifecycle — Atomic lifecycle operations for user-owned Notebooks
 * shared across Playground `NotebookService` and MCP/CLI `wod_notebook_*` tools.
 */

import {
  BUILTIN_NOTEBOOKS,
  getNotebookCapabilities,
  isEditableBuiltInNotebook,
  isNotebookLanding,
  notebookSlugFromId,
  reconcileNoteBlocks,
  resolveNotebookName,
  toNotebookId,
  type Note,
  type NotebookId,
  type NotebookOrigin,
} from '@bitcobblers/wod-wiki-core';
import { userDeletedSeedKey, type IStorage } from '@bitcobblers/wod-wiki-storage';

export interface DeleteNotebookResult {
  deleted: boolean;
  notebookId: NotebookId;
  slug: string;
}

export interface NotebookMetadataPatch {
  name?: string;
  description?: string;
  icon?: string;
  readme?: string;
}

export interface ParsedNotebookLandingMeta {
  description: string;
  icon: string;
  hasDescription: boolean;
  hasIcon: boolean;
}

export interface ResolvedNotebookMetadataUpdate {
  notebookId: NotebookId;
  slug: string;
  name: string;
  description: string;
  icon: string;
  readme: string;
  rawContent: string;
  origin: Extract<NotebookOrigin, 'default' | 'user'>;
  sourceRevision: number;
  createdAt: number;
  public?: boolean;
}

export interface UpdateNotebookMetadataResult {
  notebookId: NotebookId;
  slug: string;
  name: string;
  description: string;
  icon: string;
  origin: Extract<NotebookOrigin, 'default' | 'user'>;
  note: Note;
}

const RESERVED_SLUGS = new Set(BUILTIN_NOTEBOOKS.map((b) => b.slug));

/** Serialize a notebook landing note with YAML frontmatter (`description`, `icon`), `# Title`, and optional README body. */
export function serializeNotebookLanding(
  name: string,
  description: string,
  icon: string,
  readmeBody?: string,
): string {
  const trimmedBody = readmeBody?.trim();
  const bodySuffix = trimmedBody ? `\n${trimmedBody}\n` : '';
  const cleanDescription = description.replace(/\n/g, ' ');
  const cleanIcon = icon.replace(/\n/g, ' ');
  return `---\ndescription: ${JSON.stringify(cleanDescription)}\nicon: ${JSON.stringify(cleanIcon)}\n---\n\n# ${name}\n${bodySuffix}`;
}

/** Parse `description` and `icon` metadata from a notebook landing note's YAML frontmatter. */
export function parseNotebookLandingMeta(rawContent: string): ParsedNotebookLandingMeta {
  const block = /^---\r?\n([\s\S]*?)\r?\n---/.exec(rawContent);
  let description = '';
  let icon = '📓';
  let hasDescription = false;
  let hasIcon = false;

  const unquote = (value: string): string => {
    if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
      try {
        return JSON.parse(value) as string;
      } catch {
        return value;
      }
    }
    return value;
  };

  if (block) {
    for (const line of block[1]!.split(/\r?\n/)) {
      const kv = line.match(/^(description|icon):\s*(.*)$/);
      if (!kv) continue;
      const parsed = unquote(kv[2]!.trim());
      if (kv[1] === 'description') {
        hasDescription = true;
        description = parsed;
      } else {
        hasIcon = parsed.length > 0;
        if (parsed) icon = parsed;
      }
    }
  }

  return { description, icon, hasDescription, hasIcon };
}

/** Extract the editable markdown README body below a notebook landing note's frontmatter and `# Title` heading. */
export function extractNotebookLandingBody(rawContent: string): string {
  const withoutFm = rawContent.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n*/, '');
  const withoutHeading = withoutFm.replace(/^\s*#\s+[^\r\n]+\r?\n*/, '');
  return withoutHeading.trim();
}

/**
 * Pure policy + merge resolver for notebook metadata updates (shared across Playground `NotebookService`
 * and engine/WebMCP `updateNotebookMetadata`).
 *
 * - Enforces `getNotebookCapabilities(...).canEdit` — allowing user notebooks and editable built-ins
 *   (`notebook/journal`) while rejecting non-editable built-ins, system notebooks, and feed notebooks.
 * - Upserts an editable built-in notebook from `BUILTIN_NOTEBOOKS` defaults when its landing note has
 *   not yet been persisted.
 * - Preserves `existing.public`, `existing.createdAt`, and existing README body when omitted from `patch`.
 */
export function resolveNotebookMetadataUpdate(
  existing: Note | undefined,
  notebookIdOrSlug: string,
  patch: NotebookMetadataPatch,
  now = Date.now(),
): ResolvedNotebookMetadataUpdate {
  const nbId = toNotebookId(notebookIdOrSlug);
  const slug = notebookSlugFromId(nbId);
  const builtin = BUILTIN_NOTEBOOKS.find((b) => b.slug === slug);
  const isFeed = existing?.feedOrigin === 'feed' || existing?.seedOrigin === 'seed';
  const origin: NotebookOrigin = isFeed ? 'feed' : builtin ? 'default' : 'user';
  const caps = getNotebookCapabilities({
    slug,
    notebookId: nbId,
    origin,
    ...(existing?.feedSourceId ? { feedId: existing.feedSourceId } : {}),
  });

  if (!caps.canEdit) {
    if (caps.isBuiltIn) {
      throw new Error(
        `Built-in Notebook '${nbId}' has a fixed system name and cannot be renamed or modified. Use action="create" to create a new custom notebook or action="promote" to organize notes.`,
      );
    }
    throw new Error(`Notebook '${nbId}' is read-only and cannot be edited.`);
  }

  if (!isEditableBuiltInNotebook(slug) && (!existing || !isNotebookLanding(existing))) {
    throw new Error(`Notebook not found: ${notebookIdOrSlug}`);
  }

  const landing = existing && isNotebookLanding(existing) ? existing : undefined;
  const meta = landing
    ? parseNotebookLandingMeta(landing.rawContent)
    : { description: '', icon: '', hasDescription: false, hasIcon: false };
  const existingBody = landing ? extractNotebookLandingBody(landing.rawContent) : '';

  const fallbackDesc = meta.hasDescription ? meta.description : (builtin?.description ?? '');
  const fallbackIcon = meta.hasIcon ? meta.icon : (builtin?.icon ?? '📓');

  const rawNextName = patch.name !== undefined ? patch.name : (landing?.title ?? builtin?.name ?? slug);
  const name = resolveNotebookName(slug, rawNextName);
  const description = patch.description !== undefined ? patch.description : fallbackDesc;
  const icon = patch.icon !== undefined ? (patch.icon.trim() || fallbackIcon) : fallbackIcon;
  const readme = patch.readme !== undefined ? patch.readme : existingBody;
  const rawContent = serializeNotebookLanding(name, description, icon, readme);

  return {
    notebookId: nbId,
    slug,
    name,
    description,
    icon,
    readme,
    rawContent,
    origin: builtin ? 'default' : 'user',
    sourceRevision: landing ? (landing.sourceRevision ?? 0) + 1 : 1,
    createdAt: landing?.createdAt ?? now,
    ...(landing?.public !== undefined ? { public: landing.public } : {}),
  };
}

/**
 * Atomically update (or materialize, for editable built-in `notebook/journal`) a notebook's
 * landing note metadata and optional README body while preserving `public`, `createdAt`,
 * stable primary key `id = 'notebook/{slug}'`, and storage-valid `seedOrigin: 'user'`.
 */
export async function updateNotebookMetadata(
  storage: IStorage,
  notebookIdOrSlug: string,
  patch: NotebookMetadataPatch,
  now = Date.now(),
): Promise<UpdateNotebookMetadataResult> {
  const nbId = toNotebookId(notebookIdOrSlug);
  return storage.transaction(['notes'], 'readwrite', async (tx) => {
    const existing = await tx.readonly('notes').get(nbId);
    const resolved = resolveNotebookMetadataUpdate(existing, nbId, patch, now);
    const blocks = reconcileNoteBlocks(resolved.rawContent, {
      sourceRevision: resolved.sourceRevision,
      ...(existing?.blocks ? { blocks: existing.blocks } : {}),
    });
    const note: Note = {
      ...(existing ?? {}),
      id: resolved.notebookId,
      notebookId: resolved.notebookId,
      title: resolved.name,
      rawContent: resolved.rawContent,
      sourceRevision: resolved.sourceRevision,
      blocks,
      type: 'note',
      createdAt: resolved.createdAt,
      seedOrigin: 'user',
      ...(resolved.public !== undefined ? { public: resolved.public } : {}),
    };
    await tx.readwrite('notes').put(note);
    return {
      notebookId: resolved.notebookId,
      slug: resolved.slug,
      name: resolved.name,
      description: resolved.description,
      icon: resolved.icon,
      origin: resolved.origin,
      note,
    };
  });
}

/**
 * Atomically delete a user-created Notebook landing note, its `notebook_links`,
 * and any membership references on member Notes while keeping member Notes intact.
 * Built-in/always-present notebooks are rejected before opening a transaction.
 */
export async function deleteUserNotebook(
  storage: IStorage,
  notebookIdOrSlug: string,
): Promise<DeleteNotebookResult> {
  const nbId = toNotebookId(notebookIdOrSlug);
  const slug = notebookSlugFromId(nbId);
  if (RESERVED_SLUGS.has(slug)) {
    throw new Error(`Notebook '${nbId}' is always present and cannot be deleted.`);
  }

  return storage.transaction(
    [
      'notes',
      'notebook_links',
      'attachments',
      'note_tags',
      'block_index',
      'block_efforts',
      'block_equipment',
      'page_notes',
      'meta',
    ],
    'readwrite',
    async (tx) => {
      const allNotes = await tx.readonly('notes').getAll();
      const links = await tx
        .readonly('notebook_links')
        .getAllFromIndex('by-notebook', nbId)
        .catch(() => []);
      const linkedNoteIds = new Set(
        links.filter((l) => l.targetKind === 'note').map((l) => l.noteId),
      );

      let touchedMembers = 0;
      const noteWriter = tx.readwrite('notes');
      const legacyColonTag = `notebook:${slug}`;
      const legacySlashTag = `notebook/${slug}`;
      for (const note of allNotes) {
        if (isNotebookLanding(note)) continue;
        const hasSingle = note.notebookId === nbId;
        const hasMulti = (note.notebookIds ?? []).includes(nbId);
        const hasLink = linkedNoteIds.has(note.id);
        const hasLegacyTag = (note.tags ?? []).some(
          (t) => t === legacyColonTag || t === legacySlashTag,
        );
        if (!hasSingle && !hasMulti && !hasLink && !hasLegacyTag) continue;

        const baseIds =
          note.notebookIds !== undefined
            ? note.notebookIds
            : note.notebookId
              ? [note.notebookId]
              : [];
        const remaining = baseIds.map((id) => toNotebookId(id)).filter((id) => id !== nbId);
        const primaryUser = remaining.find(
          (id) => id !== 'notebook/journal' && id !== 'notebook/playground',
        );
        const nextTags = hasLegacyTag
          ? (note.tags ?? []).filter((t) => t !== legacyColonTag && t !== legacySlashTag)
          : note.tags;
        const { notebookId: _droppedSingle, notebookIds: _droppedMulti, ...rest } = note;
        await noteWriter.put({
          ...rest,
          ...(nextTags !== undefined ? { tags: nextTags } : {}),
          notebookIds: remaining,
          ...(primaryUser ? { notebookId: primaryUser } : {}),
        });
        touchedMembers++;
      }

      if (links.length > 0) {
        const linkWriter = tx.readwrite('notebook_links');
        for (const link of links) {
          await linkWriter.delete(link.id);
        }
      }

      const landing = allNotes.find((n) => n.id === nbId);
      if (landing) {
        await noteWriter.delete(nbId);
        try {
          for (const att of await tx.readonly('attachments').getAllFromIndex('by-note', nbId)) {
            await tx.readwrite('attachments').delete(att.id);
          }
          for (const link of await tx.readonly('note_tags').getAllFromIndex('by-note', nbId)) {
            await tx.readwrite('note_tags').delete(link.id);
          }
          for (const row of await tx.readonly('block_index').getAllFromIndex('by-note', nbId)) {
            await tx.readwrite('block_index').delete(row.id);
          }
          for (const row of await tx.readonly('block_efforts').getAllFromIndex('by-note', nbId)) {
            await tx.readwrite('block_efforts').delete(row.id);
          }
          for (const row of await tx.readonly('block_equipment').getAllFromIndex('by-note', nbId)) {
            await tx.readwrite('block_equipment').delete(row.id);
          }
          for (const pn of await tx.readonly('page_notes').getAllFromIndex('by-note', nbId)) {
            await tx.readwrite('page_notes').delete(pn.id);
          }
          for (const nl of await tx.readonly('notebook_links').getAllFromIndex('by-note', nbId)) {
            await tx.readwrite('notebook_links').delete(nl.id);
          }
        } catch {
          // Optional indexes on minimal storage test doubles
        }

        if (
          landing.seedOrigin === 'seed' ||
          landing.seedChunkId !== undefined ||
          landing.sourcePath !== undefined
        ) {
          await tx.readwrite('meta').put({ key: userDeletedSeedKey(nbId), value: Date.now() });
        }
      }

      return {
        deleted: Boolean(landing || touchedMembers > 0 || links.length > 0),
        notebookId: nbId,
        slug,
      };
    },
  );
}
