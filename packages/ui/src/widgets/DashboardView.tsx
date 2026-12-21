import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, ChevronUp, Copy, ExternalLink, MoreHorizontal, Trash2 } from 'lucide-react';
import {
  applyDashboardScopeToQuery,
  defaultTokenValues,
  extractExplicitWindowLabel,
  extractLockedScopeLabel,
  isDashboardWidgetType,
  isFindQuery,
  isPipelineQuery,
  isWidgetRangeLocked,
  isWidgetScopeLocked,
  parseDocument,
  parseQuery,
  resolveWidgetType,
  SharedQueryDocumentRunner,
  substituteTokens,
  unknownTokensMessage,
  unknownWidgetTypeMessage,
  type AnyParsedQuery,
  type DashboardDocument,
  type DashboardWidget,
} from '@bitcobblers/wod-wiki-wql';
import type { QueryExecutor } from '../contracts/query';
import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
} from '../primitives';
import { WidgetFrame, WidgetEditButton } from './WidgetFrame';
import { WidgetChart, WidgetProblemBadge } from './WidgetChart';
import { createExecutorDocumentHost, outputsToRunResult, type WidgetRunResult } from './chartData';
import { DashboardTokenControls } from './DashboardTokenControls';
export { createExecutorDocumentHost, outputsToRunResult, type WidgetRunResult };
import { cn } from '../utils/cn';

/** A widget's grid placement — column span 1..4, or a forced full row. */
export interface WidgetSpanOption {
  spanCols?: number;
  spanFull?: boolean;
}

/** A note heading rendered as a full-width grid row between widgets, with its
 * own DOM anchor (L3 scroll target). Order within `headings` is preserved. */
export interface DashboardHeadingAnchor {
  id: string;
  /** Markdown heading level (2+; level 1 renders as the page title surface). */
  level: number;
  text: string;
  /** Insert before this widget index; `widgets.length` = after the last. */
  beforeWidget: number;
}

export interface DashboardViewProps {
  /** Parsed dashboard note (buildDashboardDocument). */
  document: DashboardDocument;
  /** Note headings to render between the widgets (document order). */
  headings?: DashboardHeadingAnchor[];
  /** Injected QueryExecutor for executing WQL queries. Zero singleton coupling. */
  executor?: QueryExecutor;
  /** Optional rollup fact warmer callback. */
  onEnsureRollupFacts?: () => Promise<void>;
  /** Current token values; defaults to each token's declared default. */
  tokenValues?: Record<string, string>;
  /** Present when token inputs are interactive — commits changes (persistent on vault, transient on prebuilt). */
  onTokenChange?: (name: string, value: string) => void;
  /** Dashboard-level shared filter (`dashboard.scope`) automatically inherited by widgets unless locked. */
  dashboardScope?: string;
  /** True when transient token/filter previews diverge from a read-only prebuilt board. */
  tokensModified?: boolean;
  /** Reset local transient preview overrides. */
  onResetTokens?: () => void;
  /** Clone a prebuilt board preserving local transient preview overrides. */
  onCloneToSave?: () => void;
  /**
   * Edit mode: per-widget arrangement chrome (edit / duplicate / remove /
   * reorder / size) renders on every card. View mode stays chrome-free —
   * the host gates editing on this flag plus the handler set below.
   */
  editMode?: boolean;
  /** Open the shared authoring composer for this widget (edit flow). */
  onEditWidget?: (widget: DashboardWidget) => void;
  /** Read-only query inspection (prebuilt seeds, teaching surfaces). */
  onInspectWidget?: (widget: DashboardWidget) => void;
  /** Open the widget's token-resolved query in the WQL explorer (host navigates). */
  onOpenInExplorer?: (widget: DashboardWidget, query: string) => void;
  onDuplicateWidget?: (widget: DashboardWidget) => void;
  onRemoveWidget?: (widget: DashboardWidget) => void;
  onMoveWidget?: (widget: DashboardWidget, delta: -1 | 1) => void;
  onResizeWidget?: (widget: DashboardWidget, span: WidgetSpanOption) => void;
  /** 1-click recovery: switch a widget with an incompatible or unknown type to Table. */
  onSwitchWidgetToTable?: (widget: DashboardWidget) => void;
  /** 1-click recovery: declare missing dashboard `$tokens` referenced by a widget. */
  onDeclareWidgetToken?: (tokens: string[], widget: DashboardWidget) => void;
  /** Empty-state recovery: expand the dashboard range to All time. */
  onExpandRangeAllTime?: () => void;
  /** Empty-state recovery: clear the active dashboard scope filter. */
  onClearDashboardScope?: () => void;
  /** Optional execution range (ms epoch). Omit to use each query's own window. */
  rangeStart?: number;
  rangeEnd?: number;
  /** Optional invalidation key — changing it re-runs widget queries. */
  refreshKey?: number | string;
  preferredUnit?: string;
  /** Optional contextual page sources (`@session`, `@block`, `@notebook`, `@note`). */
  pageSources?: ReadonlyMap<string, { events: import('@bitcobblers/wod-wiki-core').EventRecord[]; notes: import('@bitcobblers/wod-wiki-core').Note[] }>;
  /** Optional click handler for opening full session results from summary/session widgets. */
  onOpenResults?: (ctx: import('../blocks/SessionSummaryCard').SessionActionContext) => void;
  /** Optional click handler for opening a note/block from content-plane widgets. */
  onOpenNote?: (item: { id: string; title?: string; blockContentId?: string }) => void;
  /** Optional resolver returning the destination href for an item in content-plane widgets. */
  noteHref?: (item: { id: string; title?: string; blockContentId?: string }) => string;
  /** Optional callback reporting whether widget queries are still executing. */
  onLoadingChange?: (loading: boolean) => void;
}

interface WidgetRun {
  result?: WidgetRunResult;
  error?: string;
}
/**
 * Grid span classes for a widget on the 1 / 2 / 4-column responsive grid.
 * An explicit fence span (`-N` / `-full`) wins; otherwise the type default.
 */
function spanClass(widget: DashboardWidget): string {
  if (widget.spanFull) return 'col-span-1 md:col-span-2 lg:col-span-4';
  if (widget.spanCols != null) {
    if (widget.spanCols <= 1) return 'col-span-1';
    if (widget.spanCols === 2) return 'col-span-1 md:col-span-2';
    if (widget.spanCols === 3) return 'col-span-1 md:col-span-2 lg:col-span-3';
    return 'col-span-1 md:col-span-2 lg:col-span-4';
  }
  const resolved = resolveWidgetType(widget.type);
  if (resolved === 'value') return 'col-span-1';
  if (resolved === 'table' || resolved === 'summary') return 'col-span-1 md:col-span-2';
  return 'col-span-1 md:col-span-2 lg:col-span-4';
}

/** Width options inside the per-widget overflow menu. */
const WIDTH_OPTIONS: Array<{ label: string; span: WidgetSpanOption; testId: string }> = [
  { label: 'Auto width', span: {}, testId: 'widget-size-auto' },
  { label: '1 column', span: { spanCols: 1 }, testId: 'widget-size-1' },
  { label: '2 columns', span: { spanCols: 2 }, testId: 'widget-size-2' },
  { label: '4 columns', span: { spanCols: 4 }, testId: 'widget-size-4' },
  { label: 'Full row', span: { spanFull: true }, testId: 'widget-size-full' },
];

function sizeIsActive(widget: DashboardWidget, span: WidgetSpanOption): boolean {
  if (span.spanFull) return widget.spanFull === true;
  if (span.spanCols == null) return !widget.spanFull && widget.spanCols == null;
  return !widget.spanFull && widget.spanCols === span.spanCols;
}

function WidgetOverflowMenu({
  widget,
  query,
  index,
  total,
  onResizeWidget,
  onMoveWidget,
  onDuplicateWidget,
  onOpenInExplorer,
  onRemoveWidget,
}: {
  widget: DashboardWidget;
  query: string;
  index: number;
  total: number;
  onResizeWidget?: (widget: DashboardWidget, span: WidgetSpanOption) => void;
  onMoveWidget?: (widget: DashboardWidget, delta: -1 | 1) => void;
  onDuplicateWidget?: (widget: DashboardWidget) => void;
  onOpenInExplorer?: (widget: DashboardWidget, query: string) => void;
  onRemoveWidget?: (widget: DashboardWidget) => void;
}) {
  const [open, setOpen] = useState(false);
  const hasAny = Boolean(
    onResizeWidget || onMoveWidget || onDuplicateWidget || onOpenInExplorer || onRemoveWidget,
  );
  if (!hasAny) return null;

  const titleLabel = widget.title || 'widget';
  return (
    <Menu open={open} onOpenChange={setOpen}>
      <MenuTrigger
        render={
          <button
            type="button"
            data-testid={`widget-actions-${widget.key}`}
            aria-label={`More actions for ${titleLabel}`}
            title="More widget actions"
            className="inline-flex items-center justify-center min-h-8 min-w-8 max-lg:min-h-11 max-lg:min-w-11 rounded-md border border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
          />
        }
      >
        <MoreHorizontal className="w-4 h-4" aria-hidden="true" />
      </MenuTrigger>
      <MenuContent align="end" sideOffset={6} className="w-48">
        {onResizeWidget && (
          <MenuGroup>
            <MenuGroupLabel className="text-xs font-semibold text-muted-foreground">Width</MenuGroupLabel>
            {WIDTH_OPTIONS.map((option) => {
              const active = sizeIsActive(widget, option.span);
              return (
                <MenuItem
                  key={option.testId}
                  value={option.testId}
                  data-testid={`${option.testId}-${widget.key}`}
                  className="max-lg:min-h-11"
                  onClick={() => {
                    setOpen(false);
                    if (!active) onResizeWidget(widget, option.span);
                  }}
                >
                  <span className="inline-flex w-4 items-center justify-center mr-1.5 text-primary">
                    {active ? <Check className="w-3.5 h-3.5" aria-hidden="true" /> : null}
                  </span>
                  <span>{option.label}</span>
                </MenuItem>
              );
            })}
          </MenuGroup>
        )}

        {(onMoveWidget || onDuplicateWidget || onOpenInExplorer) && onResizeWidget && <MenuSeparator />}

        {onMoveWidget && (
          <>
            <MenuItem
              value="move-up"
              disabled={index === 0}
              data-testid={`widget-move-up-${widget.key}`}
              className="max-lg:min-h-11"
              onClick={() => {
                setOpen(false);
                onMoveWidget(widget, -1);
              }}
            >
              <ChevronUp className="w-3.5 h-3.5 mr-2" aria-hidden="true" />
              <span>Move up</span>
            </MenuItem>
            <MenuItem
              value="move-down"
              disabled={index === total - 1}
              data-testid={`widget-move-down-${widget.key}`}
              className="max-lg:min-h-11"
              onClick={() => {
                setOpen(false);
                onMoveWidget(widget, 1);
              }}
            >
              <ChevronDown className="w-3.5 h-3.5 mr-2" aria-hidden="true" />
              <span>Move down</span>
            </MenuItem>
          </>
        )}

        {onDuplicateWidget && (
          <MenuItem
            value="duplicate"
            data-testid={`widget-duplicate-${widget.key}`}
            className="max-lg:min-h-11"
            onClick={() => {
              setOpen(false);
              onDuplicateWidget(widget);
            }}
          >
            <Copy className="w-3.5 h-3.5 mr-2" aria-hidden="true" />
            <span>Duplicate</span>
          </MenuItem>
        )}

        {onOpenInExplorer && (
          <MenuItem
            value="open-in-explorer"
            data-testid={`widget-explorer-${widget.key}`}
            className="max-lg:min-h-11"
            onClick={() => {
              setOpen(false);
              onOpenInExplorer(widget, query);
            }}
          >
            <ExternalLink className="w-3.5 h-3.5 mr-2" aria-hidden="true" />
            <span>Open in Explorer</span>
          </MenuItem>
        )}

        {onRemoveWidget && (
          <>
            <MenuSeparator />
            <MenuItem
              value="remove"
              data-testid={`widget-remove-${widget.key}`}
              className="max-lg:min-h-11 text-destructive data-highlighted:text-destructive"
              onClick={() => {
                setOpen(false);
                onRemoveWidget(widget);
              }}
            >
              <Trash2 className="w-3.5 h-3.5 mr-2" aria-hidden="true" />
              <span>Remove</span>
            </MenuItem>
          </>
        )}
      </MenuContent>
    </Menu>
  );
}

/**
 * DashboardView — the state-free dashboard renderer (#900, format locked in #899).
 *
 * Takes a parsed DashboardDocument + current token values, runs all widget
 * queries concurrently via the injected QueryExecutor, and renders the
 * responsive CSS grid. All authoring interactions are host-owned: the view
 * surfaces the affordances (edit-mode toolbar, inspect button) and reports
 * through the injected callbacks — it never owns dialog or write state.
 */
export function DashboardView({
  document,
  headings,
  executor,
  onEnsureRollupFacts,
  tokenValues,
  onTokenChange,
  dashboardScope,
  tokensModified = false,
  onResetTokens,
  onCloneToSave,
  editMode = false,
  onEditWidget,
  onInspectWidget,
  onOpenInExplorer,
  onDuplicateWidget,
  onRemoveWidget,
  onMoveWidget,
  onResizeWidget,
  onSwitchWidgetToTable,
  onDeclareWidgetToken,
  onExpandRangeAllTime,
  onClearDashboardScope,
  rangeStart,
  rangeEnd,
  refreshKey,
  preferredUnit,
  pageSources,
  onOpenResults,
  onOpenNote,
  noteHref,
  onLoadingChange,
}: DashboardViewProps) {
  const values = useMemo(
    () => ({ ...defaultTokenValues(document.tokens), ...tokenValues }),
    [document.tokens, tokenValues],
  );

  const effectiveScope = (dashboardScope ?? values.scope ?? '').trim();

  const resolved = useMemo(
    () =>
      document.widgets.map((widget) => {
        const { query: substitutedQuery, missing } = substituteTokens(widget.body, values);
        const rangeLocked = isWidgetRangeLocked(widget);
        const scopeLocked = isWidgetScopeLocked(widget);
        const lockedWindow = extractExplicitWindowLabel(substitutedQuery, widget.queryObject, widget);
        const lockedScope = extractLockedScopeLabel(substitutedQuery, effectiveScope, widget);
        const query = applyDashboardScopeToQuery(substitutedQuery, effectiveScope, {
          ignoreScope: scopeLocked,
          rawBody: widget.body,
        });
        // Fence-tag attributes carry presentation params (`goal=$token`) —
        // they ride the same token values as the body, and a missing token
        // blocks the widget instead of rendering a NaN target.
        const attributes: Record<string, string> = {};
        const allMissing = new Set(missing);
        for (const [key, value] of Object.entries(widget.attributes)) {
          const sub = substituteTokens(value, values);
          attributes[key] = sub.query;
          for (const m of sub.missing) allMissing.add(m);
        }
        return {
          widget,
          query,
          rangeLocked,
          scopeLocked,
          lockedWindow,
          lockedScope,
          missing: [...allMissing],
          attributes,
        };
      }),
    [document.widgets, values, effectiveScope],
  );

  const [runs, setRuns] = useState<Record<string, WidgetRun>>({});
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    onLoadingChange?.(loading);
  }, [loading, onLoadingChange]);

  const resolvedKey = useMemo(
    () =>
      resolved.map((r) => `${r.widget.key}:${r.rangeLocked ? 'all' : 'page'}:${r.query}`).join('|') +
      (pageSources ? `:ps=${[...pageSources.keys()].join(',')}` : ''),
    [resolved, pageSources],
  );
  const resolvedRef = useRef(resolved);
  resolvedRef.current = resolved;

  useEffect(() => {
    let cancelled = false;
    setLoading(true);

    async function load() {
      const currentResolved = resolvedRef.current;
      const next: Record<string, WidgetRun> = {};
      const runnable: Array<{
        widget: DashboardWidget;
        query: string;
        rangeLocked: boolean;
        parsed: AnyParsedQuery;
        attributes: Record<string, string>;
      }> = [];

      for (const { widget, query, rangeLocked, missing, attributes } of currentResolved) {
        if (widget.type !== '' && !isDashboardWidgetType(widget.type)) {
          next[widget.key] = { error: unknownWidgetTypeMessage(widget.type) };
          continue;
        }
        if (missing.length > 0) {
          next[widget.key] = { error: unknownTokensMessage(missing) };
          continue;
        }
        const docParse = parseDocument(query);
        const isMultiLineDoc = !docParse.doc.degenerate && docParse.doc.assignments.length > 0;
        const parsed: AnyParsedQuery = isMultiLineDoc
          ? { family: 'aggregate', raw: query, agg: 'sum', metric: docParse.doc.show[0] ?? 'value', filters: [], groupBy: [] }
          : parseQuery(query);
        const syntaxErr = isMultiLineDoc ? docParse.diagnostics[0] : parsed.error;
        if (syntaxErr) {
          next[widget.key] = { error: syntaxErr };
          continue;
        }
        const resolvedType = resolveWidgetType(widget.type);
        if (isFindQuery(parsed)) {
          const allowSummary = resolvedType === 'summary' && parsed.target === 'session';
          if (resolvedType !== 'table' && resolvedType !== 'list' && !allowSummary) {
            next[widget.key] = { error: 'content queries return things — use a table or list widget instead' };
            continue;
          }
        } else if (!isPipelineQuery(parsed) && !isMultiLineDoc && resolvedType === 'list') {
          next[widget.key] = { error: 'aggregate queries return numbers — use a chart or value widget instead' };
          continue;
        }
        runnable.push({ widget, query, rangeLocked, parsed, attributes });
      }

      if (!executor) {
        if (!cancelled) {
          setRuns(next);
          setLoading(false);
        }
        return;
      }

      // One runner host per dashboard run; each widget document gets its own
      // captured execution context (ticket 12) — overlapping runs never
      // borrow each other's snapshot. Rollup-ensure is AST-driven inside the
      // runner (calc.* heads incl. pipeline stages), not string sniffing.
      const host = createExecutorDocumentHost(executor, {
        rangeStart,
        rangeEnd,
        preferredUnit,
        rollupEnsure: onEnsureRollupFacts,
      });
      const unboundedHost =
        rangeStart !== undefined || rangeEnd !== undefined
          ? createExecutorDocumentHost(executor, {
              rangeStart: undefined,
              rangeEnd: undefined,
              preferredUnit,
              rollupEnsure: onEnsureRollupFacts,
            })
          : host;

      if (!cancelled && Object.keys(next).length > 0) {
        setRuns({ ...next });
      }

      await Promise.all(
        runnable.map(async ({ widget, query, rangeLocked, parsed, attributes }) => {
          let outcome: WidgetRun;
          try {
            const runner = new SharedQueryDocumentRunner(
              rangeLocked ? unboundedHost : host,
              pageSources ? { pageSources } : undefined,
            );
            const res = await runner.run(query);
            // Merge every shown output — a widget whose document shows
            // several bindings (`show a, b | :stacked-bar{}`) renders all
            // of them, not just the first.
            const error = res.outputs.find((o) => o.error !== undefined)?.error ?? res.diagnostics[0];
            outcome = {
              result: outputsToRunResult(parsed, res, attributes),
              ...(error ? { error } : {}),
            };
          } catch (err) {
            outcome = { error: err instanceof Error ? err.message : String(err) };
          }
          next[widget.key] = outcome;
          if (!cancelled) {
            setRuns((prev) => ({ ...prev, [widget.key]: outcome }));
          }
        }),
      );

      if (!cancelled) {
        setRuns({ ...next });
        setLoading(false);
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [resolvedKey, executor, onEnsureRollupFacts, rangeStart, rangeEnd, preferredUnit, refreshKey, pageSources]);

  return (
    <div data-testid="dashboard-view">
      <DashboardTokenControls
        tokens={document.tokens}
        values={values}
        onChange={onTokenChange}
        isModified={tokensModified}
        onReset={onResetTokens}
        onCloneToSave={onCloneToSave}
      />

      {loading && <div className="text-sm text-muted-foreground mb-3">Loading widgets…</div>}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {resolved.map(({ widget, query, rangeLocked, scopeLocked, lockedWindow, lockedScope, attributes }, index) => {
          const run = runs[widget.key];
          const canArrange = editMode && (onEditWidget || onDuplicateWidget || onRemoveWidget || onMoveWidget || onResizeWidget);
          const before = (headings ?? []).filter((h) => h.beforeWidget === index);
          const hasH2Before = (headings ?? []).some((h) => h.beforeWidget <= index && h.level <= 2);
          const showExpandAll = Boolean(onExpandRangeAllTime && rangeStart !== undefined && !rangeLocked && !lockedWindow);
          const showClearScope = Boolean(onClearDashboardScope && effectiveScope !== '' && !scopeLocked);
          const emptyActions =
            showExpandAll || showClearScope || onEditWidget ? (
              <div className="flex flex-wrap items-center justify-center gap-2">
                {showExpandAll && onExpandRangeAllTime && (
                  <button
                    type="button"
                    data-testid={`widget-empty-expand-all-${widget.key}`}
                    onClick={onExpandRangeAllTime}
                    className="inline-flex min-h-8 max-lg:min-h-11 items-center rounded-md border border-border bg-card px-2.5 py-1 text-xs font-medium text-foreground hover:bg-muted transition-colors"
                  >
                    Show all time
                  </button>
                )}
                {showClearScope && onClearDashboardScope && (
                  <button
                    type="button"
                    data-testid={`widget-empty-clear-scope-${widget.key}`}
                    onClick={onClearDashboardScope}
                    className="inline-flex min-h-8 max-lg:min-h-11 items-center rounded-md border border-border bg-card px-2.5 py-1 text-xs font-medium text-foreground hover:bg-muted transition-colors"
                  >
                    Clear filter
                  </button>
                )}
                {onEditWidget && (
                  <button
                    type="button"
                    data-testid={`widget-empty-edit-${widget.key}`}
                    onClick={() => onEditWidget(widget)}
                    className="inline-flex min-h-8 max-lg:min-h-11 items-center rounded-md border border-border bg-background px-2.5 py-1 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
                  >
                    Edit widget
                  </button>
                )}
              </div>
            ) : undefined;

          return (
            <Fragment key={widget.key}>
              {before.map((h) => (
                <div
                  key={h.id}
                  id={h.id}
                  className={cn('col-span-full font-semibold text-foreground', h.level <= 2 ? 'text-base mt-2' : 'text-sm')}
                >
                  {h.text}
                </div>
              ))}
              <WidgetFrame
                key={widget.key}
                id={`widget-${widget.key}`}
                title={widget.title ?? ''}
                question={widget.question ?? ''}
                query={query}
                lockedWindow={lockedWindow}
                lockedScope={lockedScope}
                span={spanClass(widget)}
                headingLevel={hasH2Before ? 3 : 2}
                onInspect={onInspectWidget ? () => onInspectWidget(widget) : undefined}
                onOpenInExplorer={onOpenInExplorer ? () => onOpenInExplorer(widget, query) : undefined}
                toolbar={
                  canArrange ? (
                    <div className="flex items-center gap-1" data-testid={`widget-toolbar-${widget.key}`}>
                      {onEditWidget && <WidgetEditButton title={widget.title ?? ''} onClick={() => onEditWidget(widget)} />}
                      <WidgetOverflowMenu
                        widget={widget}
                        query={query}
                        index={index}
                        total={resolved.length}
                        onResizeWidget={onResizeWidget}
                        onMoveWidget={onMoveWidget}
                        onDuplicateWidget={onDuplicateWidget}
                        onOpenInExplorer={onOpenInExplorer}
                        onRemoveWidget={onRemoveWidget}
                      />
                    </div>
                  ) : undefined
                }
              >
              {run?.error ? (
                <WidgetProblemBadge
                  message={run.error}
                  onSwitchToTable={onSwitchWidgetToTable ? () => onSwitchWidgetToTable(widget) : undefined}
                  onDeclareToken={
                    onDeclareWidgetToken
                      ? (tokens) => onDeclareWidgetToken(tokens, widget)
                      : undefined
                  }
                  onEdit={onEditWidget ? () => onEditWidget(widget) : undefined}
                />
              ) : (
                <WidgetChart
                  type={widget.type !== '' ? widget.type : (run?.result?.chart?.head ?? '')}
                  result={run?.result}
                  label={widget.title}
                  unit={preferredUnit}
                  attributes={{
                    ...Object.fromEntries(
                      (run?.result?.chart?.filters ?? []).map((f) => [f.key, f.values.map((v) => v.value).join(',')]),
                    ),
                    ...attributes,
                  }}
                  onOpenNote={onOpenNote}
                  noteHref={noteHref}
                  onOpenResults={onOpenResults}
                  onFixProblem={(action) => {
                    if (action.kind === 'switch-to-table' && onSwitchWidgetToTable) {
                      onSwitchWidgetToTable(widget);
                    } else if (action.kind === 'declare-token' && onDeclareWidgetToken) {
                      onDeclareWidgetToken(action.tokens ?? [], widget);
                    } else if (onEditWidget) {
                      onEditWidget(widget);
                    }
                  }}
                  onEditWidget={onEditWidget ? () => onEditWidget(widget) : undefined}
                  emptyActions={emptyActions}
                />
              )}
            </WidgetFrame>
            </Fragment>
          );
        })}
        {(headings ?? []).filter((h) => h.beforeWidget >= resolved.length).map((h) => (
          <div
            key={h.id}
            id={h.id}
            className={cn('col-span-full font-semibold text-foreground', h.level <= 2 ? 'text-base mt-2' : 'text-sm')}
          >
            {h.text}
          </div>
        ))}
      </div>
    </div>
  );
}
