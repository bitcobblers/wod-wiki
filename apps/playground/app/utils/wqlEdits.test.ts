/**
 * wqlEdits — app-side structural WQL edits over the engine's parse/serialize
 * surface. These cover the stream host's scope/time/filter-clear helpers and
 * the explorer's metric edit; kind/target pivots and occurrence-level filter
 * edits live in the shared composer (resolveQueryDraft/editQueryClause).
 */
import { describe, expect, it } from 'bun:test';
import { parseQuery, isFindQuery } from '@bitcobblers/wod-wiki-engine';
import {
  scopeOfQuery,
  setScopeFilter,
  setMetricQuery,
  withoutWindow,
  withWindow,
  monthWindowClause,
} from '../lib/wqlEdits';

describe('scopeOfQuery', () => {
  it('reads the canonical Where-stored scope from the source filter', () => {
    expect(scopeOfQuery(':note last 2w')).toBeNull();
    expect(scopeOfQuery(':note{source:journal}')).toBe('journal');
    expect(scopeOfQuery(':note{source:notebooks,tags:pr} last 2w')).toBe('notebooks');
    expect(scopeOfQuery(':note{source:playground} last 4w')).toBe('playground');
    expect(scopeOfQuery(':block{source:journal}')).toBe('journal');
  });

  it('is null for non-scoped targets, aggregates and unrepresentable scopes', () => {
    expect(scopeOfQuery(':effort{source:journal}')).toBeNull();
    expect(scopeOfQuery(':session{result:abc-123}')).toBeNull();
    expect(scopeOfQuery('sum:totalVolume{} by {week}')).toBeNull();
    expect(scopeOfQuery(':note{!source:journal}')).toBeNull();
    expect(scopeOfQuery(':note{source:journal|guides}')).toBeNull();
    expect(scopeOfQuery('not a query')).toBeNull();
  });
});

describe('setScopeFilter', () => {
  it('sets the scope on an all-sources query, keeping filters and window', () => {
    expect(setScopeFilter(':note{text:"fran",tags:pr} last 2w', 'journal')).toBe(
      ':note{text:fran,tags:pr,source:journal} last 2w',    );
  });

  it('replaces the first source occurrence in place and preserves every other clause', () => {
    expect(setScopeFilter(':note{source:guides,tags:pr} by {tag} last 8w', 'notebooks')).toBe(
      ':note{source:notebooks,tags:pr} by {tag} last 8w',    );
  });

  it('does not merge or drop a second source occurrence', () => {
    expect(setScopeFilter(':note{source:journal,text:"fran",source:guides}', 'notebooks')).toBe(
      ':note{source:notebooks,text:fran,source:guides}',    );
  });

  it('emits the canonical source:notebooks scope — never source:page', () => {
    const next = setScopeFilter(':note{tags:pr} last 2w', 'notebooks');
    expect(next).toBe(':note{tags:pr,source:notebooks} last 2w');
    expect(next).not.toContain('source:page');
    expect(next).not.toContain('type:collection');
  });

  it('clears the scope occurrence without touching the rest', () => {
    // Semantic: the source filter is gone, the tag filter and window stay.
    const cleared = parseQuery(setScopeFilter(':note{source:journal,tags:pr} last 8w', null) ?? '');
    expect(isFindQuery(cleared)).toBe(true);
    if (isFindQuery(cleared)) {
      expect(cleared.filters.filter((f) => f.key === 'source')).toHaveLength(0);
      expect(cleared.filters.some((f) => f.key === 'tags' && f.values.some((v) => v.value === 'pr'))).toBe(true);
      expect(cleared.window).toEqual({ kind: 'relative', size: 8, unit: 'w' });
    }
    const clearedBare = parseQuery(setScopeFilter(':note{source:journal,tags:pr}', '') ?? '');
    expect(isFindQuery(clearedBare)).toBe(true);
    if (isFindQuery(clearedBare)) {
      expect(clearedBare.filters.filter((f) => f.key === 'source')).toHaveLength(0);
      expect(clearedBare.filters.some((f) => f.key === 'tags')).toBe(true);
    }
  });

  it('edits block scopes like note scopes', () => {
    expect(setScopeFilter(':block{text:"cindy"}', 'notebooks')).toBe(
      ':block{text:cindy,source:notebooks}',
    );
  });

  it('leaves other targets, aggregates and unparseable text untouched', () => {
    expect(setScopeFilter(':effort{discipline:strength}', 'journal')).toBe(
      ':effort{discipline:strength}',
    );
    expect(setScopeFilter(':session{} last 4w', 'journal')).toBe(':session{} last 4w');
    expect(setScopeFilter('sum:totalVolume{} by {week}', 'journal')).toBe('sum:totalVolume{} by {week}');
    expect(setScopeFilter('not a query', 'journal')).toBe('not a query');
  });
});

describe('setMetricQuery', () => {
  it('sets the metric on an aggregate, keeping the head and window', () => {
    expect(setMetricQuery('sum:totalVolume{} by {week} last 6w', 'tis')).toBe(
      'sum:tis{} by {week} last 6w',
    );
  });

  it('promotes fact-filtered lists without losing their window', () => {
    expect(setMetricQuery(':note{effort:back-squat} last 8w', 'totalVolume')).toBe(
      'sum:totalVolume{effort:back-squat} by {week} last 8w',
    );
  });

  it('moves content filters into a join and preserves non-note scope', () => {
    expect(setMetricQuery(':note{tags:pr,source:journal} last 8w', 'totalVolume')).toBe(
      'sum:totalVolume{} by {week} last 8w where :note{tags:pr,source:journal}',
    );
    expect(setMetricQuery(':journal{effort:back-squat}', 'totalVolume')).toBe(
      'sum:totalVolume{effort:back-squat} by {week} where :journal{}',
    );
  });

  it('splits mixed filters and drops presentation pipes', () => {
    expect(setMetricQuery(':note{effort:back-squat,tags:pr} | limit 5', 'tis')).toBe(
      'sum:tis{effort:back-squat} by {week} where :note{tags:pr}',
    );
  });

  it('returns unparseable input untouched', () => {
    expect(setMetricQuery('not a query', 'tis')).toBe('not a query');
  });
});

describe('withoutWindow', () => {
  it('drops the window', () => {
    expect(withoutWindow(':note{tags:pr} last 8w')).toBe(':note{tags:pr}');
  });
});

describe('withWindow & monthWindowClause', () => {
  it('sets, replaces, and clears the window while preserving filters, grouping, and pipes', () => {
    expect(withWindow(':note{tags:strength} by {date} | limit 10', 'last 4w')).toBe(
      ':note{tags:strength} by {date} last 4w | limit 10',
    );
    expect(
      withWindow(':note{tags:strength} by {date} last 4w', 'from 2026-04-01 to 2026-04-30'),
    ).toBe(':note{tags:strength} by {date} from 2026-04-01 to 2026-04-30');
    expect(withWindow(':note{tags:strength} from 2026-04-01 to 2026-04-30', null)).toBe(
      ':note{tags:strength}',
    );
  });

  it('returns unparseable queries or invalid window clauses unchanged', () => {
    expect(withWindow('not a query (((', 'last 4w')).toBe('not a query (((');
    expect(withWindow(':note{tags:pr}', 'bogus window')).toBe(':note{tags:pr}');
  });

  it('computes accurate civil-date month range clauses including leap years', () => {
    expect(monthWindowClause('2026-04')).toBe('from 2026-04-01 to 2026-04-30');
    expect(monthWindowClause('2026-02')).toBe('from 2026-02-01 to 2026-02-28');
    expect(monthWindowClause('2024-02')).toBe('from 2024-02-01 to 2024-02-29');
    expect(monthWindowClause('2026-13')).toBeNull();
    expect(monthWindowClause('invalid')).toBeNull();
  });
});
