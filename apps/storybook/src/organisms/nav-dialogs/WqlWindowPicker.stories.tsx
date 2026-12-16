import { useEffect, useMemo, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import { WqlWindowPicker } from '@app/views/stream/WqlWindowPicker';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../../testing/workbench';

function buildCurrentMonthHighlights(): Set<string> {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return new Set([2, 5, 9, 12, 16, 19, 23].map((d) => `${y}-${m}-${String(d).padStart(2, '0')}`));
}

const QUERY_PRESETS = [
  ':note',
  ':note last 2w',
  ':note last 8w',
  ':note{tags:benchmark} last 4w',
  ':note from 2026-10-01 to 2026-10-15',
] as const;

interface WqlWindowPickerWorkbenchArgs {
  initialQuery: (typeof QUERY_PRESETS)[number];
  showHighlightDates: boolean;
}

function WqlWindowPickerHarness({
  initialQuery,
  showHighlightDates,
}: WqlWindowPickerWorkbenchArgs) {
  const [query, setQuery] = useState<string>(initialQuery);
  const highlights = useMemo(() => buildCurrentMonthHighlights(), []);

  useEffect(() => {
    setQuery(initialQuery);
  }, [initialQuery]);

  return (
    <WorkbenchStage
      title="WqlWindowPicker"
      description="Time-window popover that rewrites relative (`last 4w`) and explicit (`from … to …`) WQL window clauses while preserving the rest of the query."
      footer={
        <StateBar
          items={[
            { label: 'wql', value: query, tone: 'primary' },
            { label: 'highlights', value: showHighlightDates ? `${highlights.size} days` : 'none' },
          ]}
        />
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <span className="text-xs text-muted-foreground">
          Choose a preset window or click two dates in the calendar grid to form an explicit range.
        </span>
        <WqlWindowPicker
          query={query}
          onQueryChange={setQuery}
          highlightDates={showHighlightDates ? highlights : undefined}
        />
      </div>
    </WorkbenchStage>
  );
}

const meta: Meta<typeof WqlWindowPicker> = {
  title: '3. Organisms/Navigation, Streams & Dialogs/WqlWindowPicker',
  component: WqlWindowPicker,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
  },
};

export default meta;

export const Workbench: StoryObj<WqlWindowPickerWorkbenchArgs> = {
  args: {
    initialQuery: ':note{tags:benchmark} last 4w',
    showHighlightDates: true,
  },
  argTypes: {
    initialQuery: {
      control: 'select',
      options: [...QUERY_PRESETS],
      description: 'Seed WQL query parsed by WqlWindowPicker',
    },
    showHighlightDates: {
      control: 'boolean',
      description: 'Displays activity dot indicators under dates with logged sessions',
    },
  },
  render: (args) => <WqlWindowPickerHarness {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const trigger = canvas.getByTestId('wql-window-picker-trigger');
    await expect(trigger).toHaveTextContent('last 4w');
    await userEvent.click(trigger);
    const body = within(canvasElement.ownerDocument.body);
    const twoWeekPreset = await body.findByTestId('wql-window-preset-last 2w');
    await userEvent.click(twoWeekPreset);
    await expect(trigger).toHaveTextContent('last 2w');
    const clearBtn = canvas.getByTestId('wql-window-picker-clear');
    await userEvent.click(clearBtn);
    await expect(trigger).toHaveTextContent('All time');
  },
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => {
    const highlights = buildCurrentMonthHighlights();
    return (
      <VariantMatrix
        title="WqlWindowPicker Window States"
        description="Compares all-time (no clear button), relative window, explicit date range, and highlighted activity dates."
        columns={2}
      >
        <MatrixCell label="All Time (No Window)" meta=":note">
          <WqlWindowPicker query=":note" onQueryChange={() => {}} />
        </MatrixCell>

        <MatrixCell label="Relative Window" meta=":note last 4w">
          <WqlWindowPicker query=":note last 4w" onQueryChange={() => {}} />
        </MatrixCell>

        <MatrixCell label="Explicit Date Range" meta="from 2026-10-01 to 2026-10-15">
          <WqlWindowPicker
            query=":note from 2026-10-01 to 2026-10-15"
            onQueryChange={() => {}}
          />
        </MatrixCell>

        <MatrixCell label="With Highlighted Activity Days" meta="7 active dates in current month">
          <WqlWindowPicker
            query=":note last 8w"
            onQueryChange={() => {}}
            highlightDates={highlights}
          />
        </MatrixCell>
      </VariantMatrix>
    );
  },
};
