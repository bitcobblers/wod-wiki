import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import type { AnalyticsDataPoint } from '@/types/storage';
import { RawPointsTable } from '@/components/organisms/analytics/RawPointsTable';
import { MatrixCell, StateBar, VariantMatrix, WorkbenchStage } from '../testing/workbench';

const T0 = Date.parse('2026-10-24T10:00:00Z');

const SAMPLE_POINTS: AnalyticsDataPoint[] = [
  {
    id: 'pt-1',
    timestamp: T0,
    metricKey: 'totalVolume',
    value: 4275,
    unit: 'lb',
    effortSlug: 'thruster',
    discipline: 'metcon',
    intensityTier: 'high',
    origin: 'runtime',
  },
  {
    id: 'pt-2',
    timestamp: T0 - 2 * 86_400_000,
    metricKey: 'totalVolume',
    value: 6300,
    unit: 'lb',
    effortSlug: 'back-squat',
    discipline: 'strength',
    intensityTier: 'moderate',
    origin: 'runtime',
  },
  {
    id: 'pt-3',
    timestamp: T0 - 5 * 86_400_000,
    metricKey: 'distance',
    value: 5000,
    unit: 'm',
    effortSlug: 'run',
    discipline: 'endurance',
    intensityTier: 'low',
    origin: 'runtime',
  },
] as unknown as AnalyticsDataPoint[];

interface RawPointsWorkbenchArgs {
  displayUnit: '' | 'kg' | 'lb' | 'km';
  pointCount: number;
}

const meta: Meta<typeof RawPointsTable> = {
  title: '2. Molecules/RawPointsTable',
  component: RawPointsTable,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
};

export default meta;

export const Workbench: StoryObj<RawPointsWorkbenchArgs> = {
  args: {
    displayUnit: 'kg',
    pointCount: 3,
  },
  argTypes: {
    displayUnit: {
      control: 'inline-radio',
      options: ['', 'kg', 'lb', 'km'],
      description: 'Optional display unit to preview live unit conversions',
    },
    pointCount: { control: { type: 'range', min: 1, max: 15, step: 1 } },
  },
  render: ({ displayUnit, pointCount }) => {
    const points = Array.from({ length: pointCount }, (_, i) => {
      const base = SAMPLE_POINTS[i % SAMPLE_POINTS.length]!;
      return {
        ...base,
        id: `pt-${i + 1}`,
        timestamp: T0 - i * 86_400_000,
      };
    });

    return (
      <WorkbenchStage
        title="RawPointsTable"
        description="Collapsible disclosure table listing raw analytics facts behind a WQL query with optional unit conversion."
        maxWidth="xl"
        footer={
          <StateBar
            items={[
              { label: 'points', value: points.length },
              { label: 'displayUnit', value: displayUnit || '(source)' },
            ]}
          />
        }
      >
        <RawPointsTable matched={points} displayUnit={displayUnit || undefined} />
      </WorkbenchStage>
    );
  },
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="RawPointsTable Configurations"
      description="Native source units vs converted display units."
      columns={1}
    >
      <MatrixCell label="Native Units" meta="3 points" align="stretch">
        <RawPointsTable matched={SAMPLE_POINTS} />
      </MatrixCell>
      <MatrixCell label="Converted to kg" meta='displayUnit="kg"' align="stretch">
        <RawPointsTable matched={SAMPLE_POINTS} displayUnit="kg" />
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const ExpandAndInspectCheck: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => <RawPointsTable matched={SAMPLE_POINTS} displayUnit="kg" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const toggle = canvas.getByRole('button', { name: /Raw metric points behind this query \(3\)/i });
    await userEvent.click(toggle);
    await expect(canvas.getAllByText('totalVolume').length).toBe(2);
    await expect(canvas.getByText('effort:thruster')).toBeVisible();
  },
};
