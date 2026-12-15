import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import {
  MemoryFeedTree,
  createNotebookAndPromoteNote,
  createUserNotebookLanding,
  getNoteNotebooks,
  getNotePublicationSummary,
  isPublishableNotebookLanding,
  promoteNoteToNotebooks,
  publishFeedFromStorage,
  reconcileNoteBlocks,
  removeNoteFromNotebook,
  setNoteNotebooks,
  setNotebookPublic,
  setSessionPublic,
  type Note,
  type Session,
} from '../src/index';
import { IndexedDBStorage } from '@bitcobblers/wod-wiki-storage/idb';
import { SqlStorage, libsqlDatabase } from '@bitcobblers/wod-wiki-storage/sql';
import { createClient } from '@libsql/client';
import { wodNotebookListTool, wodNotebookSaveTool } from '../src/agent/tools/notebookTools';

function createRealSqlStorage(): SqlStorage {
  return new SqlStorage(libsqlDatabase(createClient({ url: ':memory:' })));
}

describe('Candidate 02 — Many-to-many Notebook Membership & Private Journal', () => {
  it('promotes a Journal or Playground Note and attached Sessions to multiple user Notebooks while keeping it permanently in private notebook/journal', async () => {
    const storage = createRealSqlStorage();
    const raw = '# Heavy Fran\n\n```time\n21-15-9\n  Thrusters 95lb\n  Pull-ups\n```\n';
    const blocks = reconcileNoteBlocks(raw, { sourceRevision: 1 });
    const wod = Object.values(blocks)[0]!;

    const note: Note = {
      id: '01950000-0000-7000-8000-000000000101',
      title: 'Heavy Fran',
      rawContent: raw,
      sourceRevision: 1,
      blocks,
      date: Date.parse('2026-11-10T12:00:00Z'),
      createdAt: 1000,
      type: 'journal',
      notebookIds: ['notebook/journal'],
      seedOrigin: 'user',
    };
    await storage.transaction(['notes', 'block_revisions'], 'readwrite', async (tx) => {
      await tx.readwrite('notes').put(note);
      await tx.readwrite('block_revisions').put({
        noteId: note.id,
        blockId: wod.id,
        version: 1,
        kind: 'wod',
        rawContent: raw.slice(wod.from, wod.to),
        savedAt: 1000,
        dialect: 'time',
      });
    });
    const s1: Session = {
      id: 'sess-1',
      noteId: note.id,
      blockId: wod.id,
      blockVersion: 1,
      blockContentId: 'cid-fran',
      origin: 'journal',
      status: 'completed',
      startTime: 2000,
      endTime: 2300,
      duration: 300_000,
      completed: true,
      createdAt: 2300,
    };
    const s2: Session = {
      ...s1,
      id: 'sess-2',
      startTime: 5000,
      endTime: 5250,
      duration: 250_000,
      createdAt: 5250,
    };
    await storage.readwrite('sessions').putMany([s1, s2]);

    // Promote to TWO user notebooks at once, attaching only sess-2
    const result = await promoteNoteToNotebooks(storage, {
      noteId: note.id,
      notebookIds: ['notebook/open-prep', 'notebook/club-benchmarks'],
      sessionIds: [s2.id],
    });

    expect(result.notebookIds).toEqual([
      'notebook/journal',
      'notebook/open-prep',
      'notebook/club-benchmarks',
    ]);

    const currentMemberships = await getNoteNotebooks(storage, note.id);
    expect(currentMemberships).toEqual([
      'notebook/journal',
      'notebook/open-prep',
      'notebook/club-benchmarks',
    ]);

    // Removing from one user notebook preserves the other AND keeps notebook/journal if previously attached
    await removeNoteFromNotebook(storage, note.id, 'notebook/open-prep');
    expect(await getNoteNotebooks(storage, note.id)).toEqual([
      'notebook/journal',
      'notebook/club-benchmarks',
    ]);

    // ADR 0009 + Annotation 2: detaching remaining Notebooks cleanly leaves an unfiled/orphaned Note (`[]`)
    await removeNoteFromNotebook(storage, note.id, 'notebook/club-benchmarks');
    await removeNoteFromNotebook(storage, note.id, 'notebook/journal');
    expect(await getNoteNotebooks(storage, note.id)).toEqual([]);

    await storage.close();
  });

  it('allows notebook/journal, notebook/custom, and notebook/playground to toggle public while preserving canonical built-in display names and healing lowercase titles (WW-128, WW-170, WW-176)', async () => {
    const storage = createRealSqlStorage();

    const pubJournal = await setNotebookPublic(storage, 'notebook/journal', true);
    expect(pubJournal.public).toBe(true);
    expect(pubJournal.title).toBe('Journal');
    expect(pubJournal.rawContent).toContain('# Journal');
    const pubCustom = await setNotebookPublic(storage, 'notebook/custom', true);
    expect(pubCustom.public).toBe(true);
    expect(pubCustom.title).toBe('Custom');
    const pubPlayground = await setNotebookPublic(storage, 'notebook/playground', true);
    expect(pubPlayground.public).toBe(true);
    expect(pubPlayground.title).toBe('Playground');

    // WW-176 recovery: a previously corrupted lowercase built-in landing note heals on toggle
    await storage.readwrite('notes').put({
      ...pubJournal,
      title: 'journal',
      rawContent: '# journal\n',
      sourceRevision: pubJournal.sourceRevision + 1,
    });
    const healedJournal = await setNotebookPublic(storage, 'notebook/journal', false);
    expect(healedJournal.public).toBe(false);
    expect(healedJournal.title).toBe('Journal');
    expect(healedJournal.rawContent).toContain('# Journal');

    await expect(setNotebookPublic(storage, 'notebook/defaults', true)).rejects.toThrow(/cannot be published|read-only|private/i);
    await expect(setNotebookPublic(storage, 'notebook/guides', true)).rejects.toThrow(/cannot be published|read-only|private/i);
    await expect(setNotebookPublic(storage, 'notebook/efforts', true)).rejects.toThrow(/cannot be published|read-only|private/i);
    await expect(setNotebookPublic(storage, 'notebook/equipment', true)).rejects.toThrow(/cannot be published|read-only|private/i);
    await expect(setNotebookPublic(storage, 'notebook/dashboards', true)).rejects.toThrow(/cannot be published|read-only|private/i);

    await storage.close();
  });

  it('publishes a Note promoted into two public user Notebooks into both chunks along with attached public Sessions', async () => {
    const storage = createRealSqlStorage();
    const raw = '# Grace\n\n```time\n30 Clean and Jerks 135lb\n```\n';
    const blocks = reconcileNoteBlocks(raw, { sourceRevision: 1 });
    const wod = Object.values(blocks)[0]!;

    const note: Note = {
      id: '01950000-0000-7000-8000-000000000102',
      title: 'Grace',
      rawContent: raw,
      sourceRevision: 1,
      blocks,
      date: Date.parse('2026-11-10T12:00:00Z'),
      createdAt: 1000,
      type: 'playground',
      sourceId: 'playground',
      seedOrigin: 'user',
    };
    await storage.transaction(['notes', 'block_revisions'], 'readwrite', async (tx) => {
      await tx.readwrite('notes').put(note);
      await tx.readwrite('block_revisions').put({
        noteId: note.id,
        blockId: wod.id,
        version: 1,
        kind: 'wod',
        rawContent: raw.slice(wod.from, wod.to),
        savedAt: 1000,
        dialect: 'time',
      });
    });
    const sessShared: Session = {
      id: 'sess-grace-shared',
      noteId: note.id,
      blockId: wod.id,
      blockVersion: 1,
      origin: 'playground',
      status: 'completed',
      startTime: 1000,
      endTime: 1120,
      duration: 120_000,
      completed: true,
      createdAt: 1120,
    };
    const sessPrivate: Session = {
      ...sessShared,
      id: 'sess-grace-private',
      createdAt: 1500,
    };
    await storage.readwrite('sessions').putMany([sessShared, sessPrivate]);

    await promoteNoteToNotebooks(storage, {
      noteId: note.id,
      notebookIds: ['notebook/barbell-club', 'notebook/pr-log'],
      sessionIds: [sessShared.id],
      shareSessionsPublicly: true,
    });

    // Both user notebooks still Private -> Effective visibility is Private
    expect((await getNotePublicationSummary(storage, note.id)).visibility).toBe('Private');

    // Make barbell-club and pr-log public
    await setNotebookPublic(storage, 'notebook/barbell-club', true);
    await setNotebookPublic(storage, 'notebook/pr-log', true);

    const summary = await getNotePublicationSummary(storage, note.id);
    expect(summary.visibility).toBe('Published Note + Data');
    expect(summary.publicSessions).toBe(1);

    // Also confirm explicit setSessionPublic keeps Private session unshared
    await setSessionPublic(storage, sessPrivate.id, false);

    const tree = new MemoryFeedTree();
    const report = await publishFeedFromStorage(storage, tree, {
      layout: 'feed',
      name: 'Multi-Notebook Feed',
    });

    expect(report.notebooks.sort()).toEqual(['barbell-club', 'pr-log']);
    expect(report.totalNotes).toBe(2);
    expect(report.totalPublicSessions).toBe(2);

    await storage.close();
  });

  it('WW-111: setNoteNotebooks moves a Note from source notebook A to target notebook B, stripping stale links and notebook: tags with 0 duplicates', async () => {
    const storage = createRealSqlStorage();
    const raw = '# Starter Workout\n\n```time\n10 Push-ups\n```\n';
    const blocks = reconcileNoteBlocks(raw, { sourceRevision: 1 });
    const note: Note = {
      id: '01950000-0000-7000-8000-000000000199',
      title: 'Starter Workout',
      rawContent: raw,
      sourceRevision: 1,
      blocks,
      createdAt: 1000,
      type: 'note',
      notebookId: 'notebook/source-a',
      notebookIds: ['notebook/source-a'],
      tags: ['notebook:source-a', 'strength'],
      seedOrigin: 'user',
    };
    await storage.readwrite('notes').put(note);
    await promoteNoteToNotebooks(storage, {
      noteId: note.id,
      notebookIds: ['notebook/source-a'],
    });

    const moved = await setNoteNotebooks(storage, {
      noteId: note.id,
      notebookIds: ['notebook/target-b'],
    });
    expect(moved).toEqual(['notebook/target-b']);
    expect(await getNoteNotebooks(storage, note.id)).toEqual(['notebook/target-b']);

    const stored = await storage.readonly('notes').get(note.id);
    expect(stored?.notebookId).toBe('notebook/target-b');
    expect(stored?.notebookIds).toEqual(['notebook/target-b']);
    expect(stored?.tags).toEqual(['strength']);

    const sourceLinks = await storage.readonly('notebook_links').getAllFromIndex('by-notebook', 'notebook/source-a');
    expect(sourceLinks.filter((l) => l.noteId === note.id)).toEqual([]);

    const allNotes = await storage.readonly('notes').getAll();
    expect(allNotes.filter((n) => n.title === 'Starter Workout')).toHaveLength(1);

    await storage.close();
  });

  it('WW-169 & WW-176: wodNotebookListTool includes subscribed feed notebooks and wodNotebookSaveTool explains fixed built-in names', async () => {
    const storage = createRealSqlStorage();

    await storage.readwrite('notes').put({
      id: '01950000-0000-7000-8000-000000000201',
      title: 'Hyrox Paris WOD',
      rawContent: '# Hyrox Paris WOD\n',
      sourceRevision: 1,
      blocks: {},
      createdAt: 1000,
      type: 'note',
      tags: [],
      seedOrigin: 'seed',
      feedOrigin: 'feed',
      feedSourceId: 'hyrox-feed',
      notebookId: 'notebook/hyrox-races',
      notebookIds: ['notebook/hyrox-races'],
    });

    const listed = await wodNotebookListTool.execute(
      {},
      {
        storage,
        feedLifecycle: {
          listNotebooks: async () => [
            {
              notebookId: 'notebook/swimming-results',
              slug: 'swimming-results',
              name: 'Swimming Results',
              origin: 'feed',
              writable: false,
              public: false,
              noteCount: 12,
              subscribed: true,
            },
            {
              notebookId: 'notebook/unsubscribed-feed',
              slug: 'unsubscribed-feed',
              name: 'Unsubscribed Feed',
              origin: 'feed',
              writable: false,
              public: false,
              noteCount: 4,
              subscribed: false,
            },
          ],
        },
      },
    );
    const slugs = (listed as { notebooks: Array<{ slug: string }> }).notebooks.map((n) => n.slug);
    expect(slugs).toContain('hyrox-races');
    expect(slugs).toContain('swimming-results');
    expect(slugs).not.toContain('unsubscribed-feed');

    const updatedJournal = await wodNotebookSaveTool.execute(
      { action: 'update', notebookId: 'notebook/journal', name: 'Training Log' },
      { storage },
    );
    expect(updatedJournal).toMatchObject({
      action: 'update',
      notebookId: 'notebook/journal',
      slug: 'journal',
      name: 'Training Log',
    });

    await expect(
      wodNotebookSaveTool.execute(
        { action: 'update', notebookId: 'notebook/playground', name: 'Scratch' },
        { storage },
      ),
    ).rejects.toThrow(/fixed system name.*action="create".*action="promote"/);

    await storage.close();
  });

  describe('WW-272 — Atomic createNotebookAndPromoteNote & real IndexedDB persistence', () => {
    it('atomically creates a canonical publishable landing and promotes the note + session in one transaction', async () => {
      const storage = createRealSqlStorage();
      const raw = '# Kettlebell Strength\n\n```time\n5x5 Kettlebell Press\n```\n';
      const blocks = reconcileNoteBlocks(raw, { sourceRevision: 1 });
      const wod = Object.values(blocks)[0]!;
      const note: Note = {
        id: '01a27743-0000-7000-8000-000000000272',
        title: 'Kettlebell Strength',
        rawContent: raw,
        sourceRevision: 1,
        blocks,
        createdAt: 1000,
        type: 'note',
        notebookId: 'notebook/qa-kettlebell-cycle',
        notebookIds: ['notebook/qa-kettlebell-cycle'],
        seedOrigin: 'user',
      };
      const sess: Session = {
        id: 'sess-kb-272',
        noteId: note.id,
        blockId: wod.id,
        blockVersion: 1,
        origin: 'journal',
        status: 'completed',
        startTime: 2000,
        endTime: 2600,
        duration: 600_000,
        completed: true,
        createdAt: 2600,
      };
      await storage.transaction(['notes', 'block_revisions', 'sessions'], 'readwrite', async (tx) => {
        await tx.readwrite('notes').put(note);
        await tx.readwrite('block_revisions').put({
          noteId: note.id,
          blockId: wod.id,
          version: 1,
          kind: 'wod',
          rawContent: raw.slice(wod.from, wod.to),
          savedAt: 1000,
          dialect: 'time',
        });
        await tx.readwrite('sessions').put(sess);
      });

      const res = await createNotebookAndPromoteNote(storage, {
        noteId: note.id,
        notebookName: 'Cycle Archive',
        sessionIds: [sess.id],
      });

      expect(res.notebookId).toBe('notebook/cycle-archive');
      expect(res.slug).toBe('cycle-archive');
      expect(res.title).toBe('Cycle Archive');
      expect(res.landing).toMatchObject({
        id: 'notebook/cycle-archive',
        notebookId: 'notebook/cycle-archive',
        type: 'note',
        title: 'Cycle Archive',
        seedOrigin: 'user',
      });
      expect(res.landing.rawContent).toContain('---');
      expect(res.landing.rawContent).toContain('# Cycle Archive');
      expect(isPublishableNotebookLanding(res.landing)).toBe(true);
      expect(res.notebookIds).toEqual(['notebook/qa-kettlebell-cycle', 'notebook/cycle-archive']);
      expect(res.promotedSessionIds).toEqual([sess.id]);

      const storedLanding = await storage.readonly('notes').get('notebook/cycle-archive');
      expect(storedLanding?.type).toBe('note');
      expect(storedLanding?.seedOrigin).toBe('user');
      expect(await getNoteNotebooks(storage, note.id)).toEqual([
        'notebook/qa-kettlebell-cycle',
        'notebook/cycle-archive',
      ]);

      await storage.close();
    });

    it('rolls back atomically with zero orphan notebook landings when note is missing or read-only', async () => {
      const storage = createRealSqlStorage();
      await storage.readwrite('notes').put({
        id: 'feed-note-readonly',
        title: 'Upstream Read-Only WOD',
        rawContent: '# Upstream\n',
        sourceRevision: 1,
        blocks: {},
        createdAt: 1000,
        type: 'note',
        seedOrigin: 'seed',
        feedOrigin: 'feed',
        feedSourceId: 'test-peer-feed',
      });

      await expect(
        createNotebookAndPromoteNote(storage, {
          noteId: 'does-not-exist',
          notebookName: 'Should Roll Back',
        }),
      ).rejects.toThrow(/Note not found/);
      expect(await storage.readonly('notes').get('notebook/should-roll-back')).toBeUndefined();

      await expect(
        createNotebookAndPromoteNote(storage, {
          noteId: 'feed-note-readonly',
          notebookName: 'Feed Roll Back',
        }),
      ).rejects.toThrow(/Read-only Feed Note/);
      expect(await storage.readonly('notes').get('notebook/feed-roll-back')).toBeUndefined();

      await expect(
        createNotebookAndPromoteNote(storage, {
          noteId: 'feed-note-readonly',
          notebookName: '   ',
        }),
      ).rejects.toThrow(/Notebook name/i);

      await storage.close();
    });

    it('disambiguates colliding notebook slugs against existing user, feed, and reserved landings inside the transaction', async () => {
      const storage = createRealSqlStorage();
      await storage.readwrite('notes').putMany([
        {
          id: 'note-collision-1',
          title: 'Collision Note',
          rawContent: '# Collision Note\n',
          sourceRevision: 1,
          blocks: {},
          createdAt: 1000,
          type: 'note',
          seedOrigin: 'user',
        },
        {
          id: 'notebook/kettlebell-club',
          title: 'Kettlebell Club (Feed)',
          rawContent: '# Kettlebell Club\n',
          sourceRevision: 1,
          blocks: {},
          createdAt: 1000,
          type: 'note',
          notebookId: 'notebook/kettlebell-club',
          seedOrigin: 'seed',
          feedOrigin: 'feed',
          feedSourceId: 'test-peer-feed',
        },
        {
          id: 'notebook/garage-crew',
          title: 'Garage Crew',
          rawContent: '# Garage Crew\n',
          sourceRevision: 1,
          blocks: {},
          createdAt: 1000,
          type: 'note',
          notebookId: 'notebook/garage-crew',
          seedOrigin: 'user',
        },
      ]);

      const feedCollision = await createNotebookAndPromoteNote(storage, {
        noteId: 'note-collision-1',
        notebookName: 'Kettlebell Club',
      });
      expect(feedCollision.notebookId).toBe('notebook/kettlebell-club-2');
      expect(isPublishableNotebookLanding(feedCollision.landing)).toBe(true);

      const userCollision = await createNotebookAndPromoteNote(storage, {
        noteId: 'note-collision-1',
        notebookName: 'Garage Crew',
      });
      expect(userCollision.notebookId).toBe('notebook/garage-crew-2');
      expect(isPublishableNotebookLanding(userCollision.landing)).toBe(true);

      // Direct createUserNotebookLanding also creates canonical publishable landings and disambiguates
      const created = await createUserNotebookLanding(storage, 'Garage Crew');
      expect(created).toBe('notebook/garage-crew-3');
      const createdLanding = await storage.readonly('notes').get(created);
      expect(createdLanding?.type).toBe('note');
      expect(createdLanding?.rawContent).toContain('---');

      await storage.close();
    });

    it('persists newly created notebook landing, notes.notebookIds, and notebook_links across real IndexedDBStorage close + reopen', async () => {
      const prevIdb = globalThis.indexedDB;
      globalThis.indexedDB = new IDBFactory();
      const dbName = `ww-272-membership-idb-${Date.now()}`;
      try {
        const storage1 = new IndexedDBStorage({ dbName });
        const raw = '# KB Cycle Day 1\n\n```time\n100 Kettlebell Swings\n```\n';
        const blocks = reconcileNoteBlocks(raw, { sourceRevision: 1 });
        const wod = Object.values(blocks)[0]!;
        const noteId = '01a27743-1111-7000-8000-000000000001';

        await storage1.transaction(['notes', 'block_revisions', 'notebook_links'], 'readwrite', async (tx) => {
          await tx.readwrite('notes').put({
            id: 'notebook/qa-kettlebell-cycle',
            title: 'QA Kettlebell Cycle',
            rawContent: '---\ndescription: ""\nicon: "📓"\n---\n\n# QA Kettlebell Cycle\n',
            sourceRevision: 1,
            blocks: {},
            createdAt: 1000,
            type: 'note',
            notebookId: 'notebook/qa-kettlebell-cycle',
            seedOrigin: 'user',
          });
          await tx.readwrite('notes').put({
            id: noteId,
            title: 'KB Cycle Day 1',
            rawContent: raw,
            sourceRevision: 1,
            blocks,
            createdAt: 1000,
            type: 'note',
            notebookId: 'notebook/qa-kettlebell-cycle',
            notebookIds: ['notebook/qa-kettlebell-cycle'],
            seedOrigin: 'user',
          });
          await tx.readwrite('block_revisions').put({
            noteId,
            blockId: wod.id,
            version: 1,
            kind: 'wod',
            rawContent: raw.slice(wod.from, wod.to),
            savedAt: 1000,
            dialect: 'time',
          });
          await tx.readwrite('notebook_links').put({
            id: `notebook/qa-kettlebell-cycle:note:${noteId}`,
            notebookId: 'notebook/qa-kettlebell-cycle',
            targetKind: 'note',
            targetId: noteId,
            noteId,
            createdAt: 1000,
          });
        });

        const res = await createNotebookAndPromoteNote(storage1, {
          noteId,
          notebookName: 'Cycle Archive',
        });
        expect(res.notebookId).toBe('notebook/cycle-archive');
        await storage1.close();

        // Simulate cold reload: reopen fresh IndexedDBStorage against the same IDB database
        const storage2 = new IndexedDBStorage({ dbName });
        const persistedLanding = await storage2.readonly('notes').get('notebook/cycle-archive');
        expect(persistedLanding).toBeDefined();
        expect(isPublishableNotebookLanding(persistedLanding!)).toBe(true);
        expect(persistedLanding?.title).toBe('Cycle Archive');
        expect(persistedLanding?.type).toBe('note');

        const persistedNote = await storage2.readonly('notes').get(noteId);
        expect(persistedNote?.notebookIds).toEqual([
          'notebook/qa-kettlebell-cycle',
          'notebook/cycle-archive',
        ]);

        const persistedLinks = await storage2.readonly('notebook_links').getAllFromIndex('by-note', noteId);
        const linkedNotebooks = persistedLinks
          .filter((l) => l.targetKind === 'note' && l.targetId === noteId)
          .map((l) => l.notebookId)
          .sort();
        expect(linkedNotebooks).toEqual([
          'notebook/cycle-archive',
          'notebook/qa-kettlebell-cycle',
        ]);
        expect(await getNoteNotebooks(storage2, noteId)).toEqual([
          'notebook/qa-kettlebell-cycle',
          'notebook/cycle-archive',
        ]);

        await storage2.close();
      } finally {
        globalThis.indexedDB = prevIdb;
      }
    });
  });
});
