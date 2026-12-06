/**
 * Reusable Dual-Lens Trace & Analytics Inspector.
 *
 * Designed to be mounted both inside the Runtime Scenario Workbench
 * (`RuntimeScenarioView`, `RuntimeScenarioBuilder`, `StepUiPreview`) and in
 * standalone runtime / app stories.
 *
 * Two lenses over the same `RuntimeTrace` + `IOutputStatement[]` stream:
 *   1. Dev / Runtime Trace — filter by `outputType`, inspect `IMetric` chips
 *      color-coded by `MetricOrigin`, `Spans`/`Elapsed`/`Total`/`Diagnostic`
 *      badges, live `trace.invariants()` status, and one-click "Pin assertion".
 *   2. User-Level Analytics — finalized `'analytics'` summaries,
 *      `LiveSessionTelemetry` summary cards & round splits, and
 *      `SessionOutputsTable`.
 */

import { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Check,
  CheckCircle2,
  Clock,
  Layers,
  Pin,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  X,
  XCircle,
} from 'lucide-react';
import {
  MetricType,
  type IMetric,
  type IOutputStatement,
  type LiveSessionTelemetryFrame,
  type OutputStatementType,
} from '@bitcobblers/wod-wiki-engine';
import type {
  AnalyticsSummaryRow,
  RuntimeTrace,
  ScenarioAssertionDiff,
} from '@bitcobblers/wod-wiki-lang';
import { SessionOutputsTable } from '../workbench/LanguageWorkbench';

export interface TraceAnalyticsPanelProps {
  trace: RuntimeTrace;
  outputs: readonly IOutputStatement[];
  finalizedAnalytics?: readonly IOutputStatement[];
  telemetry?: LiveSessionTelemetryFrame;
  assertionDiffs?: readonly ScenarioAssertionDiff[];
  pinnedAssertions?: readonly string[];
  onPinAssertion?: (expression: string) => void;
  onRemoveAssertion?: (expression: string) => void;
  defaultTab?: 'trace' | 'analytics';
  'data-testid'?: string;
}

type OutputTypeFilter = 'all' | 'segment' | 'analytics' | 'system' | 'compiler' | 'event';

const OUTPUT_TYPE_FILTERS: readonly OutputTypeFilter[] = [
  'all',
  'segment',
  'analytics',
  'system',
  'compiler',
  'event',
];

const OUTPUT_TYPE_BADGE: Record<string, string> = {
  segment: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300',
  analytics: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  system: 'bg-slate-500/15 text-slate-700 dark:text-slate-300',
  compiler: 'bg-violet-500/15 text-violet-700 dark:text-violet-300',
  event: 'bg-amber-500/15 text-amber-800 dark:text-amber-300',
};

function normalizeOriginGroup(origin: string | undefined): 'parser' | 'runtime' | 'calculated' | 'user' | 'hinted' {
  switch (origin) {
    case 'parser':
      return 'parser';
    case 'runtime':
    case 'compiler':
      return 'runtime';
    case 'analyzed':
    case 'analyzed-estimated':
      return 'calculated';
    case 'user':
    case 'tracked':
      return 'user';
    case 'hinted':
      return 'hinted';
    default:
      return 'runtime';
  }
}

const ORIGIN_CHIP_CLASS: Record<'parser' | 'runtime' | 'calculated' | 'user' | 'hinted', string> = {
  parser:
    'border-sky-300/80 dark:border-sky-700/80 bg-sky-500/10 text-sky-800 dark:text-sky-200',
  runtime:
    'border-indigo-300/80 dark:border-indigo-700/80 bg-indigo-500/10 text-indigo-800 dark:text-indigo-200',
  calculated:
    'border-emerald-300/80 dark:border-emerald-700/80 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200',
  user:
    'border-amber-300/80 dark:border-amber-700/80 bg-amber-500/10 text-amber-800 dark:text-amber-200',
  hinted:
    'border-fuchsia-300/80 dark:border-fuchsia-700/80 bg-fuchsia-500/10 text-fuchsia-800 dark:text-fuchsia-200',
};

function formatMs(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function extractNumericAndUnit(metric: IMetric): { value?: number; unit?: string } {
  const val = metric.value;
  if (typeof val === 'number' && Number.isFinite(val)) {
    return { value: val, ...(metric.unit ? { unit: metric.unit } : {}) };
  }
  if (val && typeof val === 'object' && !Array.isArray(val)) {
    const obj = val as Record<string, unknown>;
    const rawNum = obj.amount ?? obj.value ?? obj.count;
    const rawUnit = obj.unit ?? obj.units ?? metric.unit;
    if (typeof rawNum === 'number' && Number.isFinite(rawNum)) {
      return {
        value: rawNum,
        ...(typeof rawUnit === 'string' && rawUnit ? { unit: rawUnit } : {}),
      };
    }
  }
  return {};
}

function formatMetricValue(metric: IMetric): string {
  if (metric.image && metric.image.trim().length > 0) {
    return metric.image.trim();
  }
  const { value, unit } = extractNumericAndUnit(metric);
  if (value !== undefined) {
    const formatted = Number.isInteger(value) ? String(value) : value.toFixed(1);
    return unit ? `${formatted} ${unit}` : formatted;
  }
  if (typeof metric.value === 'string') return metric.value;
  if (typeof metric.value === 'boolean') return String(metric.value);
  if (Array.isArray(metric.value)) return `[${metric.value.length}]`;
  if (metric.value && typeof metric.value === 'object') {
    const obj = metric.value as Record<string, unknown>;
    if (typeof obj.name === 'string') return obj.name;
    if (typeof obj.label === 'string') return obj.label;
    if (typeof obj.event === 'string') return obj.event;
    return JSON.stringify(obj);
  }
  return '';
}

function getEffortName(stmt: IOutputStatement): string | undefined {
  const effortMetric = stmt.metrics.find((m) => m.type === MetricType.Effort);
  if (!effortMetric) return undefined;
  if (typeof effortMetric.value === 'string' && effortMetric.value.trim()) {
    return effortMetric.value.trim();
  }
  if (effortMetric.image && effortMetric.image.trim()) {
    return effortMetric.image.trim();
  }
  return undefined;
}

function getRoundNumber(stmt: IOutputStatement): number | undefined {
  const roundMetric = stmt.metrics.find((m) => m.type === MetricType.CurrentRound);
  if (!roundMetric) return undefined;
  if (typeof roundMetric.value === 'number' && Number.isFinite(roundMetric.value)) {
    return roundMetric.value;
  }
  return undefined;
}

function buildMetricAssertion(stmt: IOutputStatement, metric: IMetric): string | null {
  const originGroup = normalizeOriginGroup(metric.origin);

  if (metric.type === MetricType.Diagnostic) {
    const effort = getEffortName(stmt);
    const round = getRoundNumber(stmt);
    const filters: string[] = [];
    if (effort) filters.push(`effort="${effort.replace(/"/g, '')}"`);
    else if (stmt.blockType) filters.push(`blockType="${stmt.blockType}"`);
    if (round !== undefined) filters.push(`round=${round}`);
    const filterStr = filters.length > 0 ? `[${filters.join(' ')}]` : '';

    const meta = (metric as unknown as { metadata?: Record<string, unknown> }).metadata;
    const missing = Array.isArray(meta?.missing) ? (meta.missing as string[]) : [];
    if (missing.length > 0) {
      return `segments${filterStr}.diagnostic missing=${missing[0]}`;
    }
    if (typeof meta?.target === 'string' && meta.target) {
      return `segments${filterStr}.diagnostic target=${meta.target}`;
    }
    return `diagnostics.count >= 1`;
  }

  const { value, unit } = extractNumericAndUnit(metric);
  if (value === undefined) return null;

  const isInt = Number.isInteger(value);
  const op = isInt ? '==' : '~=';
  const numText = isInt ? String(value) : value.toFixed(1);
  const unitSuffix = unit ? ` ${unit}` : '';

  if (stmt.outputType === 'analytics') {
    return `analytics[metric="${metric.type}"] ${op} ${numText}${unitSuffix}`;
  }

  const scope = stmt.outputType === 'segment' ? 'segments' : 'outputs';
  const filters: string[] = [];
  const effort = getEffortName(stmt);
  const round = getRoundNumber(stmt);
  if (effort) {
    filters.push(`effort="${effort.replace(/"/g, '')}"`);
  } else if (stmt.blockType) {
    filters.push(`blockType="${stmt.blockType}"`);
  }
  if (round !== undefined) {
    filters.push(`round=${round}`);
  }
  const filterStr = filters.length > 0 ? `[${filters.join(' ')}]` : '';
  return `${scope}${filterStr}.${metric.type}@${originGroup} ${op} ${numText}${unitSuffix}`;
}

function buildSummaryAssertion(row: AnalyticsSummaryRow): string {
  const isInt = Number.isInteger(row.value);
  const op = isInt ? '==' : '~=';
  const numText = isInt ? String(row.value) : row.value.toFixed(1);
  const unitSuffix = row.unit ? ` ${row.unit}` : '';
  if (row.metricType) {
    return `analytics[metric="${row.metricType}"] ${op} ${numText}${unitSuffix}`;
  }
  return `summary["${row.name.replace(/"/g, '')}"] ${op} ${numText}${unitSuffix}`;
}

export function TraceAnalyticsPanel({
  trace,
  outputs,
  finalizedAnalytics,
  telemetry,
  assertionDiffs = [],
  pinnedAssertions = [],
  onPinAssertion,
  onRemoveAssertion,
  defaultTab = 'trace',
  'data-testid': testId = 'trace-analytics-panel',
}: TraceAnalyticsPanelProps) {
  const [activeTab, setActiveTab] = useState<'trace' | 'analytics'>(defaultTab);
  const [outputFilter, setOutputFilter] = useState<OutputTypeFilter>('all');
  const [showInvariantsDetail, setShowInvariantsDetail] = useState(false);

  const violations = useMemo(() => trace.invariants(), [trace]);
  const summaries = useMemo(() => trace.summaries(), [trace]);
  const diagnostics = useMemo(() => trace.diagnostics(), [trace]);

  const countsByType = useMemo(() => {
    const counts: Record<OutputTypeFilter, number> = {
      all: outputs.length,
      segment: 0,
      analytics: 0,
      system: 0,
      compiler: 0,
      event: 0,
    };
    for (const stmt of outputs) {
      const t = stmt.outputType as OutputStatementType;
      if (t in counts) {
        counts[t as keyof typeof counts] += 1;
      }
    }
    return counts;
  }, [outputs]);

  const filteredOutputs = useMemo(() => {
    if (outputFilter === 'all') return outputs;
    return outputs.filter((o) => o.outputType === outputFilter);
  }, [outputs, outputFilter]);

  const pinnedSet = useMemo(() => new Set(pinnedAssertions), [pinnedAssertions]);
  const failedExprMap = useMemo(() => {
    const map = new Map<string, ScenarioAssertionDiff>();
    for (const d of assertionDiffs) {
      map.set(d.expression, d);
    }
    return map;
  }, [assertionDiffs]);

  const analyticsCount = finalizedAnalytics?.length ?? summaries.length;

  return (
    <section
      className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/50 overflow-hidden"
      data-testid={testId}
    >
      {/* Header & Dual-Lens Tab Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-900/60 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="tablist"
            aria-label="Trace and Analytics Inspector"
            className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-0.5 text-xs"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'trace'}
              onClick={() => setActiveTab('trace')}
              data-testid="trace-tab-dev"
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition-colors ${
                activeTab === 'trace'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Terminal size={12} />
              Dev / Runtime Trace ({outputs.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'analytics'}
              onClick={() => setActiveTab('analytics')}
              data-testid="trace-tab-analytics"
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition-colors ${
                activeTab === 'analytics'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <BarChart3 size={12} />
              User Analytics ({analyticsCount})
            </button>
          </div>
        </div>

        {/* Live Invariants Pill + Optional Pin */}
        <div className="flex flex-wrap items-center gap-1.5">
          {diagnostics.length > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-medium text-amber-800 dark:text-amber-200">
              <AlertTriangle size={11} />
              {diagnostics.length} diagnostic{diagnostics.length === 1 ? '' : 's'}
            </span>
          )}
          <button
            type="button"
            onClick={() => setShowInvariantsDetail((v) => !v)}
            data-testid="trace-invariants-pill"
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition-colors ${
              violations.length === 0
                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25'
                : 'bg-red-500/15 text-red-700 dark:text-red-300 hover:bg-red-500/25'
            }`}
          >
            {violations.length === 0 ? (
              <>
                <ShieldCheck size={12} /> Invariants OK
              </>
            ) : (
              <>
                <ShieldAlert size={12} /> {violations.length} Invariant Violation
                {violations.length === 1 ? '' : 's'}
              </>
            )}
          </button>
          {onPinAssertion && (
            <button
              type="button"
              onClick={() => onPinAssertion('invariants')}
              disabled={pinnedSet.has('invariants')}
              title="Pin invariants check to ## Assertions"
              className="inline-flex items-center gap-1 rounded-md border border-slate-300 dark:border-slate-600 px-2 py-0.5 text-[10px] font-medium hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
            >
              {pinnedSet.has('invariants') ? <Check size={10} /> : <Pin size={10} />}
              Pin invariants
            </button>
          )}
        </div>
      </div>

      {/* Expandable Invariant Violations Drawer */}
      {showInvariantsDetail && violations.length > 0 && (
        <div
          className="border-b border-red-200 dark:border-red-900/60 bg-red-500/10 px-4 py-2.5 text-xs text-red-800 dark:text-red-200 space-y-1"
          data-testid="trace-invariants-violations"
        >
          {violations.map((v, idx) => (
            <div key={idx} className="font-mono text-[11px]">
              <span className="font-semibold">[{v.code}]</span> {v.message}
            </div>
          ))}
        </div>
      )}

      {/* Scenario Assertion Diffs / Pinned Trace Assertions Strip */}
      {(assertionDiffs.length > 0 || pinnedAssertions.length > 0) && (
        <div className="border-b border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-950/30 px-4 py-2.5 space-y-1.5">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Trace Assertions ({pinnedAssertions.length > 0 ? pinnedAssertions.length : assertionDiffs.length})
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(pinnedAssertions.length > 0
              ? pinnedAssertions
              : assertionDiffs.map((d) => d.expression)
            ).map((expr) => {
              const diff = failedExprMap.get(expr);
              return (
                <span
                  key={expr}
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-mono text-[11px] ${
                    diff
                      ? 'bg-red-500/15 text-red-700 dark:text-red-300'
                      : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                  }`}
                >
                  {diff ? <XCircle size={11} /> : <CheckCircle2 size={11} />}
                  <span>{expr}</span>
                  {diff && (
                    <span className="opacity-80">
                      (expected {diff.expected}, got {diff.actual})
                    </span>
                  )}
                  {onRemoveAssertion && (
                    <button
                      type="button"
                      onClick={() => onRemoveAssertion(expr)}
                      aria-label={`Remove assertion ${expr}`}
                      className="ml-0.5 opacity-60 hover:opacity-100"
                    >
                      <X size={10} />
                    </button>
                  )}
                </span>
              );
            })}
          </div>
        </div>
      )}

      {/* Pane 1: Dev / Runtime Trace */}
      {activeTab === 'trace' && (
        <div className="space-y-3 p-4" data-testid="trace-pane-dev">
          {/* OutputType Filter Pills + Origin Legend */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1">
              {OUTPUT_TYPE_FILTERS.map((kind) => {
                const active = outputFilter === kind;
                return (
                  <button
                    key={kind}
                    type="button"
                    onClick={() => setOutputFilter(kind)}
                    data-testid={`trace-filter-${kind}`}
                    className={`rounded-full px-2.5 py-0.5 font-mono text-[11px] transition-colors ${
                      active
                        ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-semibold'
                        : 'border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {kind} ({countsByType[kind]})
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-1 text-[10px]">
              <span className="text-slate-400 mr-0.5">Origin:</span>
              {(['parser', 'runtime', 'calculated', 'user', 'hinted'] as const).map((origin) => (
                <span
                  key={origin}
                  className={`rounded border px-1.5 py-0.5 font-mono ${ORIGIN_CHIP_CLASS[origin]}`}
                >
                  {origin}
                </span>
              ))}
            </div>
          </div>

          {filteredOutputs.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 p-6 text-center text-xs text-slate-400">
              No {outputFilter === 'all' ? '' : `${outputFilter} `}outputs recorded yet.
            </div>
          ) : (
            <div className="max-h-96 space-y-2 overflow-auto pr-1">
              {filteredOutputs.map((stmt) => {
                const effort = getEffortName(stmt);
                const round = getRoundNumber(stmt);
                const spansMetric = stmt.metrics.find((m) => m.type === MetricType.Spans);
                const elapsedMetric = stmt.metrics.find((m) => m.type === MetricType.Elapsed);
                const totalMetric = stmt.metrics.find((m) => m.type === MetricType.Total);
                const diagMetrics = stmt.metrics.filter((m) => m.type === MetricType.Diagnostic);
                const spanCount = Array.isArray(spansMetric?.value)
                  ? spansMetric.value.length
                  : undefined;
                const elapsedVal =
                  typeof elapsedMetric?.value === 'number' ? elapsedMetric.value : undefined;
                const totalVal =
                  typeof totalMetric?.value === 'number' ? totalMetric.value : undefined;
                const completionReason = (stmt as unknown as { completionReason?: string })
                  .completionReason;

                return (
                  <div
                    key={stmt.id}
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900/40 p-2.5 space-y-2 text-xs"
                  >
                    {/* Statement Header Row */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                          OUTPUT_TYPE_BADGE[stmt.outputType] ?? OUTPUT_TYPE_BADGE.system
                        }`}
                      >
                        {stmt.outputType}
                      </span>
                      {stmt.blockType && (
                        <span className="font-mono text-[11px] font-semibold text-slate-800 dark:text-slate-100">
                          {stmt.blockType}
                        </span>
                      )}
                      {effort && (
                        <span className="text-[11px] font-medium text-slate-700 dark:text-slate-200">
                          {effort}
                        </span>
                      )}
                      {round !== undefined && (
                        <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-medium text-amber-800 dark:text-amber-300">
                          R{round}
                        </span>
                      )}
                      {completionReason && (
                        <span className="rounded bg-slate-200/80 dark:bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-600 dark:text-slate-300">
                          {completionReason}
                        </span>
                      )}

                      {/* Timing & Diagnostic Badges */}
                      <div className="ml-auto flex flex-wrap items-center gap-1 font-mono text-[10px]">
                        {spanCount !== undefined && (
                          <span className="inline-flex items-center gap-0.5 rounded bg-slate-200/70 dark:bg-slate-800 px-1.5 py-0.5 text-slate-600 dark:text-slate-300">
                            <Layers size={9} /> Spans: {spanCount}
                          </span>
                        )}
                        {elapsedVal !== undefined && (
                          <span className="inline-flex items-center gap-0.5 rounded bg-sky-500/15 px-1.5 py-0.5 text-sky-700 dark:text-sky-300">
                            <Clock size={9} /> Elapsed: {formatMs(elapsedVal)}
                          </span>
                        )}
                        {totalVal !== undefined && (
                          <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 text-indigo-700 dark:text-indigo-300">
                            Total: {formatMs(totalVal)}
                          </span>
                        )}
                        {diagMetrics.length > 0 && (
                          <span className="inline-flex items-center gap-0.5 rounded bg-amber-500/20 px-1.5 py-0.5 font-semibold text-amber-800 dark:text-amber-200">
                            <AlertTriangle size={9} /> Diagnostic ({diagMetrics.length})
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Origin-Coded IMetric Chips + One-Click Pin Assertion */}
                    {stmt.metrics.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {stmt.metrics.map((metric, mi) => {
                          const originGroup = normalizeOriginGroup(metric.origin);
                          const valStr = formatMetricValue(metric);
                          const assertionExpr = onPinAssertion
                            ? buildMetricAssertion(stmt, metric)
                            : null;
                          const isPinned = assertionExpr ? pinnedSet.has(assertionExpr) : false;

                          return (
                            <span
                              key={mi}
                              className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10px] ${ORIGIN_CHIP_CLASS[originGroup]}`}
                              title={`type=${metric.type} origin=${metric.origin ?? 'unknown'}`}
                            >
                              <span className="font-semibold">{metric.type}</span>
                              {valStr && <span>{valStr}</span>}
                              <span className="opacity-65">@{originGroup}</span>
                              {assertionExpr && onPinAssertion && (
                                <button
                                  type="button"
                                  onClick={() => onPinAssertion(assertionExpr)}
                                  disabled={isPinned}
                                  title={`Pin assertion: ${assertionExpr}`}
                                  aria-label={`Pin assertion ${assertionExpr}`}
                                  className="ml-0.5 rounded p-0.5 hover:bg-black/10 dark:hover:bg-white/10 disabled:opacity-50"
                                >
                                  {isPinned ? <Check size={9} /> : <Pin size={9} />}
                                </button>
                              )}
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Pane 2: User-Level Analytics */}
      {activeTab === 'analytics' && (
        <div className="space-y-4 p-4" data-testid="trace-pane-analytics">
          {/* Finalized Analytics Summaries */}
          {summaries.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                <Activity size={12} className="text-emerald-500" />
                Finalized Analytics Summaries ({summaries.length})
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                {summaries.map((row, idx) => {
                  const expr = buildSummaryAssertion(row);
                  const isPinned = pinnedSet.has(expr);
                  return (
                    <div
                      key={`${row.name}-${row.metricType}-${idx}`}
                      className="rounded-lg border border-emerald-200/80 dark:border-emerald-800/60 bg-emerald-500/5 px-2.5 py-2 space-y-1"
                    >
                      <div className="flex items-start justify-between gap-1">
                        <span className="truncate text-[10px] font-medium text-slate-600 dark:text-slate-300">
                          {row.name}
                        </span>
                        {onPinAssertion && (
                          <button
                            type="button"
                            onClick={() => onPinAssertion(expr)}
                            disabled={isPinned}
                            title={`Pin assertion: ${expr}`}
                            aria-label={`Pin analytics assertion ${expr}`}
                            className="shrink-0 rounded p-0.5 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/15 disabled:opacity-50"
                          >
                            {isPinned ? <Check size={10} /> : <Pin size={10} />}
                          </button>
                        )}
                      </div>
                      <div className="font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                        {Number.isInteger(row.value) ? row.value : row.value.toFixed(1)}
                        {row.unit ? (
                          <span className="ml-1 text-[11px] font-normal text-slate-500">
                            {row.unit}
                          </span>
                        ) : null}
                      </div>
                      <div className="font-mono text-[9px] text-slate-400">
                        {row.metricType} · {normalizeOriginGroup(row.origin)}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* LiveSessionTelemetry Summary Metrics & Round Splits */}
          {telemetry && (telemetry.summaries.length > 0 || telemetry.splits.length > 0) && (
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
              {telemetry.summaries.length > 0 && (
                <div className="md:col-span-5 space-y-1.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Live Telemetry Summary
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {telemetry.summaries.map((m) => (
                      <div
                        key={m.key}
                        className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/40 px-2.5 py-2"
                      >
                        <div className="truncate text-[10px] text-slate-500 dark:text-slate-400">
                          {m.label}
                        </div>
                        <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums">
                          {Number.isInteger(m.value) ? m.value : m.value.toFixed(1)}
                          {m.unit ? (
                            <span className="ml-1 text-[11px] font-normal text-slate-500">
                              {m.unit}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {telemetry.splits.length > 0 && (
                <div
                  className={`${
                    telemetry.summaries.length > 0 ? 'md:col-span-7' : 'md:col-span-12'
                  } space-y-1.5`}
                >
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Round &amp; Effort Splits
                  </div>
                  <div className="max-h-44 overflow-auto rounded-lg border border-slate-200 dark:border-slate-700">
                    <table className="w-full text-left text-[11px]">
                      <thead className="bg-slate-50 dark:bg-slate-800/60 text-[10px] uppercase text-slate-500 dark:text-slate-400">
                        <tr>
                          <th className="px-2.5 py-1.5 font-semibold">Segment</th>
                          <th className="px-2.5 py-1.5 font-semibold">Round</th>
                          <th className="px-2.5 py-1.5 font-semibold text-right">Duration</th>
                          <th className="px-2.5 py-1.5 font-semibold text-right">Delta</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                        {telemetry.splits.map((row) => (
                          <tr key={row.id}>
                            <td className="px-2.5 py-1.5 font-medium">{row.label}</td>
                            <td className="px-2.5 py-1.5 font-mono text-slate-500">
                              {row.round !== undefined
                                ? `R${row.round}${row.totalRounds !== undefined ? `/${row.totalRounds}` : ''}`
                                : '—'}
                            </td>
                            <td className="px-2.5 py-1.5 text-right font-mono tabular-nums">
                              {formatMs(row.elapsedMs)}
                            </td>
                            <td className="px-2.5 py-1.5 text-right font-mono">
                              {row.deltaLabel ? (
                                <span
                                  className={`rounded px-1.5 py-0.5 text-[10px] ${
                                    row.deltaMs && row.deltaMs > 0
                                      ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                      : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                  }`}
                                >
                                  {row.deltaLabel}
                                </span>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Full Session Outputs Table + WQL Filter */}
          <div>
            {outputs.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 p-6 text-center text-xs text-slate-400">
                No session outputs emitted yet. Advance the timeline to watch outputs and analytics
                accumulate.
              </div>
            ) : (
              <SessionOutputsTable outputs={[...outputs]} initialQuery="all" />
            )}
          </div>
        </div>
      )}
    </section>
  );
}
