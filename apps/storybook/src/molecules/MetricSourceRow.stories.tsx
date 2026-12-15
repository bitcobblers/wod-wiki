import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { MetricType, type IMetric } from '@bitcobblers/wod-wiki-engine';
import { MetricSourceRow } from '@/components/molecules/MetricSourceRow';
import { MatrixCell, StateBar, VariantMatrix, WorkbenchStage } from '../testing/workbench';

const THRUSTER_METRICS: IMetric[] = [
  { type: MetricType.Rep, value: 21, image: '21', origin: 'parser' },
  { type: MetricType.Effort, value: 'Thrusters', image: 'Thrusters', origin: 'parser' },
  { type: MetricType.Resistance, value: 95, unit: 'lb', image: '95lb', origin: 'parser' },
];

const RUN_METRICS: IMetric[] = [
  { type: MetricType.Distance, value: 400, unit: 'm', image: '400m', origin: 'parser' },
  { type: MetricType.Effort, value: 'Run', image: 'Run', origin: 'parser' },
];

const EMOM_HEADER_METRICS: IMetric[] = [
  { type: MetricType.Duration, value: 600_000, image: '10:00', origin: 'parser' },
  { type: MetricType.Action, value: 'EMOM', image: 'EMOM', origin: 'parser' },
];

interface MetricSourceRowWorkbenchArgs {
  size: 'compact' | 'normal' | 'focused';
  depth: number;
  isLeaf: boolean;
  isHeader: boolean;
  isSelected: boolean;
  showDuration: boolean;
  duration: number;
  onClick: () => void;
}

function MetricSourceRowWorkbench(args: MetricSourceRowWorkbenchArgs) {
  const [clicks, setClicks] = useState(0);
  return (
    <WorkbenchStage
      title="MetricSourceRow"
      description="Unified metric-source list row supporting indentation depth, size variants, duration, and active states."
      maxWidth="md"
      footer={
        <StateBar
          items={[
            { label: 'size', value: args.size },
            { label: 'depth', value: args.depth },
            { label: 'clicks', value: clicks, tone: clicks > 0 ? 'primary' : 'default' },
          ]}
        />
      }
    >
      <div className="rounded-lg border border-border bg-card">
        <MetricSourceRow
          metrics={THRUSTER_METRICS}
          size={args.size}
          depth={args.depth}
          isLeaf={args.isLeaf}
          isHeader={args.isHeader}
          isSelected={args.isSelected}
          showDuration={args.showDuration}
          duration={args.duration}
          onClick={() => {
            setClicks((n) => n + 1);
            args.onClick();
          }}
        />
      </div>
    </WorkbenchStage>
  );
}

const meta: Meta<typeof MetricSourceRow> = {
  title: '2. Molecules/MetricSourceRow',
  component: MetricSourceRow,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
};

export default meta;

export const Workbench: StoryObj<MetricSourceRowWorkbenchArgs> = {
  args: {
    size: 'normal',
    depth: 1,
    isLeaf: true,
    isHeader: false,
    isSelected: false,
    showDuration: true,
    duration: 48_000,
    onClick: fn(),
  },
  argTypes: {
    size: { control: 'inline-radio', options: ['compact', 'normal', 'focused'] },
    depth: { control: { type: 'range', min: 0, max: 3, step: 1 } },
    isLeaf: { control: 'boolean' },
    isHeader: { control: 'boolean' },
    isSelected: { control: 'boolean' },
    showDuration: { control: 'boolean' },
    duration: { control: { type: 'number', step: 5000 } },
  },
  render: (args) => <MetricSourceRowWorkbench {...args} />,
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="MetricSourceRow Hierarchy & Sizes"
      description="Header, nested statements, selected rows, and fallback label display."
      columns={2}
    >
      <MatrixCell label="Nested Workout Tree" meta="depth 0 -> 1" align="stretch">
        <div className="divide-y divide-border/50 rounded-lg border border-border bg-card">
          <MetricSourceRow metrics={EMOM_HEADER_METRICS} depth={0} isHeader />
          <MetricSourceRow metrics={THRUSTER_METRICS} depth={1} isLeaf showDuration duration={48_000} />
          <MetricSourceRow metrics={RUN_METRICS} depth={1} isSelected showDuration duration={95_000} />
        </div>
      </MatrixCell>
      <MatrixCell label="Size Variants & Label Fallback" meta="compact / focused / empty" align="stretch">
        <div className="divide-y divide-border/50 rounded-lg border border-border bg-card">
          <MetricSourceRow metrics={THRUSTER_METRICS} size="compact" />
          <MetricSourceRow metrics={THRUSTER_METRICS} size="focused" />
          <MetricSourceRow metrics={[]} label="Empty Block Fallback" />
        </div>
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const ClickInteractionCheck: StoryObj<MetricSourceRowWorkbenchArgs> = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  args: {
    size: 'normal',
    depth: 0,
    isLeaf: true,
    isHeader: false,
    isSelected: false,
    showDuration: true,
    duration: 48_000,
    onClick: fn(),
  },
  render: (args) => <MetricSourceRowWorkbench {...args} />,
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const row = canvas.getByRole('button');
    await userEvent.click(row);
    await expect(args.onClick).toHaveBeenCalledTimes(1);
  },
};
