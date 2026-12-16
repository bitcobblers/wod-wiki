import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { PRBadge, type PRBadgeProps } from '@bitcobblers/wod-wiki-ui';

const meta: Meta<typeof PRBadge> = {
  title: '1. Atoms/PRBadge',
  component: PRBadge,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    a11y: { test: 'error' },
  },
};

export default meta;

export const Workbench: StoryObj<PRBadgeProps> = {
  args: {
    isPR: true,
    label: 'Back Squat 1RM',
    improvement: 5,
    unit: 'kg',
  },
  argTypes: {
    isPR: {
      control: 'boolean',
      description: 'Hides the badge completely when false',
    },
    label: {
      control: 'text',
      description: 'Optional movement or benchmark label',
    },
    improvement: {
      control: 'number',
      description: 'Signed delta over previous personal record',
    },
    unit: {
      control: 'text',
      description: 'Optional unit appended to improvement delta',
    },
  },
  render: (args) => (
    <div className="max-w-lg rounded-xl border border-border bg-card p-6 flex flex-wrap items-center gap-3">
      <PRBadge {...args} />
      {!args.isPR && (
        <span className="font-mono text-xs text-muted-foreground">
          isPR=false (renders null)
        </span>
      )}
    </div>
  ),
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <div className="max-w-2xl rounded-xl border border-border bg-card p-6 space-y-4">
      <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        Personal Record Badge Variants
      </h2>
      <div className="flex flex-wrap items-center gap-3">
        <PRBadge isPR />
        <PRBadge isPR label="Fran" />
        <PRBadge isPR improvement={10} unit="lb" />
        <PRBadge isPR label="Deadlift" improvement={5} unit="kg" />
        <PRBadge isPR label="5K Row" improvement={-14} unit="s" />
        <PRBadge isPR label="Unbroken Muscle-ups" improvement={3} unit="reps" />
      </div>
    </div>
  ),
};

export const PRBadgeVisibilityCheck: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => (
    <div className="flex items-center gap-3 p-4">
      <PRBadge isPR label="Fran" improvement={-12} unit="s" />
      <PRBadge isPR={false} label="Hidden" />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('pr-badge')).toBeVisible();
    await expect(canvas.getByText('Fran')).toBeVisible();
    await expect(canvas.getByText('(-12 s)')).toBeVisible();
    await expect(canvas.queryByText('Hidden')).toBeNull();
  },
};
