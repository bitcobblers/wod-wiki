import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import type { QueryResult } from '@bitcobblers/wod-wiki-wql';
import { WqlBars } from '@bitcobblers/wod-wiki-ui';
import { MatrixCell, StateBar, VariantMatrix, WorkbenchStage } from '../testing/workbench';

const W0 = Date.parse('2026-09-28T00:00:00Z');
const WEEK = 7 * 86_400_000;

const CATEGORY_RESULT: QueryResult = {
  parsed: {
    family: 'aggregate',
    raw: 'sum:totalVolume{} by {effort}',
    agg: 'sum',
    metric: 'totalVolume',
    groupBy: ['effort'],
  },
  unit: 'lb',
  stages: { selected: 45, buckets: 1, aggregated: 4, groups: 4 },
  matched: [],
  series: [
    { key: 'squat', label: 'Back Squat', unit: 'lb', points: [{ ts: W0, value: 24500 }] },
    { key: 'deadlift', label: 'Deadlift', unit: 'lb', points: [{ ts: W0, value: 19800 }] },
    { key: 'thruster', label: 'Thruster', unit: 'lb', points: [{ ts: W0, value: 12400 }] },
    { key: 'swing', label: 'KB Swing', unit: 'lb', points: [{ ts: W0, value: 9600 }] },
  ],
} as unknown as QueryResult;

const TIME_BARS_RESULT: QueryResult = {
  parsed: {
    family: 'aggregate',
    raw: 'sum:totalVolume{} by {week}',
    agg: 'sum',
    metric: 'totalVolume',
    groupBy: ['week'],
  },
  unit: 'lb',
  stages: { selected: 45, buckets: 4, aggregated: 4, groups: 1 },
  matched: [],
  series: [
    {
      key: 'totalVolume',
      label: 'Total Volume',
      unit: 'lb',
      points: [
        { ts: W0, value: 14200 },
        { ts: W0 + WEEK, value: 18500 },
        { ts: W0 + 2 * WEEK, value: 16100 },
        { ts: W0 + 3 * WEEK, value: 21400 },
      ],
    },
  ],
} as unknown as QueryResult;

const EMPTY_RESULT: QueryResult = {
  ...CATEGORY_RESULT,
  series: [],
};

interface WqlBarsWorkbenchArgs {
  mode: 'categorical' | 'timeseries' | 'empty';
  unit: string;
}

const meta: Meta<typeof WqlBars> = {
  title: '2. Molecules/WqlBars',
  component: WqlBars,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
};

export default meta;

export const Workbench: StoryObj<WqlBarsWorkbenchArgs> = {
  args: {
    mode: 'categorical',
    unit: 'lb',
  },
  argTypes: {
    mode: { control: 'inline-radio', options: ['categorical', 'timeseries', 'empty'] },
    unit: { control: 'text' },
  },
  render: ({ mode, unit }) => {
    const result =
      mode === 'empty'
        ? EMPTY_RESULT
        : mode === 'timeseries'
          ? TIME_BARS_RESULT
          : CATEGORY_RESULT;
    return (
      <WorkbenchStage
        title="WqlBars"
        description="Responsive Recharts bar chart supporting categorical group-bys, time buckets, and empty states."
        maxWidth="lg"
        footer={
          <StateBar
            items={[
              { label: 'mode', value: mode, tone: 'primary' },
              { label: 'unit', value: unit || '(none)' },
            ]}
          />
        }
      >
        <div className="h-64 w-full" data-testid="wql-bars-stage">
          <WqlBars result={result} unit={unit} />
        </div>
      </WorkbenchStage>
    );
  },
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="WqlBars Modes"
      description="Categorical group-by bars, time-bucketed bars, and empty state."
      columns={2}
    >
      <MatrixCell label="Categorical Group-By" meta="by {effort}" align="stretch">
        <div className="h-56 w-full">
          <WqlBars result={CATEGORY_RESULT} unit="lb" />
        </div>
      </MatrixCell>
      <MatrixCell label="Weekly Time Buckets" meta="by {week}" align="stretch">
        <div className="h-56 w-full">
          <WqlBars result={TIME_BARS_RESULT} unit="lb" />
        </div>
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const RenderCheck: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => (
    <div className="h-60 w-[520px]" data-testid="wql-bars-check">
      <WqlBars result={CATEGORY_RESULT} unit="lb" />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('wql-bars-check')).toBeVisible();
  },
};
