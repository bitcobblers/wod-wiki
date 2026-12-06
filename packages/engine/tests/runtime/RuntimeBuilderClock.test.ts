import { describe, it, expect, afterEach } from 'vitest';
import { MetricType } from '@bitcobblers/wod-wiki-core';
import { createParser } from '../../../lang/src/parser/parserInstance';
import { createCompiler } from '../../../lang/src/runtime/services/runtimeServices';
import { RuntimeBuilder, createRuntimeBuilder } from '../../../lang/src/runtime/compiler/RuntimeBuilder';
import { StartSessionAction } from '../../../lang/src/runtime/actions/stack/StartSessionAction';
import { NextEvent } from '../../../lang/src/runtime/events/NextEvent';
import { TickEvent } from '../../../lang/src/runtime/events/TickEvent';
import type { ScriptRuntime } from '../../../lang/src/runtime/ScriptRuntime';
import type { WhiteboardScript } from '../../../lang/src/parser/WhiteboardScript';

describe('RuntimeBuilder withNowProvider clock alignment', () => {
  const disposables: ScriptRuntime[] = [];

  afterEach(() => {
    while (disposables.length > 0) {
      disposables.pop()?.dispose();
    }
  });

  it('wires the custom INowProvider into RuntimeClock so clock and nowProvider agree', () => {
    let fakeMs = Date.parse('2026-06-01T10:00:00.000Z');
    const nowProvider = {
      now: () => new Date(fakeMs),
      nowMs: () => fakeMs,
    };

    const script = createParser().read('Timer: 0:10') as WhiteboardScript;
    const runtime = new RuntimeBuilder(script, createCompiler())
      .withNowProvider(nowProvider)
      .build();
    disposables.push(runtime);

    expect(runtime.nowProvider.nowMs()).toBe(fakeMs);
    expect(runtime.clock.nowMs()).toBe(fakeMs);
    expect(runtime.clock.currentDate.getTime()).toBe(fakeMs);

    fakeMs += 5_000;
    expect(runtime.clock.nowMs()).toBe(fakeMs);
    expect(runtime.clock.currentDate.getTime()).toBe(fakeMs);
  });

  it('keeps RuntimeClock and CountdownTimerBehavior expiration aligned when nowProvider is ahead of wall clock', () => {
    // Simulate accelerated clock 60s ahead of Date.now() — if RuntimeClock used
    // wallClockNow instead of the injected provider, span start would be 60s
    // behind nowProvider.nowMs() and the 6s countdown would expire immediately.
    let fakeMs = Date.now() + 60_000;
    const nowProvider = {
      now: () => new Date(fakeMs),
      nowMs: () => fakeMs,
    };

    const script = createParser().read('Timer: 0:06\n5 Burpees') as WhiteboardScript;
    const runtime = new RuntimeBuilder(script, createCompiler())
      .withNowProvider(nowProvider)
      .build();
    disposables.push(runtime);

    runtime.do(new StartSessionAction());
    // Advance past WaitingToStart into Timer: 0:06
    runtime.handle(new NextEvent(undefined, nowProvider));
    const timerBlockKey = runtime.stack.current?.key.toString();
    expect(runtime.stack.current?.label).toContain('0:06');

    // +400ms tick must NOT falsely expire the 6s countdown
    fakeMs += 400;
    runtime.handle(new TickEvent(undefined, nowProvider));
    expect(runtime.stack.current?.key.toString()).toBe(timerBlockKey);

    // +5,700ms (total 6,100ms) expires Timer: 0:06 naturally into 5 Burpees
    fakeMs += 5_700;
    runtime.handle(new TickEvent(undefined, nowProvider));
    expect(runtime.stack.current?.label?.toLowerCase()).toContain('burpees');

    const timerOut = runtime
      .getOutputStatements()
      .find((o) => o.outputType === 'segment' && o.sourceBlockKey === timerBlockKey);
    expect(timerOut).toBeDefined();
    const elapsed = timerOut!.metrics.find((m) => m.type === MetricType.Elapsed)?.value;
    expect(elapsed).toBe(6_100);
  });

  it('preserves withNowProvider through createRuntimeBuilder helper', () => {
    let fakeMs = Date.parse('2027-01-15T08:30:00.000Z');
    const nowProvider = {
      now: () => new Date(fakeMs),
      nowMs: () => fakeMs,
    };

    const script = createParser().read('10 Pushups') as WhiteboardScript;
    const runtime = createRuntimeBuilder(script, createCompiler())
      .withNowProvider(nowProvider)
      .build();
    disposables.push(runtime);

    expect(runtime.clock.nowMs()).toBe(fakeMs);
    fakeMs += 12_345;
    expect(runtime.clock.nowMs()).toBe(fakeMs);
  });
});
