import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import { expect, userEvent, within } from 'storybook/test';
import type { WorkoutItem } from '@app/App';
import {
  CollectionWorkoutsList,
  type CollectionWorkoutsListAction,
} from '@app/views/queriable-list/CollectionWorkoutsList';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../../testing/workbench';

const SAMPLE_WORKOUT_ITEMS: WorkoutItem[] = [
  {
    id: 'girls-fran',
    name: 'fran',
    displayName: 'Fran',
    category: 'crossfit-girls',
    date: Date.UTC(2026, 9, 14, 12, 0, 0),
    content: '# Fran\n\nClassic **21-15-9** couplet of Thrusters (95 lb) and Pull-ups for time.\n\n```time\n(21-15-9)\n  Thrusters @95lb\n  Pull-ups\n```',
  },
  {
    id: 'girls-helen',
    name: 'helen',
    displayName: 'Helen',
    category: 'crossfit-girls',
    date: Date.UTC(2026, 9, 18, 12, 0, 0),
    content: '# Helen\n\n3 rounds of 400m Run, 21 Kettlebell Swings (24kg), and 12 Pull-ups.',
  },
  {
    id: 'girls-grace',
    name: 'grace',
    displayName: 'Grace',
    category: 'crossfit-girls',
    date: Date.UTC(2026, 9, 22, 12, 0, 0),
    content: '# Grace\n\n30 Clean & Jerks (135 lb / 95 lb) for time.',
  },
  {
    id: 'heroes-murph',
    name: 'murph',
    displayName: 'Murph',
    category: 'hero-wods',
    date: Date.UTC(2026, 4, 25, 12, 0, 0),
    content: '# Murph\n\n1 Mile Run, 100 Pull-ups, 200 Push-ups, 300 Air Squats, 1 Mile Run.',
  },
  {
    id: 'heroes-dt',
    name: 'dt',
    displayName: 'DT',
    category: 'hero-wods',
    date: Date.UTC(2026, 8, 11, 12, 0, 0),
    content: '# DT\n\n5 rounds of 12 Deadlifts, 9 Hang Power Cleans, and 6 Push Jerks (155 lb).',
  },
];

interface CollectionWorkoutsListWorkbenchArgs {
  category: 'crossfit-girls' | 'hero-wods' | 'empty-collection';
  variant: 'card' | 'flat';
  showSearch: boolean;
  showSecondaryActions: boolean;
}

function CollectionWorkoutsListHarness({
  category,
  variant,
  showSearch,
  showSecondaryActions,
}: CollectionWorkoutsListWorkbenchArgs) {
  const [lastSelected, setLastSelected] = useState<string>('none');
  const [lastAction, setLastAction] = useState<string>('none');

  const getItemActions = showSecondaryActions
    ? (_item: WorkoutItem): CollectionWorkoutsListAction[] => [
        {
          id: 'open',
          label: 'Open',
          onSelect: (w) => {
            setLastSelected(w.displayName ?? w.name);
            setLastAction('Open');
          },
        },
        {
          id: 'run',
          label: 'Run',
          onSelect: (w) => {
            setLastSelected(w.displayName ?? w.name);
            setLastAction('Run');
          },
        },
      ]
    : undefined;

  return (
    <NuqsTestingAdapter hasMemory>
      <WorkbenchStage
        title="CollectionWorkoutsList"
        description="Keyboard-navigable collection workout list backed by nuqs ?q= filtering, inline markdown previews, and optional per-row secondary actions."
        footer={
          <StateBar
            items={[
              { label: 'category', value: category, tone: 'primary' },
              { label: 'variant', value: variant },
              { label: 'lastSelected', value: lastSelected, tone: lastSelected !== 'none' ? 'success' : 'default' },
              { label: 'lastAction', value: lastAction },
            ]}
          />
        }
      >
        <CollectionWorkoutsList
          category={category}
          workoutItems={SAMPLE_WORKOUT_ITEMS}
          variant={variant}
          showSearch={showSearch}
          navigationScope="workbench-collection"
          getItemActions={getItemActions}
          onSelect={(item) => {
            setLastSelected(item.displayName ?? item.name);
            setLastAction('Open');
          }}
        />
      </WorkbenchStage>
    </NuqsTestingAdapter>
  );
}

const meta: Meta<typeof CollectionWorkoutsList> = {
  title: '3. Organisms/Navigation, Streams & Dialogs/CollectionWorkoutsList',
  component: CollectionWorkoutsList,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
  },
};

export default meta;

export const Workbench: StoryObj<CollectionWorkoutsListWorkbenchArgs> = {
  args: {
    category: 'crossfit-girls',
    variant: 'card',
    showSearch: true,
    showSecondaryActions: true,
  },
  argTypes: {
    category: {
      control: 'select',
      options: ['crossfit-girls', 'hero-wods', 'empty-collection'],
      description: 'Filters workoutItems by category slug',
    },
    variant: {
      control: 'inline-radio',
      options: ['card', 'flat'],
      description: 'Framed card container vs. flush flat list',
    },
    showSearch: { control: 'boolean', description: 'Toggles the embedded TextFilterStrip header' },
    showSecondaryActions: {
      control: 'boolean',
      description: 'Adds a trailing Run pill action alongside the primary Open row',
    },
  },
  render: (args) => <CollectionWorkoutsListHarness {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const searchInput = canvas.getByPlaceholderText(/Filter collection workouts/i);
    await userEvent.type(searchInput, 'Helen');
    await expect(canvas.getByText('Helen')).toBeVisible();
    await expect(canvas.queryByText('Fran')).not.toBeInTheDocument();
  },
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="CollectionWorkoutsList Variants & States"
      description="Compares card with search, flat with secondary actions, and empty category fallback."
      columns={2}
    >
      <MatrixCell label="Card Variant + Search" meta='variant="card" · showSearch' align="stretch">
        <NuqsTestingAdapter hasMemory>
          <CollectionWorkoutsList
            category="crossfit-girls"
            workoutItems={SAMPLE_WORKOUT_ITEMS}
            variant="card"
            showSearch
            navigationScope="matrix-card"
            onSelect={() => {}}
          />
        </NuqsTestingAdapter>
      </MatrixCell>

      <MatrixCell label="Flat Variant + Secondary Action" meta='variant="flat" · Open + Run' align="stretch">
        <NuqsTestingAdapter hasMemory>
          <CollectionWorkoutsList
            category="hero-wods"
            workoutItems={SAMPLE_WORKOUT_ITEMS}
            variant="flat"
            showSearch={false}
            navigationScope="matrix-flat"
            onSelect={() => {}}
            getItemActions={(item) => [
              { id: 'open', label: 'Open', onSelect: () => {} },
              { id: 'run', label: `Run ${item.displayName ?? item.name}`, onSelect: () => {} },
            ]}
          />
        </NuqsTestingAdapter>
      </MatrixCell>

      <MatrixCell label="Empty Collection Fallback" meta="0 matching items" align="stretch">
        <NuqsTestingAdapter hasMemory>
          <CollectionWorkoutsList
            category="non-existent-category"
            workoutItems={SAMPLE_WORKOUT_ITEMS}
            variant="card"
            showSearch={false}
            navigationScope="matrix-empty"
            onSelect={() => {}}
          />
        </NuqsTestingAdapter>
      </MatrixCell>
    </VariantMatrix>
  ),
};
