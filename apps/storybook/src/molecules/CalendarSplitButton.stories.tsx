import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { Plus } from 'lucide-react';
import { CalendarSplitButton } from '@/components/molecules/CalendarSplitButton';
import type { INavActivation } from '@/nav/navTypes';
import { MatrixCell, StateBar, VariantMatrix, WorkbenchStage } from '../testing/workbench';

const ENTRY_DATES = new Set(['2026-10-12', '2026-10-18', '2026-10-24']);

interface CalendarSplitWorkbenchArgs {
  size: 'sm' | 'default';
  primaryLabel: string;
  hasInitialDate: boolean;
  onPrimary: () => void;
}

function CalendarSplitWorkbench(args: CalendarSplitWorkbenchArgs) {
  const [selectedDate, setSelectedDate] = useState<Date | null>(
    args.hasInitialDate ? new Date('2026-10-24T12:00:00Z') : null,
  );
  const [clicks, setClicks] = useState(0);

  const primary: INavActivation = {
    id: 'new-workout',
    label: args.primaryLabel,
    icon: Plus,
    action: {
      type: 'call',
      handler: () => {
        setClicks((n) => n + 1);
        args.onPrimary();
      },
    },
  };

  return (
    <WorkbenchStage
      title="CalendarSplitButton"
      description="Split action button pairing a primary journal action with a CalendarCard date-picker popover."
      maxWidth="md"
      centered
      footer={
        <StateBar
          items={[
            { label: 'size', value: args.size },
            { label: 'selectedDate', value: selectedDate ? selectedDate.toISOString().slice(0, 10) : 'none', tone: selectedDate ? 'primary' : 'default' },
            { label: 'primaryClicks', value: clicks },
          ]}
        />
      }
    >
      <CalendarSplitButton
        primary={primary}
        selectedDate={selectedDate}
        onDateSelect={setSelectedDate}
        entryDates={ENTRY_DATES}
        size={args.size}
      />
    </WorkbenchStage>
  );
}

const meta: Meta<typeof CalendarSplitButton> = {
  title: '2. Molecules/CalendarSplitButton',
  component: CalendarSplitButton,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
  },
};

export default meta;

export const Workbench: StoryObj<CalendarSplitWorkbenchArgs> = {
  args: {
    size: 'default',
    primaryLabel: 'New Note',
    hasInitialDate: true,
    onPrimary: fn(),
  },
  argTypes: {
    size: { control: 'inline-radio', options: ['sm', 'default'] },
    primaryLabel: { control: 'text' },
    hasInitialDate: { control: 'boolean' },
  },
  render: (args) => (
    <CalendarSplitWorkbench key={String(args.hasInitialDate)} {...args} />
  ),
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => {
    const primary: INavActivation = {
      id: 'new',
      label: 'Log Workout',
      icon: Plus,
      action: { type: 'call', handler: () => {} },
    };
    return (
      <VariantMatrix
        title="CalendarSplitButton States"
        description="Compact vs default sizing, with and without a selected date."
        columns={2}
      >
        <MatrixCell label="Default (No Date)" meta='size="default"' align="center">
          <CalendarSplitButton primary={primary} selectedDate={null} onDateSelect={() => {}} entryDates={ENTRY_DATES} />
        </MatrixCell>
        <MatrixCell label="Default (Date Selected)" meta="Oct 24" align="center">
          <CalendarSplitButton
            primary={primary}
            selectedDate={new Date('2026-10-24T12:00:00Z')}
            onDateSelect={() => {}}
            entryDates={ENTRY_DATES}
          />
        </MatrixCell>
        <MatrixCell label="Small (No Date)" meta='size="sm"' align="center">
          <CalendarSplitButton primary={primary} selectedDate={null} onDateSelect={() => {}} size="sm" />
        </MatrixCell>
        <MatrixCell label="Small (Date Selected)" meta='size="sm" · Oct 24' align="center">
          <CalendarSplitButton
            primary={primary}
            selectedDate={new Date('2026-10-24T12:00:00Z')}
            onDateSelect={() => {}}
            size="sm"
          />
        </MatrixCell>
      </VariantMatrix>
    );
  },
};

export const PrimaryClickAndPopoverCheck: StoryObj<CalendarSplitWorkbenchArgs> = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  args: {
    size: 'default',
    primaryLabel: 'New Note',
    hasInitialDate: false,
    onPrimary: fn(),
  },
  render: (args) => <CalendarSplitWorkbench {...args} />,
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'New Note' }));
    await expect(args.onPrimary).toHaveBeenCalledTimes(1);
    const trigger = canvas.getByRole('button', { name: /Select date/i });
    await userEvent.click(trigger);
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  },
};
