import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import type { QueryResult } from '@bitcobblers/wod-wiki-wql';
import { StackedBar } from '@bitcobblers/wod-wiki-ui';
import { MatrixCell, StateBar, VariantMatrix, WorkbenchStage } from '../testing/workbench';

const W0 = Date.parse('2026-09-28T00:00:00Z');
const WEEK = 7 * 86_400_000;

function makeStackedResult(weeks: number, unit = 'pts'): QueryResult {
  const mk = (vals: number[]) =>
    vals.slice(0, weeks).map((value, idx) => ({ ts: W0 + idx * WEEK, value }));
  return {
    parsed: {
      family: 'aggregate',
      raw: 'sum:tis{} by {intensity, week}',
      agg: 'sum',
      metric: 'tis',
      groupBy: ['intensity', 'week'],
    },
    unit,
    stages: { selected: 60, buckets: weeks, aggregated: weeks * 3, groups: 3 },
    matched: [],
    series: [
      { key: 'low', label: 'low', unit, points: mk([180, 210, 195, 225, 240, 215]) },
      { key: 'moderate', label: 'moderate', unit, points: mk([65, 55, 72, 60, 58, 70]) },
      { key: 'high', label: 'high', unit, points: mk([35, 42, 30, 48, 40, 44]) },
    ],
  } as unknown as QueryResult;
}

const EMPTY_RESULT: QueryResult = {
  parsed: { family: 'aggregate', raw: 'sum:tis{}', agg: 'sum', metric: 'tis', groupBy: [] },
  stages: { selected: 0, buckets: 0, aggregated: 0, groups: 0 },
  matched: [],
  series: [],
} as unknown as QueryResult;

interface StackedBarWorkbenchArgs {
  weeks: number;
  unit: string;
  empty: boolean;
}

const meta: Meta<typeof StackedBar> = {
  title: '2. Molecules/StackedBar',
  component: StackedBar,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
};

export default meta;

export const Workbench: StoryObj<StackedBarWorkbenchArgs> = {
  args: {
    weeks: 6,
    unit: 'pts',
    empty: false,
  },
  argTypes: {
    weeks: { control: { type: 'range', min: 2, max: 6, step: 1 } },
    unit: { control: 'text' },
    empty: { control: 'boolean' },
  },
  render: ({ weeks, unit, empty }) => (
    <WorkbenchStage
      title="StackedBar"
      description="Multi-series stacked bar chart ordering intensity tiers (low → moderate → high) over time buckets."
      maxWidth="lg"
      footer={
        <StateBar
          items={[
            { label: 'weeks', value: empty ? 0 : weeks },
            { label: 'unit', value: unit || '(none)' },
          ]}
        />
      }
    >
      <div className="h-64 w-full" data-testid="stacked-bar-stage">
        <StackedBar result={empty ? EMPTY_RESULT : makeStackedResult(weeks, unit)} unit={unit} />
      </div>
    </WorkbenchStage>
  ),
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="StackedBar States"
      description="Polarized 3-tier weekly load distribution vs empty fallback."
      columns={2}
    >
      <MatrixCell label="3-Tier Intensity Load (6w)" meta="low / moderate / high" align="stretch">
        <div className="h-60 w-full">
          <StackedBar result={makeStackedResult(6, 'pts')} unit="pts" />
        </div>
      </MatrixCell>
      <MatrixCell label="Empty Query Fallback" meta="series=[]" align="stretch">
        <div className="h-60 w-full">
          <StackedBar result={EMPTY_RESULT} />
        </div>
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const ChartRenderCheck: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => (
    <div className="h-64 w-[520px]" data-testid="stacked-bar-check">
      <StackedBar result={makeStackedResult(4, 'pts')} unit="pts" />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('stacked-bar-check')).toBeVisible();
    await expect(canvas.getByText('low')).toBeVisible();
    await expect(canvas.getByText('high')).toBeVisible();
  },
};
