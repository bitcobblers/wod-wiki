import { useMemo, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { createParser } from '@bitcobblers/wod-wiki-engine';
import {
  BlockDisplay,
  MetricList,
  StatementDisplay,
} from '@/components/molecules/StatementDisplay';
import { MatrixCell, StateBar, VariantMatrix, WorkbenchStage } from '../testing/workbench';

interface StatementDisplayWorkbenchArgs {
  sourceLine: string;
  isActive: boolean;
  isGrouped: boolean;
  compact: boolean;
  blockStatus: 'pending' | 'active' | 'running' | 'complete';
  onClick: () => void;
}

function StatementDisplayWorkbench(args: StatementDisplayWorkbenchArgs) {
  const [clicks, setClicks] = useState(0);
  const statement = useMemo(() => {
    const parsed = createParser().read(args.sourceLine || '21 Thrusters 95lb');
    return parsed.statements[0];
  }, [args.sourceLine]);

  if (!statement) {
    return <div className="text-xs text-muted-foreground">Enter a valid Whiteboard statement.</div>;
  }

  return (
    <WorkbenchStage
      title="StatementDisplay, BlockDisplay & MetricList"
      description="Parsed Whiteboard statement, runtime block row, and raw metric tag list."
      maxWidth="md"
      footer={
        <StateBar
          items={[
            { label: 'metrics', value: statement.metrics.toArray().length },
            { label: 'status', value: args.blockStatus },
            { label: 'clicks', value: clicks, tone: clicks > 0 ? 'primary' : 'default' },
          ]}
        />
      }
    >
      <div className="space-y-4">
        <StatementDisplay
          statement={statement}
          isActive={args.isActive}
          isGrouped={args.isGrouped}
          compact={args.compact}
          onClick={() => {
            setClicks((n) => n + 1);
            args.onClick();
          }}
        />
        <BlockDisplay
          label="Active Effort"
          blockType="effort"
          metrics={statement.metrics.toArray()}
          status={args.blockStatus}
          isActive={args.isActive}
          compact={args.compact}
        />
        <div className="rounded-md border border-border bg-muted/20 p-2">
          <MetricList metrics={statement.metrics.toArray()} compact={args.compact} />
        </div>
      </div>
    </WorkbenchStage>
  );
}

const meta: Meta<typeof StatementDisplay> = {
  title: '2. Molecules/StatementDisplay',
  component: StatementDisplay,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
};

export default meta;

export const Workbench: StoryObj<StatementDisplayWorkbenchArgs> = {
  args: {
    sourceLine: '21 Thrusters 95lb',
    isActive: true,
    isGrouped: false,
    compact: false,
    blockStatus: 'running',
    onClick: fn(),
  },
  argTypes: {
    sourceLine: { control: 'text', description: 'Live Whiteboard Script line parsed into metrics' },
    isActive: { control: 'boolean' },
    isGrouped: { control: 'boolean' },
    compact: { control: 'boolean' },
    blockStatus: { control: 'inline-radio', options: ['pending', 'active', 'running', 'complete'] },
  },
  render: (args) => <StatementDisplayWorkbench {...args} />,
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => {
    const parser = createParser();
    const s1 = parser.read('21 Thrusters 95lb').statements[0]!;
    const s2 = parser.read('400m Run').statements[0]!;
    const s3 = parser.read('10:00 EMOM').statements[0]!;

    return (
      <VariantMatrix
        title="StatementDisplay & BlockDisplay States"
        description="Statement cards, nested block statuses, and standalone MetricList."
        columns={2}
      >
        <MatrixCell label="StatementDisplay Variants" meta="active / default / compact" align="stretch">
          <StatementDisplay statement={s1} isActive />
          <StatementDisplay statement={s2} />
          <StatementDisplay statement={s3} compact />
        </MatrixCell>
        <MatrixCell label="BlockDisplay Lifecycle Statuses" meta="complete / running / pending" align="stretch">
          <div className="rounded-lg border border-border bg-card">
            <BlockDisplay label="EMOM Root" blockType="timer" metrics={s3.metrics.toArray()} status="active" depth={0} />
            <BlockDisplay label="Round 1" blockType="effort" metrics={s1.metrics.toArray()} status="complete" depth={1} />
            <BlockDisplay label="Round 2" blockType="effort" metrics={s2.metrics.toArray()} status="running" depth={1} isActive />
            <BlockDisplay label="Round 3" blockType="effort" metrics={s1.metrics.toArray()} status="pending" depth={1} />
          </div>
        </MatrixCell>
      </VariantMatrix>
    );
  },
};

export const StatementClickCheck: StoryObj<StatementDisplayWorkbenchArgs> = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  args: {
    sourceLine: '21 Thrusters 95lb',
    isActive: false,
    isGrouped: false,
    compact: false,
    blockStatus: 'pending',
    onClick: fn(),
  },
  render: (args) => <StatementDisplayWorkbench {...args} />,
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const btn = canvas.getByRole('button');
    await userEvent.click(btn);
    await expect(args.onClick).toHaveBeenCalledTimes(1);
  },
};
