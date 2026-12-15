import { useMemo } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { parseQuery } from '@bitcobblers/wod-wiki-wql';
import { ParsedQueryChips } from '@/components/organisms/analytics/ParsedQueryChips';
import { MatrixCell, StateBar, VariantMatrix, WorkbenchStage } from '../testing/workbench';

const PRESET_QUERIES = {
  aggregate: 'sum:totalVolume{effort:thruster} by {week} in kg',
  find: ':note{tags:benchmark} last 30d',
  pipeline: ':journal | sum:sessionLoad{}',
  error: 'sum:totalVolume by',
} as const;

interface ParsedQueryChipsWorkbenchArgs {
  query: string;
}

function ParsedQueryChipsWorkbench({ query }: ParsedQueryChipsWorkbenchArgs) {
  const parsed = useMemo(() => parseQuery(query), [query]);

  return (
    <WorkbenchStage
      title="ParsedQueryChips"
      description="Tokenized structural breakdown of any parsed WQL aggregate, find, pipeline, or error query."
      maxWidth="lg"
      footer={
        <StateBar
          items={[
            { label: 'family', value: parsed.family },
            { label: 'valid', value: parsed.error ? 'error' : 'ok', tone: parsed.error ? 'destructive' : 'success' },
          ]}
        />
      }
    >
      <div className="space-y-3">
        <code className="block rounded-md border border-border bg-muted/30 px-3 py-2 font-mono text-xs text-foreground">
          {query}
        </code>
        <ParsedQueryChips parsed={parsed} />
      </div>
    </WorkbenchStage>
  );
}

const meta: Meta<typeof ParsedQueryChips> = {
  title: '2. Molecules/ParsedQueryChips',
  component: ParsedQueryChips,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
};

export default meta;

export const Workbench: StoryObj<ParsedQueryChipsWorkbenchArgs> = {
  args: {
    query: PRESET_QUERIES.aggregate,
  },
  argTypes: {
    query: { control: 'text', description: 'Live WQL query parsed through parseQuery()' },
  },
  render: (args) => <ParsedQueryChipsWorkbench {...args} />,
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="ParsedQueryChips Across Query Families"
      description="Aggregate, content find, pipeline, and syntax error chip breakdowns."
      columns={2}
    >
      <MatrixCell label="Aggregate Query" meta="sum + filter + group + unit" align="stretch">
        <ParsedQueryChips parsed={parseQuery(PRESET_QUERIES.aggregate)} />
      </MatrixCell>
      <MatrixCell label="Find Query" meta=":note + tag + window" align="stretch">
        <ParsedQueryChips parsed={parseQuery(PRESET_QUERIES.find)} />
      </MatrixCell>
      <MatrixCell label="Pipeline Query" meta="source | transform" align="stretch">
        <ParsedQueryChips parsed={parseQuery(PRESET_QUERIES.pipeline)} />
      </MatrixCell>
      <MatrixCell label="Syntax Error" meta="malformed WQL" align="stretch">
        <ParsedQueryChips parsed={parseQuery(PRESET_QUERIES.error)} />
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const AggregateChipRenderCheck: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => <ParsedQueryChips parsed={parseQuery(PRESET_QUERIES.aggregate)} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('totalVolume')).toBeVisible();
    await expect(canvas.getByText('effort:thruster')).toBeVisible();
    await expect(canvas.getByText('week')).toBeVisible();
  },
};
