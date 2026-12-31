/**
 * NotebookService — CRUD for user notebooks over the notes store (ticket 05).
 *
 * A user notebook IS a landing note: id `notebook/{slug}`, `notebookId` set,
 * title = name, and a frontmatter block carrying `description` and `icon`.
 * Membership rides the note's own `notebookId` — the same field
 * `notebookOfItem` resolves — so a moved or cloned note is reachable through
 * the WQL notebook plane with no side registry. The former
 * localStorage/`wodwiki:notebooks` registry is retired: notebook definitions
 * now live where the notes live, and `ensureNotebooks` migrates both the
 * old registry rows' shape (nothing — user notebooks were never persisted
 * per note) and the retired `template` note kind into `notebook/defaults`.
 */

import { v7 as uuidv7 } from 'uuid';
import { getHostRuntimeSnapshot } from '@/services/hostRuntime';
import type { Note, NotebookCapabilities, NotebookId } from '@bitcobblers/wod-wiki-core';
import {
    BUILTIN_NOTEBOOKS,
    getNotebookCapabilities,
    isEditableBuiltInNotebook,
    isHiddenSystemNotebook,
    isNotebookLanding,
    isSystemReadOnlyNotebook,
    reconcileNoteBlocks,
    resolveNotebookName,
} from '@bitcobblers/wod-wiki-core';
import {
    buildNoteProvenance,
    deleteUserNotebook,
    extractNotebookLandingBody,
    getNoteNotebooks as engineGetNoteNotebooks,
    localCivilDateKey,
    makeNotebookLinkId,
    notebooksOfItem,
    parseNotebookLandingMeta,
    promoteNoteToNotebooks as enginePromoteNote,
    removeNoteFromNotebook as engineRemoveFromNotebook,
    resolveNotebookMetadataUpdate,
    resolveUserNotebookSlug,
    seedNoteId,
    serializeNotebookLanding,
    setNoteNotebooks as engineSetNoteNotebooks,
    type PromoteNoteResult,
} from '@bitcobblers/wod-wiki-engine';
import { notebookSlugFromId, toNotebookId, type Notebook } from '@/types/notebook';
import {
    hydrateNotebookTitlesFromNotes,
    reconcileNotebookTitlesFromNotes,
    registerNotebookTitle,
} from '@/lib/notebookTitleStore';
import { StorageService } from './storage/StorageService';
import { storageService } from './storage';
import { canonicalNotebookSlug, listNotebooks } from './feed/feedSources';

export interface NotebookProbeCatalogRow {
    slug: string;
    label?: string;
    description?: string;
    feedId?: string;
    chunkId?: string;
    subscribed?: boolean;
    offlineReady?: boolean;
}

export interface NotebookProbeResult {
    notebookId: NotebookId;
    slug: string;
    title: string;
    icon?: string;
    description?: string;
    readmeBody?: string;
    overrideCount: number;
    isPublic: boolean;
    notebook: Notebook | null;
    caps: NotebookCapabilities;
    feedId: string | null;
    chunkId: string | null;
    subscribed: boolean;
    offlineReady: boolean;
    isRemoteFeed: boolean;
}

/** Read-only base primitives notebook (`DEFAULT_NOTEBOOK_SLUGS`). */
export const DEFAULTS_NOTEBOOK_ID = 'notebook/defaults';
/** User overrides & custom definitions notebook (`DEFAULT_NOTEBOOK_SLUGS`). */
export const CUSTOM_NOTEBOOK_ID = 'notebook/custom';
/** Always-present notebook slugs (app-owned; user CRUD is refused). */
const RESERVED_SLUGS: ReadonlySet<string> = new Set(BUILTIN_NOTEBOOKS.map((n) => n.slug));
export class NotebookService {
    constructor(private readonly store: StorageService = storageService) {}

    // Invariant: mutations are serialized — an op reads committed state only after the previous op's save landed.
    private tail: Promise<unknown> = Promise.resolve();
    private readonly listeners = new Set<() => void>();

    subscribe(listener: () => void): () => void {
        this.listeners.add(listener);
        return () => {
            this.listeners.delete(listener);
        };
    }

    notify(): void {
        for (const listener of [...this.listeners]) {
            try {
                listener();
            } catch {
                // Listeners must not break mutation delivery
            }
        }
    }

    private enqueue<T>(op: () => Promise<T>, notifyAfter = false): Promise<T> {
        const run = this.tail.then(op, op);
        this.tail = run.then(
            () => undefined,
            () => undefined,
        );
        if (!notifyAfter) return run;
        return run.then((value) => {
            this.notify();
            return value;
        });
    }

    /** All notebooks the feeds publish (registry + custom feed entries). */
    getFeedNotebooks(options?: { includeHidden?: boolean }): Notebook[] {
        const out: Notebook[] = [];
        const includeHidden = options?.includeHidden === true;
        for (const notebook of listNotebooks()) {
            if (notebook.category === 'dashboards') continue;
            const slug = notebook.chunkId.replace(/^notebook\./, '');
            if (!includeHidden && isHiddenSystemNotebook(slug)) continue;
            out.push({
                id: toNotebookId(slug),
                slug,
                notebookId: toNotebookId(slug),
                name: notebook.label,
                description: notebook.description,
                icon: notebook.category === 'feeds' ? '📡' : '📚',
                origin: 'feed',
                feedEntryId: notebook.feedId,
                seedChunkId: notebook.chunkId,
                createdAt: 0,
            });
        }
        return out;
    }

    /**
     * Visible default notebooks (`journal`, `playground`), excluding hidden
     * system notebooks (`defaults`, `custom`, `guides`, `efforts`, `equipment`,
     * `dashboards`) unless `includeHidden: true` is passed.
     */
    getDefaultNotebooks(options?: { includeHidden?: boolean }): Notebook[] {
        const includeHidden = options?.includeHidden === true;
        return BUILTIN_NOTEBOOKS
            .filter((spec) => includeHidden || !isHiddenSystemNotebook(spec.slug))
            .map((spec) => ({
                id: spec.notebookId,
                slug: spec.slug,
                notebookId: spec.notebookId,
                name: spec.name,
                description: spec.description,
                icon: spec.icon,
                origin: 'default',
                ...(spec.feedEntryId ? { feedEntryId: spec.feedEntryId } : {}),
                ...(spec.seedChunkId ? { seedChunkId: spec.seedChunkId } : {}),
                createdAt: 0,
            }));
    }
    /** All visible notebooks across defaults, user-created, and feed-delivered sources. */
    async getAllNotebooks(options?: { includeHidden?: boolean }): Promise<Notebook[]> {
        const includeHidden = options?.includeHidden === true;
        const byNotebookId = new Map<string, Notebook>();
        const userList = (await this.getAll()).filter(
            (nb) => includeHidden || !isHiddenSystemNotebook(nb.slug),
        );
        for (const nb of [...this.getDefaultNotebooks(options), ...this.getFeedNotebooks(options), ...userList]) {
            byNotebookId.set(nb.notebookId, nb);
        }
        return [...byNotebookId.values()];
    }

    /** Resolve any notebook by slug or id, including hidden system notebooks (`defaults`, `custom`, `guides`). */
    async getNotebookBySlug(slug: string): Promise<Notebook | null> {
        const cleanSlug = notebookSlugFromId(slug);
        if (!cleanSlug) return null;
        const all = await this.getAllNotebooks({ includeHidden: true });
        return all.find((nb) => nb.slug === cleanSlug) ?? (await this.getById(cleanSlug));
    }

    /** The user's own notebooks — one landing note each, registry order = creation. */
    async getAll(): Promise<Notebook[]> {
        const prefixNotes = await this.store.getNotesByIdPrefix('notebook/');
        const landings = prefixNotes.filter(isNotebookLanding);
        const landingSlugs = new Set(landings.map((n) => n.id.slice('notebook/'.length)));
        const userNotebooks = landings.map(landingToNotebook);
        const feedSlugs = new Set(this.getFeedNotebooks().map((n) => n.slug));

        const extraBySlug = new Map<string, string[]>();
        try {
            const links = await this.store.storage.readonly('notebook_links').getAll();
            for (const link of links) {
                if (link.targetKind !== 'note' || !link.notebookId?.startsWith('notebook/')) continue;
                const slug = link.notebookId.slice('notebook/'.length);
                if (!slug || RESERVED_SLUGS.has(slug) || feedSlugs.has(slug) || landingSlugs.has(slug)) continue;
                let noteIds = extraBySlug.get(slug);
                if (!noteIds) {
                    noteIds = [];
                    extraBySlug.set(slug, noteIds);
                }
                if (!noteIds.includes(link.noteId)) noteIds.push(link.noteId);
            }
        } catch {
            // Optional store on minimal mocks
        }

        if (extraBySlug.size > 0) {
            const candidateIds = new Set<string>();
            for (const ids of extraBySlug.values()) {
                for (const id of ids) candidateIds.add(id);
            }
            const loaded = await this.store.getNotesByIds([...candidateIds]);
            const byId = new Map(loaded.map((n) => [n.id, n]));
            for (const [slug, noteIds] of extraBySlug) {
                for (const noteId of noteIds) {
                    const note = byId.get(noteId);
                    if (!note) continue;
                    if (
                        note.feedOrigin === 'feed' ||
                        note.seedOrigin === 'seed' ||
                        note.retention === 'cached' ||
                        note.retention === 'session-pinned' ||
                        note.retention === 'indexed'
                    ) {
                        continue;
                    }
                    landingSlugs.add(slug);
                    userNotebooks.push({
                        id: toNotebookId(slug),
                        slug,
                        notebookId: toNotebookId(slug),
                        name: slug,
                        description: '',
                        icon: '📓',
                        origin: 'user',
                        createdAt: note.createdAt,
                    });
                    break;
                }
            }
        }

        return userNotebooks.sort((a, b) => a.createdAt - b.createdAt);
    }

    async getById(id: string): Promise<Notebook | null> {
        const notebookId = toNotebookId(id);
        const note = await this.store.getNote(notebookId);
        return note && isNotebookLanding(note) ? landingToNotebook(note) : null;
    }

    /** Creates the notebook and its landing note. */
    create(name: string, description = '', icon = '📓'): Promise<Notebook> {
        return this.enqueue(() => this.createNow(name, description, icon), true);
    }

    private async createNow(name: string, description: string, icon: string): Promise<Notebook> {
        const existing = await this.getAll();
        const taken = new Set([
            ...RESERVED_SLUGS,
            ...this.getFeedNotebooks().map((n) => n.slug),
            ...existing.map((n) => n.slug),
        ]);
        const slug = resolveUserNotebookSlug(name, taken);
        const canonicalId = toNotebookId(slug);
        const note = await this.saveLanding(canonicalId, name, description, icon);
        registerNotebookTitle(slug, note.title || name);
        return landingToNotebook(note);
    }

    /** Writes a landing note's content through the guarded source save (block
     *  pins + index) and stamps the notebook's own fields on the row. */
    private async saveLanding(
        notebookId: string,
        name: string,
        description: string,
        icon: string,
        expectedSourceRevision?: number,
        scopedStore?: StorageService,
        readmeBody?: string,
        preserve?: { public?: boolean; createdAt?: number },
    ): Promise<Note> {
        const write = async (txStore: StorageService): Promise<Note> => {
            const rawContent = serializeNotebookLanding(name, description, icon, readmeBody);
            const saved = await txStore.saveNoteSource({
                noteId: notebookId,
                rawContent,
                blocks: reconcileNoteBlocks(rawContent, { sourceRevision: expectedSourceRevision || 1 }),
                expectedSourceRevision: expectedSourceRevision ?? 0,
                metadata: { title: name },
            });
            const stamped: Note = {
                ...saved,
                notebookId,
                type: 'note',
                seedOrigin: 'user',
                ...(preserve?.public !== undefined ? { public: preserve.public } : {}),
                ...(preserve?.createdAt !== undefined
                    ? { createdAt: preserve.createdAt }
                    : expectedSourceRevision === undefined
                      ? { createdAt: Date.now() }
                      : {}),
            };
            await txStore.saveNote(stamped);
            return stamped;
        };
        if (scopedStore) return write(scopedStore);
        return this.store.withTransaction(
            ['notes', 'block_revisions', 'note_revisions', 'sessions', 'block_index', 'block_efforts', 'block_equipment', 'efforts', 'equipment'],
            write,
        );
    }

    /** Renames / redescribes / re-icons a user notebook or editable built-in notebook (`notebook/journal`)
     *  via its landing note (preserving README body and publication state).
     *  Non-editable built-in slugs are refused at the service boundary. */
    update(id: string, patch: Partial<Pick<Notebook, 'name' | 'description' | 'icon'>> & { readme?: string }): Promise<Notebook> {
        return this.enqueue(async () => {
            const notebookId = toNotebookId(id);
            const raw = await this.store.getNote(notebookId);
            const existing = raw && isNotebookLanding(raw) ? raw : undefined;
            const resolved = resolveNotebookMetadataUpdate(existing, notebookId, patch);
            const next = await this.saveLanding(
                resolved.notebookId,
                resolved.name,
                resolved.description,
                resolved.icon,
                existing?.sourceRevision,
                undefined,
                resolved.readme,
                { public: resolved.public, createdAt: resolved.createdAt },
            );
            registerNotebookTitle(resolved.slug, next.title);
            return landingToNotebook(next);
        }, true);
    }

    /** Deletes a user notebook atomically. Member notes detach from this notebook while
     *  retaining `notebook/journal` and any other linked user notebooks.
     *  Reserved always-present slugs are refused at the service boundary. */
    delete(id: string): Promise<void> {
        return this.enqueue(async () => {
            await deleteUserNotebook(this.store.storage, id);
            registerNotebookTitle(notebookSlugFromId(id), null);
        }, true);
    }

    /** Notes currently linked to a notebook (many-to-many). */
    async listNotes(notebookId: string, store: StorageService = this.store): Promise<Note[]> {
        const wanted = toNotebookId(notebookId);
        let linkedIds: string[];
        try {
            const links = await store.storage.readonly('notebook_links').getAllFromIndex('by-notebook', wanted);
            linkedIds = [...new Set(links.filter((l) => l.targetKind === 'note').map((l) => l.noteId))];
        } catch {
            // Optional index on minimal mocks
            const notes = await store.getAllNotes();
            return notes.filter(
                (n) => !isNotebookLanding(n) && (n.notebookId === wanted || notebooksOfItem(n).includes(wanted)),
            );
        }
        if (linkedIds.length === 0) return [];
        const notes = await store.getNotesByIds(linkedIds);
        return notes.filter((n) => !isNotebookLanding(n));
    }

    /** Promotes a note (and optional attached sessions) to one or more user notebooks (many-to-many) while keeping it in `notebook/journal`. */
    promoteNote(
        noteId: string,
        notebookIds: readonly string[],
        options: { sessionIds?: readonly string[]; shareSessionsPublicly?: boolean } = {},
    ): Promise<PromoteNoteResult> {
        return this.enqueue(async () => {
            for (const raw of notebookIds) {
                const target = toNotebookId(raw);
                if (isSystemReadOnlyNotebook(target) || this.getFeedNotebooks().some((nb) => nb.notebookId === target)) {
                    throw new Error(`Notebook ${target} is read-only.`);
                }
            }
            return enginePromoteNote(this.store.storage, {
                noteId,
                notebookIds,
                sessionIds: options.sessionIds,
                shareSessionsPublicly: options.shareSessionsPublicly,
            });
        }, true);
    }

    /** Replaces the set of promoted user notebooks for a note while keeping `notebook/journal`. */
    setNoteNotebooks(noteId: string, notebookIds: readonly string[]): Promise<NotebookId[]> {
        return this.enqueue(async () => {
            for (const raw of notebookIds) {
                const target = toNotebookId(raw);
                if (target === 'notebook/journal' || target === 'notebook/playground') continue;
                if (isSystemReadOnlyNotebook(target) || this.getFeedNotebooks().some((nb) => nb.notebookId === target)) {
                    throw new Error(`Notebook ${target} is read-only.`);
                }
            }
            return engineSetNoteNotebooks(this.store.storage, { noteId, notebookIds });
        }, true);
    }

    removeNoteFromNotebook(noteId: string, notebookId: string): Promise<NotebookId[]> {
        return this.enqueue(() => engineRemoveFromNotebook(this.store.storage, noteId, notebookId), true);
    }

    getNoteNotebooks(noteId: string): Promise<NotebookId[]> {
        return engineGetNoteNotebooks(this.store.storage, noteId);
    }

    /** Moves/promotes a note into a user-owned notebook; `null` detaches user notebooks and leaves it in `notebook/journal`. */
    moveNote(noteId: string, notebookId: string | null): Promise<void> {
        return this.enqueue(async () => {
            const note = await this.store.getNote(noteId);
            if (!note) throw new Error(`Note not found: ${noteId}`);
            if (notebookId === null) {
                await engineSetNoteNotebooks(this.store.storage, { noteId, notebookIds: [] });
                return;
            }
            const target = toNotebookId(notebookId);
            if (isSystemReadOnlyNotebook(target) || this.getFeedNotebooks().some((nb) => nb.notebookId === target)) {
                throw new Error(`Notebook ${target} is feed-delivered or system read-only.`);
            }
            await engineSetNoteNotebooks(this.store.storage, { noteId, notebookIds: [target] });
        }, true);
    }

    /** Clones a note into a user-owned notebook with full structured `provenance` back to the original Note. */
    cloneNote(sourceId: string, targetNotebookId: string, title?: string): Promise<Note> {
        return this.enqueue(async () => {
            const target = toNotebookId(targetNotebookId);
            if (isSystemReadOnlyNotebook(target) || this.getFeedNotebooks().some((nb) => nb.notebookId === target)) {
                throw new Error(`Notebook ${target} is read-only.`);
            }
            const source = await this.store.getNote(sourceId);
            if (!source) throw new Error(`Note not found: ${sourceId}`);
            // Body-lazy Feed stubs (index-only subscriptions, empty `rawContent`)
            // hydrate their body from the upstream feed before cloning so the
            // user copy never lands empty. Dynamically imported: feedCatalog
            // imports notebookService at module scope, so a static import here
            // would close a module cycle.
            const { resolveNoteBodyForClone } = await import('./feed/feedCatalog');
            const body = await resolveNoteBodyForClone(sourceId, { storage: this.store.storage });
            const rawContent = body?.rawContent ?? source.rawContent;
            const sourceTitle = body?.title ?? source.title;
            const sourceTags = body?.tags ?? source.tags ?? [];
            const now = Date.now();
            const sourceNb = notebooksOfItem(source)[0];
            const clone = await this.store.saveNoteSource({
                noteId: uuidv7(),
                rawContent,
                blocks: reconcileNoteBlocks(rawContent, { sourceRevision: 1 }),
                expectedSourceRevision: 0,
                createdAt: now,
                metadata: { title: title ?? sourceTitle, type: 'note', sourceId: source.id, ...(sourceTags.length ? { tags: [...sourceTags] } : {}) },
            });
            const membership: NotebookId[] = target === 'notebook/journal' ? ['notebook/journal'] : [target];
            const stamped: Note = {
                ...clone,
                notebookId: target,
                notebookIds: membership,
                seedOrigin: 'user',
                provenance: buildNoteProvenance(source, sourceNb, now),
            };
            await this.store.saveNote(stamped);
            await enginePromoteNote(this.store.storage, {
                noteId: stamped.id,
                notebookIds: membership,
            });
            return (await this.store.getNote(stamped.id)) ?? stamped;
        }, true);
    }

    /**
     * Boot-time notebook plane setup:
     * - seeds the starter note "My Workout" exclusively into `notebook/journal` (WW-281),
     * - migrates retired `template` notes into `notebook/custom` (internal property-override scope),
     * - keeps `notebook/defaults` strictly read-only primitives (never mutating it with user starter workouts).
     *
     * The hidden `notebook/custom` workspace is NOT materialized as a landing
     * note anymore: it is reserved for internal override storage only, and
     * `probeNotebook` rejects hidden slugs so `/notebook/custom` is not a
     * user-browsable route.
     */
    ensureNotebooks(): Promise<void> {
        if (getHostRuntimeSnapshot().skipClientSeedSync) return Promise.resolve();
        return this.enqueue(async () => {
            // Fast-path readonly check: returning boots skip the 15-store
            // exclusive readwrite transaction and full `notes.getAll()` scan
            // when onboarding is complete and no legacy `template` notes
            // remain (WW-036).
            try {
                const alreadyReady = await this.store.storage.transaction(
                    ['meta', 'notes'],
                    'readonly',
                    async (tx) => {
                        const [seededMeta, templates] = await Promise.all([
                            tx.readonly('meta').get('onboarding:starterSeeded'),
                            tx.readonly('notes').getAllFromIndex('by-type', 'template'),
                        ]);
                        return (
                            Boolean((seededMeta as { value?: unknown } | undefined)?.value) &&
                            templates.length === 0
                        );
                    },
                );
                if (alreadyReady) return;
            } catch {
                // Fall through to full readwrite setup on minimal mocks lacking `by-type`.
            }
            // Compute deterministic starter ID before opening IDB transaction so
            // native IndexedDB never auto-commits across WebCrypto microtasks.
            const starterId = await seedNoteId('onboarding/my-workout');
            await this.store.withTransaction(
                ['notes', 'block_revisions', 'note_revisions', 'sessions', 'block_index', 'block_efforts', 'block_equipment', 'efforts', 'equipment', 'notebook_links', 'page', 'page_notes', 'meta'],
                async (scoped) => {
                    const [templateNotes, seededMeta] = await Promise.all([
                        scoped.getNotesByType('template').catch(() => [] as Note[]),
                        scoped.storage.readonly('meta').get('onboarding:starterSeeded'),
                    ]);
                    for (const note of templateNotes) {
                        await scoped.saveNote({
                            ...note,
                            type: 'note',
                            notebookId: note.notebookId ?? CUSTOM_NOTEBOOK_ID,
                            seedOrigin: note.seedOrigin ?? 'user',
                        });
                    }

                    if ((seededMeta as { value?: unknown } | undefined)?.value) return;

                    const [existingStarter, customLinkCount] = await Promise.all([
                        scoped.getNote(starterId),
                        scoped.storage
                            .readonly('notebook_links')
                            .countFromIndex('by-notebook', CUSTOM_NOTEBOOK_ID)
                            .catch(() => 0),
                    ]);
                    if (!existingStarter && customLinkCount === 0) {
                        const now = Date.now();
                        const rawContent = '# My Workout\n\n```time\n10 Push-ups\n```\n';
                        const starter = await scoped.saveNoteSource({
                            noteId: starterId,
                            rawContent,
                            blocks: reconcileNoteBlocks(rawContent, { sourceRevision: 1 }),
                            expectedSourceRevision: 0,
                            createdAt: now,
                            metadata: { title: 'My Workout', type: 'note', targetDate: now },
                        });
                        const memberships: NotebookId[] = ['notebook/journal'];
                        await scoped.saveNote({
                            ...starter,
                            notebookId: 'notebook/journal',
                            notebookIds: memberships,
                            seedOrigin: 'user',
                        });
                        try {
                            await scoped.storage.readwrite('notebook_links').putMany(
                                memberships.map((nbId) => ({
                                    id: makeNotebookLinkId(nbId, 'note', starterId),
                                    notebookId: nbId,
                                    targetKind: 'note' as const,
                                    targetId: starterId,
                                    noteId: starterId,
                                    createdAt: now,
                                })),
                            );
                        } catch {
                            // Optional store on minimal mocks
                        }
                        try {
                            const todayKey = localCivilDateKey(now);
                            const page = await scoped.getOrCreatePageForDate(todayKey);
                            await scoped.addNoteToPage(starterId, page.id);
                        } catch {
                            // Optional stores (`page`/`page_notes`) on minimal mocks
                        }
                    }
                    await scoped.storage.readwrite('meta').put({ key: 'onboarding:starterSeeded', value: true });
                },
            );
        });
    }

    /**
     * O(1)/indexed notebook probe for route/header resolution.
     * Replaces full `getAllNotebooks()` + `property_overrides.getAll()` scans
     * while honoring WW-176 `resolveNotebookName` and `isEditableBuiltInNotebook`.
     */
    async probeNotebook(
        slug: string,
        options?: {
            hasEntries?: boolean;
            catalogNotebooks?: ReadonlyArray<NotebookProbeCatalogRow>;
        },
    ): Promise<NotebookProbeResult | null> {
        const cleanSlug = canonicalNotebookSlug(slug);
        if (!cleanSlug) return null;
        // Hidden system notebooks (`custom`, `defaults`, `guides`, …) are not
        // user-browsable workspaces (WW-281): direct navigation resolves to
        // not-found instead of a stale BUILT-IN probe.
        if (isHiddenSystemNotebook(cleanSlug) || isHiddenSystemNotebook(slug)) return null;
        const builtinSpec = BUILTIN_NOTEBOOKS.find((b) => b.slug === slug || b.slug === cleanSlug);
        const isBuiltin = Boolean(builtinSpec) || RESERVED_SLUGS.has(slug) || RESERVED_SLUGS.has(cleanSlug);
        const feedMatch = this.getFeedNotebooks({ includeHidden: true }).find(
            (nb) => nb.slug === slug || nb.slug === cleanSlug,
        );

        const [landingClean, landingRaw, catalog] = await Promise.all([
            this.store.getNote(`notebook/${cleanSlug}`).catch(() => undefined),
            cleanSlug !== slug
                ? this.store.getNote(`notebook/${slug}`).catch(() => undefined)
                : Promise.resolve(undefined),
            options?.catalogNotebooks !== undefined
                ? Promise.resolve(options.catalogNotebooks)
                : import('./feed/feedCatalog')
                      .then((m) => m.playgroundFeedCatalogStore.getAllNotebooks())
                      .catch(() => [] as NotebookProbeCatalogRow[]),
        ]);

        const landing = landingClean ?? landingRaw;
        const catMatch = catalog.find((row) => row.slug === slug || row.slug === cleanSlug);
        let regMatch: Notebook | null =
            landing && isNotebookLanding(landing)
                ? landingToNotebook(landing)
                : isBuiltin
                  ? (this.getDefaultNotebooks({ includeHidden: true }).find(
                        (nb) => nb.slug === slug || nb.slug === cleanSlug,
                    ) ?? null)
                  : (feedMatch ?? null);

        const candidateNbId = toNotebookId(regMatch?.notebookId ?? landing?.id ?? `notebook/${cleanSlug}`);
        if (!isBuiltin && !regMatch && !catMatch && !landing && !options?.hasEntries) {
            const linkCount = await this.store.storage
                .readonly('notebook_links')
                .countFromIndex('by-notebook', candidateNbId)
                .catch(() => 0);
            if (linkCount > 0) {
                regMatch = {
                    id: candidateNbId,
                    slug: cleanSlug,
                    notebookId: candidateNbId,
                    name: cleanSlug,
                    description: '',
                    icon: '📓',
                    origin: 'user',
                    createdAt: 0,
                };
            }
        }

        const exists = Boolean(isBuiltin || regMatch || catMatch || landing || options?.hasEntries);
        if (!exists) return null;

        const title = resolveNotebookName(cleanSlug, regMatch?.name || landing?.title || catMatch?.label);
        const resolvedNbId = toNotebookId(regMatch?.notebookId ?? landing?.id ?? `notebook/${cleanSlug}`);
        const caps = getNotebookCapabilities({
            slug: cleanSlug,
            notebookId: resolvedNbId,
            origin:
                regMatch?.origin ??
                (landing && !landing.feedOrigin && !landing.seedOrigin ? 'user' : undefined),
            feedId: regMatch?.feedEntryId ?? landing?.feedSourceId ?? 'local',
        });
        const overrideCount = await this.store.storage
            .readonly('property_overrides')
            .countFromIndex('by-notebook', resolvedNbId)
            .catch(() => 0);
        const readmeBody = landing ? readLandingBody(landing) : '';
        const feedId = catMatch?.feedId ?? regMatch?.feedEntryId ?? landing?.feedSourceId ?? null;
        const chunkId = catMatch?.chunkId ?? (catMatch ? `notebook.${cleanSlug}` : null);
        const isRemoteFeed = Boolean(
            feedId && feedId !== 'core' && feedId !== 'local' && !isBuiltin && regMatch?.origin !== 'user',
        );

        return {
            notebookId: resolvedNbId,
            slug: cleanSlug,
            title,
            icon: regMatch?.icon ?? builtinSpec?.icon,
            description: regMatch?.description ?? builtinSpec?.description ?? catMatch?.description,
            readmeBody,
            overrideCount,
            isPublic: landing?.public === true,
            notebook: regMatch,
            caps,
            feedId,
            chunkId,
            subscribed: Boolean(catMatch?.subscribed),
            offlineReady: Boolean(catMatch?.offlineReady),
            isRemoteFeed,
        };
    }

    /** Hydrate reactive notebook title store from bounded `notebook/` prefix range (zero full notes scan). */
    async hydrateNotebookTitles(store: StorageService = this.store): Promise<void> {
        const landings = await store.getNotesByIdPrefix('notebook/');
        hydrateNotebookTitlesFromNotes(landings);
    }

    /** Reconcile reactive notebook title store from bounded `notebook/` prefix range (zero full notes scan). */
    async reconcileNotebookTitles(store: StorageService = this.store): Promise<void> {
        const landings = await store.getNotesByIdPrefix('notebook/');
        reconcileNotebookTitlesFromNotes(landings);
    }
}

/** Extracts the editable markdown README body below the frontmatter and `# Title` heading. */
export function readLandingBody(note: Pick<Note, 'rawContent'>): string {
    return extractNotebookLandingBody(note.rawContent);
}

function landingToNotebook(note: Note): Notebook {
    const meta = parseNotebookLandingMeta(note.rawContent);
    const slug = note.id.slice('notebook/'.length);
    const builtin = BUILTIN_NOTEBOOKS.find((b) => b.slug === slug);
    const allowCustomMeta = !builtin || isEditableBuiltInNotebook(slug);
    return {
        id: note.id,
        slug,
        notebookId: toNotebookId(note.id),
        name: resolveNotebookName(slug, note.title),
        description: allowCustomMeta
            ? (meta.hasDescription ? meta.description : (builtin?.description ?? ''))
            : (builtin?.description ?? meta.description),
        icon: allowCustomMeta
            ? (meta.hasIcon && meta.icon ? meta.icon : (builtin?.icon ?? '📓'))
            : (builtin?.icon ?? (meta.icon || '📓')),
        origin: builtin ? 'default' : 'user',
        ...(builtin?.feedEntryId ? { feedEntryId: builtin.feedEntryId } : {}),
        ...(builtin?.seedChunkId ? { seedChunkId: builtin.seedChunkId } : {}),
        createdAt: note.createdAt,
    };
}

/** Singleton instance */
export const notebookService = new NotebookService();

/** Subscribe to user notebook mutations (create, update, delete, membership moves). */
export function subscribeNotebooks(listener: () => void): () => void {
    return notebookService.subscribe(listener);
}
