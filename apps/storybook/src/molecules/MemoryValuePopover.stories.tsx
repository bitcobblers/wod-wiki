import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import {
  MemoryValueCell,
  MemoryValueDialog,
  type MemoryValueData,
} from '@/components/molecules/MemoryValuePopover';
import { MatrixCell, StateBar, VariantMatrix, WorkbenchStage } from '../testing/workbench';

const SAMPLE_MEMORIES: Record<string, MemoryValueData> = {
  timer: {
    label: 'time.countdown',
    type: 'timer-state',
    displayValue: '04:15 / 10:00',
    isValid: true,
    ownerId: 'block-emom-1',
    ownerLabel: 'EMOM Block (root)',
    value: {
      direction: 'down',
      durationMs: 600_000,
      elapsedMs: 255_000,
      running: true,
      spans: [{ started: 1790000000000, ended: null }],
    },
  },
  metric: {
    label: 'metric.resistance',
    type: 'metric',
    displayValue: '95 lb',
    isValid: true,
    ownerId: 'block-thrusters',
    ownerLabel: 'Thrusters Statement',
    value: { type: 'resistance', value: 95, unit: 'lb', origin: 'parser' },
  },
  scalar: {
    label: 'loop.currentRound',
    type: 'loop-state',
    displayValue: '3',
    isValid: true,
    ownerId: 'block-rounds-1',
    ownerLabel: '3-Round Loop',
    value: 3,
  },
  invalid: {
    label: 'handler.completion',
    type: 'handler',
    displayValue: 'invalid',
    isValid: false,
    ownerId: 'block-root',
    ownerLabel: 'Session Root',
    value: null,
  },
};

interface MemoryValueWorkbenchArgs {
  entryKey: keyof typeof SAMPLE_MEMORIES;
}

function MemoryValueWorkbench({ entryKey }: MemoryValueWorkbenchArgs) {
  const [active, setActive] = useState<MemoryValueData | null>(null);
  const entry = SAMPLE_MEMORIES[entryKey] ?? SAMPLE_MEMORIES.timer;

  return (
    <WorkbenchStage
      title="MemoryValueCell & MemoryValueDialog"
      description="Clickable runtime memory inspector cell opening a syntax-highlighted JSON/scalar detail dialog."
      maxWidth="md"
      footer={
        <StateBar
          items={[
            { label: 'entry', value: entry.label },
            { label: 'type', value: entry.type },
            { label: 'dialog', value: active ? 'open' : 'closed', tone: active ? 'primary' : 'default' },
          ]}
        />
      }
    >
      <div className="flex items-center justify-between gap-4 rounded-lg border border-border bg-muted/30 px-4 py-3">
        <span className="font-mono text-xs text-muted-foreground">{entry.label}</span>
        <MemoryValueCell data={entry} onClick={setActive} />
      </div>
      <MemoryValueDialog data={active} isOpen={active !== null} onClose={() => setActive(null)} />
    </WorkbenchStage>
  );
}

const meta: Meta<typeof MemoryValueCell> = {
  title: '2. Molecules/MemoryValuePopover',
  component: MemoryValueCell,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
};

export default meta;

export const Workbench: StoryObj<MemoryValueWorkbenchArgs> = {
  args: {
    entryKey: 'timer',
  },
  argTypes: {
    entryKey: {
      control: 'inline-radio',
      options: Object.keys(SAMPLE_MEMORIES),
      description: 'Runtime memory slot specimen',
    },
  },
  render: (args) => <MemoryValueWorkbench {...args} />,
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="MemoryValueCell Types"
      description="Clickable cells for object, metric, scalar, and invalid memory entries."
      columns={2}
    >
      {Object.values(SAMPLE_MEMORIES).map((entry) => (
        <MatrixCell key={entry.label} label={entry.label} meta={entry.type}>
          <MemoryValueCell data={entry} onClick={() => {}} />
        </MatrixCell>
      ))}
    </VariantMatrix>
  ),
};

export const DialogOpenAndCloseCheck: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => <MemoryValueWorkbench entryKey="timer" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(canvas.getByRole('button', { name: '04:15 / 10:00' }));
    await expect(await body.findByText('Object Structure')).toBeVisible();
    await userEvent.click(body.getByRole('button', { name: 'Close' }));
  },
};
