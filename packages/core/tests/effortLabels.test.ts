import { describe, expect, it } from 'vitest';
import {
  MetricType,
  extractEffortLabels,
  formatEffortLabel,
  joinEffortLabels,
  normalizeEffortLabelFragment,
  resolveSplitEffortLabel,
  type IMetric,
} from '../src';

describe('effortLabels (WW-200)', () => {
  it('normalizes dangling leading conjunctions and slug fragments', () => {
    expect(normalizeEffortLabelFragment('and Pull-ups')).toBe('Pull-ups');
    expect(normalizeEffortLabelFragment('& Pull-ups')).toBe('Pull-ups');
    expect(normalizeEffortLabelFragment('+ Pull-ups')).toBe('Pull-ups');
    expect(normalizeEffortLabelFragment('and-pull-ups', { fromSlug: true })).toBe('Pull Ups');
    expect(normalizeEffortLabelFragment('kb-swing', { fromSlug: true })).toBe('KB Swing');
    expect(normalizeEffortLabelFragment('Thrusters')).toBe('Thrusters');
  });

  it('preserves compound effort labels across mixed ownership layers', () => {
    const metrics: IMetric[] = [
      { type: MetricType.Effort, value: 'Thrusters', image: 'Thrusters', origin: 'parser', metadata: { effortSlug: 'thruster' } },
      { type: MetricType.Effort, value: 'and Pull-ups', image: 'and Pull-ups', origin: 'runtime', metadata: { effortSlug: 'and-pull-ups' } },
    ];

    expect(extractEffortLabels(metrics, { excludeStructural: true })).toEqual([
      'Thrusters',
      'and Pull-ups',
    ]);
    expect(
      resolveSplitEffortLabel({
        metrics,
        effortSlug: 'and-pull-ups',
        fallback: 'Split 1',
      }),
    ).toBe('Thrusters and Pull-ups');
  });

  it('deduplicates case-variant and conjunction-variant repeated effort labels', () => {
    const metrics: IMetric[] = [
      { type: MetricType.Effort, value: 'Thrusters', image: 'Thrusters', origin: 'parser' },
      { type: MetricType.Effort, value: 'thrusters', image: 'thrusters', origin: 'runtime' },
      { type: MetricType.Effort, value: 'and Pull-ups', image: 'and Pull-ups', origin: 'parser' },
      { type: MetricType.Effort, value: 'Pull-ups', image: 'Pull-ups', origin: 'dialect' },
    ];

    expect(extractEffortLabels(metrics, { excludeStructural: true })).toEqual([
      'Thrusters',
      'and Pull-ups',
    ]);
    expect(formatEffortLabel(metrics, { excludeStructural: true })).toBe('Thrusters and Pull-ups');
  });

  it('strips dangling leading conjunctions on single surviving metric or slug fallback', () => {
    expect(
      resolveSplitEffortLabel({
        metrics: [
          { type: MetricType.Effort, value: 'and Pull-ups', image: 'and Pull-ups', origin: 'runtime' },
        ],
        fallback: 'Split 1',
      }),
    ).toBe('Pull-ups');

    expect(
      resolveSplitEffortLabel({
        metrics: [],
        effortSlug: 'and-pull-ups',
        fallback: 'Split 1',
      }),
    ).toBe('Pull Ups');

    expect(joinEffortLabels(['+ Box Jumps'])).toBe('Box Jumps');
  });

  it('excludes structural containers and respects explicit suppressors', () => {
    const structuralOnly: IMetric[] = [
      { type: MetricType.Effort, value: 'AMRAP', image: 'AMRAP', origin: 'parser' },
      { type: MetricType.Effort, value: '3 Rounds of', image: '3 Rounds of', origin: 'parser' },
    ];
    expect(extractEffortLabels(structuralOnly, { excludeStructural: true })).toEqual([]);
    expect(
      resolveSplitEffortLabel({
        metrics: structuralOnly,
        effortSlug: 'amrap',
        fallback: 'Split 2',
      }),
    ).toBe('Split 2');

    const suppressed: IMetric[] = [
      { type: MetricType.Effort, value: 'Thrusters', image: 'Thrusters', origin: 'parser' },
      { type: MetricType.Effort, value: '', origin: 'user', action: 'suppress' },
    ];
    expect(extractEffortLabels(suppressed, { excludeStructural: true })).toEqual([]);
    expect(
      resolveSplitEffortLabel({
        metrics: suppressed,
        fallback: 'Split 3',
      }),
    ).toBe('Split 3');
  });

  it('humanizes slug-only effort metrics when image is absent', () => {
    expect(
      resolveSplitEffortLabel({
        metrics: [{ type: MetricType.Effort, value: 'pull-ups', origin: 'parser' }],
        effortSlug: 'pull-ups',
        fallback: 'Split 1',
      }),
    ).toBe('Pull Ups');

    expect(
      resolveSplitEffortLabel({
        metrics: [
          { type: MetricType.Effort, value: 'thruster', origin: 'parser' },
          { type: MetricType.Effort, value: 'and-pull-ups', origin: 'parser' },
        ],
        fallback: 'Split 2',
      }),
    ).toBe('Thruster and Pull Ups');
  });
});
