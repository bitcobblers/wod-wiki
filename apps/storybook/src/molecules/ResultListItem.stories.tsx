import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { Badge, Button } from '@bitcobblers/wod-wiki-ui/primitives';
import { ResultListItem } from '@/components/molecules/ResultListItem';
import { WorkoutActionButton } from '@/components/molecules/WorkoutActionButton';
import { MatrixCell, StateBar, VariantMatrix, WorkbenchStage } from '../testing/workbench';

const meta: Meta<typeof ResultListItem> = {
  title: '2. Molecules/ResultListItem',
  component: ResultListItem,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
  },
};

export default meta;
type Story = StoryObj<typeof ResultListItem>;

function ResultListWorkbench(args: React.ComponentProps<typeof ResultListItem>) {
  const [clicks, setClicks] = useState(0);
  return (
    <WorkbenchStage
      title="ResultListItem"
      description="Clickable timestamped workout result row with duration and prescription summary."
      maxWidth="md"
      footer={
        <StateBar
          items={[
            { label: 'time', value: args.timeLabel },
            { label: 'clicks', value: clicks, tone: clicks > 0 ? 'primary' : 'default' },
          ]}
        />
      }
    >
      <div className="divide-y divide-border/60 overflow-hidden rounded-lg border border-border bg-card">
        <ResultListItem
          {...args}
          onClick={() => {
            setClicks((n) => n + 1);
            args.onClick?.();
          }}
        />
      </div>
    </WorkbenchStage>
  );
}

export const Workbench: Story = {
  args: {
    timeLabel: '10:30 AM',
    title: 'Benchmark — Fran',
    subtitle: '21-15-9 Thrusters @95lb / Pull-ups · 03:45',
    onClick: fn(),
  },
  argTypes: {
    timeLabel: { control: 'text', description: 'Formatted wall-clock timestamp' },
    title: { control: 'text', description: 'Primary workout or note title' },
    subtitle: { control: 'text', description: 'Prescription summary & duration' },
  },
  render: (args) => <ResultListWorkbench {...args} />,
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="ResultListItem & Workout Action Controls"
      description="Stacked daily results alongside schedule/clone WorkoutActionButton controls."
      columns={2}
    >
      <MatrixCell label="Multiple Day Results" meta="3 sessions" align="stretch">
        <div className="divide-y divide-border/60 overflow-hidden rounded-lg border border-border bg-card">
          <ResultListItem
            timeLabel="07:15 AM"
            title="Morning Mobility & Easy Row"
            subtitle="5:00 Row / Couch Stretch · 12:00"
            onClick={() => {}}
          />
          <ResultListItem
            timeLabel="10:30 AM"
            title="Benchmark — Fran"
            subtitle="21-15-9 Thrusters @95lb / Pull-ups · 03:45"
            onClick={() => {}}
          />
          <ResultListItem
            timeLabel="05:45 PM"
            title="Back Squat 5x5"
            subtitle="5 Sets × 5 Reps @ 315 lb · 18:20"
            onClick={() => {}}
          />
        </div>
      </MatrixCell>

      <MatrixCell label="WorkoutActionButton & Companion Controls" meta="create / clone" align="stretch">
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <WorkoutActionButton mode="create" label="Schedule Workout" onAction={() => {}} />
            <WorkoutActionButton mode="clone" label="Clone to Date" onAction={() => {}} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="default">Active</Badge>
            <Badge variant="secondary">Rounds</Badge>
            <Badge variant="outline">v0.11.0</Badge>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="default" size="sm">Primary</Button>
            <Button variant="secondary" size="sm">Secondary</Button>
            <Button variant="outline" size="sm">Outline</Button>
          </div>
        </div>
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const ClickInteraction: Story = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  args: {
    timeLabel: '10:30 AM',
    title: 'Benchmark — Fran',
    subtitle: '21-15-9 Thrusters @95lb / Pull-ups · 03:45',
    onClick: fn(),
  },
  render: (args) => (
    <div className="max-w-xl overflow-hidden rounded-xl border border-border bg-card">
      <ResultListItem {...args} />
    </div>
  ),
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const button = canvas.getByRole('button', { name: /Benchmark — Fran/i });
    await expect(button).toBeVisible();
    await userEvent.click(button);
    await expect(args.onClick).toHaveBeenCalledTimes(1);
  },
};
