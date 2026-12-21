/**
 * QueryObjectBuilder — Unified Recipe-first progressive query object builder
 * across `bar`, `inline`, and `studio` densities.
 *
 * Architectural boundary:
 *   - **WQL** (`query` / `series[].query`) owns search & data selection via
 *     `<WqlComposer />` and pure AST operations (zero regex string surgery).
 *   - **YAML** (`QueryBlockObject`) owns presentation, titles, multi-series
 *     layers, formulas, goals, table columns, sorting, and grid spans via
 *     `parseQueryBlock` / `serializeQueryBlock`.
 *
 * Progressive Disclosure (Two-Tier Lens Composer):
 *   1. **Simple Mode (default)** — Live Preview at the top, Quick Recipes (≤4),
 *      compact "What to measure" sentence, Time Range & Scope (`Follow page` vs
 *      `Override on this widget` `4w / 8w / 16w / All`), ONE filtered Chart style
 *      picker, and an editable Title.
 *   2. **Advanced disclosure** — One collapsed `<details>` ("Advanced (WQL,
 *      Layers, Columns & Layout)") housing `WqlComposer` + YAML preview, token
 *      chips, full chart-type selector, multi-series layers/formulas, table
 *      columns/sort, grid span, coaching question, and goal parameters.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Activity,
  BarChart3,
  ChevronRight,
  Hash,
  LineChart as LineChartIcon,
  List,
  Table2,
  Target,
} from 'lucide-react';
import {
  DASHBOARD_WIDGET_TYPES,
  isDashboardWidgetType,
  isFindQuery,
  isPipelineQuery,
  parseDocument,
  parseQuery,
  queryBlockAttributes,
  queryBlockToDocumentText,
  serialize,
  serializeQueryBlock,
  SharedQueryDocumentRunner,
  substituteTokens,
  unknownTokensMessage,
  type AnyParsedQuery,
  type PageSourceEntry,
  type ParsedAggregateQuery,
  type QueryBlockObject,
  type QuerySeriesSpec,
  type QuerySortSpec,
  type QueryViewKind,
  type QueryWindow,
  type ScalarOrParam,
} from '@bitcobblers/wod-wiki-wql';
import type { QueryExecutor } from '../contracts/query';
import { cn } from '../utils/cn';
import { WidgetChart } from '../widgets/WidgetChart';
import {
  createExecutorDocumentHost,
  outputsToRunResult,
  type WidgetRunResult,
} from '../widgets/chartData';
import { bindTokenParamIntoWql, isGoalTokenName } from './queryAst';
import { GROUPBY_OPTIONS } from './queryClauses';
import { WqlComposer } from './WqlComposer';

export type QueryObjectBuilderDensity = 'bar' | 'inline' | 'studio';

export interface QueryObjectValidationState {
  valid: boolean;
  error?: string;
}

export interface WidgetRecipe {
  id: string;
  label: string;
  description?: string;
  /** Produce the next `QueryBlockObject` when this recipe chip is selected. */
  apply: (current: QueryBlockObject) => QueryBlockObject;
}

export interface QueryObjectBuilderProps {
  value: QueryBlockObject;
  onChange: (next: QueryBlockObject) => void;
  density: QueryObjectBuilderDensity;
  readOnly?: boolean;
  executor?: QueryExecutor;
  tokenValues?: Record<string, string>;
  /** Contextual `@session` / `@block` / `@notebook` / `@note` datasets for faithful live preview. */
  pageSources?: ReadonlyMap<string, PageSourceEntry>;
  preferredUnit?: string;
  rangeStart?: number;
  rangeEnd?: number;
  preferredChoices?: readonly string[];
  /** Optional contextual starter recipes (defaults to 4 coaching recipes; pass `[]` to hide). */
  recipes?: readonly WidgetRecipe[];
  /** Optional destination banner (e.g. "Adding to: Back Squat"). */
  targetLabel?: string;
  /** Optional read-only data source banner for studio mode (Explorer -> Dashboard). */
  subsetQuery?: string | null;
  /** Optional destination slot rendered below live preview in studio mode. */
  destination?: ReactNode;
  /** Optional override for whether the Advanced disclosure starts open. */
  defaultAdvancedOpen?: boolean;
  /** Optional override for whether the YAML preview inside Advanced starts visible. */
  defaultShowYaml?: boolean;
  /** Optional custom `data-testid` for the Advanced disclosure summary toggle. */
  advancedToggleTestId?: string;
  onValidationChange?: (state: QueryObjectValidationState) => void;
  onSubmit?: (next: QueryBlockObject) => void;
  actionLabel?: string;
  className?: string;
}

const SPAN_OPTIONS: readonly { label: string; span?: 1 | 2 | 4 | 'full' }[] = [
  { label: 'Auto', span: undefined },
  { label: '1 col', span: 1 },
  { label: '2 cols', span: 2 },
  { label: '4 cols', span: 4 },
  { label: 'Full row', span: 'full' },
];

const OVERRIDE_WINDOW_OPTIONS: readonly {
  id: '4w' | '8w' | '16w' | 'all';
  label: string;
  window: QueryWindow | undefined;
}[] = [
  { id: '4w', label: '4w', window: { kind: 'relative', size: 4, unit: 'w' } },
  { id: '8w', label: '8w', window: { kind: 'relative', size: 8, unit: 'w' } },
  { id: '16w', label: '16w', window: { kind: 'relative', size: 16, unit: 'w' } },
  { id: 'all', label: 'All', window: undefined },
];

interface ChartStyleOption {
  id: QueryViewKind;
  label: string;
  icon: typeof LineChartIcon;
}

const AGGREGATE_PRIMARY_CHART_STYLES: readonly ChartStyleOption[] = [
  { id: 'timeseries', label: 'Trend Line', icon: LineChartIcon },
  { id: 'bar', label: 'Bar', icon: BarChart3 },
  { id: 'value', label: 'KPI', icon: Hash },
  { id: 'table', label: 'Table', icon: Table2 },
];

const GOAL_RING_STYLE: ChartStyleOption = {
  id: 'goal-rings',
  label: 'Goal Ring',
  icon: Target,
};

const AGGREGATE_CHART_STYLES: readonly ChartStyleOption[] = [
  ...AGGREGATE_PRIMARY_CHART_STYLES.slice(0, 3),
  GOAL_RING_STYLE,
  AGGREGATE_PRIMARY_CHART_STYLES[3]!,
];

const FIND_CHART_STYLES: readonly ChartStyleOption[] = [
  { id: 'table', label: 'Table', icon: Table2 },
  { id: 'list', label: 'List', icon: List },
];

const SESSION_FIND_CHART_STYLES: readonly ChartStyleOption[] = [
  { id: 'table', label: 'Table', icon: Table2 },
  { id: 'list', label: 'List', icon: List },
  { id: 'summary', label: 'Summary', icon: Activity },
];

const SENTENCE_METRICS = ['totalVolume', 'reps', 'tis', 'calc.e1rm'];
const METRIC_DISPLAY_LABELS: Record<string, string> = {
  totalVolume: 'Total Volume',
  reps: 'Total Reps',
  tis: 'Intensity (TIS)',
  'calc.e1rm': 'Est. 1RM',
  'calc.readiness': 'Readiness',
  elapsed: 'Duration',
  session: 'Sessions',
  distance: 'Distance',
  calories: 'Calories',
};
const METRIC_GLOSSES: Record<string, string> = {
  tis: 'TIS (Time in Sport) measures intensity-weighted active training minutes.',
  'calc.e1rm': 'Est. 1RM estimates your 1-rep max from logged load and reps.',
  'calc.readiness': 'Readiness tracks your daily recovery score (sleep, soreness, HRV).',
};
const SENTENCE_GROUPS = ['week', 'month', 'day', 'session', 'round', 'effort', 'equipment'];
const INTERNAL_WIDGET_ATTRIBUTES = new Set(['ignoreRange', 'range', 'ignoreScope']);
const BASELINE_PERIODS = [4, 12, 2] as const;
const PREVIEW_DEBOUNCE_MS = 300;

const SIMPLE_AGGREGATE_VIEWS = new Set<string>(AGGREGATE_CHART_STYLES.map((s) => s.id));
const SIMPLE_FIND_VIEWS = new Set<string>(SESSION_FIND_CHART_STYLES.map((s) => s.id));

// ── Pure QueryBlockObject AST Helpers ────────────────────────────────────────

export function primarySeriesOf(obj: QueryBlockObject): QuerySeriesSpec | undefined {
  return obj.series?.find((s) => Boolean(s.query)) ?? obj.series?.[0];
}

export function primaryQueryOf(obj: QueryBlockObject): string {
  return primarySeriesOf(obj)?.query ?? obj.query ?? '';
}

function collapseIfSingleSeries(series: readonly QuerySeriesSpec[]): Pick<QueryBlockObject, 'query' | 'series'> {
  if (series.length === 1) {
    const only = series[0]!;
    if (
      only.id === 'primary' &&
      only.query &&
      !only.formula &&
      !only.label &&
      !only.normalize &&
      !only.unit &&
      only.visible !== false
    ) {
      return { query: only.query, series: undefined };
    }
  }
  return { query: undefined, series: [...series] };
}

export function ensureSeriesList(obj: QueryBlockObject): QuerySeriesSpec[] {
  if (obj.series && obj.series.length > 0) return obj.series.map((s) => ({ ...s }));
  return [{ id: 'primary', query: (obj.query ?? 'sum:totalVolume{}').trim() }];
}

export function setPrimaryQueryOnObject(obj: QueryBlockObject, nextQuery: string): QueryBlockObject {
  if (obj.series && obj.series.length > 0) {
    const idx = obj.series.findIndex((s) => Boolean(s.query));
    const targetIdx = idx >= 0 ? idx : 0;
    const nextSeries = obj.series.map((s, i) => (i === targetIdx ? { ...s, query: nextQuery } : s));
    return { ...obj, ...collapseIfSingleSeries(nextSeries) };
  }
  return { ...obj, query: nextQuery };
}

function stripPipelineSink(ast: AnyParsedQuery): AnyParsedQuery {
  if (isPipelineQuery(ast) && ast.sink) {
    return { ...ast, sink: undefined };
  }
  return ast;
}

function extractWindowFromAst(ast: AnyParsedQuery): QueryWindow | undefined {
  if (ast.error) return undefined;
  if (isPipelineQuery(ast)) {
    const lastTransformWindow = ast.transforms.at(-1)?.window;
    if (lastTransformWindow) return lastTransformWindow;
    return ast.source.kind === 'query' ? ast.source.query.window : undefined;
  }
  return ast.window;
}

function setWindowOnWql(raw: string, nextWindow: QueryWindow | undefined): string {
  const ast = parseQuery(raw.trim());
  if (ast.error) return raw;
  if (isPipelineQuery(ast)) {
    if (ast.transforms.length > 0) {
      const lastIdx = ast.transforms.length - 1;
      const nextTransforms = ast.transforms.map((tr, idx) =>
        idx === lastIdx ? { ...tr, window: nextWindow } : tr,
      );
      const nextSource =
        nextWindow === undefined && ast.source.kind === 'query' && ast.source.query.window
          ? { kind: 'query' as const, query: { ...ast.source.query, window: undefined } }
          : ast.source;
      return serialize({ ...ast, source: nextSource, transforms: nextTransforms });
    }
    if (ast.source.kind === 'query') {
      return serialize({
        ...ast,
        source: { kind: 'query', query: { ...ast.source.query, window: nextWindow } },
      });
    }
    return raw;
  }
  return serialize({ ...ast, window: nextWindow });
}

/** Return the explicit window declared on a `QueryBlockObject` (YAML `window:` or primary WQL window). */
export function getWidgetWindowOf(obj: QueryBlockObject): QueryWindow | undefined {
  if (obj.window) return obj.window;
  return extractWindowFromAst(parseQuery(primaryQueryOf(obj).trim()));
}

/** True when the widget is pinned to All time (`ignoreRange: true` or `range: all`). */
export function isWidgetAllTimePinned(obj: QueryBlockObject): boolean {
  const attrs = obj.attributes;
  if (!attrs) return false;
  return attrs.ignoreRange === 'true' || attrs.range === 'all';
}

/** True when the widget opts out of dashboard scope inheritance (`ignoreScope: true`). */
export function isWidgetFilterLocked(obj: QueryBlockObject): boolean {
  return obj.attributes?.ignoreScope === 'true';
}

function updateWidgetAttributes(
  obj: QueryBlockObject,
  updater: (next: Record<string, string>) => void,
): QueryBlockObject {
  const nextAttrs: Record<string, string> = { ...(obj.attributes ?? {}) };
  updater(nextAttrs);
  return {
    ...obj,
    attributes: Object.keys(nextAttrs).length > 0 ? nextAttrs : undefined,
  };
}

/**
 * Write or clear the widget's explicit `window` clause cleanly across WQL/YAML.
 * - Pass a `QueryWindow` to lock to that fixed window (`4w`, `8w`, `16w`).
 * - Pass `undefined` with `{ pinAllTime: true }` to pin the widget to All time (`ignoreRange: true`).
 * - Pass `undefined` without `pinAllTime` to restore page-range inheritance (`Follow page`).
 */
export function setWidgetWindowOnObject(
  obj: QueryBlockObject,
  nextWindow: QueryWindow | undefined,
  options?: { pinAllTime?: boolean },
): QueryBlockObject {
  const withAttrs = updateWidgetAttributes(obj, (attrs) => {
    delete attrs.ignoreRange;
    delete attrs.range;
    if (options?.pinAllTime && nextWindow === undefined) {
      attrs.ignoreRange = 'true';
    }
  });
  const clearedTop: QueryBlockObject = { ...withAttrs, window: undefined };
  if (clearedTop.series && clearedTop.series.length > 0) {
    const nextSeries = clearedTop.series.map((s) =>
      s.query ? { ...s, query: setWindowOnWql(s.query, nextWindow) } : s,
    );
    return { ...clearedTop, ...collapseIfSingleSeries(nextSeries) };
  }
  const currentWql = clearedTop.query ?? '';
  if (!currentWql.trim()) return clearedTop;
  return { ...clearedTop, query: setWindowOnWql(currentWql, nextWindow) };
}

export function setWidgetFilterLockedOnObject(
  obj: QueryBlockObject,
  locked: boolean,
): QueryBlockObject {
  return updateWidgetAttributes(obj, (attrs) => {
    if (locked) {
      attrs.ignoreScope = 'true';
    } else {
      delete attrs.ignoreScope;
    }
  });
}

function windowPresetIdOf(
  win: QueryWindow | undefined,
  allTimePinned: boolean,
): 'follow' | '4w' | '8w' | '16w' | 'all' | 'custom' {
  if (allTimePinned && !win) return 'all';
  if (!win) return 'follow';
  if (win.kind === 'relative' && win.unit === 'w') {
    if (win.size === 4) return '4w';
    if (win.size === 8) return '8w';
    if (win.size === 16) return '16w';
  }
  return 'custom';
}

function formatWindowShort(win: QueryWindow): string {
  if (win.kind === 'relative') return `last ${win.size}${win.unit}`;
  if (win.kind === 'param') return `last $${win.param}${win.unit ? ` ${win.unit}` : ''}`;
  return win.end ? `${win.start} → ${win.end}` : `from ${win.start}`;
}

function buildRecipeQuery(baseWql: string, current: QueryBlockObject): string {
  const curParsed = parseQuery(primaryQueryOf(current).trim());
  if (!curParsed.error && !isPipelineQuery(curParsed)) {
    const hasSpreadScope = curParsed.filters.some((f) => f.kind === 'spreadParam' && f.param === 'scope');
    if (hasSpreadScope) {
      return bindTokenParamIntoWql(baseWql, 'scope');
    }
  }
  return baseWql;
}

export const DEFAULT_WIDGET_RECIPES: readonly WidgetRecipe[] = [
  {
    id: 'volume-over-time',
    label: 'Volume Over Time',
    description: 'Weekly tonnage trend',
    apply: (current) => ({
      ...current,
      view: 'timeseries',
      rawViewType: undefined,
      title: 'Volume Over Time',
      query: buildRecipeQuery('sum:totalVolume{} by {week}', current),
      series: undefined,
      window: undefined,
    }),
  },
  {
    id: 'pace-splits',
    label: 'Pace & Splits',
    description: 'Average split duration by week',
    apply: (current) => ({
      ...current,
      view: 'timeseries',
      rawViewType: undefined,
      title: 'Pace & Splits',
      query: buildRecipeQuery('avg:elapsed{} by {week}', current),
      series: undefined,
      window: undefined,
    }),
  },
  {
    id: 'pr-progression',
    label: 'PR Progression',
    description: 'Estimated 1RM peak over time',
    apply: (current) => ({
      ...current,
      view: 'timeseries',
      rawViewType: undefined,
      title: 'PR Progression',
      query: buildRecipeQuery('max:calc.e1rm{} by {week}', current),
      series: undefined,
      window: undefined,
    }),
  },
  {
    id: 'workout-consistency',
    label: 'Workout Consistency',
    description: 'Sessions completed per week',
    apply: (current) => ({
      ...current,
      view: 'bar',
      rawViewType: undefined,
      title: 'Workout Consistency',
      query: buildRecipeQuery('count:session{} by {week}', current),
      series: undefined,
      window: undefined,
    }),
  },
];

function mutateCalcAst(
  parsed: AnyParsedQuery,
  edit: { metric?: string; group?: string; rollupWeeks?: number },
): AnyParsedQuery | null {
  if (parsed.error) return null;
  if (parsed.family === 'aggregate') {
    const next: ParsedAggregateQuery = {
      ...parsed,
      ...(edit.metric ? { metric: edit.metric, metricParam: edit.metric.startsWith('$') ? edit.metric.slice(1) : undefined } : {}),
      ...(edit.group ? { groupBy: [edit.group] } : {}),
      ...(edit.rollupWeeks ? { rollup: { size: edit.rollupWeeks, unit: 'w' } } : {}),
    };
    return next;
  }
  if (isPipelineQuery(parsed) && parsed.transforms.length > 0) {
    const lastIdx = parsed.transforms.length - 1;
    const transforms = parsed.transforms.map((fn, idx) =>
      idx === lastIdx
        ? {
            ...fn,
            ...(edit.metric ? { metric: edit.metric, metricParam: edit.metric.startsWith('$') ? edit.metric.slice(1) : undefined } : {}),
            ...(edit.group ? { groupBy: [edit.group] } : {}),
            ...(edit.rollupWeeks ? { rollup: { size: edit.rollupWeeks, unit: 'w' as const } } : {}),
          }
        : fn,
    );
    return { ...parsed, sink: undefined, transforms };
  }
  return null;
}

const FACT_COMPATIBLE_SESSION_KEYS = new Set([
  'result',
  'block',
  'note',
  'notebook',
  'effort',
  'equipment',
  'discipline',
  'intensity',
  'domain',
  'format',
  'quality',
  'intent',
  'tags',
  'tag',
]);

export function promoteFindToChartObject(
  obj: QueryBlockObject,
  metric = 'totalVolume',
): QueryBlockObject {
  const raw = primaryQueryOf(obj).trim();
  const parsed = parseQuery(raw);
  if (parsed.error || !isFindQuery(parsed)) return obj;

  let nextAst: ParsedAggregateQuery;
  if (parsed.target === 'segment' || parsed.target === 'event') {
    nextAst = {
      family: 'aggregate',
      raw: '',
      agg: 'sum',
      metric,
      filters: parsed.filters,
      groupBy: ['week'],
      window: parsed.window,
      displayUnit: parsed.displayUnit,
    };
  } else if (parsed.target === 'session') {
    const promotedFilters = parsed.filters.filter(
      (f) => f.key !== 'plane' && FACT_COMPATIBLE_SESSION_KEYS.has(f.key),
    );
    nextAst = {
      family: 'aggregate',
      raw: '',
      agg: 'sum',
      metric,
      filters: promotedFilters,
      groupBy: ['week'],
      window: parsed.window,
      displayUnit: parsed.displayUnit,
    };
  } else {
    const hasScope = parsed.filters.length > 0;
    nextAst = {
      family: 'aggregate',
      raw: '',
      agg: 'sum',
      metric,
      filters: [],
      groupBy: ['week'],
      window: parsed.window,
      displayUnit: parsed.displayUnit,
      ...(hasScope
        ? {
            join: {
              target: parsed.target,
              filters: parsed.filters,
            },
          }
        : {}),
    };
  }
  return {
    ...setPrimaryQueryOnObject(obj, serialize(nextAst)),
    view: 'timeseries',
    rawViewType: undefined,
  };
}

export function bindTokenToQueryObject(obj: QueryBlockObject, tokenName: string): QueryBlockObject {
  if (isGoalTokenName(tokenName)) {
    return {
      ...obj,
      goal: { param: tokenName },
    };
  }
  if (obj.series && obj.series.length > 0) {
    return {
      ...obj,
      series: obj.series.map((s) =>
        s.query ? { ...s, query: bindTokenParamIntoWql(s.query, tokenName) } : s,
      ),
    };
  }
  return {
    ...obj,
    query: bindTokenParamIntoWql(obj.query ?? ':note', tokenName),
  };
}

export function toggleGoalLayer(obj: QueryBlockObject, defaultTarget = 150): QueryBlockObject {
  const series = ensureSeriesList(obj);
  const existingIdx = series.findIndex((s) => s.id === 'goal');
  if (existingIdx >= 0) {
    const next = series.filter((s) => s.id !== 'goal');
    return { ...obj, ...collapseIfSingleSeries(next) };
  }
  const primary = series.find((s) => Boolean(s.query)) ?? series[0]!;
  const cleanPrimary = primary.query ? serialize(stripPipelineSink(parseQuery(primary.query))) : primary.query;
  const normalizedSeries = series.map((s) => (s.id === primary.id && cleanPrimary ? { ...s, query: cleanPrimary } : s));
  normalizedSeries.push({ id: 'goal', formula: `${primary.id} * 0 + ${defaultTarget}` });
  return { ...obj, query: undefined, series: normalizedSeries };
}

export function cycleBaselineLayer(obj: QueryBlockObject): QueryBlockObject {
  const series = ensureSeriesList(obj);
  const primary = series.find((s) => Boolean(s.query));
  if (!primary?.query) return obj;
  const primaryAst = parseQuery(primary.query);
  const existing = series.find((s) => /^baseline_([24]|12)w$/.test(s.id));
  const currentWeeks = existing ? Number(/^baseline_(\d+)w$/.exec(existing.id)?.[1]) : undefined;
  const currentIdx = BASELINE_PERIODS.findIndex((p) => p === currentWeeks);
  const nextWeeks = currentIdx >= 0 ? BASELINE_PERIODS[(currentIdx + 1) % BASELINE_PERIODS.length]! : 4;
  const baselineAst = mutateCalcAst(primaryAst, { rollupWeeks: nextWeeks });
  if (!baselineAst) return obj;

  const cleanPrimary = serialize(stripPipelineSink(primaryAst));
  const withoutOld = series
    .filter((s) => s.id !== existing?.id)
    .map((s) => (s.id === primary.id ? { ...s, query: cleanPrimary } : s));
  withoutOld.push({ id: `baseline_${nextWeeks}w`, query: serialize(baselineAst) });
  return { ...obj, query: undefined, series: withoutOld };
}

export function toggleCompareLayer(obj: QueryBlockObject): QueryBlockObject {
  const series = ensureSeriesList(obj);
  if (series.some((s) => s.id === 'secondary')) {
    const next = series.filter((s) => s.id !== 'secondary');
    return { ...obj, ...collapseIfSingleSeries(next) };
  }
  const primary = series.find((s) => Boolean(s.query));
  if (!primary?.query) return obj;
  const primaryAst = parseQuery(primary.query);
  const primaryMetric =
    primaryAst.family === 'aggregate'
      ? primaryAst.metric
      : isPipelineQuery(primaryAst)
        ? primaryAst.transforms.at(-1)?.metric
        : undefined;
  const compareMetric = primaryMetric === 'reps' ? 'tis' : 'reps';
  const secondaryAst = mutateCalcAst(primaryAst, { metric: compareMetric });
  if (!secondaryAst) return obj;

  const cleanPrimary = serialize(stripPipelineSink(primaryAst));
  const next = series.map((s) => (s.id === primary.id ? { ...s, query: cleanPrimary } : s));
  next.push({ id: 'secondary', query: serialize(secondaryAst) });
  return { ...obj, query: undefined, series: next };
}

export function removeSeriesLayer(obj: QueryBlockObject, id: string): QueryBlockObject {
  const series = ensureSeriesList(obj).filter((s) => s.id !== id);
  if (series.length === 0) return { ...obj, query: 'sum:totalVolume{}', series: undefined };
  return { ...obj, ...collapseIfSingleSeries(series) };
}

function parseScalarOrParamInput(raw: string): ScalarOrParam | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith('$') && trimmed.length > 1) return { param: trimmed.slice(1) };
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : undefined;
}

function formatScalarOrParam(val: ScalarOrParam | undefined): string {
  if (val === undefined) return '';
  return typeof val === 'number' ? String(val) : `$${val.param}`;
}

function parseParamsField(
  text: string,
): Pick<QueryBlockObject, 'goal' | 'targets' | 'attributes'> {
  const trimmed = text.trim();
  if (!trimmed) return { goal: undefined, targets: undefined, attributes: undefined };
  const tokens = trimmed.split(/\s+/).filter(Boolean);
  if (tokens.some((t) => t.includes('='))) {
    const extra: Record<string, string> = {};
    let goal: ScalarOrParam | undefined;
    let targets: ScalarOrParam[] | undefined;
    const attrPattern = /([a-zA-Z][a-zA-Z0-9_-]*)=("([^"]*)"|\S+)/g;
    for (const match of trimmed.matchAll(attrPattern)) {
      const key = match[1]!;
      const value = match[3] !== undefined ? match[3] : match[2]!;
      if (key === 'goal') {
        goal = parseScalarOrParamInput(value);
      } else if (key === 'targets') {
        const items = value
          .split(/[\s,]+/)
          .map(parseScalarOrParamInput)
          .filter((x): x is ScalarOrParam => x !== undefined);
        if (items.length > 0) targets = items;
      } else {
        extra[key] = value;
      }
    }
    return {
      goal,
      targets,
      attributes: Object.keys(extra).length > 0 ? extra : undefined,
    };
  }
  const items = tokens
    .map(parseScalarOrParamInput)
    .filter((x): x is ScalarOrParam => x !== undefined);
  if (items.length === 1) return { goal: items[0], targets: undefined, attributes: undefined };
  if (items.length > 1) return { goal: undefined, targets: items, attributes: undefined };
  return { goal: undefined, targets: undefined, attributes: undefined };
}

function formatParamsField(obj: QueryBlockObject): string {
  const parts: string[] = [];
  if (obj.goal !== undefined) {
    parts.push(`goal=${formatScalarOrParam(obj.goal)}`);
  }
  if (obj.targets && obj.targets.length > 0) {
    const body = obj.targets.map(formatScalarOrParam).join(' ');
    parts.push(obj.targets.length > 1 ? `targets="${body}"` : `targets=${body}`);
  }
  for (const [k, v] of Object.entries(obj.attributes ?? {})) {
    if (INTERNAL_WIDGET_ATTRIBUTES.has(k)) continue;
    parts.push(v.includes(' ') ? `${k}="${v}"` : `${k}=${v}`);
  }
  return parts.join(' ');
}

function parseSortInput(text: string): QuerySortSpec[] | undefined {
  const items = text
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part): QuerySortSpec => {
      const tokens = part.split(/\s+/);
      const dir = tokens[1]?.toLowerCase() === 'asc' ? 'asc' : 'desc';
      return { col: tokens[0]!, dir };
    });
  return items.length > 0 ? items : undefined;
}

function formatSortInput(sort: readonly QuerySortSpec[] | undefined): string {
  if (!sort || sort.length === 0) return '';
  return sort.map((s) => `${s.col} ${s.dir}`).join(', ');
}

function hasAdvancedConfiguration(obj: QueryBlockObject, parsed: AnyParsedQuery): boolean {
  if ((obj.series?.length ?? 0) > 1) return true;
  if (obj.series?.some((s) => Boolean(s.formula || s.normalize || s.visible === false))) return true;
  if ((obj.columns?.length ?? 0) > 0) return true;
  if ((obj.sort?.length ?? 0) > 0) return true;
  if (obj.goal !== undefined || (obj.targets?.length ?? 0) > 0) return true;
  const view = obj.view || 'table';
  if (isFindQuery(parsed)) {
    return !SIMPLE_FIND_VIEWS.has(view);
  }
  return !SIMPLE_AGGREGATE_VIEWS.has(view);
}

// ── Component ────────────────────────────────────────────────────────────────

export function QueryObjectBuilder({
  value,
  onChange,
  density,
  readOnly = false,
  executor,
  tokenValues,
  pageSources,
  preferredUnit,
  rangeStart,
  rangeEnd,
  preferredChoices,
  recipes,
  targetLabel,
  subsetQuery,
  destination,
  defaultAdvancedOpen,
  defaultShowYaml = false,
  advancedToggleTestId,
  onValidationChange,
  onSubmit,
  actionLabel,
  className,
}: QueryObjectBuilderProps) {
  const primaryWql = primaryQueryOf(value);
  const compiledDocText = useMemo(() => queryBlockToDocumentText(value), [value]);
  const yamlText = useMemo(() => serializeQueryBlock(value), [value]);

  const parsedPrimary = useMemo(() => parseQuery(primaryWql.trim()), [primaryWql]);
  const parsedDoc = useMemo(() => parseDocument(compiledDocText.trim()), [compiledDocText]);
  const isMultiSeriesDoc = !parsedDoc.doc.degenerate && parsedDoc.doc.assignments.length > 0;

  const effectiveParsed = useMemo<AnyParsedQuery>(
    () =>
      isMultiSeriesDoc
        ? {
            family: 'aggregate',
            raw: compiledDocText.trim(),
            agg: 'sum',
            metric: parsedDoc.doc.show[0] ?? 'value',
            filters: [],
            groupBy: [],
          }
        : parsedPrimary,
    [isMultiSeriesDoc, compiledDocText, parsedDoc, parsedPrimary],
  );

  const [composerValid, setComposerValid] = useState<boolean>(() => !parsedPrimary.error);
  const [showYaml, setShowYaml] = useState(defaultShowYaml);

  // Synced external draft fields — updates automatically when `value` mutates externally
  // (e.g. clicking a Recipe chip or Goal $token chip) without disrupting active typing.
  const canonicalCols = (value.columns ?? []).join(', ');
  const canonicalSort = formatSortInput(value.sort);
  const canonicalParams = formatParamsField(value);

  const [columnsDraft, setColumnsDraft] = useState(() => canonicalCols);
  const [sortDraft, setSortDraft] = useState(() => canonicalSort);
  const [paramsText, setParamsText] = useState(() => canonicalParams);

  const lastEmittedColsRef = useRef(canonicalCols);
  const lastEmittedSortRef = useRef(canonicalSort);
  const lastEmittedParamsRef = useRef(canonicalParams);

  useEffect(() => {
    if (canonicalCols !== lastEmittedColsRef.current) {
      setColumnsDraft(canonicalCols);
      lastEmittedColsRef.current = canonicalCols;
    }
  }, [canonicalCols]);

  useEffect(() => {
    if (canonicalSort !== lastEmittedSortRef.current) {
      setSortDraft(canonicalSort);
      lastEmittedSortRef.current = canonicalSort;
    }
  }, [canonicalSort]);

  useEffect(() => {
    if (canonicalParams !== lastEmittedParamsRef.current) {
      setParamsText(canonicalParams);
      lastEmittedParamsRef.current = canonicalParams;
    }
  }, [canonicalParams]);

  // Progressive disclosure state: collapsed by default for simple add flows,
  // auto-expanded when editing multi-series / formulas / custom columns / goals.
  const [advancedOpen, setAdvancedOpen] = useState<boolean>(() =>
    defaultAdvancedOpen ?? hasAdvancedConfiguration(value, effectiveParsed),
  );

  // Time Range & Scope override toggle (default: Follow page unless a window or filter override exists).
  const activeWindow = useMemo(() => getWidgetWindowOf(value), [value]);
  const isAllTimePinned = isWidgetAllTimePinned(value);
  const isFilterLocked = isWidgetFilterLocked(value);
  const hasAnyOverride = Boolean(activeWindow || isAllTimePinned || isFilterLocked);
  const [overrideRangeOpen, setOverrideRangeOpen] = useState<boolean>(() => hasAnyOverride);

  useEffect(() => {
    if (hasAnyOverride) {
      setOverrideRangeOpen(true);
    }
  }, [hasAnyOverride]);

  const draftError = value.error ?? (isMultiSeriesDoc ? parsedDoc.diagnostics[0] : parsedPrimary.error);
  const resolvedView: QueryViewKind = value.view || 'table';
  const isFind = isFindQuery(effectiveParsed);
  const isSessionFind = isFind && effectiveParsed.target === 'session';

  const viewCompatible =
    !draftError &&
    compiledDocText.trim() !== '' &&
    (density === 'bar' ||
      (isFind
        ? resolvedView === 'table' ||
          resolvedView === 'list' ||
          (resolvedView === 'summary' && isSessionFind)
        : resolvedView !== 'list'));

  const isValid = viewCompatible && (isMultiSeriesDoc || composerValid);

  useEffect(() => {
    onValidationChange?.({ valid: isValid, error: draftError });
  }, [isValid, draftError, onValidationChange]);

  // ── Live preview (shared across studio and inline densities) ─────────────
  const previewEnabled = density !== 'bar' && (density === 'studio' || Boolean(executor));
  const [preview, setPreview] = useState<
    | { status: 'idle' | 'loading' }
    | { status: 'ok'; result: WidgetRunResult }
    | { status: 'error'; message: string }
    | { status: 'blocked'; message: string }
  >({ status: 'idle' });
  const previewSeq = useRef(0);

  const derivedAttributes = useMemo(() => {
    const rawAttrs = queryBlockAttributes(value).attributes;
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(rawAttrs)) {
      out[k] = substituteTokens(v, tokenValues ?? {}).query;
    }
    return Object.keys(out).length > 0 ? out : undefined;
  }, [value, tokenValues]);

  useEffect(() => {
    if (!previewEnabled) return;
    if (!viewCompatible || !executor) {
      setPreview((prev) => (prev.status === 'ok' ? prev : { status: 'idle' }));
      return;
    }
    const substituted = substituteTokens(compiledDocText.trim(), tokenValues ?? {});
    const missingSet = new Set(substituted.missing);
    for (const rawVal of Object.values(queryBlockAttributes(value).attributes)) {
      for (const m of substituteTokens(rawVal, tokenValues ?? {}).missing) missingSet.add(m);
    }
    const missing = [...missingSet];
    if (missing.length > 0) {
      setPreview({ status: 'blocked', message: unknownTokensMessage(missing) });
      return;
    }
    const seq = ++previewSeq.current;
    setPreview({ status: 'loading' });
    const timer = setTimeout(() => {
      const host = createExecutorDocumentHost(executor, {
        rangeStart: isAllTimePinned ? undefined : rangeStart,
        rangeEnd: isAllTimePinned ? undefined : rangeEnd,
        preferredUnit,
      });
      const runner = new SharedQueryDocumentRunner(
        host,
        pageSources ? { pageSources, tokens: tokenValues } : tokenValues ? { tokens: tokenValues } : undefined,
      );
      runner
        .run(substituted.query)
        .then((res) => {
          if (previewSeq.current !== seq) return;
          const out = res.outputs[0];
          const err = res.outputs.find((o) => o.error)?.error ?? res.diagnostics[0];
          if (!out || err) {
            setPreview({ status: 'error', message: err ?? 'Widget produced no output' });
            return;
          }
          setPreview({ status: 'ok', result: outputsToRunResult(effectiveParsed, res, derivedAttributes) });
        })
        .catch((err: unknown) => {
          if (previewSeq.current === seq) {
            setPreview({ status: 'error', message: err instanceof Error ? err.message : String(err) });
          }
        });
    }, PREVIEW_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [
    previewEnabled,
    compiledDocText,
    value,
    viewCompatible,
    executor,
    isAllTimePinned,
    rangeStart,
    rangeEnd,
    preferredUnit,
    tokenValues,
    pageSources,
    effectiveParsed,
    derivedAttributes,
  ]);

  const previewStale = !viewCompatible && preview.status === 'ok';

  // ── Bar density ──────────────────────────────────────────────────────────
  if (density === 'bar') {
    const activeGroup =
      (!parsedPrimary.error && !isPipelineQuery(parsedPrimary) && parsedPrimary.groupBy?.[0]) ||
      (Array.isArray(value.groupBy) ? value.groupBy[0] : value.groupBy) ||
      '';

    return (
      <div
        data-testid="query-object-builder-bar"
        className={cn('flex flex-wrap items-center gap-2 min-w-0', className)}
      >
        <div className="min-w-0 flex-1">
          <WqlComposer
            query={primaryWql}
            onQueryChange={(nextWql) => onChange(setPrimaryQueryOnObject(value, nextWql))}
            onValidationChange={(v) => setComposerValid(v.valid)}
            onSubmit={onSubmit ? (nextWql) => onSubmit(setPrimaryQueryOnObject(value, nextWql)) : undefined}
            actionLabel={actionLabel}
            compact
            showDiagnostics={false}
            preferredChoices={preferredChoices}
          />
        </div>
        <select
          aria-label="Group by"
          data-testid="query-bar-groupby"
          value={activeGroup}
          onChange={(e) => {
            const dim = e.target.value;
            const nextGroupBy = dim ? [dim] : undefined;
            if (!parsedPrimary.error && !isPipelineQuery(parsedPrimary)) {
              const nextAst = { ...parsedPrimary, groupBy: dim ? [dim] : [] };
              onChange({
                ...setPrimaryQueryOnObject(value, serialize(nextAst)),
                groupBy: nextGroupBy,
              });
            } else {
              onChange({ ...value, groupBy: nextGroupBy });
            }
          }}
          className="min-h-11 lg:min-h-9 rounded-lg border border-field-border bg-card px-2 text-xs max-lg:text-base font-mono text-foreground"
        >
          <option value="">Group: auto</option>
          {GROUPBY_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              by {opt.label}
            </option>
          ))}
        </select>
        <select
          aria-label="Chart style"
          data-testid="query-bar-view"
          value={resolvedView}
          onChange={(e) => {
            const nextView = e.target.value;
            if (isDashboardWidgetType(nextView)) {
              onChange({ ...value, view: nextView, rawViewType: undefined });
            }
          }}
          className="min-h-11 lg:min-h-9 rounded-lg border border-field-border bg-card px-2 text-xs max-lg:text-base font-mono text-foreground"
        >
          {DASHBOARD_WIDGET_TYPES.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </div>
    );
  }

  // ── Shared Progressive Lens Composer (`studio` & `inline`) ───────────────
  const isInline = density === 'inline';

  const simpleChartStyles: readonly ChartStyleOption[] = isFind
    ? isSessionFind
      ? SESSION_FIND_CHART_STYLES
      : FIND_CHART_STYLES
    : value.goal !== undefined || resolvedView === 'goal-rings'
      ? AGGREGATE_CHART_STYLES
      : AGGREGATE_PRIMARY_CHART_STYLES;

  const validAdvancedViews: readonly string[] = isFind
    ? isSessionFind
      ? ['table', 'list', 'summary']
      : ['table', 'list']
    : DASHBOARD_WIDGET_TYPES.filter((t) => t !== 'list');

  const sentenceMetric =
    parsedPrimary.family === 'aggregate'
      ? parsedPrimary.metric
      : isPipelineQuery(parsedPrimary)
        ? parsedPrimary.transforms.at(-1)?.metric
        : undefined;
  const sentenceGroup =
    parsedPrimary.family === 'aggregate'
      ? parsedPrimary.groupBy[0]
      : isPipelineQuery(parsedPrimary)
        ? parsedPrimary.transforms.at(-1)?.groupBy[0]
        : undefined;

  const metricOptions =
    sentenceMetric && !SENTENCE_METRICS.includes(sentenceMetric)
      ? [sentenceMetric, ...SENTENCE_METRICS]
      : SENTENCE_METRICS;
  const groupOptions =
    sentenceGroup && !SENTENCE_GROUPS.includes(sentenceGroup)
      ? [sentenceGroup, ...SENTENCE_GROUPS]
      : SENTENCE_GROUPS;

  const seriesList = value.series ?? [];
  const goalActive = seriesList.some((s) => s.id === 'goal');
  const baselineSeries = seriesList.find((s) => /^baseline_([24]|12)w$/.test(s.id));
  const baselineWeeks = baselineSeries ? Number(/^baseline_(\d+)w$/.exec(baselineSeries.id)?.[1]) : undefined;
  const compareActive = seriesList.some((s) => s.id === 'secondary');

  const activeRecipes = recipes !== undefined ? recipes : isInline ? [] : DEFAULT_WIDGET_RECIPES;
  const activeWindowPreset = windowPresetIdOf(activeWindow, isAllTimePinned);
  const lockedWindowLabel = activeWindow
    ? formatWindowShort(activeWindow)
    : isAllTimePinned
      ? 'All time'
      : undefined;
  const unifiedOverrideBadge =
    lockedWindowLabel && isFilterLocked
      ? `Locked: ${lockedWindowLabel} · Filter locked`
      : lockedWindowLabel
        ? `Locked: ${lockedWindowLabel}`
        : isFilterLocked
          ? 'Filter locked'
          : undefined;
  const sentenceMetricGloss = sentenceMetric ? METRIC_GLOSSES[sentenceMetric] : undefined;

  const changeVisualization = (next: string) => {
    if (!isDashboardWidgetType(next)) return;
    let updated: QueryBlockObject = { ...value, view: next, rawViewType: undefined };
    if (!updated.series && updated.query) {
      const p = parseQuery(updated.query);
      if (isPipelineQuery(p) && p.sink) {
        updated = { ...updated, query: serialize({ ...p, sink: { head: next, filters: p.sink.filters } }) };
      }
    }
    onChange(updated);
  };

  const changeCalculation = (edit: { metric?: string; group?: string }) => {
    const mutated = mutateCalcAst(parsedPrimary, edit);
    if (!mutated) return;
    onChange(setPrimaryQueryOnObject(value, serialize(mutated)));
  };

  const handleFollowPage = () => {
    setOverrideRangeOpen(false);
    if (hasAnyOverride) {
      onChange(setWidgetFilterLockedOnObject(setWidgetWindowOnObject(value, undefined), false));
    }
  };

  const handleEnableOverride = () => {
    setOverrideRangeOpen(true);
    if (!hasAnyOverride) {
      onChange(setWidgetWindowOnObject(value, { kind: 'relative', size: 8, unit: 'w' }));
    }
  };

  const inheritedSummary = tokenValues?.scope
    ? `Follows page range & filter (${tokenValues.scope})`
    : 'Follows page time window & filter';

  const advancedBadge =
    seriesList.length > 1
      ? `${seriesList.length} layers`
      : value.columns?.length
        ? `${value.columns.length} cols`
        : value.goal !== undefined
          ? `Goal ${formatScalarOrParam(value.goal)}`
          : null;

  return (
    <div
      data-testid={isInline ? 'query-object-builder-inline' : 'query-object-builder-studio'}
      className={cn('flex flex-col gap-4', className)}
    >
      {targetLabel && (
        <div
          data-testid="widget-composer-target"
          className="inline-flex items-center gap-2 self-start rounded-full border border-border bg-secondary/60 px-3 py-1 text-xs font-medium text-secondary-foreground"
        >
          <span>{targetLabel}</span>
        </div>
      )}

      {/* 1. Live Preview at top */}
      {previewEnabled && (
        <section aria-label="Live preview">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold tracking-wide text-muted-foreground">
              Live Preview
            </span>
            {previewStale && (
              <span
                data-testid="widget-preview-stale"
                className="text-xs font-medium text-warning"
              >
                Stale — showing the last valid query
              </span>
            )}
          </div>
          <div className="h-52 overflow-hidden rounded-xl border border-border bg-background/60 p-3 tabular-nums">
            {preview.status === 'idle' &&
              (viewCompatible ? (
                <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                  {executor ? 'Preview updates as you compose…' : 'Preview unavailable in offline mode.'}
                </div>
              ) : (
                <div className="flex h-full items-center justify-center px-4 text-center font-mono text-xs text-destructive">
                  {draftError
                    ? draftError
                    : isFind
                      ? 'Content queries return records — choose Table, List, or Summary.'
                      : 'Compose a metric query to preview.'}
                </div>
              ))}
            {preview.status === 'loading' && (
              <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                Running preview…
              </div>
            )}
            {preview.status === 'blocked' && (
              <div className="flex h-full items-center justify-center px-4 text-center font-mono text-xs text-destructive">
                {preview.message}
              </div>
            )}
            {preview.status === 'error' && (
              <div className="flex h-full items-center justify-center px-4 text-center font-mono text-xs text-destructive">
                {preview.message}
              </div>
            )}
            {preview.status === 'ok' && (
              <WidgetChart
                type={resolvedView}
                result={preview.result}
                label={value.title?.trim() || undefined}
                unit={preferredUnit}
                attributes={derivedAttributes}
              />
            )}
          </div>
        </section>
      )}

      {/* Optional destination picker (e.g. Explorer -> Dashboard) */}
      {destination}

      {/* Optional read-only data source banner */}
      {subsetQuery !== undefined && (
        <section>
          <div className="mb-1.5 text-xs font-semibold tracking-wide text-muted-foreground">
            Data source
          </div>
          {subsetQuery ? (
            <code
              className="block break-all rounded-lg border border-border bg-muted/40 px-3 py-2 font-mono text-xs text-foreground"
              data-testid="widget-composer-subset"
            >
              {subsetQuery}
            </code>
          ) : (
            <p className="text-xs text-muted-foreground" data-testid="widget-composer-subset">
              All recorded workouts across your vault.
            </p>
          )}
        </section>
      )}

      {/* 2. Simple Mode — Quick Recipes (≤4 choices) */}
      {!readOnly && activeRecipes.length > 0 && (
        <section>
          <div className="mb-1.5 text-xs font-semibold tracking-wide text-muted-foreground">
            Quick recipes
          </div>
          <div
            className="grid grid-cols-2 gap-1.5 sm:grid-cols-4"
            role="group"
            aria-label="Quick recipes"
            data-testid="widget-composer-recipes"
          >
            {activeRecipes.slice(0, 4).map((recipe) => {
              const active = value.title === recipe.label;
              return (
                <button
                  key={recipe.id}
                  type="button"
                  data-testid={`widget-recipe-${recipe.id}`}
                  aria-pressed={active}
                  title={recipe.description}
                  onClick={() => onChange(recipe.apply(value))}
                  className={cn(
                    'min-h-11 lg:min-h-9 rounded-lg border px-2.5 py-1.5 text-left text-xs font-medium transition-colors',
                    active
                      ? 'border-primary bg-primary/10 text-primary'
                      : 'border-border bg-card text-foreground hover:bg-muted/70',
                  )}
                >
                  <span className="block truncate">{recipe.label}</span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* 3. Simple Mode — What to measure */}
      {!readOnly && (
        <section>
          <div className="mb-1.5 text-xs font-semibold tracking-wide text-muted-foreground">
            What to measure
          </div>
          <div
            data-testid="widget-sentence-bar"
            className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-muted/25 px-3 py-2 text-xs"
          >
            {isFind ? (
              <div className="flex flex-wrap items-center justify-between gap-2 w-full">
                <span className="text-xs text-muted-foreground">
                  Showing matching records — switch to a metric chart anytime.
                </span>
                <button
                  type="button"
                  data-testid="widget-promote-to-chart"
                  onClick={() => onChange(promoteFindToChartObject(value, 'totalVolume'))}
                  className="min-h-11 lg:min-h-9 rounded-lg border border-primary/40 bg-primary/10 px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary/20 transition-colors"
                >
                  Promote list to chart →
                </button>
              </div>
            ) : (
              <>
                <span className="font-medium text-muted-foreground">Plot</span>
                <select
                  aria-label="Metric to plot"
                  data-testid="widget-sentence-metric"
                  value={sentenceMetric ?? ''}
                  disabled={!sentenceMetric}
                  onChange={(e) => changeCalculation({ metric: e.target.value })}
                  className="min-h-11 lg:min-h-9 rounded-lg border border-field-border bg-card px-2.5 py-1 text-xs max-lg:text-base font-medium text-foreground"
                >
                  {!sentenceMetric && <option value="">Custom query</option>}
                  {metricOptions.map((m) => (
                    <option key={m} value={m}>
                      {METRIC_DISPLAY_LABELS[m] ?? m}
                    </option>
                  ))}
                </select>
                <span className="text-muted-foreground">by</span>
                <select
                  aria-label="Group by"
                  data-testid="widget-sentence-group"
                  value={sentenceGroup ?? 'week'}
                  disabled={!sentenceMetric}
                  onChange={(e) => changeCalculation({ group: e.target.value })}
                  className="min-h-11 lg:min-h-9 rounded-lg border border-field-border bg-card px-2.5 py-1 text-xs max-lg:text-base font-medium text-foreground"
                >
                  {groupOptions.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
              </>
            )}
          </div>
          {!isFind && sentenceMetricGloss && (
            <p className="mt-1 text-xs text-muted-foreground" data-testid="widget-metric-gloss">
              {sentenceMetricGloss}
            </p>
          )}
        </section>
      )}

      {/* 4. Simple Mode — Time Range & Scope */}
      {!readOnly && (
        <section data-testid="widget-range-scope">
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold tracking-wide text-muted-foreground">
              Time range &amp; scope
            </span>
            {unifiedOverrideBadge && (
              <span
                data-testid="widget-range-locked-badge"
                className="rounded-full border border-border bg-secondary px-2 py-0.5 font-mono text-xs text-secondary-foreground"
              >
                {unifiedOverrideBadge}
              </span>
            )}
          </div>
          <div className="flex flex-col gap-2">
            <div
              className="inline-flex w-full sm:w-auto rounded-lg border border-border bg-muted/30 p-1"
              role="group"
              aria-label="Time range inheritance"
            >
              <button
                type="button"
                data-testid="widget-range-follow"
                aria-pressed={!overrideRangeOpen}
                onClick={handleFollowPage}
                className={cn(
                  'min-h-11 lg:min-h-8 flex-1 sm:flex-initial rounded-md px-3 py-1 text-xs font-medium transition-colors',
                  !overrideRangeOpen
                    ? 'bg-card text-foreground shadow-2xs border border-border'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                Follow page
              </button>
              <button
                type="button"
                data-testid="widget-range-override"
                aria-pressed={overrideRangeOpen}
                onClick={handleEnableOverride}
                className={cn(
                  'min-h-11 lg:min-h-8 flex-1 sm:flex-initial rounded-md px-3 py-1 text-xs font-medium transition-colors',
                  overrideRangeOpen
                    ? 'bg-card text-foreground shadow-2xs border border-border'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                Override on this widget
              </button>
            </div>

            {!overrideRangeOpen ? (
              <p className="text-xs text-muted-foreground">{inheritedSummary}</p>
            ) : (
              <div className="space-y-2.5 rounded-lg border border-border/70 bg-muted/20 p-2.5">
                <div className="flex flex-col gap-1.5">
                  <span className="text-xs font-medium text-muted-foreground">Time window</span>
                  <div
                    className="inline-flex flex-wrap items-center gap-1.5"
                    role="group"
                    aria-label="Widget fixed time window"
                    data-testid="widget-range-window-picker"
                  >
                    <button
                      type="button"
                      data-testid="widget-window-follow"
                      aria-pressed={activeWindowPreset === 'follow'}
                      onClick={() => onChange(setWidgetWindowOnObject(value, undefined))}
                      className={cn(
                        'min-h-11 lg:min-h-8 rounded-lg border px-3 py-1 text-xs font-medium transition-colors',
                        activeWindowPreset === 'follow'
                          ? 'border-primary bg-primary/10 text-primary'
                          : 'border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground',
                      )}
                    >
                      Board range
                    </button>
                    {OVERRIDE_WINDOW_OPTIONS.map((opt) => {
                      const active = activeWindowPreset === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          data-testid={`widget-window-${opt.id}`}
                          aria-pressed={active}
                          onClick={() =>
                            onChange(
                              setWidgetWindowOnObject(
                                value,
                                opt.window,
                                opt.id === 'all' ? { pinAllTime: true } : undefined,
                              ),
                            )
                          }
                          className={cn(
                            'min-h-11 lg:min-h-8 rounded-lg border px-3 py-1 text-xs font-medium tabular-nums transition-colors',
                            active
                              ? 'border-primary bg-primary/10 text-primary'
                              : 'border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground',
                          )}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex flex-col gap-1.5">
                  <span className="text-xs font-medium text-muted-foreground">Board filter</span>
                  <div
                    className="inline-flex flex-wrap items-center gap-1.5"
                    role="group"
                    aria-label="Widget filter inheritance"
                    data-testid="widget-scope-lock-picker"
                  >
                    <button
                      type="button"
                      data-testid="widget-scope-follow"
                      aria-pressed={!isFilterLocked}
                      onClick={() => onChange(setWidgetFilterLockedOnObject(value, false))}
                      className={cn(
                        'min-h-11 lg:min-h-8 rounded-lg border px-3 py-1 text-xs font-medium transition-colors',
                        !isFilterLocked
                          ? 'border-primary bg-primary/10 text-primary'
                          : 'border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground',
                      )}
                    >
                      Follow board filter
                    </button>
                    <button
                      type="button"
                      data-testid="widget-scope-lock"
                      aria-pressed={isFilterLocked}
                      onClick={() => onChange(setWidgetFilterLockedOnObject(value, true))}
                      className={cn(
                        'min-h-11 lg:min-h-8 rounded-lg border px-3 py-1 text-xs font-medium transition-colors',
                        isFilterLocked
                          ? 'border-primary bg-primary/10 text-primary'
                          : 'border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground',
                      )}
                    >
                      Lock filter (ignore board filter)
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* 5. Simple Mode — ONE clean filtered Chart style picker + Title */}
      {!readOnly ? (
        <section className="grid grid-cols-1 gap-3">
          <div>
            <div className="mb-1.5 text-xs font-semibold tracking-wide text-muted-foreground">
              Chart style
            </div>
            <div
              className="flex flex-wrap gap-1.5"
              role="group"
              aria-label="Chart style"
              data-testid="widget-chart-style-picker"
            >
              {simpleChartStyles.map((style) => {
                const Icon = style.icon;
                const active = resolvedView === style.id;
                return (
                  <button
                    key={style.id}
                    type="button"
                    data-testid={`widget-style-${style.id}`}
                    aria-pressed={active}
                    onClick={() => changeVisualization(style.id)}
                    className={cn(
                      'inline-flex min-h-11 lg:min-h-9 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors',
                      active
                        ? 'border-primary bg-primary/10 text-primary'
                        : 'border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground',
                    )}
                  >
                    <Icon className="size-3.5 shrink-0" aria-hidden="true" />
                    <span>{style.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <label className="flex flex-col gap-1">
            <span className="text-xs font-semibold tracking-wide text-muted-foreground">
              Title
            </span>
            <input
              type="text"
              value={value.title ?? ''}
              onChange={(e) => onChange({ ...value, title: e.target.value || undefined })}
              placeholder={isInline ? 'Optional block title' : 'Weekly volume'}
              data-testid={isInline ? 'query-inline-title' : 'widget-composer-title'}
              className="min-h-11 lg:min-h-10 rounded-lg border border-field-border bg-card px-3 py-1.5 text-sm max-lg:text-base text-foreground placeholder:text-field-placeholder focus:outline-none focus:border-primary"
            />
          </label>
        </section>
      ) : (
        <section className="grid grid-cols-1 gap-3 text-xs text-muted-foreground sm:grid-cols-2">
          <div>
            <span className="font-semibold text-muted-foreground">Title</span>
            <div className="mt-0.5 text-sm text-foreground">{value.title || '—'}</div>
          </div>
          <div>
            <span className="font-semibold text-muted-foreground">Coaching question</span>
            <div className="mt-0.5 text-sm text-foreground">{value.description || '—'}</div>
          </div>
          <div>
            <span className="font-semibold text-muted-foreground">Chart style</span>
            <div className="mt-0.5 font-mono text-foreground">{resolvedView}</div>
          </div>
          <div>
            <span className="font-semibold text-muted-foreground">Width</span>
            <div className="mt-0.5 font-mono text-foreground">
              {value.span === 'full' ? 'Full row' : value.span ? `${value.span} cols` : 'Auto'}
            </div>
          </div>
          <div className="sm:col-span-2">
            <span className="font-semibold text-muted-foreground">Query</span>
            <code
              className="mt-1 block break-all whitespace-pre-wrap rounded-lg border border-border bg-muted/40 px-3 py-2 font-mono text-xs text-foreground"
              data-testid="widget-composer-query"
            >
              {compiledDocText}
            </code>
          </div>
        </section>
      )}

      {/* 6. ONE Progressive Disclosure: Advanced (WQL, Layers, Columns & Layout) */}
      {!readOnly && (
        <details
          open={advancedOpen}
          onToggle={(e) => setAdvancedOpen((e.currentTarget as HTMLDetailsElement).open)}
          className="group rounded-xl border border-border bg-muted/20"
          data-testid="query-builder-advanced"
        >
          <summary
            data-testid={advancedToggleTestId ?? 'query-builder-advanced-toggle'}
            className="flex min-h-11 lg:min-h-10 cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-xs font-semibold text-foreground select-none hover:bg-muted/40 rounded-xl"
          >
            <span className="inline-flex items-center gap-1.5">
              <ChevronRight
                className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90"
                aria-hidden="true"
              />
              <span>Advanced (WQL, Layers, Columns &amp; Layout)</span>
            </span>
            {advancedBadge && (
              <span className="rounded-full border border-border bg-card px-2 py-0.5 font-mono text-xs text-muted-foreground">
                {advancedBadge}
              </span>
            )}
          </summary>

          <div className="space-y-4 border-t border-border/70 p-3">
            {/* WQL Composer + Token Chips + YAML Toggle */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-muted-foreground">WQL query</span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {tokenValues && Object.keys(tokenValues).length > 0 && (
                    <div className="flex flex-wrap items-center gap-1" data-testid="widget-composer-token-chips">
                      {Object.keys(tokenValues).map((tok) => (
                        <button
                          key={tok}
                          type="button"
                          onClick={() => onChange(bindTokenToQueryObject(value, tok))}
                          className="min-h-8 max-lg:min-h-11 rounded-md border border-primary/30 bg-primary/10 px-2 py-0.5 font-mono text-xs font-semibold text-primary hover:bg-primary/20 transition-colors"
                          title={
                            isGoalTokenName(tok)
                              ? `Set widget goal to $${tok}`
                              : `Bind $${tok} token into query`
                          }
                        >
                          +${tok}
                        </button>
                      ))}
                    </div>
                  )}
                  <button
                    type="button"
                    data-testid="query-builder-yaml-toggle"
                    aria-pressed={showYaml}
                    onClick={() => setShowYaml((v) => !v)}
                    className="min-h-8 max-lg:min-h-11 rounded-md border border-border bg-card px-2.5 py-0.5 font-mono text-xs text-muted-foreground hover:text-foreground"
                  >
                    {showYaml ? 'Hide YAML' : 'YAML'}
                  </button>
                </div>
              </div>

              <WqlComposer
                query={primaryWql}
                onQueryChange={(nextWql) => onChange(setPrimaryQueryOnObject(value, nextWql))}
                onValidationChange={(v) => setComposerValid(v.valid)}
                showDiagnostics
                preferredChoices={preferredChoices}
                {...(executor
                  ? {
                      execute: (ast) =>
                        isFindQuery(ast)
                          ? executor.runFind(ast)
                          : executor.runQuery(ast.raw, { rangeStart, rangeEnd, preferredUnit }),
                    }
                  : {})}
              />

              {compiledDocText.trim() !== '' && (
                <code
                  className="block break-all whitespace-pre-wrap rounded-lg border border-primary/30 bg-primary/[0.04] px-3 py-2 font-mono text-xs text-foreground"
                  data-testid="widget-composer-wql"
                >
                  {compiledDocText.trim()}
                </code>
              )}

              {showYaml && (
                <pre
                  data-testid="query-builder-yaml-preview"
                  className="overflow-x-auto rounded-lg border border-border bg-card px-3 py-2 font-mono text-xs text-foreground"
                >
                  {yamlText}
                </pre>
              )}
            </div>

            {/* Multi-series layers & quick layer chips (aggregate queries) */}
            {!isFind && (
              <div className="space-y-2">
                <div data-testid="widget-legend-bar" className="flex flex-wrap items-center gap-1.5">
                  <span className="mr-1 text-xs font-semibold text-muted-foreground">
                    Layers
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      data-testid="legend-chip-goal"
                      aria-pressed={goalActive}
                      onClick={() => onChange(toggleGoalLayer(value))}
                      className="min-h-9 max-lg:min-h-11 rounded-full border border-border bg-card px-3 py-1 text-xs font-medium text-foreground hover:bg-muted aria-pressed:border-primary/50 aria-pressed:bg-primary/10 aria-pressed:text-primary"
                    >
                      {goalActive ? 'Goal 150' : '+ Target Goal'}
                    </button>
                    {goalActive && (
                      <button
                        type="button"
                        aria-label="Remove goal"
                        onClick={() => onChange(toggleGoalLayer(value))}
                        className="min-h-8 min-w-8 max-lg:min-h-11 max-lg:min-w-11 rounded-full px-1.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                      >
                        ×
                      </button>
                    )}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      data-testid="legend-chip-baseline"
                      aria-pressed={Boolean(baselineSeries)}
                      onClick={() => onChange(cycleBaselineLayer(value))}
                      className="min-h-9 max-lg:min-h-11 rounded-full border border-border bg-card px-3 py-1 text-xs font-medium text-foreground hover:bg-muted aria-pressed:border-primary/50 aria-pressed:bg-primary/10 aria-pressed:text-primary"
                    >
                      {baselineWeeks ? `${baselineWeeks}w rolling avg` : '+ 4w Baseline'}
                    </button>
                    {baselineSeries && (
                      <button
                        type="button"
                        aria-label="Remove baseline"
                        onClick={() => onChange(removeSeriesLayer(value, baselineSeries.id))}
                        className="min-h-8 min-w-8 max-lg:min-h-11 max-lg:min-w-11 rounded-full px-1.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                      >
                        ×
                      </button>
                    )}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      data-testid="legend-chip-compare"
                      aria-pressed={compareActive}
                      onClick={() => onChange(toggleCompareLayer(value))}
                      className="min-h-9 max-lg:min-h-11 rounded-full border border-border bg-card px-3 py-1 text-xs font-medium text-foreground hover:bg-muted aria-pressed:border-primary/50 aria-pressed:bg-primary/10 aria-pressed:text-primary"
                    >
                      {compareActive ? 'Compare series' : '+ Compare Series'}
                    </button>
                    {compareActive && (
                      <button
                        type="button"
                        aria-label="Remove comparison"
                        onClick={() => onChange(toggleCompareLayer(value))}
                        className="min-h-8 min-w-8 max-lg:min-h-11 max-lg:min-w-11 rounded-full px-1.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                      >
                        ×
                      </button>
                    )}
                  </span>
                </div>

                {seriesList.length > 0 && (
                  <div
                    className="space-y-1.5 rounded-lg border border-border/70 bg-card/60 p-2.5"
                    data-testid="query-builder-series-list"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-muted-foreground">
                        Series Layers ({seriesList.length})
                      </span>
                      <button
                        type="button"
                        data-testid="query-builder-add-formula"
                        onClick={() => {
                          const nextId = `formula_${seriesList.length + 1}`;
                          const refId = seriesList[0]?.id ?? 'primary';
                          onChange({
                            ...value,
                            query: undefined,
                            series: [...seriesList, { id: nextId, formula: `${refId} * 1` }],
                          });
                        }}
                        className="min-h-8 max-lg:min-h-11 rounded-md border border-border bg-card px-2.5 py-0.5 text-xs font-medium text-muted-foreground hover:text-foreground"
                      >
                        + Formula
                      </button>
                    </div>
                    {seriesList.map((layer, index) => (
                      <div
                        key={layer.id}
                        className="flex flex-wrap items-center gap-2 rounded-md border border-border/60 bg-card px-2 py-1.5 text-xs"
                      >
                        <span className="font-mono font-semibold text-primary">{layer.id}</span>
                        <input
                          type="text"
                          aria-label={`Expression for ${layer.id}`}
                          value={layer.formula ?? layer.query ?? ''}
                          onChange={(e) => {
                            const nextVal = e.target.value;
                            const updated = seriesList.map((s, i) =>
                              i === index
                                ? layer.formula !== undefined
                                  ? { ...s, formula: nextVal }
                                  : { ...s, query: nextVal }
                                : s,
                            );
                            onChange({ ...value, query: undefined, series: updated });
                          }}
                          className="min-w-0 flex-1 rounded border border-field-border bg-background px-2 py-1 font-mono text-xs max-lg:text-base text-foreground"
                        />
                        {seriesList.length > 1 && (
                          <button
                            type="button"
                            aria-label={`Remove series ${layer.id}`}
                            onClick={() => onChange(removeSeriesLayer(value, layer.id))}
                            className="min-h-8 min-w-8 max-lg:min-h-11 max-lg:min-w-11 rounded px-1.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                          >
                            ×
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Full Chart Type + Layout + Coaching Question + Columns/Sort/Goal */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1">
                <span className="text-xs font-semibold text-muted-foreground">
                  All chart types
                </span>
                <select
                  value={resolvedView}
                  onChange={(e) => changeVisualization(e.target.value)}
                  data-testid={isInline ? 'query-inline-view' : 'widget-composer-type'}
                  aria-label="All chart types"
                  className="min-h-11 lg:min-h-9 rounded-lg border border-field-border bg-card px-2.5 py-1.5 font-mono text-xs max-lg:text-base text-foreground focus:outline-none focus:border-primary"
                >
                  {validAdvancedViews.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                  {!validAdvancedViews.includes(resolvedView) && (
                    <option value={resolvedView}>{resolvedView}</option>
                  )}
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-xs font-semibold text-muted-foreground">
                  Subtitle / coaching question
                </span>
                <input
                  type="text"
                  value={value.description ?? ''}
                  onChange={(e) => onChange({ ...value, description: e.target.value || undefined })}
                  placeholder="How much work per week?"
                  data-testid={isInline ? 'query-inline-description' : 'widget-composer-question'}
                  className="min-h-11 lg:min-h-9 rounded-lg border border-field-border bg-card px-3 py-1.5 text-sm max-lg:text-base text-foreground placeholder:text-field-placeholder focus:outline-none focus:border-primary"
                />
              </label>

              {resolvedView === 'table' && (
                <>
                  <label className="flex flex-col gap-1">
                    <span className="text-xs font-semibold text-muted-foreground">Columns</span>
                    <input
                      type="text"
                      data-testid="query-inline-columns"
                      value={columnsDraft}
                      onChange={(e) => {
                        const next = e.target.value;
                        setColumnsDraft(next);
                        const cols = next
                          .split(',')
                          .map((c) => c.trim())
                          .filter(Boolean);
                        lastEmittedColsRef.current = cols.join(', ');
                        onChange({ ...value, columns: cols.length > 0 ? cols : undefined });
                      }}
                      placeholder="Auto (e.g. effort, reps, calc.e1rm)"
                      className="min-h-11 lg:min-h-9 rounded-lg border border-field-border bg-card px-2.5 py-1.5 font-mono text-xs max-lg:text-base text-foreground placeholder:text-field-placeholder"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-xs font-semibold text-muted-foreground">Sort</span>
                    <input
                      type="text"
                      data-testid="query-inline-sort"
                      value={sortDraft}
                      onChange={(e) => {
                        const next = e.target.value;
                        setSortDraft(next);
                        const parsedSort = parseSortInput(next);
                        lastEmittedSortRef.current = formatSortInput(parsedSort);
                        onChange({ ...value, sort: parsedSort });
                      }}
                      placeholder="e.g. calc.e1rm desc"
                      className="min-h-11 lg:min-h-9 rounded-lg border border-field-border bg-card px-2.5 py-1.5 font-mono text-xs max-lg:text-base text-foreground placeholder:text-field-placeholder"
                    />
                  </label>
                  <div className="sm:col-span-2">
                    <label className="inline-flex min-h-11 lg:min-h-9 cursor-pointer items-center gap-2 text-xs text-foreground">
                      <input
                        type="checkbox"
                        data-testid="query-inline-compare-pr"
                        checked={value.comparePr !== false}
                        onChange={(e) =>
                          onChange({
                            ...value,
                            comparePr: e.target.checked ? undefined : false,
                          })
                        }
                        className="size-4 rounded border-field-border"
                      />
                      <span>Highlight PRs</span>
                    </label>
                  </div>
                </>
              )}

              {!isInline && (
                <div className="flex flex-col gap-1 sm:col-span-2">
                  <span className="text-xs font-semibold text-muted-foreground">Card width</span>
                  <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-border bg-card p-1 self-start">
                    {SPAN_OPTIONS.map((option) => {
                      const active = option.span === value.span;
                      return (
                        <button
                          key={option.label}
                          type="button"
                          aria-pressed={active}
                          onClick={() => onChange({ ...value, span: option.span })}
                          className={cn(
                            'min-h-9 max-lg:min-h-11 lg:min-h-8 rounded-md px-2.5 py-1 text-xs transition-colors',
                            active
                              ? 'bg-primary text-primary-foreground font-medium'
                              : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                          )}
                        >
                          {option.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <label className="flex flex-col gap-1 sm:col-span-2">
                <span className="text-xs font-semibold text-muted-foreground">
                  Goal &amp; targets{' '}
                  <span className="font-normal text-muted-foreground">
                    (e.g. 300 or goal=$squatGoal)
                  </span>
                </span>
                <input
                  type="text"
                  value={paramsText}
                  onChange={(e) => {
                    const next = e.target.value;
                    setParamsText(next);
                    const parsedParams = parseParamsField(next);
                    const preservedInternal: Record<string, string> = {};
                    for (const [k, v] of Object.entries(value.attributes ?? {})) {
                      if (INTERNAL_WIDGET_ATTRIBUTES.has(k)) preservedInternal[k] = v;
                    }
                    const mergedAttrs = {
                      ...preservedInternal,
                      ...(parsedParams.attributes ?? {}),
                    };
                    const nextObj: QueryBlockObject = {
                      ...value,
                      goal: parsedParams.goal,
                      targets: parsedParams.targets,
                      attributes: Object.keys(mergedAttrs).length > 0 ? mergedAttrs : undefined,
                    };
                    lastEmittedParamsRef.current = formatParamsField(nextObj);
                    onChange(nextObj);
                  }}
                  placeholder="300 or goal=$squatGoal"
                  data-testid={isInline ? 'query-inline-goal' : 'widget-composer-params'}
                  className="min-h-11 lg:min-h-9 rounded-lg border border-field-border bg-card px-3 py-1.5 font-mono text-sm max-lg:text-base text-foreground placeholder:text-field-placeholder focus:outline-none focus:border-primary"
                />
              </label>
            </div>
          </div>
        </details>
      )}
    </div>
  );
}
