import { describe, expect, it } from 'vitest';
import {
  MetricContainer,
  MetricType,
  OutputStatement,
  type IOutputStatement,
} from '@bitcobblers/wod-wiki-core';
import {
  createRuntimeTrace,
  evaluateTraceAssertion,
  runRuntimeScenario,
} from '../../src/runtime-scenario';
import { extractPropertyRulesFromMeta } from '../../src/analytics/calc/shakeOutQueue';

function makeSegment(opts: {
  id?: number;
  blockType?: string;
  sourceBlockKey?: string;
  stackLevel?: number;
  completionReason?: string;
  started?: number;
  ended?: number;
  metrics?: Array<{
    type: MetricType | string;
    value?: unknown;
    origin?:
      | 'parser'
      | 'runtime'
      | 'analyzed'
      | 'analyzed-estimated'
      | 'user'
      | 'hinted'
      | 'diagnostic';
    unit?: string;
    image?: string;
    metadata?: Record<string, unknown>;
  }>;
}): IOutputStatement {
  const stmt = new OutputStatement({
    outputType: 'segment',
    timeSpan: { started: opts.started ?? 1000, ended: opts.ended ?? 2000 },
    sourceBlockKey: opts.sourceBlockKey ?? 'block-1',
    stackLevel: opts.stackLevel ?? 3,
    blockType: opts.blockType ?? 'Effort',
    completionReason: opts.completionReason,
    metrics: MetricContainer.empty('test').add(
      ...(opts.metrics ?? []).map((m) => ({
        type: m.type,
        value: m.value,
        origin: m.origin ?? 'parser',
        ...(m.unit ? { unit: m.unit } : {}),
        ...(m.image ? { image: m.image } : {}),
        ...(m.metadata ? { metadata: m.metadata } : {}),
      })),
    ),
  });
  if (opts.id !== undefined) {
    Object.defineProperty(stmt, 'id', { value: opts.id });
  }
  return stmt;
}

describe('RuntimeTrace fluent query & assertion API', () => {
  it('queries segments, analytics, system, compiler, and events from a real scenario run', () => {
    const note = extractPropertyRulesFromMeta(
      {
        'metrics.work': 'reps * resistance',
        'metrics.power': 'work / convert(elapsed, s)',
      },
      'note',
      'note-frontmatter',
    );

    const result = runRuntimeScenario({
      title: 'Strength + Bodyweight Trace',
      dialect: 'log',
      propertySources: [note],
      script: '5 Back Squat 100kg\n10 Pushups',
      steps: [
        { action: { kind: 'start' } },
        { action: { kind: 'next' } },
        { action: { kind: 'tick', ms: 1000 } },
        { action: { kind: 'next' } },
        { action: { kind: 'tick', ms: 5000 } },
        { action: { kind: 'next' } },
      ],
    });

    expect(result.status).toBe('pass');
    const { trace } = result;

    // Output streams captured
    expect(trace.segments().count()).toBeGreaterThanOrEqual(2);
    expect(trace.leafSegments().count()).toBe(2);
    expect(trace.analytics().count()).toBeGreaterThanOrEqual(1);
    expect(trace.system().count()).toBeGreaterThanOrEqual(1);
    expect(trace.events().count()).toBeGreaterThanOrEqual(1);
    expect(trace.compiler().count()).toBeGreaterThanOrEqual(0);

    // Chained segment metric assertions
    trace
      .leafSegments()
      .effort('Back Squat')
      .expectCount(1)
      .expectMetric(MetricType.Rep, { origin: 'parser', value: 5 })
      .expectMetric(MetricType.Resistance, { value: 100, unit: 'kg' })
      .expectMetric('work', { value: 500 })
      .expectMetric('power', { value: 500 })
      .expectMetric('calc.e1rm', { origin: 'calculated', approx: { target: 116.7, tolerance: 0.2 } })
      .expectNoDiagnostics();

    // Bodyweight segment carries Diagnostic for missing resistance
    trace
      .leafSegments()
      .effort('Pushups')
      .expectCount(1)
      .expectNoMetric('work')
      .expectDiagnostic({ target: 'work', missing: 'resistance' });

    // Summary analytics assertions
    trace.analytics().expectSummary('rep', { value: 15, unit: 'reps' });
    expect(trace.summary('rep')?.value).toBe(15);

    // Structural invariants pass
    trace.assertInvariants();
  });

  it('throws descriptive errors when fluent assertions fail', () => {
    const seg = makeSegment({
      metrics: [
        { type: MetricType.Effort, value: 'Pullups', origin: 'parser' },
        { type: MetricType.Rep, value: 5, origin: 'parser' },
      ],
    });
    const compilerOut = new OutputStatement({
      outputType: 'compiler',
      timeSpan: { started: 1000, ended: 1000 },
      sourceBlockKey: 'block-1',
      blockType: 'Effort',
      metrics: MetricContainer.empty('compiler'),
    });
    const trace = createRuntimeTrace({ outputs: [seg, compilerOut] });
    expect(trace.compiler().count()).toBe(1);

    expect(() => trace.segments().expectCount(2)).toThrow(/Expected 2 matching outputs, found 1/);
    expect(() => trace.segments().expectMetric('work')).toThrow(/Expected metric "work"/);
    expect(() => trace.segments().expectNoMetric(MetricType.Rep)).toThrow(/Expected no metric "rep"/);
    expect(() => trace.segments().expectDiagnostic({ missing: 'resistance' })).toThrow(
      /Expected diagnostic/,
    );
    expect(() => trace.analytics().expectSummary('Total Reps', { value: 99 })).toThrow(
      /Expected analytics summary "Total Reps"/,
    );
  });

  it('supports filtering by MetricOrigin including parser, runtime, calculated, user, hinted', () => {
    const seg = makeSegment({
      metrics: [
        { type: MetricType.Rep, value: 10, origin: 'parser' },
        { type: MetricType.Rep, value: 12, origin: 'user' },
        { type: MetricType.Elapsed, value: 30_000, origin: 'runtime' },
        { type: MetricType.Duration, value: undefined, origin: 'hinted' },
        { type: 'calc.e1rm', value: 120, origin: 'analyzed', unit: 'kg' },
      ],
    });
    const compilerOut = new OutputStatement({
      outputType: 'compiler',
      timeSpan: { started: 1000, ended: 1000 },
      sourceBlockKey: 'block-1',
      blockType: 'Effort',
      metrics: MetricContainer.empty('compiler'),
    });
    const trace = createRuntimeTrace({ outputs: [seg, compilerOut] });
    expect(trace.compiler().count()).toBe(1);

    expect(trace.segments().metrics({ type: MetricType.Rep, origin: 'parser' })).toHaveLength(1);
    expect(trace.segments().metrics({ type: MetricType.Rep, origin: 'user' })[0]?.numericValue).toBe(
      12,
    );
    expect(trace.segments().metrics({ type: MetricType.Elapsed, origin: 'runtime' })).toHaveLength(1);
    expect(trace.segments().metrics({ type: MetricType.Duration, origin: 'hinted' })).toHaveLength(1);
    expect(
      trace.segments().metrics({ type: 'calc.e1rm', origin: 'calculated' })[0]?.numericValue,
    ).toBe(120);
  });
});

describe('RuntimeTrace structural invariants', () => {
  it('detects duplicate output IDs', () => {
    const a = makeSegment({ id: 42 });
    const b = makeSegment({ id: 42 });
    const trace = createRuntimeTrace({ outputs: [a, b] });
    const codes = trace.invariants().map((v) => v.code);
    expect(codes).toContain('NO_DUPLICATE_OUTPUT_IDS');
    expect(() => trace.assertInvariants()).toThrow(/NO_DUPLICATE_OUTPUT_IDS/);
  });

  it('detects negative timeSpans and Spans', () => {
    const bad = makeSegment({
      started: 5000,
      ended: 1000,
      metrics: [{ type: MetricType.Spans, value: [{ started: 3000, ended: 2000 }], origin: 'runtime' }],
    });
    const trace = createRuntimeTrace({ outputs: [bad] });
    const violations = trace.invariants().filter((v) => v.code === 'NON_NEGATIVE_SPANS');
    expect(violations.length).toBeGreaterThanOrEqual(2);
  });

  it('detects negative Elapsed/Total and Elapsed > Total', () => {
    const bad = makeSegment({
      metrics: [
        { type: MetricType.Elapsed, value: 5000, origin: 'runtime' },
        { type: MetricType.Total, value: 3000, origin: 'runtime' },
      ],
    });
    const trace = createRuntimeTrace({ outputs: [bad] });
    expect(trace.invariants().map((v) => v.code)).toContain('NON_NEGATIVE_TIMING_METRICS');
  });

  it('detects leaf segment inside round container missing CurrentRoundMetric', () => {
    const container = makeSegment({
      blockType: 'EMOM',
      stackLevel: 2,
      sourceBlockKey: 'emom-1',
    });
    const leafMissingRound = makeSegment({
      blockType: 'Effort',
      stackLevel: 3,
      sourceBlockKey: 'effort-1',
    });
    const trace = createRuntimeTrace({ outputs: [container, leafMissingRound] });
    expect(trace.invariants().map((v) => v.code)).toContain('LEAF_IN_ROUND_HAS_CURRENT_ROUND');
  });

  it('detects non-idempotent finalizeAnalytics() and orphan segment block keys', () => {
    const orphan = makeSegment({ sourceBlockKey: '' });
    const trace = createRuntimeTrace({
      outputs: [orphan],
      finalizeIdempotent: false,
    });
    const codes = trace.invariants().map((v) => v.code);
    expect(codes).toContain('NO_ORPHAN_SEGMENT_BLOCK_KEYS');
    expect(codes).toContain('FINALIZE_IDEMPOTENT');
  });
});

describe('Compact string assertion language', () => {
  it('evaluates count, metric, origin, duration, unit, sum, diagnostic, and invariant expressions', () => {
    const result = runRuntimeScenario({
      title: 'EMOM Compact Assertions',
      dialect: 'time',
      script: '(2) :60 EMOM\n  5 Pullups',
      steps: [
        { action: { kind: 'start' } },
        { action: { kind: 'next' } },
        { action: { kind: 'tick', ms: 60_000 } },
        { action: { kind: 'tick', ms: 60_000 } },
      ],
    });

    const { trace } = result;
    expect(evaluateTraceAssertion(trace, 'invariants').passed).toBe(true);
    expect(evaluateTraceAssertion(trace, 'segments[effort="Pullups" round=1].rep == 5').passed).toBe(
      true,
    );
    expect(evaluateTraceAssertion(trace, 'segments[effort="Pullups"].sum(rep) == 10').passed).toBe(
      true,
    );
    expect(
      evaluateTraceAssertion(trace, 'segments[effort="Pullups" round=1].elapsed == 1:00').passed,
    ).toBe(true);
    expect(
      evaluateTraceAssertion(trace, 'segments[effort="Pullups" round=1].spans.count >= 1').passed,
    ).toBe(true);
    expect(evaluateTraceAssertion(trace, 'segments.no-diagnostics').passed).toBe(true);
    expect(evaluateTraceAssertion(trace, 'diagnostics.count == 0').passed).toBe(true);
    expect(evaluateTraceAssertion(trace, 'analytics[metric="rep"] == 10 reps').passed).toBe(true);

    // Failing assertions produce structured expected/actual
    const fail = evaluateTraceAssertion(trace, 'segments[effort="Pullups"].sum(rep) == 99');
    expect(fail.passed).toBe(false);
    expect(fail.expected).toBe('== 99');
    expect(fail.actual).toBe('10');

    // Invalid scope reports cleanly
    const badScope = evaluateTraceAssertion(trace, 'bogus.count == 1');
    expect(badScope.passed).toBe(false);
  });
});
