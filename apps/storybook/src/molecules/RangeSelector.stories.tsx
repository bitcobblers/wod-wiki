import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import { RangeSelector, type AnalyticsRangeValue } from '@bitcobblers/wod-wiki-ui';
import { MatrixCell, StateBar, VariantMatrix, WorkbenchStage } from '../testing/workbench';

interface RangeSelectorWorkbenchArgs {
  initialWeeks: AnalyticsRangeValue;
  allowAll: boolean;
}

function RangeSelectorWorkbench({ initialWeeks, allowAll }: RangeSelectorWorkbenchArgs) {
  const [weeks, setWeeks] = useState<AnalyticsRangeValue>(initialWeeks);

  return (
    <WorkbenchStage
      title="RangeSelector"
      description="Segmented time-window selector (4w / 8w / 16w / All) with 44px touch targets."
      maxWidth="sm"
      centered
      footer={
        <StateBar
          items={[
            { label: 'weeks', value: String(weeks), tone: 'primary' },
            { label: 'allowAll', value: String(allowAll) },
          ]}
        />
      }
    >
      <RangeSelector<AnalyticsRangeValue>
        weeks={weeks}
        onWeeksChange={setWeeks}
        allowAll={allowAll}
      />
    </WorkbenchStage>
  );
}

const meta: Meta<typeof RangeSelector> = {
  title: '2. Molecules/RangeSelector',
  component: RangeSelector,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    a11y: { test: 'error' },
  },
};

export default meta;

export const Workbench: StoryObj<RangeSelectorWorkbenchArgs> = {
  args: {
    initialWeeks: 8,
    allowAll: true,
  },
  argTypes: {
    initialWeeks: { control: 'inline-radio', options: [4, 8, 16, 'all'] },
    allowAll: { control: 'boolean' },
  },
  render: (args) => (
    <RangeSelectorWorkbench key={`${args.initialWeeks}-${args.allowAll}`} {...args} />
  ),
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="RangeSelector Variants"
      description="Standard 3-window selector vs unbounded 4-window selector with All."
      columns={2}
    >
      <MatrixCell label="Standard (4w / 8w / 16w)" meta="allowAll=false" align="center">
        <RangeSelector weeks={8} onWeeksChange={() => {}} />
      </MatrixCell>
      <MatrixCell label="With Unbounded All" meta="allowAll=true" align="center">
        <RangeSelector<AnalyticsRangeValue> weeks="all" onWeeksChange={() => {}} allowAll />
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const SelectionChangeCheck: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => <RangeSelectorWorkbench initialWeeks={8} allowAll />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('radio', { name: '16w' }));
    await expect(canvas.getByRole('radio', { name: '16w' })).toBeChecked();
    await userEvent.click(canvas.getByRole('radio', { name: 'All' }));
    await expect(canvas.getByRole('radio', { name: 'All' })).toBeChecked();
  },
};
