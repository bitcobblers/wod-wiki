import { describe, expect, it } from 'vitest';
import { MetricType } from '@bitcobblers/wod-wiki-core';
import {
  formatActionToken,
  formatRuntimeScenarioMarkdown,
  parseActionToken,
  parseRuntimeScenarioMarkdown,
  runRuntimeScenario,
} from '../../src/runtime-scenario';
import { extractPropertyRulesFromMeta } from '../../src/analytics/calc/shakeOutQueue';

describe('RuntimeScenario runner & Markdown codec', () => {
  it('parses and formats pause, resume, abort, and finalize actions', () => {
    for (const token of ['start', 'next', 'pause', 'resume', 'abort', 'finalize']) {
      const parsed = parseActionToken(token);
      expect(parsed.kind).toBe(token);
      expect(formatActionToken(parsed)).toBe(token);
    }
  });

  it('round-trips dialect, tags, vo2max, ## Properties, step assertions, and ## Assertions', () => {
    const md = [
      '---',
      'title: "Full Codec Round-Trip"',
      'dialect: log',
      'sport: crossfit',
      'tags: strength, barbell',
      'vo2max: 52',
      '---',
      '',
      'Scenario description.',
      '',
      '## Properties',
      '',
      '### note: note-frontmatter',
      '- metrics.work: reps * resistance',
      '- summaries.total-work: sum(work)',
      '',
      '## Script',
      '',
      '```log',
      '5 Back Squat 100kg',
      '```',
      '',
      '## Timeline',
      '',
      '### 0. start — Boot',
      '- depth: 2',
      '',
      '### 1. next — Start set',
      '- status: running',
      '',
      '### 2. pause — Pause clock',
      '- status: paused',
      '',
      '### 3. resume — Resume clock',
      '- status: running',
      '',
      '### 4. tick 2s — Work for 2s',
      '- clock: 2s',
      '',
      '### 5. next — Complete set',
      '- depth: 0',
      '- status: completed',
      '- assert: segments[effort="Back Squat"].work == 500',
      '',
      '### 6. finalize — Flush analytics',
      '- depth: 0',
      '',
      '## Assertions',
      '',
      '- invariants',
      '- segments[effort="Back Squat"].work == 500',
      '',
    ].join('\n');

    const scenario = parseRuntimeScenarioMarkdown(md, 'round-trip.md');
    expect(scenario.dialect).toBe('log');
    expect(scenario.sport).toBe('crossfit');
    expect(scenario.tags).toEqual(['strength', 'barbell']);
    expect(scenario.userProfile).toEqual({ vo2max: 52 });
    expect(scenario.propertySources).toHaveLength(1);
    expect(scenario.propertySources![0]!.metrics).toEqual({ work: 'reps * resistance' });
    expect(scenario.propertySources![0]!.summaries).toEqual({ 'total-work': 'sum(work)' });
    expect(scenario.assertions).toEqual([
      'invariants',
      'segments[effort="Back Squat"].work == 500',
    ]);

    const formatted = formatRuntimeScenarioMarkdown(scenario);
    const reparsed = parseRuntimeScenarioMarkdown(formatted, 'round-trip-2.md');
    expect(reparsed).toEqual(scenario);

    const result = runRuntimeScenario(scenario);
    expect(result.status).toBe('pass');
    expect(result.finalizedAnalytics.length).toBeGreaterThan(0);
    expect(result.telemetry).toBeDefined();
  });

  it('accepts ## Metrics as an alias for ## Assertions and infers dialect: log from ```log fence', () => {
    const md = [
      '---',
      'title: "Log Fence Inference"',
      '---',
      '',
      '## Script',
      '',
      '```log',
      '10 Pushups',
      '```',
      '',
      '## Timeline',
      '',
      '### 0. start',
      '### 1. next',
      '### 2. tick 5s',
      '### 3. next',
      '',
      '## Metrics',
      '',
      '- invariants',
      '- analytics[metric="rep"] == 10 reps',
      '',
    ].join('\n');

    const scenario = parseRuntimeScenarioMarkdown(md, 'alias.md');
    expect(scenario.dialect).toBe('log');
    expect(scenario.assertions).toEqual(['invariants', 'analytics[metric="rep"] == 10 reps']);

    const result = runRuntimeScenario(scenario);
    expect(result.status).toBe('pass');
  });

  it('always calls finalizeAnalytics() at completion and proves finalize idempotency', () => {
    const result = runRuntimeScenario({
      title: 'Auto-Finalize Without Explicit Step',
      dialect: 'time',
      script: '10 Pushups',
      steps: [
        { action: { kind: 'start' } },
        { action: { kind: 'next' } },
        { action: { kind: 'tick', ms: 10_000 } },
        { action: { kind: 'next' } },
      ],
    });

    expect(result.status).toBe('pass');
    expect(result.finalizedAnalytics.length).toBeGreaterThan(0);
    expect(result.trace.finalizeIdempotent).toBe(true);
    expect(result.outputs.filter((o) => o.outputType === 'analytics')).toHaveLength(
      result.finalizedAnalytics.length,
    );
    expect(result.telemetry).toBeDefined();
    result.trace.assertInvariants();
  });

  it('wires propertySources, tags, and userProfile into AnalyticsEngine and reports scenario assertion diffs on failure', () => {
    const note = extractPropertyRulesFromMeta(
      { 'metrics.work': 'reps * resistance' },
      'note',
      'note-frontmatter',
    );

    const result = runRuntimeScenario({
      title: 'Failing Assertion Reporting',
      dialect: 'log',
      tags: ['strength'],
      userProfile: { vo2max: 48 },
      propertySources: [note],
      script: '5 Back Squat 100kg',
      steps: [
        { action: { kind: 'start' } },
        { action: { kind: 'next' } },
        { action: { kind: 'tick', ms: 2000 } },
        { action: { kind: 'next' } },
      ],
      assertions: [
        'segments[effort="Back Squat"].work == 500',
        'segments[effort="Back Squat"].work == 999',
      ],
    });

    expect(result.status).toBe('fail');
    expect(result.passedChecks).toBe(1);
    expect(result.failedChecks).toBe(1);
    expect(result.assertionDiffs).toHaveLength(1);
    expect(result.assertionDiffs[0]!.expression).toBe(
      'segments[effort="Back Squat"].work == 999',
    );
    expect(result.trace.segments().metrics({ type: MetricType.Rep })[0]?.numericValue).toBe(5);
  });
});
