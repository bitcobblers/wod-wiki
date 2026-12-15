import type { Meta, StoryObj } from '@storybook/react-vite';
import { useMemo } from 'react';
import {
  BlockTimerDisplay,
  type BlockTimerDisplayProps,
} from '@bitcobblers/wod-wiki-engine/react';

type RuntimeBlockLike = NonNullable<BlockTimerDisplayProps['block']>;

interface MockTimerBlockOptions {
  direction: 'up' | 'down';
  elapsedMs: number;
  durationMs?: number;
  currentRound?: number;
  totalRounds?: number;
  label?: string;
}

function createMockTimerBlock({
  direction,
  elapsedMs,
  durationMs,
  currentRound,
  totalRounds,
  label = 'Timer',
}: MockTimerBlockOptions): RuntimeBlockLike {
  const timerState = {
    spans: [{ started: 1_000, ended: 1_000 + elapsedMs }],
    durationMs,
    direction,
    label,
  };

  const memoryMap: Record<string, { metrics: unknown[]; subscribe: () => () => void }> = {
    time: {
      metrics: [{ value: timerState }],
      subscribe: () => () => {},
    },
  };

  if (currentRound !== undefined) {
    memoryMap.round = {
      metrics: [{ current: currentRound, total: totalRounds }],
      subscribe: () => () => {},
    };
  }

  return {
    getMemoryByTag: (tag: string) => {
      const entry = memoryMap[tag];
      return entry ? [entry] : [];
    },
  } as unknown as RuntimeBlockLike;
}

interface BlockTimerWorkbenchArgs {
  mode: 'countdown' | 'countup' | 'complete' | 'empty';
  elapsedSeconds: number;
  durationSeconds: number;
  showRounds: boolean;
  currentRound: number;
  totalRounds: number;
  compact: boolean;
}

function BlockTimerWorkbench({
  mode,
  elapsedSeconds,
  durationSeconds,
  showRounds,
  currentRound,
  totalRounds,
  compact,
}: BlockTimerWorkbenchArgs) {
  const block = useMemo(() => {
    if (mode === 'empty') return undefined;
    if (mode === 'complete') {
      return createMockTimerBlock({
        direction: 'down',
        elapsedMs: durationSeconds * 1000,
        durationMs: durationSeconds * 1000,
        currentRound,
        totalRounds,
      });
    }
    return createMockTimerBlock({
      direction: mode === 'countdown' ? 'down' : 'up',
      elapsedMs: elapsedSeconds * 1000,
      durationMs: mode === 'countdown' ? durationSeconds * 1000 : undefined,
      currentRound,
      totalRounds,
    });
  }, [mode, elapsedSeconds, durationSeconds, currentRound, totalRounds]);

  return (
    <div className="max-w-md rounded-xl border border-border bg-card p-6">
      <BlockTimerDisplay block={block} showRounds={showRounds} compact={compact} />
    </div>
  );
}

const meta: Meta<typeof BlockTimerDisplay> = {
  title: '1. Atoms/BlockTimerDisplay',
  component: BlockTimerDisplay,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    a11y: { test: 'error' },
  },
};

export default meta;

export const Workbench: StoryObj<BlockTimerWorkbenchArgs> = {
  args: {
    mode: 'countdown',
    elapsedSeconds: 135,
    durationSeconds: 300,
    showRounds: true,
    currentRound: 3,
    totalRounds: 5,
    compact: false,
  },
  argTypes: {
    mode: {
      control: 'inline-radio',
      options: ['countdown', 'countup', 'complete', 'empty'],
      description: 'Timer presentation state',
    },
    elapsedSeconds: {
      control: { type: 'range', min: 0, max: 600, step: 5 },
    },
    durationSeconds: {
      control: { type: 'range', min: 30, max: 600, step: 15 },
    },
    showRounds: { control: 'boolean' },
    currentRound: { control: { type: 'number', min: 1, max: 20 } },
    totalRounds: { control: { type: 'number', min: 1, max: 20 } },
    compact: { control: 'boolean' },
  },
  render: (args) => <BlockTimerWorkbench {...args} />,
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => {
    const countdownBlock = createMockTimerBlock({
      direction: 'down',
      elapsedMs: 135_000,
      durationMs: 300_000,
      currentRound: 3,
      totalRounds: 5,
    });
    const countupBlock = createMockTimerBlock({
      direction: 'up',
      elapsedMs: 222_000,
      currentRound: 2,
    });
    const completeBlock = createMockTimerBlock({
      direction: 'down',
      elapsedMs: 600_000,
      durationMs: 600_000,
      currentRound: 10,
      totalRounds: 10,
    });

    return (
      <div className="max-w-4xl grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <section className="rounded-xl border border-border bg-card p-5 space-y-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Countdown + Rounds
          </h2>
          <BlockTimerDisplay block={countdownBlock} showRounds />
        </section>

        <section className="rounded-xl border border-border bg-card p-5 space-y-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Count-Up Stopwatch
          </h2>
          <BlockTimerDisplay block={countupBlock} showRounds />
        </section>

        <section className="rounded-xl border border-border bg-card p-5 space-y-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Completed Countdown
          </h2>
          <BlockTimerDisplay block={completeBlock} showRounds />
        </section>

        <section className="rounded-xl border border-border bg-card p-5 space-y-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Compact Mode
          </h2>
          <BlockTimerDisplay block={countdownBlock} showRounds={false} compact />
        </section>

        <section className="rounded-xl border border-border bg-card p-5 space-y-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            No Timer Active
          </h2>
          <BlockTimerDisplay block={undefined} />
        </section>
      </div>
    );
  },
};
