import { describe, expect, it } from 'vitest';
import { MetricContainer, MetricType, type ScriptBlock } from '@bitcobblers/wod-wiki-core';
import { MdTimerRuntime } from '../../../lang/src/parser/md-timer';
import { createCompiler } from '../../../lang/src/runtime/services/runtimeServices';
import { RuntimeFactory } from '../../../lang/src/runtime/compiler/RuntimeFactory';
import { NextEvent } from '../../../lang/src/runtime/events/NextEvent';
import { OutputEmitter } from '../../../lang/src/runtime/OutputEmitter';
import { TimeSpan } from '../../../lang/src/runtime/models/TimeSpan';
import { SpansMetric } from '../../../lang/src/runtime/compiler/metrics/SpansMetric';
import { ReportOutputBehavior } from '../../../lang/src/runtime/behaviors/ReportOutputBehavior';
import type { IBehaviorContext } from '../../../lang/src/runtime/contracts/IBehaviorContext';
import type { IRuntimeBlock } from '../../../lang/src/runtime/contracts/IRuntimeBlock';
import type { IRuntimeClock } from '../../../lang/src/runtime/contracts/IRuntimeClock';
import type { IRuntimeStack } from '../../../lang/src/runtime/contracts/IRuntimeStack';
import type { INowProvider } from '../../../lang/src/runtime/INowProvider';
import type { WhiteboardScript } from '../../../lang/src/parser/WhiteboardScript';

function createSteppedNowProvider(initialMs: number): {
  nowProvider: INowProvider;
  advanceBy: (ms: number) => void;
} {
  let currentMs = initialMs;
  return {
    nowProvider: {
      now: () => new Date(currentMs),
      nowMs: () => currentMs,
    },
    advanceBy: (ms: number) => {
      currentMs += ms;
    },
  };
}

describe('WW-051: split TimeSpans & OutputEmitter span preservation', () => {
  it('WW-370: emits no mount segment for WaitingToStart and anchors segments at Start click after a Ready-gate wait', () => {
    const t0 = 1_700_000_000_000;
    const { nowProvider, advanceBy } = createSteppedNowProvider(t0);
    const content = '5 Burpees\n10 Squats';
    const parsed = new MdTimerRuntime().read(content);
    const factory = new RuntimeFactory(createCompiler(), nowProvider);
    const blockInput: ScriptBlock = {
      id: 'ww370-gate-anchor',
      content,
      statements: parsed.statements,
      startLine: 0,
      endLine: 3,
      state: 'idle',
      version: 1,
      createdAt: t0,
    };
    const runtime = factory.createRuntime(blockInput);
    if (!runtime) throw new Error('Expected runtime');

    try {
      // Athlete idles on the Ready gate for 30s before pressing Start.
      advanceBy(30_000);
      const gateSegmentsBeforeStart = runtime
        .getOutputStatements()
        .filter(
          (o) =>
            o.outputType === 'segment' &&
            (o.sourceBlockKey ?? '').toLowerCase().startsWith('waiting-to-start'),
        );
      expect(gateSegmentsBeforeStart).toHaveLength(0);

      const startClickedAt = nowProvider.nowMs();
      runtime.handle(new NextEvent(undefined, nowProvider)); // Start click pops WaitingToStart

      advanceBy(3_000);
      runtime.handle(new NextEvent(undefined, nowProvider)); // 5 Burpees -> 10 Squats
      advanceBy(4_000);
      runtime.handle(new NextEvent(undefined, nowProvider)); // 10 Squats -> SessionRoot completion

      const segments = runtime.getOutputStatements().filter((o) => o.outputType === 'segment');
      const gateSegments = segments.filter((o) =>
        (o.sourceBlockKey ?? '').toLowerCase().startsWith('waiting-to-start'),
      );
      // Exactly one Start segment — the pop segment — anchored at the Start click.
      expect(gateSegments).toHaveLength(1);
      expect(gateSegments[0]!.timeSpan.started).toBe(startClickedAt);

      // No segment predates the Start click: the 30s Ready-gate wait never shifts offsets.
      const minSegmentStart = Math.min(...segments.map((o) => o.timeSpan.started));
      expect(minSegmentStart).toBeGreaterThanOrEqual(startClickedAt);
      const effortSegments = segments.filter((o) =>
        o.metrics.toArray().some((m) => m.type === MetricType.Effort),
      );
      expect(effortSegments.length).toBeGreaterThanOrEqual(2);
      expect(effortSegments[0]!.timeSpan.started - minSegmentStart).toBeLessThanOrEqual(0);
      expect(effortSegments[1]!.timeSpan.started - minSegmentStart).toBe(3_000);
    } finally {
      runtime.dispose();
    }
  });

  it('persists non-zero, monotonically increasing timeSpans for movement splits and excludes gate wait from SessionRoot', () => {
    const t0 = 1_700_000_000_000;
    const { nowProvider, advanceBy } = createSteppedNowProvider(t0);
    const content = '(2)\n  5 Burpees\n  10 Squats';
    const parsed = new MdTimerRuntime().read(content);
    const factory = new RuntimeFactory(createCompiler(), nowProvider);
    const blockInput: ScriptBlock = {
      id: 'ww051-splits',
      content,
      statements: parsed.statements,
      startLine: 0,
      endLine: 3,
      state: 'idle',
      version: 1,
      createdAt: t0,
    };
    const runtime = factory.createRuntime(blockInput);
    if (!runtime) throw new Error('Expected runtime');

    try {
      // Idle on WaitingToStart gate for 5,000 ms before athlete presses Start
      advanceBy(5_000);
      const gatePoppedAt = nowProvider.nowMs();
      runtime.handle(new NextEvent(undefined, nowProvider)); // pops WaitingToStart -> R1 5 Burpees

      // Movement 1 takes 3,000 ms
      advanceBy(3_000);
      runtime.handle(new NextEvent(undefined, nowProvider)); // pops 5 Burpees -> 10 Squats

      // Movement 2 takes 4,000 ms
      advanceBy(4_000);
      runtime.handle(new NextEvent(undefined, nowProvider)); // pops 10 Squats -> R2 5 Burpees

      // Complete Round 2 movements
      advanceBy(2_000);
      runtime.handle(new NextEvent(undefined, nowProvider));
      advanceBy(2_000);
      runtime.handle(new NextEvent(undefined, nowProvider));

      const outputs = runtime.getOutputStatements();
      const nonStructuralSegments = outputs.filter((o) => {
        if (o.outputType !== 'segment') return false;
        const key = (o.sourceBlockKey ?? '').toLowerCase();
        return !key.startsWith('waiting-to-start') && !key.startsWith('session-root');
      });

      const effortSplits = nonStructuralSegments.filter((o) =>
        o.metrics.toArray().some((m) => m.type === MetricType.Effort || m.type === MetricType.Rep),
      );
      expect(effortSplits.length).toBeGreaterThanOrEqual(2);

      for (const seg of effortSplits) {
        expect(seg.timeSpan.started).toBeDefined();
        expect(seg.timeSpan.ended).toBeDefined();
        expect(seg.timeSpan.ended!).toBeGreaterThan(seg.timeSpan.started);
        const spansMetric = seg.metrics.toArray().find((m) => m.type === MetricType.Spans);
        if (spansMetric && Array.isArray(spansMetric.value)) {
          for (const rawSpan of spansMetric.value as Array<{ started: number; ended?: number }>) {
            expect(rawSpan.ended).toBeDefined();
            expect(rawSpan.ended!).toBeGreaterThanOrEqual(rawSpan.started);
          }
        }
      }

      for (let i = 1; i < effortSplits.length; i++) {
        expect(effortSplits[i]!.timeSpan.started).toBeGreaterThan(effortSplits[i - 1]!.timeSpan.started);
      }

      const sessionRootSegment = outputs.find(
        (o) =>
          o.outputType === 'segment' &&
          (o.sourceBlockKey ?? '').toLowerCase().startsWith('session-root') &&
          (o.timeSpan.ended ?? o.timeSpan.started) > o.timeSpan.started,
      );
      if (sessionRootSegment) {
        expect(sessionRootSegment.timeSpan.started).toBeGreaterThanOrEqual(gatePoppedAt);
      }
    } finally {
      runtime.dispose();
    }
  });

  it('preserves distinct MetricType.Spans per result group in OutputEmitter.emitSegmentFromResultMemory', () => {
    const emitter = new OutputEmitter();
    const now = new Date(7_000);
    const clock = {
      now,
      currentDate: now,
      elapsed: 0,
      isRunning: false,
      spans: [],
      start: () => now,
      stop: () => now,
    } as unknown as IRuntimeClock;

    const group1 = MetricContainer.empty('split-block').add(
      { type: MetricType.System, image: 'G1', value: 'g1', origin: 'runtime', timestamp: new Date(3_000) },
      new SpansMetric([new TimeSpan(1_000, 3_000)], 'split-block', new Date(3_000)),
    );
    const group2 = MetricContainer.empty('split-block').add(
      { type: MetricType.System, image: 'G2', value: 'g2', origin: 'runtime', timestamp: new Date(7_000) },
      new SpansMetric([new TimeSpan(3_000, 7_000)], 'split-block', new Date(7_000)),
    );

    const block = {
      key: { toString: () => 'split-block' },
      blockType: 'Loop',
      sourceIds: [1, 2],
      executionTiming: { startTime: new Date(500) },
      completionReason: 'normal',
      getMemoryByTag: (tag: string) =>
        tag === 'metric:result'
          ? [{ metrics: group1 }, { metrics: group2 }]
          : [],
    } as unknown as IRuntimeBlock;

    emitter.attach({
      clock,
      stack: { blocks: [] } as unknown as IRuntimeStack,
      script: { source: '', statements: [], getId: () => undefined } as unknown as WhiteboardScript,
    });
    emitter.emitSegmentFromResultMemory(block, 1);

    const emitted = emitter.getAll();
    expect(emitted).toHaveLength(2);
    expect(emitted[0]!.timeSpan.started).toBe(1_000);
    expect(emitted[0]!.timeSpan.ended).toBe(3_000);
    expect(emitted[1]!.timeSpan.started).toBe(3_000);
    expect(emitted[1]!.timeSpan.ended).toBe(7_000);
  });

  it('WW-105: ReportOutputBehavior records completed rounds honestly on user-abort or timer-expired', () => {
    const t0 = 1_700_000_000_000;
    const { nowProvider, advanceBy } = createSteppedNowProvider(t0);
    const content = '3 Rounds\n  10 Burpees';
    const parsed = new MdTimerRuntime().read(content);
    const factory = new RuntimeFactory(createCompiler(), nowProvider);
    const blockInput: ScriptBlock = {
      id: 'ww105-rounds',
      content,
      statements: parsed.statements,
      startLine: 0,
      endLine: 2,
      state: 'idle',
      version: 1,
      createdAt: t0,
    };
    const runtime = factory.createRuntime(blockInput);
    if (!runtime) throw new Error('Expected runtime');

    try {
      // Pop gate -> starts Round 1 of 3
      runtime.handle(new NextEvent(undefined, nowProvider));
      advanceBy(5_000);
      // Finish Round 1 -> starts Round 2 of 3
      runtime.handle(new NextEvent(undefined, nowProvider));
      advanceBy(3_000);
      // Abort while in Round 2 (only 1 round completed, not 3 and not 2)
      runtime.handle({ name: 'abort', timestamp: nowProvider.now(), data: {} });

      const outputs = runtime.getOutputStatements();
      const roundSegments = outputs.filter(
        (o) =>
          o.outputType === 'segment' &&
          o.metrics.toArray().some((m) => m.type === MetricType.CurrentRound),
      );
      // The enclosing Loop/Rounds block emits honest completedRounds (1 completed when aborted mid-Round 2).
      const roundsBlockSeg = roundSegments.find(
        (o) =>
          o.completionReason === 'user-abort' &&
          !o.metrics.toArray().some((m) => m.type === MetricType.Effort),
      );
      expect(roundsBlockSeg).toBeDefined();
      const roundMetric = roundsBlockSeg!.metrics
        .toArray()
        .find((m) => m.type === MetricType.CurrentRound);
      expect(roundMetric?.value).toBe(1);
      expect(roundMetric?.image).toBe('Completed 1 Round(s)');
    } finally {
      runtime.dispose();
    }
  });

  it('WW-105: aborting mid-Round 1 emits Completed 0 Round(s) and mid-Round 3 emits Completed 2 Round(s)', () => {
    const runAndAbortDuringRound = (abortDuringRound: 1 | 3 | 'complete') => {
      const t0 = 1_700_000_000_000;
      const { nowProvider, advanceBy } = createSteppedNowProvider(t0);
      const content = '3 Rounds\n  10 Burpees';
      const parsed = new MdTimerRuntime().read(content);
      const factory = new RuntimeFactory(createCompiler(), nowProvider);
      const blockInput: ScriptBlock = {
        id: `ww105-round-${abortDuringRound}`,
        content,
        statements: parsed.statements,
        startLine: 0,
        endLine: 2,
        state: 'idle',
        version: 1,
        createdAt: t0,
      };
      const runtime = factory.createRuntime(blockInput);
      if (!runtime) throw new Error('Expected runtime');

      try {
        // Pop WaitingToStart gate -> starts Round 1 of 3
        runtime.handle(new NextEvent(undefined, nowProvider));
        advanceBy(2_000);

        if (abortDuringRound === 1) {
          runtime.handle({ name: 'abort', timestamp: nowProvider.now(), data: {} });
        } else if (abortDuringRound === 3) {
          // Finish Round 1 -> Round 2
          runtime.handle(new NextEvent(undefined, nowProvider));
          advanceBy(2_000);
          // Finish Round 2 -> Round 3
          runtime.handle(new NextEvent(undefined, nowProvider));
          advanceBy(2_000);
          // Abort mid-Round 3 (2 rounds completed)
          runtime.handle({ name: 'abort', timestamp: nowProvider.now(), data: {} });
        } else {
          // Complete all 3 rounds normally
          runtime.handle(new NextEvent(undefined, nowProvider));
          advanceBy(2_000);
          runtime.handle(new NextEvent(undefined, nowProvider));
          advanceBy(2_000);
          runtime.handle(new NextEvent(undefined, nowProvider));
        }

        const outputs = runtime.getOutputStatements();
        const roundsBlockSeg = outputs.find(
          (o) =>
            o.outputType === 'segment' &&
            o.metrics.toArray().some((m) => m.type === MetricType.CurrentRound) &&
            !o.metrics.toArray().some((m) => m.type === MetricType.Effort),
        );
        expect(roundsBlockSeg).toBeDefined();
        return roundsBlockSeg!.metrics
          .toArray()
          .find((m) => m.type === MetricType.CurrentRound);
      } finally {
        runtime.dispose();
      }
    };

    const midRound1 = runAndAbortDuringRound(1);
    expect(midRound1?.value).toBe(0);
    expect(midRound1?.image).toBe('Completed 0 Round(s)');

    const midRound3 = runAndAbortDuringRound(3);
    expect(midRound3?.value).toBe(2);
    expect(midRound3?.image).toBe('Completed 2 Round(s)');

    const fullComplete = runAndAbortDuringRound('complete');
    expect(fullComplete?.value).toBe(3);
    expect(fullComplete?.image).toBe('Completed 3 Round(s)');
  });

  it('WW-105: split-group blocks apply earlyTermination to CurrentRoundMetric on user-abort and timer-expired', () => {
    const runSplitUnmount = (
      currentRound: number,
      totalRounds: number | undefined,
      completionReason: string,
    ) => {
      const pushedResults: Array<readonly unknown[]> = [];
      const group1 = MetricContainer.empty('split-rounds').add({
        type: MetricType.Rep,
        value: 10,
        origin: 'parser',
        image: '10',
      });
      const group2 = MetricContainer.empty('split-rounds').add({
        type: MetricType.Rep,
        value: 10,
        origin: 'parser',
        image: '10',
      });
      const now = new Date(10_000);
      const block = {
        key: { toString: () => 'split-rounds' },
        blockType: 'Rounds',
        label: '3 Rounds',
        completionReason,
        executionTiming: { startTime: new Date(5_000) },
        getMemoryByTag: (tag: string) => {
          if (tag === 'metric:display') return [{ metrics: group1 }, { metrics: group2 }];
          if (tag === 'metric:result') return [];
          return [];
        },
      } as unknown as IRuntimeBlock;

      const ctx = {
        block,
        clock: { currentDate: now },
        getMemoryByTag: (tag: string) => {
          if (tag === 'round') {
            return [{ metrics: [{ current: currentRound, total: totalRounds }] }];
          }
          if (tag === 'time') return [];
          return [];
        },
        pushMemory: (_tag: string, metrics: unknown[]) => {
          pushedResults.push(metrics);
        },
        updateMemory: () => {},
      } as unknown as IBehaviorContext;

      const behavior = new ReportOutputBehavior();
      behavior.onUnmount(ctx);
      return pushedResults;
    };

    const abortedR1 = runSplitUnmount(1, 3, 'user-abort');
    expect(abortedR1).toHaveLength(2);
    for (const group of abortedR1) {
      const roundMetric = (group as Array<{ type: string; value: number; image: string }>).find(
        (m) => m.type === MetricType.CurrentRound,
      );
      expect(roundMetric?.value).toBe(0);
      expect(roundMetric?.image).toBe('Completed 0 Round(s)');
    }

    const expiredR3 = runSplitUnmount(3, undefined, 'timer-expired');
    expect(expiredR3).toHaveLength(2);
    for (const group of expiredR3) {
      const roundMetric = (group as Array<{ type: string; value: number; image: string }>).find(
        (m) => m.type === MetricType.CurrentRound,
      );
      expect(roundMetric?.value).toBe(2);
      expect(roundMetric?.image).toBe('Completed 2 Round(s)');
    }
  });
});
