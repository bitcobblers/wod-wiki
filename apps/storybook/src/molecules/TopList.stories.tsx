import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import type { QueryResult } from '@bitcobblers/wod-wiki-wql';
import { TopList } from '@bitcobblers/wod-wiki-ui';
import { MatrixCell, StateBar, VariantMatrix, WorkbenchStage } from '../testing/workbench';

const T0 = Date.parse('2026-10-24T10:00:00Z');

const RANKED_RESULT: QueryResult = {
  parsed: {
    family: 'aggregate',
    raw: 'sum:totalVolume{} by {effort}',
    agg: 'sum',
    metric: 'totalVolume',
    groupBy: ['effort'],
  },
  unit: 'lb',
  stages: { selected: 94, buckets: 1, aggregated: 6, groups: 6 },
  matched: [],
  series: [
    { key: 'back-squat', label: 'Back Squat', unit: 'lb', points: [{ ts: T0, value: 28400 }] },
    { key: 'deadlift', label: 'Deadlift', unit: 'lb', points: [{ ts: T0, value: 24150 }] },
    { key: 'thruster', label: 'Thruster', unit: 'lb', points: [{ ts: T0, value: 16800 }] },
    { key: 'kb-swing', label: 'Kettlebell Swing', unit: 'lb', points: [{ ts: T0, value: 12400 }] },
    { key: 'front-squat', label: 'Front Squat', unit: 'lb', points: [{ ts: T0, value: 9850 }] },
    { key: 'bench-press', label: 'Bench Press', unit: 'lb', points: [{ ts: T0, value: 7200 }] },
  ],
} as unknown as QueryResult;

const EMPTY_RESULT: QueryResult = {
  ...RANKED_RESULT,
  series: [],
};

interface TopListWorkbenchArgs {
  limit: number;
  unit: string;
  empty: boolean;
}

const meta: Meta<typeof TopList> = {
  title: '2. Molecules/TopList',
  component: TopList,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    a11y: { test: 'error' },
  },
};

export default meta;

export const Workbench: StoryObj<TopListWorkbenchArgs> = {
  args: {
    limit: 5,
    unit: 'lb',
    empty: false,
  },
  argTypes: {
    limit: { control: { type: 'range', min: 1, max: 6, step: 1 } },
    unit: { control: 'text' },
    empty: { control: 'boolean' },
  },
  render: ({ limit, unit, empty }) => (
    <WorkbenchStage
      title="TopList"
      description="Ranked horizontal bar leaderboard sorted descending by aggregate series value."
      maxWidth="md"
      footer={
        <StateBar
          items={[
            { label: 'limit', value: limit },
            { label: 'unit', value: unit || '(none)' },
          ]}
        />
      }
    >
      <TopList result={empty ? EMPTY_RESULT : RANKED_RESULT} limit={limit} unit={unit} />
    </WorkbenchStage>
  ),
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="TopList Configurations"
      description="Full top-6 leaderboard, compact top-3 cutoff, and empty state."
      columns={2}
    >
      <MatrixCell label="Top 6 Movements" meta="limit=6" align="stretch">
        <TopList result={RANKED_RESULT} limit={6} unit="lb" />
      </MatrixCell>
      <MatrixCell label="Top 3 Movements" meta="limit=3" align="stretch">
        <TopList result={RANKED_RESULT} limit={3} unit="lb" />
      </MatrixCell>
      <MatrixCell label="Empty Result" meta="series=[]" align="stretch" className="md:col-span-2">
        <TopList result={EMPTY_RESULT} />
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const RankingOrderCheck: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => <TopList result={RANKED_RESULT} limit={3} unit="lb" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('Back Squat')).toBeVisible();
    await expect(canvas.getByText('Deadlift')).toBeVisible();
    await expect(canvas.getByText('Thruster')).toBeVisible();
    await expect(canvas.queryByText('Bench Press')).not.toBeInTheDocument();
  },
};
