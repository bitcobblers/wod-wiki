import { describe, expect, it } from 'vitest';
import type { EventRecord, Note } from '@bitcobblers/wod-wiki-core';
import { QueryService } from '../src/QueryService';
import { parseQuery } from '../src/wql';

const janNote: Note = {
  id: 'note-jan-1',
  title: 'Fran Benchmark',
  rawContent: '# Fran Benchmark\n',
  tags: ['benchmark'],
  blocks: {},
  createdAt: Date.UTC(2026, 0, 10, 12, 0, 0),
  sourceRevision: 1,
  type: 'workout',
  seedOrigin: 'user',
};

const janNote2: Note = {
  id: 'note-jan-2',
  title: 'Cindy Benchmark',
  rawContent: '# Cindy Benchmark\n',
  tags: ['benchmark'],
  blocks: {},
  createdAt: Date.UTC(2026, 0, 20, 12, 0, 0),
  sourceRevision: 1,
  type: 'workout',
  seedOrigin: 'user',
};

const marNote: Note = {
  id: 'note-mar-1',
  title: 'Journal Reflection',
  rawContent: '# Journal Reflection\n',
  tags: ['recovery'],
  blocks: {},
  createdAt: Date.UTC(2026, 2, 15, 12, 0, 0),
  sourceRevision: 1,
  type: 'note',
  sourceId: 'notebook/journal',
};

function makeNoteQueryService(notes: Note[], events: EventRecord[] = []) {
  const tagIds = (label: string) =>
    new Set(notes.filter((n) => (n.tags ?? []).includes(label)).map((n) => n.id));
  return new QueryService({
    eventStore: {
      getEventsByTimeRange: async () => events,
      getEventsByResult: async () => [],
      getEventsForNote: async () => [],
      getEventsByContent: async () => [],
      scanAll: async () => events,
      appendEvents: async () => {},
      finalizeSummaries: async () => {},
      deleteEvents: async () => {},
    },
    noteStore: {
      getAllNotes: async () => notes,
      getNoteIdsForTag: async (label) => tagIds(label),
      getNoteTagLabels: async (id) => notes.find((n) => n.id === id)?.tags ?? [],
    },
  });
}

describe('WW-094: count:note{} and by {month} bucketing', () => {
  it('evaluates count:note{} from NoteQueryStore even when EventStore is empty', async () => {
    const qs = makeNoteQueryService([janNote, janNote2, marNote]);
    const res = await qs.runQuery('count:note{}');
    expect(res.error).toBeUndefined();
    expect(res.parsed.error).toBeUndefined();
    expect(res.scalar).toBe(3);
    expect(res.stages.selected).toBe(3);
  });

  it('supports count:note{} by {week} and count:note{} by {month}', async () => {
    const qs = makeNoteQueryService([janNote, janNote2, marNote]);
    const opts = { context: { instant: Date.UTC(2026, 3, 1, 12, 0, 0), timeZone: 'UTC' } };

    const byWeek = await qs.runQuery('count:note{} by {week}', opts);
    expect(byWeek.error).toBeUndefined();
    expect(byWeek.series).toHaveLength(1);
    const weekSum = byWeek.series[0]!.points.reduce((sum, p) => sum + p.value, 0);
    expect(weekSum).toBe(3);

    const byMonth = await qs.runQuery('count:note{} by {month} from 2026-01-01 to 2026-03-31', opts);
    expect(byMonth.error).toBeUndefined();
    expect(byMonth.series).toHaveLength(1);
    // Jan (2), Feb (0 intermediate), Mar (1)
    expect(byMonth.series[0]!.points.map((p) => p.value)).toEqual([2, 0, 1]);
  });

  it('supports content filters like type: and tags: on count:note{} without content-key rejection', async () => {
    expect(parseQuery('count:note{type:workout}').error).toBeUndefined();
    expect(parseQuery('count:note{tags:benchmark} by {month}').error).toBeUndefined();

    const qs = makeNoteQueryService([janNote, janNote2, marNote]);
    const opts = { context: { instant: Date.UTC(2026, 3, 1, 12, 0, 0), timeZone: 'UTC' } };

    const tagged = await qs.runQuery('count:note{tags:benchmark} by {month}', opts);
    expect(tagged.error).toBeUndefined();
    expect(tagged.series[0]!.points.map((p) => p.value)).toEqual([2]);

    const typed = await qs.runQuery('count:note{type:workout}', opts);
    expect(typed.error).toBeUndefined();
    expect(typed.scalar).toBe(2);
  });

  it('buckets event-backed aggregates by {month}', async () => {
    const events: EventRecord[] = [
      {
        id: 'ev-1',
        resultId: 'res-1',
        noteId: janNote.id,
        blockId: 'b1',
        blockVersion: 1,
        timestamp: Date.UTC(2026, 0, 12, 12, 0, 0),
        grain: 'summary',
        outputType: 'analytics',
        metrics: [{ type: 'totalVolume', value: 1000, unit: 'kg', metadata: { canonicalKey: 'totalVolume' } }],
      },
      {
        id: 'ev-2',
        resultId: 'res-2',
        noteId: marNote.id,
        blockId: 'b2',
        blockVersion: 1,
        timestamp: Date.UTC(2026, 2, 12, 12, 0, 0),
        grain: 'summary',
        outputType: 'analytics',
        metrics: [{ type: 'totalVolume', value: 1500, unit: 'kg', metadata: { canonicalKey: 'totalVolume' } }],
      },
    ];
    const qs = makeNoteQueryService([janNote, marNote], events);
    const opts = { context: { instant: Date.UTC(2026, 3, 1, 12, 0, 0), timeZone: 'UTC' } };

    const monthly = await qs.runQuery('sum:totalVolume{} by {month} from 2026-01-01 to 2026-03-31', opts);
    expect(monthly.error).toBeUndefined();
    expect(monthly.series[0]!.points.map((p) => p.value)).toEqual([1000, 0, 1500]);
  });

  it('excludes entity-catalog rows (efforts, equipment, guides, dashboards) from unscoped :note{} and count:note{} by {week} (WW-094)', async () => {
    const effortRow: Note = {
      id: 'effort-squat',
      title: 'Back Squat',
      rawContent: '# Back Squat\n',
      blocks: {},
      createdAt: 3100,
      sourceRevision: 1,
      type: 'note',
      sourceId: 'efforts',
      sourcePath: 'markdown/efforts/back-squat.md',
      seedOrigin: 'seed',
    };
    const guideRow: Note = {
      id: 'guide-intro',
      title: 'Intro Guide',
      rawContent: '# Intro\n',
      blocks: {},
      createdAt: 3100,
      sourceRevision: 1,
      type: 'note',
      sourceId: 'guides:intro',
      sourcePath: 'markdown/canvas/intro.md',
      seedOrigin: 'seed',
    };
    const equipRow: Note = {
      id: 'equip-kb',
      title: 'Kettlebell',
      rawContent: '# Kettlebell\n',
      blocks: {},
      createdAt: 3100,
      sourceRevision: 1,
      type: 'note',
      sourceId: 'equipment',
      sourcePath: 'markdown/equipment/kettlebell.md',
      seedOrigin: 'seed',
    };
    const dashRow: Note = {
      id: 'dash-overview',
      title: 'Overview',
      rawContent: '# Overview\n',
      blocks: {},
      createdAt: 3100,
      sourceRevision: 1,
      type: 'dashboard',
      sourceId: 'dashboards',
      sourcePath: 'markdown/dashboards/overview.md',
      seedOrigin: 'seed',
    };

    const qs = makeNoteQueryService([janNote, marNote, effortRow, guideRow, equipRow, dashRow]);
    const opts = { context: { instant: Date.UTC(2026, 3, 1, 12, 0, 0), timeZone: 'UTC' } };

    const findRes = await qs.runFind(parseQuery(':note{}') as Parameters<QueryService['runFind']>[0]);
    expect(findRes.notes.map((n) => n.id).sort()).toEqual(['note-jan-1', 'note-mar-1']);

    const countScalar = await qs.runQuery('count:note{}', opts);
    expect(countScalar.scalar).toBe(2);

    const byWeek = await qs.runQuery('count:note{} by {week}', opts);
    expect(byWeek.error).toBeUndefined();
    const total = byWeek.series[0]!.points.reduce((sum, p) => sum + p.value, 0);
    expect(total).toBe(2);
    // Explicit source opt-in still accesses catalog rows
    const efforts = await qs.runFind(parseQuery(':note{source:efforts}') as Parameters<QueryService['runFind']>[0]);
    expect(efforts.notes.map((n) => n.id)).toEqual(['effort-squat']);
  });

  it('never buckets sentinel/epoch createdAt notes into 1969/1970 under count:note{} by {week} (WW-149)', async () => {
    const legacyEpochNote: Note = {
      id: 'legacy-epoch-1',
      title: 'Undated Legacy Note',
      rawContent: '# Legacy\n',
      blocks: {},
      createdAt: 3100, // legacy manifest.version sentinel
      sourceRevision: 1,
      type: 'note',
      seedOrigin: 'user',
    };
    const qs = makeNoteQueryService([janNote, legacyEpochNote]);
    const opts = { context: { instant: Date.UTC(2026, 1, 1, 12, 0, 0), timeZone: 'UTC' } };

    // Ungrouped scalar still counts every matched note honestly
    const scalar = await qs.runQuery('count:note{}', opts);
    expect(scalar.scalar).toBe(2);

    // Temporally grouped query never produces a 1969/1970 bucket and honestly reports excludedUndated
    const byWeek = await qs.runQuery('count:note{} by {week}', opts);
    expect(byWeek.error).toBeUndefined();
    expect(byWeek.series[0]!.points.length).toBe(1);
    expect(byWeek.series[0]!.points[0]!.ts).toBeGreaterThanOrEqual(Date.UTC(2026, 0, 1));
    expect(byWeek.stages.excludedUndated).toBe(1);
  });

  it('excludes notebook landing containers from :note{} (WW-168) and reports excludedCatalog counts (WW-162 / WW-149)', async () => {
    const customLanding: Note = {
      id: 'notebook/custom',
      title: 'Custom',
      rawContent: '# Custom\n',
      blocks: {},
      createdAt: Date.UTC(2026, 0, 10, 12, 0, 0),
      sourceRevision: 1,
      type: 'note',
      notebookId: 'notebook/custom',
      seedOrigin: 'user',
    };
    const effortRow: Note = {
      id: 'effort-burpee',
      title: 'Burpee',
      rawContent: '# Burpee\n',
      blocks: {},
      createdAt: 3100,
      sourceRevision: 1,
      type: 'note',
      sourceId: 'efforts',
      sourcePath: 'markdown/efforts/burpee.md',
      seedOrigin: 'seed',
    };
    const qs = makeNoteQueryService([janNote, customLanding, effortRow]);
    const opts = { context: { instant: Date.UTC(2026, 3, 1, 12, 0, 0), timeZone: 'UTC' } };

    const findRes = await qs.runFind(parseQuery(':note{}') as Parameters<QueryService['runFind']>[0]);
    expect(findRes.notes.map((n) => n.id)).toEqual(['note-jan-1']);
    expect(findRes.excludedCatalogCount).toBe(1);

    const byWeek = await qs.runQuery('count:note{} by {week}', opts);
    expect(byWeek.stages.excludedCatalog).toBe(1);
  });

  it('WW-229: discloses excluded playground/sample notes honestly alongside excludedCatalogCount on unscoped :note{}', async () => {
    const samplePlaygroundNote: Note = {
      id: 'sample-note-1',
      title: 'Sample Fran',
      rawContent: '# Sample Fran\n',
      blocks: {},
      createdAt: Date.UTC(2026, 0, 15, 12, 0, 0),
      sourceRevision: 1,
      type: 'playground',
      tags: ['sample'],
    };
    const effortRow: Note = {
      id: 'effort-burpee',
      title: 'Burpee',
      rawContent: '# Burpee\n',
      blocks: {},
      createdAt: 3100,
      sourceRevision: 1,
      type: 'note',
      sourceId: 'efforts',
      sourcePath: 'markdown/efforts/burpee.md',
      seedOrigin: 'seed',
    };
    const qs = makeNoteQueryService([janNote, samplePlaygroundNote, effortRow]);
    const opts = { context: { instant: Date.UTC(2026, 3, 1, 12, 0, 0), timeZone: 'UTC' } };

    const findRes = await qs.runFind(parseQuery(':note{}') as Parameters<QueryService['runFind']>[0]);
    expect(findRes.notes.map((n) => n.id)).toEqual(['note-jan-1']);
    expect(findRes.excludedCatalogCount).toBe(1);
    expect(findRes.excludedPlaygroundCount).toBe(1);

    const byWeek = await qs.runQuery('count:note{} by {week}', opts);
    expect(byWeek.stages.excludedCatalog).toBe(1);
    expect(byWeek.stages.excludedPlayground).toBe(1);

    // Explicit :playground{} opt-in returns playground/sample notes with zero excludedPlaygroundCount
    const pgRes = await qs.runFind(parseQuery(':playground{}') as Parameters<QueryService['runFind']>[0]);
    expect(pgRes.notes.map((n) => n.id)).toEqual(['sample-note-1']);
    expect(pgRes.excludedPlaygroundCount).toBeUndefined();
  });

  it('WW-229: reports identical excludedCatalogCount and excludedPlaygroundCount on queryDomain-backed stores as getAllNotes', async () => {
    const samplePlaygroundNote: Note = {
      id: 'sample-note-1',
      title: 'Sample Fran',
      rawContent: '# Sample Fran\n',
      blocks: {},
      createdAt: Date.UTC(2026, 0, 15, 12, 0, 0),
      sourceRevision: 1,
      type: 'playground',
      tags: ['sample'],
    };
    const effortRow: Note = {
      id: 'effort-burpee',
      title: 'Burpee',
      rawContent: '# Burpee\n',
      blocks: {},
      createdAt: 3100,
      sourceRevision: 1,
      type: 'note',
      sourceId: 'efforts',
      sourcePath: 'markdown/efforts/burpee.md',
      seedOrigin: 'seed',
    };
    const equipmentRow: Note = {
      id: 'equip-kb',
      title: 'Kettlebell',
      rawContent: '# Kettlebell\n',
      blocks: {},
      createdAt: 3200,
      sourceRevision: 1,
      type: 'note',
      sourceId: 'equipment',
      sourcePath: 'markdown/equipment/kb.md',
      seedOrigin: 'seed',
    };
    const allNotes = [janNote, samplePlaygroundNote, effortRow, equipmentRow];

    const localQs = makeNoteQueryService(allNotes);

    let domainCalls = 0;
    const domainQs = new QueryService({
      eventStore: {
        getEventsByTimeRange: async () => [],
        getEventsByResult: async () => [],
        getEventsForNote: async () => [],
        getEventsByContent: async () => [],
        scanAll: async () => [],
        appendEvents: async () => {},
        finalizeSummaries: async () => {},
        deleteEvents: async () => {},
      },
      noteStore: {
        getAllNotes: async () => allNotes,
        getNoteIdsForTag: async () => new Set<string>(),
        getNoteTagLabels: async () => [],
        queryDomain: async (req) => {
          domainCalls++;
          let rows = [...allNotes];
          for (const pred of req.selection ?? []) {
            if (pred.field === 'source') {
              const wanted = new Set(pred.values);
              rows = rows.filter((n) => {
                const hit = Boolean(n.sourceId && wanted.has(n.sourceId));
                return pred.negate ? !hit : hit;
              });
            } else if (pred.field === 'type') {
              const wanted = new Set(pred.values);
              rows = rows.filter((n) => {
                const hit = Boolean(n.type && wanted.has(n.type));
                return pred.negate ? !hit : hit;
              });
            }
          }
          const selectedCount = rows.length;
          const offset = req.offset ?? 0;
          const sliced = req.limit !== undefined ? rows.slice(offset, offset + req.limit) : rows.slice(offset);
          return {
            plan: 'notes' as const,
            projectionVersion: 1,
            selectedCount,
            matchedCount: rows.length,
            rows: sliced,
          };
        },
      },
    });

    const parsed = parseQuery(':note{}') as Parameters<QueryService['runFind']>[0];
    const localFind = await localQs.runFind(parsed);
    const domainFind = await domainQs.runFind(parsed);

    expect(domainCalls).toBe(1);
    expect(domainFind.notes.map((n) => n.id)).toEqual(localFind.notes.map((n) => n.id));
    expect(domainFind.stages?.selected).toBe(localFind.stages?.selected);
    expect(domainFind.excludedCatalogCount).toBe(localFind.excludedCatalogCount);
    expect(domainFind.excludedCatalogCount).toBe(2);
    expect(domainFind.excludedPlaygroundCount).toBe(localFind.excludedPlaygroundCount);
    expect(domainFind.excludedPlaygroundCount).toBe(1);

    // Explicit catalog drill-in query returns both catalog rows and reports no catalog exclusion
    const catalogFind = await domainQs.runFind(
      parseQuery(':note{source:efforts,equipment,dashboards,guides}') as Parameters<QueryService['runFind']>[0],
    );
    expect(catalogFind.notes.map((n) => n.id).sort()).toEqual(['effort-burpee', 'equip-kb']);
    expect(catalogFind.excludedCatalogCount).toBeUndefined();
  });
});

