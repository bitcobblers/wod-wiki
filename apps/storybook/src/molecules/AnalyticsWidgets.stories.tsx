import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import type { QueryResult } from '@bitcobblers/wod-wiki-wql';
import {
  GoalRings,
  PRBadge,
  QueryValue,
  WqlEmptyState,
} from '@bitcobblers/wod-wiki-ui';
import { MatrixCell, StateBar, VariantMatrix, WorkbenchStage } from '../testing/workbench';

function makeScalarResult(value: number, unit: string, label = 'Metric'): QueryResult {
  return {
    parsed: {
      family: 'aggregate',
      raw: ':journal | :sum{metric:volume}',
      agg: 'sum',
      metric: 'volume',
      displayUnit: unit,
      error: undefined,
    },
    unit,
    stages: [],
    matched: 1,
    series: [
      {
        key: 'primary',
        label,
        unit,
        points: [{ x: '2026-11-23', value }],
      },
    ],
  } as unknown as QueryResult;
}

function makeEmptyResult(error?: string): QueryResult {
  return {
    parsed: {
      family: 'aggregate',
      raw: ':journal',
      agg: 'sum',
      metric: 'volume',
      error,
    },
    stages: [],
    matched: 0,
    series: [],
  } as unknown as QueryResult;
}

interface AnalyticsWidgetWorkbenchArgs {
  widget: 'query-value' | 'goal-rings' | 'pr-badge' | 'empty-state';
  value: number;
  goalTarget: number;
  unit: string;
  label: string;
  useThresholds: boolean;
  emptyKind: 'loading' | 'error' | 'empty' | 'fallback';
}

const meta: Meta = {
  title: '2. Molecules/Analytics Widgets',
  component: QueryValue,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    a11y: { test: 'error' },
  },
};

export default meta;

export const Workbench: StoryObj<AnalyticsWidgetWorkbenchArgs> = {
  args: {
    widget: 'query-value',
    value: 14250,
    goalTarget: 20000,
    unit: 'lb',
    label: 'Weekly Volume (Last 7d)',
    useThresholds: false,
    emptyKind: 'empty',
  },
  argTypes: {
    widget: {
      control: 'inline-radio',
      options: ['query-value', 'goal-rings', 'pr-badge', 'empty-state'],
      description: 'Select which scalar analytics widget to inspect',
    },
    value: { control: { type: 'number', step: 250 } },
    goalTarget: { control: { type: 'number', step: 500 } },
    unit: { control: 'text' },
    label: { control: 'text' },
    useThresholds: { control: 'boolean' },
    emptyKind: {
      control: 'inline-radio',
      options: ['loading', 'error', 'empty', 'fallback'],
    },
  },
  render: ({ widget, value, goalTarget, unit, label, useThresholds, emptyKind }) => {
    const emptyResult =
      emptyKind === 'loading'
        ? undefined
        : emptyKind === 'error'
          ? makeEmptyResult('Unknown metric key "watts_peak"')
          : emptyKind === 'empty'
            ? makeEmptyResult()
            : makeScalarResult(1, 'sessions');

    return (
      <WorkbenchStage
        title="Analytics Widgets"
        description="Core scalar WQL display molecules: QueryValue, GoalRings, PRBadge, and WqlEmptyState."
        maxWidth="md"
        footer={
          <StateBar
            items={[
              { label: 'widget', value: widget, tone: 'primary' },
              { label: 'value', value: `${value} ${unit}` },
            ]}
          />
        }
      >
        {widget === 'query-value' && (
          <div className="h-44 max-w-sm">
            <QueryValue
              result={makeScalarResult(value, unit, label)}
              unit={unit}
              label={label}
              thresholds={useThresholds ? { green: [10000, 20000], red: [25000, 100000] } : undefined}
            />
          </div>
        )}
        {widget === 'goal-rings' && (
          <div className="h-52 max-w-md">
            <GoalRings
              result={makeScalarResult(value, unit, label)}
              attributes={{ goal: String(Math.max(1, goalTarget)) }}
              unit={unit}
              label={label}
            />
          </div>
        )}
        {widget === 'pr-badge' && (
          <div className="inline-flex items-center gap-4">
            <PRBadge isPR label={label} improvement={value} unit={unit} />
          </div>
        )}
        {widget === 'empty-state' && (
          <div className="h-40 max-w-md">
            <WqlEmptyState
              result={emptyResult}
              fallbackMessage={emptyKind === 'fallback' ? 'Select a series to render chart output.' : undefined}
            />
          </div>
        )}
      </WorkbenchStage>
    );
  },
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="Scalar Analytics Widget Family"
      description="Side-by-side specimens of QueryValue, GoalRings, PRBadge, and WqlEmptyState states."
      columns={2}
    >
      <MatrixCell label="QueryValue" meta="14,250 lb" align="stretch">
        <div className="h-40">
          <QueryValue
            result={makeScalarResult(14250, 'lb', 'Weekly Volume')}
            unit="lb"
            label="Weekly Volume (Last 7d)"
            thresholds={{ green: [10000, 20000], red: [25000, 100000] }}
          />
        </div>
      </MatrixCell>
      <MatrixCell label="GoalRings" meta="4 / 5 sessions" align="stretch">
        <div className="h-44">
          <GoalRings
            result={makeScalarResult(4, 'sessions', 'Weekly Sessions')}
            attributes={{ goal: '5' }}
            unit="sessions"
            label="Weekly Sessions"
          />
        </div>
      </MatrixCell>
      <MatrixCell label="PRBadge" meta="isPR=true">
        <PRBadge isPR label="Back Squat 1RM" improvement={10} unit="lb" />
        <PRBadge isPR label="Fran Time" improvement={12} unit="s" />
      </MatrixCell>
      <MatrixCell label="WqlEmptyState" meta="empty & error" align="stretch">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div className="h-28 rounded-lg border border-border p-2">
            <WqlEmptyState result={makeEmptyResult()} />
          </div>
          <div className="h-28 rounded-lg border border-border p-2">
            <WqlEmptyState result={makeEmptyResult('Unknown metric "watts_peak"')} />
          </div>
        </div>
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const WidgetsRenderCheck: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => (
    <div className="grid max-w-3xl grid-cols-1 gap-4 md:grid-cols-2">
      <PRBadge isPR label="Back Squat 1RM" improvement={10} unit="lb" />
      <div className="h-40">
        <QueryValue result={makeScalarResult(14250, 'lb', 'Weekly Volume (Last 7d)')} unit="lb" label="Weekly Volume (Last 7d)" />
      </div>
      <div className="h-44">
        <GoalRings result={makeScalarResult(4, 'sessions', 'Weekly Sessions')} attributes={{ goal: '5' }} unit="sessions" label="Weekly Sessions" />
      </div>
      <div className="h-32">
        <WqlEmptyState result={makeEmptyResult()} />
      </div>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('pr-badge')).toHaveTextContent('PR!');
    await expect(canvas.getByTestId('pr-badge')).toHaveTextContent('+10 lb');
    await expect(canvas.getByText('Weekly Volume (Last 7d)')).toBeInTheDocument();
    await expect(canvas.getByTestId('goal-rings-widget')).toBeInTheDocument();
    await expect(canvas.getByTestId('goal-ring-item')).toBeInTheDocument();
    await expect(canvas.getByText('No data for this range.')).toBeInTheDocument();
  },
};
