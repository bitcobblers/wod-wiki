import type { Meta, StoryObj } from '@storybook/react-vite';
import { ProgressBar, type ProgressBarProps } from '@app/components/atoms/ProgressBar';

const meta: Meta<typeof ProgressBar> = {
  title: '1. Atoms/ProgressBar',
  component: ProgressBar,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    a11y: { test: 'error' },
  },
};

export default meta;

export const Workbench: StoryObj<ProgressBarProps> = {
  args: {
    value: 3,
    max: 5,
    label: 'Rounds Completed',
  },
  argTypes: {
    value: {
      control: { type: 'range', min: 0, max: 10, step: 1 },
      description: 'Current progress value (clamped to [0, max])',
    },
    max: {
      control: { type: 'range', min: 1, max: 10, step: 1 },
      description: 'Maximum value (floored at 1)',
    },
    label: {
      control: 'text',
      description: 'Optional uppercase label + numeric counter',
    },
  },
  render: (args) => (
    <div className="max-w-md rounded-xl border border-border bg-card p-6">
      <ProgressBar {...args} />
    </div>
  ),
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <div className="max-w-2xl rounded-xl border border-border bg-card p-6 space-y-5">
      <ProgressBar value={0} max={5} label="Not Started" />
      <ProgressBar value={2} max={5} label="Mid Workout" />
      <ProgressBar value={4} max={5} label="Final Interval" />
      <ProgressBar value={5} max={5} label="Complete" />
      <div className="space-y-1.5 pt-2 border-t border-border">
        <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Unlabeled (uses aria-label=&quot;Progress&quot;)
        </span>
        <ProgressBar value={65} max={100} />
      </div>
    </div>
  ),
};
