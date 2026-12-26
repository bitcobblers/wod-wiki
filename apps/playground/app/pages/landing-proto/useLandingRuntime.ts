import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { EditorView } from '@codemirror/view';
import {
  detectScriptBlocks,
  type EventRecord,
  type ICodeStatement,
  type IOutputStatement,
} from '@bitcobblers/wod-wiki-core';
import {
  createParser,
  NextEvent,
  type IScriptRuntime,
  type ScriptRuntime,
  type StackSnapshot,
  type LiveSessionTelemetryFrame,
} from '@bitcobblers/wod-wiki-engine';
import {
  computeRowsRunSummary,
  parseQuery,
  toEventRows,
  type ParsedRowsQuery,
  type RowsQueryResult,
  type RowsRun,
} from '@bitcobblers/wod-wiki-wql';
import { dispatchGutterHighlights } from '@bitcobblers/wod-wiki-ui/extensions';
import { createRuntimeForBlock } from '@/app/editor/runtimeTimerModel';
import { toStoredOutputStatement, type ScriptBlock } from '@/components/Editor/types';
import { sourceIdsToContentLines } from '@/components/organisms/editor/gutterHighlights';
import {
  useLiveSessionTelemetry,
  useRuntimeExecution,
  type UseRuntimeExecutionReturn,
} from '@/hooks/useRuntimeTimer';

export type LandingExecutionStatus = UseRuntimeExecutionReturn['status'];

const LANDING_RESULT_ID = 'live:proto-landing';
const LANDING_NOTE_ID = 'proto:landing';

interface UseLandingRuntimeResult {
  readonly runtime: IScriptRuntime | null;
  readonly status: LandingExecutionStatus;
  readonly elapsedTime: number;
  readonly stepCount: number;
  readonly activeDocLines: readonly number[];
  readonly blockStartLine: number;
  readonly statementCount: number;
  readonly compiledStatements: readonly ICodeStatement[];
  readonly parseError: string | null;
  readonly liveOutputs: readonly IOutputStatement[];
  readonly liveEvents: readonly EventRecord[];
  readonly rowsRun: RowsRun | null;
  readonly rowsQueryResult: RowsQueryResult | null;
  readonly telemetry: LiveSessionTelemetryFrame;
  readonly advancePulseCount: number;
  readonly canStart: boolean;
  readonly canNext: boolean;
  readonly isCompleted: boolean;
  readonly start: () => void;
  readonly pause: () => void;
  readonly next: () => void;
  readonly reset: () => void;
}

function extractFirstRunnableBlock(doc: string): {
  block: ScriptBlock | null;
  parseError: string | null;
} {
  try {
    const blocks = detectScriptBlocks(doc);
    const target = blocks.find((candidate) => candidate.dialect !== 'log') ?? blocks[0] ?? null;
    if (!target) {
      return { block: null, parseError: 'Add a ```wod or ```time block to compile.' };
    }
    const parser = createParser();
    const readResult = parser.read(target.content, target.sport);
    const statements = readResult.statements ?? [];
    const errors = readResult.errors ?? [];
    const block: ScriptBlock = {
      id: `landing-block-${target.startLine}`,
      contentId: target.contentId,
      dialect: target.dialect,
      sport: target.sport,
      startLine: target.startLine,
      endLine: target.endLine,
      content: target.content,
      statements,
      errors,
      state: errors.length > 0 ? 'error' : 'parsed',
      widgetIds: {},
      version: target.version,
      createdAt: target.createdAt,
    };
    return {
      block,
      parseError: errors.length > 0 ? errors[0]?.message ?? 'Syntax issue in workout block.' : null,
    };
  } catch (err) {
    return {
      block: null,
      parseError: err instanceof Error ? err.message : 'Unable to parse workout block.',
    };
  }
}

export function useLandingRuntime(
  doc: string,
  editorView: EditorView | null,
): UseLandingRuntimeResult {
  const parsed = useMemo(() => extractFirstRunnableBlock(doc), [doc]);
  const blockContentKey = parsed.block
    ? `${parsed.block.startLine}:${parsed.block.sport ?? ''}:${parsed.block.content}`
    : '';

  const [runtime, setRuntime] = useState<IScriptRuntime | null>(null);
  const [activeDocLines, setActiveDocLines] = useState<number[]>([]);
  const [resetNonce, setResetNonce] = useState(0);
  const [advancePulseCount, setAdvancePulseCount] = useState(0);
  const hasMountedRuntimeRef = useRef(false);
  const prevResetNonceRef = useRef(0);
  // Runtimes disposed by the doc-edit debounce cleanup. Disposing an idle
  // runtime pops its root block and flips execution.status to 'completed';
  // completions from these instances must never surface downstream (WW-316).
  const disposedRuntimesRef = useRef<WeakSet<IScriptRuntime>>(new WeakSet());
  const [hasUserStarted, setHasUserStarted] = useState(false);
  const latestBlockRef = useRef<{ block: ScriptBlock | null; doc: string }>({
    block: parsed.block,
    doc,
  });
  latestBlockRef.current = { block: parsed.block, doc };

  // Create/recreate the single shared runtime (immediate on mount or explicit reset,
  // debounced when typing in Markdown).
  useEffect(() => {
    let activeRuntime: IScriptRuntime | null = null;
    let disposed = false;

    const instantiate = () => {
      if (disposed) return;
      const { block, doc: currentDoc } = latestBlockRef.current;
      if (!block || !block.statements || block.statements.length === 0) {
        setRuntime(null);
        setActiveDocLines([]);
        setHasUserStarted(false);
        return;
      }
      try {
        const created = createRuntimeForBlock(block, currentDoc);
        activeRuntime = created;
        setRuntime(created);
        setActiveDocLines([]);
        // A fresh runtime instance starts un-started: only start()/next() may
        // re-arm completion emission (WW-316).
        setHasUserStarted(false);
      } catch {
        setRuntime(null);
        setActiveDocLines([]);
        setHasUserStarted(false);
      }
    };

    const isExplicitReset = resetNonce !== prevResetNonceRef.current;
    prevResetNonceRef.current = resetNonce;

    if (!hasMountedRuntimeRef.current || isExplicitReset) {
      hasMountedRuntimeRef.current = true;
      instantiate();
    } else {
      const timer = window.setTimeout(instantiate, 220);
      return () => {
        disposed = true;
        window.clearTimeout(timer);
        if (activeRuntime) {
          disposedRuntimesRef.current.add(activeRuntime);
          activeRuntime.dispose();
          activeRuntime = null;
        }
      };
    }

    return () => {
      disposed = true;
      if (activeRuntime) {
        disposedRuntimesRef.current.add(activeRuntime);
        activeRuntime.dispose();
        activeRuntime = null;
      }
    };
  }, [blockContentKey, resetNonce]);

  const execution = useRuntimeExecution(runtime as ScriptRuntime | null);

  // Subscribe to active stack blocks for live Markdown gutter & slice line highlighting.
  const blockStartLine = parsed.block?.startLine ?? 0;
  useEffect(() => {
    if (!runtime) {
      setActiveDocLines([]);
      if (editorView) dispatchGutterHighlights(editorView, []);
      return;
    }

    const gutterBase = blockStartLine + 1;
    const syncSnapshot = (snapshot: StackSnapshot) => {
      if (snapshot.blocks.length === 0) {
        setActiveDocLines([]);
        if (editorView) dispatchGutterHighlights(editorView, []);
        return;
      }
      const topBlock = snapshot.blocks[0];
      if (topBlock?.blockType === 'WaitingToStart') {
        setActiveDocLines([]);
        if (editorView) dispatchGutterHighlights(editorView, []);
        return;
      }
      if (topBlock?.sourceIds?.length) {
        const docLines = sourceIdsToContentLines(runtime.script, topBlock.sourceIds).map(
          (line) => gutterBase + line,
        );
        setActiveDocLines(docLines);
        if (editorView) dispatchGutterHighlights(editorView, docLines);
      } else {
        setActiveDocLines([]);
        if (editorView) dispatchGutterHighlights(editorView, []);
      }
    };

    const unsub = runtime.subscribeToStack(syncSnapshot);
    return () => {
      unsub();
      if (editorView) dispatchGutterHighlights(editorView, []);
    };
  }, [runtime, editorView, blockStartLine]);

  // Keep CodeMirror gutter/line highlights synchronized whenever the EditorView
  // mounts or activeDocLines updates.
  useEffect(() => {
    if (!editorView) return;
    dispatchGutterHighlights(editorView, [...activeDocLines]);
    return () => {
      dispatchGutterHighlights(editorView, []);
    };
  }, [editorView, activeDocLines]);

  // Live outputs and telemetry projected from the SAME shared runtime.
  const [outputs, setOutputs] = useState<IOutputStatement[]>([]);
  useEffect(() => {
    if (!runtime) {
      setOutputs([]);
      return;
    }
    setOutputs(runtime.getOutputStatements());
    const unsub = runtime.subscribeToOutput?.(() => {
      setOutputs(runtime.getOutputStatements());
    });
    return unsub;
  }, [runtime]);

  const telemetry = useLiveSessionTelemetry(runtime);

  const liveOutputs = useMemo(
    () =>
      !hasUserStarted
        ? []
        : outputs.filter(
            (output) =>
              (output.outputType === 'segment' || output.outputType === 'milestone') &&
              output.sourceBlockKey !== 'waiting-to-start',
          ),
    [outputs, hasUserStarted],
  );

  const liveEvents = useMemo<EventRecord[]>(() => {
    if (liveOutputs.length === 0) return [];
    const stored = liveOutputs.map(toStoredOutputStatement);
    return toEventRows(stored, {
      noteId: LANDING_NOTE_ID,
      resultId: LANDING_RESULT_ID,
      origin: 'playground',
    });
  }, [liveOutputs]);

  const parsedWql = useMemo(
    () => parseQuery(`:session{result:"${LANDING_RESULT_ID}"}`) as unknown as ParsedRowsQuery,
    [],
  );

  const rowsRun = useMemo<RowsRun | null>(() => {
    if (liveEvents.length === 0) return null;
    const timestamp = liveEvents[0]?.timeSpan?.started ?? liveEvents[0]?.timestamp ?? Date.now();
    const workoutTitle =
      doc
        .split(/\r?\n/)
        .find((line) => line.startsWith('# '))
        ?.slice(2)
        .trim() || 'Live Session';

    const baseRun = {
      resultId: LANDING_RESULT_ID,
      noteId: LANDING_NOTE_ID,
      timestamp,
      durationMs: execution.elapsedTime,
      events: liveEvents,
    };
    const summary = computeRowsRunSummary(baseRun, {
      noteTitle: workoutTitle,
      completed: execution.status === 'completed',
    });
    return {
      ...baseRun,
      summary,
    };
  }, [liveEvents, execution.elapsedTime, execution.status, doc]);

  const rowsQueryResult = useMemo<RowsQueryResult | null>(() => {
    if (!rowsRun) return null;
    return {
      parsed: parsedWql,
      runs: [rowsRun],
    };
  }, [parsedWql, rowsRun]);

  // Runtime controls.
  const start = useCallback(() => {
    if (!runtime) return;
    if (runtime.stack.current?.blockType === 'WaitingToStart') {
      runtime.handle(new NextEvent(undefined, runtime.nowProvider));
    }
    if (runtime.stack.count > 0) {
      setHasUserStarted(true);
      execution.start();
    }
  }, [runtime, execution]);

  const pause = useCallback(() => {
    execution.pause();
  }, [execution]);

  const next = useCallback(() => {
    if (!runtime) return;
    const wasIdle = execution.status === 'idle';
    if (execution.status === 'paused') {
      execution.start();
    }
    runtime.handle(new NextEvent(undefined, runtime.nowProvider));
    if (wasIdle && runtime.stack.count > 0) {
      setHasUserStarted(true);
      execution.start();
    }
    setAdvancePulseCount((count) => count + 1);
  }, [runtime, execution]);

  const reset = useCallback(() => {
    execution.stop();
    setHasUserStarted(false);
    setActiveDocLines([]);
    setResetNonce((n) => n + 1);
  }, [execution]);

  const isCompleted = Boolean(
    runtime &&
      !disposedRuntimesRef.current.has(runtime) &&
      hasUserStarted &&
      execution.status === 'completed',
  );
  const canStart = Boolean(runtime && !isCompleted && execution.status !== 'running');
  const canNext = Boolean(runtime && !isCompleted && runtime.stack.count > 0);

  return {
    runtime,
    status: execution.status,
    elapsedTime: execution.elapsedTime,
    stepCount: execution.stepCount,
    activeDocLines,
    blockStartLine,
    statementCount: parsed.block?.statements?.length ?? 0,
    compiledStatements: parsed.block?.statements ?? [],
    parseError: parsed.parseError,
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
  };
}
