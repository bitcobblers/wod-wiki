import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import type { DashboardToken } from '@bitcobblers/wod-wiki-wql';
import { DashboardTokenControls } from '@bitcobblers/wod-wiki-ui';
import { MatrixCell, StateBar, VariantMatrix, WorkbenchStage } from '../testing/workbench';

const SAMPLE_TOKENS: DashboardToken[] = [
  { name: 'range', values: ['4w', '8w', '16w'], isList: true },
  { name: 'unit', values: ['lb', 'kg'], isList: true },
  { name: 'goal', values: ['12000'], isList: false },
];

interface DashboardTokensWorkbenchArgs {
  readOnly: boolean;
}

function DashboardTokensWorkbench({ readOnly }: DashboardTokensWorkbenchArgs) {
  const [values, setValues] = useState<Record<string, string>>({
    range: '8w',
    unit: 'lb',
    goal: '12000',
  });

  return (
    <WorkbenchStage
      title="DashboardTokenControls"
      description="Interactive segmented and scalar parameter controls bound to `$token` dashboard variables."
      maxWidth="lg"
      footer={
        <StateBar
          items={[
            { label: '$range', value: values.range, tone: 'primary' },
            { label: '$unit', value: values.unit },
            { label: '$goal', value: values.goal },
          ]}
        />
      }
    >
      <DashboardTokenControls
        tokens={SAMPLE_TOKENS}
        values={values}
        onChange={
          readOnly
            ? undefined
            : (name, next) => setValues((prev) => ({ ...prev, [name]: next }))
        }
      />
    </WorkbenchStage>
  );
}

const meta: Meta<typeof DashboardTokenControls> = {
  title: '2. Molecules/DashboardTokenControls',
  component: DashboardTokenControls,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    a11y: { test: 'error' },
  },
};

export default meta;

export const Workbench: StoryObj<DashboardTokensWorkbenchArgs> = {
  args: {
    readOnly: false,
  },
  argTypes: {
    readOnly: { control: 'boolean', description: 'Disable interactive changes (no onChange handler)' },
  },
  render: (args) => <DashboardTokensWorkbench {...args} />,
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="DashboardTokenControls Modes"
      description="Editable list + scalar token controls vs read-only snapshot mode."
      columns={1}
    >
      <MatrixCell label="Interactive Controls" meta="list + scalar" align="stretch">
        <DashboardTokensWorkbench readOnly={false} />
      </MatrixCell>
      <MatrixCell label="Read-Only Snapshot" meta="readOnly=true" align="stretch">
        <DashboardTokenControls
          tokens={SAMPLE_TOKENS}
          values={{ range: '16w', unit: 'kg', goal: '15000' }}
        />
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const TokenToggleCheck: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => <DashboardTokensWorkbench readOnly={false} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('dashboard-token-controls')).toBeVisible();
    await userEvent.click(canvas.getByRole('radio', { name: 'kg' }));
    await expect(canvas.getByRole('radio', { name: 'kg' })).toBeChecked();
  },
};
