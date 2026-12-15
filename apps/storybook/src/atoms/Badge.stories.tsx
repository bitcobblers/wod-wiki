import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { Badge, type BadgeVariant } from '@bitcobblers/wod-wiki-ui/primitives';

interface BadgeWorkbenchArgs {
  variant: BadgeVariant;
  label: string;
}

const METRIC_TONES = [
  { name: 'Time', sample: '12:00', classes: 'border-metric-time/50 bg-card text-metric-time' },
  { name: 'Rep', sample: '21-15-9', classes: 'border-metric-rep/50 bg-card text-metric-rep' },
  { name: 'Effort', sample: 'Thrusters', classes: 'border-metric-effort/50 bg-card text-metric-effort' },
  { name: 'Rounds', sample: '5 Rounds', classes: 'border-metric-rounds/50 bg-card text-metric-rounds' },
  { name: 'Distance', sample: '400m', classes: 'border-metric-distance/50 bg-card text-metric-distance' },
  { name: 'Resistance', sample: '95 lb', classes: 'border-metric-resistance/50 bg-card text-metric-resistance' },
  { name: 'Action', sample: 'EMOM', classes: 'border-metric-action/50 bg-card text-metric-action' },
  { name: 'Rest', sample: '1:00 Rest', classes: 'border-metric-rest/50 bg-card text-metric-rest' },
  { name: 'Equipment', sample: 'Barbell', classes: 'border-metric-equipment/50 bg-card text-metric-equipment' },
] as const;

const meta: Meta<typeof Badge> = {
  title: '1. Atoms/Badge',
  component: Badge,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    a11y: { test: 'error' },
  },
};

export default meta;

export const Workbench: StoryObj<BadgeWorkbenchArgs> = {
  args: {
    variant: 'default',
    label: 'Benchmark',
  },
  argTypes: {
    variant: {
      control: 'inline-radio',
      options: ['default', 'secondary', 'outline', 'destructive'],
      description: 'Semantic pill variant',
    },
    label: {
      control: 'text',
      description: 'Badge text content',
    },
  },
  render: ({ variant, label }) => (
    <div className="max-w-lg rounded-xl border border-border bg-card p-6 flex flex-wrap items-center gap-4">
      <Badge variant={variant}>{label}</Badge>
      <span className="font-mono text-xs text-muted-foreground">
        variant=&quot;{variant}&quot;
      </span>
    </div>
  ),
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <div className="max-w-2xl space-y-6">
      <section className="rounded-xl border border-border bg-card p-5 space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Semantic Variants
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="default">Default</Badge>
          <Badge variant="secondary">Secondary</Badge>
          <Badge variant="outline">Outline</Badge>
          <Badge variant="destructive">Destructive</Badge>
          <Badge variant="secondary">Hero WOD · Olympic Lifting · 2026 Cycle</Badge>
        </div>
      </section>

      <section className="rounded-xl border border-border bg-card p-5 space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Whiteboard Metric Tones (9-Token Palette)
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          {METRIC_TONES.map((tone) => (
            <Badge
              key={tone.name}
              variant="outline"
              className={`rounded-md font-mono font-medium ${tone.classes}`}
            >
              {tone.name}: {tone.sample}
            </Badge>
          ))}
        </div>
      </section>
    </div>
  ),
};

export const VisibilityCheck: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => (
    <div className="flex flex-wrap items-center gap-2 p-4">
      <Badge variant="default">Benchmark</Badge>
      <Badge variant="secondary">Secondary</Badge>
      <Badge variant="outline">Outline</Badge>
      <Badge variant="destructive">Destructive</Badge>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('Benchmark')).toBeVisible();
    await expect(canvas.getByText('Destructive')).toBeVisible();
  },
};
