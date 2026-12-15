import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import type { QueryBlockObject } from '@bitcobblers/wod-wiki-wql';
import {
  QueryObjectBuilder,
  type QueryObjectBuilderDensity,
} from '@bitcobblers/wod-wiki-ui';
import { MatrixCell, StateBar, VariantMatrix, WorkbenchStage } from '../testing/workbench';

const DEFAULT_QUERY_OBJECT: QueryBlockObject = {
  title: 'Weekly Volume by Effort',
  view: 'bar',
  query: 'sum:totalVolume{} by {effort} last 8w',
  span: 2,
};

interface QueryObjectBuilderWorkbenchArgs {
  density: QueryObjectBuilderDensity;
  readOnly: boolean;
  showSubsetBanner: boolean;
}

function QueryObjectBuilderWorkbench({
  density,
  readOnly,
  showSubsetBanner,
}: QueryObjectBuilderWorkbenchArgs) {
  const [value, setValue] = useState<QueryBlockObject>(DEFAULT_QUERY_OBJECT);
  const [valid, setValid] = useState(true);

  return (
    <WorkbenchStage
      title="QueryObjectBuilder"
      description="YAML-backed query object editor spanning bar, inline, and full studio densities."
      maxWidth="xl"
      footer={
        <StateBar
          items={[
            { label: 'density', value: density, tone: 'primary' },
            { label: 'view', value: value.view ?? 'auto' },
            { label: 'valid', value: String(valid), tone: valid ? 'success' : 'destructive' },
          ]}
        />
      }
    >
      <QueryObjectBuilder
        value={value}
        onChange={setValue}
        density={density}
        readOnly={readOnly}
        subsetQuery={showSubsetBanner ? ':note{notebook:crossfit-girls}' : null}
        onValidationChange={(state) => setValid(state.valid)}
      />
    </WorkbenchStage>
  );
}

const meta: Meta<typeof QueryObjectBuilder> = {
  title: '2. Molecules/QueryObjectBuilder',
  component: QueryObjectBuilder,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
};

export default meta;

export const Workbench: StoryObj<QueryObjectBuilderWorkbenchArgs> = {
  args: {
    density: 'inline',
    readOnly: false,
    showSubsetBanner: false,
  },
  argTypes: {
    density: {
      control: 'inline-radio',
      options: ['bar', 'inline', 'studio'],
    },
    readOnly: { control: 'boolean' },
    showSubsetBanner: { control: 'boolean' },
  },
  render: (args) => <QueryObjectBuilderWorkbench {...args} />,
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="QueryObjectBuilder Densities"
      description="Compact bar density vs inline widget editor density."
      columns={1}
    >
      <MatrixCell label="Bar Density" meta='density="bar"' align="stretch">
        <QueryObjectBuilder
          value={DEFAULT_QUERY_OBJECT}
          onChange={() => {}}
          density="bar"
        />
      </MatrixCell>
      <MatrixCell label="Inline Density" meta='density="inline"' align="stretch">
        <QueryObjectBuilder
          value={DEFAULT_QUERY_OBJECT}
          onChange={() => {}}
          density="inline"
        />
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const RenderDensityCheck: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => (
    <QueryObjectBuilder
      value={DEFAULT_QUERY_OBJECT}
      onChange={() => {}}
      density="inline"
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByDisplayValue('Weekly Volume by Effort')).toBeVisible();
  },
};
