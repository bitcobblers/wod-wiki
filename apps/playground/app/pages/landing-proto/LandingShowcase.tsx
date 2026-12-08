import type React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { EditorView } from '@codemirror/view';
import {
  ArrowLeft,
  BarChart3,
  ChevronLeft,
  ChevronRight,
  Code2,
  SkipForward,
  Timer,
} from 'lucide-react';
import { formatTimeMMSS, type ScriptRuntime } from '@bitcobblers/wod-wiki-engine';
import { ScriptRuntimeProvider } from '@bitcobblers/wod-wiki-engine/react';
import { Button } from '@bitcobblers/wod-wiki-ui/primitives';
import type { NoteEditorProps } from '@/components/organisms/editor/NoteEditor';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { TEST_IDS } from '@/lib/testIds';
import { cn } from '@/lib/utils';
import {
  LANDING_EXAMPLES,
  WALKTHROUGH_STEPS,
  type LandingPhase,
  type WalkthroughProgressState,
} from './landingExamples';
import { useLandingRuntime } from './useLandingRuntime';
import { LandingMarkdownPane } from './LandingMarkdownPane';
import { LandingTimerPane } from './LandingTimerPane';
import { LandingDataPane } from './LandingDataPane';
import { LandingMobileDeck } from './LandingMobileDeck';
import { LandingWalkthroughBar } from './LandingWalkthroughBar';

export interface LandingShowcaseProps {
  readonly theme: 'dark' | 'vs';
  readonly showWalkthrough?: boolean;
  readonly editorSlot?: React.ComponentType<NoteEditorProps>;
  readonly mobileBleedClassName?: string;
}

interface PillMeta {
  readonly phase: LandingPhase;
  readonly label: string;
  readonly sublabel: string;
  readonly expandedTitle: string;
  readonly icon: React.ReactNode;
}

const PHASE_ORDER: readonly LandingPhase[] = ['markdown', 'timer', 'data'];

const PHASE_META: readonly PillMeta[] = [
  {
    phase: 'markdown',
    label: 'Plan It',
    sublabel: 'Markdown',
    expandedTitle: 'Plan It · Markdown',
    icon: <Code2 className="size-4" aria-hidden="true" />,
  },
  {
    phase: 'timer',
    label: 'Time It',
    sublabel: 'Timer',
    expandedTitle: 'Time It · Live Timer',
    icon: <Timer className="size-4" aria-hidden="true" />,
  },
  {
    phase: 'data',
    label: 'Drill Down',
    sublabel: 'Data',
    expandedTitle: 'Drill Down · Session Data',
    icon: <BarChart3 className="size-4" aria-hidden="true" />,
  },
];

const NOOP_VIEW_CREATED = () => {};

function desktopClipPath(phase: LandingPhase): string {
  if (phase === 'markdown') return 'polygon(0% 0%, 36% 0%, 30% 100%, 0% 100%)';
  if (phase === 'timer') return 'polygon(36% 0%, 70% 0%, 64% 100%, 30% 100%)';
  return 'polygon(70% 0%, 100% 0%, 100% 100%, 64% 100%)';
}

function desktopCarouselTransform(phase: LandingPhase): string {
  if (phase === 'markdown') return 'translateX(16px)';
  if (phase === 'timer') return 'translateX(calc(-73% - 16px))';
  return 'translateX(calc(-146% - 48px))';
}

export function LandingShowcase({
  theme,
  showWalkthrough = false,
  editorSlot,
  mobileBleedClassName,
}: LandingShowcaseProps) {
  const isDesktop = useMediaQuery('(min-width: 1024px)');
  const [activeExampleId, setActiveExampleId] = useState(LANDING_EXAMPLES[0]!.id);
  const [doc, setDoc] = useState(LANDING_EXAMPLES[0]!.doc);
  const [expandedPhase, setExpandedPhase] = useState<LandingPhase | null>(null);
  const [mobileActivePhase, setMobileActivePhase] = useState<LandingPhase>('markdown');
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

  // Escape collapses desktop focus back to overview; ArrowLeft/ArrowRight glides between phases.
  useEffect(() => {
    if (!isDesktop || expandedPhase === null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        cancelAutoDemo();
        setExpandedPhase(null);
        return;
      }
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable ||
          target.closest('[contenteditable="true"]'))
      ) {
        return;
      }
      const currentIdx = PHASE_ORDER.indexOf(expandedPhase);
      const nextIdx =
        event.key === 'ArrowLeft' ? currentIdx - 1 : currentIdx + 1;
      const nextPhase = PHASE_ORDER[nextIdx];
      if (nextPhase) {
        event.preventDefault();
        expandPhase(nextPhase, true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isDesktop, expandedPhase, cancelAutoDemo, expandPhase]);

  const selectMobilePhase = useCallback(
    (phase: LandingPhase, fromUser = true) => {
      if (fromUser) cancelAutoDemo();
      setMobileActivePhase(phase);
      if (fromUser || phase !== 'markdown') {
        setHasExpandedAny(true);
      }
      if (phase === 'data') {
        setHasExpandedData(true);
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
      const navigateMobile = !isDesktop;
      if (stepId === 'plan') {
        if (navigateMobile) {
          setMobileActivePhase('markdown');
        }
        handleQuickTweak();
        return;
      }
      if (stepId === 'start') {
        if (navigateMobile) {
          selectMobilePhase('timer', true);
        }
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
        if (navigateMobile) {
          selectMobilePhase('timer', true);
        } else {
          expandPhase('markdown', true);
        }
        return;
      }
      if (stepId === 'drilldown') {
        if (liveEvents.length === 0) {
          if (status === 'idle') {
            start();
          }
          window.setTimeout(() => next(), 60);
        }
        if (navigateMobile) {
          selectMobilePhase('data', true);
        } else {
          expandPhase('data', true);
        }
      }
    },
    [
      cancelAutoDemo,
      isDesktop,
      handleQuickTweak,
      selectMobilePhase,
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
  const runtimeControlsRef = useRef({
    start,
    next,
    reset,
    expandPhase,
    selectMobilePhase,
    isDesktop,
  });
  runtimeControlsRef.current = {
    start,
    next,
    reset,
    expandPhase,
    selectMobilePhase,
    isDesktop,
  };

  const startAutoDemo = useCallback(() => {
    if (isAutoDemoPlaying) {
      cancelAutoDemo();
      return;
    }

    cancelAutoDemo();
    setIsAutoDemoPlaying(true);
    setManualStepIndex(null);
    runtimeControlsRef.current.reset();

    const queue = (delayMs: number, fn: () => void) => {
      const id = window.setTimeout(fn, delayMs);
      autoDemoTimersRef.current.push(id);
    };

    if (!runtimeControlsRef.current.isDesktop) {
      setMobileActivePhase('markdown');

      queue(220, () => {
        setHasStartedOrStepped(true);
        runtimeControlsRef.current.start();
      });
      queue(1500, () => {
        runtimeControlsRef.current.selectMobilePhase('timer', false);
        runtimeControlsRef.current.next();
      });
      queue(2800, () => {
        runtimeControlsRef.current.next();
      });
      queue(4200, () => {
        runtimeControlsRef.current.selectMobilePhase('data', false);
        runtimeControlsRef.current.next();
      });
      queue(6800, () => {
        setIsAutoDemoPlaying(false);
        autoDemoTimersRef.current = [];
      });
      return;
    }

    runtimeControlsRef.current.expandPhase(null, false);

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
    setMobileActivePhase('markdown');
    reset();
  }, [cancelAutoDemo, activeExample.doc, reset]);

  const focusedIndex = expandedPhase !== null ? PHASE_ORDER.indexOf(expandedPhase) : -1;
  const focusedMeta = focusedIndex >= 0 ? PHASE_META[focusedIndex]! : null;

  const renderMarkdownPane = (expanded: boolean, suppressExpandedTestId = false) => (
    <LandingMarkdownPane
      doc={doc}
      onDocChange={handleDocChange}
      activeDocLines={activeDocLines}
      statementCount={statementCount}
      parseError={parseError}
      isExpanded={expanded}
      isMobile={false}
      onExpand={() => expandPhase('markdown', true)}
      onViewCreated={suppressExpandedTestId ? NOOP_VIEW_CREATED : setEditorView}
      theme={theme}
      tweakLabel={activeTweakLabel}
      canTweak={canTweak}
      onQuickTweak={handleQuickTweak}
      editorSlot={editorSlot}
      suppressExpandedTestId={suppressExpandedTestId}
    />
  );

  const renderTimerPane = (expanded: boolean, suppressExpandedTestId = false) => (
    <LandingTimerPane
      runtime={runtime}
      executionStatus={status}
      elapsedTime={elapsedTime}
      canStart={canStart}
      canNext={canNext}
      isCompleted={isCompleted}
      recordCount={liveEvents.length}
      isExpanded={expanded}
      isMobile={false}
      onExpand={() => expandPhase('timer', true)}
      onInspectData={() => expandPhase('data', true)}
      onStart={handleUserStart}
      onPause={handleUserPause}
      onNext={handleUserNext}
      onReset={handleUserReset}
      suppressExpandedTestId={suppressExpandedTestId}
    />
  );

  const renderDataPane = (expanded: boolean, suppressExpandedTestId = false) => (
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
      isMobile={false}
      onExpand={() => expandPhase('data', true)}
      onStart={handleUserStart}
      onNext={handleUserNext}
      suppressExpandedTestId={suppressExpandedTestId}
    />
  );

  return (
    <div className="flex flex-col gap-4">
      <ScriptRuntimeProvider runtime={runtime as ScriptRuntime | null}>
        {isDesktop ? (
          <div
            data-testid={TEST_IDS.LANDING_DESKTOP_STAGE}
            className={cn(
              'relative w-full overflow-hidden rounded-2xl border border-border bg-card transition-[height] duration-300 motion-reduce:transition-none',
              expandedPhase !== null
                ? 'h-[min(64vh,580px)] min-h-[480px]'
                : 'h-[min(56vh,490px)] min-h-[410px]',
            )}
          >
            {expandedPhase === null ? (
              <div className="relative h-full w-full">
                {/* Slice 1: Markdown */}
                <section
                  aria-label="Markdown phase"
                  style={{ clipPath: desktopClipPath('markdown') }}
                  className="absolute inset-0 z-10 bg-card transition-[clip-path,opacity] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-muted/25 motion-reduce:transition-none"
                >
                  <div className="absolute inset-0 h-full w-full">
                    {renderMarkdownPane(false)}
                  </div>
                </section>

                {/* Slice 2: Timer */}
                <section
                  aria-label="Timer phase"
                  style={{ clipPath: desktopClipPath('timer') }}
                  className="absolute inset-0 z-10 bg-muted/35 transition-[clip-path,opacity] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-muted/50 motion-reduce:transition-none"
                >
                  <div className="absolute inset-0 h-full w-full">
                    {renderTimerPane(false)}
                  </div>
                </section>

                {/* Slice 3: Data */}
                <section
                  aria-label="Data phase"
                  style={{ clipPath: desktopClipPath('data') }}
                  className="absolute inset-0 z-10 bg-card transition-[clip-path,opacity] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-muted/25 motion-reduce:transition-none"
                >
                  <div className="absolute inset-0 h-full w-full">
                    {renderDataPane(false)}
                  </div>
                </section>

                {/* Crisp SVG diagonal seam hairlines */}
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
              </div>
            ) : (
              <>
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
                    <span className="font-mono text-xs text-muted-foreground tabular-nums">
                      {focusedIndex + 1}/3
                    </span>
                    <span className="text-xs font-semibold text-foreground">
                      {focusedMeta?.expandedTitle}
                    </span>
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

                {/* Focused Desktop Peeking Carousel */}
                <div
                  data-testid={TEST_IDS.LANDING_DESKTOP_CAROUSEL}
                  className="relative h-[calc(100%-49px)] w-full overflow-clip bg-muted/20 py-3"
                >
                  <div
                    style={{ transform: desktopCarouselTransform(expandedPhase) }}
                    className="flex h-full gap-4 transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
                  >
                    {PHASE_META.map((meta, slideIndex) => {
                      const isActive = slideIndex === focusedIndex;
                      const isAdjacentPrev = slideIndex === focusedIndex - 1;
                      const isAdjacentNext = slideIndex === focusedIndex + 1;
                      const suppress = !isActive;

                      return (
                        <section
                          key={meta.phase}
                          aria-label={meta.expandedTitle}
                          className={cn(
                            'relative h-full w-[82%] shrink-0 overflow-hidden rounded-xl border bg-card transition-[opacity,border-color] duration-300 motion-reduce:transition-none',
                            isActive
                              ? 'border-primary/45 opacity-100 shadow-sm'
                              : 'border-border opacity-80 hover:opacity-95',
                          )}
                        >
                          <div
                            inert={suppress || undefined}
                            aria-hidden={suppress || undefined}
                            className="h-full w-full"
                          >
                            {meta.phase === 'markdown' && renderMarkdownPane(true, suppress)}
                            {meta.phase === 'timer' && renderTimerPane(true, suppress)}
                            {meta.phase === 'data' && renderDataPane(true, suppress)}
                          </div>

                          {(isAdjacentPrev || isAdjacentNext) && (
                            <button
                              type="button"
                              onClick={() => expandPhase(meta.phase, true)}
                              data-testid={
                                isAdjacentPrev
                                  ? TEST_IDS.LANDING_DESKTOP_CAROUSEL_PREV
                                  : TEST_IDS.LANDING_DESKTOP_CAROUSEL_NEXT
                              }
                              aria-label={
                                isAdjacentPrev
                                  ? `Open previous phase: ${meta.label}`
                                  : `Open next phase: ${meta.label}`
                              }
                              className={cn(
                                'group/peek absolute inset-y-0 z-20 flex w-20 cursor-pointer items-center bg-card/45 backdrop-blur-[1px] transition-colors hover:bg-card/20 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring',
                                isAdjacentPrev ? 'right-0 justify-end pr-2' : 'left-0 justify-start pl-2',
                              )}
                            >
                              <span className="inline-flex flex-col items-center gap-1 rounded-xl border border-border bg-card/95 px-2 py-2.5 text-center shadow-sm transition-colors group-hover/peek:border-primary group-hover/peek:bg-card">
                                {isAdjacentPrev ? (
                                  <ChevronLeft
                                    className="size-4 text-primary"
                                    aria-hidden="true"
                                  />
                                ) : (
                                  <ChevronRight
                                    className="size-4 text-primary"
                                    aria-hidden="true"
                                  />
                                )}
                                <span className="text-[11px] font-semibold leading-tight text-foreground">
                                  {meta.label}
                                </span>
                              </span>
                            </button>
                          )}
                        </section>
                      );
                    })}
                  </div>
                </div>
              </>
            )}
          </div>
        ) : (
          <LandingMobileDeck
            activePhase={mobileActivePhase}
            onSelectPhase={selectMobilePhase}
            onUserInteract={cancelAutoDemo}
            activeExampleLabel={activeExample.label}
            doc={doc}
            onDocChange={handleDocChange}
            activeDocLines={activeDocLines}
            statementCount={statementCount}
            parseError={parseError}
            onViewCreated={setEditorView}
            theme={theme}
            tweakLabel={activeTweakLabel}
            canTweak={canTweak}
            onQuickTweak={handleQuickTweak}
            editorSlot={editorSlot}
            runtime={runtime}
            executionStatus={status}
            elapsedTime={elapsedTime}
            canStart={canStart}
            canNext={canNext}
            isCompleted={isCompleted}
            onStart={handleUserStart}
            onPause={handleUserPause}
            onNext={handleUserNext}
            onReset={handleUserReset}
            liveOutputs={liveOutputs}
            liveEvents={liveEvents}
            rowsRun={rowsRun}
            rowsQueryResult={rowsQueryResult}
            advancePulseCount={advancePulseCount}
            seamSignalActive={seamSignalActive}
            bleedClassName={mobileBleedClassName}
          />
        )}
      </ScriptRuntimeProvider>

      {/* Horizontal base line + 3 aligned pill buttons under the stage (desktop only) */}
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

      {showWalkthrough && (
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
      )}
    </div>
  );
}
