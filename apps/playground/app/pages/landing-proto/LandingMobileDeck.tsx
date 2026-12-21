import type React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { EditorView } from '@codemirror/view';
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  BarChart3,
  Code2,
  Database,
  Dices,
  Layers,
  Pause,
  Play,
  RotateCcw,
  SkipForward,
  Sparkles,
  Table2,
  Terminal,
  Timer,
} from 'lucide-react';
import type { EventRecord, ICodeStatement, IOutputStatement } from '@bitcobblers/wod-wiki-core';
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
import { formatDurationCompact, summarizeCompiledStatement, summarizeOutput } from './LandingDataPane';

interface LandingMobileDeckProps {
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
  readonly tweakStage?: 0 | 1 | 2;
  readonly canTweak: boolean;
  readonly isRandomMode?: boolean;
  readonly canRevert?: boolean;
  readonly isLoadingRandom?: boolean;
  readonly onQuickTweak: () => void;
  readonly onRevertDoc?: () => void;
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
  readonly compiledStatements?: readonly ICodeStatement[];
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
  onViewCreated,
  theme,
  tweakLabel,
  tweakStage = 0,
  canTweak,
  isRandomMode = false,
  canRevert = false,
  isLoadingRandom = false,
  onQuickTweak,
  onRevertDoc,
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
  compiledStatements = [],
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
  const navigateRafRef = useRef<number | null>(null);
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
  const hasStarted = !isIdle || liveEvents.length > 0;
  const recordCount = liveEvents.length;
  const summaryStats = rowsRun?.summary;

  const newestFirstOutputs = useMemo(() => [...liveOutputs].reverse(), [liveOutputs]);

  const compiledRows = useMemo(() => {
    const byId = new Map<number, ICodeStatement>();
    for (const stmt of compiledStatements) byId.set(stmt.id, stmt);
    return compiledStatements.map((stmt) => summarizeCompiledStatement(stmt, byId));
  }, [compiledStatements]);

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
      if (navigateRafRef.current !== null) {
        window.cancelAnimationFrame(navigateRafRef.current);
      }
    };
  }, []);

  const scrollToPhase = useCallback((phase: LandingPhase, instant = false) => {
    const track = trackRef.current;
    const slide = slideRefs.current[phase];
    if (!track || !slide) return;

    const trackRect = track.getBoundingClientRect();
    const slideRect = slide.getBoundingClientRect();
    const rawTarget =
      trackRect.width > 0
        ? track.scrollLeft + (slideRect.left - trackRect.left)
        : slide.offsetLeft;

    const targetLeft = Math.max(
      0,
      Math.min(track.scrollWidth - track.clientWidth, Math.round(rawTarget)),
    );

    lastScrolledPhaseRef.current = phase;
    isProgrammaticScrollRef.current = true;
    if (programmaticTimerRef.current !== null) {
      window.clearTimeout(programmaticTimerRef.current);
    }

    const reducedMotion =
      instant ||
      (typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches);

    if (typeof track.scrollTo === 'function') {
      track.scrollTo({ left: targetLeft, behavior: reducedMotion ? 'auto' : 'smooth' });
    } else {
      track.scrollLeft = targetLeft;
    }

    programmaticTimerRef.current = window.setTimeout(() => {
      isProgrammaticScrollRef.current = false;
      programmaticTimerRef.current = null;
    }, reducedMotion ? 60 : 450);
  }, []);

  const navigateToPhase = useCallback(
    (phase: LandingPhase) => {
      lastScrolledPhaseRef.current = phase;
      onSelectPhase(phase, true);
      if (navigateRafRef.current !== null) {
        window.cancelAnimationFrame(navigateRafRef.current);
      }
      navigateRafRef.current = window.requestAnimationFrame(() => {
        navigateRafRef.current = null;
        scrollToPhase(phase);
      });
    },
    [onSelectPhase, scrollToPhase],
  );

  // Align carousel on mount if parent activePhase isn't the first slide (e.g. after Fast Refresh).
  useEffect(() => {
    if (activePhase !== 'markdown') {
      scrollToPhase(activePhase, true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Scroll carousel when activePhase changes externally (walkthrough, pills, or Auto-Demo).
  useEffect(() => {
    if (lastScrolledPhaseRef.current === activePhase) return;
    scrollToPhase(activePhase);
  }, [activePhase, scrollToPhase]);

  const handleTrackScroll = useCallback(() => {
    if (isProgrammaticScrollRef.current) return;
    if (scrollRafRef.current !== null) return;

    scrollRafRef.current = window.requestAnimationFrame(() => {
      scrollRafRef.current = null;
      const track = trackRef.current;
      if (!track || track.clientWidth === 0) return;

      const trackRect = track.getBoundingClientRect();
      const useRect = trackRect.width > 0;
      const viewportCenter = useRect
        ? trackRect.left + trackRect.width / 2
        : track.scrollLeft + track.clientWidth / 2;

      let closestPhase: LandingPhase = activePhase;
      let closestDistance = Number.POSITIVE_INFINITY;

      for (const phase of PHASE_ORDER) {
        const slide = slideRefs.current[phase];
        if (!slide) continue;
        const slideCenter = useRect
          ? slide.getBoundingClientRect().left + slide.getBoundingClientRect().width / 2
          : slide.offsetLeft + slide.offsetWidth / 2;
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

  void activeExampleLabel;
  void seamSignalActive;

  const slideClass =
    'flex w-[calc(100%-2.25rem)] basis-[calc(100%-2.25rem)] max-w-full shrink-0 grow-0 snap-start snap-always flex-col bg-transparent rounded-none border-r-[6px] border-r-muted/70 last:border-r-0 h-[min(66dvh,560px)] min-h-[430px]';
  const headerChromeClass =
    'flex shrink-0 items-center justify-between gap-2 border-b border-border/35 px-4 pt-[0.4rem] pb-1.5';
  const footerChromeClass =
    'flex min-h-12 shrink-0 items-center justify-between gap-2 border-t border-border/40 bg-transparent px-4 py-1.5 text-xs';

  const renderPhaseDots = () => (
    <div className="flex shrink-0 items-center gap-1.5" role="tablist" aria-label="Workout phases">
      {PHASE_ORDER.map((phase) => {
        const active = activePhase === phase;
        return (
          <button
            key={phase}
            type="button"
            role="tab"
            aria-selected={active}
            aria-label={phase === 'markdown' ? 'Plan It' : phase === 'timer' ? 'Time It' : 'Drill Down'}
            onClick={() => navigateToPhase(phase)}
            className={cn(
              'h-1.5 rounded-full transition-all duration-300 motion-reduce:transition-none cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
              active ? 'w-6 bg-primary' : 'w-2 bg-border',
            )}
          />
        );
      })}
    </div>
  );

  const renderPrimaryCta = (slidePhase: LandingPhase) => {
    const isActiveSlide = activePhase === slidePhase;
    const ctaSizeClass = 'min-h-11 h-11 shrink-0 gap-1.5 rounded-full px-4 text-xs font-semibold';

    if (isCompleted) {
      if (slidePhase === 'data') {
        return (
          <Button
            type="button"
            variant="default"
            size="sm"
            onClick={() => {
              onReset();
              navigateToPhase('markdown');
            }}
            data-testid={isActiveSlide ? TEST_IDS.LANDING_MOBILE_RUNTIME_PRIMARY : undefined}
            className={ctaSizeClass}
          >
            <Code2 className="size-3.5" aria-hidden="true" />
            <span>Plan Again</span>
          </Button>
        );
      }
      return (
        <Button
          type="button"
          variant="default"
          size="sm"
          onClick={() => navigateToPhase('data')}
          data-testid={isActiveSlide ? TEST_IDS.LANDING_MOBILE_RUNTIME_PRIMARY : undefined}
          className={ctaSizeClass}
        >
          <span>View Results</span>
          <ArrowRight className="size-3.5" aria-hidden="true" />
        </Button>
      );
    }

    if (isIdle) {
      return (
        <Button
          type="button"
          variant="default"
          size="sm"
          disabled={!canStart}
          onClick={() => {
            onStart();
            if (slidePhase !== 'timer') {
              navigateToPhase('timer');
            }
          }}
          data-testid={isActiveSlide ? TEST_IDS.LANDING_MOBILE_RUNTIME_PRIMARY : undefined}
          className={ctaSizeClass}
        >
          <Play className="size-3 fill-current" aria-hidden="true" />
          <span>Start</span>
        </Button>
      );
    }

    return (
      <Button
        type="button"
        variant="default"
        size="sm"
        disabled={!canNext}
        onClick={() => {
          onNext();
          if (slidePhase === 'markdown') {
            navigateToPhase('timer');
          }
        }}
        data-testid={isActiveSlide ? TEST_IDS.LANDING_MOBILE_RUNTIME_PRIMARY : undefined}
        className={ctaSizeClass}
      >
        <span>Next</span>
        <SkipForward className="size-3.5" aria-hidden="true" />
      </Button>
    );
  };

  return (
    <div data-testid={TEST_IDS.LANDING_MOBILE_STAGE} className="flex flex-col gap-2">
      {/* Horizontal Snap-Swipe 3-Slide Continuous Sheet Carousel */}
      <div
        ref={trackRef}
        onScroll={handleTrackScroll}
        onTouchStart={onUserInteract}
        onPointerDown={onUserInteract}
        data-testid={TEST_IDS.LANDING_MOBILE_CAROUSEL}
        role="region"
        aria-label="Workout phases carousel: swipe left or right between Plan It, Time It, and Drill Down"
        className={cn(
          'relative flex snap-x snap-mandatory gap-0 overflow-x-auto scroll-smooth border-y border-border/55 bg-transparent motion-reduce:scroll-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
          bleedClassName,
          'px-0 sm:px-0 lg:px-0',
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
          className={slideClass}
        >
          <div className={headerChromeClass}>
            <div className="flex min-w-0 items-center gap-1.5">
              <Code2 className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
              <span className="truncate text-xs font-semibold tracking-tight text-foreground">
                Plan It
              </span>
            </div>

            {renderPhaseDots()}
          </div>
          {activeDocLines.length > 0 && (
            <div className="flex items-center justify-between gap-2 border-b border-border/35 px-4 py-1 font-mono text-[11px] text-muted-foreground tabular-nums">
              <span className="truncate">
                Executing line {activeDocLines.join(', ')}
              </span>
            </div>
          )}

          <div className="relative min-h-0 flex-1 overflow-hidden px-2 [&_.cm-editor]:bg-transparent [&_.cm-gutters]:border-r-0 [&_.cm-gutters]:bg-transparent">
            <Editor
              noteId="proto:landing"
              ariaLabel="Landing workout Markdown editor"
              value={doc}
              onChange={onDocChange}
              onViewCreated={onViewCreated}
              theme={theme}
              readonly={false}
              showLineNumbers={false}
              showFrontmatter={false}
              enableOverlay={false}
              enableInlineRuntime={false}
              enableCastPreview={true}
              castRuntimeActive={castRuntimeActive}
              onStartWorkout={onStart}
              hideDefaultCommands={true}
              commands={EMPTY_COMMANDS}
              extensions={extensions}
              autoFocus={false}
              className="h-full [&_.cm-content]:text-base"
            />
          </div>

          <div className={footerChromeClass}>
            <div className="flex min-w-0 items-center gap-1">
              {(canTweak || isRandomMode) && (
                <button
                  type="button"
                  onClick={onQuickTweak}
                  disabled={isLoadingRandom}
                  className={cn(
                    'inline-flex min-h-8 items-center gap-1.5 truncate rounded-lg border px-2.5 text-xs transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50',
                    isRandomMode
                      ? 'border-primary/40 bg-primary/12 font-semibold text-primary hover:bg-primary/20'
                      : 'border-border/75 bg-muted/45 font-medium text-foreground hover:border-primary/40 hover:bg-muted/80',
                  )}
                >
                  {isRandomMode ? (
                    <Dices className="size-3.5 shrink-0" aria-hidden="true" />
                  ) : tweakStage === 1 ? (
                    <ArrowLeftRight className="size-3 shrink-0 text-metric-distance" aria-hidden="true" />
                  ) : (
                    <Sparkles className="size-3 shrink-0 text-metric-rep" aria-hidden="true" />
                  )}
                  <span className="truncate font-mono tabular-nums">
                    {isRandomMode ? (isLoadingRandom ? 'Rolling…' : 'Random') : tweakLabel}
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={onRevertDoc}
                disabled={!canRevert}
                aria-label="Revert workout changes"
                title="Revert to original workout"
                className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground disabled:pointer-events-none disabled:opacity-30 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <RotateCcw className="size-3.5" aria-hidden="true" />
              </button>
            </div>

            {renderPrimaryCta('markdown')}
          </div>
        </section>

        {/* Slide 2: Time It · Live Timer */}
        <section
          ref={(el) => {
            slideRefs.current.timer = el;
          }}
          aria-label="Slide 2 of 3: Time It Live Timer"
          data-testid={TEST_IDS.LANDING_MOBILE_SLIDE_TIMER}
          className={slideClass}
        >
          <div className={headerChromeClass}>
            <div className="flex min-w-0 items-center gap-1.5">
              <Timer className="size-3.5 shrink-0 text-metric-time" aria-hidden="true" />
              <span className="truncate text-xs font-semibold tracking-tight text-foreground">
                Time It
              </span>
            </div>

            {renderPhaseDots()}
          </div>

          {showTimerStack ? (
            <div className="min-h-0 flex-1 overflow-y-auto px-2">
              {runtime ? (
                <VisualStatePanel />
              ) : (
                <div className="p-4 text-xs text-muted-foreground">
                  Add a valid workout block in Plan It to inspect the live RuntimeStack.
                </div>
              )}
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-5 py-4 text-center">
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
                ) : isIdle && compiledRows.length > 0 ? (
                  <span className="font-mono text-[11px] tabular-nums">
                    {compiledRows.length} compiled {compiledRows.length === 1 ? 'step' : 'steps'} · {compiledRows.slice(0, 2).map((r) => r.title).join(' · ')}
                  </span>
                ) : (
                  <span>Step through movements with Next</span>
                )}
              </div>

              <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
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
                      onClick={() => navigateToPhase('data')}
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

          <div className={footerChromeClass}>
            <div className="flex min-w-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => navigateToPhase('markdown')}
                className="inline-flex min-h-8 shrink-0 items-center gap-1 font-medium text-muted-foreground cursor-pointer hover:text-foreground"
              >
                <ArrowLeft className="size-3.5" aria-hidden="true" />
                <span>Plan It</span>
              </button>
              <button
                type="button"
                onClick={() => setShowTimerStack((v) => !v)}
                data-testid={TEST_IDS.LANDING_MOBILE_TIMER_STACK_TOGGLE}
                className={cn(
                  'inline-flex min-h-8 shrink-0 items-center gap-1 rounded-lg border px-2 text-[11px] font-medium transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                  showTimerStack
                    ? 'border-primary/40 bg-primary/12 text-primary'
                    : 'border-border/70 bg-muted/40 text-muted-foreground hover:text-foreground',
                )}
              >
                <Layers className="size-3" aria-hidden="true" />
                <span>{showTimerStack ? 'Clock' : `Stack (${runtime ? runtime.stack.count : 0})`}</span>
              </button>
            </div>
            {renderPrimaryCta('timer')}
          </div>
        </section>

        {/* Slide 3: Drill Down · Data */}
        <section
          ref={(el) => {
            slideRefs.current.data = el;
          }}
          aria-label="Slide 3 of 3: Drill Down Session Data"
          data-testid={TEST_IDS.LANDING_MOBILE_SLIDE_DATA}
          className={slideClass}
        >
          <div className={headerChromeClass}>
            <div className="flex min-w-0 items-center gap-1.5">
              <BarChart3 className="size-3.5 shrink-0 text-metric-effort" aria-hidden="true" />
              <span className="truncate text-xs font-semibold tracking-tight text-foreground">
                Drill Down
              </span>
            </div>
            {renderPhaseDots()}
          </div>

          {newestFirstOutputs.length === 0 ? (
            compiledRows.length > 0 ? (
              <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border/45 px-4 py-2 font-mono text-[11px] text-muted-foreground tabular-nums">
                  <span>Compiled plan · ready to run</span>
                  <span className="font-semibold text-foreground">{compiledRows.length} steps</span>
                </div>
                <ul
                  className="min-h-0 flex-1 divide-y divide-border/45 overflow-y-auto"
                  aria-label="Compiled workout statements"
                >
                  {compiledRows.map((row, idx) => (
                    <li
                      key={`${row.id}-${idx}`}
                      className="flex items-start justify-between gap-2 px-4 py-2.5 text-xs"
                    >
                      <div
                        className="min-w-0 flex-1"
                        style={{ paddingLeft: row.depth > 0 ? `${row.depth * 12}px` : undefined }}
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
                        <span className="shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">
                          L{row.line}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-5 py-6 text-center">
                <Database className="size-6 text-primary" aria-hidden="true" />
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-foreground">Waiting for workout block</p>
                  <p className="max-w-xs text-xs leading-relaxed text-muted-foreground">
                    Add a fenced wod block in Plan It to inspect compiled statements here before starting.
                  </p>
                </div>
              </div>
            )
          ) : (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              {summaryStats && (
                <div className="grid shrink-0 grid-cols-3 gap-2 border-b border-border/45 px-4 py-2 text-xs">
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
                <div className="shrink-0 border-b border-border/45 px-4 py-1.5">
                  <TabsList
                    aria-label="Mobile data views"
                    className="grid w-full grid-cols-3 gap-1 rounded-lg border border-border/70 bg-muted/35 p-0.5"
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
                      className="divide-y divide-border/45"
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

                  <TabsPanel value="summary" className="space-y-3 px-4 py-3">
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

                  <TabsPanel value="wql" className="space-y-3 px-4 py-3">
                    <div className="space-y-2 border-b border-border/45 pb-2.5">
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

          <div className={footerChromeClass}>
            <div className="flex min-w-0 items-center gap-2">
              <button
                type="button"
                onClick={() => navigateToPhase('timer')}
                className="inline-flex min-h-8 shrink-0 items-center gap-1 font-medium text-muted-foreground cursor-pointer hover:text-foreground"
              >
                <ArrowLeft className="size-3.5" aria-hidden="true" />
                <span>Time It</span>
              </button>
              <span
                data-testid={TEST_IDS.LANDING_DATA_RECORD_COUNT}
                className="inline-flex items-center gap-1 font-mono text-[11px] text-muted-foreground tabular-nums"
              >
                <Table2 className="size-3" aria-hidden="true" />
                <span>{recordCount} {recordCount === 1 ? 'record' : 'records'}</span>
              </span>
            </div>
            {renderPrimaryCta('data')}
          </div>
        </section>
      </div>
    </div>
  );
}
