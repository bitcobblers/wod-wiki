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
import { useSessionCastBridge } from '@/hooks/useSessionCastBridge';
import { useLiveClockAuthority } from '@/clock/useLiveClockAuthority';
import { getActiveCastTransport } from '@/hooks/useCastSignaling';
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

  // Optional live Chromecast mirroring for the Home showcase engine:
  // when the user is idle on `/`, the TV previews the Home demo block (with
  // `← Library` to jump straight to notebooks). Starting the demo timer from
  // either the TV (`select-block`) or the browser mirrors the live clock to TV.
  const isDemoCastingActive = status === 'running' || status === 'paused' || isCompleted;
  const demoCastTransport = useSessionCastBridge({
    runtime: isDemoCastingActive ? runtime : null,
    identity: { workoutTitle: activeExample.label, workoutFormat: '' },
    executionStatus: status,
    canNext,
  });

  useLiveClockAuthority({
    runtime,
    executionStatus: status === 'error' ? 'idle' : status,
    enabled: isDemoCastingActive && Boolean(demoCastTransport?.connected),
    actions: {
      start: handleUserStart,
      playback: () => {
        if (status === 'running') handleUserPause();
        else handleUserStart();
      },
      next: handleUserNext,
      stop: handleUserReset,
      discard: handleUserReset,
      dismiss: handleUserReset,
    },
  });

  const demoCastModeRef = useRef<'active' | 'idle' | null>(null);
  useEffect(() => {
    demoCastModeRef.current = null;
  }, [demoCastTransport]);
  useEffect(() => {
    if (!demoCastTransport?.connected) return;
    if (isDemoCastingActive) {
      if (demoCastModeRef.current !== 'active') {
        demoCastModeRef.current = 'active';
        try {
          demoCastTransport.send({ type: 'rpc-workbench-update', mode: 'active' });
        } catch {
          // Ignore transient disconnect
        }
      }
    } else if (demoCastModeRef.current === 'active') {
      demoCastModeRef.current = 'idle';
      try {
        demoCastTransport.send({ type: 'rpc-workbench-update', mode: 'idle' });
      } catch {
        // Ignore transient disconnect
      }
    }
  }, [isDemoCastingActive, demoCastTransport]);
  useEffect(() => () => {
    if (demoCastModeRef.current !== 'active') return;
    try {
      getActiveCastTransport()?.send({ type: 'rpc-workbench-update', mode: 'idle' });
    } catch {
      // Ignore transient disconnect
    }
  }, []);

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
      onStartWorkout={handleUserStart}
      castRuntimeActive={isDemoCastingActive}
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
    <div className="flex flex-col gap-3">
      <ScriptRuntimeProvider runtime={runtime as ScriptRuntime | null}>
        {isDesktop ? (
          <div
            data-testid={TEST_IDS.LANDING_DESKTOP_STAGE}
            className={cn(
              'relative flex w-full flex-col overflow-hidden rounded-2xl border border-border bg-card transition-[height] duration-300 motion-reduce:transition-none',
              expandedPhase !== null
                ? 'h-[min(72vh,660px)] min-h-[520px]'
                : 'h-[min(58vh,510px)] min-h-[420px]',
            )}
          >
            {/* Content starts at y=0 with zero top bar or side padding */}
            {expandedPhase === null ? (
              <div className="relative min-h-0 flex-1 w-full">
                <section
                  aria-label="Markdown phase"
                  style={{ clipPath: desktopClipPath('markdown') }}
                  className="absolute inset-0 z-10 bg-card transition-[clip-path,opacity] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-muted/25 motion-reduce:transition-none"
                >
                  <div className="absolute inset-0 h-full w-full">
                    {renderMarkdownPane(false)}
                  </div>
                </section>
                <section
                  aria-label="Timer phase"
                  style={{ clipPath: desktopClipPath('timer') }}
                  className="absolute inset-0 z-10 bg-muted/35 transition-[clip-path,opacity] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-muted/50 motion-reduce:transition-none"
                >
                  <div className="absolute inset-0 h-full w-full">
                    {renderTimerPane(false)}
                  </div>
                </section>
                <section
                  aria-label="Data phase"
                  style={{ clipPath: desktopClipPath('data') }}
                  className="absolute inset-0 z-10 bg-card transition-[clip-path,opacity] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-muted/25 motion-reduce:transition-none"
                >
                  <div className="absolute inset-0 h-full w-full">
                    {renderDataPane(false)}
                  </div>
                </section>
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
              <div
                data-testid={TEST_IDS.LANDING_DESKTOP_CAROUSEL}
                className="relative min-h-0 flex-1 w-full bg-card"
              >
                {expandedPhase === 'markdown' && renderMarkdownPane(true)}
                {expandedPhase === 'timer' && renderTimerPane(true)}
                {expandedPhase === 'data' && renderDataPane(true)}
              </div>
            )}

            {/* Single Integrated Slim Bottom Dock */}
            <div className="relative z-30 flex min-h-[38px] shrink-0 items-center justify-between gap-2 border-t border-border bg-muted/30 px-2.5 py-1">
              <div className="flex items-center gap-1.5">
                {expandedPhase !== null ? (
                  <button
                    type="button"
                    onClick={() => expandPhase(null, true)}
                    data-testid={TEST_IDS.LANDING_COLLAPSE_STAGE}
                    className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-card hover:text-foreground cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
                  >
                    <ArrowLeft className="size-3.5" aria-hidden="true" />
                    <span>All 3 Phases</span>
                  </button>
                ) : (
                  <span className="px-2 font-mono text-[11px] text-muted-foreground">
                    Click a phase to expand
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                {expandedPhase !== null && (
                  <button
                    type="button"
                    disabled={focusedIndex <= 0}
                    onClick={() => {
                      const prev = PHASE_ORDER[focusedIndex - 1];
                      if (prev) expandPhase(prev, true);
                    }}
                    data-testid={
                      focusedIndex > 0 ? TEST_IDS.LANDING_DESKTOP_CAROUSEL_PREV : undefined
                    }
                    aria-label="Previous phase"
                    className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-card hover:text-foreground disabled:opacity-30 disabled:pointer-events-none cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
                  >
                    <ChevronLeft className="size-3.5" aria-hidden="true" />
                  </button>
                )}

                <div
                  role="tablist"
                  aria-label="Workout phases"
                  className="inline-flex items-center gap-1"
                >
                  {PHASE_META.map((item) => {
                    const isSelected = expandedPhase === item.phase;
                    return (
                      <button
                        key={item.phase}
                        type="button"
                        role="tab"
                        aria-selected={isSelected}
                        onClick={() => togglePhase(item.phase)}
                        data-testid={`landing-pill-${item.phase}`}
                        className={cn(
                          'inline-flex items-center gap-1.5 border-b-2 px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring',
                          isSelected
                            ? 'border-primary text-primary'
                            : 'border-transparent text-muted-foreground hover:text-foreground',
                        )}
                      >
                        {item.icon}
                        <span>{item.label}</span>
                        {item.phase === 'data' && liveEvents.length > 0 && (
                          <span className="font-mono text-[10px] opacity-80 tabular-nums">
                            ({liveEvents.length})
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {expandedPhase !== null && (
                  <button
                    type="button"
                    disabled={focusedIndex >= PHASE_ORDER.length - 1}
                    onClick={() => {
                      const nextP = PHASE_ORDER[focusedIndex + 1];
                      if (nextP) expandPhase(nextP, true);
                    }}
                    data-testid={
                      focusedIndex < PHASE_ORDER.length - 1
                        ? TEST_IDS.LANDING_DESKTOP_CAROUSEL_NEXT
                        : undefined
                    }
                    aria-label="Next phase"
                    className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-card hover:text-foreground disabled:opacity-30 disabled:pointer-events-none cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
                  >
                    <ChevronRight className="size-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2 text-xs">
                <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {formatTimeMMSS(status === 'idle' ? 0 : elapsedTime)}
                </span>
                {expandedPhase !== null &&
                  expandedPhase !== 'timer' &&
                  canNext &&
                  status !== 'idle' && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={handleUserNext}
                      className="h-7 min-h-7 gap-1 rounded-md px-2 text-xs"
                    >
                      <span>Next</span>
                      <SkipForward className="size-3" aria-hidden="true" />
                    </Button>
                  )}
              </div>
            </div>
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
            castRuntimeActive={isDemoCastingActive}
          />
        )}
      </ScriptRuntimeProvider>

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
