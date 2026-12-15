import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import type { QueryResult } from '@bitcobblers/wod-wiki-wql';
import { ZoneDistribution } from '@bitcobblers/wod-wiki-ui';
import { MatrixCell, StateBar, VariantMatrix, WorkbenchStage } from '../testing/workbench';

const T0 = Date.parse('2026-10-24T10:00:00Z');

function makeZoneResult(low: number, mod: number, high: number): QueryResult {
  return {
    parsed: {
      family: 'aggregate',
      raw: 'sum:tis{} by {intensity}',
      agg: 'sum',
      metric: 'tis',
      groupBy: ['intensity'],
    },
    unit: 'pts',
    stages: { selected: 36, buckets: 1, aggregated: 3, groups: 3 },
    matched: [],
    series: [
      { key: 'low', label: 'low', unit: 'pts', points: [{ ts: T0, value: low }] },
      { key: 'moderate', label: 'moderate', unit: 'pts', points: [{ ts: T0, value: mod }] },
      { key: 'high', label: 'high', unit: 'pts', points: [{ ts: T0, value: high }] },
    ],
  } as unknown as QueryResult;
}

interface ZoneDistributionWorkbenchArgs {
  low: number;
  moderate: number;
  high: number;
  targets: string;
}

const meta: Meta<typeof ZoneDistribution> = {
  title: '2. Molecules/ZoneDistribution',
  component: ZoneDistribution,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
  },
};

export default meta;

export const Workbench: StoryObj<ZoneDistributionWorkbenchArgs> = {
  args: {
    low: 72,
    moderate: 18,
    high: 10,
    targets: '70 20 10',
  },
  argTypes: {
    low: { control: { type: 'range', min: 0, max: 100, step: 2 } },
    moderate: { control: { type: 'range', min: 0, max: 100, step: 2 } },
    high: { control: { type: 'range', min: 0, max: 100, step: 2 } },
    targets: { control: 'text', description: 'Space-separated target split (e.g. "70 20 10" or "80 0 20")' },
  },
  render: ({ low, moderate, high, targets }) => (
    <WorkbenchStage
      title="ZoneDistribution"
      description="Actual vs target polarized training intensity split across Low, Moderate, and High zones."
      maxWidth="md"
      footer={
        <StateBar
          items={[
            { label: 'actual', value: `${low}/${moderate}/${high}` },
            { label: 'targets', value: targets, tone: 'primary' },
          ]}
        />
      }
    >
      <ZoneDistribution
        result={makeZoneResult(low, moderate, high)}
        attributes={{ targets }}
        unit="pts"
      />
    </WorkbenchStage>
  ),
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="ZoneDistribution Profiles"
      description="Polarized 80/0/20, pyramidal 70/20/10, and threshold-heavy skew."
      columns={2}
    >
      <MatrixCell label="Polarized 80/0/20 (On Target)" meta='targets="80 0 20"' align="stretch">
        <ZoneDistribution result={makeZoneResult(81, 2, 17)} attributes={{ targets: '80 0 20' }} />
      </MatrixCell>
      <MatrixCell label="Pyramidal 70/20/10" meta='targets="70 20 10"' align="stretch">
        <ZoneDistribution result={makeZoneResult(68, 22, 10)} attributes={{ targets: '70 20 10' }} />
      </MatrixCell>
      <MatrixCell label="Threshold-Heavy Skew" meta="high moderate zone" align="stretch">
        <ZoneDistribution result={makeZoneResult(35, 45, 20)} attributes={{ targets: '80 0 20' }} />
      </MatrixCell>
      <MatrixCell label="Empty State" meta="result=undefined" align="stretch">
        <ZoneDistribution result={undefined} />
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const ZoneLabelsCheck: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => (
    <ZoneDistribution result={makeZoneResult(70, 20, 10)} attributes={{ targets: '70 20 10' }} />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('Low / Aerobic')).toBeVisible();
    await expect(canvas.getByText('Moderate / Tempo')).toBeVisible();
    await expect(canvas.getByText('High / Anaerobic')).toBeVisible();
  },
};
