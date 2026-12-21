import { describe, expect, it, beforeEach } from 'vitest';
import { NotebookService, CUSTOM_NOTEBOOK_ID, DEFAULTS_NOTEBOOK_ID, readLandingBody } from './NotebookService';
import { StorageService } from './storage/StorageService';
import { InMemoryStorage } from './storage/InMemoryStorage';
import { reconcileNoteBlocks } from '@bitcobblers/wod-wiki-core';
import type { Note } from '@bitcobblers/wod-wiki-core';
import { localCivilDateKey } from '@bitcobblers/wod-wiki-engine';

describe('NotebookService (notes-store backed)', () => {
    let service: NotebookService;
    let store: StorageService;

    beforeEach(() => {
        store = new StorageService(new InMemoryStorage());
        service = new NotebookService(store);
    });

    const saved = async (note: Partial<Note> & { id: string }): Promise<void> => {
        const rawContent = note.rawContent ?? '';
        await store.saveNote({
            title: note.id, sourceRevision: 1, createdAt: 1, ...note,
            rawContent,
            blocks: reconcileNoteBlocks(rawContent, { sourceRevision: 1 }),
        } as Note);
    };

    it('ensureNotebooks seeds the starter note exclusively into journal and keeps custom landing unmaterialized (WW-281)', async () => {
        await service.ensureNotebooks();
        await service.ensureNotebooks();

        const starters = await service.listNotes('notebook/journal');
        const starter = starters.find((n) => n.title === 'My Workout');
        expect(starter).toBeDefined();
        expect(starter!.type).toBe('note');
        expect(starter!.seedOrigin).toBe('user');
        expect(starter!.notebookIds).toEqual(['notebook/journal']);
        expect(starter!.notebookId).toBe('notebook/journal');

        // The hidden notebook/custom workspace is no longer materialized as a
        // user-browsable landing note, and the starter is NOT linked to it.
        expect(await store.getNote(CUSTOM_NOTEBOOK_ID)).toBeUndefined();
        expect(await service.listNotes(CUSTOM_NOTEBOOK_ID)).toEqual([]);
        expect(await service.probeNotebook('custom')).toBeNull();

        // Read-only defaults rejects user note moves
        await expect(service.moveNote(starter!.id, DEFAULTS_NOTEBOOK_ID)).rejects.toThrow(/read-only/);
    });

    it('places seeded starter note on today civil date page and indexes it for /day/:date and calendar dots without duplicates (WW-278)', async () => {
        await service.ensureNotebooks();

        const starters = await service.listNotes('notebook/journal');
        const starter = starters.find((n) => n.title === 'My Workout');
        expect(starter).toBeDefined();
        expect(starter!.type).toBe('note');
        expect(starter!.date).toBe(starter!.createdAt);

        const todayKey = localCivilDateKey(starter!.createdAt);
        const page = await store.getPageByDate(todayKey);
        expect(page).toBeDefined();
        const placements = await store.getPageNotes(page!.id);
        expect(placements.map((p) => p.noteId)).toEqual([starter!.id]);

        const dayIds = await store.getNoteIdsForJournalDate(todayKey);
        expect(dayIds).toContain(starter!.id);

        const entryDates = await store.getJournalEntryDates();
        expect(entryDates.has(todayKey)).toBe(true);

        // Idempotency: a second ensureNotebooks call must not duplicate page or page_notes rows
        await service.ensureNotebooks();
        const pagesAfter = await store.getPagesByDateRange(todayKey, todayKey);
        expect(pagesAfter).toHaveLength(1);
        const placementsAfter = await store.getPageNotes(page!.id);
        expect(placementsAfter).toHaveLength(1);
    });

    it('migrates retired template notes into custom as ordinary notes', async () => {
        await saved({ id: 'tpl-1', type: 'template', title: 'Benchmark day' });
        await service.ensureNotebooks();

        const migrated = await store.getNote('tpl-1');
        expect(migrated?.type).toBe('note');
        expect(migrated?.notebookId).toBe(CUSTOM_NOTEBOOK_ID);
        expect(migrated?.title).toBe('Benchmark day');
    });

    it('creates a notebook as a landing note and reads it back', async () => {
        const nb = await service.create('Open Prep', 'Metcons for the Open', '🔥');
        expect(nb.slug).toBe('open-prep');
        expect(nb.id).toBe('notebook/open-prep');

        const stored = await store.getNote('notebook/open-prep');
        expect(stored?.notebookId).toBe('notebook/open-prep');
        expect(stored?.title).toBe('Open Prep');

        expect((await service.getAll()).map((n) => n.id)).toEqual(['notebook/open-prep']);
        expect((await service.getById('open-prep'))?.description).toBe('Metcons for the Open');
        expect((await service.getById('notebook/open-prep'))?.icon).toBe('🔥');
    });

    it('quotes YAML-special descriptions in the landing note frontmatter', async () => {
        const description = 'Strength: 5x5 #1 priority "unbroken"';
        const nb = await service.create('Special Chars', description, '🏷️');
        expect(nb.description).toBe(description);

        const stored = await store.getNote(nb.id);
        expect(stored?.rawContent).toContain(`description: ${JSON.stringify(description)}`);
        expect(stored?.rawContent).toContain(`icon: ${JSON.stringify('🏷️')}`);

        // Round-trip: quoted frontmatter reads back identically via getById/getAll.
        expect((await service.getById(nb.id))?.description).toBe(description);
        expect((await service.getAll()).find((n) => n.id === nb.id)?.description).toBe(description);

        // And the same survives an update with other YAML-special characters.
        const updated = await service.update(nb.id, { description: 'Updated: yes #note' });
        expect(updated.description).toBe('Updated: yes #note');
        expect((await store.getNote(nb.id))?.rawContent).toContain('description: "Updated: yes #note"');
    });

    it('redirects reserved default notebook slugs to -user and disambiguates subsequent collisions (WW-172)', async () => {
        const journalNb = await service.create('Journal');
        expect(journalNb.slug).toBe('journal-user');
        const secondJournalNb = await service.create('Journal');
        expect(secondJournalNb.slug).toBe('journal-user-2');
        const playgroundNb = await service.create('playground');
        expect(playgroundNb.slug).toBe('playground-user');
        const customNb = await service.create('custom');
        expect(customNb.slug).toBe('custom-user');
    });

    it('preserves canonical display name and default origin for built-in landing notes even if stored title was lowercased (WW-170, WW-176)', async () => {
        await saved({
            id: 'notebook/journal',
            notebookId: 'notebook/journal',
            title: 'journal',
            rawContent: '# journal\n',
            public: true,
        });
        const fromGetById = await service.getById('journal');
        expect(fromGetById?.name).toBe('Journal');
        expect(fromGetById?.origin).toBe('default');

        const all = await service.getAllNotebooks();
        const journal = all.find((n) => n.slug === 'journal');
        expect(journal?.name).toBe('Journal');
        expect(journal?.origin).toBe('default');
    });

    it('renames and redescribes through the landing note', async () => {
        const nb = await service.create('Old Name', 'old', '📓');
        const updated = await service.update(nb.id, { name: 'New Name', description: 'new', icon: '⭐' });
        expect(updated.name).toBe('New Name');

        const reread = await service.getById(nb.id);
        expect(reread?.description).toBe('new');
        expect(reread?.icon).toBe('⭐');

        const stored = await store.getNote(nb.id);
        expect(stored?.title).toBe('New Name');
        expect(stored?.rawContent).toContain('description: "new"');
    });

    it('deleting a notebook returns its notes to the journal', async () => {
        const nb = await service.create('Season 2026');
        await saved({ id: 'w-1', notebookId: nb.id, title: 'Fran' });
        await service.delete(nb.id);

        expect(await store.getNote(nb.id)).toBeUndefined();
        expect(await service.getAll()).toEqual([]);
        const member = await store.getNote('w-1');
        expect(member?.notebookId).toBeUndefined();
        expect(member?.title).toBe('Fran');
    });

    it('moveNote retargets membership and refuses feed-delivered notebooks', async () => {
        const nb = await service.create('Trav');
        await saved({ id: 'w-2', title: 'Row 5k' });
        await service.moveNote('w-2', nb.id);
        expect((await store.getNote('w-2'))?.notebookId).toBe(nb.id);

        const feeds = service.getFeedNotebooks();
        expect(feeds.length).toBeGreaterThan(0);
        await expect(service.moveNote('w-2', feeds[0]!.notebookId)).rejects.toThrow(/read-only/);

        await service.moveNote('w-2', null);
        expect((await store.getNote('w-2'))?.notebookId).toBeUndefined();
    });

    it('getAll includes user notebooks that have notes even if the landing note was lost', async () => {
        await saved({ id: 'w-orphan', title: 'Orphan Note', notebookId: 'notebook/orphan-gym' });
        await store.storage.readwrite('notebook_links').put({
            id: 'notebook/orphan-gym::note::w-orphan',
            notebookId: 'notebook/orphan-gym',
            targetKind: 'note',
            targetId: 'w-orphan',
            noteId: 'w-orphan',
            createdAt: 1,
        });
        const all = await service.getAll();
        expect(all.some(nb => nb.slug === 'orphan-gym')).toBe(true);
        const allNotebooks = await service.getAllNotebooks();
        expect(allNotebooks.some(nb => nb.slug === 'orphan-gym' && nb.origin === 'user')).toBe(true);
    });

    it('WW-176: allows editing built-in journal while keeping delete disabled and other built-ins non-editable', async () => {
        await service.ensureNotebooks();

        // Non-editable built-ins reject both update and delete
        for (const slug of ['playground', 'defaults', 'custom', 'guides']) {
            await expect(service.update(`notebook/${slug}`, { name: 'Hijacked' }))
                .rejects.toThrow(/fixed system name|cannot be renamed/i);
            await expect(service.delete(`notebook/${slug}`))
                .rejects.toThrow(/always present/);
        }
        expect(await store.getNote(CUSTOM_NOTEBOOK_ID)).toBeUndefined();
        for (const slug of ['playground', 'defaults', 'guides']) {
            expect(await store.getNote(`notebook/${slug}`)).toBeUndefined();
        }

        // Built-in journal rejects delete strictly
        await expect(service.delete('notebook/journal')).rejects.toThrow(/always present/);

        // Built-in journal allows editing title, description, icon, and README (upserting at PK notebook/journal)
        const updated = await service.update('notebook/journal', {
            name: 'Training Log',
            description: 'Daily sessions and reflections',
            icon: '🔥',
            readme: '## Plan\nMove every day.',
        });
        expect(updated).toMatchObject({
            id: 'notebook/journal',
            slug: 'journal',
            notebookId: 'notebook/journal',
            name: 'Training Log',
            description: 'Daily sessions and reflections',
            icon: '🔥',
            origin: 'default',
        });

        const stored = await store.getNote('notebook/journal');
        expect(stored?.id).toBe('notebook/journal');
        expect(stored?.notebookId).toBe('notebook/journal');
        expect(stored?.seedOrigin).toBe('user');
        expect(stored?.title).toBe('Training Log');
        expect(readLandingBody(stored!)).toBe('## Plan\nMove every day.');

        // getAllNotebooks & getNotebookBySlug surface the edited journal with origin: 'default'
        const allNotebooks = await service.getAllNotebooks();
        expect(allNotebooks.find((n) => n.slug === 'journal')).toMatchObject({
            name: 'Training Log',
            description: 'Daily sessions and reflections',
            icon: '🔥',
            origin: 'default',
        });

        // Preserves public flag and README on metadata-only update, and heals bare lowercase 'journal' -> 'Journal'
        await store.saveNote({ ...stored!, public: true });
        const healed = await service.update('notebook/journal', { name: 'journal', description: '', icon: '📓' });
        expect(healed).toMatchObject({ name: 'Journal', description: '', icon: '📓', origin: 'default' });
        const afterHeal = await store.getNote('notebook/journal');
        expect(afterHeal?.public).toBe(true);
        expect(afterHeal?.title).toBe('Journal');
        expect(readLandingBody(afterHeal!)).toBe('## Plan\nMove every day.');

        // Delete remains rejected even after landing note is persisted
        await expect(service.delete('notebook/journal')).rejects.toThrow(/always present/);
    });

    it('persists sequential metadata edit then README edit on built-in notebook/journal without stale-revision errors', async () => {
        const metaUpdated = await service.update('notebook/journal', {
            name: 'Training Log 2099',
            description: 'Daily training notes',
            icon: 'J',
        });
        expect(metaUpdated).toMatchObject({
            id: 'notebook/journal',
            slug: 'journal',
            name: 'Training Log 2099',
            description: 'Daily training notes',
            origin: 'default',
        });
        const afterMeta = await store.getNote('notebook/journal');
        expect(afterMeta?.sourceRevision).toBe(1);

        const readmeUpdated = await service.update('notebook/journal', {
            readme: 'Warm up before every session',
        });
        expect(readmeUpdated).toMatchObject({
            id: 'notebook/journal',
            slug: 'journal',
            name: 'Training Log 2099',
            description: 'Daily training notes',
            origin: 'default',
        });
        const afterReadme = await store.getNote('notebook/journal');
        expect(afterReadme?.sourceRevision).toBe(2);
        expect(readLandingBody(afterReadme!)).toBe('Warm up before every session');
    });

    it('ensureNotebooks never resurrects the custom landing and keeps other notebooks (WW-281)', async () => {
        const survivor = await service.create('Trip 2026');
        await service.ensureNotebooks();
        expect(await store.getNote(CUSTOM_NOTEBOOK_ID)).toBeUndefined();
        expect(await service.probeNotebook('custom')).toBeNull();

        await service.ensureNotebooks();

        expect(await store.getNote(CUSTOM_NOTEBOOK_ID)).toBeUndefined();
        expect(await service.probeNotebook('custom')).toBeNull();
        expect((await service.getAll()).map((n) => n.id)).toEqual(['notebook/trip-2026']);
        expect(await store.getNote(survivor.id)).toBeDefined();
    });

    it('supports many-to-many promoteNote across multiple user notebooks without forcing journal membership', async () => {
        const nbA = await service.create('Open Prep');
        const nbB = await service.create('Garage Gym');
        await saved({ id: 'w-multi', title: 'Murph' });

        const promoted = await service.promoteNote('w-multi', [nbA.id, nbB.id]);
        expect(promoted.notebookIds).toEqual([nbA.notebookId, nbB.notebookId]);
        expect((await service.listNotes(nbA.id)).map((n) => n.id)).toEqual(['w-multi']);
        expect((await service.listNotes(nbB.id)).map((n) => n.id)).toEqual(['w-multi']);
    });

    it('cloneNote copies content into a user notebook, editable, with source lineage', async () => {
        // A feed-delivered original: read-only where it lives.
        const rawContent = '# Fran\n\n```time\n21-15-9 Thrusters\n```\n';
        await store.saveNoteSource({
            noteId: 'fran',
            rawContent,
            blocks: reconcileNoteBlocks(rawContent, { sourceRevision: 1 }),
            expectedSourceRevision: 0,
            metadata: { title: 'Fran', type: 'note', sourceId: 'notebook:crossfit-girls/fran' },
        });
        const original = await store.getNote('fran');
        await store.saveNote({
            ...original,
            catalog: 'crossfit-girls',
            seedOrigin: 'seed',
            seedChunkId: 'notebook.crossfit-girls',
            feedOrigin: 'feed',
            feedSourceId: 'seed-crossfit',
        } as Note);
        const nb = await service.create('My Benchmarks');
        const clone = await service.cloneNote('fran', nb.id, 'Fran (scaled)');

        expect(clone.id).not.toBe('fran');
        expect(clone.notebookId).toBe(nb.id);
        expect(clone.sourceId).toBe('fran');
        expect(clone.seedOrigin).toBe('user');
        expect(clone.feedOrigin).toBeUndefined();
        expect(clone.rawContent).toContain('21-15-9');

        const members = await service.listNotes(nb.id);
        expect(members.map((n) => n.id)).toEqual([clone.id]);
    });

    it('getAll excludes cached/pinned/indexed/seed/feed notes and feed notebook slugs', async () => {
        const feedNb = service.getFeedNotebooks()[0]!;
        await saved({
            id: 'cached-remote-1',
            title: 'Cached Remote',
            notebookId: 'notebook/some-remote-prog',
            retention: 'cached',
        });
        await saved({
            id: 'pinned-feed-1',
            title: 'Pinned Feed',
            notebookId: 'notebook/pinned-external',
            retention: 'session-pinned',
            seedOrigin: 'seed',
            feedOrigin: 'feed',
            feedSourceId: 'seed-crossfit',
        });
        await saved({
            id: 'indexed-1',
            title: 'Indexed Feed',
            notebookId: 'notebook/indexed-external',
            retention: 'indexed',
        });
        await saved({
            id: 'seed-1',
            title: 'Seed Note',
            notebookId: 'notebook/seed-external',
            seedOrigin: 'seed',
        });
        await saved({
            id: 'feed-slug-leak',
            title: 'Same Slug As Feed Notebook',
            notebookId: feedNb.notebookId,
        });
        await service.create('User Custom Log');

        const all = await service.getAll();
        expect(all.map((n) => n.id)).toEqual(['notebook/user-custom-log']);
    });

    it('WW-020 / WW-107 / WW-115: stamps user landing seedOrigin, mints starter deterministically once, and never resurrects after delete or move', async () => {
        const nb = await service.create('Published Shelf', 'User notebook', '📚');
        const landing = await store.getNote(nb.id);
        expect(landing?.seedOrigin).toBe('user');
        expect(landing?.notebookId).toBe(nb.id);

        await service.ensureNotebooks();
        const firstStarters = await service.listNotes('notebook/journal');
        const firstStarter = firstStarters.find((n) => n.title === 'My Workout');
        expect(firstStarter).toBeDefined();
        const starterId = firstStarter!.id;

        // Moving starter out of Journal + running ensureNotebooks() again must not re-mint.
        await service.moveNote(starterId, nb.id);
        await service.ensureNotebooks();
        expect((await service.listNotes('notebook/journal')).filter((n) => n.title === 'My Workout')).toEqual([]);

        // Deleting starter completely + running ensureNotebooks() again must not resurrect it.
        await store.deleteNote(starterId);
        await service.ensureNotebooks();
        expect((await service.listNotes('notebook/journal')).filter((n) => n.title === 'My Workout')).toEqual([]);
        expect(await store.getNote(starterId)).toBeUndefined();
    });

    it('WW-111: moveNote removes note cleanly from source notebook (including notebook: tags) with 0 duplicates after ensureNotebooks', async () => {
        const nbA = await service.create('Source Alpha');
        const nbB = await service.create('Target Beta');
        await saved({
            id: 'move-target-1',
            title: 'Threshold Run',
            rawContent: '# Threshold Run\n\n```time\n20:00 Run\n```\n',
            notebookId: nbA.id,
            notebookIds: [nbA.notebookId],
            tags: [`notebook:${nbA.slug}`, 'running'],
            seedOrigin: 'user',
        });

        await service.moveNote('move-target-1', nbB.id);
        await service.ensureNotebooks();

        expect(await service.listNotes(nbA.id)).toEqual([]);
        const targetNotes = await service.listNotes(nbB.id);
        expect(targetNotes.map((n) => n.id)).toEqual(['move-target-1']);

        const moved = await store.getNote('move-target-1');
        expect(moved?.notebookId).toBe(nbB.id);
        expect(moved?.notebookIds).toEqual([nbB.notebookId]);
        expect(moved?.tags).toEqual(['running']);

        // Total copies of the moved note across the entire store must remain 1.
        const allNotes = await store.getAllNotes();
        expect(allNotes.filter((n) => n.title === 'Threshold Run')).toHaveLength(1);
    });
});
