/**
 * Pure synchronous runtime scenario runner.
 *
 * Compiles a Whiteboard Script, drives `ScriptRuntime` on a deterministic
 * `MockClock` through every step in a `RuntimeScenario`, wires the full
 * `AnalyticsEngine` pipeline (`createAnalyticsEngineForBlock` +
 * `runtime.finalizeAnalytics()`), captures frozen snapshots, constructs a
 * composable `RuntimeTrace`, and evaluates step & scenario assertions.
 */

import { MetricType, type IMetric, type IOutputStatement } from '@bitcobblers/wod-wiki-core';
import { createAnalyticsEngineForBlock } from '../analytics';
import { parseScript } from '../parser';
import { renderMetric } from '../parser-fixture';
import {
  AbortSessionAction,
  StartSessionAction,
  createCompiler,
  EventBus,
  NextEvent,
  projectLiveSessionTelemetry,
  projectSessionClock,
  createMockClock,
  RuntimeStack,
  ScriptRuntime,
  calculateElapsed,
  type IRuntimeBlock,
  type LiveSessionTelemetryFrame,
  type RoundState,
  type TimerState,
  type SessionExecutionStatus,
} from '../runtime';
import { createRuntimeTrace } from './traceQuery';
import type {
  FrozenBlockSnapshot,
  FrozenOutputSnapshot,
  ParsedStatementSummary,
  RuntimeScenario,
  RuntimeScenarioAction,
  RuntimeScenarioResult,
  RuntimeScenarioStep,
  RuntimeStepExpectation,
  RuntimeStepSnapshot,
  ScenarioAssertionDiff,
  StepExpectationDiff,
} from './types';

const BASE_TIMESTAMP_MS = Date.UTC(2025, 0, 1, 12, 0, 0);

function snapshotBlock(block: IRuntimeBlock, nowMs: number): FrozenBlockSnapshot {
  const roundEntry = block.getMemoryByTag('round')[0]?.metrics[0] as unknown as RoundState | undefined;
  const round =
    roundEntry && typeof roundEntry.current === 'number'
      ? {
          current: roundEntry.current,
          ...(roundEntry.total !== undefined ? { total: roundEntry.total } : {}),
        }
      : undefined;

  const timerEntry = block.getMemoryByTag('time')[0]?.metrics[0]?.value as TimerState | undefined;
  const timer = timerEntry
    ? {
        direction: timerEntry.direction,
        elapsedMs: calculateElapsed(timerEntry, nowMs),
        ...(timerEntry.durationMs !== undefined ? { durationMs: timerEntry.durationMs } : {}),
        paused:
          timerEntry.spans.length > 0 &&
          timerEntry.spans[timerEntry.spans.length - 1]!.ended !== undefined,
        ...(timerEntry.polarity ? { polarity: timerEntry.polarity } : {}),
      }
    : undefined;

  const displayMetrics: string[] = [];
  for (const loc of block.getMemoryByTag('metric:display')) {
    for (const m of loc.metrics.toArray()) {
      displayMetrics.push(renderMetric(m));
    }
  }

  const completionReason = (block as unknown as { completionReason?: string }).completionReason;

  return {
    key: block.key.toString(),
    blockType: block.blockType ?? 'Block',
    label: block.label,
    sourceIds: [...block.sourceIds],
    isComplete: block.isComplete,
    ...(completionReason ? { completionReason } : {}),
    ...(round ? { round } : {}),
    ...(timer ? { timer } : {}),
    displayMetrics,
  };
}

function snapshotOutput(output: IOutputStatement, baseMs: number): FrozenOutputSnapshot {
  const allMetrics: IMetric[] = [...output.metrics];
  const sysMetric = allMetrics.find((m) => m.type === MetricType.System);
  const sysVal = sysMetric?.value as Record<string, unknown> | undefined;
  const popReason =
    output.outputType === 'system' && sysVal?.event === 'pop' && typeof sysVal.completionReason === 'string'
      ? sysVal.completionReason
      : undefined;

  const completionReason =
    typeof (output as unknown as { completionReason?: unknown }).completionReason === 'string'
      ? ((output as unknown as { completionReason: string }).completionReason)
      : undefined;

  return {
    id: String(output.id),
    outputType: output.outputType,
    sourceBlockKey: String(output.sourceBlockKey ?? ''),
    elapsedMs: Math.max(0, output.timeSpan.started - baseMs),
    metrics: allMetrics.map((m) => renderMetric(m)),
    ...(completionReason ? { completionReason } : {}),
    ...(popReason ? { popReason } : {}),
  };
}

function deriveExecutionStatus(
  depth: number,
  isPaused: boolean,
  hasStarted: boolean,
  hasWaitingToStart: boolean,
): SessionExecutionStatus {
  if (!hasStarted || hasWaitingToStart) return 'idle';
  if (depth === 0) return 'completed';
  if (isPaused) return 'paused';
  return 'running';
}

function evaluateExpectation(
  expect: RuntimeStepExpectation,
  snapshot: Omit<RuntimeStepSnapshot, 'diffs' | 'status'>,
): StepExpectationDiff[] {
  const diffs: StepExpectationDiff[] = [];

  if (expect.depth !== undefined && snapshot.depth !== expect.depth) {
    diffs.push({
      field: 'depth',
      expected: String(expect.depth),
      actual: String(snapshot.depth),
    });
  }

  if (expect.stack !== undefined) {
    const actualStack = snapshot.stack.map((b) => b.blockType);
    const expStr = expect.stack.length ? expect.stack.join(' > ') : '(empty)';
    const actStr = actualStack.length ? actualStack.join(' > ') : '(empty)';
    if (expStr !== actStr) {
      diffs.push({ field: 'stack', expected: expStr, actual: actStr });
    }
  }

  if (expect.top !== undefined) {
    const actualTop = snapshot.stack.length > 0 ? snapshot.stack[snapshot.stack.length - 1]!.blockType : 'none';
    if (actualTop !== expect.top) {
      diffs.push({ field: 'top', expected: expect.top, actual: actualTop });
    }
  }

  if (expect.round !== undefined) {
    const matchingBlock = expect.round.blockType
      ? snapshot.stack.find((b) => b.blockType === expect.round!.blockType)
      : snapshot.stack.find((b) => b.round !== undefined);
    const actualRound = matchingBlock?.round;
    const expectedLabel =
      expect.round.total !== undefined
        ? `${expect.round.blockType ? `${expect.round.blockType} ` : ''}${expect.round.current}/${expect.round.total}`
        : `${expect.round.blockType ? `${expect.round.blockType} ` : ''}${expect.round.current}`;
    const actualLabel = actualRound
      ? `${matchingBlock?.blockType ? `${matchingBlock.blockType} ` : ''}${actualRound.current}${actualRound.total !== undefined ? `/${actualRound.total}` : ''}`
      : '(none)';

    const currentMatches = actualRound?.current === expect.round.current;
    const totalMatches = expect.round.total === undefined || actualRound?.total === expect.round.total;
    if (!currentMatches || !totalMatches) {
      diffs.push({ field: 'round', expected: expectedLabel, actual: actualLabel });
    }
  }

  if (expect.polarity !== undefined && snapshot.clockFrame.polarity !== expect.polarity) {
    diffs.push({
      field: 'polarity',
      expected: expect.polarity,
      actual: snapshot.clockFrame.polarity,
    });
  }

  if (expect.status !== undefined && snapshot.clockFrame.status !== expect.status) {
    diffs.push({
      field: 'status',
      expected: expect.status,
      actual: snapshot.clockFrame.status,
    });
  }

  if (expect.clockMs !== undefined && snapshot.clockMs !== expect.clockMs) {
    diffs.push({
      field: 'clockMs',
      expected: `${expect.clockMs}ms`,
      actual: `${snapshot.clockMs}ms`,
    });
  }

  if (expect.outputsAdded !== undefined && snapshot.outputsAdded.length < expect.outputsAdded) {
    diffs.push({
      field: 'outputsAdded',
      expected: `>= ${expect.outputsAdded}`,
      actual: String(snapshot.outputsAdded.length),
    });
  }

  if (expect.popReason !== undefined) {
    const popReasons = new Set<string>();
    for (const b of snapshot.poppedBlocks) {
      if (b.completionReason) popReasons.add(b.completionReason);
    }
    for (const o of snapshot.outputsAdded) {
      if (o.popReason) popReasons.add(o.popReason);
      if (o.completionReason) popReasons.add(o.completionReason);
    }
    if (!popReasons.has(expect.popReason)) {
      diffs.push({
        field: 'popReason',
        expected: expect.popReason,
        actual: popReasons.size > 0 ? [...popReasons].join(', ') : '(none)',
      });
    }
  }

  if (expect.assertions && expect.assertions.length > 0) {
    const stepTrace = createRuntimeTrace({ outputs: snapshot.rawOutputsAdded });
    for (const expr of expect.assertions) {
      const res = stepTrace.evaluateAssertion(expr);
      if (!res.passed) {
        diffs.push({
          field: 'assertions',
          expected: `${expr} (${res.expected})`,
          actual: res.actual,
        });
      }
    }
  }

  return diffs;
}

function countExpectChecks(expect: RuntimeStepExpectation): number {
  let count = 0;
  for (const [key, value] of Object.entries(expect)) {
    if (value === undefined) continue;
    if (key === 'assertions' && Array.isArray(value)) {
      count += value.length;
    } else {
      count += 1;
    }
  }
  return count;
}

/**
 * Execute a {@link RuntimeScenario} headlessly and deterministically.
 */
export function runRuntimeScenario(scenario: RuntimeScenario): RuntimeScenarioResult {
  const parsed = parseScript(scenario.script, scenario.sport ? { sport: scenario.sport } : undefined);

  const parsedStatements: ParsedStatementSummary[] = parsed.statements.map((stmt) => ({
    line: stmt.line ?? 0,
    raw: stmt.raw ?? '',
    metrics: stmt.metrics.getAll().map((m) => renderMetric(m)),
  }));

  const parseErrors = (parsed.errors ?? []).map((e) => ({
    line: e.line ?? 0,
    message: e.message,
  }));

  if (parseErrors.length > 0) {
    return {
      scenario,
      parseErrors,
      parsedStatements,
      statements: parsed.statements,
      steps: [],
      outputs: [],
      finalizedAnalytics: [],
      trace: createRuntimeTrace({ outputs: [] }),
      assertionDiffs: [],
      status: 'fail',
      passedChecks: 0,
      failedChecks: parseErrors.length,
    };
  }

  const clock = createMockClock(new Date(BASE_TIMESTAMP_MS));
  const stack = new RuntimeStack();
  const eventBus = new EventBus();
  const compiler = createCompiler();
  const nowProvider = {
    now: () => clock.currentDate,
    nowMs: () => clock.currentDate.getTime(),
  };

  const runtime = new ScriptRuntime(
    parsed,
    compiler,
    { stack, clock, eventBus },
    {},
    nowProvider,
  );

  const dialect = scenario.dialect ?? 'time';
  const { engine, analyticsContext } = createAnalyticsEngineForBlock(
    {
      id: 'scenario-block',
      content: scenario.script,
      statements: parsed.statements,
      sport: scenario.sport,
      version: 1,
      startLine: 0,
      endLine: scenario.script.split('\n').length,
      dialect,
      state: 'idle',
      createdAt: BASE_TIMESTAMP_MS,
    },
    {
      ...(scenario.propertySources ? { propertySources: scenario.propertySources } : {}),
      ...(scenario.tags ? { activeTags: scenario.tags } : {}),
      ...(scenario.tagIndex ? { tags: scenario.tagIndex } : {}),
      ...(scenario.userProfile ? { userProfile: scenario.userProfile } : {}),
      ...(scenario.references ? { references: scenario.references } : {}),
    },
  );
  runtime.analyticsContext = analyticsContext;
  runtime.setAnalyticsEngine(engine);

  const allOutputs: FrozenOutputSnapshot[] = [];
  const rawOutputs: IOutputStatement[] = [];
  const unsubOutput = runtime.subscribeToOutput((out) => {
    rawOutputs.push(out);
    allOutputs.push(snapshotOutput(out, BASE_TIMESTAMP_MS));
  });

  // Track live block references from the previous step so we can read their
  // post-pop `completionReason` & `isComplete` cleanly even after they leave the stack.
  let prevLiveBlocks: Map<string, IRuntimeBlock> = new Map();
  let prevSnapshots: Map<string, FrozenBlockSnapshot> = new Map();
  let outputCursor = 0;
  let hasStarted = false;
  let isPaused = false;
  let hasFinalized = false;
  let finalizedAnalytics: IOutputStatement[] = [];
  let finalizeIdempotent: boolean | undefined;
  let finalTelemetry: LiveSessionTelemetryFrame | undefined;

  const finalizeOnce = () => {
    if (hasFinalized) return;
    hasFinalized = true;
    finalTelemetry = projectLiveSessionTelemetry(runtime);
    finalizedAnalytics = runtime.finalizeAnalytics();
    const secondCall = runtime.finalizeAnalytics();
    finalizeIdempotent = secondCall.length === 0;
  };

  // Ensure a scenario with no leading `start` still initializes the session at step 0.
  const normalizedSteps: RuntimeScenarioStep[] =
    scenario.steps.length > 0 && scenario.steps[0]!.action.kind === 'start'
      ? scenario.steps
      : [{ action: { kind: 'start' } }, ...scenario.steps];

  const stepSnapshots: RuntimeStepSnapshot[] = [];
  let passedChecks = 0;
  let failedChecks = 0;
  let persistedOutputs: readonly IOutputStatement[];
  const assertionDiffs: ScenarioAssertionDiff[] = [];

  const dispatchAction = (action: RuntimeScenarioAction) => {
    switch (action.kind) {
      case 'start':
        if (!hasStarted) {
          hasStarted = true;
          runtime.do(new StartSessionAction());
        }
        break;
      case 'next':
        runtime.handle(new NextEvent(undefined, runtime.nowProvider));
        break;
      case 'tick':
        clock.advance(action.ms);
        runtime.handle({
          name: 'tick',
          timestamp: clock.currentDate,
          data: { source: 'runtime-scenario' },
        });
        break;
      case 'advance':
        clock.advance(action.ms);
        break;
      case 'pause':
        isPaused = true;
        runtime.handle({
          name: 'timer:pause',
          timestamp: clock.currentDate,
          data: { source: 'runtime-scenario' },
        });
        break;
      case 'resume':
        isPaused = false;
        runtime.handle({
          name: 'timer:resume',
          timestamp: clock.currentDate,
          data: { source: 'runtime-scenario' },
        });
        break;
      case 'abort':
        isPaused = false;
        runtime.do(new AbortSessionAction());
        break;
      case 'finalize':
        finalizeOnce();
        break;
      case 'event':
        if (action.name === 'timer:pause' || action.name === 'pause') isPaused = true;
        if (action.name === 'timer:resume' || action.name === 'resume') isPaused = false;
        runtime.handle({
          name: action.name,
          timestamp: clock.currentDate,
          data: action.data ?? { source: 'runtime-scenario' },
        });
        break;
    }
  };

  try {
    normalizedSteps.forEach((step, stepIndex) => {
      dispatchAction(step.action);

      const nowMs = clock.currentDate.getTime();
      const orderedRootToLeaf = [...runtime.stack.blocks].reverse();
      const currentLiveMap = new Map<string, IRuntimeBlock>();
      const currentSnapshots: FrozenBlockSnapshot[] = [];
      const currentSnapMap = new Map<string, FrozenBlockSnapshot>();

      for (const b of orderedRootToLeaf) {
        const key = b.key.toString();
        currentLiveMap.set(key, b);
        const snap = snapshotBlock(b, nowMs);
        currentSnapshots.push(snap);
        currentSnapMap.set(key, snap);
      }

      const pushedBlocks = currentSnapshots.filter((b) => !prevSnapshots.has(b.key));
      const poppedBlocks: FrozenBlockSnapshot[] = [];
      for (const [key, prevSnap] of prevSnapshots.entries()) {
        if (!currentSnapMap.has(key)) {
          const liveRef = prevLiveBlocks.get(key);
          const completionReason =
            (liveRef as unknown as { completionReason?: string } | undefined)?.completionReason ??
            prevSnap.completionReason;
          poppedBlocks.push({
            ...prevSnap,
            isComplete: liveRef ? liveRef.isComplete : prevSnap.isComplete,
            ...(completionReason ? { completionReason } : {}),
          });
        }
      }

      const outputsAdded = allOutputs.slice(outputCursor);
      const rawOutputsAdded = rawOutputs.slice(outputCursor);
      outputCursor = allOutputs.length;

      const hasWaiting = currentSnapshots.some((b) => b.blockType === 'WaitingToStart');
      const executionStatus = deriveExecutionStatus(
        currentSnapshots.length,
        isPaused,
        hasStarted,
        hasWaiting,
      );
      const projected = projectSessionClock(runtime, {
        nowMs,
        executionStatus,
      });
      const telemetry = projectLiveSessionTelemetry(runtime);

      const baseSnap: Omit<RuntimeStepSnapshot, 'diffs' | 'status'> = {
        stepIndex,
        action: step.action,
        ...(step.note ? { note: step.note } : {}),
        clockMs: nowMs - BASE_TIMESTAMP_MS,
        depth: currentSnapshots.length,
        stack: currentSnapshots,
        pushedBlocks,
        poppedBlocks,
        clockFrame: {
          mainLabel: projected.mainLabel,
          ...(projected.subLabels ? { subLabels: projected.subLabels } : {}),
          displayMs: projected.displayMs,
          direction: projected.direction,
          ...(projected.durationMs !== undefined ? { durationMs: projected.durationMs } : {}),
          polarity: projected.polarity,
          status: executionStatus,
          sessionElapsedMs: projected.sessionElapsedMs,
          secondaryTimers: projected.secondaryTimers,
          upNext: projected.upNext,
        },
        outputsAdded,
        rawOutputsAdded,
        totalOutputs: allOutputs.length,
        rawOutputs: [...rawOutputs],
        telemetry,
        ...(step.expect ? { expect: step.expect } : {}),
      };

      const diffs = step.expect ? evaluateExpectation(step.expect, baseSnap) : [];
      const status: RuntimeStepSnapshot['status'] = !step.expect
        ? 'unchecked'
        : diffs.length === 0
          ? 'pass'
          : 'fail';

      if (step.expect) {
        const checkCount = countExpectChecks(step.expect);
        failedChecks += diffs.length;
        passedChecks += Math.max(0, checkCount - diffs.length);
      }

      stepSnapshots.push({
        ...baseSnap,
        diffs,
        status,
      });

      prevLiveBlocks = currentLiveMap;
      prevSnapshots = currentSnapMap;
    });

    // Always finalize analytics at scenario completion if not explicitly finalized earlier.
    finalizeOnce();
    persistedOutputs = runtime.getOutputStatements();
  } finally {
    unsubOutput();
    runtime.dispose();
  }

  const trace = createRuntimeTrace({
    outputs: persistedOutputs,
    steps: stepSnapshots,
    finalizedAnalytics,
    telemetry: finalTelemetry,
    finalizeIdempotent,
  });

  if (scenario.assertions && scenario.assertions.length > 0) {
    for (const expr of scenario.assertions) {
      const res = trace.evaluateAssertion(expr);
      if (res.passed) {
        passedChecks += 1;
      } else {
        failedChecks += 1;
        assertionDiffs.push({
          expression: expr,
          expected: res.expected,
          actual: res.actual,
        });
      }
    }
  }

  return {
    scenario,
    parseErrors,
    parsedStatements,
    statements: parsed.statements,
    steps: stepSnapshots,
    outputs: persistedOutputs,
    finalizedAnalytics,
    ...(finalTelemetry ? { telemetry: finalTelemetry } : {}),
    trace,
    assertionDiffs,
    status: failedChecks === 0 ? 'pass' : 'fail',
    passedChecks,
    failedChecks,
  };
}
