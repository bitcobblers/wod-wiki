import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import type { QueryResult } from '@bitcobblers/wod-wiki-wql';
import { WqlTable } from '@bitcobblers/wod-wiki-ui';
import { MatrixCell, StateBar, VariantMatrix, WorkbenchStage } from '../testing/workbench';

const W0 = Date.parse('2026-09-28T00:00:00Z');
const WEEK = 7 * 86_400_000;

const GROUPED_RESULT: QueryResult = {
  parsed: {
    family: 'aggregate',
    raw: 'sum:totalVolume{} by {effort}',
    agg: 'sum',
    metric: 'totalVolume',
    groupBy: ['effort'],
  },
  unit: 'lb',
  stages: { selected: 30, buckets: 1, aggregated: 3, groups: 3 },
  matched: [],
  series: [
    { key: 'squat', label: 'Back Squat', unit: 'lb', points: [{ ts: W0, value: 24500 }] },
    { key: 'deadlift', label: 'Deadlift', unit: 'lb', points: [{ ts: W0, value: 19800 }] },
    { key: 'thruster', label: 'Thruster', unit: 'lb', points: [{ ts: W0, value: 12400 }] },
  ],
} as unknown as QueryResult;

const TIMESERIES_RESULT: QueryResult = {
  parsed: {
    family: 'aggregate',
    raw: 'sum:totalVolume{} by {effort, week}',
    agg: 'sum',
    metric: 'totalVolume',
    groupBy: ['effort', 'week'],
  },
  unit: 'lb',
  stages: { selected: 30, buckets: 3, aggregated: 6, groups: 2 },
  matched: [],
  series: [
    {
      key: 'squat',
      label: 'Back Squat',
      unit: 'lb',
      points: [
        { ts: W0, value: 8200 },
        { ts: W0 + WEEK, value: 9100 },
        { ts: W0 + 2 * WEEK, value: 9600 },
      ],
    },
    {
      key: 'thruster',
      label: 'Thruster',
      unit: 'lb',
      points: [
        { ts: W0, value: 4275 },
        { ts: W0 + WEEK, value: 4650 },
        { ts: W0 + 2 * WEEK, value: 5100 },
      ],
    },
  ],
} as unknown as QueryResult;

const SCALAR_RESULT: QueryResult = {
  ...GROUPED_RESULT,
  series: [{ key: 'total', label: 'Total Tonnage', unit: 'lb', points: [{ ts: W0, value: 56700 }] }],
} as unknown as QueryResult;

interface WqlTableWorkbenchArgs {
  shape: 'grouped' | 'timeseries' | 'scalar';
  unit: string;
}

const meta: Meta<typeof WqlTable> = {
  title: '2. Molecules/WqlTable',
  component: WqlTable,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    a11y: { test: 'error' },
  },
};

export default meta;

export const Workbench: StoryObj<WqlTableWorkbenchArgs> = {
  args: {
    shape: 'timeseries',
    unit: 'lb',
  },
  argTypes: {
    shape: { control: 'inline-radio', options: ['grouped', 'timeseries', 'scalar'] },
    unit: { control: 'text' },
  },
  render: ({ shape, unit }) => {
    const result =
      shape === 'scalar'
        ? SCALAR_RESULT
        : shape === 'grouped'
          ? GROUPED_RESULT
          : TIMESERIES_RESULT;
    return (
      <WorkbenchStage
        title="WqlTable"
        description="Tabular WQL query renderer adapting columns automatically for scalar, grouped, or timeseries results."
        maxWidth="lg"
        footer={
          <StateBar
            items={[
              { label: 'shape', value: shape, tone: 'primary' },
              { label: 'unit', value: unit || '(none)' },
            ]}
          />
        }
      >
        <WqlTable result={result} unit={unit} />
      </WorkbenchStage>
    );
  },
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="WqlTable Shapes"
      description="Grouped breakdown, multi-series time matrix, and scalar KPI table."
      columns={2}
    >
      <MatrixCell label="Grouped Series" meta="Series × Value" align="stretch">
        <WqlTable result={GROUPED_RESULT} unit="lb" />
      </MatrixCell>
      <MatrixCell label="Scalar Metric" meta="Metric × Value" align="stretch">
        <WqlTable result={SCALAR_RESULT} unit="lb" />
      </MatrixCell>
      <MatrixCell label="Multi-Series Timeseries" meta="Date × Series..." align="stretch" className="md:col-span-2">
        <WqlTable result={TIMESERIES_RESULT} unit="lb" />
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const TableCellsCheck: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => <WqlTable result={GROUPED_RESULT} unit="lb" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('Back Squat')).toBeVisible();
    await expect(canvas.getByText('Deadlift')).toBeVisible();
    await expect(canvas.getByText('Thruster')).toBeVisible();
  },
};
