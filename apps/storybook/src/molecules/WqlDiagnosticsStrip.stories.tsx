import { useMemo } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { parseQuery } from '@bitcobblers/wod-wiki-wql';
import { WqlDiagnosticsStrip, type WqlDiagnostics } from '@bitcobblers/wod-wiki-ui';
import { MatrixCell, StateBar, VariantMatrix, WorkbenchStage } from '../testing/workbench';

function buildDiagnostics(raw: string): WqlDiagnostics {
  const ast = parseQuery(raw);
  return {
    wql: raw,
    valid: !ast.error,
    error: ast.error,
    ast,
  };
}

interface DiagnosticsWorkbenchArgs {
  query: string;
  variant: 'card' | 'header';
  hideSummary: boolean;
}

function DiagnosticsWorkbench({ query, variant, hideSummary }: DiagnosticsWorkbenchArgs) {
  const diagnostics = useMemo(() => buildDiagnostics(query), [query]);

  return (
    <WorkbenchStage
      title="WqlDiagnosticsStrip"
      description="Live validation badge, AST summary chips, and advisory/error diagnostics for WQL input."
      maxWidth="xl"
      footer={
        <StateBar
          items={[
            { label: 'variant', value: variant },
            { label: 'valid', value: String(diagnostics.valid), tone: diagnostics.valid ? 'success' : 'destructive' },
          ]}
        />
      }
    >
      <WqlDiagnosticsStrip
        diagnostics={diagnostics}
        variant={variant}
        hideSummary={hideSummary}
      />
    </WorkbenchStage>
  );
}

const meta: Meta<typeof WqlDiagnosticsStrip> = {
  title: '2. Molecules/WqlDiagnosticsStrip',
  component: WqlDiagnosticsStrip,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
};

export default meta;

export const Workbench: StoryObj<DiagnosticsWorkbenchArgs> = {
  args: {
    query: 'sum:totalVolume{effort:thruster} by {week} in kg',
    variant: 'card',
    hideSummary: false,
  },
  argTypes: {
    query: { control: 'text', description: 'Live WQL expression evaluated into WqlDiagnostics' },
    variant: { control: 'inline-radio', options: ['card', 'header'] },
    hideSummary: { control: 'boolean' },
  },
  render: (args) => <DiagnosticsWorkbench {...args} />,
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="WqlDiagnosticsStrip States"
      description="Valid aggregate, valid find query, header variant, and syntax error alert."
      columns={1}
    >
      <MatrixCell label="Valid Aggregate (Card)" meta="sum:totalVolume" align="stretch">
        <WqlDiagnosticsStrip diagnostics={buildDiagnostics('sum:totalVolume{effort:thruster} by {week} in kg')} />
      </MatrixCell>
      <MatrixCell label="Valid Find (Header)" meta='variant="header"' align="stretch">
        <WqlDiagnosticsStrip diagnostics={buildDiagnostics(':note{tags:benchmark} last 30d')} variant="header" />
      </MatrixCell>
      <MatrixCell label="Syntax Error" meta="valid=false" align="stretch">
        <WqlDiagnosticsStrip diagnostics={buildDiagnostics('sum:totalVolume by')} offendingLabel="Query" />
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const ValidityBadgeCheck: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => (
    <div className="space-y-3">
      <WqlDiagnosticsStrip diagnostics={buildDiagnostics('sum:totalVolume{} by {week}')} />
      <WqlDiagnosticsStrip diagnostics={buildDiagnostics('sum:totalVolume by')} />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('Valid')).toBeVisible();
    await expect(canvas.getByText('Invalid')).toBeVisible();
  },
};
