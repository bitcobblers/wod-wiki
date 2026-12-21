import { describe, expect, it } from 'vitest';
import { createClient } from '@libsql/client';
import {
  toScopedNotebookId,
  type ActorContext,
  type EventRecord,
  type Note,
} from '@bitcobblers/wod-wiki-core';
import { buildTestNote } from '@bitcobblers/wod-wiki-core/testing';
import {
  GrantBasedAccessPolicy,
  ScopedStorage,
} from '@bitcobblers/wod-wiki-storage/access';
import { SqlStorage, libsqlDatabase } from '@bitcobblers/wod-wiki-storage/sql';
import {
  QueryService,
  buildQueryServiceStoresFromStorage,
  createAccessGrant,
  getJournalDayOverlay,
  isFindQuery,
  logSessionAgainstExternalWorkout,
  parseQuery,
  scheduleNoteOnDate,
} from '../../src/index';
import {
  AgentConfirmationRequiredError,
  wodAccessManageTool,
} from '../../src/agent';

async function createSqlStorage(): Promise<SqlStorage> {
  const client = createClient({ url: ':memory:' });
  const db = libsqlDatabase(client);
  return new SqlStorage(db);
}

describe('Multi-user directional sharing domain flow', () => {
  it('supports shared notebook access, delegated scheduling, non-cloned session logging, multi-subject WQL, and revocation', async () => {
    const raw = await createSqlStorage();
    const policy = new GrantBasedAccessPolicy(raw);

    const actorA: ActorContext = { actorId: 'principal-a', memberOf: [] };
    const actorB: ActorContext = { actorId: 'principal-b', memberOf: ['group:cohort-1'] };
    const actorC: ActorContext = { actorId: 'principal-c', memberOf: [] };

    const storageA = new ScopedStorage(raw, actorA, policy);
    const storageB = new ScopedStorage(raw, actorB, policy);
    const storageC = new ScopedStorage(raw, actorC, policy);

    const sharedNbId = toScopedNotebookId('program', 'principal-a');
    const landingNote: Note = {
      id: sharedNbId,
      title: 'Shared Program',
      rawContent: '# Shared Program\n',
      sourceRevision: 1,
      blocks: {},
      createdAt: 1000,
      notebookId: sharedNbId,
      notebookIds: [sharedNbId],
      ownerId: 'principal-a',
      userId: 'principal-a',
      visibility: 'shared',
    };

    const builtWorkout = buildTestNote({
      id: 'note-program-day-1',
      title: 'Day 1 Thrusters',
      rawContent: '# Day 1 Thrusters\n\n```wod\n21 Thrusters @95lb\n```\n',
      notebookId: sharedNbId,
      notebookIds: [sharedNbId],
      ownerId: 'principal-a',
      visibility: 'shared',
    });
    const privateNoteA = buildTestNote({
      id: 'note-private-a',
      title: 'Private Draft',
      rawContent: '# Private Draft\n\n```wod\n10 Burpees\n```\n',
      ownerId: 'principal-a',
      visibility: 'private',
    });

    await storageA.transaction(['notes', 'block_revisions'], 'readwrite', async (tx) => {
      await tx.readwrite('notes').put(landingNote);
      await tx.readwrite('notes').put(builtWorkout.note);
      await tx.readwrite('notes').put(privateNoteA.note);
      await tx.readwrite('block_revisions').putMany(builtWorkout.revisions);
    });

    // 1. Principal A shares `nb:principal-a:program` with `group:cohort-1`
    await createAccessGrant(storageA, {
      grantorId: 'principal-a',
      granteeId: 'group:cohort-1',
      target: { kind: 'notebook', notebookId: sharedNbId, ownerId: 'principal-a' },
      capabilities: ['note:read', 'notebook:subscribe'],
      relationKind: 'cohort-program',
    });

    // 2. Principal B grants Principal A activity visibility & delegated scheduling
    const bToAGrant = await createAccessGrant(storageB, {
      grantorId: 'principal-b',
      granteeId: 'principal-a',
      target: { kind: 'principal-data', subjectId: 'principal-b' },
      capabilities: ['session:read', 'schedule:read', 'schedule:write', 'analytics:query'],
      relationKind: 'delegated-review',
    });

    // Principal B sees Principal A's shared note, NOT Principal A's private note
    const bNotes = await storageB.readonly('notes').getAll();
    expect(bNotes.map((n) => n.id)).toContain('note-program-day-1');
    expect(bNotes.map((n) => n.id)).not.toContain('note-private-a');

    // Principal C sees neither
    const cNotes = await storageC.readonly('notes').getAll();
    expect(cNotes).toHaveLength(0);

    // 3. Principal A schedules the shared workout onto Principal B's journal date
    const scheduled = await scheduleNoteOnDate(storageA, {
      noteId: 'note-program-day-1',
      date: '2026-06-15',
      ownerId: 'principal-b',
      assignedById: 'principal-a',
      now: 2000,
    });
    expect(scheduled.ownerId).toBe('principal-b');
    expect(scheduled.assignedById).toBe('principal-a');

    // Principal B sees the delegated schedule item on their journal day overlay
    const overlayBefore = await getJournalDayOverlay(storageB, '2026-06-15', {
      subjectId: 'principal-b',
    });
    expect(overlayBefore.planned).toHaveLength(1);
    expect(overlayBefore.planned[0]?.item.assignedById).toBe('principal-a');

    // 4. Principal B logs a session directly against Principal A's shared workout (no clone!)
    const summaryEvent: EventRecord = {
      id: 'ev-b-1',
      resultId: 'sess-b-1',
      noteId: 'note-program-day-1',
      blockId: Object.keys(builtWorkout.note.blocks)[0]!,
      blockVersion: 1,
      timestamp: 3000,
      grain: 'summary',
      outputType: 'analytics',
      metrics: [
        {
          type: 'totalVolume',
          value: 1995,
          unit: 'kg',
          metadata: { canonicalKey: 'totalVolume', effortSlug: 'thrusters' },
        },
      ],
    };

    const logged = await logSessionAgainstExternalWorkout(storageB, {
      noteId: 'note-program-day-1',
      sessionId: 'sess-b-1',
      journalDate: '2026-06-15',
      scheduleItemId: scheduled.id,
      startedAt: 2500,
      durationMs: 90_000,
      actorId: 'principal-b',
      subjectId: 'principal-b',
      recordedById: 'principal-b',
      events: [summaryEvent],
    });

    expect(logged.session.noteId).toBe('note-program-day-1');
    expect(logged.session.ownerId).toBe('principal-b');
    expect(logged.session.subjectId).toBe('principal-b');
    expect(logged.session.notebookIds).toContain(sharedNbId);
    expect(logged.pinnedResult.created).toBe(false);
    expect(logged.pinnedResult.ownership.kind).toBe('shared');

    // Verify Principal A's note was NOT duplicated or mutated
    const rawNotes = await raw.readonly('notes').getAll();
    expect(rawNotes.filter((n) => n.title === 'Day 1 Thrusters')).toHaveLength(1);

    // 5. Principal A runs WQL over ScopedStorage(A) and sees Principal B's activity grouped by subject
    const qsA = new QueryService(buildQueryServiceStoresFromStorage(storageA));
    const parsedFindB = parseQuery(':session{subject:principal-b}');
    expect(isFindQuery(parsedFindB)).toBe(true);
    if (!isFindQuery(parsedFindB)) throw new Error('expected find query');
    const foundSessions = await qsA.runFind(parsedFindB);
    expect(foundSessions.runs).toHaveLength(1);
    expect(foundSessions.runs?.[0]?.resultId).toBe('sess-b-1');

    const parsedAgg = parseQuery('sum:totalVolume{} by {subject}');
    expect(isFindQuery(parsedAgg)).toBe(false);
    if (isFindQuery(parsedAgg)) throw new Error('expected agg query');
    const groupedBySubject = await qsA.run(parsedAgg);
    expect(groupedBySubject.series.some((s) => s.label === 'principal-b')).toBe(true);

    // Principal C's WQL query sees zero sessions
    const qsC = new QueryService(buildQueryServiceStoresFromStorage(storageC));
    const parsedAllSessions = parseQuery(':session{}');
    if (!isFindQuery(parsedAllSessions)) throw new Error('expected find');
    const cSessions = await qsC.runFind(parsedAllSessions);
    expect(cSessions.runs).toHaveLength(0);

    // 6. Tier 2 revocation via wod_access_manage requires confirmId
    await expect(
      wodAccessManageTool.execute(
        { action: 'revoke', grantId: bToAGrant.id },
        { storage: storageB, actor: actorB, accessPolicy: policy },
      ),
    ).rejects.toBeInstanceOf(AgentConfirmationRequiredError);

    await wodAccessManageTool.execute(
      { action: 'revoke', grantId: bToAGrant.id, confirmId: bToAGrant.id },
      { storage: storageB, actor: actorB, accessPolicy: policy },
    );

    // Immediately after revoke, Principal A can no longer see Principal B's sessions
    const sessionsAfterRevoke = await storageA.readonly('sessions').getAll();
    expect(sessionsAfterRevoke).toHaveLength(0);
  });
});
