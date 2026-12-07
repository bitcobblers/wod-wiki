import { afterEach, describe, expect, it } from 'vitest';
import { computeRowsRunSummary, selectSplitSegmentEvents } from '@bitcobblers/wod-wiki-wql';
import { DomainScenarioHarness, HARNESS_EPOCH } from '../harness/DomainScenarioHarness';

describe('WW-212 — 21-15-9 movement/rep/load attribution across splits, summary, and WQL', () => {
  let harness: DomainScenarioHarness;
  afterEach(() => harness?.dispose());

  it.each([
    ['unindented 21-15-9', '21-15-9\nThrusters 42.5 kg\nPull-ups'],
    ['indented 21-15-9', '21-15-9\n  Thrusters 42.5 kg\n  Pull-ups'],
    ['FOR TIME (21-15-9)', 'FOR TIME (21-15-9)\nThrusters 42.5 kg\nPull-ups'],
  ])('attributes 90 reps (45+45) and 1912.5 kg totalVolume for %s', async (_label, body) => {
    harness = await DomainScenarioHarness.create();
    const { note } = await harness.authorNote({
      id: 'ww212-fran',
      title: 'Fran 42.5kg',
      rawContent: `# Fran 42.5kg\n\n\`\`\`time\n${body}\n\`\`\`\n`,
    });

    const run = await harness.prepareAndRunSession({
      noteId: note.id,
      sessionId: 'sess-ww212-fran',
      startedAt: HARNESS_EPOCH,
      advances: [10_000],
      maxNexts: 30,
    });

    const splits = selectSplitSegmentEvents(run.events);
    expect(splits).toHaveLength(6);
    expect(splits.map((s) => s.effortSlug)).toEqual([
      'thrusters',
      'pull-ups',
      'thrusters',
      'pull-ups',
      'thrusters',
      'pull-ups',
    ]);
    const splitReps = splits.map((s) => s.metrics.find((m) => m.type === 'rep')?.value);
    expect(splitReps).toEqual([21, 21, 15, 15, 9, 9]);

    const summary = computeRowsRunSummary({
      resultId: run.sessionId,
      noteId: note.id,
      timestamp: HARNESS_EPOCH,
      events: run.events,
    });
    expect(summary.totalReps).toBe(90);
    expect(summary.totalVolume).toBeCloseTo(1912.5, 1);
    expect(summary.volumeUnit).toBe('kg');
    expect(summary.roundsCompleted).toBe(3);
    expect(summary.splitCount).toBe(6);

    const thrustersRollup = summary.movementRollup.find((m) => m.effortSlug === 'thrusters');
    const pullupsRollup = summary.movementRollup.find((m) => m.effortSlug === 'pull-ups');
    expect(thrustersRollup).toMatchObject({ splits: 3, totalReps: 45, volumeUnit: 'kg', bestWeight: 42.5 });
    expect(thrustersRollup?.totalVolume).toBeCloseTo(1912.5, 1);
    expect(pullupsRollup).toMatchObject({ splits: 3, totalReps: 45, totalVolume: 0 });

    const wqlReps = await harness.queryAggregate('sum:reps{}', { anchorNow: HARNESS_EPOCH + 120_000 });
    expect(wqlReps.error).toBeUndefined();
    expect(wqlReps.scalar).toBe(90);

    const wqlVol = await harness.queryAggregate('sum:totalVolume{} in kg', { anchorNow: HARNESS_EPOCH + 120_000 });
    expect(wqlVol.error).toBeUndefined();
    expect(wqlVol.scalar).toBeCloseTo(1912.5, 1);

    const wqlVolByEffort = await harness.queryAggregate('sum:totalVolume{} by {effort} in kg', { anchorNow: HARNESS_EPOCH + 120_000 });
    expect(wqlVolByEffort.error).toBeUndefined();
    expect(wqlVolByEffort.series).toHaveLength(1);
    expect(wqlVolByEffort.series[0]?.points[0]?.value).toBeCloseTo(1912.5, 1);
  });

  it('resolves catalog efforts (thruster + pull-up) cleanly for 21-15-9 unindented workout', async () => {
    harness = await DomainScenarioHarness.create();
    await harness.definePropertyNote({
      kind: 'effort',
      slug: 'thruster',
      label: 'Thruster',
      aliases: ['Thrusters'],
      baseAttributes: { discipline: 'strength', met: 8.0 },
    });
    await harness.definePropertyNote({
      kind: 'effort',
      slug: 'pull-up',
      label: 'Pull-up',
      aliases: ['Pull-ups'],
      baseAttributes: { discipline: 'gymnastics', met: 8.0 },
    });

    const { note } = await harness.authorNote({
      id: 'ww212-fran-catalog',
      title: 'Fran Catalog',
      rawContent: '# Fran Catalog\n\n```time\n21-15-9\nThrusters 42.5 kg\nPull-ups\n```\n',
    });

    const run = await harness.prepareAndRunSession({
      noteId: note.id,
      sessionId: 'sess-ww212-catalog',
      startedAt: HARNESS_EPOCH,
      advances: [10_000],
      maxNexts: 30,
    });

    const summary = computeRowsRunSummary({
      resultId: run.sessionId,
      noteId: note.id,
      timestamp: HARNESS_EPOCH,
      events: run.events,
    });
    expect(summary.totalReps).toBe(90);
    expect(summary.totalVolume).toBeCloseTo(1912.5, 1);

    const wqlReps = await harness.queryAggregate('sum:reps{}', { anchorNow: HARNESS_EPOCH + 120_000 });
    expect(wqlReps.scalar).toBe(90);

    const wqlRepsByEffort = await harness.queryAggregate('sum:reps{} by {effort}', { anchorNow: HARNESS_EPOCH + 120_000 });
    expect(wqlRepsByEffort.series.map((s) => [s.label, s.points[0]?.value]).sort()).toEqual([
      ['pull-up', 45],
      ['thruster', 45],
    ]);

    const wqlVol = await harness.queryAggregate('sum:totalVolume{} in kg', { anchorNow: HARNESS_EPOCH + 120_000 });
    expect(wqlVol.scalar).toBeCloseTo(1912.5, 1);
  });

  it('WW-212 / WW-200: attributes compound single-line "Rounds of 21-15-9\\n  Thrusters (42.5kg) and Pull-ups"', async () => {
    harness = await DomainScenarioHarness.create();
    await harness.definePropertyNote({
      kind: 'effort',
      slug: 'thruster',
      label: 'Thruster',
      aliases: ['Thrusters'],
      baseAttributes: { discipline: 'strength', met: 8.0 },
    });
    await harness.definePropertyNote({
      kind: 'effort',
      slug: 'pull-up',
      label: 'Pull-up',
      aliases: ['Pull-ups'],
      baseAttributes: { discipline: 'gymnastics', met: 8.0 },
    });

    const { note } = await harness.authorNote({
      id: 'ww212-fran-compound',
      title: 'Fran Compound',
      rawContent: '# Fran Compound\n\n```time\nRounds of 21-15-9\n  Thrusters (42.5kg) and Pull-ups\n```\n',
    });

    const run = await harness.prepareAndRunSession({
      noteId: note.id,
      sessionId: 'sess-ww212-compound',
      startedAt: HARNESS_EPOCH,
      advances: [10_000],
      maxNexts: 30,
    });

    const splits = selectSplitSegmentEvents(run.events);
    expect(splits).toHaveLength(6);
    expect(splits.map((s) => s.effortSlug)).toEqual([
      'thruster',
      'pull-up',
      'thruster',
      'pull-up',
      'thruster',
      'pull-up',
    ]);
    expect(
      splits.some(
        (s) =>
          s.effortSlug === 'and-pull-ups'
          || s.metrics.some((m) => m.type === 'effort' && typeof m.value === 'string' && /^and\b/i.test(m.value)),
      ),
    ).toBe(false);

    const summary = computeRowsRunSummary({
      resultId: run.sessionId,
      noteId: note.id,
      timestamp: HARNESS_EPOCH,
      events: run.events,
    });
    expect(summary.totalReps).toBe(90);
    expect(summary.totalVolume).toBeCloseTo(1912.5, 1);
    expect(summary.movementRollup.map((m) => m.effortSlug).sort()).toEqual(['pull-up', 'thruster']);

    const wqlReps = await harness.queryAggregate('sum:reps{}', { anchorNow: HARNESS_EPOCH + 120_000 });
    expect(wqlReps.scalar).toBe(90);

    const wqlRepsByEffort = await harness.queryAggregate('sum:reps{} by {effort}', { anchorNow: HARNESS_EPOCH + 120_000 });
    expect(wqlRepsByEffort.series.map((s) => [s.label, s.points[0]?.value]).sort()).toEqual([
      ['pull-up', 45],
      ['thruster', 45],
    ]);

    const wqlVol = await harness.queryAggregate('sum:totalVolume{} in kg', { anchorNow: HARNESS_EPOCH + 120_000 });
    expect(wqlVol.scalar).toBeCloseTo(1912.5, 1);
  });
});
