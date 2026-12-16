import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import type { QueryResult } from '@bitcobblers/wod-wiki-wql';
import {
  ProposedMetricBadge,
  WidgetChart,
  WidgetProblemBadge,
} from '@bitcobblers/wod-wiki-ui';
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
  stages: { selected: 48, buckets: 1, aggregated: 3, groups: 3 },
  matched: [],
  series: [
    { key: 'thruster', label: 'Thruster', unit: 'lb', points: [{ ts: W0, value: 14200 }] },
    { key: 'squat', label: 'Back Squat', unit: 'lb', points: [{ ts: W0, value: 21800 }] },
    { key: 'deadlift', label: 'Deadlift', unit: 'lb', points: [{ ts: W0, value: 18500 }] },
  ],
} as unknown as QueryResult;

const TIMESERIES_RESULT: QueryResult = {
  parsed: {
    family: 'aggregate',
    raw: 'sum:totalVolume{} by {week}',
    agg: 'sum',
    metric: 'totalVolume',
    groupBy: ['week'],
  },
  unit: 'lb',
  stages: { selected: 48, buckets: 4, aggregated: 4, groups: 1 },
  matched: [],
  series: [
    {
      key: 'totalVolume',
      label: 'Total Volume',
      unit: 'lb',
      points: [
        { ts: W0, value: 11200 },
        { ts: W0 + WEEK, value: 14600 },
        { ts: W0 + 2 * WEEK, value: 13800 },
        { ts: W0 + 3 * WEEK, value: 17400 },
      ],
    },
  ],
} as unknown as QueryResult;

interface WidgetChartWorkbenchArgs {
  type: 'bar' | 'donut' | 'toplist' | 'table' | 'timeseries' | 'value' | 'invalid-type';
  label: string;
  unit: string;
}

const meta: Meta<typeof WidgetChart> = {
  title: '2. Molecules/WidgetChart',
  component: WidgetChart,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
};

export default meta;

export const Workbench: StoryObj<WidgetChartWorkbenchArgs> = {
  args: {
    type: 'bar',
    label: 'Weekly Tonnage',
    unit: 'lb',
  },
  argTypes: {
    type: {
      control: 'select',
      options: ['bar', 'donut', 'toplist', 'table', 'timeseries', 'value', 'invalid-type'],
      description: 'Fence-tag widget renderer type (invalid-type previews WidgetProblemBadge)',
    },
    label: { control: 'text' },
    unit: { control: 'text' },
  },
  render: ({ type, label, unit }) => {
    const result = type === 'timeseries' || type === 'value' ? TIMESERIES_RESULT : GROUPED_RESULT;
    return (
      <WorkbenchStage
        title="WidgetChart"
        description="Unified widget dispatcher routing WQL results to chart, table, KPI, or diagnostic badges."
        maxWidth="lg"
        footer={
          <StateBar
            items={[
              { label: 'type', value: type, tone: type === 'invalid-type' ? 'destructive' : 'primary' },
              { label: 'unit', value: unit || '(none)' },
            ]}
          />
        }
      >
        <div className="h-64 w-full">
          <WidgetChart type={type} result={result} label={label} unit={unit} />
        </div>
      </WorkbenchStage>
    );
  },
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="WidgetChart Renderers & Diagnostic Badges"
      description="Bar, TopList, Table, WidgetProblemBadge, and ProposedMetricBadge."
      columns={2}
    >
      <MatrixCell label="TopList Dispatch" meta='type="toplist"' align="stretch">
        <div className="h-44">
          <WidgetChart type="toplist" result={GROUPED_RESULT} unit="lb" />
        </div>
      </MatrixCell>
      <MatrixCell label="Table Dispatch" meta='type="table"' align="stretch">
        <div className="h-44">
          <WidgetChart type="table" result={GROUPED_RESULT} unit="lb" />
        </div>
      </MatrixCell>
      <MatrixCell label="WidgetProblemBadge" meta="unknown widget type" align="stretch">
        <div className="h-28">
          <WidgetProblemBadge message='Unknown widget type "sparkline".' />
        </div>
      </MatrixCell>
      <MatrixCell label="ProposedMetricBadge" meta="pending calculated metric" align="stretch">
        <div className="h-28">
          <ProposedMetricBadge metric="calc.monotony" />
        </div>
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const DiagnosticBadgesCheck: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => (
    <div className="grid max-w-2xl grid-cols-2 gap-4">
      <WidgetChart type="does-not-exist" result={GROUPED_RESULT} />
      <ProposedMetricBadge metric="calc.monotony" />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('widget-problem')).toBeVisible();
    await expect(canvas.getByText('calc.monotony')).toBeVisible();
  },
};
