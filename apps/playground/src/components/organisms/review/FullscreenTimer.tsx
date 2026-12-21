import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { EditorView } from "@codemirror/view";
import { useOptionalNavigate } from "@/hooks/useOptionalNavigate";
import { RuntimeTimerPanel, type RuntimeTimerPanelProps } from "@/components/organisms/editor/RuntimeTimerPanel";
import type { ScriptBlock, Sessions } from "@/components/Editor/types";
import { toStoredOutputStatement } from '@/components/Editor/types';
import {
  ResultsSpreadsheetGrid,
  RowsTable,
  SessionSummaryCard,
  useSessionPrHighlights,
  type InlineMetricEditPayload,
  type SessionActionContext,
} from "@bitcobblers/wod-wiki-ui";
import { useDebugMode } from "@/contexts/DebugModeContext";
import { getAnalyticsFromLogs } from "@/hooks/useWorkbenchServices";
import type { IScriptRuntime } from "@/hooks/useRuntimeTimer";
import { type Segment, MetricType, OutputStatement, type EventRecord } from '@bitcobblers/wod-wiki-engine';
import {
  computeRowsRunSummary,
  defaultTokenValues,
  eventsToStoredLogs,
  extractDashboardTokens,
  parseDashboardNote,
  parseQuery,
  parseQueryBlock,
  type RowsQueryResult,
  type RowsRun,
} from '@bitcobblers/wod-wiki-wql';
import { storageService, telemetry, engagementMs, captureMetricCorrection, clearMetricCorrection, captureSessionRpe } from '@/hooks/useBrowserServices';
import { toast } from '@/hooks/use-toast';
import { queryService } from "@/hooks/useCastSignaling";
import { FocusedDialog } from "@/components/molecules/FocusedDialog";
import { TEST_IDS } from "@/lib/testIds";
import { dashboardViewPath, sessionDetailPath } from "@/lib/routes";
import { partitionDashboardNotes, useDashboardList, type VaultDashboard } from "../../../../app/hooks/useDashboards";
import { AddToDashboardSheet } from "../../../../app/views/analytics/AddToDashboardSheet";
import { CastButtonRpc } from "@/components/organisms/cast/CastButtonRpc";
import { AudioToggle } from "@/components/atoms/AudioToggle";
import {
  type CollectionItem,
  useCollectionMetrics,
  entryFieldId,
} from "@/hooks/useCollectionMetrics";
import { CollectionWizard } from "@/components/organisms/review/CollectionWizard";
import {
  getClockSnapshot,
  type ClockCommand,
  type ClockSnapshot,
  useClockController,
} from "@/clock/clockCommands";
import {
  requestUnifiedSessionStop,
  resolveWorkoutRunIdentity,
} from "@/app/editor/SessionRunHost";

/** Stable empty override map — post-run queue items drop via local sets instead. */
const NO_OVERRIDES = new Map();

const MAX_MATCHING_DASHBOARD_PILLS = 4;

function formatDashboardSlugFallback(slug: string): string {
  return slug
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function wildcardMatches(pattern: string, candidate: string): boolean {
  const normPattern = pattern.trim().toLowerCase();
  const normCandidate = candidate.trim().toLowerCase();
  if (!normPattern || !normCandidate) return false;
  if (!normPattern.includes('*')) return normPattern === normCandidate;
  const escaped = normPattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`, 'i').test(normCandidate);
}

function resolveFilterValue(raw: string, tokenDefaults: Readonly<Record<string, string>>): string {
  if (!raw.startsWith('$')) return raw;
  const tokenName = raw.slice(1).trim();
  return tokenDefaults[tokenName] ?? raw;
}

function runProducesMetric(run: RowsRun, metricName: string): boolean {
  const s = run.summary;
  if (!s) return false;
  const key = metricName.trim().toLowerCase();
  if (key === 'elapsed' || key === 'duration') return s.elapsedMs > 0;
  if (key === 'totalvolume' || key === 'volume' || key === 'totalwork' || key === 'resistance') {
    return s.totalVolume > 0;
  }
  if (key === 'reps' || key === 'rep') return s.totalReps > 0;
  if (key === 'distance') return s.totalDistance > 0;
  if (key === 'tis') return s.tis !== undefined;
  if (key === 'sessionload') return s.sessionLoad !== undefined;
  if (key === 'rpe') return s.rpe !== undefined;
  if (key === 'calc.e1rm') return s.totalVolume > 0;
  return false;
}

/**
 * Lightweight matcher determining which editable vault dashboards already have
 * a live WQL query capturing the completed run's block, note, efforts, or
 * produced metrics.
 */
export function findMatchingVaultDashboards(
  vaultDashboards: readonly Pick<VaultDashboard, 'slug' | 'title' | 'rawContent'>[],
  run: RowsRun,
  noteId?: string,
): { slug: string; title: string }[] {
  const blockContentId = run.summary?.blockContentId?.trim().toLowerCase() ?? '';
  const runResultId = run.resultId?.trim().toLowerCase() ?? '';
  const runNoteId = (noteId || run.noteId || '').trim().toLowerCase();
  const efforts = new Set<string>();
  for (const effort of run.summary?.efforts ?? []) {
    const clean = effort.trim().toLowerCase();
    if (clean) efforts.add(clean);
  }
  for (const ev of run.events ?? []) {
    const clean = ev.effortSlug?.trim().toLowerCase();
    if (clean) efforts.add(clean);
  }
  const notebooks = new Set<string>();
  for (const nb of run.summary?.notebooks ?? []) {
    const clean = nb.replace(/^notebook\//, '').trim().toLowerCase();
    if (clean) notebooks.add(clean);
  }

  const scored: Array<{ slug: string; title: string; priority: number }> = [];

  for (const board of vaultDashboards) {
    let bestPriority = 0;
    const { meta, sections } = parseDashboardNote(board.rawContent);
    const tokenDefaults: Record<string, string> = {
      ...defaultTokenValues(extractDashboardTokens(meta)),
    };
    for (const [k, v] of Object.entries(meta)) {
      if (k.startsWith('token.') && typeof v === 'string' && v.trim()) {
        const name = k.slice('token.'.length);
        if (!(name in tokenDefaults)) tokenDefaults[name] = v.trim();
      }
    }

    for (const section of sections) {
      if (section.type !== 'query') continue;
      const obj = parseQueryBlock(section.content, { fenceTag: section.fenceTag });
      const wql = obj.query?.trim();
      if (!wql) continue;
      const parsed = parseQuery(wql);
      if ('error' in parsed && parsed.error) continue;
      if (parsed.family !== 'aggregate' && parsed.family !== 'find') continue;

      const filters = parsed.filters ?? [];
      let excluded = false;
      let hasScopingFilter = false;
      let sectionPriority = 0;

      for (const filter of filters) {
        const key = filter.key.toLowerCase();
        if (key !== 'block' && key !== 'result' && key !== 'note' && key !== 'effort' && key !== 'notebook') {
          continue;
        }
        hasScopingFilter = true;
        const resolvedValues = filter.values
          .map((v) => resolveFilterValue(v.value, tokenDefaults).trim().toLowerCase())
          .filter((v) => Boolean(v) && !v.startsWith('$'));

        if (resolvedValues.length === 0) {
          excluded = true;
          break;
        }

        let matchedValue = false;
        let hitPriority = 0;

        if (key === 'block' && blockContentId) {
          matchedValue = resolvedValues.some((v) => wildcardMatches(v, blockContentId));
          hitPriority = 3;
        } else if (key === 'result' && runResultId) {
          matchedValue = resolvedValues.some((v) => wildcardMatches(v, runResultId));
          hitPriority = 3;
        } else if (key === 'note' && runNoteId) {
          matchedValue = resolvedValues.some((v) => wildcardMatches(v, runNoteId));
          hitPriority = 3;
        } else if (key === 'effort' && efforts.size > 0) {
          matchedValue = resolvedValues.some((v) =>
            Array.from(efforts).some((e) => wildcardMatches(v, e)),
          );
          hitPriority = 2;
        } else if (key === 'notebook' && notebooks.size > 0) {
          matchedValue = resolvedValues.some((v) =>
            Array.from(notebooks).some((n) => wildcardMatches(v.replace(/^notebook\//, ''), n)),
          );
          hitPriority = 2;
        }

        if (filter.negate) {
          if (matchedValue) {
            excluded = true;
            break;
          }
        } else if (!matchedValue) {
          excluded = true;
          break;
        } else {
          sectionPriority = Math.max(sectionPriority, hitPriority);
        }
      }

      if (excluded) continue;

      if (!hasScopingFilter) {
        if (parsed.family === 'aggregate' && runProducesMetric(run, parsed.metric)) {
          sectionPriority = Math.max(sectionPriority, 1);
        }
      }

      bestPriority = Math.max(bestPriority, sectionPriority);
    }

    if (bestPriority > 0) {
      scored.push({ slug: board.slug, title: board.title, priority: bestPriority });
    }
  }

  return scored
    .sort((a, b) => b.priority - a.priority || a.title.localeCompare(b.title))
    .slice(0, MAX_MATCHING_DASHBOARD_PILLS)
    .map(({ slug, title }) => ({ slug, title }));
}

export interface FullscreenTimerProps {
  block: ScriptBlock;
  /** Raw Note source used for Property Note metrics on standalone runs. */
  noteContent?: string;
  prepareRun?: () => Promise<ScriptBlock>;
  view?: EditorView;
  onClose: () => void;
  /**
   * Reports the run's finalized results. May return a promise: the overlay
   * awaits it before transitioning/closing; a rejection keeps the overlay on
   * a same-report Retry. Void-returning hosts keep their own save surface.
   */
  onCompleteWorkout?: (blockId: string, results: Sessions) => void | Promise<unknown>;
  /**
   * Pinned run session id (captureRun). Unlocks the durable post-run
   * actuals queue — corrections persist per occurrence via the
   * metric-correction API; without it no queue is shown.
   */
  resultId?: string;
  /** Optional parent note identifier for reload halted-run scoping. */
  noteId?: string;
  /** Safe non-`/run` return destination recorded in live checkpoints. */
  returnTo?: string;
  /** Optional extra controls rendered in the top action bar during active tracking. */
  headerActions?: React.ReactNode;
  /** Whether the timer should start automatically on mount. */
  autoStart?: boolean;
  /** Prior elapsed ms to restore when resuming an interrupted run (WW-142). */
  initialElapsedMs?: number;
  /** Original start timestamp from an interrupted run checkpoint (WW-142). */
  initialStartedAt?: number;
  /** Status to restore ('running' | 'paused') after mid-run reload (WW-142). */
  initialResumeStatus?: 'running' | 'paused';
  /** Completed Next transitions to replay on resume after reload (WW-184). */
  initialAdvanceCount?: number;
  /** Per-completed-step elapsed durations (ms) from checkpoint (WW-142). */
  initialStepDurationsMs?: number[];
  /** User-committed actual rep counts keyed by step/target (WW-142). */
  initialStepActualReps?: Record<string, number>;
  /** Called when the inner runtime is created — host can send gate-popping events (e.g. Next to clear WaitingToStart). */
  onRuntimeReady?: (runtime: IScriptRuntime) => void;
  /** Called once when the inner runtime transitions from idle to running. */
  onRunStarted?: () => void;
  /**
   * Host-driven halt (doc swap / pending restart): while true, a live run is
   * stopped and its partial results reported via onCompleteWorkout WITHOUT
   * closing — the host keeps control of when the overlay exits.
   */
  externalStop?: boolean;
  /**
   * Adopt an already-live runtime instead of creating one — a run parked
   * when its previous surface unmounted, now re-bound.
   */
  adoptRuntime?: IScriptRuntime | null;
  /**
   * Park the runtime on unmount instead of disposing it (ownership moves to
   * the host, which can re-bind it later).
   */
  parkOnUnmount?: boolean;
  /** Receives the runtime when it is parked on unmount. */
  onPark?: (runtime: IScriptRuntime) => void;
  // Test/storybook seams — production defaults keep normal renders untouched.
  /** Track-view runtime surface; defaults to the live RuntimeTimerPanel. */
  RuntimePanelSlot?: React.ComponentType<RuntimeTimerPanelProps>;
  /** Cast control in the dialog actions; defaults to the live CastButtonRpc. */
  CastButtonSlot?: React.ComponentType;
  /** Audio control in the dialog actions; defaults to the live AudioToggle. */
  AudioToggleSlot?: React.ComponentType;
}

export const FullscreenTimer: React.FC<FullscreenTimerProps> = ({
  block,
  noteContent,
  prepareRun,
  view,
  onClose,
  onCompleteWorkout,
  resultId,
  noteId,
  returnTo,
  headerActions,
  autoStart,
  initialElapsedMs,
  initialStartedAt,
  initialResumeStatus,
  initialAdvanceCount,
  initialStepDurationsMs,
  initialStepActualReps,
  onRuntimeReady,
  onRunStarted,
  externalStop,
  adoptRuntime,
  parkOnUnmount,
  onPark,
  RuntimePanelSlot = RuntimeTimerPanel,
  CastButtonSlot = CastButtonRpc,
  AudioToggleSlot = AudioToggle,
}) => {
  const [preparedBlock, setPreparedBlock] = useState<ScriptBlock | null>(prepareRun ? null : block);
  const [startError, setStartError] = useState<string | null>(null);
  const preparingRef = useRef(false);
  const prepare = useCallback(async () => {
    if (!prepareRun || preparingRef.current) return;
    preparingRef.current = true;
    setStartError(null);
    try {
      setPreparedBlock(await prepareRun());
    } catch (error) {
      setStartError(error instanceof Error ? error.message : String(error));
    } finally {
      preparingRef.current = false;
    }
  }, [prepareRun]);
  useEffect(() => { void prepare(); }, [prepare]);
  const [completedSegments, setCompletedSegments] = useState<Segment[] | null>(null);
  const [reviewEvents, setReviewEvents] = useState<EventRecord[] | null>(null);
  const { isDebugMode } = useDebugMode();
  const workoutIdentity = useMemo(
    () => resolveWorkoutRunIdentity(preparedBlock ?? block, noteContent),
    [preparedBlock, block, noteContent],
  );
  const resolvedWorkoutTitle = workoutIdentity.workoutTitle;
  // Track runtime dialog load, review screen, and duration in GA4 & telemetry
  const mountTimeRef = useRef(Date.now());
  const prevTitleRef = useRef(typeof document !== 'undefined' ? document.title : 'Wod.Wiki');
  // Suppress duplicate pageviews: label loads and re-renders must not re-fire.
  const lastPagePathRef = useRef<string | null>(null);

  useEffect(() => {
    const workoutLabel = resolvedWorkoutTitle || block.label;
    const isReview = completedSegments !== null;

    const pageTitle = isReview
      ? `Wod.Wiki - Workout Complete${workoutLabel ? ': ' + workoutLabel : ''}`
      : `Wod.Wiki - Workout Timer${workoutLabel ? ': ' + workoutLabel : ''}`;
    const pagePath = isReview ? '/workout/review' : '/workout/timer';

    document.title = pageTitle;

    // page_location stays the real URL; the synthetic path is page_path only.
    if (lastPagePathRef.current !== pagePath) {
      lastPagePathRef.current = pagePath;
      window.gtag?.('event', 'page_view', {
        page_title: pageTitle,
        page_path: pagePath,
        page_location: typeof window !== 'undefined' ? window.location.href : pagePath,
        engagement_time_msec: engagementMs(),
      });
    }

    const consented = telemetry.consent;
    if (!isReview) {
      telemetry.record('runtime:dialog_loaded', {
        workout_label: workoutLabel,
        block_type: block.blockType,
      });
      if (consented) window.gtag?.('event', 'runtime_dialog_loaded', {
        workout_label: workoutLabel,
        block_type: block.blockType,
      });
    } else if (consented) {
      window.gtag?.('event', 'runtime_dialog_review', {
        workout_label: workoutLabel,
        block_type: block.blockType,
      });
    }
  }, [block.id, block.label, block.blockType, resolvedWorkoutTitle, completedSegments]);

  useEffect(() => {
    const prevTitle = prevTitleRef.current;
    const mountTime = mountTimeRef.current;
    const workoutLabel = resolvedWorkoutTitle || block.label || block.id;
    return () => {
      const durationMs = Date.now() - mountTime;
      if (durationMs >= 1000) {
        window.gtag?.('event', 'runtime_dialog_closed', {
          workout_label: workoutLabel,
          duration_seconds: Math.round(durationMs / 1000),
          engagement_time_msec: durationMs,
        });
      }
      if (typeof document !== 'undefined') {
        document.title = prevTitle;
      }
    };
  }, [block.id, block.label, resolvedWorkoutTitle]);

  // Exit/Stop on a live run must not discard outputs: flip the panel's halt
  // flag (RuntimeTimerPanel externalStop), which stops the execution and
  // reports partial results via onComplete BEFORE we close. Refs make idle
  // exits cheap (plain close, nothing to report) and double-finalize
  // impossible.
  const startedRef = useRef(
    Boolean(adoptRuntime || (initialElapsedMs && initialElapsedMs > 0) || (initialAdvanceCount && initialAdvanceCount > 0)),
  );
  const finalizedRef = useRef(false);
  const exitRequestedRef = useRef(false);
  const [haltRequested, setHaltRequested] = useState(false);
  // Save in flight or failed holds the overlay; retry is the only way past.
  const savingRef = useRef(false);
  const failedRef = useRef(false);
  const lastReportRef = useRef<{ blockId: string; results: Sessions } | null>(null);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'error'>('idle');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedConfirmed, setSavedConfirmed] = useState(false);

  // ── Post-run missing-actual queue (durable corrections) ──────────────────
  const { collectionItems: postRunCandidates } = useCollectionMetrics(
    completedSegments ?? [],
    NO_OVERRIDES,
    null,
  );
  // Locally resolved/skipped queue items (dynamic membership).
  const [capturedFields, setCapturedFields] = useState<Set<string>>(new Set());
  const [skippedFields, setSkippedFields] = useState<Set<string>>(new Set());
  const [queueDismissed, setQueueDismissed] = useState(false);
  const queueItems = useMemo(
    () => postRunCandidates.filter((item) => {
      const id = entryFieldId(item);
      return !capturedFields.has(id) && !skippedFields.has(id);
    }),
    [postRunCandidates, capturedFields, skippedFields],
  );
  const queueVisible = completedSegments !== null && !!resultId && queueItems.length > 0 && !queueDismissed;

  const refreshFromStoredEvents = useCallback(async (targetResultId: string) => {
    const events = await storageService.getEventsByResult(targetResultId);
    setReviewEvents(events);
    const logs = eventsToStoredLogs(events).map((output) =>
      toStoredOutputStatement(new OutputStatement(output)),
    );
    const { segments } = getAnalyticsFromLogs(logs);
    setCompletedSegments(segments);
  }, []);

  const handleCapture = useCallback(async (item: CollectionItem, value: unknown) => {
    if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error('Invalid value');
    if (item.kind !== 'value') throw new Error('Unsupported entry');
    if (!resultId) throw new Error('The saved run is unavailable.');
    const outcome = await captureMetricCorrection({
      resultId,
      occurrence: {
        blockKey: item.blockKey,
        ...(item.sourceStatementId !== undefined ? { sourceStatementId: item.sourceStatementId } : {}),
        ...(item.stackLevel !== undefined ? { stackLevel: item.stackLevel } : {}),
      },
      metric: { type: item.metricType as MetricType, value, image: String(value) },
    });
    if (outcome === 'not-found') {
      throw new Error('This result entry could not be found — retry or skip.');
    }
    await refreshFromStoredEvents(resultId);
    setCapturedFields((prev) => new Set(prev).add(entryFieldId(item)));
  }, [resultId, refreshFromStoredEvents]);

  const handleInlineEditMetric = useCallback(
    async (targetResultId: string, payload: InlineMetricEditPayload) => {
      const outcome = await captureMetricCorrection({
        resultId: targetResultId,
        occurrence: payload.occurrence,
        metric: {
          type: payload.metric.type as MetricType,
          value: payload.metric.value,
          image: payload.metric.image,
        },
      });
      if (outcome === 'not-found') {
        throw new Error('This result entry could not be found.');
      }
      await refreshFromStoredEvents(targetResultId);
    },
    [refreshFromStoredEvents],
  );

  const handleCaptureRpe = useCallback(
    async (targetResultId: string, rpe: number) => {
      await captureSessionRpe(targetResultId, rpe);
      await refreshFromStoredEvents(targetResultId);
    },
    [refreshFromStoredEvents],
  );

  const handleClearMetric = useCallback(
    async (
      targetResultId: string,
      payload: { sourceBlockKey?: string; sourceStatementId?: number; metricType: string },
    ) => {
      const outcome = await clearMetricCorrection({
        resultId: targetResultId,
        occurrence: {
          blockKey: payload.sourceBlockKey,
          sourceStatementId: payload.sourceStatementId,
        },
        metricType: payload.metricType,
      });
      if (outcome === 'not-found') {
        throw new Error('This override could not be found.');
      }
      await refreshFromStoredEvents(targetResultId);
    },
    [refreshFromStoredEvents],
  );

  const navigate = useOptionalNavigate();
  const [dashboardSheetCtx, setDashboardSheetCtx] = useState<SessionActionContext | null>(null);
  const { items: dashboardItems } = useDashboardList();
  const [vaultDashboards, setVaultDashboards] = useState<VaultDashboard[]>([]);

  const editableDashboardSignature = useMemo(
    () =>
      dashboardItems
        .filter((d) => d.editable)
        .map((d) => `${d.slug}:${d.title}`)
        .join('|'),
    [dashboardItems],
  );

  useEffect(() => {
    if (completedSegments === null) return;
    let cancelled = false;
    storageService
      .getNotesByType('dashboard')
      .then((raws) => {
        if (cancelled) return;
        const { vault } = partitionDashboardNotes(raws);
        setVaultDashboards(vault);
      })
      .catch(() => {
        if (!cancelled) setVaultDashboards([]);
      });
    return () => {
      cancelled = true;
    };
  }, [completedSegments, editableDashboardSignature]);

  const handleOpenDashboard = useCallback(
    (slug: string) => {
      if (!navigate) return;
      onClose();
      void navigate(dashboardViewPath(slug));
    },
    [navigate, onClose],
  );

  const handleDashboardAdded = useCallback(
    (slug: string) => {
      const matched = dashboardItems.find((item) => item.slug === slug);
      const boardLabel = matched?.title ?? formatDashboardSlugFallback(slug);
      const targetPath = dashboardViewPath(slug);
      toast({
        title: `Added to ${boardLabel}`,
        description: 'Widget saved. Finish your review or open the board when ready.',
        variant: 'success',
        ...(navigate
          ? {
              action: {
                label: 'Open dashboard →',
                href: targetPath,
                onAction: (event) => {
                  const mouseEvent = event as MouseEvent | undefined;
                  if (
                    mouseEvent &&
                    (mouseEvent.metaKey || mouseEvent.ctrlKey || mouseEvent.shiftKey || mouseEvent.altKey)
                  ) {
                    return;
                  }
                  event?.preventDefault();
                  onClose();
                  void navigate(targetPath);
                },
              },
            }
          : {}),
      });
    },
    [dashboardItems, navigate, onClose],
  );

  const handleSkipQueueItem = useCallback((item: CollectionItem) => {
    // Actual unknown stays unknown — skip only drops the prompt.
    setSkippedFields((prev) => new Set(prev).add(entryFieldId(item)));
  }, []);

  // Review-phase clock controller (priority 20, after the queue wizard):
  // remote/keyboard dismiss of the review, nothing else.
  const reviewSnapshot = useMemo<ClockSnapshot | null>(() => {
    if (completedSegments === null || queueVisible) return null;
    return {
      runId: resultId ? `result:${resultId}` : 'review',
      phase: 'review',
      status: 'idle',
      canNext: false,
      canStop: false,
      stopRequested: false,
      reps: [],
      selectedOccurrenceId: null,
      entry: null,
      error: null,
      saving: false,
    };
  }, [completedSegments, queueVisible, resultId]);

  const commitReport = async () => {
    const report = lastReportRef.current;
    if (!report || savingRef.current) return;
    savingRef.current = true;
    failedRef.current = false;
    setSaveState('saving');
    setSaveError(null);
    let sent: void | Promise<unknown>;
    try {
      sent = onCompleteWorkout?.(report.blockId, report.results);
      await sent;
    } catch (err) {
      failedRef.current = true;
      setSaveError(err instanceof Error ? err.message : String(err));
      setSaveState('error');
      savingRef.current = false;
      return;
    }
    savingRef.current = false;
    setSaveState('idle');
    if (onCompleteWorkout) {
      setSavedConfirmed(true);
    }
    const { results } = report;
    if (resultId) {
      try {
        const storedEvents = await storageService.getEventsByResult(resultId);
        if (storedEvents.length > 0) setReviewEvents(storedEvents);
      } catch {
        // Fall back to in-memory segments when storage has no events (e.g. unit test mocks)
      }
    }
    if (results.logs && results.logs.length > 0) {
      try {
        const { segments } = getAnalyticsFromLogs(results.logs, results.startTime);
        setCompletedSegments(segments);
      } catch {
        setCompletedSegments([]);
      }
    } else if (results.completed) {
      setCompletedSegments([]);
    } else if (exitRequestedRef.current) {
      onClose();
    }
  };

  const handleRunStarted = useCallback(() => {
    startedRef.current = true;
    onRunStarted?.();
  }, [onRunStarted]);

  const handleClose = () => {
    // Save in flight or failed: dismissal is blocked, exit intent kept for
    // when the commit settles. Panel-internal Stop lands here too.
    if (savingRef.current || failedRef.current) {
      exitRequestedRef.current = true;
      return;
    }
    // Review view, an already-finalized run, or a never-started run: nothing
    // left to report — dismiss immediately (idle exit finishes with no results).
    if (completedSegments !== null || finalizedRef.current || !startedRef.current) {
      onClose();
      return;
    }
    // Live or Next-captured run: route Stop confirmation through the single
    // authoritative ClockCommandBoard stop-request dialog; fall back to direct
    // halt only when no live clock controller is mounted yet.
    if (!haltRequested && !externalStop) {
      if (requestUnifiedSessionStop()) {
        return;
      }
      if (getClockSnapshot()?.stopRequested) {
        return;
      }
    }
    exitRequestedRef.current = true;
    setHaltRequested(true);
  };

  // Review-phase controller registration (after handleClose exists — the ref
  // pattern keeps the handler current without stale-closure dismisses).
  const handleCloseRef = useRef(handleClose);
  handleCloseRef.current = handleClose;
  const handleReviewCommand = useCallback((command: ClockCommand): boolean => {
    if (command.kind === 'dismiss') {
      handleCloseRef.current();
      return true;
    }
    return false;
  }, []);
  useClockController(reviewSnapshot, handleReviewCommand, 20, { keyboard: true });

  // Natural completion transitions to the results view only after the host's
  // save settles.
  const handleComplete = (blockId: string, results: Sessions) => {
    if (finalizedRef.current) return; // single report per run — no double-finalize
    finalizedRef.current = true;
    lastReportRef.current = { blockId, results };
    void commitReport();
  };

  const reviewResult = useMemo<RowsQueryResult | null>(() => {
    if (completedSegments === null) return null;
    const effectiveId = resultId ?? 'standalone-review';
    const events: EventRecord[] =
      reviewEvents && reviewEvents.length > 0
        ? reviewEvents
        : completedSegments.map((seg, idx) => {
            const ctx = (seg as Segment & { context?: Record<string, unknown> }).context;
            const started = seg.absoluteStartTime ?? Date.now();
            const durationSec =
              seg.endTime !== undefined && seg.startTime !== undefined && seg.endTime > seg.startTime
                ? seg.endTime - seg.startTime
                : (seg.elapsed && seg.elapsed > 0 ? seg.elapsed : (seg.duration ?? 0));
            const ended = started + Math.max(0, durationSec * 1000);
            return {
              id: `${effectiveId}:${seg.id ?? idx}`,
              grain: 'event',
              outputType: String(ctx?.outputType ?? seg.type ?? 'segment'),
              sourceBlockKey: String(ctx?.sourceBlockKey ?? seg.name ?? `segment-${idx}`),
              ...(typeof ctx?.sourceStatementId === 'number'
                ? { sourceStatementId: ctx.sourceStatementId }
                : {}),
              stackLevel: seg.depth,
              completionReason: typeof ctx?.completionReason === 'string' ? ctx.completionReason : undefined,
              ...(typeof ctx?.blockType === 'string' ? { blockType: ctx.blockType } : {}),
              ...(typeof ctx?.isContainer === 'boolean' ? { isContainer: ctx.isContainer } : {}),
              timestamp: started,
              timeSpan: { started, ended },
              metrics: seg.metrics ? Array.from(seg.metrics) : [],
            } as unknown as EventRecord;
          });
    const timestamp = events[0]?.timeSpan?.started ?? Date.now();
    const durationMs = lastReportRef.current?.results.duration;
    const completedFlag = lastReportRef.current?.results.completed;
    const baseRun = {
      resultId: effectiveId,
      noteId: '',
      timestamp,
      ...(typeof durationMs === 'number' ? { durationMs } : {}),
      events,
    };
    const summary = computeRowsRunSummary(baseRun, {
      ...(resolvedWorkoutTitle ? { noteTitle: resolvedWorkoutTitle } : {}),
      ...(completedFlag !== undefined ? { completed: completedFlag } : {}),
    });
    return {
      parsed: {
        family: 'find',
        raw: `:session{result:${effectiveId}}`,
        target: 'session',
        filters: [{ key: 'result', negate: false, values: [{ value: effectiveId, wildcard: false }] }],
      },
      runs: [
        {
          ...baseRun,
          summary,
        },
      ],
    } as unknown as RowsQueryResult;
  }, [completedSegments, reviewEvents, resultId, resolvedWorkoutTitle]);

  const reviewRun = useMemo<RowsRun | undefined>(() => reviewResult?.runs?.[0], [reviewResult]);
  const reviewBlockContentId = reviewRun?.summary?.blockContentId;
  const matchingDashboards = useMemo(
    () => (reviewRun ? findMatchingVaultDashboards(vaultDashboards, reviewRun, noteId) : []),
    [vaultDashboards, reviewRun, noteId],
  );
  const { prHighlights: reviewPrHighlights } = useSessionPrHighlights(
    reviewRun,
    reviewBlockContentId,
    queryService,
    Boolean(reviewRun && resultId),
  );

  const saveBanner =
    saveState === 'idle' ? null : (
      <div className="flex shrink-0 flex-wrap items-center gap-3 border-b border-border bg-muted/20 px-6 py-2 text-sm">
        {saveState === 'saving' && <span className="text-muted-foreground">Saving…</span>}
        {saveState === 'error' && (
          <>
            <span role="alert" className="text-destructive">
              Save failed{saveError ? ` — ${saveError}` : ''}
            </span>
            <button
              type="button"
              onClick={() => void commitReport()}
              className="rounded-pill border border-border px-3 py-1 text-xs font-medium text-foreground transition-colors hover:bg-accent"
            >
              Retry save
            </button>
          </>
        )}
      </div>
    );

  if (!preparedBlock) {
    return <FocusedDialog title="Starting workout" onClose={onClose}>
      {startError ? <div className="space-y-3 p-6"><p role="alert">Workout not started. {startError} Your draft is kept.</p><button type="button" className="rounded border px-3 py-2 focus-visible:ring-2" onClick={() => void prepare()}>Retry start</button></div> : <p role="status" className="p-6">Saving workout before starting…</p>}
    </FocusedDialog>;
  }
  return completedSegments !== null ? (
    /* ── Results view: shown only after the commit settled (natural completion) ── */
    <FocusedDialog
      title="Workout Complete"
      onClose={handleClose}
      actions={
        <>
          {savedConfirmed && <span className="text-xs font-medium text-muted-foreground">Saved ✓</span>}
          <CastButtonSlot />
          <AudioToggleSlot />
        </>
      }
    >
      <div className="flex h-full min-h-0 min-w-0 flex-col" data-testid={TEST_IDS.TIMER_FULLSCREEN_OVERLAY}>
        {saveBanner}
        <div className="min-h-0 min-w-0 flex-1">
          {queueVisible ? (
            /* Post-run missing-actual queue: raw run is already saved; these
               corrections persist durably per occurrence (or stay unknown). */
            <CollectionWizard
              mode="post-run"
              items={queueItems}
              onSave={handleCapture}
              onSkip={handleSkipQueueItem}
              onClose={() => setQueueDismissed(true)}
              runId={resultId ? `result:${resultId}` : undefined}
              className="mx-auto max-w-md"
            />
          ) : reviewRun && resultId ? (
            <div className="h-full min-w-0 space-y-5 overflow-y-auto overflow-x-hidden p-4 sm:p-6">
              <SessionSummaryCard
                run={reviewRun}
                prHighlights={reviewPrHighlights}
                matchingDashboards={matchingDashboards}
                onOpenDashboard={navigate ? handleOpenDashboard : undefined}
                onCaptureRpe={handleCaptureRpe}
                onOpenResults={
                  navigate
                    ? (ctx) => {
                        onClose();
                        void navigate(sessionDetailPath(ctx.resultId));
                      }
                    : undefined
                }
                onAddToDashboard={(ctx) => setDashboardSheetCtx(ctx)}
              />
              <ResultsSpreadsheetGrid
                run={reviewRun}
                prHighlights={reviewPrHighlights}
                tableTestId={TEST_IDS.OUTPUT_STATEMENTS_TABLE}
                showCustomSummariesStrip
                onEditMetric={handleInlineEditMetric}
                onClearMetric={handleClearMetric}
                onCaptureRpe={handleCaptureRpe}
                onAddToDashboard={(ctx) => setDashboardSheetCtx(ctx)}
              />
              <AddToDashboardSheet
                open={dashboardSheetCtx !== null}
                onOpenChange={(open) => {
                  if (!open) setDashboardSheetCtx(null);
                }}
                context={dashboardSheetCtx}
                onNavigateDashboard={handleDashboardAdded}
              />
            </div>
          ) : reviewResult ? (
            <div className="h-full min-w-0 overflow-auto p-4 sm:p-6">
              <RowsTable
                result={reviewResult}
                filter={isDebugMode ? '' : undefined}
              />
            </div>
          ) : null}
        </div>
      </div>
    </FocusedDialog>
  ) : (
    /* ── Track view: active timer ── */
    <FocusedDialog
      onClose={handleClose}
      title={resolvedWorkoutTitle ?? "Workout"}
      ariaLabel="Workout"
      closeLabel="Exit"
      actions={
        <>
          {headerActions}
          <button
            type="button"
            onClick={handleClose}
            title="Stop Session"
            className="flex h-11 min-w-[44px] shrink-0 items-center justify-center rounded-pill bg-muted/50 px-3 sm:px-4 text-sm font-medium text-muted-foreground shadow-[rgba(0,0,0,0.06)_0px_1px_2px] transition-colors hover:bg-muted hover:text-foreground"
          >
            Stop
          </button>
          <CastButtonSlot />
          <AudioToggleSlot />
        </>
      }
    >
      <div className="flex h-full min-h-0 flex-col" data-testid={TEST_IDS.TIMER_FULLSCREEN_OVERLAY}>
        {saveBanner}
        {startError ? <div className="space-y-2 p-4">
          <p role="alert">Workout not started. {startError}</p>
          <button type="button" className="rounded border px-3 py-2 hover:bg-accent focus-visible:ring-2" onClick={() => void prepare()}>Retry starting workout</button>
        </div> : !preparedBlock ? <p role="status" aria-live="polite" className="p-4">Saving workout before starting…</p> : null}
        <div className="min-h-0 flex-1">
          <RuntimePanelSlot
            block={preparedBlock}
            resultId={resultId}
            noteId={noteId}
            returnTo={returnTo}
            noteContent={noteContent}
            view={view}
            onClose={handleClose}
            onDiscard={() => {
              finalizedRef.current = true;
              onClose();
            }}
            onComplete={handleComplete}
            isExpanded={true}
            autoStart={autoStart}
            initialElapsedMs={initialElapsedMs}
            initialStartedAt={initialStartedAt}
            initialResumeStatus={initialResumeStatus}
            initialAdvanceCount={initialAdvanceCount}
            initialStepDurationsMs={initialStepDurationsMs}
            initialStepActualReps={initialStepActualReps}
            onRuntimeReady={onRuntimeReady}
            onRunStarted={handleRunStarted}
            externalStop={externalStop || haltRequested}
            adoptRuntime={adoptRuntime}
            parkOnUnmount={parkOnUnmount}
            onPark={onPark}
          />
        </div>
      </div>
    </FocusedDialog>
  );
};
