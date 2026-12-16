import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { TokenSlotPill, type QueryClause } from '@bitcobblers/wod-wiki-ui';
import { MatrixCell, StateBar, VariantMatrix, WorkbenchStage } from '../testing/workbench';

interface TokenSlotPillWorkbenchArgs {
  type: QueryClause['type'];
  value: string;
  isActive: boolean;
  isCaretMatch: boolean;
  invalid: boolean;
  compact: boolean;
  removable: boolean;
  onClick: () => void;
  onRemove: () => void;
}

function TokenSlotPillWorkbench(args: TokenSlotPillWorkbenchArgs) {
  const [clicks, setClicks] = useState(0);
  const clause: QueryClause = { id: 'slot-1', type: args.type, label: args.type, value: args.value };

  return (
    <WorkbenchStage
      title="TokenSlotPill"
      description="Unified split-pill clause token with integrated icon, label, value, and removable action."
      maxWidth="md"
      centered
      footer={
        <StateBar
          items={[
            { label: 'type', value: args.type },
            { label: 'value', value: args.value || '(empty)' },
            { label: 'clicks', value: clicks, tone: clicks > 0 ? 'primary' : 'default' },
          ]}
        />
      }
    >
      <TokenSlotPill
        clause={clause}
        isActive={args.isActive}
        isCaretMatch={args.isCaretMatch}
        invalid={args.invalid}
        invalidReason={args.invalid ? 'Unsupported filter on this target' : undefined}
        compact={args.compact}
        onClick={() => {
          setClicks((n) => n + 1);
          args.onClick();
        }}
        onRemove={args.removable ? args.onRemove : undefined}
      />
    </WorkbenchStage>
  );
}

const meta: Meta<typeof TokenSlotPill> = {
  title: '2. Molecules/QueryPalette',
  component: TokenSlotPill,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    a11y: { test: 'error' },
  },
};

export default meta;

export const Workbench: StoryObj<TokenSlotPillWorkbenchArgs> = {
  args: {
    type: 'effort',
    value: 'thruster',
    isActive: false,
    isCaretMatch: false,
    invalid: false,
    compact: false,
    removable: true,
    onClick: fn(),
    onRemove: fn(),
  },
  argTypes: {
    type: {
      control: 'select',
      options: ['effort', 'metric', 'agg', 'groupby', 'time', 'notebook', 'tag', 'unit'],
    },
    value: { control: 'text' },
    isActive: { control: 'boolean' },
    isCaretMatch: { control: 'boolean' },
    invalid: { control: 'boolean' },
    compact: { control: 'boolean' },
    removable: { control: 'boolean' },
  },
  render: (args) => <TokenSlotPillWorkbench {...args} />,
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="TokenSlotPill Visual States"
      description="Default, active, caret-matched, empty placeholder, and invalid warning states."
      columns={3}
    >
      <MatrixCell label="Populated" meta="default">
        <TokenSlotPill clause={{ id: '1', type: 'effort', label: 'Effort', value: 'thruster' }} onClick={() => {}} onRemove={() => {}} />
      </MatrixCell>
      <MatrixCell label="Active" meta="isActive=true">
        <TokenSlotPill clause={{ id: '2', type: 'groupby', label: 'Group by', value: 'week' }} isActive onClick={() => {}} onRemove={() => {}} />
      </MatrixCell>
      <MatrixCell label="Caret Match" meta="isCaretMatch=true">
        <TokenSlotPill clause={{ id: '3', type: 'metric', label: 'Metric', value: 'totalVolume' }} isCaretMatch onClick={() => {}} />
      </MatrixCell>
      <MatrixCell label="Empty Slot" meta='value=""'>
        <TokenSlotPill clause={{ id: '4', type: 'time', label: 'Time', value: '' }} onClick={() => {}} />
      </MatrixCell>
      <MatrixCell label="Invalid Filter" meta="invalid=true">
        <TokenSlotPill
          clause={{ id: '5', type: 'equipment', label: 'Equipment', value: 'kettlebell' }}
          invalid
          invalidReason="Ignored for :note queries"
          onClick={() => {}}
          onRemove={() => {}}
        />
      </MatrixCell>
      <MatrixCell label="Compact" meta="compact=true">
        <TokenSlotPill clause={{ id: '6', type: 'unit', label: 'Unit', value: 'kg' }} compact onClick={() => {}} onRemove={() => {}} />
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const ClickAndRemoveCheck: StoryObj<TokenSlotPillWorkbenchArgs> = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  args: {
    type: 'effort',
    value: 'thruster',
    isActive: false,
    isCaretMatch: false,
    invalid: false,
    compact: false,
    removable: true,
    onClick: fn(),
    onRemove: fn(),
  },
  render: (args) => <TokenSlotPillWorkbench {...args} />,
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByTestId('token-slot-effort'));
    await expect(args.onClick).toHaveBeenCalledTimes(1);
    await userEvent.click(canvas.getByTestId('token-slot-remove-effort'));
    await expect(args.onRemove).toHaveBeenCalledTimes(1);
  },
};
