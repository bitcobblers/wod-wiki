/**
 * 3. Organisms / Navigation, Streams & Dialogs / Calendar Agenda & Planner
 *
 * Documents the two temporal Library / Stream layouts:
 * - `CalendarAgendaView`: Month-based chronological agenda with 31-day density
 *   ribbon, sticky day headers, per-day `+` creation button, and Undated Shelf.
 * - `CalendarPlannerView`: Week-by-week training board with notebook-tinted
 *   `CalendarEntryChip`s and 1-tap scheduling cells.
 * - `CalendarEntryChip` & `CalendarMonthBar`: Shared calendar chrome pieces.
 */
import type { Meta, StoryObj } from '@storybook/react-vite';
import { MemoryRouter } from 'react-router-dom';
import { expect, fn, within } from 'storybook/test';
import { CalendarAgendaView } from '@app/views/stream/CalendarAgendaView';
import { CalendarPlannerView } from '@app/views/stream/CalendarPlannerView';
import { CalendarEntryChip, CalendarMonthBar, useCalendarMonth } from '@app/views/stream/CalendarChrome';
import {
  ALL_ENTRY_FLAVORS,
  CALENDAR_MONTH_ENTRIES,
  SAMPLE_NOTEBOOK_TARGETS,
} from './entryFixtures';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../testing/workbench';

interface CalendarStoryArgs {
  viewMode: 'agenda' | 'planner';
  includeUndatedShelf: boolean;
  emptyState: boolean;
  onAddToToday: () => void;
  onRunStart: () => void;
  onCreateOnDay: () => void;
  onMoveNotebook: () => void;
}

const meta: Meta<CalendarStoryArgs> = {
  title: '3. Organisms/Navigation, Streams & Dialogs/Calendar Agenda & Planner',
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <MemoryRouter initialEntries={['/notes']}>
        <Story />
      </MemoryRouter>
    ),
  ],
  args: {
    viewMode: 'agenda',
    includeUndatedShelf: true,
    emptyState: false,
    onAddToToday: fn(),
    onRunStart: fn(),
    onCreateOnDay: fn(),
    onMoveNotebook: fn(),
  },
  argTypes: {
    viewMode: {
      control: 'inline-radio',
      options: ['agenda', 'planner'],
      description: 'Switch between chronological Month Agenda and 7-column Weekly Planner Board',
    },
    includeUndatedShelf: {
      control: 'boolean',
      description: 'Include undated scratchpad entries so the Calendar Undated Shelf renders at the bottom',
    },
    emptyState: {
      control: 'boolean',
      description: 'Simulate zero matching search entries with recovery overlay',
    },
  },
};

export default meta;
type Story = StoryObj<CalendarStoryArgs>;

export const Workbench: Story = {
  render: (args) => {
    const entries = args.emptyState
      ? []
      : args.includeUndatedShelf
        ? CALENDAR_MONTH_ENTRIES
        : CALENDAR_MONTH_ENTRIES.filter((e) => e.date !== null);

    return (
      <WorkbenchStage
        title={args.viewMode === 'agenda' ? 'CalendarAgendaView' : 'CalendarPlannerView'}
        description="Temporal calendar projections for scheduled workout notes and undated scratchpads."
        maxWidth="xl"
        padding="none"
        data-testid={args.viewMode === 'agenda' ? 'calendar-agenda-story' : 'calendar-planner-story'}
        footer={
          <StateBar
            items={[
              { label: 'view', value: args.viewMode, tone: 'primary' },
              { label: 'entries', value: entries.length },
              { label: 'undatedShelf', value: String(args.includeUndatedShelf) },
              { label: 'empty', value: String(args.emptyState) },
            ]}
          />
        }
      >
        {args.viewMode === 'agenda' ? (
          <CalendarAgendaView
            entries={entries}
            stickyOffset={0}
            onAddToToday={args.onAddToToday}
            onRunStart={args.onRunStart}
            onCreateOnDay={args.onCreateOnDay}
            moveNotebookTargets={SAMPLE_NOTEBOOK_TARGETS}
            onMoveNotebook={args.onMoveNotebook}
          />
        ) : (
          <CalendarPlannerView
            entries={entries}
            monthParam={args.emptyState ? '2026-11' : undefined}
            onAddToToday={args.onAddToToday}
            onRunStart={args.onRunStart}
            onCreateOnDay={args.onCreateOnDay}
            moveNotebookTargets={SAMPLE_NOTEBOOK_TARGETS}
            onMoveNotebook={args.onMoveNotebook}
            emptyMessage={args.emptyState ? 'No entries match your search.' : undefined}
            emptyRemedies={
              args.emptyState
                ? [{ id: 'clear-filters', label: 'Clear filters (2)', apply: fn() }]
                : undefined
            }
          />
        )}
      </WorkbenchStage>
    );
  },
};

function CalendarChromeSpecimen() {
  const nav = useCalendarMonth();
  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-border bg-background overflow-hidden">
        <CalendarMonthBar nav={nav} meta="9 scheduled entries in view · 1 undated scratchpad" />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
        {ALL_ENTRY_FLAVORS.map((entry) => (
          <div key={entry.id} className="space-y-1">
            <span className="text-[10px] font-mono text-muted-foreground block">
              {entry.kind} · {entry.sourceNotebook}
            </span>
            <CalendarEntryChip entry={entry} />
          </div>
        ))}
      </div>
    </div>
  );
}

export const Matrix: Story = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="Calendar Agenda, Planner & Chrome"
      description="Month agenda, weekly planner grid, empty search overlay, and notebook-accented entry chips."
      columns={1}
    >
      <MatrixCell label="Month Agenda Layout" meta="CalendarAgendaView" align="stretch">
        <div className="rounded-lg border border-border overflow-hidden">
          <CalendarAgendaView
            entries={CALENDAR_MONTH_ENTRIES}
            stickyOffset={0}
            onAddToToday={() => {}}
            onRunStart={() => {}}
            onCreateOnDay={() => {}}
            moveNotebookTargets={SAMPLE_NOTEBOOK_TARGETS}
            onMoveNotebook={() => {}}
          />
        </div>
      </MatrixCell>
      <MatrixCell label="Weekly Planner Board" meta="CalendarPlannerView" align="stretch">
        <div className="rounded-lg border border-border overflow-hidden">
          <CalendarPlannerView
            entries={CALENDAR_MONTH_ENTRIES}
            onAddToToday={() => {}}
            onRunStart={() => {}}
            onCreateOnDay={() => {}}
            moveNotebookTargets={SAMPLE_NOTEBOOK_TARGETS}
            onMoveNotebook={() => {}}
          />
        </div>
      </MatrixCell>
      <MatrixCell label="Empty Search Planner Overlay" meta="entries=[] + emptyRemedies" align="stretch">
        <div className="rounded-lg border border-border overflow-hidden">
          <CalendarPlannerView
            entries={[]}
            monthParam="2026-11"
            onCreateOnDay={() => {}}
            emptyMessage="No entries match your search."
            emptyRemedies={[{ id: 'clear-filters', label: 'Clear filters (2)', apply: () => {} }]}
          />
        </div>
      </MatrixCell>
      <MatrixCell label="CalendarMonthBar & CalendarEntryChip Flavors" meta="CalendarChrome" align="stretch">
        <CalendarChromeSpecimen />
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const MonthAgendaInteraction: Story = {
  tags: ['!dev'],
  args: { viewMode: 'agenda', includeUndatedShelf: true, emptyState: false },
  render: Workbench.render,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('calendar-agenda-story')).toBeVisible();
    await expect(canvas.getAllByTestId('calendar-agenda-day').length).toBeGreaterThan(0);
  },
};

export const WeeklyPlannerInteraction: Story = {
  tags: ['!dev'],
  args: { viewMode: 'planner', includeUndatedShelf: true, emptyState: false },
  render: Workbench.render,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('calendar-planner-story')).toBeVisible();
    await expect(canvas.getAllByTestId('calendar-entry-chip').length).toBeGreaterThan(0);
  },
};

export const EmptySearchPlannerInteraction: Story = {
  tags: ['!dev'],
  args: { viewMode: 'planner', includeUndatedShelf: false, emptyState: true },
  render: Workbench.render,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('calendar-planner-story')).toBeVisible();
    await expect(canvas.getAllByTestId('calendar-planner-week').length).toBeGreaterThanOrEqual(4);
    await expect(canvas.getByTestId('calendar-empty-overlay')).toBeVisible();
  },
};
