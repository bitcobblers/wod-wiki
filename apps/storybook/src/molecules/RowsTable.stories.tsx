import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import type { EventRecord } from '@bitcobblers/wod-wiki-core';
import type { RowsQueryResult } from '@bitcobblers/wod-wiki-wql';
import { RowsTable } from '@bitcobblers/wod-wiki-ui';
import { MatrixCell, StateBar, VariantMatrix, WorkbenchStage } from '../testing/workbench';

const T0 = Date.parse('2026-10-24T10:00:00Z');

const RUN_1_EVENTS: EventRecord[] = [
  {
    id: 'rt-1',
    resultId: 'res-1',
    noteId: 'note-fran',
    blockId: 'wod-1',
    blockVersion: 1,
    timestamp: T0,
    grain: 'event',
    outputType: 'segment',
    sourceBlockKey: 'seg-1',
    sourceStatementId: 1,
    timeSpan: { started: T0, ended: T0 + 40_000 },
    metrics: [
      { type: 'effort', value: 'Thrusters', image: 'Thrusters', origin: 'parser' },
      { type: 'rep', value: 21, image: '21', origin: 'parser' },
      { type: 'resistance', value: 95, unit: 'lb', image: '95 lb', origin: 'parser' },
    ],
  },
  {
    id: 'rt-2',
    resultId: 'res-1',
    noteId: 'note-fran',
    blockId: 'wod-1',
    blockVersion: 1,
    timestamp: T0 + 40_000,
    grain: 'event',
    outputType: 'segment',
    sourceBlockKey: 'seg-2',
    sourceStatementId: 2,
    timeSpan: { started: T0 + 40_000, ended: T0 + 75_000 },
    metrics: [
      { type: 'effort', value: 'Pull-ups', image: 'Pull-ups', origin: 'parser' },
      { type: 'rep', value: 21, image: '21', origin: 'parser' },
    ],
  },
] as EventRecord[];

const MULTI_RUN_RESULT: RowsQueryResult = {
  parsed: {
    family: 'find',
    target: 'session',
    raw: ':session{effort:thruster}',
    filters: [],
    groupBy: [],
  },
  runs: [
    {
      resultId: 'res-1',
      noteId: 'note-fran',
      timestamp: T0,
      durationMs: 185_000,
      events: RUN_1_EVENTS,
    },
    {
      resultId: 'res-2',
      noteId: 'note-fran',
      timestamp: T0 - 7 * 86_400_000,
      durationMs: 205_000,
      events: RUN_1_EVENTS.map((e) => ({ ...e, id: `${e.id}-prev`, resultId: 'res-2' })),
    },
  ],
  totalEvents: 4,
} as unknown as RowsQueryResult;

const EMPTY_ROWS_RESULT: RowsQueryResult = {
  ...MULTI_RUN_RESULT,
  runs: [],
};

interface RowsTableWorkbenchArgs {
  runCount: 0 | 1 | 2;
  limit: number;
}

function RowsTableWorkbench({ runCount, limit }: RowsTableWorkbenchArgs) {
  const [filter, setFilter] = useState('');
  const result: RowsQueryResult =
    runCount === 0
      ? EMPTY_ROWS_RESULT
      : {
          ...MULTI_RUN_RESULT,
          runs: MULTI_RUN_RESULT.runs.slice(0, runCount),
        };

  return (
    <WorkbenchStage
      title="RowsTable"
      description="Multi-run session statements table with preset filter pills and per-run headers."
      maxWidth="xl"
      footer={
        <StateBar
          items={[
            { label: 'runs', value: runCount },
            { label: 'filter', value: filter || '(all)', tone: filter ? 'primary' : 'default' },
          ]}
        />
      }
    >
      <RowsTable
        result={result}
        filter={filter}
        onFilterChange={setFilter}
        limit={limit > 0 ? limit : undefined}
      />
    </WorkbenchStage>
  );
}

const meta: Meta<typeof RowsTable> = {
  title: '2. Molecules/RowsTable',
  component: RowsTable,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
};

export default meta;

export const Workbench: StoryObj<RowsTableWorkbenchArgs> = {
  args: {
    runCount: 2,
    limit: 0,
  },
  argTypes: {
    runCount: { control: 'inline-radio', options: [0, 1, 2] },
    limit: { control: { type: 'number', min: 0, max: 10 }, description: 'Row cap per run (0 = unlimited)' },
  },
  render: (args) => <RowsTableWorkbench {...args} />,
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="RowsTable States"
      description="Multi-run grouped sections vs empty query fallback."
      columns={1}
    >
      <MatrixCell label="Multi-Run Result" meta="2 runs" align="stretch">
        <RowsTable result={MULTI_RUN_RESULT} />
      </MatrixCell>
      <MatrixCell label="Empty Result" meta="runs=[]" align="stretch">
        <RowsTable result={EMPTY_ROWS_RESULT} />
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const FilterPillsCheck: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => <RowsTable result={MULTI_RUN_RESULT} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('rows-table')).toBeVisible();
    await userEvent.click(canvas.getByTestId('output-filter-preset-segments'));
    await expect(canvas.getAllByText(/Thrusters/i).length).toBeGreaterThan(0);
  },
};
