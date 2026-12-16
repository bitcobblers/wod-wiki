import { useMemo, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { MemoryRouter } from 'react-router-dom';
import { expect, within } from 'storybook/test';
import type { defaultStreamQueryEngine } from '@app/lib/entrySearch';
import { ReadmeQueryBlock } from '@app/views/stream/ReadmeQueryBlock';
import {
  BLOCK_HIT_ENTRY,
  JOURNAL_NOTE_ENTRY,
  NOTEBOOK_WORKOUT_ENTRY,
  PLAYGROUND_NOTE_ENTRY,
} from '../../views/entryFixtures';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../../testing/workbench';

const SAMPLE_RESULTS = [
  JOURNAL_NOTE_ENTRY,
  NOTEBOOK_WORKOUT_ENTRY,
  BLOCK_HIT_ENTRY,
  PLAYGROUND_NOTE_ENTRY,
];

type QueryPreset = 'flat-results' | 'date-grouped' | 'empty-results' | 'query-error';

const PRESET_QUERIES: Record<QueryPreset, string> = {
  'flat-results': ':note{tags:benchmark}',
  'date-grouped': ':note{tags:benchmark} by {date}',
  'empty-results': ':note{tags:nonexistent}',
  'query-error': ':note{tags:broken}',
};

interface ReadmeQueryBlockWorkbenchArgs {
  heading: string;
  preset: QueryPreset;
  enableRowActions: boolean;
}

function makeStubEngine(preset: QueryPreset): typeof defaultStreamQueryEngine {
  return {
    query: async () => {
      if (preset === 'query-error') {
        throw new Error('Unknown filter key "broken"');
      }
      if (preset === 'empty-results') {
        return [];
      }
      return SAMPLE_RESULTS;
    },
  } as unknown as typeof defaultStreamQueryEngine;
}

function ReadmeQueryBlockHarness({
  heading,
  preset,
  enableRowActions,
}: ReadmeQueryBlockWorkbenchArgs) {
  const [lastAction, setLastAction] = useState('none');
  const queryEngine = useMemo(() => makeStubEngine(preset), [preset]);
  const query = PRESET_QUERIES[preset];

  return (
    <WorkbenchStage
      title="ReadmeQueryBlock"
      description="Renders embedded WQL query blocks inside collection READMEs with deterministic date/title sorting and optional by {date} grouping."
      footer={
        <StateBar
          items={[
            { label: 'preset', value: preset, tone: 'primary' },
            { label: 'query', value: query },
            { label: 'lastAction', value: lastAction },
          ]}
        />
      }
    >
      <ReadmeQueryBlock
        query={query}
        heading={heading}
        queryEngine={queryEngine}
        onAddToToday={enableRowActions ? (entry) => setLastAction(`Add: ${entry.title}`) : undefined}
        onRunStart={enableRowActions ? (entry) => setLastAction(`Run: ${entry.title}`) : undefined}
      />
    </WorkbenchStage>
  );
}

const meta: Meta<typeof ReadmeQueryBlock> = {
  title: '3. Organisms/Navigation, Streams & Dialogs/ReadmeQueryBlock',
  component: ReadmeQueryBlock,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <MemoryRouter initialEntries={['/notebook/crossfit-girls']}>
        <Story />
      </MemoryRouter>
    ),
  ],
  parameters: {
    layout: 'padded',
  },
};

export default meta;

export const Workbench: StoryObj<ReadmeQueryBlockWorkbenchArgs> = {
  args: {
    heading: 'Benchmark Workouts',
    preset: 'date-grouped',
    enableRowActions: true,
  },
  argTypes: {
    heading: {
      control: 'text',
      description: 'Embed link heading text (empty string omits the title)',
    },
    preset: {
      control: 'select',
      options: ['flat-results', 'date-grouped', 'empty-results', 'query-error'],
      description: 'Switches between flat results, by {date} grouping, empty state, and error state',
    },
    enableRowActions: {
      control: 'boolean',
      description: 'Enables onAddToToday and onRunStart callbacks on rendered LibraryRow items',
    },
  },
  render: (args) => <ReadmeQueryBlockHarness {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByTestId('readme-query-block')).toBeVisible();
    await expect(canvas.getByTestId('readme-query-heading')).toHaveTextContent('Benchmark Workouts');
    await expect(canvas.getAllByTestId('readme-query-date-group').length).toBeGreaterThanOrEqual(2);
  },
};

const FLAT_ENGINE = makeStubEngine('flat-results');
const EMPTY_ENGINE = makeStubEngine('empty-results');
const ERROR_ENGINE = makeStubEngine('query-error');

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="ReadmeQueryBlock States"
      description="Flat list, date-grouped list (`by {date}`), empty result message, and error banner."
      columns={2}
    >
      <MatrixCell label="Flat Result List" meta=":note{tags:benchmark}" align="stretch">
        <ReadmeQueryBlock
          query=":note{tags:benchmark}"
          heading="Featured Benchmarks"
          queryEngine={FLAT_ENGINE}
          onAddToToday={() => {}}
          onRunStart={() => {}}
        />
      </MatrixCell>

      <MatrixCell label="Date-Grouped List" meta="by {date} subheadings" align="stretch">
        <ReadmeQueryBlock
          query=":note{tags:benchmark} by {date}"
          heading="Chronological Schedule"
          queryEngine={FLAT_ENGINE}
          onAddToToday={() => {}}
          onRunStart={() => {}}
        />
      </MatrixCell>

      <MatrixCell label="Empty Result State" meta="0 matching entries" align="stretch">
        <ReadmeQueryBlock
          query=":note{tags:none}"
          heading="No Matches"
          queryEngine={EMPTY_ENGINE}
        />
      </MatrixCell>

      <MatrixCell label="Query Error State" meta="rejected queryEngine" align="stretch">
        <ReadmeQueryBlock
          query=":note{tags:invalid}"
          heading="Broken Embed"
          queryEngine={ERROR_ENGINE}
        />
      </MatrixCell>
    </VariantMatrix>
  ),
};
