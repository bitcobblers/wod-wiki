import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import {
  CodeExampleWidget,
  type CodeExampleWidgetConfig,
} from '@app/components/molecules/CodeExampleWidget';
import { MatrixCell, StateBar, VariantMatrix, WorkbenchStage } from '../testing/workbench';

const DEFAULT_CONFIG: CodeExampleWidgetConfig = {
  cta: 'Run Workout',
  lines: [
    { code: '10:00 EMOM', annotation: '10-minute repeating minute timer' },
    { code: '  12 Kettlebell Swings 24kg', annotation: 'Reps, movement effort, and load metric' },
    { code: '  8 Burpees', annotation: 'Second work statement in each interval' },
  ],
};

interface CodeExampleWorkbenchArgs {
  cta: string;
  isDarkMode: boolean;
  emptyLines: boolean;
  onRun: (script: string) => void;
}

function CodeExampleWorkbench(args: CodeExampleWorkbenchArgs) {
  const [runs, setRuns] = useState(0);
  const config: CodeExampleWidgetConfig = {
    cta: args.cta,
    lines: args.emptyLines ? [] : DEFAULT_CONFIG.lines,
  };

  return (
    <WorkbenchStage
      title="CodeExampleWidget"
      description="Annotated CodeMirror 6 workout snippet with live Run trigger."
      maxWidth="lg"
      padding="none"
      footer={
        <StateBar
          items={[
            { label: 'theme', value: args.isDarkMode ? 'dark' : 'light' },
            { label: 'runs', value: runs, tone: runs > 0 ? 'primary' : 'default' },
          ]}
        />
      }
    >
      <CodeExampleWidget
        config={config}
        isDarkMode={args.isDarkMode}
        onRun={(script) => {
          setRuns((n) => n + 1);
          args.onRun(script);
        }}
      />
    </WorkbenchStage>
  );
}

const meta: Meta<typeof CodeExampleWidget> = {
  title: '2. Molecules/CodeExampleWidget',
  component: CodeExampleWidget,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
};

export default meta;

export const Workbench: StoryObj<CodeExampleWorkbenchArgs> = {
  args: {
    cta: 'Run Workout',
    isDarkMode: false,
    emptyLines: false,
    onRun: fn(),
  },
  argTypes: {
    cta: { control: 'text' },
    isDarkMode: { control: 'boolean' },
    emptyLines: { control: 'boolean', description: 'Preview empty-lines invalid config state' },
  },
  render: (args) => <CodeExampleWorkbench {...args} />,
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="CodeExampleWidget Modes"
      description="Annotated executable example vs invalid-config guard."
      columns={1}
    >
      <MatrixCell label="Annotated Workout Example" meta="3 lines" align="stretch">
        <CodeExampleWidget config={DEFAULT_CONFIG} isDarkMode={false} onRun={() => {}} />
      </MatrixCell>
      <MatrixCell label="Invalid Config Fallback" meta="lines=[]" align="stretch">
        <CodeExampleWidget config={{ cta: 'Run', lines: [] }} isDarkMode={false} onRun={() => {}} />
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const RunCallbackCheck: StoryObj<CodeExampleWorkbenchArgs> = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  args: {
    cta: 'Run Workout',
    isDarkMode: false,
    emptyLines: false,
    onRun: fn(),
  },
  render: (args) => (
    <CodeExampleWidget config={DEFAULT_CONFIG} isDarkMode={args.isDarkMode} onRun={args.onRun} />
  ),
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: /Run Workout/i }));
    await expect(args.onRun).toHaveBeenCalledTimes(1);
  },
};
