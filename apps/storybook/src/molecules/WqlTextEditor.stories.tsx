import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, within } from 'storybook/test';
import { WqlTextEditor } from '../../../../packages/ui/src/composer/WqlTextEditor';
import { MatrixCell, StateBar, VariantMatrix, WorkbenchStage } from '../testing/workbench';

interface WqlTextEditorWorkbenchArgs {
  initialValue: string;
  placeholder: string;
  dense: boolean;
  onSubmit: () => void;
}

function WqlTextEditorWorkbench({
  initialValue,
  placeholder,
  dense,
  onSubmit,
}: WqlTextEditorWorkbenchArgs) {
  const [value, setValue] = useState(initialValue);
  const [submits, setSubmits] = useState(0);

  return (
    <WorkbenchStage
      title="WqlTextEditor"
      description="CodeMirror 6 WQL query input with syntax highlighting, linting diagnostics, and autocomplete."
      maxWidth="lg"
      footer={
        <StateBar
          items={[
            { label: 'dense', value: String(dense) },
            { label: 'length', value: value.length },
            { label: 'submits', value: submits, tone: submits > 0 ? 'primary' : 'default' },
          ]}
        />
      }
    >
      <div className="rounded-lg border border-border bg-background px-2 py-1">
        <WqlTextEditor
          value={value}
          onChange={setValue}
          onSubmit={() => {
            setSubmits((n) => n + 1);
            onSubmit();
          }}
          onEscape={() => false}
          placeholder={placeholder}
          dense={dense}
        />
      </div>
    </WorkbenchStage>
  );
}

const meta: Meta<typeof WqlTextEditor> = {
  title: '2. Molecules/WqlTextEditor',
  component: WqlTextEditor,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
};

export default meta;

export const Workbench: StoryObj<WqlTextEditorWorkbenchArgs> = {
  args: {
    initialValue: 'sum:totalVolume{effort:thruster} by {week} last 8w',
    placeholder: 'Type a WQL query…',
    dense: false,
    onSubmit: fn(),
  },
  argTypes: {
    initialValue: { control: 'text' },
    placeholder: { control: 'text' },
    dense: { control: 'boolean' },
  },
  render: (args) => (
    <WqlTextEditorWorkbench key={`${args.initialValue}-${args.dense}`} {...args} />
  ),
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="WqlTextEditor Modes"
      description="Roomy default editor, dense toolbar editor, and syntax-error linting."
      columns={1}
    >
      <MatrixCell label="Default Aggregate Query" meta="dense=false" align="stretch">
        <div className="rounded-lg border border-border bg-background px-2 py-1">
          <WqlTextEditor
            value="sum:totalVolume{effort:thruster} by {week} last 8w"
            onChange={() => {}}
            onSubmit={() => {}}
            onEscape={() => false}
          />
        </div>
      </MatrixCell>
      <MatrixCell label="Dense Toolbar Mode" meta="dense=true" align="stretch">
        <div className="rounded-lg border border-border bg-background px-2 py-0.5">
          <WqlTextEditor
            value=":note{tags:benchmark}"
            onChange={() => {}}
            onSubmit={() => {}}
            onEscape={() => false}
            dense
          />
        </div>
      </MatrixCell>
      <MatrixCell label="Empty with Placeholder" meta='value=""' align="stretch">
        <div className="rounded-lg border border-border bg-background px-2 py-1">
          <WqlTextEditor
            value=""
            onChange={() => {}}
            onSubmit={() => {}}
            onEscape={() => false}
            placeholder="Search notes, blocks, or metrics…"
          />
        </div>
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const EditorMountCheck: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => (
    <WqlTextEditorWorkbench
      initialValue="sum:totalVolume{}"
      placeholder="Query…"
      dense={false}
      onSubmit={fn()}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(/totalVolume/i)).toBeVisible();
  },
};
