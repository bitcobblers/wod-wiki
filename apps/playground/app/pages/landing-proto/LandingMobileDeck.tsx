import type React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { EditorView } from '@codemirror/view';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Code2,
  Database,
  Layers,
  Pause,
  Pencil,
  Play,
  RotateCcw,
  SkipForward,
  Sparkles,
  Table2,
  Terminal,
  Timer,
} from 'lucide-react';
import type { EventRecord, IOutputStatement } from '@bitcobblers/wod-wiki-core';
import { formatTimeMMSS, type IScriptRuntime } from '@bitcobblers/wod-wiki-engine';
import { useSessionClockProjection } from '@bitcobblers/wod-wiki-engine/react';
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
import { NoteEditor, type NoteEditorProps } from '@/components/organisms/editor/NoteEditor';
import { VisualStatePanel } from '@/panels/visual-state-panel';
import { TEST_IDS } from '@/lib/testIds';
import { cn } from '@/lib/utils';
import type { LandingPhase } from './landingExamples';
import type { LandingExecutionStatus } from './useLandingRuntime';
import { landingActiveLineExtension } from './LandingMarkdownPane';
import { resolvePolarityBadge } from './LandingTimerPane';
import { formatDurationCompact, summarizeOutput } from './LandingDataPane';

export interface LandingMobileDeckProps {
  readonly activePhase: LandingPhase;
  readonly onSelectPhase: (phase: LandingPhase, fromUser?: boolean) => void;
  readonly onUserInteract: () => void;
  readonly activeExampleLabel: string;
  readonly doc: string;
  readonly onDocChange: (next: string) => void;
  readonly activeDocLines: readonly number[];
  readonly statementCount: number;
  readonly parseError: string | null;
  readonly onViewCreated: (view: EditorView | null) => void;
  readonly theme: string;
  readonly tweakLabel: string;
  readonly canTweak: boolean;
  readonly onQuickTweak: () => void;
  readonly editorSlot?: React.ComponentType<NoteEditorProps>;
  readonly runtime: IScriptRuntime | null;
  readonly executionStatus: LandingExecutionStatus;
  readonly elapsedTime: number;
  readonly canStart: boolean;
  readonly canNext: boolean;
  readonly isCompleted: boolean;
  readonly onStart: () => void;
  readonly onPause: () => void;
  readonly onNext: () => void;
  readonly onReset: () => void;
  readonly liveOutputs: readonly IOutputStatement[];
  readonly liveEvents: readonly EventRecord[];
  readonly rowsRun: RowsRun | null;
  readonly rowsQueryResult: RowsQueryResult | null;
  readonly advancePulseCount: number;
  readonly seamSignalActive: boolean;
  readonly bleedClassName?: string;
  readonly castRuntimeActive?: boolean;
}

type MobileDataTab = 'stream' | 'summary' | 'wql';

const PHASE_ORDER: readonly LandingPhase[] = ['markdown', 'timer', 'data'];
const EMPTY_COMMANDS: NonNullable<NoteEditorProps['commands']> = [];

export function LandingMobileDeck({
  activePhase,
  onSelectPhase,
  onUserInteract,
  activeExampleLabel,
  doc,
  onDocChange,
  activeDocLines,
  statementCount,
  parseError,
  onViewCreated,
  theme,
  tweakLabel,
  canTweak,
  onQuickTweak,
  editorSlot,
  runtime,
  executionStatus,
  elapsedTime,
  canStart,
  canNext,
  isCompleted,
  onStart,
  onPause,
  onNext,
  onReset,
  liveOutputs,
  liveEvents,
  rowsRun,
  rowsQueryResult,
  advancePulseCount,
  seamSignalActive,
  bleedClassName = '-mx-4 px-4 sm:-mx-6 sm:px-6',
  castRuntimeActive = false,
}: LandingMobileDeckProps) {
  const Editor = editorSlot ?? NoteEditor;
  const extensions = useMemo(() => [landingActiveLineExtension], []);
  const parsedWqlQuery = useMemo(
    () => parseQuery(':session{result:"live:proto-landing"}'),
    [],
  );

  const [isEditingMarkdown, setIsEditingMarkdown] = useState(false);
  const [showTimerStack, setShowTimerStack] = useState(false);
  const [dataTab, setDataTab] = useState<MobileDataTab>('stream');
  const [pulseActive, setPulseActive] = useState(false);

  const trackRef = useRef<HTMLDivElement | null>(null);
  const slideRefs = useRef<Record<LandingPhase, HTMLElement | null>>({
    markdown: null,
    timer: null,
    data: null,
  });
  const isProgrammaticScrollRef = useRef(false);
  const programmaticTimerRef = useRef<number | null>(null);
  const scrollRafRef = useRef<number | null>(null);
  const lastScrolledPhaseRef = useRef<LandingPhase>(activePhase);

  const projectionStatus = executionStatus === 'error' ? 'idle' : executionStatus;
  const frame = useSessionClockProjection({
    runtime,
    executionStatus: projectionStatus,
    active: Boolean(runtime),
  });

  const isRunning = executionStatus === 'running';
  const isPaused = executionStatus === 'paused';
  const isIdle = executionStatus === 'idle';
  const displayMs = isIdle ? 0 : frame.displayMs || elapsedTime;
  const polarityBadge = resolvePolarityBadge(frame.polarity, executionStatus);
  const hasStarted = !isIdle || liveEvents.length > 0;
  const recordCount = liveEvents.length;
  const summaryStats = rowsRun?.summary;

  const newestFirstOutputs = useMemo(() => [...liveOutputs].reverse(), [liveOutputs]);

  useEffect(() => {
    if (advancePulseCount === 0) return;
    setPulseActive(true);
    const timer = window.setTimeout(() => setPulseActive(false), 1400);
    return () => window.clearTimeout(timer);
  }, [advancePulseCount]);

  useEffect(() => {
    return () => {
      if (programmaticTimerRef.current !== null) {
        window.clearTimeout(programmaticTimerRef.current);
      }
      if (scrollRafRef.current !== null) {
        window.cancelAnimationFrame(scrollRafRef.current);
      }
    };
  }, []);

  // Scroll carousel when activePhase changes via pills, walkthrough, footer nav, or Auto-Demo.
  useEffect(() => {
    if (lastScrolledPhaseRef.current === activePhase) return;
    lastScrolledPhaseRef.current = activePhase;

    const track = trackRef.current;
    const slide = slideRefs.current[activePhase];
    if (!track || !slide) return;

    const targetLeft = Math.max(
      0,
      Math.min(
        track.scrollWidth - track.clientWidth,
        slide.offsetLeft - (track.clientWidth - slide.clientWidth) / 2,
      ),
    );

    isProgrammaticScrollRef.current = true;
    if (programmaticTimerRef.current !== null) {
      window.clearTimeout(programmaticTimerRef.current);
    }

    const reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (typeof track.scrollTo === 'function') {
      track.scrollTo({ left: targetLeft, behavior: reducedMotion ? 'auto' : 'smooth' });
    } else {
      track.scrollLeft = targetLeft;
    }

    programmaticTimerRef.current = window.setTimeout(() => {
      isProgrammaticScrollRef.current = false;
      programmaticTimerRef.current = null;
    }, reducedMotion ? 60 : 450);
  }, [activePhase]);

  const handleTrackScroll = useCallback(() => {
    if (isProgrammaticScrollRef.current) return;
    if (scrollRafRef.current !== null) return;

    scrollRafRef.current = window.requestAnimationFrame(() => {
      scrollRafRef.current = null;
      const track = trackRef.current;
      if (!track || track.clientWidth === 0) return;

      const viewportCenter = track.scrollLeft + track.clientWidth / 2;
      let closestPhase: LandingPhase = activePhase;
      let closestDistance = Number.POSITIVE_INFINITY;

      for (const phase of PHASE_ORDER) {
        const slide = slideRefs.current[phase];
        if (!slide) continue;
        const slideCenter = slide.offsetLeft + slide.offsetWidth / 2;
        const distance = Math.abs(slideCenter - viewportCenter);
        if (distance < closestDistance) {
          closestDistance = distance;
          closestPhase = phase;
        }
      }

      if (closestPhase !== activePhase) {
        lastScrolledPhaseRef.current = closestPhase;
        onSelectPhase(closestPhase, true);
      }
    });
  }, [activePhase, onSelectPhase]);

  const activeMovementText = isCompleted
    ? 'Session Complete'
    : isIdle
      ? `Ready · ${activeExampleLabel}`
      : frame.roundCurrent !== undefined && !frame.mainLabel.toLowerCase().startsWith('round')
        ? `Rd ${frame.roundCurrent}${frame.roundTotal !== undefined ? `/${frame.roundTotal}` : ''} · ${frame.mainLabel}`
        : frame.mainLabel;

  const sharedStatusDetail = isIdle
    ? '1 runtime · Swipe phases →'
    : `Line ${activeDocLines.length > 0 ? activeDocLines.join(', ') : '—'} · ${recordCount} ${recordCount === 1 ? 'record' : 'records'}`;

  return (
    <div data-testid={TEST_IDS.LANDING_MOBILE_STAGE} className="flex flex-col gap-2">
      {/* Horizontal Snap-Swipe 3-Slide Carousel */}
      <div
        ref={trackRef}
        onScroll={handleTrackScroll}
        onTouchStart={onUserInteract}
        onPointerDown={onUserInteract}
        data-testid={TEST_IDS.LANDING_MOBILE_CAROUSEL}
        role="region"
        aria-label="Workout phases carousel: swipe left or right between Plan It, Time It, and Drill Down"
        className={cn(
          'flex snap-x snap-mandatory gap-3 overflow-x-auto scroll-smooth pb-1 motion-reduce:scroll-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
          bleedClassName,
        )}
      >
        {/* Slide 1: Plan It · Markdown */}
        <section
          ref={(el) => {
            slideRefs.current.markdown = el;
          }}
          aria-label="Slide 1 of 3: Plan It Markdown"
          data-testid={TEST_IDS.LANDING_MOBILE_SLIDE_MARKDOWN}
          data-active-lines={activeDocLines.join(',')}
          className={cn(
            'flex h-[min(49dvh,412px)] min-h-[348px] w-[calc(100%-1.5rem)] max-w-[540px] shrink-0 snap-center snap-always flex-col overflow-hidden rounded-2xl border bg-card transition-colors duration-200 motion-reduce:transition-none',
            activePhase === 'markdown' ? 'border-primary/45' : 'border-border',
          )}
        >
          <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-border/60 bg-muted/25 px-3.5">
            <div className="flex min-w-0 items-center gap-2">
              <span className="font-mono text-[11px] font-semibold text-muted-foreground tabular-nums">
                1/3
              </span>
              <Code2 className="size-4 shrink-0 text-primary" aria-hidden="true" />
              <span className="truncate text-sm font-semibold tracking-tight text-foreground">
                Plan It
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <Badge variant="outline" className="gap-1 font-mono text-[11px] tabular-nums">
                {parseError ? (
                  <>
                    <AlertCircle className="size-3 text-destructive" aria-hidden="true" />
                    <span>Syntax</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="size-3 text-success" aria-hidden="true" />
                    <span>{statementCount} steps</span>
                  </>
                )}
              </Badge>
              <Button
                type="button"
                variant={isEditingMarkdown ? 'default' : 'outline'}
                size="sm"
                onClick={() => setIsEditingMarkdown((v) => !v)}
                data-testid={TEST_IDS.LANDING_MOBILE_EDIT_TOGGLE}
                className="min-h-9 gap-1 rounded-full px-3 text-xs"
              >
                <Pencil className="size-3" aria-hidden="true" />
                <span>{isEditingMarkdown ? 'Done' : 'Edit'}</span>
              </Button>
            </div>
          </div>

          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border/50 bg-background px-3.5 py-1.5 text-xs">
            <span className="truncate font-mono text-[11px] text-muted-foreground tabular-nums">
              {activeDocLines.length > 0
                ? `Executing line ${activeDocLines.join(', ')}`
                : 'Compiles live'}
            </span>
            {canTweak && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={onQuickTweak}
                className="h-8 gap-1 rounded-full px-2.5 text-xs font-medium text-foreground"
              >
                <Sparkles className="size-3 text-metric-rep" aria-hidden="true" />
                <span>Tweak {tweakLabel}</span>
              </Button>
            )}
          </div>

          <div
            className={cn(
              'relative min-h-0 flex-1 overflow-hidden bg-background',
              !isEditingMarkdown && 'pointer-events-none select-none',
            )}
          >
            <Editor
              noteId="proto:landing"
              ariaLabel="Landing workout Markdown editor"
              value={doc}
              onChange={onDocChange}
              onViewCreated={onViewCreated}
              theme={theme}
              readonly={!isEditingMarkdown}
              showLineNumbers={true}
              showFrontmatter={false}
              enableOverlay={false}
              enableInlineRuntime={false}
              enableCastPreview={true}
              castRuntimeActive={castRuntimeActive}
              onStartWorkout={onStart}
              hideDefaultCommands={true}
              commands={EMPTY_COMMANDS}
              extensions={extensions}
              autoFocus={isEditingMarkdown}
              className={cn(
                'h-full [&_.cm-content]:text-base',
                !isEditingMarkdown && '[&_.cm-scroller]:!overflow-hidden',
              )}
            />
          </div>

          <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-t border-border/50 bg-card/80 px-3.5 text-xs">
            <span className="truncate text-[11px] text-muted-foreground">
              {isEditingMarkdown ? 'Editing · compiles live' : 'Tap Edit to type · Swipe for Timer'}
            </span>
            <button
              type="button"
              onClick={() => onSelectPhase('timer', true)}
              className="inline-flex min-h-9 shrink-0 items-center gap-1 font-semibold text-primary cursor-pointer hover:text-primary/80"
            >
              <span>Time It</span>
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </button>
          </div>
        </section>

        {/* Slide 2: Time It · Live Timer */}
        <section
          ref={(el) => {
            slideRefs.current.timer = el;
          }}
          aria-label="Slide 2 of 3: Time It Live Timer"
          data-testid={TEST_IDS.LANDING_MOBILE_SLIDE_TIMER}
          className={cn(
            'flex h-[min(49dvh,412px)] min-h-[348px] w-[calc(100%-1.5rem)] max-w-[540px] shrink-0 snap-center snap-always flex-col overflow-hidden rounded-2xl border bg-muted/35 transition-colors duration-200 motion-reduce:transition-none',
            activePhase === 'timer' ? 'border-primary/45' : 'border-border',
          )}
        >
          <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-border/60 bg-muted/25 px-3.5">
            <div className="flex min-w-0 items-center gap-2">
              <span className="font-mono text-[11px] font-semibold text-muted-foreground tabular-nums">
                2/3
              </span>
              <Timer className="size-4 shrink-0 text-metric-time" aria-hidden="true" />
              <span className="truncate text-sm font-semibold tracking-tight text-foreground">
                Time It
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <span
                className={cn(
                  'inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold',
                  polarityBadge.className,
                )}
              >
                {polarityBadge.label}
              </span>
              <Button
                type="button"
                variant={showTimerStack ? 'default' : 'outline'}
                size="sm"
                onClick={() => setShowTimerStack((v) => !v)}
                data-testid={TEST_IDS.LANDING_MOBILE_TIMER_STACK_TOGGLE}
                className="min-h-9 gap-1 rounded-full px-2.5 text-xs"
              >
                <Layers className="size-3.5" aria-hidden="true" />
                <span>{showTimerStack ? 'Clock' : `Stack (${runtime ? runtime.stack.count : 0})`}</span>
              </Button>
            </div>
          </div>

          {showTimerStack ? (
            <div className="min-h-0 flex-1 overflow-y-auto bg-background">
              {runtime ? (
                <VisualStatePanel />
              ) : (
                <div className="p-4 text-xs text-muted-foreground">
                  Add a valid workout block in Plan It to inspect the live RuntimeStack.
                </div>
              )}
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-4 py-4 text-center">
              <div className="mb-1.5 flex flex-wrap items-center justify-center gap-1.5">
                {frame.roundCurrent !== undefined && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-2.5 py-0.5 text-xs font-medium text-muted-foreground tabular-nums">
                    <Layers className="size-3 text-metric-rounds" aria-hidden="true" />
                    <span>
                      Rd {frame.roundCurrent}
                      {frame.roundTotal !== undefined ? `/${frame.roundTotal}` : ''}
                    </span>
                  </span>
                )}
                <span className="max-w-[16rem] truncate text-sm font-semibold text-foreground">
                  {isCompleted ? 'Session Complete' : isIdle ? 'Ready to Start' : frame.mainLabel}
                </span>
              </div>

              <div
                data-testid={TEST_IDS.LANDING_TIMER_CLOCK}
                className={cn(
                  'font-mono text-5xl font-bold tracking-tight tabular-nums leading-none',
                  frame.polarity === 'rest'
                    ? 'text-metric-rest'
                    : isCompleted
                      ? 'text-success'
                      : 'text-foreground',
                )}
              >
                {formatTimeMMSS(displayMs)}
              </div>

              <div className="mt-2 min-h-5 max-w-full truncate text-xs text-muted-foreground">
                {isCompleted ? (
                  <span>{recordCount} records ready in Drill Down</span>
                ) : frame.upNext ? (
                  <span>Up next: {frame.upNext}</span>
                ) : (
                  <span>Step through movements with Next</span>
                )}
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                {isCompleted ? (
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={onReset}
                      data-testid={TEST_IDS.LANDING_TIMER_RESET}
                      className="min-h-11 gap-1.5 rounded-full px-4"
                    >
                      <RotateCcw className="size-3.5" aria-hidden="true" />
                      <span>Run Again</span>
                    </Button>
                    <Button
                      type="button"
                      variant="default"
                      size="sm"
                      onClick={() => onSelectPhase('data', true)}
                      data-testid={TEST_IDS.LANDING_TIMER_INSPECT_DATA}
                      className="min-h-11 gap-1.5 rounded-full px-4"
                    >
                      <span>Drill Down</span>
                      <ArrowRight className="size-3.5" aria-hidden="true" />
                    </Button>
                  </>
                ) : (
                  <>
                    <Button
                      type="button"
                      variant={isIdle ? 'default' : 'outline'}
                      size="sm"
                      onClick={isRunning ? onPause : onStart}
                      disabled={!isRunning && !canStart}
                      data-testid={TEST_IDS.LANDING_TIMER_PLAY_PAUSE}
                      className="min-h-11 gap-1.5 rounded-full px-5"
                    >
                      {isRunning ? (
                        <>
                          <Pause className="size-4" aria-hidden="true" />
                          <span>Pause</span>
                        </>
                      ) : (
                        <>
                          <Play className="size-4 fill-current" aria-hidden="true" />
                          <span>{isPaused ? 'Resume' : 'Start'}</span>
                        </>
                      )}
                    </Button>

                    <Button
                      type="button"
                      variant={isIdle ? 'outline' : 'default'}
                      size="sm"
                      onClick={onNext}
                      disabled={!canNext}
                      data-testid={TEST_IDS.LANDING_TIMER_NEXT}
                      className="min-h-11 gap-1.5 rounded-full px-5 font-semibold"
                    >
                      <span>Next</span>
                      <SkipForward className="size-4" aria-hidden="true" />
                    </Button>

                    {hasStarted && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={onReset}
                        aria-label="Reset workout timer"
                        title="Reset workout timer"
                        data-testid={TEST_IDS.LANDING_TIMER_RESET}
                        className="min-h-11 min-w-11 rounded-full"
                      >
                        <RotateCcw className="size-4" aria-hidden="true" />
                      </Button>
                    )}
                  </>
                )}
              </div>
            </div>
          )}

          <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-t border-border/50 bg-card/80 px-3.5 text-xs">
            <button
              type="button"
              onClick={() => onSelectPhase('markdown', true)}
              className="inline-flex min-h-9 shrink-0 items-center gap-1 font-medium text-muted-foreground cursor-pointer hover:text-foreground"
            >
              <ArrowLeft className="size-3.5" aria-hidden="true" />
              <span>Plan It</span>
            </button>
            <button
              type="button"
              onClick={() => onSelectPhase('data', true)}
              className="inline-flex min-h-9 shrink-0 items-center gap-1 font-semibold text-primary cursor-pointer hover:text-primary/80"
            >
              <span>Drill Down{recordCount > 0 ? ` (${recordCount})` : ''}</span>
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </button>
          </div>
        </section>

        {/* Slide 3: Drill Down · Data */}
        <section
          ref={(el) => {
            slideRefs.current.data = el;
          }}
          aria-label="Slide 3 of 3: Drill Down Session Data"
          data-testid={TEST_IDS.LANDING_MOBILE_SLIDE_DATA}
          className={cn(
            'flex h-[min(49dvh,412px)] min-h-[348px] w-[calc(100%-1.5rem)] max-w-[540px] shrink-0 snap-center snap-always flex-col overflow-hidden rounded-2xl border bg-card transition-colors duration-200 motion-reduce:transition-none',
            activePhase === 'data' ? 'border-primary/45' : 'border-border',
          )}
        >
          <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-border/60 bg-muted/25 px-3.5">
            <div className="flex min-w-0 items-center gap-2">
              <span className="font-mono text-[11px] font-semibold text-muted-foreground tabular-nums">
                3/3
              </span>
              <BarChart3 className="size-4 shrink-0 text-metric-effort" aria-hidden="true" />
              <span className="truncate text-sm font-semibold tracking-tight text-foreground">
                Drill Down
              </span>
            </div>
            <Badge
              variant={recordCount > 0 ? 'default' : 'outline'}
              data-testid={TEST_IDS.LANDING_DATA_RECORD_COUNT}
              className={cn(
                'shrink-0 font-mono text-[11px] tabular-nums transition-transform duration-300 motion-reduce:transition-none',
                pulseActive && 'scale-105',
              )}
            >
              {recordCount} {recordCount === 1 ? 'record' : 'records'}
            </Badge>
          </div>

          {newestFirstOutputs.length === 0 ? (
            <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-5 py-6 text-center">
              <Database className="size-6 text-primary" aria-hidden="true" />
              <div className="space-y-1">
                <p className="text-sm font-semibold text-foreground">Waiting for execution</p>
                <p className="max-w-xs text-xs leading-relaxed text-muted-foreground">
                  Tap Start below or Next on the Timer to emit live EventRecords and WQL rows here in real time.
                </p>
              </div>
              {canStart && (
                <Button
                  type="button"
                  variant="default"
                  size="sm"
                  onClick={() => {
                    if (isIdle) {
                      onStart();
                    } else if (canNext) {
                      onNext();
                    }
                  }}
                  className="min-h-11 gap-1.5 rounded-full px-5"
                >
                  <Play className="size-3.5 fill-current" aria-hidden="true" />
                  <span>{isIdle ? 'Start & Emit' : 'Step Next'}</span>
                </Button>
              )}
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              {summaryStats && (
                <div className="grid shrink-0 grid-cols-3 gap-2 border-b border-border/60 bg-muted/20 px-4 py-2 text-xs">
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
              )}

              <Tabs
                value={dataTab}
                onValueChange={(value) => setDataTab(value as MobileDataTab)}
                className="flex min-h-0 flex-1 flex-col"
              >
                <div className="shrink-0 border-b border-border/60 bg-background px-3 py-1.5">
                  <TabsList
                    aria-label="Mobile data views"
                    className="grid w-full grid-cols-3 gap-1 rounded-lg border border-border bg-muted/40 p-0.5"
                  >
                    <TabsTab
                      value="stream"
                      className="flex min-h-9 items-center justify-center rounded-md px-2 py-1 text-center text-xs font-semibold text-muted-foreground transition-colors hover:text-foreground data-selected:bg-primary data-selected:text-primary-foreground"
                    >
                      Stream ({recordCount})
                    </TabsTab>
                    <TabsTab
                      value="summary"
                      className="flex min-h-9 items-center justify-center rounded-md px-2 py-1 text-center text-xs font-semibold text-muted-foreground transition-colors hover:text-foreground data-selected:bg-primary data-selected:text-primary-foreground"
                    >
                      Summary
                    </TabsTab>
                    <TabsTab
                      value="wql"
                      className="flex min-h-9 items-center justify-center rounded-md px-2 py-1 text-center text-xs font-semibold text-muted-foreground transition-colors hover:text-foreground data-selected:bg-primary data-selected:text-primary-foreground"
                    >
                      WQL
                    </TabsTab>
                  </TabsList>
                </div>

                <div className="min-h-0 flex-1 overflow-y-auto">
                  <TabsPanel value="stream">
                    <ul
                      className="divide-y divide-border/60"
                      aria-label="Live emitted workout records"
                    >
                      {newestFirstOutputs.slice(0, 12).map((output, idx) => {
                        const row = summarizeOutput(output);
                        const isNewest = idx === 0 && pulseActive;
                        return (
                          <li
                            key={output.id}
                            data-testid={TEST_IDS.LANDING_DATA_RECORD_ROW}
                            className={cn(
                              'flex items-center justify-between gap-2 px-4 py-2.5 text-xs transition-colors duration-300 motion-reduce:transition-none',
                              isNewest && 'bg-primary/10',
                            )}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <span className="truncate font-medium text-foreground">
                                  {row.title}
                                </span>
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
                          </li>
                        );
                      })}
                    </ul>
                  </TabsPanel>

                  <TabsPanel value="summary" className="space-y-3 p-3">
                    {rowsRun ? (
                      <>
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
                      </>
                    ) : null}
                  </TabsPanel>

                  <TabsPanel value="wql" className="space-y-3 p-3">
                    <div className="space-y-2 rounded-lg border border-border bg-muted/20 p-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                          <Terminal className="size-3.5 text-primary" aria-hidden="true" />
                          <span>Live Query</span>
                        </span>
                        <code className="truncate rounded bg-muted px-2 py-0.5 font-mono text-[11px] text-foreground">
                          :session{'{'}result:&quot;live:proto-landing&quot;{'}'}
                        </code>
                      </div>
                      <ParsedQueryChips parsed={parsedWqlQuery} />
                    </div>
                    {rowsQueryResult && <RowsTable result={rowsQueryResult} />}
                  </TabsPanel>
                </div>
              </Tabs>
            </div>
          )}

          <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-t border-border/50 bg-card/80 px-3.5 text-xs">
            <button
              type="button"
              onClick={() => onSelectPhase('timer', true)}
              className="inline-flex min-h-9 shrink-0 items-center gap-1 font-medium text-muted-foreground cursor-pointer hover:text-foreground"
            >
              <ArrowLeft className="size-3.5" aria-hidden="true" />
              <span>Time It</span>
            </button>
            <span className="inline-flex items-center gap-1 font-mono text-[11px] text-muted-foreground tabular-nums">
              <Table2 className="size-3" aria-hidden="true" />
              <span>:session WQL</span>
            </span>
          </div>
        </section>
      </div>

      {/* Minimal 3-segment carousel progress indicator */}
      <div className="flex items-center justify-center gap-1.5" aria-hidden="true">
        {PHASE_ORDER.map((phase) => {
          const active = activePhase === phase;
          return (
            <span
              key={phase}
              className={cn(
                'h-1.5 rounded-full transition-all duration-300 motion-reduce:transition-none',
                active ? 'w-6 bg-primary' : 'w-2 bg-border',
              )}
            />
          );
        })}
      </div>

      {/* Persistent Shared Runtime Control Bar — below the 3 views in the thumb zone */}
      <div
        data-testid={TEST_IDS.LANDING_MOBILE_RUNTIME_BAR}
        className={cn(
          'flex items-center justify-between gap-2.5 rounded-xl border bg-card px-3 py-2 transition-colors duration-300 motion-reduce:transition-none',
          seamSignalActive ? 'border-primary' : 'border-border',
        )}
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span
              className={cn(
                'size-2 shrink-0 rounded-full',
                isRunning
                  ? 'bg-primary animate-pulse motion-reduce:animate-none'
                  : isCompleted
                    ? 'bg-success'
                    : isPaused
                      ? 'bg-warning'
                      : 'bg-muted-foreground/50',
              )}
              aria-hidden="true"
            />
            <span className="truncate text-xs font-semibold text-foreground">
              {activeMovementText}
            </span>
            <span className="shrink-0 font-mono text-xs font-bold text-foreground tabular-nums">
              {formatTimeMMSS(displayMs)}
            </span>
          </div>
          <p className="mt-0.5 truncate pl-4 font-mono text-[11px] text-muted-foreground tabular-nums">
            {sharedStatusDetail}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {isCompleted ? (
            <>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={onReset}
                aria-label="Reset workout timer"
                className="min-h-11 min-w-11 rounded-full"
              >
                <RotateCcw className="size-4" aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="default"
                size="sm"
                onClick={
                  activePhase === 'data'
                    ? onReset
                    : () => onSelectPhase('data', true)
                }
                data-testid={TEST_IDS.LANDING_MOBILE_RUNTIME_PRIMARY}
                className="min-h-11 gap-1.5 rounded-full px-3.5 text-xs font-semibold"
              >
                {activePhase === 'data' ? (
                  <>
                    <RotateCcw className="size-3.5" aria-hidden="true" />
                    <span>Again</span>
                  </>
                ) : (
                  <>
                    <span>View Data</span>
                    <ArrowRight className="size-3.5" aria-hidden="true" />
                  </>
                )}
              </Button>
            </>
          ) : isIdle ? (
            <Button
              type="button"
              variant="default"
              size="sm"
              onClick={onStart}
              disabled={!canStart}
              data-testid={TEST_IDS.LANDING_MOBILE_RUNTIME_PRIMARY}
              className="min-h-11 gap-1.5 rounded-full px-4 text-xs font-semibold"
            >
              <Play className="size-3.5 fill-current" aria-hidden="true" />
              <span>Start</span>
            </Button>
          ) : (
            <>
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={isRunning ? onPause : onStart}
                aria-label={isRunning ? 'Pause workout timer' : 'Resume workout timer'}
                className="min-h-11 min-w-11 rounded-full"
              >
                {isRunning ? (
                  <Pause className="size-4" aria-hidden="true" />
                ) : (
                  <Play className="size-4 fill-current" aria-hidden="true" />
                )}
              </Button>
              <Button
                type="button"
                variant="default"
                size="sm"
                onClick={onNext}
                disabled={!canNext}
                data-testid={TEST_IDS.LANDING_MOBILE_RUNTIME_PRIMARY}
                className="min-h-11 gap-1 rounded-full px-3.5 text-xs font-semibold"
              >
                <span>Next</span>
                <SkipForward className="size-3.5" aria-hidden="true" />
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
