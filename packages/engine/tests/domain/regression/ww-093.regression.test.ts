import { afterEach, describe, expect, it } from 'vitest';
import { prepareJournalSessionRun } from '../../../src';
import { DomainScenarioHarness, HARNESS_EPOCH } from '../../harness/DomainScenarioHarness';

describe('WW-093 — volume vs bar load and session store count reconciliation', () => {
  let harness: DomainScenarioHarness;
  afterEach(() => harness?.dispose());

  it('computes totalVolume as load * reps (1912.5 kg), not bar load (42.5 kg), for 21-15-9 Thrusters 42.5 kg', async () => {
    harness = await DomainScenarioHarness.create();
    const { note } = await harness.authorNote({
      id: 'ww093-thrusters',
      title: 'WW093 Volume Probe',
      rawContent: '# WW093 Volume Probe\n\n```time\n21-15-9\n  Thrusters 42.5 kg\n```\n',
    });

    await harness.prepareAndRunSession({
      noteId: note.id,
      sessionId: 'sess-ww093-vol',
      startedAt: HARNESS_EPOCH,
      advances: [10_000],
      maxNexts: 16,
    });

    const vol = await harness.queryAggregate('sum:totalVolume{} in kg', { anchorNow: HARNESS_EPOCH + 60_000 });
    expect(vol.error).toBeUndefined();
    // 45 reps * 42.5 kg = 1912.5 kg; must never be confused with the 42.5 kg bar load or double-counted (3825).
    expect(vol.scalar).toBeCloseTo(42.5 * 45, 1);

    const reps = await harness.queryAggregate('sum:reps{}', { anchorNow: HARNESS_EPOCH + 60_000 });
    expect(reps.error).toBeUndefined();
    // Must not double-count detail + grouped reps (90 vs 45).
    expect(reps.scalar).toBe(45);
  });

  it('WW-212: computes totalVolume = 1912.5 kg and reps = 45 for prose "Rounds of 21 / 15 / 9" Thrusters 42.5 kg', async () => {
    harness = await DomainScenarioHarness.create();
    const { note } = await harness.authorNote({
      id: 'ww212-prose-rounds',
      title: 'WW212 Prose Rounds Probe',
      rawContent: [
        '# WW212 Prose Rounds Probe',
        '',
        '```time',
        'Rounds of 21',
        '  Thrusters 42.5 kg',
        'Rounds of 15',
        '  Thrusters 42.5 kg',
        'Rounds of 9',
        '  Thrusters 42.5 kg',
        '```',
      ].join('\n'),
    });

    await harness.prepareAndRunSession({
      noteId: note.id,
      sessionId: 'sess-ww212-prose',
      startedAt: HARNESS_EPOCH,
      advances: [10_000],
      maxNexts: 16,
    });

    const reps = await harness.queryAggregate('sum:reps{}', { anchorNow: HARNESS_EPOCH + 60_000 });
    expect(reps.error).toBeUndefined();
    expect(reps.scalar).toBe(45);

    const vol = await harness.queryAggregate('sum:totalVolume{} in kg', { anchorNow: HARNESS_EPOCH + 60_000 });
    expect(vol.error).toBeUndefined();
    expect(vol.scalar).toBeCloseTo(1912.5, 1);
  });

  it('reconciles :session{} run count with sessions store including in-progress rows', async () => {
    harness = await DomainScenarioHarness.create();
    const { note } = await harness.authorNote({
      id: 'ww093-count',
      title: 'WW093 Count Probe',
      rawContent: '# WW093 Count Probe\n\n```time\nTimer: 0:06\n5 Burpees\n```\n',
    });

    await harness.prepareAndRunSession({
      noteId: note.id,
      sessionId: 'sess-ww093-a',
      startedAt: HARNESS_EPOCH,
      advances: [6_000],
    });
    await harness.prepareAndRunSession({
      noteId: note.id,
      sessionId: 'sess-ww093-b',
      startedAt: HARNESS_EPOCH + 20_000,
      advances: [6_000],
    });

    // Simulate a halted in-progress session row persisted in storage.
    const prepared = await prepareJournalSessionRun(harness.storage, {
      noteId: note.id,
      sessionId: 'sess-ww093-c',
      startedAt: HARNESS_EPOCH + 40_000,
    });
    await harness.storage.readwrite('sessions').put({
      ...prepared.session,
      status: 'in-progress',
      endTime: HARNESS_EPOCH + 45_000,
      duration: 5_000,
      completed: false,
    });

    const storeCount = (await harness.storage.readonly('sessions').getAll()).length;
    expect(storeCount).toBe(3);

    const findRes = (await harness.queryWql(':session{}')) as { runs?: Array<{ resultId: string }> };
    expect(findRes.runs ?? []).toHaveLength(storeCount);
  });
});
