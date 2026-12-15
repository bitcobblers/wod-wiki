import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import type { QueryResult } from '@bitcobblers/wod-wiki-wql';
import { WqlDonut } from '../../../../packages/ui/src/widgets/WqlDonut';
import { MatrixCell, StateBar, VariantMatrix, WorkbenchStage } from '../testing/workbench';

const T0 = Date.parse('2026-10-24T10:00:00Z');

const DONUT_RESULT: QueryResult = {
  parsed: {
    family: 'aggregate',
    raw: 'sum:tis{} by {intensity}',
    agg: 'sum',
    metric: 'tis',
    groupBy: ['intensity'],
  },
  unit: 'pts',
  stages: { selected: 30, buckets: 1, aggregated: 3, groups: 3 },
  matched: [],
  series: [
    { key: 'low', label: 'Low', unit: 'pts', points: [{ ts: T0, value: 680 }] },
    { key: 'moderate', label: 'Moderate', unit: 'pts', points: [{ ts: T0, value: 210 }] },
    { key: 'high', label: 'High', unit: 'pts', points: [{ ts: T0, value: 110 }] },
  ],
} as unknown as QueryResult;

const EMPTY_RESULT: QueryResult = {
  ...DONUT_RESULT,
  series: [],
};

interface WqlDonutWorkbenchArgs {
  label: string;
  unit: string;
  empty: boolean;
}

const meta: Meta<typeof WqlDonut> = {
  title: '2. Molecules/WqlDonut',
  component: WqlDonut,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
};

export default meta;

export const Workbench: StoryObj<WqlDonutWorkbenchArgs> = {
  args: {
    label: 'Intensity share',
    unit: 'pts',
    empty: false,
  },
  argTypes: {
    label: { control: 'text' },
    unit: { control: 'text' },
    empty: { control: 'boolean' },
  },
  render: ({ label, unit, empty }) => (
    <WorkbenchStage
      title="WqlDonut"
      description="Proportional share donut chart with screen-reader summary label and swatch legend."
      maxWidth="md"
      footer={
        <StateBar
          items={[
            { label: 'label', value: label },
            { label: 'slices', value: empty ? 0 : DONUT_RESULT.series.length },
          ]}
        />
      }
    >
      <WqlDonut result={empty ? EMPTY_RESULT : DONUT_RESULT} label={label} unit={unit} />
    </WorkbenchStage>
  ),
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="WqlDonut States"
      description="3-slice intensity distribution vs empty fallback."
      columns={2}
    >
      <MatrixCell label="Intensity Share" meta="3 slices" align="stretch">
        <WqlDonut result={DONUT_RESULT} label="Intensity share" unit="pts" />
      </MatrixCell>
      <MatrixCell label="Empty Data" meta="series=[]" align="stretch">
        <div className="h-56">
          <WqlDonut result={EMPTY_RESULT} label="Intensity share" />
        </div>
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const AccessibleSummaryCheck: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => <WqlDonut result={DONUT_RESULT} label="Intensity share" unit="pts" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const donut = canvas.getByTestId('wql-donut');
    await expect(donut).toHaveAttribute('aria-label', expect.stringContaining('Intensity share'));
  },
};
