import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import type { QueryResult } from '@bitcobblers/wod-wiki-wql';
import { WqlTimeseries } from '@bitcobblers/wod-wiki-ui';
import { MatrixCell, StateBar, VariantMatrix, WorkbenchStage } from '../testing/workbench';

const W0 = Date.parse('2026-09-14T00:00:00Z');
const WEEK = 7 * 86_400_000;

function makeTimeseries(multiSeries: boolean, unit = 'lb'): QueryResult {
  const series = [
    {
      key: 'totalVolume',
      label: 'Total Volume',
      unit,
      points: [
        { ts: W0, value: 11200 },
        { ts: W0 + WEEK, value: 13800 },
        { ts: W0 + 2 * WEEK, value: 12900 },
        { ts: W0 + 3 * WEEK, value: 15600 },
        { ts: W0 + 4 * WEEK, value: 17200 },
        { ts: W0 + 5 * WEEK, value: 16400 },
      ],
    },
    ...(multiSeries
      ? [
          {
            key: 'baseline',
            label: '4w Rolling Avg',
            unit,
            points: [
              { ts: W0, value: 11200 },
              { ts: W0 + WEEK, value: 12500 },
              { ts: W0 + 2 * WEEK, value: 12633 },
              { ts: W0 + 3 * WEEK, value: 13375 },
              { ts: W0 + 4 * WEEK, value: 14875 },
              { ts: W0 + 5 * WEEK, value: 15525 },
            ],
          },
        ]
      : []),
  ];

  return {
    parsed: {
      family: 'aggregate',
      raw: 'sum:totalVolume{} by {week}',
      agg: 'sum',
      metric: 'totalVolume',
      groupBy: ['week'],
    },
    unit,
    stages: { selected: 72, buckets: 6, aggregated: series.length * 6, groups: series.length },
    matched: [],
    series,
  } as unknown as QueryResult;
}

const EMPTY_RESULT: QueryResult = {
  ...makeTimeseries(false),
  series: [],
};

interface WqlTimeseriesWorkbenchArgs {
  multiSeries: boolean;
  unit: string;
  empty: boolean;
}

const meta: Meta<typeof WqlTimeseries> = {
  title: '2. Molecules/WqlTimeseries',
  component: WqlTimeseries,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
};

export default meta;

export const Workbench: StoryObj<WqlTimeseriesWorkbenchArgs> = {
  args: {
    multiSeries: true,
    unit: 'lb',
    empty: false,
  },
  argTypes: {
    multiSeries: { control: 'boolean', description: 'Compare primary trend against a second rolling-average series' },
    unit: { control: 'text' },
    empty: { control: 'boolean' },
  },
  render: ({ multiSeries, unit, empty }) => (
    <WorkbenchStage
      title="WqlTimeseries"
      description="Multi-series line chart with auto-sized Y-axis ticks, unit formatting, and Recharts tooltip."
      maxWidth="lg"
      footer={
        <StateBar
          items={[
            { label: 'series', value: empty ? 0 : multiSeries ? 2 : 1 },
            { label: 'unit', value: unit || '(none)' },
          ]}
        />
      }
    >
      <div className="h-64 w-full" data-testid="wql-timeseries-stage">
        <WqlTimeseries result={empty ? EMPTY_RESULT : makeTimeseries(multiSeries, unit)} unit={unit} />
      </div>
    </WorkbenchStage>
  ),
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="WqlTimeseries Variants"
      description="Single weekly series, multi-series overlay, and empty fallback."
      columns={2}
    >
      <MatrixCell label="Single Series" meta="6 weekly buckets" align="stretch">
        <div className="h-56 w-full">
          <WqlTimeseries result={makeTimeseries(false, 'lb')} unit="lb" />
        </div>
      </MatrixCell>
      <MatrixCell label="Multi-Series + Rolling Avg" meta="2 series" align="stretch">
        <div className="h-56 w-full">
          <WqlTimeseries result={makeTimeseries(true, 'lb')} unit="lb" />
        </div>
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const RenderCheck: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => (
    <div className="h-60 w-[520px]" data-testid="wql-timeseries-check">
      <WqlTimeseries result={makeTimeseries(true, 'lb')} unit="lb" />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('wql-timeseries-check')).toBeVisible();
    await expect(canvas.getByText('Total Volume')).toBeVisible();
  },
};
