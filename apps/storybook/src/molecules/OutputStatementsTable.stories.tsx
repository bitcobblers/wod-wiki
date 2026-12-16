import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import {
  DEFAULT_OUTPUT_FILTERS,
  normalizeOutputFilter,
  OutputFilterPills,
  OutputStatementsTable,
  type OutputStatementRow,
} from '@bitcobblers/wod-wiki-ui';
import { MatrixCell, StateBar, VariantMatrix, WorkbenchStage } from '../testing/workbench';

const T0 = 1790000000000;

const SAMPLE_OUTPUTS: OutputStatementRow[] = [
  {
    id: 1,
    outputType: 'segment',
    sourceBlockKey: 'fran-round-1',
    sourceStatementId: 2,
    timeSpan: { started: T0, ended: T0 + 48_000 },
    metrics: [
      { type: 'rounds', value: 1, origin: 'runtime' },
      { type: 'rep', value: 21, origin: 'parser' },
      { type: 'effort', value: 'Thrusters', origin: 'parser' },
      { type: 'resistance', value: 95, unit: 'lb', origin: 'parser' },
    ],
  } as unknown as OutputStatementRow,
  {
    id: 2,
    outputType: 'segment',
    sourceBlockKey: 'fran-round-1',
    sourceStatementId: 3,
    timeSpan: { started: T0 + 48_000, ended: T0 + 95_000 },
    metrics: [
      { type: 'rounds', value: 1, origin: 'runtime' },
      { type: 'rep', value: 21, origin: 'parser' },
      { type: 'effort', value: 'Pull-ups', origin: 'parser' },
    ],
  } as unknown as OutputStatementRow,
  {
    id: 3,
    outputType: 'milestone',
    sourceBlockKey: 'fran-round-2',
    sourceStatementId: 2,
    timeSpan: { started: T0 + 95_000, ended: T0 + 150_000 },
    metrics: [
      { type: 'rounds', value: 2, origin: 'runtime' },
      { type: 'rep', value: 15, origin: 'parser' },
      { type: 'effort', value: 'Thrusters', origin: 'parser' },
      { type: 'resistance', value: 95, unit: 'lb', origin: 'parser' },
    ],
  } as unknown as OutputStatementRow,
  {
    id: 4,
    outputType: 'completion',
    sourceBlockKey: 'fran-final',
    sourceStatementId: 1,
    completionReason: 'rounds-completed',
    timeSpan: { started: T0, ended: T0 + 215_000 },
    metrics: [
      { type: 'rounds', value: 3, origin: 'runtime' },
      { type: 'rep', value: 90, origin: 'runtime' },
    ],
  } as unknown as OutputStatementRow,
  {
    id: 5,
    outputType: 'segment',
    sourceBlockKey: 'kb-set-1',
    sourceStatementId: 4,
    timeSpan: { started: T0 + 215_000, ended: T0 + 245_000 },
    metrics: [
      { type: 'effort', value: 'Kettlebell Swings', origin: 'parser' },
      { type: 'rep', value: 10, origin: 'runtime' },
      { type: 'resistance', value: 24, unit: 'kg', image: '24 kg', origin: 'parser' },
      { type: 'work', value: 240, unit: 'kg', image: '240 kg', origin: 'analyzed', metadata: { canonicalKey: 'work' } },
      { type: 'power', value: 8, unit: 'kg/s', image: '8 kg/s', origin: 'analyzed', metadata: { canonicalKey: 'power' } },
    ],
  } as unknown as OutputStatementRow,
  {
    id: 6,
    outputType: 'analytics',
    sourceBlockKey: 'session',
    timeSpan: { started: T0, ended: T0 + 245_000 },
    metrics: [
      { type: 'label', value: 'totalWork', image: 'totalWork', origin: 'analyzed' },
      {
        type: 'totalWork',
        value: 480,
        unit: 'kg',
        image: '480 kg',
        origin: 'analyzed',
        metadata: { canonicalKey: 'totalWork' },
      },
    ],
  } as unknown as OutputStatementRow,
  {
    id: 7,
    outputType: 'segment',
    sourceBlockKey: 'missing-dep',
    sourceStatementId: 5,
    timeSpan: { started: T0 + 245_000, ended: T0 + 260_000 },
    metrics: [
      { type: 'effort', value: 'Thrusters', origin: 'parser' },
      { type: 'rep', value: 12, origin: 'runtime' },
      {
        type: 'diagnostic',
        value: 'Skipped work: missing resistance',
        image: 'Skipped work: missing resistance',
        origin: 'analyzed',
        metadata: { metricKey: 'work', missing: ['resistance'] },
      },
    ],
  } as unknown as OutputStatementRow,
];

interface OutputTableStoryArgs {
  filter: string;
  showFilterPills: boolean;
  empty: boolean;
}

function OutputTableHarness({ filter: initialFilter, showFilterPills, empty }: OutputTableStoryArgs) {
  const [filter, setFilter] = useState(initialFilter);
  const presets = DEFAULT_OUTPUT_FILTERS.map(normalizeOutputFilter);
  const rows = empty ? [] : SAMPLE_OUTPUTS;

  return (
    <WorkbenchStage
      title="OutputStatementsTable"
      description="Filterable runtime output statements with segment metrics, analyzed summaries, and dependency diagnostics."
      maxWidth="xl"
      footer={
        <StateBar
          items={[
            { label: 'rows', value: rows.length },
            { label: 'filter', value: filter || '(none)', tone: filter ? 'primary' : 'default' },
            { label: 'pills', value: showFilterPills ? 'visible' : 'hidden' },
          ]}
        />
      }
    >
      <div className="space-y-3" data-testid="output-statements-story">
        {showFilterPills && (
          <OutputFilterPills presets={presets} filter={filter} onChange={setFilter} />
        )}
        <OutputStatementsTable
          outputs={rows}
          filter={filter}
          timeOrigin={T0}
          onClearFilter={() => setFilter('')}
        />
      </div>
    </WorkbenchStage>
  );
}

const meta: Meta<typeof OutputStatementsTable> = {
  title: '2. Molecules/OutputStatementsTable',
  component: OutputStatementsTable,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
};

export default meta;

export const Workbench: StoryObj<OutputTableStoryArgs> = {
  args: {
    filter: '',
    showFilterPills: true,
    empty: false,
  },
  argTypes: {
    filter: {
      control: 'text',
      description: 'Live filter expression (e.g. `type:segment`, `Thrusters`, `type:completion`)',
    },
    showFilterPills: {
      control: 'boolean',
      description: 'Show preset filter pills above the table',
    },
    empty: {
      control: 'boolean',
      description: 'Render empty session state',
    },
  },
  render: (args) => (
    <OutputTableHarness key={`${args.filter}-${args.empty}`} {...args} />
  ),
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="OutputStatementsTable States"
      description="Full stream with analyzed metrics, filtered completion view, and empty session fallback."
      columns={1}
    >
      <MatrixCell label="Full Stream + Analyzed Metrics" meta="7 statements" align="stretch">
        <OutputStatementsTable outputs={SAMPLE_OUTPUTS} filter="" timeOrigin={T0} />
      </MatrixCell>
      <MatrixCell label="Filtered (type:completion)" meta='filter="type:completion"' align="stretch">
        <OutputStatementsTable outputs={SAMPLE_OUTPUTS} filter="type:completion" timeOrigin={T0} />
      </MatrixCell>
      <MatrixCell label="Empty Session" meta="outputs=[]" align="stretch">
        <OutputStatementsTable outputs={[]} filter="" />
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const FilterPresetInteraction: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => <OutputTableHarness filter="" showFilterPills empty={false} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('output-statements-story')).toBeVisible();
    await expect(canvas.getAllByText('480 kg').length).toBeGreaterThan(0);
    await expect(canvas.getAllByText('Skipped work: missing resistance').length).toBeGreaterThan(0);
    const segmentsPill = canvas.getByTestId('output-filter-preset-segments');
    await userEvent.click(segmentsPill);
  },
};
