import { describe, expect, it } from 'vitest';
import type { EventRecord, Note } from '@bitcobblers/wod-wiki-core';
import {
  QueryService,
  parseQuery,
  resolveEntityScope,
  WQL_OWNER_VALUES,
  WQL_VIRTUAL_DIMS,
  type EventStore,
  type NoteQueryStore,
} from '../src';

function makeEventStore(events: EventRecord[]): EventStore {
  return {
    getEventsByTimeRange: async (start, end) => events.filter((e) => e.timestamp >= start && e.timestamp <= end),
    getEventsByResult: async (id) => events.filter((e) => e.resultId === id),
    getEventsForNote: async (noteId) => events.filter((e) => e.noteId === noteId),
    getEventsByContent: async (cid) => events.filter((e) => e.blockContentId === cid),
    scanAll: async () => [...events],
    appendEvents: async () => {},
    finalizeSummaries: async () => {},
    deleteEvents: async () => {},
  };
}

function makeNoteStore(notes: Note[]): NoteQueryStore {
  return {
    getAllNotes: async () => [...notes],
    getNotesByIds: async (ids) => notes.filter((n) => ids.includes(n.id)),
    getNoteIdsForTag: async () => new Set<string>(),
    getNoteTagLabels: async () => [],
  };
}

describe('WQL multi-principal scoping & grouping (ADR 0015)', () => {
  it('exposes shared owner value, subject virtual dim, and principal entity scope', () => {
    expect(WQL_OWNER_VALUES).toContain('shared');
    expect(WQL_VIRTUAL_DIMS).toContain('subject');

    const scope = resolveEntityScope({ noteId: 'principal/athlete-1', label: 'Alex' });
    expect(scope.kind).toBe('principal');
    expect(scope.scopeFilter).toBe('subject:athlete-1');
    expect(scope.sessionsWql).toBe(':session{subject:athlete-1}');
    expect(scope.notesWql).toBe(':note{author:athlete-1}');
    expect(scope.tokens.subject).toBe('athlete-1');
  });

  it('aggregates metrics by {subject} and filters by {subject:...} and :note{author:...}', async () => {
    const ts = Date.parse('2026-12-15T12:00:00Z');
    const events: EventRecord[] = [
      {
        id: 's1:summary:totalVolume',
        resultId: 's1',
        noteId: 'wod-1',
        timestamp: ts,
        grain: 'summary',
        outputType: 'analytics',
        ownerId: 'u-alex',
        subjectId: 'u-alex',
        metrics: [
          {
            type: 'totalVolume',
            value: 5000,
            unit: 'kg',
            metadata: { canonicalKey: 'totalVolume', effortSlug: 'back-squat' },
          },
        ],
      },
      {
        id: 's2:summary:totalVolume',
        resultId: 's2',
        noteId: 'wod-1',
        timestamp: ts,
        grain: 'summary',
        outputType: 'analytics',
        ownerId: 'u-sam',
        subjectId: 'u-sam',
        metrics: [
          {
            type: 'totalVolume',
            value: 7500,
            unit: 'kg',
            metadata: { canonicalKey: 'totalVolume', effortSlug: 'back-squat' },
          },
        ],
      },
    ];

    const notes: Note[] = [
      {
        id: 'wod-1',
        title: 'Program Squat',
        rawContent: '# Program Squat\n',
        sourceRevision: 1,
        blocks: {},
        createdAt: ts,
        ownerId: 'u-coach',
        seedOrigin: 'user',
      },
      {
        id: 'note-alex',
        title: 'Alex Personal',
        rawContent: '# Alex Personal\n',
        sourceRevision: 1,
        blocks: {},
        createdAt: ts,
        ownerId: 'u-alex',
        seedOrigin: 'user',
      },
    ];

    const qs = new QueryService({
      eventStore: makeEventStore(events),
      noteStore: makeNoteStore(notes),
      sessionStore: {
        getAll: async () => [
          { id: 's1', noteId: 'wod-1', createdAt: ts, completed: true, ownerId: 'u-alex', subjectId: 'u-alex' },
          { id: 's2', noteId: 'wod-1', createdAt: ts, completed: true, ownerId: 'u-sam', subjectId: 'u-sam' },
        ],
      },
    });

    // 1. Group aggregate by {subject}
    const grouped = await qs.run(parseQuery('sum:totalVolume{} by {subject}'));
    const bySubject = Object.fromEntries(grouped.series.map((s) => [s.label, s.points[0]?.value]));
    expect(bySubject['u-alex']).toBe(5000);
    expect(bySubject['u-sam']).toBe(7500);

    // 2. Filter aggregate by {subject:u-alex}
    const filtered = await qs.run(parseQuery('sum:totalVolume{subject:u-alex}'));
    expect(filtered.series[0]?.points[0]?.value).toBe(5000);

    // 3. Filter notes by :note{author:u-coach}
    const coachNotes = await qs.runFind(parseQuery(':note{author:u-coach}') as never);
    expect(coachNotes.notes.map((n) => n.id)).toEqual(['wod-1']);

    // 4. Filter sessions by :session{subject:u-sam}
    const samSessions = await qs.runFind(parseQuery(':session{subject:u-sam}') as never);
    expect(samSessions.runs?.map((r) => r.resultId)).toEqual(['s2']);
  });
});
