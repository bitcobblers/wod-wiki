/**
 * 3. Organisms / Navigation, Streams & Dialogs / StreamFeed
 *
 * Rich-preview feed grouped by date/dimension with readable workout scripts,
 * execution metric chips, and 44px touch-ready action pills.
 */
import type { Meta, StoryObj } from '@storybook/react-vite';
import { MemoryRouter } from 'react-router-dom';
import { expect, fn, within } from 'storybook/test';
import { StreamFeed } from '@app/views/stream/StreamFeed';
import type { StreamGroup } from '@app/lib/entryGrouping';
import {
  BLOCK_HIT_ENTRY,
  JOURNAL_NOTE_ENTRY,
  NOTEBOOK_LANDING_ENTRY,
  NOTEBOOK_WORKOUT_ENTRY,
  PLAYGROUND_NOTE_ENTRY,
  RESULT_ENTRY,
  SAMPLE_NOTEBOOK_TARGETS,
  SEGMENT_ENTRY,
  TODAY_DATE_KEY,
} from './entryFixtures';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../testing/workbench';

const SAMPLE_STREAM_GROUPS: StreamGroup[] = [
  {
    id: 'group-today',
    key: TODAY_DATE_KEY,
    label: `Today — ${TODAY_DATE_KEY}`,
    isToday: true,
    entries: [JOURNAL_NOTE_ENTRY, RESULT_ENTRY, SEGMENT_ENTRY],
  },
  {
    id: 'group-notebooks',
    key: '2026-10-18',
    label: 'Recent Library & Feed Workouts',
    isToday: false,
    entries: [NOTEBOOK_WORKOUT_ENTRY, BLOCK_HIT_ENTRY, NOTEBOOK_LANDING_ENTRY],
  },
  {
    id: 'group-undated',
    key: 'undated',
    label: 'Undated Scratchpads',
    isToday: false,
    entries: [PLAYGROUND_NOTE_ENTRY],
  },
];

interface StreamFeedStoryArgs {
  showPlaygroundAction: boolean;
  showAddToTodayAction: boolean;
  showMoveAction: boolean;
  includeUndatedGroup: boolean;
  onRunEntry: () => void;
  onSendToPlayground: () => void;
  onAddToToday: () => void;
  onMoveNotebook: () => void;
}

const meta: Meta<StreamFeedStoryArgs> = {
  title: '3. Organisms/Navigation, Streams & Dialogs/StreamFeed',
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <MemoryRouter initialEntries={['/notes']}>
        <Story />
      </MemoryRouter>
    ),
  ],
  args: {
    showPlaygroundAction: true,
    showAddToTodayAction: true,
    showMoveAction: true,
    includeUndatedGroup: true,
    onRunEntry: fn(),
    onSendToPlayground: fn(),
    onAddToToday: fn(),
    onMoveNotebook: fn(),
  },
  argTypes: {
    showPlaygroundAction: {
      control: 'boolean',
      description: 'Show the "Playground" intake pill on StreamFeed items',
    },
    showAddToTodayAction: {
      control: 'boolean',
      description: 'Show the "+ Add" journal clone pill on StreamFeed items',
    },
    showMoveAction: {
      control: 'boolean',
      description: 'Show the notebook Move menu action on StreamFeed items',
    },
    includeUndatedGroup: {
      control: 'boolean',
      description: 'Include the Undated Scratchpads group at the bottom',
    },
  },
};

export default meta;
type Story = StoryObj<StreamFeedStoryArgs>;

export const Workbench: Story = {
  render: (args) => {
    const groups = args.includeUndatedGroup
      ? SAMPLE_STREAM_GROUPS
      : SAMPLE_STREAM_GROUPS.filter((g) => g.id !== 'group-undated');
    const entries = groups.flatMap((g) => g.entries);

    return (
      <WorkbenchStage
        title="StreamFeed"
        description="Grouped workout stream feed with inline scripts, execution metric chips, and action pills."
        maxWidth="lg"
        padding="none"
        footer={
          <StateBar
            items={[
              { label: 'groups', value: groups.length, tone: 'primary' },
              { label: 'entries', value: entries.length },
              { label: 'playground', value: String(args.showPlaygroundAction) },
              { label: 'addToToday', value: String(args.showAddToTodayAction) },
            ]}
          />
        }
      >
        <StreamFeed
          groups={groups}
          batch={{
            visible: entries,
            total: entries.length,
            hasMore: false,
            sentinelRef: { current: null },
            growTo: () => {},
          }}
          stickyOffset={0}
          onRunEntry={args.onRunEntry}
          onSendToPlayground={args.showPlaygroundAction ? args.onSendToPlayground : undefined}
          onAddToToday={args.showAddToTodayAction ? args.onAddToToday : undefined}
          moveNotebookTargets={args.showMoveAction ? SAMPLE_NOTEBOOK_TARGETS : undefined}
          onMoveNotebook={args.showMoveAction ? args.onMoveNotebook : undefined}
        />
      </WorkbenchStage>
    );
  },
};

export const Matrix: Story = {
  parameters: { controls: { disable: true } },
  render: () => {
    const todayEntries = SAMPLE_STREAM_GROUPS[0].entries;
    const libraryEntries = SAMPLE_STREAM_GROUPS[1].entries;
    return (
      <VariantMatrix
        title="StreamFeed Action Surface Configurations"
        description="Full interactive actions (Run, Playground, Add, Move) vs. minimal read-only feed."
        columns={1}
      >
        <MatrixCell label="Full Action Bar (Today Group)" meta="Run + Playground + Add + Move" align="stretch">
          <div className="rounded-lg border border-border overflow-hidden">
            <StreamFeed
              groups={[SAMPLE_STREAM_GROUPS[0]]}
              batch={{
                visible: todayEntries,
                total: todayEntries.length,
                hasMore: false,
                sentinelRef: { current: null },
                growTo: () => {},
              }}
              stickyOffset={0}
              onRunEntry={() => {}}
              onSendToPlayground={() => {}}
              onAddToToday={() => {}}
              moveNotebookTargets={SAMPLE_NOTEBOOK_TARGETS}
              onMoveNotebook={() => {}}
            />
          </div>
        </MatrixCell>
        <MatrixCell label="Read-Only Preview (Library & Feed Workouts)" meta="no mutation pills" align="stretch">
          <div className="rounded-lg border border-border overflow-hidden">
            <StreamFeed
              groups={[SAMPLE_STREAM_GROUPS[1]]}
              batch={{
                visible: libraryEntries,
                total: libraryEntries.length,
                hasMore: false,
                sentinelRef: { current: null },
                growTo: () => {},
              }}
              stickyOffset={0}
              onRunEntry={() => {}}
            />
          </div>
        </MatrixCell>
      </VariantMatrix>
    );
  },
};

export const StreamFeedItemsTest: Story = {
  tags: ['!dev'],
  render: Workbench.render,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('stream-feed')).toBeVisible();
    await expect(canvas.getAllByTestId('stream-feed-item').length).toBeGreaterThanOrEqual(4);
  },
};
