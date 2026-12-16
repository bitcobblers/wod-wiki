import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import type { QueryResult } from '@bitcobblers/wod-wiki-engine';
import { PipelineAnatomy } from '@/components/organisms/analytics/PipelineAnatomy';
import { MatrixCell, StateBar, VariantMatrix, WorkbenchStage } from '../testing/workbench';

function buildResult(options: {
  agg: string;
  groupBy: string[];
  selected: number;
  buckets: number;
  aggregated: number;
  groups: number;
  excludedUndated?: number;
  excludedCatalog?: number;
}): QueryResult {
  return {
    parsed: {
      family: 'aggregate',
      raw: `${options.agg}:totalVolume{}`,
      agg: options.agg,
      metric: 'totalVolume',
      filters: [],
      groupBy: options.groupBy,
    },
    stages: {
      selected: options.selected,
      buckets: options.buckets,
      aggregated: options.aggregated,
      groups: options.groups,
      excludedUndated: options.excludedUndated ?? 0,
      excludedCatalog: options.excludedCatalog ?? 0,
    },
    matched: [],
    series: [],
  } as unknown as QueryResult;
}

interface PipelineAnatomyWorkbenchArgs {
  agg: 'sum' | 'avg' | 'max' | 'count';
  selected: number;
  buckets: number;
  groups: number;
  excludedUndated: number;
  excludedCatalog: number;
}

const meta: Meta<typeof PipelineAnatomy> = {
  title: '2. Molecules/PipelineAnatomy',
  component: PipelineAnatomy,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
};

export default meta;

export const Workbench: StoryObj<PipelineAnatomyWorkbenchArgs> = {
  args: {
    agg: 'sum',
    selected: 428,
    buckets: 12,
    groups: 3,
    excludedUndated: 4,
    excludedCatalog: 19,
  },
  argTypes: {
    agg: { control: 'inline-radio', options: ['sum', 'avg', 'max', 'count'] },
    selected: { control: { type: 'number', min: 0, step: 10 } },
    buckets: { control: { type: 'number', min: 0, step: 1 } },
    groups: { control: { type: 'number', min: 0, step: 1 } },
    excludedUndated: { control: { type: 'number', min: 0, step: 1 } },
    excludedCatalog: { control: { type: 'number', min: 0, step: 1 } },
  },
  render: (args) => {
    const result = buildResult({
      agg: args.agg,
      groupBy: args.groups > 1 ? ['effort', 'week'] : ['week'],
      selected: args.selected,
      buckets: args.buckets,
      aggregated: args.buckets * Math.max(1, args.groups),
      groups: args.groups,
      excludedUndated: args.excludedUndated,
      excludedCatalog: args.excludedCatalog,
    });
    return (
      <WorkbenchStage
        title="PipelineAnatomy"
        description="4-stage WQL execution funnel (SELECT → BUCKET → AGGREGATE → GROUP) with exclusion telemetry."
        maxWidth="xl"
        footer={
          <StateBar
            items={[
              { label: 'selected', value: args.selected },
              { label: 'buckets', value: args.buckets },
              { label: 'groups', value: args.groups, tone: 'primary' },
            ]}
          />
        }
      >
        <PipelineAnatomy result={result} />
      </WorkbenchStage>
    );
  },
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="PipelineAnatomy Scenarios"
      description="Multi-series weekly rollup with exclusions vs single scalar query."
      columns={1}
    >
      <MatrixCell label="Grouped Weekly Rollup + Exclusions" meta="428 -> 12 -> 36 -> 3" align="stretch">
        <PipelineAnatomy
          result={buildResult({
            agg: 'sum',
            groupBy: ['effort', 'week'],
            selected: 428,
            buckets: 12,
            aggregated: 36,
            groups: 3,
            excludedUndated: 4,
            excludedCatalog: 19,
          })}
        />
      </MatrixCell>
      <MatrixCell label="Scalar Aggregate (No Exclusions)" meta="84 -> 1 -> 1 -> 1" align="stretch">
        <PipelineAnatomy
          result={buildResult({
            agg: 'avg',
            groupBy: [],
            selected: 84,
            buckets: 1,
            aggregated: 1,
            groups: 1,
          })}
        />
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const ExclusionTelemetryCheck: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => (
    <PipelineAnatomy
      result={buildResult({
        agg: 'sum',
        groupBy: ['week'],
        selected: 240,
        buckets: 8,
        aggregated: 8,
        groups: 1,
        excludedUndated: 3,
        excludedCatalog: 12,
      })}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('1. SELECT')).toBeVisible();
    await expect(canvas.getByText('4. GROUP')).toBeVisible();
    await expect(canvas.getByText(/3 undated notes excluded/i)).toBeVisible();
    await expect(canvas.getByText(/12 catalog records excluded/i)).toBeVisible();
  },
};
