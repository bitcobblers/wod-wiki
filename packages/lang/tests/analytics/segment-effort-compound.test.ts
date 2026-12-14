import { describe, expect, it } from 'vitest';
import {
  MetricContainer,
  MetricType,
  OutputStatement,
  type IMetric,
} from '@bitcobblers/wod-wiki-core';
import {
  EFFORT_DATA_METRIC_TYPE,
  extractAllEffortData,
} from '../../src/analytics/effortResolution';
import { segmentEffort } from '../../src/analytics/calc/engine';
import type { IEffort, ResolvedEffort } from '../../src/effort-registry/types';

function makeResolvedEffort(slug: string, label: string): ResolvedEffort {
  const effort = {
    slug,
    label,
    aliases: [],
    baseAttributes: { met: 7, discipline: 'mixed', disciplineFactor: 1.0, intensityTier: 'high' },
    registrySource: 'bundled',
  } as unknown as IEffort;
  return {
    effort,
    definition: effort,
    slug,
    label,
    met: 7,
    baseAttributes: effort.baseAttributes,
    discipline: 'mixed',
    disciplineFactor: 1.0,
    intensityTier: 'high',
    modifiers: {},
    registrySource: 'bundled',
    resolvedFrom: 'bundled',
    isEstimated: false,
  };
}

function makeSegment(metrics: IMetric[]): OutputStatement {
  return new OutputStatement({
    outputType: 'segment',
    isLeaf: true,
    timeSpan: { started: 0, ended: 30_000 },
    sourceBlockKey: 'seg-compound',
    stackLevel: 1,
    metrics: MetricContainer.from(metrics),
  });
}

describe('compound segmentEffort & extractAllEffortData (WW-200)', () => {
  it('extractAllEffortData collects deduplicated resolved efforts in statement order', () => {
    const thruster = makeResolvedEffort('thruster', 'Thruster');
    const pullUp = makeResolvedEffort('pull-up', 'Pull-Up');
    const metrics: IMetric[] = [
      { type: EFFORT_DATA_METRIC_TYPE, value: thruster, image: 'Thruster', origin: 'analyzed' },
      { type: EFFORT_DATA_METRIC_TYPE, value: pullUp, image: 'Pull-Up', origin: 'analyzed' },
      { type: EFFORT_DATA_METRIC_TYPE, value: thruster, image: 'Thruster', origin: 'analyzed' },
    ];

    const all = extractAllEffortData(metrics);
    expect(all.map((d) => d.resolved.slug)).toEqual(['thruster', 'pull-up']);
  });

  it('segmentEffort returns full compound label and leading slug without effort-data enrichment', () => {
    const output = makeSegment([
      { type: MetricType.Effort, value: 'Thrusters', image: 'Thrusters', origin: 'parser' },
      { type: MetricType.Resistance, value: { amount: 42.5, units: 'kg' }, image: '42.5kg', origin: 'parser' },
      { type: MetricType.Effort, value: 'and Pull-ups', image: 'and Pull-ups', origin: 'parser' },
    ]);

    const effort = segmentEffort(output);
    expect(effort.label).toBe('Thrusters and Pull-ups');
    expect(effort.slug).toBe('thrusters');
    expect(effort.label).not.toBe('and Pull-ups');
    expect(effort.slug).not.toBe('and-pull-ups');
  });

  it('segmentEffort returns full compound label and leading resolved slug with effort-data enrichment', () => {
    const thruster = makeResolvedEffort('thruster', 'Thruster');
    const pullUp = makeResolvedEffort('pull-up', 'Pull-Up');
    const output = makeSegment([
      { type: MetricType.Effort, value: 'Thrusters', image: 'Thrusters', origin: 'parser' },
      { type: EFFORT_DATA_METRIC_TYPE, value: thruster, image: 'Thruster', origin: 'analyzed' },
      { type: MetricType.Effort, value: 'and Pull-ups', image: 'and Pull-ups', origin: 'parser' },
      { type: EFFORT_DATA_METRIC_TYPE, value: pullUp, image: 'Pull-Up', origin: 'analyzed' },
    ]);

    const effort = segmentEffort(output);
    expect(effort.slug).toBe('thruster');
    expect(effort.label).toBe('Thrusters and Pull-ups');
  });

  it('segmentEffort strips dangling leading conjunction if only trailing synthetic effort-data survives', () => {
    const trailingSynthetic = makeResolvedEffort('and-pull-ups', 'and Pull-ups');
    const output = makeSegment([
      { type: MetricType.Effort, value: 'Thrusters', image: 'Thrusters', origin: 'parser' },
      { type: MetricType.Effort, value: 'and Pull-ups', image: 'and Pull-ups', origin: 'parser' },
      { type: EFFORT_DATA_METRIC_TYPE, value: trailingSynthetic, image: 'and Pull-ups', origin: 'analyzed-estimated' },
    ]);

    const effort = segmentEffort(output);
    expect(effort.slug).toBe('thrusters');
    expect(effort.label).toBe('Thrusters and Pull-ups');
  });
});
