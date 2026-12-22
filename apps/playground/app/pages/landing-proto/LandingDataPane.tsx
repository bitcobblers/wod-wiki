import type React from 'react';
import { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Database,
  Maximize2,
  SkipForward,
  Sparkles,
  Table2,
  Terminal,
} from 'lucide-react';
import type { EventRecord, ICodeStatement, IMetric, IOutputStatement } from '@bitcobblers/wod-wiki-core';
import {
  formatTimeMMSS,
  MetricType,
  metricPresentation,
  type LiveSessionTelemetryFrame,
} from '@bitcobblers/wod-wiki-engine';
import {
  parseQuery,
  type RowsQueryResult,
  type RowsRun,
} from '@bitcobblers/wod-wiki-wql';
import {
  ResultsSpreadsheetGrid,
  RowsTable,
  SessionSummaryCard,
} from '@bitcobblers/wod-wiki-ui';
import {
  Badge,
  Button,
  Tabs,
  TabsList,
  TabsPanel,
  TabsTab,
} from '@bitcobblers/wod-wiki-ui/primitives';
import { ParsedQueryChips } from '@/components/organisms/analytics';
import type { LandingExecutionStatus } from './useLandingRuntime';
import { TEST_IDS } from '@/lib/testIds';
import { cn } from '@/lib/utils';

interface LandingDataPaneProps {
  readonly liveOutputs: readonly IOutputStatement[];
  readonly liveEvents: readonly EventRecord[];
  readonly compiledStatements?: readonly ICodeStatement[];
  readonly rowsRun: RowsRun | null;
  readonly rowsQueryResult: RowsQueryResult | null;
  readonly telemetry: LiveSessionTelemetryFrame;
  readonly elapsedTime: number;
  readonly executionStatus: LandingExecutionStatus;
  readonly canStart: boolean;
  readonly canNext: boolean;
  readonly advancePulseCount: number;
  readonly isExpanded: boolean;
  readonly isMobile: boolean;
  readonly onExpand: () => void;
  readonly onStart: () => void;
  readonly onNext: () => void;
  readonly suppressExpandedTestId?: boolean;
  readonly hideHeaderAction?: boolean;
}

type DrillDownTab = 'review' | 'events' | 'wql';

const METRIC_BADGE_CLASSES: Partial<Record<string, string>> = {
  [MetricType.Rep]: 'border-metric-rep/40 bg-metric-rep/15 text-metric-rep',
  [MetricType.Resistance]: 'border-metric-resistance/40 bg-metric-resistance/15 text-metric-resistance',
  [MetricType.Duration]: 'border-metric-time/40 bg-metric-time/15 text-metric-time',
  [MetricType.Distance]: 'border-metric-distance/40 bg-metric-distance/15 text-metric-distance',
  [MetricType.Rounds]: 'border-metric-rounds/40 bg-metric-rounds/15 text-metric-rounds',
  [MetricType.CurrentRound]: 'border-metric-rounds/40 bg-metric-rounds/15 text-metric-rounds',
};

export function formatDurationCompact(ms: number | undefined): string {
  if (ms === undefined || !Number.isFinite(ms) || ms < 0) return '0.0s';
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  return formatTimeMMSS(ms);
}

export function summarizeOutput(output: IOutputStatement): {
  title: string;
  chips: Array<{ key: string; label: string; className: string }>;
  durationMs: number;
} {
  const metrics: readonly IMetric[] = output.metrics.toArray();
  const presented = metricPresentation
    .presentGroup(metrics, 'history-label')
    .filter((token) => token.visible);

  const effortLabel = presented
    .filter((token) => token.metric.type === MetricType.Effort || token.metric.type === MetricType.Action)
    .map((token) => token.label)
    .join(' ')
    .trim();

  const fallbackTitle = presented.map((token) => token.label).join(' ').trim();
  const title = effortLabel || fallbackTitle || output.sourceBlockKey;

  const chips = metrics
    .filter((m) =>
      m.type === MetricType.Rep ||
      m.type === MetricType.Resistance ||
      m.type === MetricType.Distance ||
      m.type === MetricType.CurrentRound,
    )
    .slice(0, 3)
    .map((m, idx) => {
      const valueText =
        m.type === MetricType.CurrentRound
          ? `Rd ${String(m.value)}`
          : m.image
            ? m.image
            : `${String(m.value ?? '')}${m.unit ? ` ${m.unit}` : ''}`.trim();
      return {
        key: `${m.type}-${idx}`,
        label: valueText,
        className:
          METRIC_BADGE_CLASSES[m.type] ??
          'border-border bg-muted text-foreground',
      };
    })
    .filter((chip) => chip.label.length > 0);

  const elapsedMetric = output.getMetric?.(MetricType.Elapsed);
  const rawElapsed = typeof elapsedMetric?.value === 'number' ? elapsedMetric.value : undefined;
  const spanDuration =
    output.timeSpan.ended !== undefined
      ? Math.max(0, output.timeSpan.ended - output.timeSpan.started)
      : 0;

  return {
    title,
    chips,
    durationMs: rawElapsed ?? spanDuration,
  };
}

export interface CompiledStatementSummary {
  readonly id: number;
  readonly line: number | undefined;
  readonly depth: number;
  readonly title: string;
  readonly chips: Array<{ key: string; label: string; className: string }>;
}

export function summarizeCompiledStatement(
  statement: ICodeStatement,
  byId: ReadonlyMap<number, ICodeStatement>,
): CompiledStatementSummary {
  let depth = 0;
  let cursor = statement.parent;
  while (cursor !== undefined && depth < 3) {
    depth += 1;
    cursor = byId.get(cursor)?.parent;
  }

  const metrics: readonly IMetric[] = statement.metrics ? statement.metrics.toArray() : [];
  const presented = metricPresentation
    .presentGroup(metrics, 'history-label')
    .filter((token) => token.visible);

  const effortLabel = presented
    .filter((token) => token.metric.type === MetricType.Effort || token.metric.type === MetricType.Action)
    .map((token) => token.label)
    .join(' ')
    .trim();

  const fallbackLabel = presented.map((token) => token.label).join(' ').trim();
  const title = effortLabel || fallbackLabel || statement.text?.trim() || `Step ${statement.id}`;

  const chips = metrics
    .filter(
      (m) =>
        m.type === MetricType.Rep ||
        m.type === MetricType.Resistance ||
        m.type === MetricType.Distance ||
        m.type === MetricType.Duration ||
        m.type === MetricType.Rounds,
    )
    .slice(0, 4)
    .map((m, idx) => {
      const label =
        m.type === MetricType.Rounds
          ? `${String(m.value ?? '')} rds`
          : m.image
            ? m.image
            : `${String(m.value ?? '')}${m.unit ? ` ${m.unit}` : ''}`.trim();
      return {
        key: `${m.type}-${idx}`,
        label,
        className:
          METRIC_BADGE_CLASSES[m.type] ??
          'border-border bg-muted text-foreground',
      };
    })
    .filter((chip) => chip.label.length > 0 && chip.label !== title);

  return {
    id: statement.id,
    line: statement.meta?.line ?? statement.line,
    depth,
    title,
    chips,
  };
}

export function LandingDataPane({
  liveOutputs,
  liveEvents,
  compiledStatements = [],
  rowsRun,
  rowsQueryResult,
  telemetry: _telemetry,
  elapsedTime,
  executionStatus,
  canStart,
  canNext,
  advancePulseCount,
  isExpanded,
  isMobile,
  onExpand,
  onStart,
  onNext,
  suppressExpandedTestId = false,
  hideHeaderAction = false,
}: LandingDataPaneProps) {
  const [activeTab, setActiveTab] = useState<DrillDownTab>('review');
  const [pulseActive, setPulseActive] = useState(false);

  useEffect(() => {
    if (advancePulseCount === 0) return;
    setPulseActive(true);
    const timer = window.setTimeout(() => setPulseActive(false), 1400);
    return () => window.clearTimeout(timer);
  }, [advancePulseCount]);

  const parsedWqlQuery = useMemo(
    () => parseQuery(':session{result:"live:proto-landing"}'),
    [],
  );

  const newestFirstOutputs = useMemo(
    () => [...liveOutputs].reverse(),
    [liveOutputs],
  );

  const compiledRows = useMemo(() => {
    const byId = new Map<number, ICodeStatement>();
    for (const stmt of compiledStatements) byId.set(stmt.id, stmt);
    return compiledStatements.map((stmt) => summarizeCompiledStatement(stmt, byId));
  }, [compiledStatements]);

  const recordCount = liveEvents.length;
  const summaryStats = rowsRun?.summary;

  if (!isExpanded) {
    return (
      <div
        onClick={onExpand}
        data-testid={TEST_IDS.LANDING_PHASE_DATA}
        className="group relative flex h-full w-full flex-col justify-between text-left cursor-pointer"
      >
        {/* Flush slim header aligned horizontally across all 3 slices */}
        <div className="shrink-0 border-b border-border/50 bg-muted/15">
          <div
            className={cn(
              'flex h-8 items-center justify-between gap-2 px-4',
              !isMobile && 'ml-[68%] w-[32%] pl-3.5 pr-4',
            )}
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <BarChart3 className="size-3.5 shrink-0 text-metric-effort" aria-hidden="true" />
              <span className="truncate text-xs font-semibold tracking-tight text-foreground">
                Drill Down
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <span
                data-testid={TEST_IDS.LANDING_DATA_RECORD_COUNT}
                className={cn(
                  'font-mono text-[11px] text-muted-foreground tabular-nums transition-transform duration-300 motion-reduce:transition-none',
                  pulseActive && 'scale-105 text-primary font-semibold',
                )}
              >
                {recordCount} {recordCount === 1 ? 'record' : 'records'}
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onExpand();
                }}
                aria-label="Expand Drill Down"
                className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-muted-foreground transition-colors hover:text-primary cursor-pointer"
              >
                <Maximize2 className="size-3" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>

        {/* Flush edge-to-edge KPI + record ledger (or compiled statements before execution starts) */}
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-card">
          {newestFirstOutputs.length === 0 ? (
            compiledRows.length > 0 ? (
              <>
                <div className="shrink-0 border-b border-border/60 bg-muted/20">
                  <div
                    className={cn(
                      'flex items-center justify-between gap-2 px-4 py-1.5 text-[11px] font-mono text-muted-foreground tabular-nums',
                      !isMobile && 'ml-[68%] w-[32%] pl-3.5 pr-4',
                    )}
                  >
                    <span>Compiled plan</span>
                    <span className="font-semibold text-foreground">{compiledRows.length} steps</span>
                  </div>
                </div>
                <ul
                  className="min-h-0 flex-1 divide-y divide-border/60 overflow-y-auto"
                  aria-label="Compiled workout statements"
                >
                  {compiledRows.slice(0, 10).map((row, idx) => (
                    <li
                      key={`${row.id}-${idx}`}
                      className="transition-colors duration-200"
                    >
                      <div
                        className={cn(
                          'flex items-start justify-between gap-2 px-4 py-2 text-xs',
                          !isMobile && 'ml-[68%] w-[32%] pl-3.5 pr-4',
                        )}
                      >
                        <div
                          className="min-w-0 flex-1"
                          style={{ paddingLeft: row.depth > 0 ? `${row.depth * 10}px` : undefined }}
                        >
                          <span className="block truncate font-medium text-foreground">
                            {row.title}
                          </span>
                          {row.chips.length > 0 && (
                            <div className="mt-1 flex flex-wrap gap-1">
                              {row.chips.map((chip) => (
                                <span
                                  key={chip.key}
                                  className={cn(
                                    'rounded border px-1.5 py-0.5 font-mono text-[10px] leading-none tabular-nums',
                                    chip.className,
                                  )}
                                >
                                  {chip.label}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                        {row.line !== undefined && (
                          <span className="shrink-0 font-mono text-[10px] text-muted-foreground tabular-nums">
                            L{row.line}
                          </span>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <div
                className={cn(
                  'flex flex-1 flex-col items-center justify-center gap-1.5 px-4 py-4 text-center',
                  !isMobile && 'ml-[68%] w-[32%] pl-3.5 pr-4',
                )}
              >
                <Database className="size-4 text-muted-foreground" aria-hidden="true" />
                <p className="text-xs font-medium text-foreground">Waiting for workout block</p>
                <p className="text-[11px] leading-snug text-muted-foreground">
                  Add a fenced wod block to compile statements.
                </p>
              </div>
            )
          ) : (
            <>
              {summaryStats && (
                <div className="shrink-0 border-b border-border/60 bg-muted/20">
                  <div
                    className={cn(
                      'grid grid-cols-3 gap-2 px-4 py-1.5 text-[11px]',
                      !isMobile && 'ml-[68%] w-[32%] pl-3.5 pr-4',
                    )}
                  >
                    <div>
                      <span className="block text-[10px] text-muted-foreground">Reps</span>
                      <span className="font-mono font-semibold text-foreground tabular-nums">
                        {summaryStats.totalReps}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[10px] text-muted-foreground">Volume</span>
                      <span className="font-mono font-semibold text-foreground tabular-nums">
                        {summaryStats.totalVolume > 0
                          ? `${Math.round(summaryStats.totalVolume)} ${summaryStats.volumeUnit ?? ''}`.trim()
                          : '—'}
                      </span>
                    </div>
                    <div className="text-right">
                      <span className="block text-[10px] text-muted-foreground">Splits</span>
                      <span className="font-mono font-semibold text-foreground tabular-nums">
                        {summaryStats.splitCount}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              <ul
                className="min-h-0 flex-1 divide-y divide-border/60 overflow-y-auto"
                aria-label="Live emitted workout records"
              >
                {newestFirstOutputs.slice(0, 6).map((output, idx) => {
                  const row = summarizeOutput(output);
                  const isNewest = idx === 0 && pulseActive;
                  return (
                    <li
                      key={output.id}
                      data-testid={TEST_IDS.LANDING_DATA_RECORD_ROW}
                      className={cn(
                        'transition-colors duration-300 motion-reduce:transition-none',
                        isNewest && 'bg-primary/10',
                      )}
                    >
                      <div
                        className={cn(
                          'flex items-center justify-between gap-2 px-4 py-2 text-xs',
                          !isMobile && 'ml-[68%] w-[32%] pl-3.5 pr-4',
                        )}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate font-medium text-foreground">{row.title}</span>
                            {output.outputType === 'milestone' && (
                              <span className="rounded-full border border-metric-rounds/40 bg-metric-rounds/12 px-1.5 py-0.5 text-[10px] font-medium leading-none text-metric-rounds">
                                milestone
                              </span>
                            )}
                            {isNewest && (
                              <span className="rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-semibold leading-none text-primary-foreground">
                                NEW
                              </span>
                            )}
                          </div>
                          {row.chips.length > 0 && (
                            <div className="mt-1 flex flex-wrap gap-1">
                              {row.chips.map((chip) => (
                                <span
                                  key={chip.key}
                                  className={cn(
                                    'rounded border px-1.5 py-0.5 font-mono text-[10px] leading-none tabular-nums',
                                    chip.className,
                                  )}
                                >
                                  {chip.label}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                        <span className="shrink-0 font-mono text-[11px] font-semibold text-muted-foreground tabular-nums">
                          {formatDurationCompact(row.durationMs)}
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid={suppressExpandedTestId ? undefined : TEST_IDS.LANDING_PHASE_DATA_EXPANDED}
      className="flex h-full min-h-0 w-full flex-col bg-background"
    >
      <Tabs
        value={activeTab}
        onValueChange={(value) => setActiveTab(value as DrillDownTab)}
        className="flex h-full min-h-0 flex-col"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 bg-muted/20 px-4 py-2">
          <TabsList
            aria-label="Data inspection views"
            className="flex flex-wrap gap-1 rounded-lg border border-border bg-card p-0.5"
          >
            <TabsTab
              value="review"
              className="min-h-8 rounded-md px-3 py-1 text-xs font-semibold text-muted-foreground transition-colors hover:text-foreground data-selected:bg-primary data-selected:text-primary-foreground"
            >
              Session Review
            </TabsTab>
            <TabsTab
              value="events"
              className="min-h-8 rounded-md px-3 py-1 text-xs font-semibold text-muted-foreground transition-colors hover:text-foreground data-selected:bg-primary data-selected:text-primary-foreground"
            >
              Event Stream ({recordCount})
            </TabsTab>
            <TabsTab
              value="wql"
              className="min-h-8 rounded-md px-3 py-1 text-xs font-semibold text-muted-foreground transition-colors hover:text-foreground data-selected:bg-primary data-selected:text-primary-foreground"
            >
              Live WQL
            </TabsTab>
          </TabsList>

          {!hideHeaderAction && (
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs text-muted-foreground tabular-nums">
                {formatTimeMMSS(executionStatus === 'idle' ? 0 : elapsedTime)}
              </span>
              {executionStatus === 'idle' && canStart ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={onStart}
                  className="min-h-9 gap-1.5 rounded-full"
                >
                  <Sparkles className="size-3.5" aria-hidden="true" />
                  <span>Start Runtime</span>
                </Button>
              ) : canNext ? (
                <Button
                  type="button"
                  variant="default"
                  size="sm"
                  onClick={onNext}
                  data-testid={suppressExpandedTestId ? undefined : TEST_IDS.LANDING_DATA_STEP_NEXT}
                  className="min-h-9 gap-1.5 rounded-full"
                >
                  <span>Step Next</span>
                  <SkipForward className="size-3.5" aria-hidden="true" />
                </Button>
              ) : null}
            </div>
          )}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {!rowsRun || !rowsQueryResult ? (
            compiledRows.length > 0 ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Table2 className="size-4 text-primary" aria-hidden="true" />
                    <span>Compiled statements ready to execute — press Start to emit live EventRecords</span>
                  </div>
                  <Badge variant="outline" className="font-mono tabular-nums">
                    {compiledRows.length} compiled
                  </Badge>
                </div>
                <div className="overflow-x-auto rounded-xl border border-border bg-card">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-border bg-muted/35 text-muted-foreground">
                        <th className="px-3 py-2 font-medium w-14">Line</th>
                        <th className="px-3 py-2 font-medium">Statement</th>
                        <th className="px-3 py-2 font-medium">Compiled Metrics</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {compiledRows.map((row, idx) => (
                        <tr key={`${row.id}-${idx}`} className="hover:bg-muted/20">
                          <td className="px-3 py-2 font-mono text-[11px] text-muted-foreground tabular-nums">
                            {row.line !== undefined ? `L${row.line}` : idx + 1}
                          </td>
                          <td className="px-3 py-2 font-medium text-foreground">
                            <span style={{ paddingLeft: row.depth > 0 ? `${row.depth * 14}px` : undefined }}>
                              {row.title}
                            </span>
                          </td>
                          <td className="px-3 py-2">
                            <div className="flex flex-wrap gap-1">
                              {row.chips.length > 0 ? (
                                row.chips.map((chip) => (
                                  <span
                                    key={chip.key}
                                    className={cn(
                                      'rounded border px-1.5 py-0.5 font-mono text-[10px] leading-none tabular-nums',
                                      chip.className,
                                    )}
                                  >
                                    {chip.label}
                                  </span>
                                ))
                              ) : (
                                <span className="font-mono text-[11px] text-muted-foreground">—</span>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <div className="flex h-full min-h-[220px] flex-col items-center justify-center gap-3 rounded-xl border border-border bg-card p-6 text-center">
                <Database className="size-6 text-primary" aria-hidden="true" />
                <div className="space-y-1">
                  <h3 className="text-sm font-semibold text-foreground">No statements compiled yet</h3>
                  <p className="max-w-md text-xs text-muted-foreground">
                    Add a fenced wod block in Plan It to preview compiled statements, or start the clock to populate splits, summary metrics, and WQL results in real time.
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {canStart && executionStatus === 'idle' && (
                    <Button type="button" variant="default" size="sm" onClick={onStart} className="min-h-11 rounded-full px-5">
                      Start Workout
                    </Button>
                  )}
                  {canNext && executionStatus !== 'idle' && (
                    <Button type="button" variant="default" size="sm" onClick={onNext} className="min-h-11 rounded-full px-5">
                      Step Next to Emit Record
                    </Button>
                  )}
                </div>
              </div>
            )
          ) : (
            <>
              <TabsPanel value="review" className="space-y-4">
                <SessionSummaryCard
                  run={rowsRun}
                  bare
                  hideDrillActions
                  readOnly
                />
                <ResultsSpreadsheetGrid
                  run={rowsRun}
                  readOnly
                  showCustomSummariesStrip
                />
              </TabsPanel>

              <TabsPanel value="events" className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Table2 className="size-4 text-primary" aria-hidden="true" />
                    <span>Immutable EventRecords emitted by the shared runtime</span>
                  </div>
                  <Badge variant="outline" className="font-mono tabular-nums">
                    {liveEvents.length} rows
                  </Badge>
                </div>
                <div className="overflow-x-auto rounded-lg border border-border bg-card">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-border bg-muted/40 text-muted-foreground">
                        <th className="px-3 py-2 font-medium">#</th>
                        <th className="px-3 py-2 font-medium">Type</th>
                        <th className="px-3 py-2 font-medium">Source Block</th>
                        <th className="px-3 py-2 font-medium">Metrics</th>
                        <th className="px-3 py-2 font-medium text-right">Duration</th>
                      </tr>
                    </thead>
                    <tbody>
                      {liveEvents.map((ev, index) => {
                        const durationMs =
                          ev.timeSpan?.ended !== undefined && ev.timeSpan?.started !== undefined
                            ? Math.max(0, ev.timeSpan.ended - ev.timeSpan.started)
                            : 0;
                        const summary = liveOutputs[index]
                          ? summarizeOutput(liveOutputs[index]!)
                          : null;
                        return (
                          <tr key={ev.id} className="border-b border-border/50 last:border-0">
                            <td className="px-3 py-2 font-mono text-muted-foreground tabular-nums">
                              {index + 1}
                            </td>
                            <td className="px-3 py-2">
                              <Badge variant="secondary" className="font-mono text-[10px]">
                                {ev.outputType}
                              </Badge>
                            </td>
                            <td className="px-3 py-2 font-medium text-foreground">
                              {summary?.title ?? ev.sourceBlockKey}
                            </td>
                            <td className="px-3 py-2">
                              <div className="flex flex-wrap gap-1">
                                {summary?.chips.map((chip) => (
                                  <span
                                    key={chip.key}
                                    className={cn(
                                      'rounded border px-1.5 py-0.5 font-mono text-[10px] tabular-nums',
                                      chip.className,
                                    )}
                                  >
                                    {chip.label}
                                  </span>
                                ))}
                              </div>
                            </td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums text-muted-foreground">
                              {formatDurationCompact(durationMs)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </TabsPanel>

              <TabsPanel value="wql" className="space-y-4">
                <div className="rounded-lg border border-border bg-card p-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                      <Terminal className="size-3.5 text-primary" aria-hidden="true" />
                      <span>WQL Session Query</span>
                    </div>
                    <code className="rounded bg-muted px-2 py-0.5 font-mono text-xs text-foreground">
                      :session{'{'}result:&quot;live:proto-landing&quot;{'}'}
                    </code>
                  </div>
                  <ParsedQueryChips parsed={parsedWqlQuery} />
                </div>
                <RowsTable result={rowsQueryResult} />
              </TabsPanel>
            </>
          )}
        </div>
      </Tabs>
    </div>
  );
}
