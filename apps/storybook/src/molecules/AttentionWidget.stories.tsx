import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { Flame, Timer, TrendingUp } from 'lucide-react';
import {
  AttentionWidget,
  type AttentionActionType,
  type AttentionWidgetConfig,
} from '@app/components/molecules/AttentionWidget';
import { MatrixCell, StateBar, VariantMatrix, WorkbenchStage } from '../testing/workbench';

const DEFAULT_CONFIG: AttentionWidgetConfig = {
  headline: 'Write workouts in plain text. Run them live.',
  subtitle:
    'Whiteboard Language turns readable markdown blocks into structured timers, telemetry, and WQL analytics.',
  pillars: [
    {
      icon: <Timer className="size-4" aria-hidden="true" />,
      label: 'Executable Timers',
      description: 'EMOMs, AMRAPs, and nested intervals compile directly from markdown fences.',
    },
    {
      icon: <Flame className="size-4" aria-hidden="true" />,
      label: 'Structured Metrics',
      description: 'Reps, loads, distances, and rest spans are parsed into typed metrics.',
    },
    {
      icon: <TrendingUp className="size-4" aria-hidden="true" />,
      label: 'WQL Analytics',
      description: 'Query volume, PRs, and effort history directly from your local journal.',
    },
  ],
  actions: [
    { label: 'Try a Workout', action: 'scroll-to-workout', variant: 'primary' },
    { label: 'Explore Syntax', action: 'open-search', variant: 'secondary' },
  ],
};

interface AttentionWorkbenchArgs {
  headline: string;
  subtitle: string;
  invalidConfig: boolean;
  onAction: (action: AttentionActionType) => void;
}

function AttentionWorkbench(args: AttentionWorkbenchArgs) {
  const [lastAction, setLastAction] = useState<string>('none');
  const config: AttentionWidgetConfig = args.invalidConfig
    ? { headline: '', subtitle: '', pillars: [], actions: [] }
    : { ...DEFAULT_CONFIG, headline: args.headline, subtitle: args.subtitle };

  return (
    <WorkbenchStage
      title="AttentionWidget"
      description="Playground hero callout with 3 value pillars and primary/secondary actions."
      maxWidth="xl"
      padding="none"
      footer={
        <StateBar
          items={[
            { label: 'state', value: args.invalidConfig ? 'invalid-config' : 'ready' },
            { label: 'lastAction', value: lastAction, tone: lastAction !== 'none' ? 'primary' : 'default' },
          ]}
        />
      }
    >
      <AttentionWidget
        config={config}
        onAction={(action) => {
          setLastAction(action);
          args.onAction(action);
        }}
      />
    </WorkbenchStage>
  );
}

const meta: Meta<typeof AttentionWidget> = {
  title: '2. Molecules/AttentionWidget',
  component: AttentionWidget,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
};

export default meta;

export const Workbench: StoryObj<AttentionWorkbenchArgs> = {
  args: {
    headline: DEFAULT_CONFIG.headline,
    subtitle: DEFAULT_CONFIG.subtitle,
    invalidConfig: false,
    onAction: fn(),
  },
  argTypes: {
    headline: { control: 'text' },
    subtitle: { control: 'text' },
    invalidConfig: { control: 'boolean', description: 'Preview fallback warning when config is incomplete' },
  },
  render: (args) => <AttentionWorkbench {...args} />,
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="AttentionWidget States"
      description="Configured hero callout alongside invalid-config guard."
      columns={1}
    >
      <MatrixCell label="Configured" meta="3 pillars · 2 actions" align="stretch">
        <AttentionWidget config={DEFAULT_CONFIG} onAction={() => {}} />
      </MatrixCell>
      <MatrixCell label="Invalid Config Fallback" meta="empty pillars" align="stretch">
        <AttentionWidget
          config={{ headline: '', subtitle: '', pillars: [], actions: [] }}
          onAction={() => {}}
        />
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const ActionClickCheck: StoryObj<AttentionWorkbenchArgs> = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  args: {
    headline: DEFAULT_CONFIG.headline,
    subtitle: DEFAULT_CONFIG.subtitle,
    invalidConfig: false,
    onAction: fn(),
  },
  render: (args) => <AttentionWidget config={DEFAULT_CONFIG} onAction={args.onAction} />,
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: /Try a Workout/i }));
    await expect(args.onAction).toHaveBeenCalledWith('scroll-to-workout');
  },
};
