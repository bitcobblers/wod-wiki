/**
 * wqlEdits — app-side structural WQL edits over the engine's parse/serialize
 * surface: parse to the AST, mutate the one targeted field, emit through the
 * serializer. Kind/target pivots and occurrence-level filter edits live in
 * the shared composer (resolveQueryDraft/editQueryClause); this module keeps
 * only the stream host's scope/time/filter-clear helpers and the explorer's
 * metric edit.
 *
 * Every edit is total: unparseable input is returned unchanged, so a
 * transient invalid draft is never destroyed by a structural edit.
 */
import {
  parseQuery,
  serialize,
  isAggregateQuery,
  isFindQuery,
  type AnyParsedQuery,
} from '@bitcobblers/wod-wiki-engine';
import { editQueryClause } from '@bitcobblers/wod-wiki-ui';

/** Content targets that carry a Where-stored storage scope. */
const SCOPED_TARGETS = new Set(['note', 'block']);

const CONTENT_FILTER_KEYS: Record<string, true> = {
  source: true,
  tags: true,
  notebook: true,
  text: true,
  type: true,
  has: true,
};

/** The query's Where-stored scope (the single non-negated `source:` filter
 *  value) or null when the query is all-sources, not a scoped content find,
 *  or carries anything the scope picker cannot represent (multi-value or
 *  negated scope). Type filters are separate from scope and never infer
 *  one. The composer's radio/heading state for the storage scope. */
export function scopeOfQuery(query: string): string | null {
  const parsed = parseQuery(query);
  if (parsed.error || !isFindQuery(parsed) || !SCOPED_TARGETS.has(parsed.target)) return null;
  const sf = parsed.filters.find((f) => f.key === 'source' && !f.negate);
  if (!sf || sf.values.length !== 1 || sf.values[0].value === 'all') return null;
  return sf.values[0].value;
}

/** Set or clear the Where-stored scope (`source:` filter) on a scoped
 *  content find. A targeted occurrence edit through the shared
 *  `editQueryClause`: the FIRST actual source occurrence is replaced (or
 *  spliced when clearing) in place; sibling filters, window, grouping, pipes
 *  and join survive, and queries needing Edit WQL are returned unchanged.
 *  Notebooks is the canonical `source:notebooks` storage scope — never
 *  `source:page` + `type:note` (storage identities keep their `notebook:`
 *  prefixes). Other targets/kinds are returned
 *  unchanged: scope is not a target pivot. */
export function setScopeFilter(query: string, scope: string | null): string {
  const parsed = parseQuery(query);
  if (parsed.error || !isFindQuery(parsed) || !SCOPED_TARGETS.has(parsed.target)) return query;
  const index = parsed.filters.findIndex((f) => f.key === 'source' && !f.negate);
  return editQueryClause(
    query,
    {
      id: 'stream-scope',
      type: 'source',
      label: 'Where stored',
      value: scopeOfQuery(query) ?? 'all',
      ...(index >= 0 ? { filterIndex: index } : {}),
    },
    scope?.trim() || 'all',
  ).wql;
}

/** Set an aggregate's metric, or promote a content list to a weekly metric
 *  chart. Fact filters stay on the aggregate; content filters move into a
 *  cross-store join. Non-note source heads also keep an explicit join so
 *  journal/segment scope is not broadened by the promotion. */
export function setMetricQuery(query: string, metric: string): string {
  const parsed = parseQuery(query);
  if (parsed.error) return query;
  if (isAggregateQuery(parsed)) {
    const nextAgg = metric === 'note' ? 'count' : parsed.agg;
    return serialize({ ...parsed, agg: nextAgg, metric });
  }
  if (!isFindQuery(parsed)) return query;

  const sourceHead = /^:(journal|notebooks|playground)(?:[{\s]|$)/.exec(query.trim())?.[1];
  const contentFilters = parsed.filters.filter((filter) => {
    if (!CONTENT_FILTER_KEYS[filter.key]) return false;
    if (sourceHead && filter.key === 'source' && filter.values.length === 1 && filter.values[0].value === sourceHead) {
      return false;
    }
    return true;
  });
  const factFilters = parsed.filters.filter((filter) => !CONTENT_FILTER_KEYS[filter.key]);
  return serialize({
    family: 'aggregate',
    raw: '',
    agg: metric === 'note' ? 'count' : 'sum',
    metric,
    filters: factFilters,
    groupBy: ['week'],
    window: parsed.window,
    ...(contentFilters.length > 0 || sourceHead || parsed.target !== 'note'
      ? { join: { target: sourceHead ?? parsed.target, filters: contentFilters } }
      : {}),
  })
    .replace(/ where :(journal|notebooks|playground)$/, ' where :$1{}');
}

/** Drop the time-selection window. */
export function withoutWindow(query: string): string {
  const parsed = parseQuery(query);
  if (parsed.error) return query;
  return serialize({ ...parsed, window: undefined } as AnyParsedQuery);
}

/**
 * Set or replace the query's time-selection window (e.g. `'last 4w'`,
 * `'from 2026-04-01 to 2026-04-30'`), or drop it when `windowClause` is null/empty.
 * Preserves filters, grouping, display unit, joins, and presentation pipes.
 * Unparseable queries or invalid window clauses return `query` unchanged.
 */
export function withWindow(query: string, windowClause: string | null): string {
  const parsed = parseQuery(query);
  if (parsed.error || parsed.family === 'pipeline') return query;
  const trimmed = windowClause?.trim() ?? '';
  if (!trimmed) {
    return serialize({ ...parsed, window: undefined } as AnyParsedQuery);
  }
  const probe = parseQuery(`:note{} ${trimmed}`);
  if (probe.error || !isFindQuery(probe) || !probe.window) return query;
  return serialize({ ...parsed, window: probe.window } as AnyParsedQuery);
}

/**
 * Build a civil-date WQL range window for a `YYYY-MM` month key
 * (e.g. `'2026-02'` -> `'from 2026-02-01 to 2026-02-28'`).
 * Returns null for invalid month strings.
 */
export function monthWindowClause(yyyyMm: string): string | null {
  const match = /^(\d{4})-(\d{2})$/.exec(yyyyMm.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) return null;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const mm = String(month).padStart(2, '0');
  const dd = String(lastDay).padStart(2, '0');
  return `from ${year}-${mm}-01 to ${year}-${mm}-${dd}`;
}

/** Format a local Date as `YYYY-MM` (matching CalendarAgendaView / CalendarPlannerView). */
export function currentMonthKey(now: Date = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

/** Point the query's grouping at one dimension (View ▸ Arrange-cards-by
 *  write-through: the WQL line, URL and grid follow the dialog). Replaces
 *  any existing `by {}`; unparseable input is returned unchanged — the
 *  caller falls back to the per-route view setting. */
export function withGroupBy(query: string, dimension: string): string {
  const parsed = parseQuery(query);
  if (parsed.error || parsed.family === 'pipeline') return query;
  return serialize({ ...parsed, groupBy: [dimension] });
}
