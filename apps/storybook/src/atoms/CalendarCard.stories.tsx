import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';
import { CalendarCard } from '@/components/atoms/CalendarCard';

const SAMPLE_ENTRIES = new Set([
  '2026-04-02',
  '2026-04-05',
  '2026-04-08',
  '2026-04-12',
  '2026-04-15',
  '2026-04-18',
  '2026-04-22',
]);

function parseIsoDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y || 2026, (m || 4) - 1, d || 15);
}

interface CalendarCardWorkbenchArgs {
  selectedIso: string;
  showEntryDots: boolean;
  disabled: boolean;
}

function CalendarCardDemo({ selectedIso, showEntryDots, disabled }: CalendarCardWorkbenchArgs) {
  const [selected, setSelected] = useState<Date>(() => parseIsoDate(selectedIso));

  return (
    <div className="max-w-xs rounded-xl border border-border bg-card p-4 space-y-2">
      <CalendarCard
        key={selectedIso}
        selectedDate={selected}
        onDateSelect={(date) => setSelected(date)}
        entryDates={showEntryDots ? SAMPLE_ENTRIES : new Set()}
        disabled={disabled}
      />
      <div className="border-t border-border pt-2 font-mono text-xs text-muted-foreground tabular-nums">
        selected={selected.toISOString().slice(0, 10)}
      </div>
    </div>
  );
}

const meta: Meta<typeof CalendarCard> = {
  title: '1. Atoms/CalendarCard',
  component: CalendarCard,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    a11y: { test: 'error' },
  },
};

export default meta;

export const Workbench: StoryObj<CalendarCardWorkbenchArgs> = {
  args: {
    selectedIso: '2026-04-15',
    showEntryDots: true,
    disabled: false,
  },
  argTypes: {
    selectedIso: {
      control: 'text',
      description: 'Selected date in YYYY-MM-DD format',
    },
    showEntryDots: {
      control: 'boolean',
      description: 'Displays workout entry indicator dots on dates with logged notes',
    },
    disabled: { control: 'boolean' },
  },
  render: (args) => <CalendarCardDemo {...args} />,
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <div className="max-w-4xl grid grid-cols-1 gap-4 md:grid-cols-3">
      <section className="rounded-xl border border-border bg-card p-4 space-y-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          With Workout Entries
        </h2>
        <CalendarCard
          selectedDate={parseIsoDate('2026-04-15')}
          onDateSelect={() => {}}
          entryDates={SAMPLE_ENTRIES}
        />
      </section>
      <section className="rounded-xl border border-border bg-card p-4 space-y-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Empty Month
        </h2>
        <CalendarCard
          selectedDate={parseIsoDate('2026-04-15')}
          onDateSelect={() => {}}
          entryDates={new Set()}
        />
      </section>
      <section className="rounded-xl border border-border bg-card p-4 space-y-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Disabled
        </h2>
        <CalendarCard
          selectedDate={parseIsoDate('2026-04-15')}
          onDateSelect={() => {}}
          entryDates={SAMPLE_ENTRIES}
          disabled
        />
      </section>
    </div>
  ),
};

export const SelectDateInteraction: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => (
    <CalendarCardDemo selectedIso="2026-04-15" showEntryDots={true} disabled={false} />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const todayBtn = canvas.getByRole('button', { name: 'Today' });
    await expect(todayBtn).toBeEnabled();
    await userEvent.click(todayBtn);
    await expect(canvas.getByText(/selected=/)).toBeVisible();
  },
};
