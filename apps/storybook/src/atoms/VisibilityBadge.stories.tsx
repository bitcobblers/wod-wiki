import type { Meta, StoryObj } from '@storybook/react-vite';
import { VisibilityBadge } from '@/components/atoms/VisibilityBadge';
import type { MetricVisibility } from '@/hooks/useRuntimeTimer';

const VISIBILITY_TIERS: Array<{ tier: MetricVisibility; summary: string }> = [
  { tier: 'display', summary: 'Rendered directly in the live workout display.' },
  { tier: 'result', summary: 'Persisted into completed workout results.' },
  { tier: 'promote', summary: 'Promoted upward to the parent runtime block.' },
  { tier: 'private', summary: 'Scoped strictly to internal block execution.' },
];

const meta: Meta<typeof VisibilityBadge> = {
  title: '1. Atoms/VisibilityBadge',
  component: VisibilityBadge,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    a11y: { test: 'error' },
  },
};

export default meta;

export const Workbench: StoryObj<{ visibility: MetricVisibility }> = {
  args: {
    visibility: 'display',
  },
  argTypes: {
    visibility: {
      control: 'inline-radio',
      options: ['display', 'result', 'promote', 'private'],
      description: 'Runtime memory visibility tier',
    },
  },
  render: ({ visibility }) => (
    <div className="max-w-sm rounded-xl border border-border bg-card p-5 flex items-center justify-between gap-4">
      <VisibilityBadge visibility={visibility} />
      <span className="font-mono text-xs text-muted-foreground">tier=&quot;{visibility}&quot;</span>
    </div>
  ),
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <div className="max-w-xl rounded-xl border border-border bg-card divide-y divide-border">
      {VISIBILITY_TIERS.map(({ tier, summary }) => (
        <div key={tier} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <VisibilityBadge visibility={tier} />
          <span className="text-xs text-muted-foreground">{summary}</span>
        </div>
      ))}
    </div>
  ),
};
