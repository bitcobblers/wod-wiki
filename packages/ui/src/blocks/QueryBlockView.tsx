import { useEffect, useMemo, useRef, useState } from 'react';
import { ChartBar, Edit3 } from 'lucide-react';
import type { EventRecord, Note } from '@bitcobblers/wod-wiki-core';
import {
  parseQuery,
  parseDocument,
  isFindQuery,
  isPipelineQuery,
  substituteTokens,
  isDashboardWidgetType,
  unknownTokensMessage,
  unknownWidgetTypeMessage,
  SharedQueryDocumentRunner,
  isYamlQueryBlockBody,
  parseQueryBlock,
  queryBlockToDocumentText,
  queryBlockAttributes,
  type AnyParsedQuery,
  type RowsQueryResult,
} from '@bitcobblers/wod-wiki-wql';
import type { QueryExecutor } from '../contracts/query';
import { RowsTable } from '../widgets/RowsTable';
import type { InlineMetricEditPayload } from '../widgets/OutputStatementsTable';
import { RowsResultsChrome, useSessionPrHighlights } from './RowsResultsChrome';
import { SessionSummaryCard, type SessionActionContext } from './SessionSummaryCard';
import { WidgetChart, WidgetProblemBadge } from '../widgets/WidgetChart';
import {
  createExecutorDocumentHost,
  outputsToRunResult,
  type WidgetRunResult,
} from '../widgets/chartData';
import { useAnalyticsUnitPreference } from '../widgets/useAnalyticsUnitPreference';
import { extractBlockQueries } from '../utils/blockQueryPatcher';
import { WqlQueryInspectorModal } from './WqlQueryInspectorModal';

export interface QueryBlockViewProps {
  /** Raw text between the ```query fences — the WQL query string or Query Document body. */
  query: string;
  /** Injected QueryExecutor for executing WQL queries (zero singleton coupling). */
  executor?: QueryExecutor;
  /** Optional callback or subscription hook for when a result is saved. */
  onResultSaved?: (callback: () => void) => (() => void) | void;
  /** Present when the query block is editable — opens the WQL composer. */
  onSaveQuery?: (nextQuery: string) => void | Promise<void>;
  /** When multiple queries appear in one block, the index of this query. */
  queryIndex?: number;
  /** When true, editing the query is disallowed. */
  readOnly?: boolean;
  /** Fence-suffix widget type override (e.g. `query:timeseries`, `query:value`). */
  widgetType?: string;
  /** Frontmatter/syntax parse error for the enclosing widget block. */
  widgetError?: string;
  /** Token values from the note's frontmatter or entity scope, for `$token` substitution. */
  tokenValues?: Record<string, string>;
  /** Fence-tag presentation attributes (decision 22). */
  attributes?: Record<string, string>;
  /** Optional action for saving this query as a dashboard widget. */
  onAddToDashboard?: (ctx?: SessionActionContext) => void;
  /** Optional handler to open full spreadsheet results for a session. */
  onOpenResults?: (ctx: SessionActionContext) => void;
  /** Optional contextual page sources (`@session`, `@block`, `@notebook`, `@note`). */
  pageSources?: ReadonlyMap<string, { events: EventRecord[]; notes: Note[] }>;
  /** Optional RPE capture handler. */
  onCaptureRpe?: (resultId: string, rpe: number) => Promise<void>;
  /** Optional inline metric actuals editor (`captureMetricCorrection`). */
  onEditMetric?: (resultId: string, payload: InlineMetricEditPayload) => void | Promise<void>;
  /** Optional click handler for opening a note from :note results. */
  onOpenNote?: (item: { id: string; title?: string; blockContentId?: string }) => void;
  /** Optional resolver returning the destination href for an item in :note results. */
  noteHref?: (item: { id: string; title?: string; blockContentId?: string }) => string;
  /** Optional handler to reveal the raw fenced WQL source in the host editor. */
  onEditSource?: () => void;
  /** Preferred weight/display unit (`kg` | `lb`). Defaults to the global analytics unit preference. */
  preferredUnit?: string;
  /** Optional execution range start (ms epoch). */
  rangeStart?: number;
  /** Optional execution range end (ms epoch). */
  rangeEnd?: number;
}

export function QueryBlockView({
  query,
  executor,
  onResultSaved,
  onSaveQuery,
  queryIndex: _queryIndex = 0,
  readOnly = false,
  widgetType,
  widgetError,
  tokenValues,
  attributes,
  onAddToDashboard,
  onOpenResults,
  pageSources,
  onCaptureRpe,
  onEditMetric,
  onOpenNote,
  noteHref,
  onEditSource,
  preferredUnit,
  rangeStart,
  rangeEnd,
}: QueryBlockViewProps) {
  const { unit: storedUnit } = useAnalyticsUnitPreference();
  const effectivePreferredUnit = preferredUnit ?? storedUnit;
  const [isModalOpen, setIsModalOpen] = useState(false);

  const yamlObject = useMemo(
    () => (isYamlQueryBlockBody(query) ? parseQueryBlock(query) : undefined),
    [query],
  );

  const extracted = useMemo(() => (yamlObject ? [] : extractBlockQueries(query)), [query, yamlObject]);
  const rawBody = useMemo(() => {
    if (yamlObject) return queryBlockToDocumentText(yamlObject);
    const trimmed = query.trim();
    if (trimmed.includes('\n')) {
      const docParsed = parseDocument(trimmed);
      if (!docParsed.doc.degenerate && docParsed.diagnostics.length === 0 && docParsed.doc.assignments.length > 0) {
        return trimmed;
      }
    }
    return extracted.length > 0 ? extracted[0].query : query;
  }, [extracted, query, yamlObject]);

  const effectiveWidgetType = useMemo(() => {
    if (widgetType != null && widgetType !== '') return widgetType;
    if (yamlObject) return yamlObject.rawViewType ?? yamlObject.view;
    return widgetType;
  }, [widgetType, yamlObject]);

  const combinedAttributes = useMemo(() => {
    if (!yamlObject) return attributes;
    return { ...queryBlockAttributes(yamlObject).attributes, ...attributes };
  }, [attributes, yamlObject]);

  const { query: effectiveQuery, missing } = useMemo(() => {
    const subQuery = substituteTokens(rawBody, tokenValues ?? {});
    const missingSet = new Set(subQuery.missing);
    for (const value of Object.values(combinedAttributes ?? {})) {
      for (const m of substituteTokens(value, tokenValues ?? {}).missing) missingSet.add(m);
    }
    return { query: subQuery.query, missing: [...missingSet] };
  }, [rawBody, tokenValues, combinedAttributes]);

  const resolvedAttributes = useMemo(() => {
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(combinedAttributes ?? {})) {
      out[key] = substituteTokens(value, tokenValues ?? {}).query;
    }
    return out;
  }, [combinedAttributes, tokenValues]);

  const docParse = useMemo(() => parseDocument(effectiveQuery), [effectiveQuery]);
  const isMultiLineDoc = !docParse.doc.degenerate && docParse.doc.assignments.length > 0;
  const parsed = useMemo(() => parseQuery(effectiveQuery), [effectiveQuery]);
  const effectiveWidgetError = widgetError ?? yamlObject?.error;
  const syntaxError = isMultiLineDoc ? docParse.diagnostics[0] : parsed.error;

  const missingKey = missing.join('\u0000');
  const resolvedAttributesKey = useMemo(() => JSON.stringify(resolvedAttributes), [resolvedAttributes]);
  const parsedRef = useRef(parsed);
  parsedRef.current = parsed;
  const resolvedAttributesRef = useRef(resolvedAttributes);
  resolvedAttributesRef.current = resolvedAttributes;

  const unknownType =
    effectiveWidgetType != null && effectiveWidgetType !== '' && !isDashboardWidgetType(effectiveWidgetType);
  const [runResult, setRunResult] = useState<WidgetRunResult | undefined>(undefined);
  const [runError, setRunError] = useState<string | undefined>(undefined);
  const [isRecalculating, setIsRecalculating] = useState(false);
  const [lockedMinHeight, setLockedMinHeight] = useState<number | undefined>(undefined);
  const bodyContainerRef = useRef<HTMLDivElement | null>(null);
  const settledHeightRef = useRef<number>(0);
  const [rowsRefreshKey, setRowsRefreshKey] = useState(0);

  useEffect(() => {
    if (onResultSaved) {
      const unsub = onResultSaved(() => {
        setRowsRefreshKey((k) => k + 1);
      });
      return () => {
        if (typeof unsub === 'function') unsub();
      };
    }
  }, [onResultSaved]);

  // Track settled container height while not actively recalculating so we can
  // lock minHeight across async recalculations without layout collapse.
  useEffect(() => {
    const el = bodyContainerRef.current;
    if (!el || isRecalculating) return;
    const measure = () => {
      const h = el.getBoundingClientRect().height;
      if (h > 0) settledHeightRef.current = h;
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [isRecalculating, runResult, runError, syntaxError, effectiveWidgetError, unknownType, missingKey]);

  // Release locked minHeight on the frame after recalculation settles so the new
  // content paints at full layout before relaxing the constraint.
  useEffect(() => {
    if (isRecalculating || lockedMinHeight === undefined) return;
    if (typeof requestAnimationFrame !== 'function') {
      setLockedMinHeight(undefined);
      return;
    }
    const rafId = requestAnimationFrame(() => {
      setLockedMinHeight(undefined);
    });
    return () => cancelAnimationFrame(rafId);
  }, [isRecalculating, lockedMinHeight]);

  useEffect(() => {
    let cancelled = false;
    let retryTimer: number | NodeJS.Timeout | undefined;

    if (syntaxError || effectiveWidgetError || unknownType || missingKey.length > 0 || !executor) {
      setRunError(undefined);
      setIsRecalculating(false);
      setLockedMinHeight(undefined);
      return;
    }

    const currentParsed = parsedRef.current;
    const currentAttributes = resolvedAttributesRef.current;
    if (settledHeightRef.current > 0) {
      setLockedMinHeight(Math.ceil(settledHeightRef.current));
    }
    setIsRecalculating(true);

    const isSessionFind = !isMultiLineDoc && isFindQuery(currentParsed) && currentParsed.target === 'session';
    const host = createExecutorDocumentHost(executor, {
      preferredUnit: effectivePreferredUnit,
      rangeStart,
      rangeEnd,
    });

    const executeRun = (attemptCount: number) => {
      const runner = new SharedQueryDocumentRunner(host, pageSources ? { pageSources } : undefined);
      void runner
        .run(effectiveQuery)
        .then((res) => {
          if (cancelled) return;
          // The document may show several bindings (`show a, b | :chart{}`) —
          // merge every shown output so no series is silently dropped.
          const error = res.outputs.find((o) => o.error !== undefined)?.error ?? res.diagnostics[0];
          if (!res.outputs.length && res.diagnostics.length) {
            setRunError(res.diagnostics[0]!);
            setRunResult(undefined);
            setIsRecalculating(false);
            return;
          }
          if (error) {
            setRunError(error);
            setRunResult(undefined);
            setIsRecalculating(false);
            return;
          }
          const effectiveParsed: AnyParsedQuery = isMultiLineDoc
            ? { family: 'aggregate', raw: effectiveQuery, agg: 'sum', metric: res.outputs[0]?.name ?? 'value', filters: [], groupBy: [] }
            : currentParsed;
          const shaped = outputsToRunResult(effectiveParsed, res, currentAttributes);
          setRunError(undefined);
          setRunResult(shaped);
          setIsRecalculating(false);
          if (isSessionFind && (shaped.runs ?? []).length === 0 && attemptCount < 4) {
            const delays = [50, 150, 350, 750];
            retryTimer = setTimeout(() => {
              if (!cancelled) executeRun(attemptCount + 1);
            }, delays[attemptCount] ?? 500);
          }
        })
        .catch((err) => {
          if (!cancelled) {
            setRunError(err instanceof Error ? err.message : String(err));
            setRunResult(undefined);
            setIsRecalculating(false);
          }
        });
    };

    executeRun(0);
    return () => {
      cancelled = true;
      clearTimeout(retryTimer);
    };
  }, [
    effectiveQuery,
    isMultiLineDoc,
    syntaxError,
    effectiveWidgetError,
    unknownType,
    missingKey,
    executor,
    rowsRefreshKey,
    resolvedAttributesKey,
    pageSources,
    effectivePreferredUnit,
    rangeStart,
    rangeEnd,
  ]);

  const canEdit = onSaveQuery !== undefined && !readOnly;
  const onEdit = canEdit ? () => setIsModalOpen(true) : undefined;
  const effectiveEditSource = !readOnly ? onEditSource : undefined;

  const resultId = useMemo(() => {
    if (!isFindQuery(parsed) || parsed.target !== 'session') return undefined;
    const resultFilter = parsed.filters.find((f) => f.key === 'result');
    return resultFilter?.values[0]?.value;
  }, [parsed]);

  const fallbackLabel = useMemo(() => {
    if (yamlObject?.title) return yamlObject.title;
    if (!isFindQuery(parsed) && !isPipelineQuery(parsed)) return parsed.metric;
    return parsed.raw;
  }, [parsed, yamlObject]);

  return (
    <div data-testid="query-block-view">
      {effectiveWidgetError ? (
        <QueryBlockShell title={yamlObject?.title} description={yamlObject?.description} onEdit={onEdit} onEditSource={effectiveEditSource} readOnly={readOnly} onAddToDashboard={onAddToDashboard}>
          <div className="text-xs text-destructive bg-destructive/10 border border-destructive/20 rounded p-2">
            {effectiveWidgetError}
          </div>
        </QueryBlockShell>
      ) : unknownType ? (
        <QueryBlockShell title={yamlObject?.title} description={yamlObject?.description} onEdit={onEdit} onEditSource={effectiveEditSource} readOnly={readOnly} onAddToDashboard={onAddToDashboard}>
          <WidgetProblemBadge message={unknownWidgetTypeMessage(effectiveWidgetType)} onEdit={onEdit} />
        </QueryBlockShell>
      ) : missing.length > 0 ? (
        <QueryBlockShell title={yamlObject?.title} description={yamlObject?.description} onEdit={onEdit} onEditSource={effectiveEditSource} readOnly={readOnly} onAddToDashboard={onAddToDashboard}>
          <WidgetProblemBadge message={unknownTokensMessage(missing)} onEdit={onEdit} />
        </QueryBlockShell>
      ) : syntaxError ? (
        <QueryBlockShell title={yamlObject?.title} description={yamlObject?.description} onEdit={onEdit} onEditSource={effectiveEditSource} readOnly={readOnly} onAddToDashboard={onAddToDashboard}>
          <div className="text-xs text-destructive bg-destructive/10 border border-destructive/20 rounded p-2">
            Query syntax error: {syntaxError}
          </div>
        </QueryBlockShell>
      ) : runError ? (
        <QueryBlockShell title={yamlObject?.title} description={yamlObject?.description} onEdit={onEdit} onEditSource={effectiveEditSource} readOnly={readOnly} onAddToDashboard={onAddToDashboard}>
          <div className="text-xs text-destructive bg-destructive/10 border border-destructive/20 rounded p-2">
            Query execution error: {runError}
          </div>
        </QueryBlockShell>
      ) : (
        <QueryBlockShell
          title={yamlObject?.title}
          description={yamlObject?.description}
          onEdit={onEdit}
          onEditSource={effectiveEditSource}
          readOnly={readOnly}
          onAddToDashboard={onAddToDashboard}
          hideActions={effectiveWidgetType === 'summary' && Boolean(runResult?.runs?.length)}
        >
          <div
            ref={bodyContainerRef}
            aria-busy={isRecalculating || undefined}
            data-recalculating={isRecalculating ? 'true' : undefined}
            style={lockedMinHeight ? { minHeight: `${lockedMinHeight}px` } : undefined}
            className={isRecalculating && runResult ? 'opacity-70 transition-opacity duration-150' : 'transition-opacity duration-150'}
          >
            <QueryBlockBody
              parsed={parsed}
              result={runResult}
              resultId={resultId}
              widgetType={effectiveWidgetType}
              isMultiLineDoc={isMultiLineDoc}
              yamlColumns={yamlObject?.columns}
              yamlSort={yamlObject?.sort}
              yamlLimit={yamlObject?.limit}
              yamlComparePr={yamlObject?.comparePr}
              attributes={resolvedAttributes}
              fallbackLabel={fallbackLabel}
              executor={executor}
              onCaptureRpe={onCaptureRpe}
              onEditMetric={readOnly ? undefined : onEditMetric}
              onCaptured={() => setRowsRefreshKey((k) => k + 1)}
              onOpenNote={onOpenNote}
              noteHref={noteHref}
              onOpenResults={onOpenResults}
              onAddToDashboard={onAddToDashboard}
              onEditSource={effectiveEditSource}
              preferredUnit={effectivePreferredUnit}
              readOnly={readOnly}
            />
          </div>
        </QueryBlockShell>
      )}
      {canEdit && (
        <WqlQueryInspectorModal
          isOpen={isModalOpen}
          onClose={() => setIsModalOpen(false)}
          initialQuery={query}
          initialWidgetType={widgetType}
          initialAttributes={attributes}
          executor={executor}
          onApply={(nextQuery) => onSaveQuery(nextQuery)}
        />
      )}
    </div>
  );
}

function QueryBlockBody({
  parsed,
  result,
  resultId,
  widgetType,
  isMultiLineDoc,
  yamlColumns,
  yamlSort,
  yamlLimit,
  yamlComparePr,
  attributes,
  fallbackLabel,
  executor,
  onCaptureRpe,
  onEditMetric,
  onCaptured,
  onOpenNote,
  noteHref,
  onOpenResults,
  onAddToDashboard,
  onEditSource,
  preferredUnit,
  readOnly = false,
}: {
  parsed: AnyParsedQuery;
  result: WidgetRunResult | undefined;
  resultId?: string;
  widgetType?: string;
  isMultiLineDoc?: boolean;
  yamlColumns?: readonly string[];
  yamlSort?: readonly { col: string; dir: 'asc' | 'desc' }[];
  yamlLimit?: number;
  yamlComparePr?: boolean;
  attributes?: Record<string, string>;
  fallbackLabel: string;
  executor?: QueryExecutor;
  onCaptureRpe?: (resultId: string, rpe: number) => Promise<void>;
  onEditMetric?: (resultId: string, payload: InlineMetricEditPayload) => void | Promise<void>;
  onCaptured: () => void;
  onOpenNote?: (item: { id: string; title?: string; blockContentId?: string }) => void;
  noteHref?: (item: { id: string; title?: string; blockContentId?: string }) => string;
  onOpenResults?: (ctx: SessionActionContext) => void;
  onAddToDashboard?: (ctx?: SessionActionContext) => void;
  onEditSource?: () => void;
  preferredUnit?: string;
  readOnly?: boolean;
}) {
  const effectiveType = widgetType != null && widgetType !== '' ? widgetType : result?.chart?.head ?? '';
  const summaryRun = result?.runs?.[0];
  const summaryBlockContentId =
    summaryRun?.summary?.blockContentId ??
    summaryRun?.events.find((e) => e.blockContentId)?.blockContentId;
  const { prHighlights: summaryPrHighlights } = useSessionPrHighlights(
    summaryRun,
    summaryBlockContentId,
    executor,
    Boolean(effectiveType === 'summary' && yamlComparePr !== false && summaryBlockContentId && executor),
  );

  if (!result) {
    const expectsChart =
      isPipelineQuery(parsed) ||
      Boolean(isMultiLineDoc) ||
      ['timeseries', 'bar', 'line', 'pie', 'area', 'chart'].includes(effectiveType);
    const placeholderMinH =
      effectiveType === 'value'
        ? 'min-h-[64px]'
        : expectsChart
          ? 'min-h-[220px]'
          : 'min-h-[120px]';
    return (
      <div className={`flex items-center text-xs text-muted-foreground py-2 ${placeholderMinH}`}>
        {isFindQuery(parsed) ? 'Loading rows…' : 'Loading…'}
      </div>
    );
  }

  if (result.table && (widgetType == null || widgetType === '' || widgetType === 'table')) {
    return <WidgetChart type="table" result={result} />;
  }

  if (effectiveType === 'summary' && result.runs && result.runs.length > 0) {
    const primaryRun = result.runs[0]!;
    return (
      <div className="space-y-2">
        {result.runs.slice(0, yamlLimit ?? 1).map((run) => (
          <SessionSummaryCard
            key={run.resultId}
            bare
            run={run}
            prHighlights={run === primaryRun ? summaryPrHighlights : undefined}
            readOnly={readOnly}
            onCaptureRpe={
              onCaptureRpe
                ? async (rId, rpe) => {
                    await onCaptureRpe(rId, rpe);
                    onCaptured();
                  }
                : undefined
            }
            onOpenResults={onOpenResults}
            onAddToDashboard={onAddToDashboard ? (ctx) => onAddToDashboard(ctx) : undefined}
            onEditSource={!readOnly ? onEditSource : undefined}
          />
        ))}
      </div>
    );
  }

  if (resultId && result.runs && result.runs.length > 0) {
    return (
      <RowsResultsChrome
        resultId={resultId}
        sessionResult={result as unknown as RowsQueryResult}
        executor={executor}
        onCaptureRpe={onCaptureRpe}
        onEditMetric={onEditMetric}
        onCaptured={onCaptured}
        columns={yamlColumns}
        sort={yamlSort}
        limit={yamlLimit}
        comparePr={yamlComparePr}
        onOpenResults={onOpenResults}
        onAddToDashboard={onAddToDashboard ? (ctx) => onAddToDashboard(ctx) : undefined}
      />
    );
  }

  if (result.runs && (isFindQuery(parsed) || result.runs.length > 0)) {
    return (
      <RowsTable
        result={result as unknown as RowsQueryResult}
        columns={yamlColumns}
        sort={yamlSort}
        limit={yamlLimit}
        onEditMetric={
          onEditMetric
            ? async (rId, payload) => {
                await onEditMetric(rId, payload);
                onCaptured();
              }
            : undefined
        }
      />
    );
  }

  if (
    isFindQuery(parsed) ||
    ((result.notes?.length ?? 0) + (result.blocks?.length ?? 0) + (result.efforts?.length ?? 0) > 0 &&
      (!result.series || result.series.length === 0))
  ) {
    return (
      <WidgetChart
        type="list"
        result={result}
        onOpenNote={onOpenNote}
        noteHref={noteHref}
      />
    );
  }

  const sinkAttributes = Object.fromEntries(
    (result.chart?.filters ?? []).map((f) => [f.key, f.values.map((v) => v.value).join(',')]),
  );
  const mergedAttributes = { ...sinkAttributes, ...attributes };
  const needsChartHeight =
    (isPipelineQuery(parsed) || isMultiLineDoc || (effectiveType !== '' && effectiveType !== 'value')) &&
    (Boolean(effectiveType) || (result.series?.length ?? 0) > 0);

  return (
    <div className={needsChartHeight ? 'w-full h-[220px] min-h-[160px]' : undefined}>
      <WidgetChart
        type={effectiveType}
        result={result}
        label={fallbackLabel}
        unit={preferredUnit}
        attributes={mergedAttributes}
        inferDefaultShape={effectiveType === ''}
        onOpenNote={onOpenNote}
        noteHref={noteHref}
        onOpenResults={onOpenResults}
        onAddToDashboard={onAddToDashboard ? (ctx) => onAddToDashboard(ctx) : undefined}
      />
    </div>
  );
}

function QueryBlockShell({
  title,
  description,
  children,
  onEdit,
  onEditSource,
  readOnly,
  onAddToDashboard,
  hideActions = false,
}: {
  title?: string;
  description?: string;
  children: React.ReactNode;
  onEdit?: () => void;
  onEditSource?: () => void;
  readOnly?: boolean;
  onAddToDashboard?: (ctx?: SessionActionContext) => void;
  hideActions?: boolean;
}) {
  const showActions = !hideActions && (Boolean(onAddToDashboard) || Boolean(onEdit && !readOnly) || Boolean(onEditSource && !readOnly));
  const showHeader = Boolean(title || description || showActions);

  return (
    <div className="group/block p-3 rounded-[8px] border border-border bg-card">
      {showHeader && (
        <div className="flex items-start justify-between gap-2 mb-2">
          <div className="min-w-0 flex-1">
            {title && <div className="text-xs font-semibold text-foreground">{title}</div>}
            {description && <div className="text-xs text-muted-foreground text-pretty">{description}</div>}
          </div>
          {showActions && (
            <div className="flex shrink-0 items-center gap-1">
              {onEditSource && !readOnly && (
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                  }}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onEditSource();
                  }}
                  aria-label="Edit query source"
                  title="Edit raw WQL source"
                  data-testid="query-edit-source"
                  className="px-2 py-0.5 max-lg:min-h-11 rounded-[4px] border border-border bg-muted/70 text-xs font-mono font-medium text-muted-foreground hover:text-foreground opacity-80 hover:opacity-100 focus-visible:opacity-100 transition-opacity"
                >
                  Source
                </button>
              )}
              {onAddToDashboard && (
                <button
                  type="button"
                  onClick={() => onAddToDashboard()}
                  aria-label="Add to dashboard"
                  title="Add to dashboard"
                  data-testid="query-add-dashboard"
                  className="inline-flex min-h-7 min-w-7 max-lg:min-h-11 max-lg:min-w-11 items-center justify-center p-1 rounded-[4px] border border-border bg-muted/70 text-muted-foreground hover:text-foreground"
                >
                  <ChartBar className="w-3.5 h-3.5" />
                </button>
              )}
              {onEdit && !readOnly && (
                <button
                  type="button"
                  onClick={onEdit}
                  aria-label="Edit query block"
                  title="Edit query block"
                  className="inline-flex min-h-7 min-w-7 max-lg:min-h-11 max-lg:min-w-11 items-center justify-center p-1 rounded-[4px] border border-border bg-muted/70 text-muted-foreground hover:text-foreground opacity-70 group-hover/block:opacity-100 focus-visible:opacity-100 [@media(pointer:coarse)]:opacity-100 transition-opacity"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}
        </div>
      )}
      {children}
    </div>
  );
}
