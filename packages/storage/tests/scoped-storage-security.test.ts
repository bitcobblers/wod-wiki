import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PRINCIPAL_ID,
  toScopedNotebookId,
  type AccessGrant,
  type ActorContext,
  type Page,
  type Tag,
} from '@bitcobblers/wod-wiki-core';
import {
  buildTestNote,
  buildTestScheduleItem,
  buildTestSession,
} from '@bitcobblers/wod-wiki-core/testing';
import { createClient } from '@libsql/client';
import {
  GrantBasedAccessPolicy,
  InMemoryStorage,
  ScopedStorage,
  SingleUserAccessPolicy,
} from '../src';
import { SqlStorage, libsqlDatabase } from '../src/sql';

describe('Multi-user schema V37 & ScopedStorage security isolation (ADR 0015)', () => {
  it('allows two users to create same-day Pages, same Tag labels, and scoped Notebooks without unique collisions', async () => {
    const raw = new InMemoryStorage();
    const policy = new GrantBasedAccessPolicy(raw);
    const userA = new ScopedStorage(raw, { actorId: 'user-a' }, policy);
    const userB = new ScopedStorage(raw, { actorId: 'user-b' }, policy);

    const pageA: Page = { id: 'page-a-1', date: '2026-12-20', slug: '2026-12-20', createdAt: 1000 };
    const pageB: Page = { id: 'page-b-1', date: '2026-12-20', slug: '2026-12-20', createdAt: 1000 };
    await userA.readwrite('page').put(pageA);
    await userB.readwrite('page').put(pageB);

    const tagA: Tag = { id: 'tag-a-1', label: 'strength', createdAt: 1000 };
    const tagB: Tag = { id: 'tag-b-1', label: 'strength', createdAt: 1000 };
    await userA.readwrite('tags').put(tagA);
    await userB.readwrite('tags').put(tagB);

    const nbA = toScopedNotebookId('journal', 'user-a');
    const nbB = toScopedNotebookId('journal', 'user-b');
    expect(nbA).toBe('nb:user-a:journal');
    expect(nbB).toBe('nb:user-b:journal');

    await userA.readwrite('notes').put({
      id: nbA,
      notebookId: nbA,
      slug: 'journal',
      title: 'Journal',
      rawContent: '# Journal\n',
      sourceRevision: 1,
      blocks: {},
      createdAt: 1000,
    });
    await userB.readwrite('notes').put({
      id: nbB,
      notebookId: nbB,
      slug: 'journal',
      title: 'Journal',
      rawContent: '# Journal\n',
      sourceRevision: 1,
      blocks: {},
      createdAt: 1000,
    });

    // Strict isolation: each user only sees their own Page, Tag, and Journal Notebook
    expect((await userA.readonly('page').getAll()).map((p) => p.id)).toEqual(['page-a-1']);
    expect((await userB.readonly('page').getAll()).map((p) => p.id)).toEqual(['page-b-1']);
    expect((await userA.readonly('tags').getAll()).map((t) => t.id)).toEqual(['tag-a-1']);
    expect((await userB.readonly('tags').getAll()).map((t) => t.id)).toEqual(['tag-b-1']);
    expect((await userA.readonly('notes').getAll()).map((n) => n.id)).toEqual([nbA]);
    expect((await userB.readonly('notes').getAll()).map((n) => n.id)).toEqual([nbB]);
  });

  it('enforces directional Notebook sharing and blocks unauthorized writes/deletes/clears', async () => {
    const raw = new InMemoryStorage();
    const policy = new GrantBasedAccessPolicy(raw);
    const ownerActor: ActorContext = { actorId: 'owner-1' };
    const readerActor: ActorContext = { actorId: 'reader-1', memberOf: ['group:track-a'] };
    const outsiderActor: ActorContext = { actorId: 'outsider-1' };

    const ownerStore = new ScopedStorage(raw, ownerActor, policy);
    const readerStore = new ScopedStorage(raw, readerActor, policy);
    const outsiderStore = new ScopedStorage(raw, outsiderActor, policy);

    const sharedNb = toScopedNotebookId('fall-cycle', 'owner-1');
    const built = buildTestNote({
      id: 'wod-shared-1',
      title: 'Monday Strength',
      rawContent: '# Monday Strength\n```wod\n5x5 Back Squat\n```\n',
      notebookId: sharedNb,
      notebookIds: [sharedNb],
      visibility: 'shared',
    });

    await ownerStore.transaction(['notes', 'block_revisions', 'notebook_links'], 'readwrite', async (tx) => {
      await tx.readwrite('notes').put(built.note);
      await tx.readwrite('block_revisions').putMany(built.revisions);
      await tx.readwrite('notebook_links').putMany(built.notebookLinks);
    });

    // Before grant: neither reader nor outsider can see it
    expect(await readerStore.readonly('notes').get('wod-shared-1')).toBeUndefined();
    expect(await outsiderStore.readonly('notes').get('wod-shared-1')).toBeUndefined();

    // Owner grants read+fork on the Notebook to group:track-a
    const grant: AccessGrant = {
      id: 'grant-nb-1',
      grantorId: 'owner-1',
      granteeId: 'group:track-a',
      target: { kind: 'notebook', notebookId: sharedNb, ownerId: 'owner-1' },
      capabilities: ['notebook:read', 'notebook:subscribe', 'note:read', 'note:fork'],
      relationKind: 'program-enrollment',
      status: 'active',
      createdAt: 1000,
    };
    await ownerStore.readwrite('access_grants').put(grant);

    // Reader (member of group:track-a) can read, outsider still cannot
    expect((await readerStore.readonly('notes').get('wod-shared-1'))?.title).toBe('Monday Strength');
    expect(await outsiderStore.readonly('notes').get('wod-shared-1')).toBeUndefined();

    // Reader cannot mutate or delete owner's Note (read-only grant)
    await expect(
      readerStore.readwrite('notes').put({ ...built.note, title: 'Hijacked', sourceRevision: 2 }),
    ).rejects.toThrow(/lacks 'note:write'/);
    await expect(readerStore.readwrite('notes').delete('wod-shared-1')).rejects.toThrow(/cannot delete/);

    // Reader calling clear() / wipe() NEVER deletes owner's rows
    await readerStore.readwrite('notes').clear();
    await readerStore.wipe();
    expect((await ownerStore.readonly('notes').get('wod-shared-1'))?.title).toBe('Monday Strength');

    // Revoking grant immediately removes reader visibility
    await ownerStore.readwrite('access_grants').put({ ...grant, status: 'revoked', revokedAt: 2000 });
    expect(await readerStore.readonly('notes').get('wod-shared-1')).toBeUndefined();
  });

  it('enforces principal-data AccessDataScope (telemetryLevel, date bounds, onlySharedNotebookActivity, delegated scheduling)', async () => {
    const raw = new InMemoryStorage();
    const policy = new GrantBasedAccessPolicy(raw);
    const reviewer = new ScopedStorage(raw, { actorId: 'reviewer-1' }, policy);
    const subject = new ScopedStorage(raw, { actorId: 'subject-1' }, policy);
    const otherSubject = new ScopedStorage(raw, { actorId: 'subject-2' }, policy);

    const sharedNb = toScopedNotebookId('shared-program', 'reviewer-1');
    const sharedWod = buildTestNote({
      id: 'wod-program-1',
      title: 'Program WOD',
      rawContent: '# Program WOD\n```wod\n21-15-9 Thruster\n```\n',
      notebookId: sharedNb,
      notebookIds: [sharedNb],
      visibility: 'shared',
    });
    const privateNote = buildTestNote({
      id: 'private-journal-1',
      title: 'Private Diary',
      rawContent: '# Private Diary\n```wod\n10m Run\n```\n',
      type: 'journal',
    });

    await reviewer.transaction(['notes', 'block_revisions'], 'readwrite', async (tx) => {
      await tx.readwrite('notes').put(sharedWod.note);
      await tx.readwrite('block_revisions').putMany(sharedWod.revisions);
    });
    await reviewer.readwrite('access_grants').put({
      id: 'grant-program',
      grantorId: 'reviewer-1',
      granteeId: 'subject-1',
      target: { kind: 'notebook', notebookId: sharedNb, ownerId: 'reviewer-1' },
      capabilities: ['notebook:read', 'note:read'],
      status: 'active',
      createdAt: 1000,
    });

    // Subject saves private note + 2 sessions (1 on shared program, 1 on private diary)
    const programSession = buildTestSession({
      id: 'sess-prog-1',
      noteId: sharedWod.note.id,
      blockId: 'blk-0',
      blockVersion: 1,
      sessionDate: '2026-12-15',
      notebookIds: [sharedNb],
      ownerId: 'subject-1',
      subjectId: 'subject-1',
      events: [
        { id: 'ev-raw-1', grain: 'event', outputType: 'segment', timestamp: Date.parse('2026-12-15T12:00:00Z') },
        { id: 'ev-sum-1', grain: 'summary', outputType: 'analytics', timestamp: Date.parse('2026-12-15T12:00:00Z') },
      ],
    });
    const privateSession = buildTestSession({
      id: 'sess-priv-1',
      noteId: privateNote.note.id,
      blockId: 'blk-0',
      blockVersion: 1,
      sessionDate: '2026-12-15',
      ownerId: 'subject-1',
      subjectId: 'subject-1',
    });
    const oldSession = buildTestSession({
      id: 'sess-old-1',
      noteId: sharedWod.note.id,
      blockId: 'blk-0',
      blockVersion: 1,
      sessionDate: '2026-11-01',
      notebookIds: [sharedNb],
      ownerId: 'subject-1',
      subjectId: 'subject-1',
    });

    await subject.transaction(['notes', 'block_revisions', 'sessions', 'events'], 'readwrite', async (tx) => {
      await tx.readwrite('notes').put(privateNote.note);
      await tx.readwrite('block_revisions').putMany(privateNote.revisions);
      await tx.readwrite('sessions').putMany([programSession.session, privateSession.session, oldSession.session]);
      await tx.readwrite('events').putMany(programSession.events);
    });

    // Other subject also records a session on the shared program (no grant to reviewer)
    const otherSession = buildTestSession({
      id: 'sess-other-1',
      noteId: sharedWod.note.id,
      blockId: 'blk-0',
      blockVersion: 1,
      sessionDate: '2026-12-15',
      notebookIds: [sharedNb],
      ownerId: 'subject-2',
      subjectId: 'subject-2',
    });
    await otherSubject.readwrite('sessions').put(otherSession.session);

    // Subject grants reviewer summary telemetry + shared-notebook-only sessions from 2026-12-01 + schedule:write
    await subject.readwrite('access_grants').put({
      id: 'grant-data-1',
      grantorId: 'subject-1',
      granteeId: 'reviewer-1',
      target: {
        kind: 'principal-data',
        subjectId: 'subject-1',
        scope: {
          fromDate: '2026-12-01',
          telemetryLevel: 'summary',
          onlySharedNotebookActivity: true,
        },
      },
      capabilities: ['session:read', 'schedule:read', 'schedule:write', 'analytics:query'],
      status: 'active',
      createdAt: 1000,
    });

    // Reviewer sees ONLY subject-1's shared-notebook session after 2026-12-01 (not private diary, not old session, not subject-2)
    expect((await reviewer.readonly('sessions').getAll()).map((s) => s.id)).toEqual(['sess-prog-1']);
    // Reviewer sees ONLY summary-grain events (raw event filtered out by telemetryLevel: 'summary')
    expect((await reviewer.readonly('events').getAll()).map((e) => e.id)).toEqual(['ev-sum-1']);
    // Reviewer does NOT see subject-1's private diary note
    expect(await reviewer.readonly('notes').get('private-journal-1')).toBeUndefined();

    // Delegated scheduling: reviewer CAN schedule onto subject-1's calendar, CANNOT schedule onto subject-2's
    const delegatedItem = buildTestScheduleItem({
      id: 'sched-del-1',
      date: '2026-12-21',
      noteId: sharedWod.note.id,
      ownerId: 'subject-1',
      assignedById: 'reviewer-1',
    });
    await reviewer.readwrite('schedule_items').put(delegatedItem);
    expect((await subject.readonly('schedule_items').get('sched-del-1'))?.assignedById).toBe('reviewer-1');

    const unauthorizedItem = buildTestScheduleItem({
      id: 'sched-del-2',
      date: '2026-12-21',
      noteId: sharedWod.note.id,
      ownerId: 'subject-2',
      assignedById: 'reviewer-1',
    });
    await expect(reviewer.readwrite('schedule_items').put(unauthorizedItem)).rejects.toThrow(/lacks 'schedule:write'/);
  });

  it('preserves zero-overhead single-user local behavior with SingleUserAccessPolicy', async () => {
    const raw = new InMemoryStorage();
    const local = new ScopedStorage(raw, { actorId: DEFAULT_PRINCIPAL_ID }, new SingleUserAccessPolicy());
    const built = buildTestNote({ id: 'local-1', title: 'Local WOD', rawContent: '# Local WOD\n' });
    await local.readwrite('notes').put(built.note);
    expect((await local.readonly('notes').get('local-1'))?.title).toBe('Local WOD');
    await local.wipe();
    expect(await local.readonly('notes').get('local-1')).toBeUndefined();
  });

  it('pushes ReadAccessScope into SQL domain_note & query_block projections on SqlStorage', async () => {
    const db = libsqlDatabase(createClient({ url: ':memory:' }));
    const sqlStorage = new SqlStorage(db);
    await sqlStorage.ready();
    try {
      const policy = new GrantBasedAccessPolicy(sqlStorage);
      const userA = new ScopedStorage(sqlStorage, { actorId: 'sql-a' }, policy);
      const userB = new ScopedStorage(sqlStorage, { actorId: 'sql-b' }, policy);

      const sharedNb = toScopedNotebookId('sql-program', 'sql-a');
      const noteShared = buildTestNote({
        id: 'sql-note-shared',
        title: 'Shared Program WOD',
        rawContent: '# Shared Program WOD\n```wod\n10 Pushups\n```\n',
        notebookId: sharedNb,
        notebookIds: [sharedNb],
        visibility: 'shared',
      });
      const notePrivate = buildTestNote({
        id: 'sql-note-private',
        title: 'Private Secret WOD',
        rawContent: '# Private Secret WOD\n```wod\n20 Situps\n```\n',
      });

      await userA.transaction(['notes', 'block_revisions', 'block_index', 'notebook_links'], 'readwrite', async (tx) => {
        await tx.readwrite('notes').putMany([noteShared.note, notePrivate.note]);
        await tx.readwrite('block_revisions').putMany([...noteShared.revisions, ...notePrivate.revisions]);
        await tx.readwrite('block_index').putMany([...noteShared.blockIndex, ...notePrivate.blockIndex]);
        await tx.readwrite('notebook_links').putMany(noteShared.notebookLinks);
      });

      // Before grant: userB sees 0 notes via SQL queryDomain
      const before = await userB.queryDomain({ plan: 'notes' });
      expect(before?.plan).toBe('notes');
      expect(before?.rows).toEqual([]);

      // Grant userB read access to sharedNb
      await userA.readwrite('access_grants').put({
        id: 'sql-grant-1',
        grantorId: 'sql-a',
        granteeId: 'sql-b',
        target: { kind: 'notebook', notebookId: sharedNb, ownerId: 'sql-a' },
        capabilities: ['notebook:read', 'note:read'],
        status: 'active',
        createdAt: 1000,
      });

      // After grant: userB sees ONLY sql-note-shared via SQL domain_note pushdown (never sql-note-private)
      const after = await userB.queryDomain({ plan: 'notes' });
      expect(after?.plan).toBe('notes');
      expect(after?.plan === 'notes' ? after.rows.map((n) => n.id) : []).toEqual(['sql-note-shared']);
    } finally {
      await sqlStorage.close();
    }
  });
});
