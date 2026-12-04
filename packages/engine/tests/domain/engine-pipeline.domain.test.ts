import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MetricType } from '@bitcobblers/wod-wiki-core';
import { resetTestingVocabulary } from '@bitcobblers/wod-wiki-core/testing';
import { wodSessionRunHeadlessTool } from '../../src/agent/tools/sessionTools';
import type { AgentToolContext } from '../../src/agent/types';
import { DomainScenarioHarness, HARNESS_EPOCH } from '../harness/DomainScenarioHarness';

function numericMetricValue(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value && typeof value === 'object') {
    const rec = value as Record<string, unknown>;
    if (typeof rec.amount === 'number' && Number.isFinite(rec.amount)) return rec.amount;
    if (typeof rec.value === 'number' && Number.isFinite(rec.value)) return rec.value;
    if (typeof rec.current === 'number' && Number.isFinite(rec.current)) return rec.current;
  }
  return undefined;
}

describe('Domain — End-to-End Engine Pipeline (Parser -> Runtime -> Analytics -> Storage -> WQL)', () => {
  let harness: DomainScenarioHarness;

  beforeEach(() => resetTestingVocabulary());
  afterEach(async () => {
    await harness?.dispose();
  });

  // ── 1. Timer (`time`): AMRAP ───────────────────────────────────────────────

  it('runs a timed AMRAP through parser, runtime, analytics, finalizeAnalytics, SqlStorage, and WQL', async () => {
    harness = await DomainScenarioHarness.create();

    const note = await harness.authorNote({
      id: 'note-pipeline-amrap',
      title: 'Pipeline AMRAP 3',
      rawContent: [
        '# Pipeline AMRAP 3',
        '',
        '```time',
        '3:00 AMRAP',
        '  10 Pushups',
        '  15 Air Squats',
        '```',
        '',
      ].join('\n'),
    });

    // Complete 2 full rounds (10+15 twice = 50 reps), finish 10 Pushups in round 3 (60 reps),
    // then let the 3:00 timecap expire via `tick` while on Air Squats.
    const run = await harness.prepareAndRunSession({
      noteId: note.note.id,
      sessionId: 'sess-pipeline-amrap',
      startedAt: HARNESS_EPOCH,
      steps: [
        // Round 1: Pushups (30s) -> Air Squats (30s)
        { kind: 'next', advanceMs: 30_000 },
        { kind: 'next', advanceMs: 30_000 },
        // Round 2: Pushups (30s) -> Air Squats (30s)
        { kind: 'next', advanceMs: 30_000 },
        { kind: 'next', advanceMs: 30_000 },
        // Round 3: Pushups (30s), then timecap expires at 3:00 (30s tick)
        { kind: 'next', advanceMs: 30_000 },
        { kind: 'tick', ms: 30_000 },
      ],
    });

    expect(run.session.completed).toBe(true);
    expect(run.session.duration).toBe(180_000);

    // Runtime-emitted segment records carry Elapsed, Spans, CurrentRound, Rep, and MetricOrigin.
    const segments = run.outputs.filter((o) => o.outputType === 'segment');
    const repSegments = segments.filter((s) =>
      s.metrics.rawMetrics.some((m) => m.type === MetricType.Rep),
    );
    expect(repSegments.length).toBeGreaterThanOrEqual(5);

    for (const seg of repSegments) {
      const raw = seg.metrics.rawMetrics;
      const elapsed = raw.find((m) => m.type === MetricType.Elapsed);
      const spans = raw.find((m) => m.type === MetricType.Spans);
      const round = raw.find((m) => m.type === MetricType.CurrentRound);
      const rep = raw.find((m) => m.type === MetricType.Rep);

      expect(elapsed).toBeDefined();
      expect(numericMetricValue(elapsed?.value)).toBeGreaterThan(0);
      expect(spans).toBeDefined();
      expect(Array.isArray(spans?.value) && (spans!.value as unknown[]).length).toBeGreaterThan(0);
      expect(round).toBeDefined();
      expect(rep).toBeDefined();
      expect(rep?.origin).toBeDefined();
    }

    // Finalized analytics summary outputs & summary EventRecords were materialized.
    expect(run.summaryOutputs.length).toBeGreaterThan(0);
    expect(run.summaryOutputs.every((o) => o.outputType === 'analytics')).toBe(true);
    expect(run.eventRows.length).toBeGreaterThan(0);
    expect(run.summaryRows.length).toBeGreaterThan(0);
    expect(run.eventRows.every((e) => e.grain === 'event')).toBe(true);
    expect(run.summaryRows.every((e) => e.grain === 'summary')).toBe(true);

    // WQL user-level queries over SqlStorage.
    const anchorNow = HARNESS_EPOCH + 600_000;
    const totalReps = await harness.queryAggregate('sum:reps{result:sess-pipeline-amrap}', {
      anchorNow,
    });
    expect(totalReps.scalar).toBeGreaterThanOrEqual(60);
    expect(totalReps.coverage).toBeDefined();
    expect(totalReps.coverage!.detailPopulations).toBeGreaterThan(0);
    expect(totalReps.coverage!.insufficientScopes).toHaveLength(0);

    const byRound = await harness.queryAggregate(
      'sum:reps{result:sess-pipeline-amrap} by {round}',
      { anchorNow },
    );
    expect(byRound.series).toHaveLength(1);
    expect(byRound.series[0]!.axisDimension).toBe('round');
    expect(byRound.series[0]!.points.length).toBeGreaterThanOrEqual(3);

    const byEffort = await harness.queryAggregate(
      'sum:reps{result:sess-pipeline-amrap} by {effort}',
      { anchorNow },
    );
    expect(byEffort.series.length).toBeGreaterThanOrEqual(2);
    expect(
      byEffort.series.reduce((sum, s) => sum + (s.points[0]?.value ?? 0), 0),
    ).toBeGreaterThanOrEqual(60);
  });

  // ── 2. Timer (`time`): EMOM with injected rest ─────────────────────────────

  it('runs a timed EMOM with fast work completion + injected rest intervals and verifies spans, rounds, and WQL', async () => {
    harness = await DomainScenarioHarness.create();

    const note = await harness.authorNote({
      id: 'note-pipeline-emom',
      title: 'Pipeline EMOM 3',
      rawContent: [
        '# Pipeline EMOM 3',
        '',
        '```time',
        '(3) :60 EMOM',
        '  12 Kettlebell Swings 24kg',
        '```',
        '',
      ].join('\n'),
    });

    // Each minute: finish 12 swings in 20s (`next`), then rest 40s (`tick`) until interval resets.
    const run = await harness.prepareAndRunSession({
      noteId: note.note.id,
      sessionId: 'sess-pipeline-emom',
      startedAt: HARNESS_EPOCH,
      steps: [
        // Minute 1
        { kind: 'next', advanceMs: 20_000 },
        { kind: 'tick', ms: 40_000 },
        // Minute 2
        { kind: 'next', advanceMs: 20_000 },
        { kind: 'tick', ms: 40_000 },
        // Minute 3
        { kind: 'next', advanceMs: 20_000 },
        { kind: 'tick', ms: 40_000 },
      ],
    });

    expect(run.session.completed).toBe(true);
    expect(run.session.duration).toBe(180_000);

    const segments = run.outputs.filter((o) => o.outputType === 'segment');
    const workSegments = segments.filter((s) =>
      s.metrics.rawMetrics.some((m) => m.type === MetricType.Rep),
    );
    const restSegments = segments.filter(
      (s) =>
        s.sourceBlockKey.toLowerCase().includes('rest') ||
        s.metrics.rawMetrics.some(
          (m) => m.type === MetricType.Label && String(m.value).toLowerCase().includes('rest'),
        ),
    );

    expect(workSegments).toHaveLength(3);
    expect(restSegments.length).toBeGreaterThanOrEqual(2);

    // Every work segment has 20s elapsed, spans, round 1..3, 12 reps, and 24 kg resistance.
    const roundsSeen = workSegments.map((s) =>
      numericMetricValue(s.metrics.rawMetrics.find((m) => m.type === MetricType.CurrentRound)?.value),
    );
    expect(roundsSeen).toEqual([1, 2, 3]);

    for (const seg of workSegments) {
      const raw = seg.metrics.rawMetrics;
      expect(numericMetricValue(raw.find((m) => m.type === MetricType.Elapsed)?.value)).toBe(20_000);
      expect(raw.find((m) => m.type === MetricType.Spans)).toBeDefined();
      expect(numericMetricValue(raw.find((m) => m.type === MetricType.Rep)?.value)).toBe(12);
      expect(numericMetricValue(raw.find((m) => m.type === MetricType.Resistance)?.value)).toBe(24);
    }

    // Injected rest segments carry ~40s elapsed and spans.
    for (const rest of restSegments) {
      const raw = rest.metrics.rawMetrics;
      expect(numericMetricValue(raw.find((m) => m.type === MetricType.Elapsed)?.value)).toBe(40_000);
      expect(raw.find((m) => m.type === MetricType.Spans)).toBeDefined();
    }

    // Finalized analytics summaries persisted alongside segment rows.
    expect(run.summaryOutputs.length).toBeGreaterThan(0);
    expect(run.summaryRows.length).toBeGreaterThan(0);

    const anchorNow = HARNESS_EPOCH + 600_000;
    const totalReps = await harness.queryAggregate('sum:reps{result:sess-pipeline-emom}', {
      anchorNow,
    });
    expect(totalReps.scalar).toBe(36);
    expect(totalReps.coverage?.detailPopulations).toBeGreaterThan(0);

    const totalVolume = await harness.queryAggregate(
      'sum:totalVolume{result:sess-pipeline-emom} in kg',
      { anchorNow },
    );
    expect(totalVolume.scalar).toBeCloseTo(36 * 24, 1);

    const byRound = await harness.queryAggregate(
      'sum:reps{result:sess-pipeline-emom} by {round}',
      { anchorNow },
    );
    expect(byRound.series).toHaveLength(1);
    expect(byRound.series[0]!.axisDimension).toBe('round');
    expect(byRound.series[0]!.points).toHaveLength(3);
    for (const pt of byRound.series[0]!.points) {
      expect(pt.value).toBe(12);
    }
  });

  // ── 3. Timer (`time`): For Time multi-round movements with load & reps ─────

  it('runs a multi-round For Time workout with load and reps through analytics, persistence, and WQL', async () => {
    harness = await DomainScenarioHarness.create();

    const note = await harness.authorNote({
      id: 'note-pipeline-fortime',
      title: 'Pipeline For Time',
      rawContent: [
        '# Pipeline For Time',
        '',
        '```time',
        '3 Rounds',
        '  10 Thrusters 95lb',
        '  10 Pull-Ups',
        '```',
        '',
      ].join('\n'),
    });

    const run = await harness.prepareAndRunSession({
      noteId: note.note.id,
      sessionId: 'sess-pipeline-fortime',
      startedAt: HARNESS_EPOCH,
      steps: [
        // Round 1
        { kind: 'next', advanceMs: 25_000 },
        { kind: 'next', advanceMs: 20_000 },
        // Round 2 (includes a pause/resume mid-movement)
        { kind: 'advance', ms: 10_000 },
        { kind: 'pause' },
        { kind: 'advance', ms: 5_000 },
        { kind: 'resume' },
        { kind: 'next', advanceMs: 15_000 },
        { kind: 'next', advanceMs: 20_000 },
        // Round 3
        { kind: 'next', advanceMs: 25_000 },
        { kind: 'next', advanceMs: 20_000 },
      ],
    });

    expect(run.session.completed).toBe(true);

    const segments = run.outputs.filter((o) => o.outputType === 'segment');
    const thrusterSegments = segments.filter((s) =>
      s.metrics.rawMetrics.some((m) => m.type === MetricType.Resistance),
    );
    expect(thrusterSegments).toHaveLength(3);

    for (const seg of thrusterSegments) {
      const raw = seg.metrics.rawMetrics;
      const rep = raw.find((m) => m.type === MetricType.Rep);
      const res = raw.find((m) => m.type === MetricType.Resistance);
      expect(numericMetricValue(rep?.value)).toBe(10);
      expect(numericMetricValue(res?.value)).toBe(95);
      expect(raw.find((m) => m.type === MetricType.Elapsed)).toBeDefined();
      expect(raw.find((m) => m.type === MetricType.Spans)).toBeDefined();
      expect(raw.find((m) => m.type === MetricType.CurrentRound)).toBeDefined();
    }

    expect(run.summaryOutputs.length).toBeGreaterThan(0);
    expect(run.summaryRows.length).toBeGreaterThan(0);

    const anchorNow = HARNESS_EPOCH + 600_000;
    const totalReps = await harness.queryAggregate('sum:reps{result:sess-pipeline-fortime}', {
      anchorNow,
    });
    expect(totalReps.scalar).toBe(60);
    expect(totalReps.coverage?.detailPopulations).toBeGreaterThan(0);
    expect(totalReps.coverage?.ignoredDuplicates.length).toBeGreaterThanOrEqual(0);

    const totalVolume = await harness.queryAggregate(
      'sum:totalVolume{result:sess-pipeline-fortime} in lb',
      { anchorNow },
    );
    expect(totalVolume.scalar).toBeCloseTo(30 * 95, 1);

    const maxE1rm = await harness.queryAggregate(
      'max:calc.e1rm{result:sess-pipeline-fortime} in lb',
      { anchorNow },
    );
    // Epley: 95 * (1 + 10/30) = 126.67 lb
    expect(maxE1rm.scalar).toBeCloseTo(95 * (1 + 10 / 30), 0);

    const byEffort = await harness.queryAggregate(
      'sum:reps{result:sess-pipeline-fortime} by {effort}',
      { anchorNow },
    );
    expect(byEffort.series).toHaveLength(2);
    for (const entry of byEffort.series) {
      expect(entry.points[0]?.value).toBe(30);
    }

    const byRound = await harness.queryAggregate(
      'sum:reps{result:sess-pipeline-fortime} by {round}',
      { anchorNow },
    );
    expect(byRound.series).toHaveLength(1);
    expect(byRound.series[0]!.axisDimension).toBe('round');
    expect(byRound.series[0]!.points).toHaveLength(3);
    for (const pt of byRound.series[0]!.points) {
      expect(pt.value).toBe(20);
    }
  });

  // ── 4. Log (`log`): Strength 5x5 Back Squat @ 100 kg ───────────────────────

  it('runs a log-dialect strength session (5x5 Back Squat @ 100 kg) through analytics, persistence, and WQL', async () => {
    harness = await DomainScenarioHarness.create();

    const note = await harness.authorNote({
      id: 'note-pipeline-log-squat',
      title: 'Back Squat 5x5',
      rawContent: [
        '# Back Squat 5x5',
        '',
        '```log',
        '5x5 Back Squat @ 100 kg',
        '```',
        '',
      ].join('\n'),
    });

    // Confirm block dialect parsed as 'log'
    const revision = await harness.storage
      .readonly('block_revisions')
      .get([note.note.id, note.blockIndex[0]!.blockId, 1]);
    expect(revision?.dialect).toBe('log');

    const run = await harness.prepareAndRunSession({
      noteId: note.note.id,
      sessionId: 'sess-pipeline-log-squat',
      startedAt: HARNESS_EPOCH,
      steps: [
        { kind: 'next', advanceMs: 15_000 },
        { kind: 'next', advanceMs: 15_000 },
        { kind: 'next', advanceMs: 15_000 },
        { kind: 'next', advanceMs: 15_000 },
        { kind: 'next', advanceMs: 15_000 },
      ],
    });

    expect(run.session.completed).toBe(true);

    // 5 leaf set segments, each carrying Rep=5, Resistance=100 kg, CurrentRound=1..5,
    // Elapsed=15000ms, Spans, and Tier-1 calc.e1rm.
    const segments = run.outputs.filter((o) => o.outputType === 'segment');
    const setSegments = segments.filter(
      (s) =>
        s.metrics.rawMetrics.some((m) => m.type === MetricType.Rep) &&
        s.metrics.rawMetrics.some((m) => m.type === MetricType.Resistance),
    );
    expect(setSegments).toHaveLength(5);

    const rounds = setSegments.map((s) =>
      numericMetricValue(s.metrics.rawMetrics.find((m) => m.type === MetricType.CurrentRound)?.value),
    );
    expect(rounds).toEqual([1, 2, 3, 4, 5]);

    for (const seg of setSegments) {
      const raw = seg.metrics.rawMetrics;
      expect(numericMetricValue(raw.find((m) => m.type === MetricType.Rep)?.value)).toBe(5);
      expect(numericMetricValue(raw.find((m) => m.type === MetricType.Resistance)?.value)).toBe(100);
      expect(numericMetricValue(raw.find((m) => m.type === MetricType.Elapsed)?.value)).toBe(15_000);
      expect(raw.find((m) => m.type === MetricType.Spans)).toBeDefined();

      const e1rm = raw.find((m) => m.type === 'calc.e1rm');
      expect(e1rm).toBeDefined();
      expect(e1rm?.origin).toBe('analyzed');
      // Epley: 100 * (1 + 5/30) = 116.67 kg
      expect(numericMetricValue(e1rm?.value)).toBeCloseTo(100 * (1 + 5 / 30), 1);
    }

    // Finalized Tier-2 summary outputs & persisted summary EventRecords.
    expect(run.summaryOutputs.length).toBeGreaterThan(0);
    expect(run.summaryRows.length).toBeGreaterThan(0);

    // WQL user-level queries over SqlStorage.
    const anchorNow = HARNESS_EPOCH + 600_000;
    const totalReps = await harness.queryAggregate('sum:reps{result:sess-pipeline-log-squat}', {
      anchorNow,
    });
    expect(totalReps.scalar).toBe(25);
    expect(totalReps.coverage?.detailPopulations).toBeGreaterThan(0);
    expect(totalReps.coverage?.insufficientScopes).toHaveLength(0);

    const totalVolume = await harness.queryAggregate(
      'sum:totalVolume{result:sess-pipeline-log-squat} in kg',
      { anchorNow },
    );
    expect(totalVolume.scalar).toBeCloseTo(2500, 1);

    const maxE1rm = await harness.queryAggregate(
      'max:calc.e1rm{result:sess-pipeline-log-squat} in kg',
      { anchorNow },
    );
    expect(maxE1rm.scalar).toBeCloseTo(100 * (1 + 5 / 30), 0);

    const byRound = await harness.queryAggregate(
      'sum:reps{result:sess-pipeline-log-squat} by {round}',
      { anchorNow },
    );
    expect(byRound.series).toHaveLength(1);
    expect(byRound.series[0]!.axisDimension).toBe('round');
    expect(byRound.series[0]!.points).toHaveLength(5);
    for (const pt of byRound.series[0]!.points) {
      expect(pt.value).toBe(5);
    }

    const byEffort = await harness.queryAggregate(
      'sum:reps{result:sess-pipeline-log-squat} by {effort}',
      { anchorNow },
    );
    expect(byEffort.series).toHaveLength(1);
    expect(byEffort.series[0]!.points[0]?.value).toBe(25);
  });

  // ── 5. Log (`log`): Property-Note-backed workout (Shake-Out -> Storage -> WQL) ──

  it('flows Note frontmatter Metric Shake-Out rules and summaries through runtime, SqlStorage, and WQL', async () => {
    harness = await DomainScenarioHarness.create();

    const note = await harness.authorNote({
      id: 'note-pipeline-prop-log',
      title: 'Barbell Power Session',
      rawContent: [
        '---',
        'title: Barbell Power Session',
        'metrics.work: reps * resistance',
        'metrics.power: work / convert(elapsed, s)',
        'summaries.totalWork: sum(work)',
        '---',
        '',
        '# Barbell Power Session',
        '',
        '```log',
        '5 Back Squat 100kg',
        '5 Deadlift 120kg',
        '```',
        '',
      ].join('\n'),
    });

    const run = await harness.prepareAndRunSession({
      noteId: note.note.id,
      sessionId: 'sess-pipeline-prop-log',
      startedAt: HARNESS_EPOCH,
      steps: [
        { kind: 'next', advanceMs: 5_000 }, // 5 * 100 = 500 work, 500 / 5s = 100 power
        { kind: 'next', advanceMs: 5_000 }, // 5 * 120 = 600 work, 600 / 5s = 120 power
      ],
    });

    expect(run.session.completed).toBe(true);

    // Verify shake-out metrics landed on runtime segment outputs with calculated/analyzed origin.
    const segments = run.outputs.filter((o) => o.outputType === 'segment');
    const workSegments = segments.filter((s) =>
      s.metrics.rawMetrics.some((m) => m.type === 'work'),
    );
    expect(workSegments).toHaveLength(2);

    const workValues = workSegments.map((s) =>
      numericMetricValue(s.metrics.rawMetrics.find((m) => m.type === 'work')?.value),
    );
    const powerValues = workSegments.map((s) =>
      numericMetricValue(s.metrics.rawMetrics.find((m) => m.type === 'power')?.value),
    );
    expect(workValues).toEqual([500, 600]);
    expect(powerValues).toEqual([100, 120]);

    // Verify frontmatter summary `totalWork` materialized into finalized analytics & summaryRows.
    const totalWorkSummary = run.summaryRows.find((row) =>
      row.metrics.some((m) => m.type === 'totalWork' || m.metadata?.canonicalKey === 'totalWork'),
    );
    expect(totalWorkSummary).toBeDefined();
    const totalWorkMetric = totalWorkSummary!.metrics.find(
      (m) => m.type === 'totalWork' || m.metadata?.canonicalKey === 'totalWork',
    );
    expect(numericMetricValue(totalWorkMetric?.value)).toBeCloseTo(1100, 1);

    // Verify persisted segment EventRecords carry shaken-out metrics and WQL queries them cleanly.
    const anchorNow = HARNESS_EPOCH + 600_000;
    const sumReps = await harness.queryAggregate('sum:reps{result:sess-pipeline-prop-log}', {
      anchorNow,
    });
    expect(sumReps.scalar).toBe(10);

    const sumVolume = await harness.queryAggregate(
      'sum:totalVolume{result:sess-pipeline-prop-log} in kg',
      { anchorNow },
    );
    expect(sumVolume.scalar).toBeCloseTo(1100, 1);

    const maxE1rm = await harness.queryAggregate(
      'max:calc.e1rm{result:sess-pipeline-prop-log} in kg',
      { anchorNow },
    );
    // Max across Back Squat (100*(1+5/30)=116.67) and Deadlift (120*(1+5/30)=140)
    expect(maxE1rm.scalar).toBeCloseTo(140, 0);

    const sumWork = await harness.queryAggregate('sum:work{result:sess-pipeline-prop-log}', {
      anchorNow,
    });
    expect(sumWork.scalar).toBeCloseTo(1100, 1);
    expect(sumWork.coverage?.detailPopulations).toBeGreaterThan(0);
  });

  // ── 6. Headless Agent Tool (`wodSessionRunHeadlessTool`) ───────────────────

  it('materializes finalized analytics summaries and note property rules in wodSessionRunHeadlessTool', async () => {
    harness = await DomainScenarioHarness.create();

    const note = await harness.authorNote({
      id: 'note-headless-prop',
      title: 'Headless Property Squat',
      rawContent: [
        '---',
        'title: Headless Property Squat',
        'metrics.work: reps * resistance',
        'summaries.totalWork: sum(work)',
        '---',
        '',
        '# Headless Property Squat',
        '',
        '```log',
        '3x5 Back Squat @ 100 kg',
        '```',
        '',
      ].join('\n'),
    });

    const ctx: AgentToolContext = {
      storage: harness.storage,
      queryService: harness.queryService,
      surface: 'cli',
    };

    const res = await wodSessionRunHeadlessTool.execute(
      {
        noteId: note.note.id,
        stepAdvanceMs: 5_000,
      },
      ctx,
    );

    expect(res.completed).toBe(true);
    expect(res.eventCount).toBeGreaterThan(0);
    expect(res.summaryCount).toBeGreaterThan(0);

    const persisted = (await harness.storage.readonly('events').getAll()).filter(
      (e) => e.resultId === res.sessionId,
    );
    const summaryRows = persisted.filter((e) => e.grain === 'summary');
    expect(summaryRows.length).toBeGreaterThan(0);

    const totalWorkRow = summaryRows.find((r) =>
      r.metrics.some((m) => m.type === 'totalWork' || m.metadata?.canonicalKey === 'totalWork'),
    );
    expect(totalWorkRow).toBeDefined();
    const totalWorkMetric = totalWorkRow!.metrics.find(
      (m) => m.type === 'totalWork' || m.metadata?.canonicalKey === 'totalWork',
    );
    expect(numericMetricValue(totalWorkMetric?.value)).toBeCloseTo(1500, 1);

    // WQL reads the headless session cleanly.
    const totalVolume = await harness.queryAggregate(
      `sum:totalVolume{result:${res.sessionId}} in kg`,
      { anchorNow: Date.now() + 600_000 },
    );
    expect(totalVolume.scalar).toBeCloseTo(1500, 1);
  });

  // ── 7. Abort step: partial session drains stack, finalizes analytics, persists ──

  it('handles mid-workout abort via steps, materializes partial-session summaries, and answers WQL', async () => {
    harness = await DomainScenarioHarness.create();

    const note = await harness.authorNote({
      id: 'note-pipeline-abort',
      title: 'Aborted Strength Session',
      rawContent: [
        '# Aborted Strength Session',
        '',
        '```log',
        '5x5 Back Squat @ 100 kg',
        '```',
        '',
      ].join('\n'),
    });

    const run = await harness.prepareAndRunSession({
      noteId: note.note.id,
      sessionId: 'sess-pipeline-abort',
      startedAt: HARNESS_EPOCH,
      steps: [
        { kind: 'next', advanceMs: 12_000 }, // Set 1 complete (5 reps)
        { kind: 'next', advanceMs: 12_000 }, // Set 2 complete (5 reps)
        { kind: 'advance', ms: 4_000 },      // Partial time in Set 3
        { kind: 'abort' },
      ],
    });

    expect(run.session.completed).toBe(false);
    expect(run.session.status).toBe('partial');
    expect(run.summaryOutputs.length).toBeGreaterThan(0);
    expect(run.eventRows.length).toBeGreaterThan(0);
    expect(run.summaryRows.length).toBeGreaterThan(0);

    const sumReps = await harness.queryAggregate('sum:reps{result:sess-pipeline-abort}', {
      anchorNow: HARNESS_EPOCH + 600_000,
    });
    expect(sumReps.scalar).toBeGreaterThanOrEqual(10);
    expect(sumReps.coverage?.detailPopulations).toBeGreaterThan(0);
  });
});
