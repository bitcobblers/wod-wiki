import { describe, expect, it } from 'vitest';
import type { EventRecord, Note, Session, StoredOutputStatement } from '@bitcobblers/wod-wiki-core';
import { supportsWqlFilterKey, wqlFilterKeys } from '../src/capabilities';
import { toEventRows } from '../src/derivation';
import { QueryService, type EventStore } from '../src/QueryService';
import { parseQuery, suggestWqlSyntaxHint, type ParsedFindQuery } from '../src/wql';

const DAY = 86_400_000;
const BASE_TS = Math.floor(1_700_000_000_000 / DAY) * DAY;

function makeSessionRows(resultId: string, noteId: string, effortSlug: string, ts: number): EventRecord[] {
  const logs: StoredOutputStatement[] = [
    {
      id: 1,
      outputType: 'segment',
      timeSpan: { started: ts, ended: ts + 300_000 },
      metrics: [
        { type: 'effort', value: effortSlug, origin: 'parser' },
        { type: 'tis', value: 300, unit: 's', origin: 'runtime' },
      ],
    },
  ];
  return toEventRows(logs, { noteId, resultId, blockContentId: `bc-${resultId}`, workoutTimestamp: ts });
}

function makeFixtureService(opts?: { sessions?: Session[] }) {
  const notes: Note[] = [
    {
      id: 'note-fran',
      title: 'Fran Benchmark',
      rawContent: '# Fran Benchmark\n21-15-9 Thrusters and Pull-ups',
      tags: ['benchmark', 'girls'],
      blocks: {},
      createdAt: BASE_TS,
      sourceRevision: 1,
      type: 'workout',
      notebookId: 'notebook/crossfit-girls',
    },
    {
      id: 'note-kb',
      title: 'Dumbbell Day',
      rawContent: '# Dumbbell Day\n5 rounds of kettlebell swings',
      tags: ['conditioning'],
      blocks: {},
      createdAt: BASE_TS + DAY,
      sourceRevision: 1,
      type: 'workout',
      notebookId: 'notebook/journal',
    },
    {
      id: 'note-empty-sess',
      title: 'Mobility Flow',
      rawContent: '# Mobility Flow\nHip capsule stretch',
      tags: ['recovery'],
      blocks: {},
      createdAt: BASE_TS + 2 * DAY,
      sourceRevision: 1,
      type: 'workout',
    },
  ];

  const rows = [
    ...makeSessionRows('sess-fran', 'note-fran', 'thruster', BASE_TS),
    ...makeSessionRows('sess-kb', 'note-kb', 'kettlebell-swing', BASE_TS + DAY),
  ];

  const eventStore: EventStore = {
    getEventsByTimeRange: async () => rows,
    getEventsByResult: async (id) => rows.filter((r) => r.resultId === id),
    getEventsForNote: async (noteId) => rows.filter((r) => r.noteId === noteId),
    getEventsByContent: async (bc) => rows.filter((r) => r.blockContentId === bc),
    scanAll: async () => rows,
    appendEvents: async () => {},
    finalizeSummaries: async () => {},
    deleteEvents: async () => {},
  };

  return new QueryService({
    eventStore,
    noteStore: {
      getAllNotes: async () => notes,
      getNotesByIds: async (ids) => notes.filter((n) => ids.includes(n.id)),
      getNoteIdsForTag: async (label) => new Set(notes.filter((n) => (n.tags ?? []).includes(label)).map((n) => n.id)),
      getNoteTagLabels: async (id) => notes.find((n) => n.id === id)?.tags ?? [],
    },
    ...(opts?.sessions
      ? {
          sessionStore: {
            getAll: async () => opts.sessions!,
          },
        }
      : {}),
  });
}

describe('WW-220 — :session{text:...} filtering & accurate hints', () => {
  it('advertises text as a supported :session filter key with zero advisories', () => {
    expect(wqlFilterKeys('session', 'find')).toContain('text');
    expect(supportsWqlFilterKey('session', 'find', 'text')).toBe(true);

    const parsed = parseQuery(':session{text:kettlebell}');
    expect(parsed.error).toBeUndefined();
    expect(parsed.advisories).toBeUndefined();
  });

  it('filters sessions by note title, body, effort slug/label, tags, and multi-word phrases', async () => {
    const service = makeFixtureService();

    const byTitle = await service.runFind(parseQuery(':session{text:fran}') as ParsedFindQuery);
    expect(byTitle.parsed.advisories).toBeUndefined();
    expect(byTitle.runs?.map((r) => r.resultId)).toEqual(['sess-fran']);
    expect(byTitle.stages).toEqual({ selected: 2, matched: 1 });

    const byMultiWord = await service.runFind(parseQuery(':session{text:"Dumbbell Day"}') as ParsedFindQuery);
    expect(byMultiWord.runs?.map((r) => r.resultId)).toEqual(['sess-kb']);

    const byHumanEffort = await service.runFind(parseQuery(':session{text:"kettlebell swing"}') as ParsedFindQuery);
    expect(byHumanEffort.runs?.map((r) => r.resultId)).toEqual(['sess-kb']);

    const byTag = await service.runFind(parseQuery(':session{text:girls}') as ParsedFindQuery);
    expect(byTag.runs?.map((r) => r.resultId)).toEqual(['sess-fran']);

    const negated = await service.runFind(parseQuery(':session{!text:fran}') as ParsedFindQuery);
    expect(negated.runs?.map((r) => r.resultId)).toEqual(['sess-kb']);

    const miss = await service.runFind(parseQuery(':session{text:nonexistent}') as ParsedFindQuery);
    expect(miss.runs).toEqual([]);
    expect(miss.stages).toEqual({ selected: 2, matched: 0 });
  });

  it('filters zero-event sessions from sessionStore using text:', async () => {
    const zeroEventSession: Session = {
      id: 'sess-mobility',
      noteId: 'note-empty-sess',
      blockId: 'b-1',
      blockVersion: 1,
      origin: 'journal',
      status: 'completed',
      createdAt: BASE_TS + 2 * DAY,
      startTime: BASE_TS + 2 * DAY,
      endTime: BASE_TS + 2 * DAY + 60_000,
      duration: 60_000,
      completed: true,
    };
    const service = makeFixtureService({ sessions: [zeroEventSession] });

    const matched = await service.runFind(parseQuery(':session{text:mobility}') as ParsedFindQuery);
    expect(matched.runs?.map((r) => r.resultId)).toEqual(['sess-mobility']);
    expect(matched.stages).toEqual({ selected: 3, matched: 1 });
  });

  it('suggests :session{text:...} on session hints and avoids bogus :effort{text:...} hints on table targets', () => {
    expect(suggestWqlSyntaxHint('kettlebell', 'session')).toContain(':session{text:kettlebell}');
    expect(suggestWqlSyntaxHint('kettlebell', 'segment')).not.toContain(':segment{text:');

    const eventTextAdvisory = parseQuery(':event{text:fran}').advisories?.join(' ') ?? '';
    expect(eventTextAdvisory).toContain('text');
    expect(eventTextAdvisory).not.toContain(':effort{text:');
  });
});
