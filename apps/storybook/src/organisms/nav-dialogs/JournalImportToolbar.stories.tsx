import { useEffect, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import { JournalImportToolbar } from '@app/components/organisms/journal/JournalImportToolbar';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../../testing/workbench';

interface JournalImportToolbarWorkbenchArgs {
  hasSelectedDate: boolean;
  isLoading: boolean;
  highlightEntries: boolean;
}

const SAMPLE_SELECTED_DATE = new Date(2026, 8, 24);
const SAMPLE_ENTRY_DATES = new Set(['2026-09-21', '2026-09-24', '2026-09-26']);

function JournalImportToolbarWorkbenchHarness({
  hasSelectedDate,
  isLoading,
  highlightEntries,
}: JournalImportToolbarWorkbenchArgs) {
  const [selectedDate, setSelectedDate] = useState<Date | null>(
    hasSelectedDate ? SAMPLE_SELECTED_DATE : null,
  );
  const [importCount, setImportCount] = useState(0);
  const [lastAction, setLastAction] = useState('idle');

  useEffect(() => {
    setSelectedDate(hasSelectedDate ? SAMPLE_SELECTED_DATE : null);
  }, [hasSelectedDate]);

  return (
    <WorkbenchStage
      title="JournalImportToolbar"
      description="Split action pill for importing a workout into today's journal or scheduling it onto a future calendar date."
      maxWidth="md"
      centered
      footer={
        <StateBar
          items={[
            { label: 'selectedDate', value: selectedDate ? selectedDate.toISOString().slice(0, 10) : 'none', tone: selectedDate ? 'primary' : 'default' },
            { label: 'isLoading', value: String(isLoading), tone: isLoading ? 'warning' : 'default' },
            { label: 'imports', value: importCount, tone: importCount > 0 ? 'success' : 'default' },
            { label: 'lastAction', value: lastAction },
          ]}
        />
      }
    >
      <JournalImportToolbar
        selectedDate={selectedDate}
        isLoading={isLoading}
        entryDates={highlightEntries ? SAMPLE_ENTRY_DATES : undefined}
        onImportToday={async () => {
          setImportCount((c) => c + 1);
          setLastAction('imported-today');
        }}
        onDateSelect={async (date) => {
          setSelectedDate(date);
          setImportCount((c) => c + 1);
          setLastAction(`scheduled:${date.toISOString().slice(0, 10)}`);
        }}
      />
    </WorkbenchStage>
  );
}

const meta: Meta<typeof JournalImportToolbar> = {
  title: '3. Organisms/Navigation, Streams & Dialogs/JournalImportToolbar',
  component: JournalImportToolbar,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
  },
};

export default meta;

export const Workbench: StoryObj<JournalImportToolbarWorkbenchArgs> = {
  args: {
    hasSelectedDate: false,
    isLoading: false,
    highlightEntries: true,
  },
  argTypes: {
    hasSelectedDate: {
      control: 'boolean',
      description: 'Displays a preselected scheduled date badge beside the calendar trigger',
    },
    isLoading: {
      control: 'boolean',
      description: 'Disables both halves of the split toolbar while a parent mutation is running',
    },
    highlightEntries: {
      control: 'boolean',
      description: 'Passes existing journal entry dates to the calendar popover',
    },
  },
  render: (args) => <JournalImportToolbarWorkbenchHarness {...args} />,
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="JournalImportToolbar — Split Button States"
      description="Comparison across default, scheduled date, and loading states."
      columns={3}
    >
      <MatrixCell label="Default" meta="selectedDate={null}">
        <JournalImportToolbar
          selectedDate={null}
          entryDates={SAMPLE_ENTRY_DATES}
          onImportToday={async () => {}}
          onDateSelect={async () => {}}
        />
      </MatrixCell>

      <MatrixCell label="With Selected Date" meta="selectedDate={2026-09-24}">
        <JournalImportToolbar
          selectedDate={SAMPLE_SELECTED_DATE}
          entryDates={SAMPLE_ENTRY_DATES}
          onImportToday={async () => {}}
          onDateSelect={async () => {}}
        />
      </MatrixCell>

      <MatrixCell label="Loading / Busy" meta="isLoading={true}">
        <JournalImportToolbar
          selectedDate={SAMPLE_SELECTED_DATE}
          isLoading
          onImportToday={async () => {}}
          onDateSelect={async () => {}}
        />
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const ImportTodayAndPopoverInteraction: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => (
    <JournalImportToolbarWorkbenchHarness
      hasSelectedDate={false}
      isLoading={false}
      highlightEntries
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const importBtn = canvas.getByRole('button', { name: /Import Today/i });
    await userEvent.click(importBtn);
    await expect(canvas.getByText('imported-today')).toBeVisible();

    const dateTrigger = canvas.getByRole('button', { name: /Plan for future date/i });
    await userEvent.click(dateTrigger);
    const body = within(canvasElement.ownerDocument.body);
    await expect(await body.findByLabelText(/Plan date/i)).toBeVisible();
  },
};
