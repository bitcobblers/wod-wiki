import type { Meta, StoryObj } from '@storybook/react-vite';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';
import {
  Calendar,
  CalendarDay,
  CalendarGrid,
  CalendarHeading,
  CalendarNext,
  CalendarPrevious,
  CalendarWeekday,
  CalendarWeekdays,
  CalendarWeeks,
} from '@bitcobblers/wod-wiki-ui/primitives';

interface CalendarWorkbenchArgs {
  defaultValue: string;
  weekStartsOn: 0 | 1;
  disabled: boolean;
  restrictRange: boolean;
}

function CalendarSpecimen({
  defaultValue,
  weekStartsOn,
  disabled,
  restrictRange,
}: CalendarWorkbenchArgs) {
  const [selected, setSelected] = useState<string | null>(defaultValue);

  return (
    <div className="max-w-xs rounded-xl border border-border bg-card p-4 space-y-3">
      <Calendar
        key={`${defaultValue}-${weekStartsOn}-${String(restrictRange)}`}
        value={selected}
        onValueChange={(next) => {
          if (typeof next === 'string' || next === null) {
            setSelected(next);
          }
        }}
        defaultMonth="2026-04"
        weekStartsOn={weekStartsOn}
        disabled={disabled}
        min={restrictRange ? '2026-04-06' : undefined}
        max={restrictRange ? '2026-04-24' : undefined}
        className="flex flex-col gap-2 text-foreground data-disabled:opacity-100"
      >
        <div className="flex items-center justify-between gap-2 px-1">
          <CalendarPrevious
            data-variant="ghost"
            aria-label="Previous month"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-transparent text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </CalendarPrevious>
          <CalendarHeading className="text-sm font-semibold text-foreground" />
          <CalendarNext
            data-variant="ghost"
            aria-label="Next month"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-transparent text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </CalendarNext>
        </div>
        <CalendarGrid className="w-full table-fixed border-separate border-spacing-0.5">
          <CalendarWeekdays>
            {(index) => (
              <CalendarWeekday
                index={index}
                className="h-7 text-center text-xs font-semibold text-muted-foreground"
              />
            )}
          </CalendarWeekdays>
          <CalendarWeeks>
            {(cell) => (
              <CalendarDay
                value={cell.date}
                className="h-8 w-full rounded-md text-center text-xs font-medium tabular-nums text-foreground transition-colors hover:bg-muted data-outside:font-normal data-outside:text-muted-foreground data-disabled:cursor-not-allowed data-disabled:text-muted-foreground data-selected:bg-primary data-selected:text-primary-foreground data-selected:font-bold"
              />
            )}
          </CalendarWeeks>
        </CalendarGrid>
      </Calendar>
      <div className="border-t border-border pt-2 font-mono text-xs text-muted-foreground tabular-nums">
        selected={selected ?? 'none'}
      </div>
    </div>
  );
}

const meta: Meta<typeof Calendar> = {
  title: '1. Atoms/Calendar',
  component: Calendar,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    a11y: { test: 'error' },
  },
};

export default meta;

export const Workbench: StoryObj<CalendarWorkbenchArgs> = {
  args: {
    defaultValue: '2026-04-15',
    weekStartsOn: 1,
    disabled: false,
    restrictRange: false,
  },
  argTypes: {
    defaultValue: {
      control: 'text',
      description: 'Selected ISO date string (YYYY-MM-DD)',
    },
    weekStartsOn: {
      control: 'inline-radio',
      options: [0, 1],
      description: '0 = Sunday, 1 = Monday',
    },
    disabled: { control: 'boolean' },
    restrictRange: {
      control: 'boolean',
      description: 'Enables min/max bounds (2026-04-06 to 2026-04-24)',
    },
  },
  render: (args) => <CalendarSpecimen {...args} />,
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <div className="max-w-4xl grid grid-cols-1 gap-4 md:grid-cols-3">
      <div className="space-y-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Monday Start (Default)
        </h2>
        <CalendarSpecimen
          defaultValue="2026-04-15"
          weekStartsOn={1}
          disabled={false}
          restrictRange={false}
        />
      </div>
      <div className="space-y-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Bounded Range (Disabled Dates)
        </h2>
        <CalendarSpecimen
          defaultValue="2026-04-15"
          weekStartsOn={0}
          disabled={false}
          restrictRange={true}
        />
      </div>
      <div className="space-y-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Disabled Calendar
        </h2>
        <CalendarSpecimen
          defaultValue="2026-04-15"
          weekStartsOn={1}
          disabled={true}
          restrictRange={false}
        />
      </div>
    </div>
  ),
};

export const MonthNavigationInteraction: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => (
    <CalendarSpecimen
      defaultValue="2026-04-15"
      weekStartsOn={1}
      disabled={false}
      restrictRange={false}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(/April 2026/i)).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Next month' }));
    await expect(canvas.getByText(/May 2026/i)).toBeVisible();
  },
};
