import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import { InlineClauseEditor } from '../../../../packages/ui/src/composer/InlineClauseEditor';
import type { ClauseOptionItem } from '../../../../packages/ui/src/composer/clauseItems';
import type { QueryClause } from '@bitcobblers/wod-wiki-ui';
import { MatrixCell, StateBar, VariantMatrix, WorkbenchStage } from '../testing/workbench';

const EFFORT_OPTIONS: ClauseOptionItem[] = [
  { value: 'thruster', label: 'Thruster', group: 'Barbell' },
  { value: 'pull-up', label: 'Pull-up', group: 'Gymnastics' },
  { value: 'back-squat', label: 'Back Squat', group: 'Barbell' },
  { value: 'kettlebell-swing', label: 'Kettlebell Swing', group: 'Kettlebell' },
];

const GROUP_OPTIONS: ClauseOptionItem[] = [
  { value: 'week', label: 'week', group: 'Time' },
  { value: 'effort', label: 'effort', group: 'Training' },
  { value: 'intensity', label: 'intensity', group: 'Training' },
];

interface InlineClauseWorkbenchArgs {
  isMulti: boolean;
  typedValue: string;
  allowReorder: boolean;
}

function InlineClauseWorkbench({ isMulti, typedValue, allowReorder }: InlineClauseWorkbenchArgs) {
  const [selected, setSelected] = useState<string[]>(isMulti ? ['thruster', 'pull-up'] : ['thruster']);
  const [highlightIdx, setHighlightIdx] = useState(0);

  const clause: QueryClause = {
    id: 'clause-1',
    type: allowReorder ? 'groupby' : 'effort',
    label: allowReorder ? 'Group by' : 'Effort',
    value: selected.join(','),
  };

  const options = allowReorder ? GROUP_OPTIONS : EFFORT_OPTIONS;
  const filtered = typedValue
    ? options.filter((o) => o.label.toLowerCase().includes(typedValue.toLowerCase()))
    : options;

  const toggleValue = (val: string) => {
    if (!isMulti) {
      setSelected([val]);
      return;
    }
    setSelected((prev) => (prev.includes(val) ? prev.filter((x) => x !== val) : [...prev, val]));
  };

  return (
    <WorkbenchStage
      title="InlineClauseEditor"
      description="Docked listbox value picker for single-select, multi-select OR, and ordered groupby WQL clauses."
      maxWidth="md"
      footer={
        <StateBar
          items={[
            { label: 'clause', value: clause.type },
            { label: 'selected', value: selected.join(', ') || '(none)', tone: 'primary' },
          ]}
        />
      }
    >
      <InlineClauseEditor
        clause={clause}
        filteredItems={filtered}
        selectedValues={selected}
        isMulti={isMulti}
        typedValue={typedValue}
        canCommitTyped={Boolean(typedValue.trim())}
        emptyText={filtered.length === 0 ? 'No matching options' : null}
        highlightIdx={highlightIdx}
        onHighlight={setHighlightIdx}
        onCommitValue={toggleValue}
        onCommitTyped={toggleValue}
        listId="story-clause-listbox"
        onReorder={allowReorder && isMulti ? setSelected : undefined}
        onDone={isMulti ? () => {} : undefined}
      />
    </WorkbenchStage>
  );
}

const meta: Meta<typeof InlineClauseEditor> = {
  title: '2. Molecules/InlineClauseEditor',
  component: InlineClauseEditor,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
};

export default meta;

export const Workbench: StoryObj<InlineClauseWorkbenchArgs> = {
  args: {
    isMulti: true,
    typedValue: '',
    allowReorder: false,
  },
  argTypes: {
    isMulti: { control: 'boolean', description: 'Allow selecting multiple values' },
    typedValue: { control: 'text', description: 'Simulated filter query highlighting matches' },
    allowReorder: { control: 'boolean', description: 'Show up/down ordering arrows (groupby mode)' },
  },
  render: (args) => (
    <InlineClauseWorkbench key={`${args.isMulti}-${args.allowReorder}`} {...args} />
  ),
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="InlineClauseEditor Modes"
      description="Single-select effort picker vs ordered multi-select groupby editor."
      columns={2}
    >
      <MatrixCell label="Single-Select Filter" meta="isMulti=false" align="stretch">
        <InlineClauseEditor
          clause={{ id: 'c1', type: 'effort', label: 'Effort', value: 'thruster' }}
          filteredItems={EFFORT_OPTIONS}
          selectedValues={['thruster']}
          isMulti={false}
          typedValue=""
          canCommitTyped={false}
          emptyText={null}
          highlightIdx={0}
          onHighlight={() => {}}
          onCommitValue={() => {}}
          onCommitTyped={() => {}}
          listId="matrix-single"
        />
      </MatrixCell>
      <MatrixCell label="Ordered GroupBy Multi-Select" meta="isMulti=true onReorder" align="stretch">
        <InlineClauseEditor
          clause={{ id: 'c2', type: 'groupby', label: 'Group by', value: 'intensity,week' }}
          filteredItems={GROUP_OPTIONS}
          selectedValues={['intensity', 'week']}
          isMulti
          typedValue=""
          canCommitTyped={false}
          emptyText={null}
          highlightIdx={0}
          onHighlight={() => {}}
          onCommitValue={() => {}}
          onCommitTyped={() => {}}
          onReorder={() => {}}
          onDone={() => {}}
          listId="matrix-multi"
        />
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const SelectValueCheck: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => <InlineClauseWorkbench isMulti typedValue="" allowReorder={false} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('wql-clause-editor')).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Remove pull-up' }));
    await expect(canvas.queryByRole('button', { name: 'Remove pull-up' })).not.toBeInTheDocument();
  },
};
