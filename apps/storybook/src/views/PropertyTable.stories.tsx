/**
 * 3. Organisms / Navigation, Streams & Dialogs / PropertyTable
 *
 * Adaptive tabular projection across entity levels (`note`, `session`,
 * `result`, `segment`, `effort`) with sortable column headers.
 */
import type { Meta, StoryObj } from '@storybook/react-vite';
import { MemoryRouter } from 'react-router-dom';
import { expect, userEvent, within } from 'storybook/test';
import { PropertyTable } from '@app/views/stream/PropertyTable';
import type { EntityLevel } from '@app/lib/fieldProjection';
import {
  ALL_ENTRY_FLAVORS,
  EFFORT_ENTRY,
  RESULT_ENTRY,
  SEGMENT_ENTRY,
} from './entryFixtures';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../testing/workbench';

function getEntriesForLevel(level: EntityLevel) {
  if (level === 'effort') {
    return [
      EFFORT_ENTRY,
      {
        ...EFFORT_ENTRY,
        id: 'effort-pull-up',
        title: 'Pull-up',
        effort: {
          slug: 'pull-up',
          label: 'Pull-up',
          discipline: 'gymnastics',
          met: 8.0,
          intensityTier: 'moderate',
          aliases: ['kipping-pull-up', 'strict-pull-up'],
        },
      },
      {
        ...EFFORT_ENTRY,
        id: 'effort-kb-swing',
        title: 'Kettlebell Swing',
        effort: {
          slug: 'kettlebell-swing',
          label: 'Kettlebell Swing',
          discipline: 'kettlebell',
          met: 9.8,
          intensityTier: 'high',
          aliases: ['russian-swing', 'american-swing'],
        },
      },
    ];
  }
  if (level === 'result') {
    return [
      RESULT_ENTRY,
      {
        ...RESULT_ENTRY,
        id: 'result-helen-02',
        title: 'Helen Benchmark',
        date: '2026-10-18',
        execution: { ...RESULT_ENTRY.execution!, elapsedMs: 522_000, reps: 99, loadLbs: 3339, tis: 82 },
      },
    ];
  }
  if (level === 'segment') {
    return [
      SEGMENT_ENTRY,
      {
        ...SEGMENT_ENTRY,
        id: 'seg-fran-r1-pullups',
        title: 'Round 1 · 21 Pull-ups',
        subtitle: 'Split 00:47 · Round 1 of 3',
        detail: 'Pull-ups',
        execution: { ...SEGMENT_ENTRY.execution!, effortSlug: 'pull-up', elapsedMs: 47_000, reps: 21, loadLbs: 0 },
      },
    ];
  }
  return ALL_ENTRY_FLAVORS.filter((e) => e.kind === 'note' || e.kind === 'dashboard');
}

interface PropertyTableStoryArgs {
  level: EntityLevel;
}

const meta: Meta<PropertyTableStoryArgs> = {
  title: '3. Organisms/Navigation, Streams & Dialogs/PropertyTable',
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <MemoryRouter initialEntries={['/notes']}>
        <Story />
      </MemoryRouter>
    ),
  ],
  args: {
    level: 'note',
  },
  argTypes: {
    level: {
      control: 'select',
      options: ['note', 'session', 'result', 'segment', 'effort'],
      description: 'Entity projection level controlling columns rendered by PropertyTable',
    },
  },
};

export default meta;
type Story = StoryObj<PropertyTableStoryArgs>;

export const Workbench: Story = {
  render: (args) => {
    const entries = getEntriesForLevel(args.level);
    return (
      <WorkbenchStage
        title="PropertyTable"
        description="Adaptive sortable tabular projection that adjusts visible columns per entity level."
        maxWidth="xl"
        padding="none"
        footer={
          <StateBar
            items={[
              { label: 'level', value: args.level, tone: 'primary' },
              { label: 'rows', value: entries.length },
            ]}
          />
        }
      >
        <PropertyTable entries={entries} level={args.level} />
      </WorkbenchStage>
    );
  },
};

export const Matrix: Story = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="PropertyTable Entity Projections"
      description="Columns adapt automatically across Note, Result, Segment, and Effort levels."
      columns={1}
    >
      <MatrixCell label="Note Projection" meta="level=note" align="stretch">
        <div className="rounded-lg border border-border overflow-hidden">
          <PropertyTable entries={getEntriesForLevel('note')} level="note" />
        </div>
      </MatrixCell>
      <MatrixCell label="Result Projection" meta="level=result" align="stretch">
        <div className="rounded-lg border border-border overflow-hidden">
          <PropertyTable entries={getEntriesForLevel('result')} level="result" />
        </div>
      </MatrixCell>
      <MatrixCell label="Segment Projection" meta="level=segment" align="stretch">
        <div className="rounded-lg border border-border overflow-hidden">
          <PropertyTable entries={getEntriesForLevel('segment')} level="segment" />
        </div>
      </MatrixCell>
      <MatrixCell label="Effort Catalog Projection" meta="level=effort" align="stretch">
        <div className="rounded-lg border border-border overflow-hidden">
          <PropertyTable entries={getEntriesForLevel('effort')} level="effort" />
        </div>
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const SortableHeaderInteraction: Story = {
  tags: ['!dev'],
  args: { level: 'note' },
  render: Workbench.render,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const table = canvas.getByTestId('property-table');
    await expect(table).toBeVisible();
    const titleHeader = within(table).getByText('Title');
    await userEvent.click(titleHeader);
  },
};
