import { useEffect, useMemo, useRef, useState } from 'react';
import { useOptionalNavigate } from '@/hooks/useOptionalNavigate';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Code2,
  Copy,
  LayoutDashboard,
  Plus,
} from 'lucide-react';
import {
  EditorDialog,
  QueryObjectBuilder,
  primaryQueryOf,
  type QueryObjectValidationState,
  type SessionActionContext,
  type WidgetRecipe,
} from '@bitcobblers/wod-wiki-ui';
import {
  dashboardSlug,
  isPipelineQuery,
  parseQuery,
  queryBlockAttributes,
  queryBlockToDocumentText,
  serializeQueryBlock,
  type PageSourceEntry,
  type QueryBlockObject,
  type WidgetSpec,
} from '@bitcobblers/wod-wiki-wql';
import { parseFrontmatter } from '@/lib/frontmatter';
import { analyticsExplorerPath, dashboardViewPath } from '../../lib/routes';
import { TEST_IDS } from '@/lib/testIds';
import { queryService, setContextualPageSources } from '@/services/queryService';
import { useDashboardList } from '../../hooks/useDashboards';
import { dashboardNotes, usePrebuiltDashboardSeeds } from '../../services/dashboardNotes';

type ComparisonScopeId = 'current' | 'block' | 'notebook' | 'history';

function defaultMeasureForContext(ctx: SessionActionContext): string {
  const s = ctx.summary;
  if (!s) return 'totalVolume';
  if (s.totalDistance > 0 && s.totalVolume === 0) return 'elapsed';
  if (s.totalVolume > 0) return 'totalVolume';
  if (s.totalReps > 0) return 'reps';
  if (s.tis !== undefined) return 'tis';
  return 'elapsed';
}

function buildScopedMetricQuery(params: {
  ctx: SessionActionContext;
  measure: string;
  movementSlug: string;
  scope: ComparisonScopeId;
  view: QueryBlockObject['view'];
}): string {
  const { ctx, measure, movementSlug, scope, view } = params;
  const notebookSlug = ctx.notebooks?.[0]?.replace(/^notebook\//, '');
  const agg =
    measure === 'elapsed'
      ? 'avg'
      : measure === 'calc.e1rm'
        ? 'max'
        : measure === 'tis'
          ? 'avg'
          : 'sum';

  const filters: string[] = [];
  if (movementSlug !== 'all') {
    filters.push(`effort:${movementSlug}`);
  }
  if (scope === 'current') {
    filters.push(`result:${ctx.resultId}`);
  } else if (scope === 'block' && ctx.blockContentId) {
    filters.push(`block:${ctx.blockContentId}`);
  } else if (scope === 'notebook' && notebookSlug) {
    filters.push(`notebook:${notebookSlug}`);
  }

  let groupBy = ' by {week}';
  if (view === 'value' || view === 'goal-rings') {
    groupBy = '';
  } else if (scope === 'current') {
    groupBy = view === 'timeseries' ? ' by {split}' : ' by {effort}';
  } else if (view === 'bar') {
    groupBy = movementSlug !== 'all' || scope === 'block' ? ' by {session}' : ' by {effort}';
  }

  return `${agg}:${measure}{${filters.join(', ')}}${groupBy}`;
}

function extractCurrentMeasure(obj: QueryBlockObject, ctx: SessionActionContext): string {
  const raw = primaryQueryOf(obj).trim();
  if (raw) {
    const parsed = parseQuery(raw);
    if (!parsed.error) {
      if (parsed.family === 'aggregate' && parsed.metric) return parsed.metric;
      if (isPipelineQuery(parsed)) {
        const metric = parsed.transforms.at(-1)?.metric;
        if (metric) return metric;
      }
    }
  }
  return defaultMeasureForContext(ctx);
}

function buildInitialDraft(
  ctx: SessionActionContext,
  scope: ComparisonScopeId,
  movementSlug: string,
): QueryBlockObject {
  const baseTitle = ctx.noteTitle ?? 'Workout';
  const measure = defaultMeasureForContext(ctx);
  if (!ctx.blockContentId && scope === 'current') {
    return {
      view: 'summary',
      title: `${baseTitle} — Summary`,
      description: 'Key execution KPIs and movement breakdown',
      query: `:session{result:${ctx.resultId}}`,
    };
  }
  const wql = buildScopedMetricQuery({
    ctx,
    measure,
    movementSlug,
    scope,
    view: 'timeseries',
  });
  return {
    view: 'timeseries',
    title: movementSlug !== 'all' ? `${baseTitle} · ${movementSlug}` : `${baseTitle} — Progress`,
    description:
      scope === 'block'
        ? `Progress across attempts of ${baseTitle}`
        : scope === 'history'
          ? 'Progress across all recorded workouts'
          : `Recorded output from ${baseTitle}`,
    query: wql,
  };
}

function buildWorkoutRecipes(
  ctx: SessionActionContext,
  scope: ComparisonScopeId,
  movementSlug: string,
): WidgetRecipe[] {
  const baseTitle = ctx.noteTitle ?? 'Workout';
  const defaultMeasure = defaultMeasureForContext(ctx);
  const progressScope: ComparisonScopeId =
    scope === 'current' && ctx.blockContentId ? 'block' : scope;

  return [
    {
      id: 'workout-progress',
      label: defaultMeasure === 'elapsed' ? 'Pace Over Time' : 'Volume Over Time',
      description: 'Track this workout across attempts',
      apply: (cur) => ({
        ...cur,
        view: 'timeseries',
        rawViewType: undefined,
        title: `${baseTitle} — Progress`,
        query: buildScopedMetricQuery({
          ctx,
          measure: defaultMeasure,
          movementSlug,
          scope: progressScope,
          view: 'timeseries',
        }),
        series: undefined,
      }),
    },
    {
      id: 'session-summary',
      label: 'Session Summary',
      description: 'KPI snapshot for this run',
      apply: (cur) => ({
        ...cur,
        view: 'summary',
        rawViewType: undefined,
        title: `${baseTitle} — Summary`,
        query: `:session{result:${ctx.resultId}}`,
        series: undefined,
      }),
    },
    {
      id: 'session-splits',
      label: 'Splits Table',
      description: 'Recorded segments for this run',
      apply: (cur) => ({
        ...cur,
        view: 'table',
        rawViewType: undefined,
        title: `${baseTitle} — Splits`,
        query: `:session{result:${ctx.resultId}}`,
        series: undefined,
      }),
    },
    {
      id: 'movement-breakdown',
      label: 'Movement Breakdown',
      description: 'Compare movements in this workout',
      apply: (cur) => ({
        ...cur,
        view: 'bar',
        rawViewType: undefined,
        title: `${baseTitle} — Movements`,
        query: buildScopedMetricQuery({
          ctx,
          measure: 'reps',
          movementSlug: 'all',
          scope: 'current',
          view: 'bar',
        }),
        series: undefined,
      }),
    },
  ];
}

export interface AddToDashboardSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  context: SessionActionContext | null;
  preferredUnit?: string;
  onOpenInStudio?: (wql: string) => void;
  onNavigateDashboard?: (slug: string) => void;
  /** Optional non-disruptive callback invoked after saving (when provided without `onNavigateDashboard`, stays on current view). */
  onSaved?: (slug: string) => void;
}

/**
 * Unified Recipe-first "Add Workout to Dashboard" sheet backed by `<QueryObjectBuilder />`.
 *
 * Step 1 — Choose a workout recipe or scope (`This run` / `Prior runs` / `Notebook` / `All history`),
 *          verify live preview with contextual `@session`/`@block` sources, and optionally inspect WQL/YAML.
 * Step 2 — Save to an existing vault dashboard, clone a prebuilt board, or scaffold a dedicated
 *          new workout dashboard (with 1-click "Full 4-chart Workout Board" toggle).
 */
export function AddToDashboardSheet(props: AddToDashboardSheetProps) {
  if (!props.open || !props.context) return null;
  return <AddToDashboardSheetInner key={props.context.resultId} {...props} context={props.context} />;
}

function AddToDashboardSheetInner({
  onOpenChange,
  context,
  preferredUnit,
  onOpenInStudio,
  onNavigateDashboard,
  onSaved,
}: Omit<AddToDashboardSheetProps, 'open' | 'context'> & { context: SessionActionContext }) {
  const navigate = useOptionalNavigate();
  const { items: dashboards, loading: loadingDashboards } = useDashboardList();
  const seeds = usePrebuiltDashboardSeeds();

  const editableDashboards = useMemo(() => dashboards.filter((d) => d.editable), [dashboards]);
  const prebuiltDashboards = useMemo(() => dashboards.filter((d) => !d.editable), [dashboards]);
  const notebookSlug = context.notebooks?.[0]?.replace(/^notebook\//, '');
  const movements = context.summary?.movementRollup ?? [];

  const [step, setStep] = useState<1 | 2>(1);
  const [scope, setScope] = useState<ComparisonScopeId>(() =>
    context.blockContentId ? 'block' : 'current',
  );
  const [movementSlug, setMovementSlug] = useState<string>('all');
  const initialDraft = useMemo(
    () => buildInitialDraft(context, context.blockContentId ? 'block' : 'current', 'all'),
    [context],
  );
  const [draftObj, setDraftObj] = useState<QueryBlockObject>(() => initialDraft);
  const hasCustomizedWidget = useMemo(
    () => serializeQueryBlock(draftObj) !== serializeQueryBlock(initialDraft),
    [draftObj, initialDraft],
  );
  const [validation, setValidation] = useState<QueryObjectValidationState>({ valid: true });
  const [pageSources, setPageSources] = useState<ReadonlyMap<string, PageSourceEntry> | undefined>(
    undefined,
  );
  const [copiedYaml, setCopiedYaml] = useState(false);

  // Destination state + async list race fix
  const userSelectedDestRef = useRef(false);
  const [destMode, setDestMode] = useState<'existing' | 'clone' | 'new'>(() =>
    editableDashboards.length > 0 ? 'existing' : 'new',
  );
  const [selectedExistingSlug, setSelectedExistingSlug] = useState<string>(
    () => editableDashboards[0]?.slug ?? '',
  );
  const [selectedCloneSlug, setSelectedCloneSlug] = useState<string>(
    () => prebuiltDashboards[0]?.slug ?? '',
  );
  const [newTitle, setNewTitle] = useState<string>(
    () => `${context.noteTitle ?? 'Workout'} Dashboard`,
  );
  const [fullWorkoutBoard, setFullWorkoutBoard] = useState<boolean>(true);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    if (loadingDashboards) return;
    if (editableDashboards.length > 0 && !editableDashboards.some((d) => d.slug === selectedExistingSlug)) {
      setSelectedExistingSlug(editableDashboards[0]!.slug);
    }
    if (prebuiltDashboards.length > 0 && !prebuiltDashboards.some((d) => d.slug === selectedCloneSlug)) {
      setSelectedCloneSlug(prebuiltDashboards[0]!.slug);
    }
    if (!userSelectedDestRef.current) {
      if (editableDashboards.length > 0) {
        setDestMode('existing');
        setSelectedExistingSlug(editableDashboards[0]!.slug);
      } else {
        setDestMode('new');
      }
    }
  }, [
    loadingDashboards,
    editableDashboards,
    prebuiltDashboards,
    selectedExistingSlug,
    selectedCloneSlug,
  ]);

  // Populate contextual `@session` / `@block` / `@notebook` / `@note` datasets for faithful live preview
  useEffect(() => {
    let cancelled = false;
    setContextualPageSources({
      resultId: context.resultId,
      blockContentId: context.blockContentId,
      noteId: context.noteId,
      notebookSlug,
    })
      .then((sources) => {
        if (!cancelled) setPageSources(sources);
      })
      .catch(() => {
        if (!cancelled) setPageSources(undefined);
      });
    return () => {
      cancelled = true;
    };
  }, [context.resultId, context.blockContentId, context.noteId, notebookSlug]);

  const tokenValues = useMemo<Record<string, string>>(() => {
    const out: Record<string, string> = {};
    if (context.blockContentId) out.block = context.blockContentId;
    if (notebookSlug) out.notebook = notebookSlug;
    return out;
  }, [context.blockContentId, notebookSlug]);

  const workoutRecipes = useMemo(
    () => buildWorkoutRecipes(context, scope, movementSlug),
    [context, scope, movementSlug],
  );

  const handleScopeChange = (nextScope: ComparisonScopeId) => {
    setScope(nextScope);
    setDraftObj((prev) => {
      if (prev.view === 'summary') return prev;
      const measure = extractCurrentMeasure(prev, context);
      const nextWql =
        prev.view === 'table' && nextScope === 'current' && movementSlug === 'all'
          ? `:session{result:${context.resultId}}`
          : buildScopedMetricQuery({
              ctx: context,
              measure,
              movementSlug,
              scope: nextScope,
              view: prev.view,
            });
      return { ...prev, query: nextWql, series: undefined };
    });
  };

  const handleMovementChange = (nextMovement: string) => {
    setMovementSlug(nextMovement);
    setDraftObj((prev) => {
      if (prev.view === 'summary') return prev;
      const measure = extractCurrentMeasure(prev, context);
      const nextWql = buildScopedMetricQuery({
        ctx: context,
        measure,
        movementSlug: nextMovement,
        scope,
        view: prev.view,
      });
      return {
        ...prev,
        title:
          nextMovement !== 'all'
            ? `${context.noteTitle ?? 'Workout'} · ${nextMovement}`
            : `${context.noteTitle ?? 'Workout'} — Progress`,
        query: nextWql,
        series: undefined,
      };
    });
  };

  const compiledWql = useMemo(() => queryBlockToDocumentText(draftObj).trim(), [draftObj]);
  const serializedYaml = useMemo(() => serializeQueryBlock(draftObj), [draftObj]);

  const finishSave = (slug: string) => {
    onOpenChange(false);
    onSaved?.(slug);
    if (onNavigateDashboard) {
      onNavigateDashboard(slug);
    } else if (!onSaved && navigate) {
      void navigate(dashboardViewPath(slug));
    }
  };

  const handleOpenInStudio = () => {
    const targetWql = primaryQueryOf(draftObj).trim() || compiledWql;
    onOpenChange(false);
    if (onOpenInStudio) {
      onOpenInStudio(targetWql);
    } else if (navigate) {
      void navigate(analyticsExplorerPath({ q: targetWql }));
    }
  };

  const handleCopyYaml = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(`\`\`\`query\n${serializedYaml}\n\`\`\``).catch(() => {});
    }
    setCopiedYaml(true);
    setTimeout(() => setCopiedYaml(false), 1500);
  };

  const handleCommit = async () => {
    if (saving || !validation.valid) return;
    setSaving(true);
    setSaveError(null);

    const derivedAttrs = queryBlockAttributes(draftObj).attributes;
    const widgetSpec: WidgetSpec = {
      title: draftObj.title?.trim() || `${context.noteTitle ?? 'Workout'} Widget`,
      question: draftObj.description?.trim() || undefined,
      type: draftObj.view === 'table' && !draftObj.rawViewType ? '' : draftObj.rawViewType ?? draftObj.view,
      spanCols: typeof draftObj.span === 'number' ? draftObj.span : undefined,
      spanFull: draftObj.span === 'full' ? true : undefined,
      wql: compiledWql,
      queryObject: draftObj,
      attributes: Object.keys(derivedAttrs).length > 0 ? derivedAttrs : undefined,
    };

    try {
      if (destMode === 'existing') {
        const targetSlug = selectedExistingSlug || editableDashboards[0]?.slug || '';
        if (!targetSlug) throw new Error('Select a destination dashboard.');
        await dashboardNotes.appendWidgetToDashboard(targetSlug, widgetSpec);
        finishSave(targetSlug);
      } else if (destMode === 'clone') {
        const templateSlug = selectedCloneSlug || prebuiltDashboards[0]?.slug || '';
        if (!templateSlug) throw new Error('Select a prebuilt dashboard to clone.');
        const seed = seeds.find((s) => s.slug === templateSlug);
        if (!seed) throw new Error(`Prebuilt dashboard template "${templateSlug}" was not found.`);
        const cloned = await dashboardNotes.cloneDashboard(templateSlug, seed.rawContent, {
          extraWidgets: [widgetSpec],
        });
        const { meta } = parseFrontmatter(cloned.rawContent);
        const resolvedSlug =
          typeof cloned.slug === 'string' && cloned.slug
            ? dashboardSlug(cloned.slug)
            : typeof meta.slug === 'string' && meta.slug
              ? dashboardSlug(meta.slug)
              : templateSlug;
        finishSave(resolvedSlug);
      } else {
        const title = newTitle.trim() || `${context.noteTitle ?? 'Workout'} Dashboard`;
        const created = fullWorkoutBoard
          ? await dashboardNotes.createWorkoutDashboard({
              title,
              resultId: context.resultId,
              blockContentId: context.blockContentId,
              notebookSlug,
              ...(hasCustomizedWidget ? { extraWidgets: [widgetSpec] } : {}),
            })
          : await dashboardNotes.createDashboard(title, {
              widgets: [widgetSpec],
            });
        const { meta } = parseFrontmatter(created.rawContent);
        const resolvedSlug =
          typeof created.slug === 'string' && created.slug
            ? dashboardSlug(created.slug)
            : typeof meta.slug === 'string' && meta.slug
              ? dashboardSlug(meta.slug)
              : dashboardSlug(title);
        finishSave(resolvedSlug);
      }
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <EditorDialog
      open
      onClose={() => onOpenChange(false)}
      presentation="sheet"
      title={step === 1 ? 'Track Workout on Dashboard' : 'Choose Dashboard Destination'}
      description={
        step === 1
          ? 'Pick a workout recipe and comparison scope, then preview before saving.'
          : 'Add to an existing vault board, clone a prebuilt board, or create a dedicated workout board.'
      }
      footer={
        <>
          {step === 2 ? (
            <button
              type="button"
              data-testid={TEST_IDS.ADD_DASHBOARD_STEP_BACK}
              onClick={() => setStep(1)}
              className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-border px-3 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <ArrowLeft className="size-3.5" aria-hidden="true" />
              Back
            </button>
          ) : (
            <button
              type="button"
              data-testid={TEST_IDS.ADD_DASHBOARD_OPEN_STUDIO}
              onClick={handleOpenInStudio}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-border px-3 text-xs font-medium text-foreground hover:bg-muted"
            >
              <Code2 className="size-3.5 text-primary" aria-hidden="true" />
              Open in Explorer
            </button>
          )}
          <div className="flex-1" />
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="min-h-11 rounded-lg border border-border px-3 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            Cancel
          </button>
          {step === 1 ? (
            <button
              type="button"
              disabled={!validation.valid}
              data-testid={TEST_IDS.ADD_DASHBOARD_STEP_NEXT}
              onClick={() => setStep(2)}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            >
              <span>Destination</span>
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              disabled={saving || !validation.valid}
              data-testid={TEST_IDS.ADD_DASHBOARD_COMMIT}
              onClick={() => void handleCommit()}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            >
              <Plus className="size-3.5" aria-hidden="true" />
              <span>{saving ? 'Saving…' : destMode === 'new' ? 'Create Dashboard' : 'Save Widget'}</span>
            </button>
          )}
        </>
      }
    >
      <div data-testid={TEST_IDS.ADD_DASHBOARD_SHEET} className="space-y-4">
        {step === 1 ? (
          <>
            {/* Compact Comparison Scope + optional Movement filter */}
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="space-y-1.5">
                <div className="text-xs font-semibold tracking-wide text-muted-foreground">
                  Comparison scope
                </div>
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Comparison scope">
                  <button
                    type="button"
                    aria-pressed={scope === 'current'}
                    onClick={() => handleScopeChange('current')}
                    className={`min-h-11 lg:min-h-9 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                      scope === 'current'
                        ? 'border-primary bg-primary/10 text-primary'
                        : 'border-border bg-card text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    This run
                  </button>
                  <button
                    type="button"
                    disabled={!context.blockContentId}
                    aria-pressed={scope === 'block'}
                    onClick={() => handleScopeChange('block')}
                    className={`min-h-11 lg:min-h-9 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-40 ${
                      scope === 'block'
                        ? 'border-primary bg-primary/10 text-primary'
                        : 'border-border bg-card text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    Prior runs
                  </button>
                  <button
                    type="button"
                    disabled={!notebookSlug}
                    aria-pressed={scope === 'notebook'}
                    onClick={() => handleScopeChange('notebook')}
                    className={`min-h-11 lg:min-h-9 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-40 ${
                      scope === 'notebook'
                        ? 'border-primary bg-primary/10 text-primary'
                        : 'border-border bg-card text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {notebookSlug ? `Notebook: ${notebookSlug}` : 'Notebook'}
                  </button>
                  <button
                    type="button"
                    aria-pressed={scope === 'history'}
                    onClick={() => handleScopeChange('history')}
                    className={`min-h-11 lg:min-h-9 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                      scope === 'history'
                        ? 'border-primary bg-primary/10 text-primary'
                        : 'border-border bg-card text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    All history
                  </button>
                </div>
              </div>

              {movements.length > 1 && (
                <label className="flex flex-col gap-1">
                  <span className="text-xs font-semibold tracking-wide text-muted-foreground">
                    Movement
                  </span>
                  <select
                    value={movementSlug}
                    onChange={(e) => handleMovementChange(e.target.value)}
                    className="min-h-11 lg:min-h-9 rounded-lg border border-field-border bg-card px-2.5 text-xs max-lg:text-base font-medium text-foreground"
                  >
                    <option value="all">All movements</option>
                    {movements.map((m) => (
                      <option key={m.effortSlug} value={m.effortSlug}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>

            {/* Unified Recipe-First Progressive Composer */}
            <QueryObjectBuilder
              density="studio"
              value={draftObj}
              onChange={setDraftObj}
              recipes={workoutRecipes}
              executor={queryService}
              pageSources={pageSources}
              tokenValues={tokenValues}
              preferredUnit={preferredUnit}
              defaultShowYaml={false}
              advancedToggleTestId={TEST_IDS.ADD_DASHBOARD_WQL_DISCLOSURE}
              onValidationChange={setValidation}
            />

            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleCopyYaml}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1 text-xs font-medium text-foreground hover:bg-muted"
              >
                {copiedYaml ? (
                  <Check className="size-3.5 text-success" aria-hidden="true" />
                ) : (
                  <Copy className="size-3.5 text-muted-foreground" aria-hidden="true" />
                )}
                <span>{copiedYaml ? 'Copied YAML' : 'Copy YAML'}</span>
              </button>
            </div>
          </>
        ) : (
          /* Step 2: Clean 3-tab Destination Picker */
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <button
                type="button"
                disabled={editableDashboards.length === 0}
                data-testid={TEST_IDS.ADD_DASHBOARD_MODE_EXISTING}
                aria-pressed={destMode === 'existing'}
                onClick={() => {
                  userSelectedDestRef.current = true;
                  setDestMode('existing');
                }}
                className={`min-h-11 rounded-xl border p-3 text-left transition-colors disabled:opacity-40 ${
                  destMode === 'existing'
                    ? 'border-primary bg-primary/10 text-foreground'
                    : 'border-border bg-card text-muted-foreground hover:text-foreground'
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <LayoutDashboard className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>Existing board</span>
                </div>
                <div className="mt-1 text-xs text-muted-foreground">
                  {editableDashboards.length} editable board{editableDashboards.length === 1 ? '' : 's'}
                </div>
              </button>

              <button
                type="button"
                disabled={prebuiltDashboards.length === 0}
                data-testid={TEST_IDS.ADD_DASHBOARD_MODE_CLONE}
                aria-pressed={destMode === 'clone'}
                onClick={() => {
                  userSelectedDestRef.current = true;
                  setDestMode('clone');
                }}
                className={`min-h-11 rounded-xl border p-3 text-left transition-colors disabled:opacity-40 ${
                  destMode === 'clone'
                    ? 'border-primary bg-primary/10 text-foreground'
                    : 'border-border bg-card text-muted-foreground hover:text-foreground'
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <Copy className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>Clone prebuilt</span>
                </div>
                <div className="mt-1 text-xs text-muted-foreground">
                  {prebuiltDashboards.length} template{prebuiltDashboards.length === 1 ? '' : 's'}
                </div>
              </button>

              <button
                type="button"
                data-testid={TEST_IDS.ADD_DASHBOARD_MODE_NEW}
                aria-pressed={destMode === 'new'}
                onClick={() => {
                  userSelectedDestRef.current = true;
                  setDestMode('new');
                }}
                className={`min-h-11 rounded-xl border p-3 text-left transition-colors ${
                  destMode === 'new'
                    ? 'border-primary bg-primary/10 text-foreground'
                    : 'border-border bg-card text-muted-foreground hover:text-foreground'
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <Plus className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>New board</span>
                </div>
                <div className="mt-1 text-xs text-muted-foreground">
                  Includes 1-click 4-chart workout board
                </div>
              </button>
            </div>

            {loadingDashboards && (
              <p className="text-xs text-muted-foreground">Loading dashboard library…</p>
            )}

            {destMode === 'existing' && (
              <div className="space-y-1.5">
                <span className="text-xs font-semibold tracking-wide text-muted-foreground">
                  Select dashboard
                </span>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {editableDashboards.map((d) => (
                    <button
                      key={d.slug}
                      type="button"
                      aria-pressed={selectedExistingSlug === d.slug}
                      onClick={() => {
                        userSelectedDestRef.current = true;
                        setSelectedExistingSlug(d.slug);
                      }}
                      className={`min-h-11 rounded-lg border px-3 py-2 text-left text-xs font-medium ${
                        selectedExistingSlug === d.slug
                          ? 'border-primary bg-primary/10 text-primary'
                          : 'border-border bg-background text-foreground hover:bg-muted'
                      }`}
                    >
                      {d.title}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {destMode === 'clone' && (
              <div className="space-y-1.5">
                <span className="text-xs font-semibold tracking-wide text-muted-foreground">
                  Select prebuilt dashboard to clone
                </span>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {prebuiltDashboards.map((d) => (
                    <button
                      key={d.slug}
                      type="button"
                      data-testid={TEST_IDS.ADD_DASHBOARD_CLONE_PREBUILT}
                      aria-pressed={selectedCloneSlug === d.slug}
                      onClick={() => {
                        userSelectedDestRef.current = true;
                        setSelectedCloneSlug(d.slug);
                      }}
                      className={`min-h-11 rounded-lg border px-3 py-2 text-left text-xs font-medium ${
                        selectedCloneSlug === d.slug
                          ? 'border-primary bg-primary/10 text-primary'
                          : 'border-border bg-background text-foreground hover:bg-muted'
                      }`}
                    >
                      {d.title}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {destMode === 'new' && (
              <div className="space-y-3 rounded-xl border border-border bg-muted/20 p-3">
                <label className="flex flex-col gap-1">
                  <span className="text-xs font-semibold tracking-wide text-muted-foreground">
                    New dashboard title
                  </span>
                  <input
                    type="text"
                    data-testid={TEST_IDS.ADD_DASHBOARD_NEW_TITLE}
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    className="min-h-11 rounded-lg border border-field-border bg-card px-3 text-sm max-lg:text-base text-foreground placeholder:text-field-placeholder focus:outline-none focus:border-primary"
                  />
                </label>

                <label className="flex min-h-11 cursor-pointer items-start gap-2.5 rounded-lg border border-border bg-card px-3 py-2">
                  <input
                    type="checkbox"
                    data-testid="add-dashboard-full-workout-board"
                    checked={fullWorkoutBoard}
                    onChange={(e) => setFullWorkoutBoard(e.target.checked)}
                    className="mt-0.5 rounded border-field-border"
                  />
                  <span className="text-xs">
                    <span className="block font-semibold text-foreground">
                      Full 4-chart Workout Board
                    </span>
                    <span className="text-muted-foreground">
                      {hasCustomizedWidget
                        ? 'Scaffolds 4 linked panels for this session, workout history, and movements plus your custom widget.'
                        : 'Scaffolds 4 linked panels for this session, workout history, progress trend, and movements.'}
                    </span>
                  </span>
                </label>
              </div>
            )}

            {saveError && (
              <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                {saveError}
              </p>
            )}
          </div>
        )}
      </div>
    </EditorDialog>
  );
}
