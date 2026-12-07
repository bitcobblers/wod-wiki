import type React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { EditorView } from '@codemirror/view';
import {
  ArrowLeft,
  ArrowUpRight,
  BarChart3,
  Code2,
  Moon,
  SkipForward,
  Sun,
  Timer,
} from 'lucide-react';
import { formatTimeMMSS, type ScriptRuntime } from '@bitcobblers/wod-wiki-engine';
import { ScriptRuntimeProvider } from '@bitcobblers/wod-wiki-engine/react';
import { Button, Switch, SwitchThumb } from '@bitcobblers/wod-wiki-ui/primitives';
import type { NoteEditorProps } from '@/components/organisms/editor/NoteEditor';
import { useTheme } from '@/contexts/ThemeProvider';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { ROUTE_PATTERNS } from '../lib/routes';
import { TEST_IDS } from '@/lib/testIds';
import { cn } from '@/lib/utils';
import {
  LANDING_EXAMPLES,
  WALKTHROUGH_STEPS,
  type LandingPhase,
  type WalkthroughProgressState,
} from './landing-proto/landingExamples';
import { useLandingRuntime } from './landing-proto/useLandingRuntime';
import { LandingMarkdownPane } from './landing-proto/LandingMarkdownPane';
import { LandingTimerPane } from './landing-proto/LandingTimerPane';
import { LandingDataPane } from './landing-proto/LandingDataPane';
import { LandingWalkthroughBar } from './landing-proto/LandingWalkthroughBar';

export interface LandingPrototypePageProps {
  readonly editorSlot?: React.ComponentType<NoteEditorProps>;
}

interface PillMeta {
  readonly phase: LandingPhase;
  readonly label: string;
  readonly sublabel: string;
  readonly icon: React.ReactNode;
}

const PHASE_META: readonly PillMeta[] = [
  {
    phase: 'markdown',
    label: 'Plan It',
    sublabel: 'Markdown',
    icon: <Code2 className="size-4" aria-hidden="true" />,
  },
  {
    phase: 'timer',
    label: 'Time It',
    sublabel: 'Timer',
    icon: <Timer className="size-4" aria-hidden="true" />,
  },
  {
    phase: 'data',
    label: 'Drill Down',
    sublabel: 'Data',
    icon: <BarChart3 className="size-4" aria-hidden="true" />,
  },
];

function desktopClipPath(phase: LandingPhase, expanded: LandingPhase | null): string {
  if (expanded === null) {
    if (phase === 'markdown') return 'polygon(0% 0%, 36% 0%, 30% 100%, 0% 100%)';
    if (phase === 'timer') return 'polygon(36% 0%, 70% 0%, 64% 100%, 30% 100%)';
    return 'polygon(70% 0%, 100% 0%, 100% 100%, 64% 100%)';
  }
  if (expanded === phase) {
    return 'polygon(0% 0%, 100% 0%, 100% 100%, 0% 100%)';
  }
  if (phase === 'markdown') return 'polygon(0% 0%, 0% 0%, 0% 100%, 0% 100%)';
  if (phase === 'data') return 'polygon(100% 0%, 100% 0%, 100% 100%, 100% 100%)';
  return 'polygon(50% 0%, 50% 0%, 50% 100%, 50% 100%)';
}

export function LandingPrototypePage({ editorSlot }: LandingPrototypePageProps = {}) {
  const { theme, setTheme } = useTheme();
  const isDesktop = useMediaQuery('(min-width: 1024px)');
  const [activeExampleId, setActiveExampleId] = useState(LANDING_EXAMPLES[0]!.id);
  const [doc, setDoc] = useState(LANDING_EXAMPLES[0]!.doc);
  const [expandedPhase, setExpandedPhase] = useState<LandingPhase | null>(null);
  const [editorView, setEditorView] = useState<EditorView | null>(null);

  // Walkthrough & Auto-Demo progress state
  const [hasEditedDoc, setHasEditedDoc] = useState(false);
  const [hasStartedOrStepped, setHasStartedOrStepped] = useState(false);
  const [hasExpandedAny, setHasExpandedAny] = useState(false);
  const [hasExpandedData, setHasExpandedData] = useState(false);
  const [manualStepIndex, setManualStepIndex] = useState<number | null>(null);
  const [isAutoDemoPlaying, setIsAutoDemoPlaying] = useState(false);
  const [seamSignalActive, setSeamSignalActive] = useState(false);

  const autoDemoTimersRef = useRef<number[]>([]);

  const activeExample = useMemo(
    () => LANDING_EXAMPLES.find((ex) => ex.id === activeExampleId) ?? LANDING_EXAMPLES[0]!,
    [activeExampleId],
  );

  const isDarkMode = useMemo(() => {
    if (theme === 'dark') return true;
    if (theme === 'light') return false;
    return typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches;
  }, [theme]);

  const {
    runtime,
    status,
    elapsedTime,
    stepCount,
    activeDocLines,
    statementCount,
    parseError,
    liveOutputs,
    liveEvents,
    rowsRun,
    rowsQueryResult,
    telemetry,
    advancePulseCount,
    canStart,
    canNext,
    isCompleted,
    start,
    pause,
    next,
    reset,
  } = useLandingRuntime(doc, editorView);

  const cancelAutoDemo = useCallback(() => {
    for (const timer of autoDemoTimersRef.current) {
      window.clearTimeout(timer);
    }
    autoDemoTimersRef.current = [];
    setIsAutoDemoPlaying(false);
  }, []);

  useEffect(() => cancelAutoDemo, [cancelAutoDemo]);

  // Brief seam signal pulse whenever a step advances and emits a record.
  useEffect(() => {
    if (advancePulseCount === 0) return;
    setSeamSignalActive(true);
    const timer = window.setTimeout(() => setSeamSignalActive(false), 650);
    return () => window.clearTimeout(timer);
  }, [advancePulseCount]);

  // Track start/step completion for the guided walkthrough.
  useEffect(() => {
    if (status === 'running' || stepCount > 0 || liveEvents.length > 0) {
      setHasStartedOrStepped(true);
    }
  }, [status, stepCount, liveEvents.length]);

  // Escape closes an expanded phase back to the 3-panel triptych.
  useEffect(() => {
    if (expandedPhase === null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        cancelAutoDemo();
        setExpandedPhase(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [expandedPhase, cancelAutoDemo]);

  const expandPhase = useCallback(
    (phase: LandingPhase | null, fromUser = true) => {
      if (fromUser) cancelAutoDemo();
      setExpandedPhase(phase);
      if (phase !== null) {
        setHasExpandedAny(true);
        if (phase === 'data') {
          setHasExpandedData(true);
        }
      }
    },
    [cancelAutoDemo],
  );

  const togglePhase = useCallback(
    (phase: LandingPhase) => {
      cancelAutoDemo();
      setExpandedPhase((current) => {
        const nextPhase = current === phase ? null : phase;
        if (nextPhase !== null) {
          setHasExpandedAny(true);
          if (nextPhase === 'data') {
            setHasExpandedData(true);
          }
        }
        return nextPhase;
      });
    },
    [cancelAutoDemo],
  );

  const handleDocChange = useCallback(
    (nextDoc: string) => {
      cancelAutoDemo();
      setDoc(nextDoc);
      setHasEditedDoc(true);
    },
    [cancelAutoDemo],
  );

  const handleQuickTweak = useCallback(() => {
    cancelAutoDemo();
    setDoc((current) => {
      if (current.includes(activeExample.tweakFrom)) {
        return current.replace(activeExample.tweakFrom, activeExample.tweakTo);
      }
      if (current.includes(activeExample.tweakTo)) {
        return current.replace(activeExample.tweakTo, activeExample.tweakFrom);
      }
      return current;
    });
    setHasEditedDoc(true);
  }, [activeExample, cancelAutoDemo]);

  const canTweak =
    doc.includes(activeExample.tweakFrom) || doc.includes(activeExample.tweakTo);
  const activeTweakLabel = doc.includes(activeExample.tweakFrom)
    ? activeExample.tweakLabel
    : 'revert tweak';

  const handleSelectExample = useCallback(
    (exampleId: string) => {
      cancelAutoDemo();
      const target = LANDING_EXAMPLES.find((ex) => ex.id === exampleId);
      if (!target) return;
      setActiveExampleId(target.id);
      setDoc(target.doc);
      setHasEditedDoc(false);
      setHasStartedOrStepped(false);
      setManualStepIndex(null);
      reset();
    },
    [cancelAutoDemo, reset],
  );

  const handleUserStart = useCallback(() => {
    cancelAutoDemo();
    setHasStartedOrStepped(true);
    start();
  }, [cancelAutoDemo, start]);

  const handleUserPause = useCallback(() => {
    cancelAutoDemo();
    pause();
  }, [cancelAutoDemo, pause]);

  const handleUserNext = useCallback(() => {
    cancelAutoDemo();
    setHasStartedOrStepped(true);
    next();
  }, [cancelAutoDemo, next]);

  const handleUserReset = useCallback(() => {
    cancelAutoDemo();
    setHasStartedOrStepped(false);
    reset();
  }, [cancelAutoDemo, reset]);

  const progressState: WalkthroughProgressState = useMemo(
    () => ({
      hasEditedDoc,
      hasStartedOrStepped,
      recordCount: liveEvents.length,
      hasExpandedAny,
      hasExpandedData,
    }),
    [hasEditedDoc, hasStartedOrStepped, liveEvents.length, hasExpandedAny, hasExpandedData],
  );

  const firstIncompleteStep = useMemo(() => {
    const idx = WALKTHROUGH_STEPS.findIndex((step) => !step.isComplete(progressState));
    return idx === -1 ? WALKTHROUGH_STEPS.length - 1 : idx;
  }, [progressState]);

  const activeStepIndex = manualStepIndex ?? firstIncompleteStep;

  const handleStepAction = useCallback(
    (stepId: string) => {
      cancelAutoDemo();
      setManualStepIndex(null);
      if (stepId === 'plan') {
        handleQuickTweak();
        return;
      }
      if (stepId === 'start') {
        handleUserStart();
        return;
      }
      if (stepId === 'next') {
        if (status === 'idle') {
          handleUserStart();
        } else {
          handleUserNext();
        }
        return;
      }
      if (stepId === 'expand') {
        expandPhase('markdown', true);
        return;
      }
      if (stepId === 'drilldown') {
        if (liveEvents.length === 0) {
          if (status === 'idle') {
            start();
          }
          window.setTimeout(() => next(), 60);
        }
        expandPhase('data', true);
      }
    },
    [
      cancelAutoDemo,
      handleQuickTweak,
      handleUserStart,
      handleUserNext,
      status,
      expandPhase,
      liveEvents.length,
      start,
      next,
    ],
  );

  // Refs keep Auto-Demo closures fresh across delayed steps.
  const runtimeControlsRef = useRef({ start, next, reset, expandPhase });
  runtimeControlsRef.current = { start, next, reset, expandPhase };

  const startAutoDemo = useCallback(() => {
    if (isAutoDemoPlaying) {
      cancelAutoDemo();
      return;
    }

    cancelAutoDemo();
    setIsAutoDemoPlaying(true);
    setManualStepIndex(null);
    runtimeControlsRef.current.expandPhase(null, false);
    runtimeControlsRef.current.reset();

    const queue = (delayMs: number, fn: () => void) => {
      const id = window.setTimeout(fn, delayMs);
      autoDemoTimersRef.current.push(id);
    };

    queue(220, () => {
      setHasStartedOrStepped(true);
      runtimeControlsRef.current.start();
    });
    queue(1400, () => {
      runtimeControlsRef.current.next();
    });
    queue(2800, () => {
      runtimeControlsRef.current.next();
    });
    queue(4200, () => {
      runtimeControlsRef.current.next();
    });
    queue(5600, () => {
      runtimeControlsRef.current.expandPhase('data', false);
    });
    queue(8400, () => {
      runtimeControlsRef.current.expandPhase(null, false);
      setIsAutoDemoPlaying(false);
      autoDemoTimersRef.current = [];
    });
  }, [isAutoDemoPlaying, cancelAutoDemo]);

  const handleResetAll = useCallback(() => {
    cancelAutoDemo();
    setDoc(activeExample.doc);
    setHasEditedDoc(false);
    setHasStartedOrStepped(false);
    setHasExpandedAny(false);
    setHasExpandedData(false);
    setManualStepIndex(null);
    setExpandedPhase(null);
    reset();
  }, [cancelAutoDemo, activeExample.doc, reset]);

  const expandedTitle =
    expandedPhase === 'markdown'
      ? 'Plan It · Markdown'
      : expandedPhase === 'timer'
        ? 'Time It · Live Timer'
        : expandedPhase === 'data'
          ? 'Drill Down · Session Data'
          : '';

  const renderMarkdownPane = (expanded: boolean, mobile: boolean) => (
    <LandingMarkdownPane
      doc={doc}
      onDocChange={handleDocChange}
      activeDocLines={activeDocLines}
      statementCount={statementCount}
      parseError={parseError}
      isExpanded={expanded}
      isMobile={mobile}
      onExpand={() => expandPhase('markdown', true)}
      onViewCreated={setEditorView}
      theme={isDarkMode ? 'dark' : 'vs'}
      tweakLabel={activeTweakLabel}
      canTweak={canTweak}
      onQuickTweak={handleQuickTweak}
      editorSlot={editorSlot}
    />
  );

  const renderTimerPane = (expanded: boolean, mobile: boolean) => (
    <LandingTimerPane
      runtime={runtime}
      executionStatus={status}
      elapsedTime={elapsedTime}
      canStart={canStart}
      canNext={canNext}
      isCompleted={isCompleted}
      recordCount={liveEvents.length}
      isExpanded={expanded}
      isMobile={mobile}
      onExpand={() => expandPhase('timer', true)}
      onInspectData={() => expandPhase('data', true)}
      onStart={handleUserStart}
      onPause={handleUserPause}
      onNext={handleUserNext}
      onReset={handleUserReset}
    />
  );

  const renderDataPane = (expanded: boolean, mobile: boolean) => (
    <LandingDataPane
      liveOutputs={liveOutputs}
      liveEvents={liveEvents}
      rowsRun={rowsRun}
      rowsQueryResult={rowsQueryResult}
      telemetry={telemetry}
      elapsedTime={elapsedTime}
      executionStatus={status}
      canStart={canStart}
      canNext={canNext}
      advancePulseCount={advancePulseCount}
      isExpanded={expanded}
      isMobile={mobile}
      onExpand={() => expandPhase('data', true)}
      onStart={handleUserStart}
      onNext={handleUserNext}
    />
  );

  return (
    <div className="min-h-dvh bg-background text-foreground pb-24 lg:pb-8">
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-4 px-4 pt-4 sm:px-6 lg:px-8 lg:pt-5">
        {/* Compact Header */}
        <header className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              to={ROUTE_PATTERNS.home}
              className="inline-flex items-center gap-2 rounded-lg no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <img
                src={`${import.meta.env.BASE_URL}favicon.svg`}
                alt=""
                className="size-7 sm:size-8 shrink-0 rounded-lg"
              />
              <span className="text-lg sm:text-xl font-bold tracking-tight text-foreground">
                WOD<span className="font-mono font-medium text-primary">.wiki</span>
              </span>
            </Link>
            <p className="hidden md:block truncate border-l border-border pl-3 text-sm text-muted-foreground">
              Write workouts as Markdown. Run them on a clock. Analyze what actually happened.
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <div className="flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1">
              <Sun className="size-3.5 text-muted-foreground" aria-hidden="true" />
              <Switch
                checked={isDarkMode}
                onCheckedChange={(checked) => setTheme(checked ? 'dark' : 'light')}
                aria-label="Toggle dark mode"
              >
                <SwitchThumb />
              </Switch>
              <Moon className="size-3.5 text-muted-foreground" aria-hidden="true" />
            </div>

            <Link
              to={ROUTE_PATTERNS.journal}
              className="inline-flex min-h-9 sm:min-h-10 items-center gap-1 rounded-full border border-border bg-card px-3 sm:px-3.5 py-1 text-xs font-semibold text-foreground no-underline transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <span>Open App</span>
              <ArrowUpRight className="size-3.5 text-primary" aria-hidden="true" />
            </Link>
          </div>
        </header>

        <p className="text-xs text-muted-foreground md:hidden leading-snug">
          Write workouts as Markdown. Run them on a clock. Analyze what actually happened.
        </p>

        {/* Shared Runtime Stage */}
        <ScriptRuntimeProvider runtime={runtime as ScriptRuntime | null}>
          {isDesktop ? (
            <div
              data-testid={TEST_IDS.LANDING_DESKTOP_STAGE}
              className={cn(
                'relative w-full overflow-hidden rounded-2xl border border-border bg-card transition-[height] duration-300 motion-reduce:transition-none',
                expandedPhase !== null
                  ? 'h-[min(66vh,640px)] min-h-[520px]'
                  : 'h-[min(58vh,520px)] min-h-[430px]',
              )}
            >
              {expandedPhase !== null && (
                <div className="relative z-30 flex items-center justify-between gap-3 border-b border-border bg-muted/40 px-4 py-2">
                  <div className="flex items-center gap-2.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => expandPhase(null, true)}
                      data-testid={TEST_IDS.LANDING_COLLAPSE_STAGE}
                      className="min-h-9 gap-1.5 rounded-full"
                    >
                      <ArrowLeft className="size-3.5" aria-hidden="true" />
                      <span>All 3 Phases</span>
                    </Button>
                    <span className="text-xs font-semibold text-foreground">{expandedTitle}</span>
                  </div>

                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-mono text-muted-foreground tabular-nums">
                      {formatTimeMMSS(status === 'idle' ? 0 : elapsedTime)}
                    </span>
                    {expandedPhase !== 'timer' && canNext && status !== 'idle' && (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={handleUserNext}
                        className="min-h-8 gap-1 rounded-full px-3 text-xs"
                      >
                        <span>Next</span>
                        <SkipForward className="size-3" aria-hidden="true" />
                      </Button>
                    )}
                    <span className="rounded-full border border-border bg-card px-2.5 py-0.5 font-mono text-[11px] text-foreground tabular-nums">
                      {liveEvents.length} {liveEvents.length === 1 ? 'record' : 'records'}
                    </span>
                  </div>
                </div>
              )}

              <div
                className={cn(
                  'relative w-full',
                  expandedPhase !== null ? 'h-[calc(100%-49px)]' : 'h-full',
                )}
              >
                {/* Slice 1: Markdown */}
                <section
                  aria-label="Markdown phase"
                  inert={expandedPhase !== null && expandedPhase !== 'markdown'}
                  aria-hidden={expandedPhase !== null && expandedPhase !== 'markdown'}
                  style={{ clipPath: desktopClipPath('markdown', expandedPhase) }}
                  className={cn(
                    'absolute inset-0 bg-card transition-[clip-path,opacity] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none',
                    expandedPhase === 'markdown'
                      ? 'z-20 opacity-100'
                      : expandedPhase === null
                        ? 'z-10 opacity-100 hover:bg-muted/25'
                        : 'z-0 pointer-events-none opacity-0',
                  )}
                >
                  <div className="absolute inset-0 h-full w-full">
                    {renderMarkdownPane(expandedPhase === 'markdown', false)}
                  </div>
                </section>

                {/* Slice 2: Timer */}
                <section
                  aria-label="Timer phase"
                  inert={expandedPhase !== null && expandedPhase !== 'timer'}
                  aria-hidden={expandedPhase !== null && expandedPhase !== 'timer'}
                  style={{ clipPath: desktopClipPath('timer', expandedPhase) }}
                  className={cn(
                    'absolute inset-0 bg-muted/35 transition-[clip-path,opacity] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none',
                    expandedPhase === 'timer'
                      ? 'z-20 bg-card opacity-100'
                      : expandedPhase === null
                        ? 'z-10 opacity-100 hover:bg-muted/50'
                        : 'z-0 pointer-events-none opacity-0',
                  )}
                >
                  <div className="absolute inset-0 h-full w-full">
                    {renderTimerPane(expandedPhase === 'timer', false)}
                  </div>
                </section>

                {/* Slice 3: Data */}
                <section
                  aria-label="Data phase"
                  inert={expandedPhase !== null && expandedPhase !== 'data'}
                  aria-hidden={expandedPhase !== null && expandedPhase !== 'data'}
                  style={{ clipPath: desktopClipPath('data', expandedPhase) }}
                  className={cn(
                    'absolute inset-0 bg-card transition-[clip-path,opacity] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none',
                    expandedPhase === 'data'
                      ? 'z-20 opacity-100'
                      : expandedPhase === null
                        ? 'z-10 opacity-100 hover:bg-muted/25'
                        : 'z-0 pointer-events-none opacity-0',
                  )}
                >
                  <div className="absolute inset-0 h-full w-full">
                    {renderDataPane(expandedPhase === 'data', false)}
                  </div>
                </section>

                {/* Crisp SVG diagonal seam hairlines matching the sketch */}
                {expandedPhase === null && (
                  <svg
                    viewBox="0 0 100 100"
                    preserveAspectRatio="none"
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 z-20 h-full w-full"
                  >
                    <line
                      x1="36"
                      y1="0"
                      x2="30"
                      y2="100"
                      vectorEffect="non-scaling-stroke"
                      strokeWidth={seamSignalActive ? 2.5 : 1.5}
                      stroke={seamSignalActive ? 'hsl(var(--primary))' : 'hsl(var(--border))'}
                      className="transition-colors duration-300 motion-reduce:transition-none"
                    />
                    <line
                      x1="70"
                      y1="0"
                      x2="64"
                      y2="100"
                      vectorEffect="non-scaling-stroke"
                      strokeWidth={seamSignalActive ? 2.5 : 1.5}
                      stroke={seamSignalActive ? 'hsl(var(--primary))' : 'hsl(var(--border))'}
                      className="transition-colors duration-300 motion-reduce:transition-none"
                    />
                  </svg>
                )}
              </div>
            </div>
          ) : (
            /* Mobile Stacked Unified 3-Phase Stage */
            <div
              data-testid={TEST_IDS.LANDING_MOBILE_STAGE}
              className="overflow-hidden rounded-2xl border border-border bg-card"
            >
              {expandedPhase !== null ? (
                <div className="flex min-h-[460px] flex-col">
                  <div className="flex items-center justify-between gap-2 border-b border-border bg-muted/40 px-3.5 py-2.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => expandPhase(null, true)}
                      data-testid={TEST_IDS.LANDING_COLLAPSE_STAGE_MOBILE}
                      className="min-h-10 gap-1.5 rounded-full px-3"
                    >
                      <ArrowLeft className="size-3.5" aria-hidden="true" />
                      <span>All 3</span>
                    </Button>
                    <span className="truncate text-xs font-semibold text-foreground">
                      {expandedTitle}
                    </span>
                    <span className="shrink-0 font-mono text-xs text-muted-foreground tabular-nums">
                      {liveEvents.length} rec
                    </span>
                  </div>
                  <div className="min-h-[410px] flex-1">
                    {expandedPhase === 'markdown' && renderMarkdownPane(true, true)}
                    {expandedPhase === 'timer' && renderTimerPane(true, true)}
                    {expandedPhase === 'data' && renderDataPane(true, true)}
                  </div>
                </div>
              ) : (
                <div className="flex flex-col">
                  <div className="min-h-[155px] bg-card">
                    {renderMarkdownPane(false, true)}
                  </div>

                  {/* Subtle diagonal seam divider matching the slanted triptych grammar */}
                  <div className="relative h-2.5 w-full bg-muted/35" aria-hidden="true">
                    <svg
                      viewBox="0 0 100 10"
                      preserveAspectRatio="none"
                      className="block h-full w-full"
                    >
                      <polygon points="0,0 100,0 100,2 0,10" fill="hsl(var(--card))" />
                      <line
                        x1="0"
                        y1="10"
                        x2="100"
                        y2="2"
                        vectorEffect="non-scaling-stroke"
                        strokeWidth={1.25}
                        stroke={seamSignalActive ? 'hsl(var(--primary))' : 'hsl(var(--border))'}
                      />
                    </svg>
                  </div>

                  <div className="min-h-[168px] bg-muted/35">
                    {renderTimerPane(false, true)}
                  </div>

                  <div className="relative h-2.5 w-full bg-muted/35" aria-hidden="true">
                    <svg
                      viewBox="0 0 100 10"
                      preserveAspectRatio="none"
                      className="block h-full w-full"
                    >
                      <polygon points="0,8 100,0 100,10 0,10" fill="hsl(var(--card))" />
                      <line
                        x1="0"
                        y1="8"
                        x2="100"
                        y2="0"
                        vectorEffect="non-scaling-stroke"
                        strokeWidth={1.25}
                        stroke={seamSignalActive ? 'hsl(var(--primary))' : 'hsl(var(--border))'}
                      />
                    </svg>
                  </div>

                  <div className="min-h-[175px] bg-card">
                    {renderDataPane(false, true)}
                  </div>
                </div>
              )}
            </div>
          )}
        </ScriptRuntimeProvider>

        {/* Horizontal base line + 3 aligned pill buttons under the stage (desktop) */}
        <div className="hidden lg:block border-t border-border pt-3.5">
          <div className="grid grid-cols-3 gap-4 px-2">
            {PHASE_META.map((item) => {
              const isSelected = expandedPhase === item.phase;
              return (
                <div key={item.phase} className="flex justify-center">
                  <button
                    type="button"
                    onClick={() => togglePhase(item.phase)}
                    aria-pressed={isSelected}
                    data-testid={`landing-pill-${item.phase}`}
                    className={cn(
                      'inline-flex min-h-11 items-center justify-center gap-2 rounded-full border px-6 py-2 text-sm font-semibold transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                      isSelected
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-field-border bg-card text-foreground hover:bg-muted',
                    )}
                  >
                    {item.icon}
                    <span>{item.label}</span>
                    {item.phase === 'data' && liveEvents.length > 0 && (
                      <span
                        className={cn(
                          'rounded-full px-2 py-0.5 font-mono text-[11px] tabular-nums',
                          isSelected
                            ? 'bg-primary-foreground/20 text-primary-foreground'
                            : 'bg-primary/12 text-primary',
                        )}
                      >
                        {liveEvents.length}
                      </span>
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        {/* Guided walkthrough & starter examples */}
        <LandingWalkthroughBar
          activeExampleId={activeExampleId}
          onSelectExample={handleSelectExample}
          activeStepIndex={activeStepIndex}
          onSelectStep={(idx) => {
            cancelAutoDemo();
            setManualStepIndex(idx);
          }}
          progress={progressState}
          onStepAction={handleStepAction}
          isAutoDemoPlaying={isAutoDemoPlaying}
          onToggleAutoDemo={startAutoDemo}
          onResetAll={handleResetAll}
        />
      </div>

      {/* Mobile sticky thumb-zone 3-pill dock */}
      <nav
        aria-label="Phase expansion controls"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 px-2.5 py-2 backdrop-blur-sm lg:hidden"
      >
        <div className="mx-auto grid max-w-md grid-cols-3 gap-1.5">
          {PHASE_META.map((item) => {
            const isSelected = expandedPhase === item.phase;
            return (
              <button
                key={item.phase}
                type="button"
                onClick={() => togglePhase(item.phase)}
                aria-pressed={isSelected}
                data-testid={`landing-mobile-pill-${item.phase}`}
                className={cn(
                  'inline-flex min-h-11 items-center justify-center gap-1 rounded-full border px-2 py-2 text-[11px] font-semibold whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                  isSelected
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-field-border bg-card text-foreground hover:bg-muted',
                )}
              >
                {item.icon}
                <span>{item.label}</span>
                {item.phase === 'data' && liveEvents.length > 0 && (
                  <span
                    className={cn(
                      'rounded-full px-1.5 py-0.5 font-mono text-[10px] leading-none tabular-nums',
                      isSelected
                        ? 'bg-primary-foreground/20 text-primary-foreground'
                        : 'bg-primary/12 text-primary',
                    )}
                  >
                    {liveEvents.length}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}

export default LandingPrototypePage;
