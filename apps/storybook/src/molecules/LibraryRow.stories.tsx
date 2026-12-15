import type { Meta, StoryObj } from '@storybook/react-vite';
import { MemoryRouter } from 'react-router-dom';
import { expect, fn, userEvent, within } from 'storybook/test';
import { LibraryRow } from '@app/views/library/LibraryRow';
import {
  ALL_ENTRY_FLAVORS,
  BLOCK_HIT_ENTRY,
  DASHBOARD_ENTRY,
  EFFORT_ENTRY,
  EQUIPMENT_ENTRY,
  GUIDE_NOTE_ENTRY,
  JOURNAL_NOTE_ENTRY,
  NOTEBOOK_LANDING_ENTRY,
  NOTEBOOK_WORKOUT_ENTRY,
  PLAYGROUND_NOTE_ENTRY,
  RESULT_ENTRY,
  SAMPLE_NOTEBOOK_TARGETS,
  SEGMENT_ENTRY,
  TAG_ENTRY,
} from '../views/entryFixtures';
import { MatrixCell, StateBar, VariantMatrix, WorkbenchStage } from '../testing/workbench';

const FLAVOR_MAP = {
  journalNote: JOURNAL_NOTE_ENTRY,
  notebookWorkout: NOTEBOOK_WORKOUT_ENTRY,
  notebookLanding: NOTEBOOK_LANDING_ENTRY,
  playgroundScratchpad: PLAYGROUND_NOTE_ENTRY,
  guideNote: GUIDE_NOTE_ENTRY,
  blockHit: BLOCK_HIT_ENTRY,
  sessionResult: RESULT_ENTRY,
  telemetrySegment: SEGMENT_ENTRY,
  effortDefinition: EFFORT_ENTRY,
  dashboardNote: DASHBOARD_ENTRY,
  equipmentItem: EQUIPMENT_ENTRY,
  typedTag: TAG_ENTRY,
} as const;

interface LibraryRowStoryArgs {
  flavor: keyof typeof FLAVOR_MAP;
  tone: 'primary' | 'secondary';
  dateLabel: string;
  showMoveTargets: boolean;
  onAddToToday: () => void;
  onRunStart: () => void;
  onMoveNotebook: () => void;
}

const meta: Meta<LibraryRowStoryArgs> = {
  title: '2. Molecules/LibraryRow',
  component: LibraryRow as unknown as Meta<LibraryRowStoryArgs>['component'],
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <MemoryRouter>
        <Story />
      </MemoryRouter>
    ),
  ],
  parameters: {
    layout: 'padded',
  },
};

export default meta;
type Story = StoryObj<LibraryRowStoryArgs>;

export const Workbench: Story = {
  args: {
    flavor: 'journalNote',
    tone: 'secondary',
    dateLabel: 'Oct 24',
    showMoveTargets: true,
    onAddToToday: fn(),
    onRunStart: fn(),
    onMoveNotebook: fn(),
  },
  argTypes: {
    flavor: {
      control: 'select',
      options: Object.keys(FLAVOR_MAP),
      description: 'Select any of the 12 Entry kinds / note catalog flavors',
    },
    tone: {
      control: 'inline-radio',
      options: ['secondary', 'primary'],
      description: 'Visual emphasis (`primary` highlights today’s featured entry)',
    },
    dateLabel: {
      control: 'text',
      description: 'Right-hand sticky date label',
    },
    showMoveTargets: {
      control: 'boolean',
      description: 'Enable the Move-to-Notebook folder dropdown on editable notes',
    },
  },
  render: (args) => {
    const entry = FLAVOR_MAP[args.flavor] ?? JOURNAL_NOTE_ENTRY;
    return (
      <WorkbenchStage
        title="LibraryRow"
        description="Unified library stream row adapting icons, metadata chips, previews, and actions across all 12 Entry types."
        maxWidth="lg"
        footer={
          <StateBar
            items={[
              { label: 'flavor', value: args.flavor, tone: 'primary' },
              { label: 'kind', value: entry.kind },
              { label: 'tone', value: args.tone },
            ]}
          />
        }
      >
        <div
          className="divide-y divide-border/60 overflow-hidden rounded-lg border border-border bg-card"
          data-testid="library-row-Interactive"
        >
          <LibraryRow
            entry={entry}
            tone={args.tone}
            dateLabel={args.dateLabel || undefined}
            onAddToToday={args.onAddToToday}
            onRunStart={args.onRunStart}
            moveNotebookTargets={args.showMoveTargets ? SAMPLE_NOTEBOOK_TARGETS : undefined}
            onMoveNotebook={args.showMoveTargets ? args.onMoveNotebook : undefined}
          />
        </div>
      </WorkbenchStage>
    );
  },
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="All 12 LibraryRow Entry Flavors"
      description="Complete catalog of note, block, result, segment, effort, dashboard, equipment, and tag rows."
      columns={1}
    >
      <MatrixCell label="Full Entry Catalog" meta="12 flavors" align="stretch">
        <div
          className="divide-y divide-border/60 overflow-hidden rounded-lg border border-border bg-card"
          data-testid="all-entry-flavors-catalog"
        >
          {ALL_ENTRY_FLAVORS.map((entry) => (
            <LibraryRow
              key={entry.id}
              entry={entry}
              dateLabel={entry.date ?? 'Undated'}
              onAddToToday={() => {}}
              onRunStart={() => {}}
              moveNotebookTargets={SAMPLE_NOTEBOOK_TARGETS}
              onMoveNotebook={() => {}}
            />
          ))}
        </div>
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const KeyboardFocusAndAddCheck: Story = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  args: {
    flavor: 'journalNote',
    tone: 'secondary',
    dateLabel: 'Oct 24',
    showMoveTargets: true,
    onAddToToday: fn(),
    onRunStart: fn(),
    onMoveNotebook: fn(),
  },
  render: (args) => (
    <div className="max-w-3xl divide-y divide-border/60 overflow-hidden rounded-xl border border-border bg-card">
      <LibraryRow
        entry={FLAVOR_MAP[args.flavor]}
        tone={args.tone}
        dateLabel={args.dateLabel}
        onAddToToday={args.onAddToToday}
        onRunStart={args.onRunStart}
        moveNotebookTargets={SAMPLE_NOTEBOOK_TARGETS}
        onMoveNotebook={args.onMoveNotebook}
      />
    </div>
  ),
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const row = canvas.getByTestId('library-row-note');
    await expect(row).toBeVisible();

    await userEvent.tab();
    const primaryLink = within(row).getByRole('link', { name: 'Morning Benchmark — Fran' });
    await expect(document.activeElement).toBe(primaryLink);

    const addBtn = canvas.queryByTestId('action-add');
    if (addBtn) {
      await userEvent.click(addBtn);
      await expect(args.onAddToToday).toHaveBeenCalled();
    }
  },
};

export const CatalogContentCheck: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => (
    <div
      className="max-w-4xl divide-y divide-border/60 overflow-hidden rounded-xl border border-border bg-card"
      data-testid="all-entry-flavors-catalog"
    >
      {ALL_ENTRY_FLAVORS.map((entry) => (
        <LibraryRow
          key={entry.id}
          entry={entry}
          dateLabel={entry.date ?? 'Undated'}
          onAddToToday={() => {}}
          onRunStart={() => {}}
          moveNotebookTargets={SAMPLE_NOTEBOOK_TARGETS}
          onMoveNotebook={() => {}}
        />
      ))}
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('all-entry-flavors-catalog')).toBeVisible();
    await expect(canvas.getAllByText('Morning Benchmark — Fran').length).toBeGreaterThanOrEqual(2);
    await expect(canvas.getAllByText('Thruster').length).toBeGreaterThanOrEqual(1);
    await expect(canvas.getByText('#discipline:gymnastics')).toBeVisible();
  },
};
