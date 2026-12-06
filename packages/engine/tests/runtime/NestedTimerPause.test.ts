import { describe, it, expect, afterEach } from 'vitest';
import { MetricType } from '@bitcobblers/wod-wiki-core';
import type { IOutputStatement } from '@bitcobblers/wod-wiki-core';
import { ScriptRuntime } from '../../../lang/src/runtime/ScriptRuntime';
import { RuntimeStack } from '../../../lang/src/runtime/RuntimeStack';
import { EventBus } from '../../../lang/src/runtime/events/EventBus';
import { createMockClock } from '../../../lang/src/runtime/RuntimeClock';
import { createParser } from '../../../lang/src/parser/parserInstance';
import { createCompiler } from '../../../lang/src/runtime/services/runtimeServices';
import { StartSessionAction } from '../../../lang/src/runtime/actions/stack/StartSessionAction';
import { NextEvent } from '../../../lang/src/runtime/events/NextEvent';
import { TickEvent } from '../../../lang/src/runtime/events/TickEvent';
import { calculateElapsed } from '../../../lang/src/runtime/time/calculateElapsed';
import type { IRuntimeBlock } from '../../../lang/src/runtime/contracts/IRuntimeBlock';
import type { TimerState } from '../../../lang/src/runtime/memory/MemoryTypes';
import type { TimeSpan } from '../../../lang/src/runtime/models/TimeSpan';
import type { WhiteboardScript } from '../../../lang/src/parser/WhiteboardScript';

function readBlockTimer(block: IRuntimeBlock | undefined): TimerState | undefined {
  return block?.getMemoryByTag('time')[0]?.metrics[0]?.value as TimerState | undefined;
}

function isBlockTimerPaused(block: IRuntimeBlock | undefined): boolean {
  const timer = readBlockTimer(block);
  if (!timer || timer.spans.length === 0) return false;
  return timer.spans[timer.spans.length - 1].ended !== undefined;
}

function getMetricValue<T>(output: IOutputStatement, type: MetricType): T | undefined {
  return output.metrics.find((m) => m.type === type)?.value as T | undefined;
}

describe('Nested timer:pause / timer:resume across runtime stack', () => {
  const disposables: ScriptRuntime[] = [];

  afterEach(() => {
    while (disposables.length > 0) {
      disposables.pop()?.dispose();
    }
  });

  function boot(scriptText: string, startIso = '2026-01-01T12:00:00.000Z') {
    const script = createParser().read(scriptText) as WhiteboardScript;
    const clock = createMockClock(new Date(startIso));
    const nowProvider = {
      now: () => new Date(clock.currentDate.getTime()),
      nowMs: () => clock.currentDate.getTime(),
    };
    const runtime = new ScriptRuntime(
      script,
      createCompiler(),
      { stack: new RuntimeStack(), clock, eventBus: new EventBus() },
      {},
      nowProvider,
    );
    disposables.push(runtime);
    return { runtime, clock, nowProvider };
  }

  function dispatchTimerEvent(runtime: ScriptRuntime, name: 'timer:pause' | 'timer:resume') {
    runtime.handle({
      name,
      timestamp: runtime.clock.currentDate,
      data: {},
    });
  }

  it('pauses and resumes both SessionRoot and AMRAP when active block is a nested Effort', () => {
    const { runtime, clock, nowProvider } = boot('2:00 AMRAP\n  10 Pushups\n  10 Air Squats');
    const t0 = clock.nowMs();

    runtime.do(new StartSessionAction());
    // Pop WaitingToStart -> pushes AMRAP -> pushes 10 Pushups
    runtime.handle(new NextEvent(undefined, nowProvider));

    const sessionRoot = runtime.stack.blocks.find((b) => b.blockType === 'SessionRoot');
    const amrapBlock = runtime.stack.blocks.find((b) => b.blockType === 'AMRAP');
    const effortBlock = runtime.stack.current;
    expect(sessionRoot).toBeDefined();
    expect(amrapBlock).toBeDefined();
    expect(effortBlock?.blockType).toBe('effort');
    expect(runtime.stack.count).toBe(3);

    // Run 30s
    clock.advance(30_000);
    runtime.handle(new TickEvent(undefined, nowProvider));
    expect(calculateElapsed(readBlockTimer(sessionRoot)!, clock.nowMs())).toBe(30_000);
    expect(calculateElapsed(readBlockTimer(amrapBlock)!, clock.nowMs())).toBe(30_000);

    // Pause while nested in Effort
    dispatchTimerEvent(runtime, 'timer:pause');
    expect(isBlockTimerPaused(sessionRoot)).toBe(true);
    expect(isBlockTimerPaused(amrapBlock)).toBe(true);

    // Advance 180s (well past AMRAP's 120s cap) and tick repeatedly while paused
    for (let i = 0; i < 6; i++) {
      clock.advance(30_000);
      runtime.handle(new TickEvent(undefined, nowProvider));
    }
    expect(runtime.stack.count).toBe(3);
    expect(amrapBlock!.isComplete).toBe(false);
    expect(calculateElapsed(readBlockTimer(sessionRoot)!, clock.nowMs())).toBe(30_000);
    expect(calculateElapsed(readBlockTimer(amrapBlock)!, clock.nowMs())).toBe(30_000);

    // Resume at t0 + 210s
    dispatchTimerEvent(runtime, 'timer:resume');
    expect(isBlockTimerPaused(sessionRoot)).toBe(false);
    expect(isBlockTimerPaused(amrapBlock)).toBe(false);
    expect(readBlockTimer(sessionRoot)!.spans).toHaveLength(2);
    expect(readBlockTimer(amrapBlock)!.spans).toHaveLength(2);

    // Advance remaining 90s -> AMRAP expires cleanly (30s + 90s = 120s active)
    clock.advance(90_000);
    runtime.handle(new TickEvent(undefined, nowProvider));
    expect(runtime.stack.count).toBe(0);

    // Verify emitted Spans, Elapsed, and Total on unmount for AMRAP and SessionRoot
    const outputs = runtime.getOutputStatements().filter((o) => o.outputType === 'segment');
    const amrapOut = outputs.find((o) => o.sourceBlockKey === amrapBlock!.key.toString());
    const rootOut = outputs.find((o) => o.sourceBlockKey === sessionRoot!.key.toString());

    expect(amrapOut).toBeDefined();
    expect(rootOut).toBeDefined();

    const expectedSpans = [
      { started: t0, ended: t0 + 30_000 },
      { started: t0 + 210_000, ended: t0 + 300_000 },
    ];

    for (const out of [amrapOut!, rootOut!]) {
      expect(getMetricValue<number>(out, MetricType.Elapsed)).toBe(120_000);
      expect(getMetricValue<number>(out, MetricType.Total)).toBe(300_000);
      const spans = getMetricValue<TimeSpan[]>(out, MetricType.Spans);
      expect(spans).toHaveLength(2);
      expect(spans!.map((s) => ({ started: s.started, ended: s.ended }))).toEqual(expectedSpans);
    }
  });

  it('pauses and resumes SessionRoot, EMOM, and nested RestBlock together', () => {
    const { runtime, clock, nowProvider } = boot('(2) :60 EMOM\n  5 Pullups');
    const t0 = clock.nowMs();

    runtime.do(new StartSessionAction());
    runtime.handle(new NextEvent(undefined, nowProvider)); // WaitingToStart -> EMOM -> 5 Pullups

    // Complete 5 Pullups at +20s -> pushes 40s RestBlock
    clock.advance(20_000);
    runtime.handle(new NextEvent(undefined, nowProvider));

    const sessionRoot = runtime.stack.blocks.find((b) => b.blockType === 'SessionRoot');
    const emomBlock = runtime.stack.blocks.find((b) => b.blockType === 'EMOM');
    const restBlock = runtime.stack.current;
    expect(sessionRoot).toBeDefined();
    expect(emomBlock).toBeDefined();
    expect(restBlock?.blockType).toBe('Rest');

    // Run 10s into Rest (t0 + 30s)
    clock.advance(10_000);
    runtime.handle(new TickEvent(undefined, nowProvider));
    expect(calculateElapsed(readBlockTimer(restBlock)!, clock.nowMs())).toBe(10_000);
    expect(calculateElapsed(readBlockTimer(emomBlock)!, clock.nowMs())).toBe(30_000);
    expect(calculateElapsed(readBlockTimer(sessionRoot)!, clock.nowMs())).toBe(30_000);

    // Pause while in RestBlock -> all 3 timers must pause
    dispatchTimerEvent(runtime, 'timer:pause');
    expect(isBlockTimerPaused(restBlock)).toBe(true);
    expect(isBlockTimerPaused(emomBlock)).toBe(true);
    expect(isBlockTimerPaused(sessionRoot)).toBe(true);

    // Advance 120s while paused -> neither Rest nor EMOM expires
    clock.advance(120_000);
    runtime.handle(new TickEvent(undefined, nowProvider));
    expect(runtime.stack.current?.key.toString()).toBe(restBlock!.key.toString());
    expect(calculateElapsed(readBlockTimer(restBlock)!, clock.nowMs())).toBe(10_000);
    expect(calculateElapsed(readBlockTimer(emomBlock)!, clock.nowMs())).toBe(30_000);
    expect(calculateElapsed(readBlockTimer(sessionRoot)!, clock.nowMs())).toBe(30_000);

    // Resume at t0 + 150s -> all 3 timers open a second span
    dispatchTimerEvent(runtime, 'timer:resume');
    expect(isBlockTimerPaused(restBlock)).toBe(false);
    expect(isBlockTimerPaused(emomBlock)).toBe(false);
    expect(isBlockTimerPaused(sessionRoot)).toBe(false);

    // Advance 30s -> Rest completes (10s + 30s = 40s), EMOM starts round 2
    clock.advance(30_000);
    runtime.handle(new TickEvent(undefined, nowProvider));
    expect(runtime.stack.current?.blockType).toBe('effort');

    const restOut = runtime
      .getOutputStatements()
      .find((o) => o.outputType === 'segment' && o.sourceBlockKey === restBlock!.key.toString());
    expect(restOut).toBeDefined();
    expect(getMetricValue<number>(restOut!, MetricType.Elapsed)).toBe(40_000);
    expect(getMetricValue<number>(restOut!, MetricType.Total)).toBe(160_000);
    const restSpans = getMetricValue<TimeSpan[]>(restOut!, MetricType.Spans);
    expect(restSpans?.map((s) => ({ started: s.started, ended: s.ended }))).toEqual([
      { started: t0 + 20_000, ended: t0 + 30_000 },
      { started: t0 + 150_000, ended: t0 + 180_000 },
    ]);
  });

  it('pauses and resumes SessionRoot and timed child nested inside Rounds', () => {
    const { runtime, clock, nowProvider } = boot('(2)\n  :30 Plank');
    const t0 = clock.nowMs();

    runtime.do(new StartSessionAction());
    runtime.handle(new NextEvent(undefined, nowProvider)); // WaitingToStart -> Rounds -> :30 Plank

    const sessionRoot = runtime.stack.blocks.find((b) => b.blockType === 'SessionRoot');
    const roundsBlock = runtime.stack.blocks.find((b) => b.blockType === 'Rounds');
    const plankBlock = runtime.stack.current;
    expect(sessionRoot).toBeDefined();
    expect(roundsBlock).toBeDefined();
    expect(plankBlock?.blockType).toBe('Timer');

    // Run 10s, pause, wait 60s (past 30s cap), resume, run 20s
    clock.advance(10_000);
    dispatchTimerEvent(runtime, 'timer:pause');
    expect(isBlockTimerPaused(sessionRoot)).toBe(true);
    expect(isBlockTimerPaused(plankBlock)).toBe(true);

    clock.advance(60_000);
    runtime.handle(new TickEvent(undefined, nowProvider));
    expect(runtime.stack.current?.key.toString()).toBe(plankBlock!.key.toString());

    dispatchTimerEvent(runtime, 'timer:resume');
    clock.advance(20_000);
    runtime.handle(new TickEvent(undefined, nowProvider));

    // Round 1 Plank completed; Round 2 Plank is now active
    expect(runtime.stack.current?.key.toString()).not.toBe(plankBlock!.key.toString());
    expect(runtime.stack.current?.blockType).toBe('Timer');

    const plankOut = runtime
      .getOutputStatements()
      .find((o) => o.outputType === 'segment' && o.sourceBlockKey === plankBlock!.key.toString());
    expect(plankOut).toBeDefined();
    expect(getMetricValue<number>(plankOut!, MetricType.Elapsed)).toBe(30_000);
    expect(getMetricValue<number>(plankOut!, MetricType.Total)).toBe(90_000);
    const spans = getMetricValue<TimeSpan[]>(plankOut!, MetricType.Spans);
    expect(spans?.map((s) => ({ started: s.started, ended: s.ended }))).toEqual([
      { started: t0, ended: t0 + 10_000 },
      { started: t0 + 70_000, ended: t0 + 90_000 },
    ]);
  });

  it('ignores duplicate pause and resume events across nested timers', () => {
    const { runtime, clock, nowProvider } = boot('2:00 AMRAP\n  10 Pushups');

    runtime.do(new StartSessionAction());
    runtime.handle(new NextEvent(undefined, nowProvider));

    const sessionRoot = runtime.stack.blocks.find((b) => b.blockType === 'SessionRoot');
    const amrapBlock = runtime.stack.blocks.find((b) => b.blockType === 'AMRAP');

    clock.advance(15_000);
    dispatchTimerEvent(runtime, 'timer:pause');
    clock.advance(10_000);
    dispatchTimerEvent(runtime, 'timer:pause'); // duplicate pause -> no-op

    expect(readBlockTimer(sessionRoot)!.spans).toHaveLength(1);
    expect(readBlockTimer(amrapBlock)!.spans).toHaveLength(1);
    expect(calculateElapsed(readBlockTimer(sessionRoot)!, clock.nowMs())).toBe(15_000);
    expect(calculateElapsed(readBlockTimer(amrapBlock)!, clock.nowMs())).toBe(15_000);

    clock.advance(20_000);
    dispatchTimerEvent(runtime, 'timer:resume');
    clock.advance(5_000);
    dispatchTimerEvent(runtime, 'timer:resume'); // duplicate resume -> no-op

    expect(readBlockTimer(sessionRoot)!.spans).toHaveLength(2);
    expect(readBlockTimer(amrapBlock)!.spans).toHaveLength(2);
    expect(calculateElapsed(readBlockTimer(sessionRoot)!, clock.nowMs())).toBe(20_000);
    expect(calculateElapsed(readBlockTimer(amrapBlock)!, clock.nowMs())).toBe(20_000);
  });
});
