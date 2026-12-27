import type React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { EditorView } from '@codemirror/view';
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  BarChart3,
  ChevronLeft,
  ChevronRight,
  Code2,
  Dices,
  Pause,
  Play,
  RotateCcw,
  SkipForward,
  Sparkles,
  Timer,
  Undo2,
} from 'lucide-react';
import { type ScriptRuntime } from '@bitcobblers/wod-wiki-engine';
import { ScriptRuntimeProvider } from '@bitcobblers/wod-wiki-engine/react';
import type { RowsRun } from '@bitcobblers/wod-wiki-wql';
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
  readonly onRunCompleted?: (run: RowsRun) => void;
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
const WOD_FENCE_RE = /```(?:wod|time|whiteboard)[ \t]*\r?\n([\s\S]*?)```/gi;
const FALLBACK_RANDOM_BLOCKS: readonly string[] = [
  '# Helen Sprint\n\n```wod\n3 rounds\n  400m Run\n  21 Kettlebell Swings 24kg\n  12 Pull-ups\n```',
  '# Tabata Row & Push-ups\n\n```wod\n8 rounds\n  0:20 12 cal Row\n  0:10 Rest\n```',
  '# Grace Benchmark\n\n```wod\n1 round\n  30 Clean & Jerks 135lb\n```',
];

export function desktopClipPath(phase: LandingPhase): string {
  if (phase === 'markdown') return 'polygon(0% 0%, 34% 0%, 32% 100%, 0% 100%)';
  if (phase === 'timer') return 'polygon(34% 0%, 68% 0%, 66% 100%, 32% 100%)';
  return 'polygon(68% 0%, 100% 0%, 100% 100%, 66% 100%)';
}

export function LandingShowcase({
  theme,
  showWalkthrough = false,
  editorSlot,
  mobileBleedClassName,
  onRunCompleted,
}: LandingShowcaseProps) {
  const isDesktop = useMediaQuery('(min-width: 1024px)');
  const [activeExampleId, setActiveExampleId] = useState(LANDING_EXAMPLES[0]!.id);
  const [doc, setDoc] = useState(LANDING_EXAMPLES[0]!.doc);
  const [tweakStage, setTweakStage] = useState<0 | 1 | 2>(0);
  const [isLoadingRandom, setIsLoadingRandom] = useState(false);
  const [expandedPhase, setExpandedPhase] = useState<LandingPhase | null>(null);
  const lastRandomDocRef = useRef<string | null>(null);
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
    compiledStatements,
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

  // Emit completed runs once per runtime instance for downstream on-the-fly dashboards.
  // hasStartedOrStepped is defense-in-depth against WW-316: a runtime that was
  // disposed idle (doc edit debounce) must never emit a phantom completed run.
  const emittedCompletedRuntimeRef = useRef<unknown>(null);
  useEffect(() => {
    if (!isCompleted || !rowsRun || !runtime || !hasStartedOrStepped) return;
    if (emittedCompletedRuntimeRef.current === runtime) return;
    emittedCompletedRuntimeRef.current = runtime;
    onRunCompleted?.(rowsRun);
  }, [isCompleted, rowsRun, runtime, hasStartedOrStepped, onRunCompleted]);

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

  const handleRandomNotebookBlock = useCallback(async () => {
    cancelAutoDemo();
    setIsLoadingRandom(true);
    try {
      const candidates: string[] = [];
      try {
        const { storageService, whenStorageReady } = await import('@/hooks/useBrowserServices');
        await whenStorageReady();
        const notes = await storageService.getAllNotes();
        for (const note of notes) {
          if (!note.rawContent) continue;
          WOD_FENCE_RE.lastIndex = 0;
          let match: RegExpExecArray | null;
          while ((match = WOD_FENCE_RE.exec(note.rawContent)) !== null) {
            const body = match[1]?.trim();
            if (!body || body.length < 6) continue;
            const heading = note.title?.trim() || 'Notebook Workout';
            candidates.push(`# ${heading}\n\n\`\`\`wod\n${body}\n\`\`\``);
          }
        }
      } catch {
        // Fall back to curated blocks if browser storage is unavailable
      }

      const pool =
        candidates.length > 0
          ? candidates
          : [...LANDING_EXAMPLES.map((ex) => ex.doc), ...FALLBACK_RANDOM_BLOCKS];
      const filtered = pool.filter((item) => item !== doc && item !== lastRandomDocRef.current);
      const pickPool = filtered.length > 0 ? filtered : pool;
      const picked = pickPool[Math.floor(Math.random() * pickPool.length)];
      if (picked) {
        lastRandomDocRef.current = picked;
        setDoc(picked);
        setTweakStage(2);
        setHasEditedDoc(true);
        reset();
      }
    } finally {
      setIsLoadingRandom(false);
    }
  }, [cancelAutoDemo, doc, reset]);

  const handleQuickTweak = useCallback(() => {
    cancelAutoDemo();
    if (tweakStage === 0) {
      setDoc((current) =>
        current.includes(activeExample.tweakFrom)
          ? current.replace(activeExample.tweakFrom, activeExample.tweakTo)
          : current,
      );
      setTweakStage(1);
      setHasEditedDoc(true);
      return;
    }
    if (tweakStage === 1) {
      setDoc((current) =>
        current.includes(activeExample.secondTweakFrom)
          ? current.replace(activeExample.secondTweakFrom, activeExample.secondTweakTo)
          : current,
      );
      setTweakStage(2);
      setHasEditedDoc(true);
      return;
    }
    void handleRandomNotebookBlock();
  }, [activeExample, cancelAutoDemo, handleRandomNotebookBlock, tweakStage]);

  const handleRevertDoc = useCallback(() => {
    cancelAutoDemo();
    setDoc(activeExample.doc);
    setTweakStage(0);
    setHasEditedDoc(false);
    lastRandomDocRef.current = null;
    reset();
  }, [activeExample.doc, cancelAutoDemo, reset]);

  const canRevert = tweakStage > 0 || doc !== activeExample.doc;
  const isRandomMode = tweakStage >= 2;
  const canTweak =
    tweakStage === 0
      ? doc.includes(activeExample.tweakFrom)
      : tweakStage === 1
        ? doc.includes(activeExample.secondTweakFrom)
        : true;
  const activeTweakLabel =
    tweakStage === 0
      ? activeExample.tweakLabel
      : tweakStage === 1
        ? activeExample.secondTweakLabel
        : 'Random';

  const handleSelectExample = useCallback(
    (exampleId: string) => {
      cancelAutoDemo();
      const target = LANDING_EXAMPLES.find((ex) => ex.id === exampleId);
      if (!target) return;
      setActiveExampleId(target.id);
      setDoc(target.doc);
      setTweakStage(0);
      lastRandomDocRef.current = null;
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
    setTweakStage(0);
    lastRandomDocRef.current = null;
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
      tweakStage={tweakStage}
      canTweak={canTweak}
      isRandomMode={isRandomMode}
      canRevert={canRevert}
      isLoadingRandom={isLoadingRandom}
      onQuickTweak={handleQuickTweak}
      onRevertDoc={handleRevertDoc}
      editorSlot={editorSlot}
      suppressExpandedTestId={suppressExpandedTestId}
      hideExpandedHeader={expanded}
      executionStatus={status}
      canStart={canStart}
      canNext={canNext}
      isCompleted={isCompleted}
      onStartWorkout={handleUserStart}
      onNextStep={handleUserNext}
      onGoToTimer={() => expandPhase('timer', true)}
      onGoToResults={() => expandPhase('data', true)}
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
      compiledStatements={compiledStatements}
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
      hideHeaderAction={expanded}
    />
  );

  const activePhaseMeta =
    expandedPhase !== null
      ? PHASE_META.find((item) => item.phase === expandedPhase) ?? PHASE_META[0]!
      : null;

  const renderDesktopPrimaryCta = (size: 'sm' | 'header' = 'header') => {
    const cls =
      size === 'sm'
        ? 'h-7 min-h-7 gap-1 rounded-full px-3 text-xs font-semibold'
        : 'h-8 min-h-8 gap-1.5 rounded-full px-3.5 text-xs font-semibold';

    if (isCompleted) {
      if (expandedPhase === 'data') {
        return (
          <Button
            type="button"
            variant="default"
            size="sm"
            onClick={() => {
              handleUserReset();
              expandPhase('markdown', true);
            }}
            className={cls}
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
          onClick={() => expandPhase('data', true)}
          className={cls}
        >
          <span>View Results</span>
          <ArrowRight className="size-3.5" aria-hidden="true" />
        </Button>
      );
    }

    if (status === 'idle' || status === 'error') {
      return (
        <Button
          type="button"
          variant="default"
          size="sm"
          disabled={!canStart}
          onClick={() => {
            handleUserStart();
            if (expandedPhase !== null && expandedPhase !== 'timer') {
              expandPhase('timer', true);
            }
          }}
          className={cls}
        >
          <Play className="size-3 fill-current" aria-hidden="true" />
          <span>Start</span>
        </Button>
      );
    }

    // WW-310: when Time It is visible (All-3 mode or expanded Timer), LandingTimerPane
    // owns the single mid-run Next/Pause/Reset control bar — avoid duplicating Next in the header.
    if (expandedPhase === null || expandedPhase === 'timer') {
      return null;
    }

    return (
      <Button
        type="button"
        variant="default"
        size="sm"
        disabled={!canNext}
        onClick={handleUserNext}
        data-testid={expandedPhase === 'data' ? TEST_IDS.LANDING_DATA_STEP_NEXT : undefined}
        className={cls}
      >
        <span>Next</span>
        <SkipForward className="size-3.5" aria-hidden="true" />
      </Button>
    );
  };

  const renderDesktopContextControls = () => {
    const showTweak = expandedPhase === null || expandedPhase === 'markdown';
    const timerControlsVisible = expandedPhase === null || expandedPhase === 'timer';
    const showPlayback = !timerControlsVisible && status !== 'idle' && !isCompleted;

    return (
      <div className="flex items-center gap-1.5">
        {showTweak && (
          <div className="flex items-center gap-1">
            {(canTweak || isRandomMode) && (
              <button
                type="button"
                onClick={handleQuickTweak}
                disabled={isLoadingRandom}
                className={cn(
                  'inline-flex h-8 min-h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50',
                  isRandomMode
                    ? 'border-primary/40 bg-primary/12 font-semibold text-primary hover:bg-primary/20'
                    : 'border-border/80 bg-card font-medium text-foreground hover:border-primary/40 hover:bg-muted/80',
                )}
              >
                {isRandomMode ? (
                  <Dices className="size-3.5 shrink-0" aria-hidden="true" />
                ) : tweakStage === 1 ? (
                  <ArrowLeftRight className="size-3 shrink-0 text-metric-distance" aria-hidden="true" />
                ) : (
                  <Sparkles className="size-3 shrink-0 text-metric-rep" aria-hidden="true" />
                )}
                <span className="font-mono tabular-nums">
                  {isRandomMode ? (isLoadingRandom ? 'Rolling…' : 'Random') : activeTweakLabel}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={handleRevertDoc}
              disabled={!canRevert}
              aria-label="Revert workout changes"
              title="Revert to original workout"
              className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-foreground/80 transition-colors hover:bg-muted/70 hover:text-foreground disabled:pointer-events-none disabled:opacity-75 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <Undo2 className="size-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {showPlayback && (
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={status === 'running' ? handleUserPause : handleUserStart}
              aria-label={status === 'running' ? 'Pause workout timer' : 'Resume workout timer'}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-border/80 bg-card px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              {status === 'running' ? (
                <>
                  <Pause className="size-3.5" aria-hidden="true" />
                  <span>Pause</span>
                </>
              ) : (
                <>
                  <Play className="size-3.5 fill-current" aria-hidden="true" />
                  <span>Resume</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={handleUserReset}
              aria-label="Reset workout timer"
              title="Reset workout timer"
              className="inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <RotateCcw className="size-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {expandedPhase === 'data' && (
          <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
            {liveEvents.length} {liveEvents.length === 1 ? 'record' : 'records'}
          </span>
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-3">
      <ScriptRuntimeProvider runtime={runtime as ScriptRuntime | null}>
        {isDesktop ? (
          <div
            data-testid={TEST_IDS.LANDING_DESKTOP_STAGE}
            className="relative flex h-[min(70vh,640px)] min-h-[500px] w-full flex-col overflow-hidden rounded-2xl border border-border bg-card"
          >
            {/* Unified Persistent Top Rail — identical geometry in BOTH 3-panel & single-panel view */}
            <div className="relative z-30 flex min-h-11 shrink-0 items-center justify-between gap-3 border-b border-border bg-muted/25 px-3">
              {/* Left: All-3 toggle / Back + active phase indicator */}
              <div className="flex min-w-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => expandPhase(null, true)}
                  data-testid={expandedPhase !== null ? TEST_IDS.LANDING_COLLAPSE_STAGE : undefined}
                  className={cn(
                    'inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-xs font-semibold transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring',
                    expandedPhase === null
                      ? 'bg-primary/12 text-primary'
                      : 'text-muted-foreground hover:bg-card hover:text-foreground',
                  )}
                >
                  {expandedPhase !== null && <ArrowLeft className="size-3.5" aria-hidden="true" />}
                  <span>All 3</span>
                </button>
                {activePhaseMeta && (
                  <>
                    <span className="h-4 w-px bg-border/80" aria-hidden="true" />
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                      {activePhaseMeta.icon}
                      <span>{activePhaseMeta.label}</span>
                    </span>
                  </>
                )}
              </div>

              {/* Center: Phase rail (+ prev/next steppers when expanded) */}
              <div className="flex items-center gap-1">
                {expandedPhase !== null && (
                  <button
                    type="button"
                    disabled={focusedIndex <= 0}
                    onClick={() => {
                      const prev = PHASE_ORDER[focusedIndex - 1];
                      if (prev) expandPhase(prev, true);
                    }}
                    data-testid={focusedIndex > 0 ? TEST_IDS.LANDING_DESKTOP_CAROUSEL_PREV : undefined}
                    aria-label="Previous phase"
                    className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-card hover:text-foreground disabled:pointer-events-none disabled:opacity-30 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
                  >
                    <ChevronLeft className="size-3.5" aria-hidden="true" />
                  </button>
                )}

                <div
                  role="tablist"
                  aria-label="Workout phases"
                  className="inline-flex items-center gap-0.5 rounded-lg border border-border/70 bg-card/80 p-0.5"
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
                          'inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring',
                          isSelected
                            ? 'bg-primary text-primary-foreground'
                            : 'text-muted-foreground hover:text-foreground',
                        )}
                      >
                        {item.icon}
                        <span>{item.label}</span>
                        {item.phase === 'data' && liveEvents.length > 0 && (
                          <span className="font-mono text-[10px] opacity-85 tabular-nums">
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
                    className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-card hover:text-foreground disabled:pointer-events-none disabled:opacity-30 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
                  >
                    <ChevronRight className="size-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>

              {/* Right: Consistent contextual actions + Start/Next/View Results/Plan Again CTA */}
              <div className="flex shrink-0 items-center gap-2">
                {renderDesktopContextControls()}
                {renderDesktopPrimaryCta('header')}
              </div>
            </div>

            {/* Main Desktop Stage Body — 3-Panel View OR Single-Panel View inside identical frame */}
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
                    x1="34"
                    y1="0"
                    x2="32"
                    y2="100"
                    vectorEffect="non-scaling-stroke"
                    strokeWidth={seamSignalActive ? 2.5 : 1.5}
                    stroke={seamSignalActive ? 'hsl(var(--primary))' : 'hsl(var(--border))'}
                    className="transition-colors duration-300 motion-reduce:transition-none"
                  />
                  <line
                    x1="68"
                    y1="0"
                    x2="66"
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
            tweakStage={tweakStage}
            canTweak={canTweak}
            isRandomMode={isRandomMode}
            canRevert={canRevert}
            isLoadingRandom={isLoadingRandom}
            onQuickTweak={handleQuickTweak}
            onRevertDoc={handleRevertDoc}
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
            compiledStatements={compiledStatements}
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
