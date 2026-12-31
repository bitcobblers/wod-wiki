import { afterEach, describe, expect, it } from 'vitest';
import { parseQuery, type FindQueryResult, type ParsedFindQuery, type ParsedRowsQuery, type RowsQueryResult } from '@bitcobblers/wod-wiki-engine';
import type { IEffort } from '@bitcobblers/wod-wiki-wql';
import type { Note } from '@/types/storage';
import { InMemoryStorage, resetStorageForTesting, setStorageForTesting } from '@/services/storage';
import { StreamQueryEngine, type StreamQueryService } from '../../app/lib/entrySearch';
import { groupEntriesByDimension } from '../../app/lib/entryGrouping';

afterEach(() => {
  resetStorageForTesting();
});

describe('WW-378 — cloned effort notes inherit registry discipline in :effort stream', () => {
  it('maps a cloned note-backed effort under Strength with discipline chip metadata', async () => {
    setStorageForTesting(new InMemoryStorage());

    const cloneNote: Note = {
      id: 'effort/back-squat-custom',
      title: 'Back Squat Custom',
      rawContent: 'Back squat custom clone',
      sourceRevision: 1,
      blocks: {},
      createdAt: 1,
      sourceId: 'efforts',
      sourcePath: 'effort/back-squat-custom',
    };
    const registryEffort: IEffort = {
      id: 'eff-custom',
      slug: 'back-squat-custom',
      label: 'Back Squat Custom',
      ownerNoteId: 'effort/back-squat-custom',
      aliases: [],
      baseAttributes: { discipline: 'strength', met: 6, intensityTier: 'high' },
      registrySource: 'bundled',
    };
    const service: StreamQueryService = {
      runFind: async (parsed: ParsedFindQuery): Promise<FindQueryResult> => ({
        parsed, notes: [cloneNote], blocks: [], efforts: [registryEffort], stages: { selected: 1, matched: 1 },
      }),
      runFindEffort: async (parsed: ParsedFindQuery): Promise<FindQueryResult> => ({
        parsed, notes: [cloneNote], blocks: [], efforts: [registryEffort], stages: { selected: 1, matched: 1 },
      }),
      runRows: async (parsed: ParsedRowsQuery): Promise<RowsQueryResult> => ({ parsed, runs: [] }),
    };

    const engine = new StreamQueryEngine({ service });
    expect(parseQuery(':effort in all').error).toBeUndefined();
    const entries = await engine.query(':effort in all');
    expect(entries).toHaveLength(1);
    expect(entries[0]!.id).toBe('effort/back-squat-custom');
    expect(entries[0]!.sourcePath).toBe('effort/back-squat-custom');
    expect(entries[0]!.effort?.discipline).toBe('strength');

    const groups = groupEntriesByDimension(entries, 'discipline');
    expect(groups.map(g => g.label)).toEqual(['Strength']);
    expect(groups[0]!.entries.map(e => e.id)).toEqual(['effort/back-squat-custom']);
  });
});
