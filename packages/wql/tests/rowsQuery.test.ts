import { describe, expect, it } from 'vitest';
import type { StoredOutputStatement, EventRecord } from '@bitcobblers/wod-wiki-core';
import { parseQuery, type ParsedFindQuery } from '../src/wql';
import { toEventRows } from '../src/derivation';
import {
  QueryService,
  computeRowsRunSummary,
  selectLeafDurationSegments,
  selectSplitSegmentEvents,
  type EventStore,
} from '../src/QueryService';

const DAY = 86_400_000;
const day0 = Math.floor(1_700_000_000_000 / DAY) * DAY;

let logSeq = 0;
function log(outputType: NonNullable<StoredOutputStatement['outputType']>, started: number): StoredOutputStatement {
  logSeq += 1;
  return { id: logSeq, outputType, timeSpan: { started, ended: started + 1000 }, metrics: [] };
}

/** The event rows a streaming write path appended for one result.
 *  Ticket 12: statements carry their own timeSpans, anchored at the
 *  workout's end time — row timestamps are the statements' own instants,
 *  never the derivation clock. */
function makeResult(id: string, noteId: string, blockContentId: string, endTime: number): EventRecord[] {
  const logs = [log('segment', endTime), log('segment', endTime + 1000), log('milestone', endTime + 2000)];
  return toEventRows(logs, { noteId, resultId: id, blockContentId, workoutTimestamp: endTime });
}

const RA = makeResult('rA', 'n1', 'bc-1', day0);
const RB = makeResult('rB', 'n1', 'bc-1', day0 - 7 * DAY);
const RC = makeResult('rC', 'n2', 'bc-2', day0 - 14 * DAY);
const EVENT_ROWS = [...RA, ...RB, ...RC];

function makeService(resultCalls: string[] = [], sourceRows: EventRecord[] = EVENT_ROWS) {
  const eventStore: EventStore = {
    getEventsByTimeRange: async () => { throw new Error('time range must never be read on the rows path'); },
    getEventsByResult: async (id) => { resultCalls.push(`by-id:${id}`); return sourceRows.filter((r) => r.resultId === id); },
    getEventsForNote: async (noteId) => { resultCalls.push(`by-note:${noteId}`); return sourceRows.filter((r) => r.noteId === noteId); },
    getEventsByContent: async (bc) => { resultCalls.push(`by-content:${bc}`); return sourceRows.filter((r) => r.blockContentId === bc); },
    scanAll: async () => { throw new Error('scan must never be read on the rows path'); },
    appendEvents: async () => {},
    finalizeSummaries: async () => {},
    deleteEvents: async () => {},
  };
  const noteStore = { getAllNotes: async () => [], getNoteIdsForTag: async () => new Set<string>(), getNoteTagLabels: async () => [] };
  const blockStore = { getAllBlocks: async () => [] };
  const effortStore = { getAllEfforts: async () => [] };
  return new QueryService(eventStore, noteStore, blockStore, effortStore);
}

function findQuery(raw: string): ParsedFindQuery {
  const parsed = parseQuery(raw);
  if (parsed.family !== 'find') throw new Error(`expected find query, got ${JSON.stringify(parsed)}`);
  return parsed as ParsedFindQuery;
}

describe('rows: retirement and replacement hints (#1044)', () => {
  it('rows:all{result:r} fails to parse pointing at :session', () => {
    const p = parseQuery('rows:all{result:r1}');
    expect(p.error).toContain('retired');
    expect(p.error).toContain('session{result:r1}');
  });

  it('rows:segment without scope points at :segment', () => {
    const p = parseQuery('rows:segment{effort:snatch}');
    expect(p.error).toContain('retired');
    expect(p.error).toContain('segment{effort:snatch}');
  });

  it('rows:segment with scope points at :session with plane:segment', () => {
    const p = parseQuery('rows:segment{result:r1}');
    expect(p.error).toContain('retired');
    expect(p.error).toContain('plane:segment');
  });

  it('rows:load with scope points at :session with plane:load', () => {
    const p = parseQuery('rows:load{result:r1}');
    expect(p.error).toContain('retired');
    expect(p.error).toContain('plane:load');
  });

  it('bare rows: points at the replacement heads', () => {
    const p = parseQuery('rows:');
    expect(p.error).toContain('retired');
    expect(p.error).toContain('session');
    expect(p.error).toContain('segment');
  });
});

describe('QueryService.runFind for :session (#1041/#1042)', () => {
  it('result scope returns the single session with all statement types', async () => {
    const res = await makeService().runFind(findQuery(':session{result:rA}'));
    expect(res.runs).toBeDefined();
    expect(res.runs!.map((r) => r.resultId)).toEqual(['rA']);
    expect(res.runs![0]!.events.map((e) => e.outputType)).toEqual(['segment', 'segment', 'milestone']);
  });

  it('WW-370: partial run without completion anchors fallback timestamp at Start-click row, not Ready-gate mount', async () => {
    const mountAt = day0;
    const startClickAt = mountAt + 45_000; // athlete waited 45s on the Ready gate
    const rows: EventRecord[] = [
      {
        ...log('segment', startClickAt),
        id: 'gate-pop',
        resultId: 'rGate',
        noteId: 'n1',
        sourceBlockKey: 'waiting-to-start:1',
        completionReason: 'user-advance',
        timeSpan: { started: startClickAt, ended: startClickAt },
        timestamp: startClickAt,
      },
      {
        ...log('segment', startClickAt + 2_000),
        id: 'effort-1',
        resultId: 'rGate',
        noteId: 'n1',
        effortSlug: 'burpees',
        sourceBlockKey: 'seg-1',
        timeSpan: { started: startClickAt + 2_000, ended: startClickAt + 6_000 },
        timestamp: startClickAt + 2_000,
      },
    ];

    const res = await makeService([], rows).runFind(findQuery(':session{result:rGate}'));
    expect(res.runs).toHaveLength(1);
    const run = res.runs![0]!;
    // No completion row → sessionCompletedAt falls back to rows[0].timestamp (the Start click),
    // never the pre-Start mount timestamp (mountAt).
    expect(run.timestamp).toBe(startClickAt);
    const firstEffort = run.events.find((e) => e.id === 'effort-1')!;
    expect(firstEffort.timeSpan!.started - run.timestamp).toBe(2_000);
  });

  it('block scope unions all versions, newest first', async () => {
    const res = await makeService().runFind(findQuery(':session{block:bc-1}'));
    expect(res.runs!.map((r) => r.resultId)).toEqual(['rA', 'rB']);
  });

  it('note scope returns every run in the note', async () => {
    const res = await makeService().runFind(findQuery(':session{note:n1}'));
    expect(res.runs!.map((r) => r.resultId)).toEqual(['rA', 'rB']);
  });

  it('scopes OR within a key and union across keys, deduped by result id', async () => {
    const res = await makeService().runFind(findQuery(':session{result:rA|rC, block:bc-1}'));
    expect(res.runs!.map((r) => r.resultId)).toEqual(['rA', 'rB', 'rC']);
  });

  it('plane filter narrows statements, not runs', async () => {
    const res = await makeService().runFind(findQuery(':session{result:rA, plane:segment}'));
    expect(res.runs![0]!.events.map((e) => e.outputType)).toEqual(['segment', 'segment']);
  });

  it('drops runs whose narrowing leaves no statements', async () => {
    const res = await makeService().runFind(findQuery(':session{block:bc-1, plane:nonexistent}'));
    expect(res.runs).toEqual([]);
  });

  it('last window filters by canonical workout time', async () => {
    const res = await makeService().runFind(findQuery(':session{block:bc-1} last 6d'), { anchorNow: day0 });
    expect(res.runs!.map((r) => r.resultId)).toEqual(['rA']);
  });

  it('overlapping result/note scopes fetch every row once — no doubling', async () => {
    // Scopes UNION across keys: note n1 owns rA AND rB, so the run set is
    // rA + rB; rA's rows arrive via BOTH fetches and must appear once each.
    const res = await makeService().runFind(findQuery(':session{result:rA, note:n1}'));
    expect(res.runs!.map((r) => r.resultId)).toEqual(['rA', 'rB']);
    const events = res.runs!.flatMap((r) => r.events);
    expect(events).toHaveLength(6);
    expect(new Set(events.map((e) => e.id)).size).toBe(6);
  });
});

describe('selectSplitSegmentEvents (WW-164)', () => {
  it('excludes flat Rounds-only R3 container segments when effort leaves are present', () => {
    const events: EventRecord[] = [
      {
        id: 'r3-container',
        resultId: 'r1',
        noteId: 'n1',
        blockContentId: 'bc-1',
        grain: 'event',
        outputType: 'segment',
        sourceBlockKey: 'rounds-block-0',
        stackLevel: 3,
        timestamp: day0,
        timeSpan: { started: day0, ended: day0 + 30_000 },
        metrics: [
          { type: 'rounds' as never, value: 3, origin: 'parser' },
          { type: 'elapsed' as never, value: 30_000, origin: 'runtime' },
        ],
      } as EventRecord,
      {
        id: 'leaf-1',
        resultId: 'r1',
        noteId: 'n1',
        blockContentId: 'bc-1',
        grain: 'event',
        outputType: 'segment',
        sourceBlockKey: 'leaf-burpees-1',
        effortSlug: 'burpees',
        stackLevel: 2,
        timestamp: day0,
        timeSpan: { started: day0 + 1000, ended: day0 + 10_000 },
        metrics: [
          { type: 'effort' as never, value: 'burpees', origin: 'parser' },
          { type: 'rep' as never, value: 10, origin: 'parser' },
        ],
      } as EventRecord,
    ];

    const selected = selectSplitSegmentEvents(events);
    expect(selected.map((e) => e.id)).toEqual(['leaf-1']);
  });

  it('retains pure timer segments when no effort leaves exist', () => {
    const events: EventRecord[] = [
      {
        id: 'timer-1',
        resultId: 'r2',
        noteId: 'n2',
        blockContentId: 'bc-2',
        grain: 'event',
        outputType: 'segment',
        sourceBlockKey: 'emom-interval-1',
        stackLevel: 2,
        timestamp: day0,
        timeSpan: { started: day0, ended: day0 + 60_000 },
        metrics: [{ type: 'duration' as never, value: 60_000, origin: 'parser' }],
      } as EventRecord,
    ];

    expect(selectSplitSegmentEvents(events).map((e) => e.id)).toEqual(['timer-1']);
  });

  it('WW-198: excludes AMRAP container with effortSlug=amrap and sums only leaf timer durations', () => {
    const events: EventRecord[] = [
      {
        id: 'amrap-parent',
        resultId: 'r3',
        noteId: 'n3',
        blockContentId: 'bc-3',
        grain: 'event',
        outputType: 'segment',
        sourceBlockKey: 'amrap-block-0',
        effortSlug: 'amrap',
        stackLevel: 1,
        timestamp: day0,
        timeSpan: { started: day0, ended: day0 + 99_000 },
        metrics: [
          { type: 'effort' as never, value: 'amrap', origin: 'parser' },
          { type: 'elapsed' as never, value: 99_000, origin: 'runtime' },
        ],
      } as EventRecord,
      {
        id: 'child-1',
        resultId: 'r3',
        noteId: 'n3',
        blockContentId: 'bc-3',
        grain: 'event',
        outputType: 'segment',
        sourceBlockKey: 'stmt-1',
        effortSlug: 'kettlebell-swing',
        stackLevel: 2,
        timestamp: day0,
        timeSpan: { started: day0, ended: day0 + 59_000 },
        metrics: [
          { type: 'effort' as never, value: 'kettlebell-swing', origin: 'parser' },
          { type: 'rep' as never, value: 15, origin: 'parser' },
        ],
      } as EventRecord,
      {
        id: 'child-2',
        resultId: 'r3',
        noteId: 'n3',
        blockContentId: 'bc-3',
        grain: 'event',
        outputType: 'segment',
        sourceBlockKey: 'stmt-2',
        effortSlug: 'run',
        stackLevel: 2,
        timestamp: day0 + 59_000,
        timeSpan: { started: day0 + 59_000, ended: day0 + 99_000 },
        metrics: [
          { type: 'effort' as never, value: 'run', origin: 'parser' },
          { type: 'distance' as never, value: 200, unit: 'm', origin: 'parser' },
        ],
      } as EventRecord,
    ];

    expect(selectSplitSegmentEvents(events).map((e) => e.id)).toEqual(['child-1', 'child-2']);
    expect(selectLeafDurationSegments(events).map((e) => e.id)).toEqual(['child-1', 'child-2']);

    const summary = computeRowsRunSummary({
      resultId: 'r3',
      noteId: 'n3',
      timestamp: day0,
      events,
    });
    expect(summary.splitCount).toBe(2);
    expect(summary.elapsedMs).toBe(99_000);
    expect(summary.movementRollup.map((m) => m.effortSlug)).toEqual(['kettlebell-swing', 'run']);
  });

  it('WW-198 & WW-200: excludes Rounds of / childless AMRAP / single-child containers and preserves compound movement rollups', () => {
    const events: EventRecord[] = [
      {
        id: 'rounds-of-wrapper',
        resultId: 'r4',
        noteId: 'n4',
        blockContentId: 'bc-4',
        grain: 'event',
        outputType: 'segment',
        blockType: 'Group',
        isContainer: true,
        sourceBlockKey: 'group-block-0',
        effortSlug: 'Rounds of',
        stackLevel: 1,
        timestamp: day0,
        timeSpan: { started: day0, ended: day0 + 30_000 },
        metrics: [
          { type: 'effort' as never, value: 'Rounds of', origin: 'parser' },
          { type: 'elapsed' as never, value: 30_000, origin: 'runtime' },
        ],
      } as EventRecord,
      {
        id: 'childless-aborted-amrap',
        resultId: 'r4',
        noteId: 'n4',
        blockContentId: 'bc-4',
        grain: 'event',
        outputType: 'segment',
        blockType: 'AMRAP',
        isContainer: true,
        sourceBlockKey: 'amrap-block-1',
        effortSlug: 'AMRAP 10 min',
        stackLevel: 1,
        timestamp: day0 + 30_000,
        timeSpan: { started: day0 + 30_000, ended: day0 + 32_000 },
        metrics: [
          { type: 'effort' as never, value: 'AMRAP 10 min', origin: 'parser' },
          { type: 'elapsed' as never, value: 2_000, origin: 'runtime' },
        ],
      } as EventRecord,
      {
        id: 'compound-leaf',
        resultId: 'r4',
        noteId: 'n4',
        blockContentId: 'bc-4',
        grain: 'event',
        outputType: 'segment',
        blockType: 'effort',
        isContainer: false,
        sourceBlockKey: 'stmt-compound',
        effortSlug: 'thruster',
        stackLevel: 2,
        timestamp: day0,
        timeSpan: { started: day0, ended: day0 + 30_000 },
        metrics: [
          { type: 'effort' as never, value: 'thrusters', image: 'Thrusters', origin: 'parser' },
          { type: 'effort' as never, value: 'and Pull-ups', image: 'and Pull-ups', origin: 'parser' },
          { type: 'rep' as never, value: 21, origin: 'parser' },
          { type: 'resistance' as never, value: 42.5, unit: 'kg', origin: 'parser' },
        ],
      } as EventRecord,
    ];

    expect(selectSplitSegmentEvents(events).map((e) => e.id)).toEqual(['compound-leaf']);
    const summary = computeRowsRunSummary({
      resultId: 'r4',
      noteId: 'n4',
      timestamp: day0,
      events,
    });
    expect(summary.splitCount).toBe(1);
    expect(summary.elapsedMs).toBe(30_000);
    expect(summary.movementRollup).toHaveLength(1);
    expect(summary.movementRollup[0]!.label).toBe('Thrusters and Pull-ups');
  });
});
