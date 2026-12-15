import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import {
  SyntaxGroupWidget,
  type SyntaxGroupWidgetConfig,
} from '@app/components/molecules/SyntaxGroupWidget';
import { MatrixCell, StateBar, VariantMatrix, WorkbenchStage } from '../testing/workbench';

const TIMERS_CONFIG: SyntaxGroupWidgetConfig = {
  category: 'Timers',
  icon: '⏱',
  title: 'Countdowns & Intervals',
  description: 'Declare fixed caps, EMOMs, and rest timers using plain colon notation.',
  example: '10:00 EMOM\n  12 Kettlebell Swings 24kg\n  *0:30 Rest',
  docsPath: '/docs/syntax/timers',
};

const ROUNDS_CONFIG: SyntaxGroupWidgetConfig = {
  category: 'Structure',
  icon: '🔁',
  title: 'Rounds & Rep Schemes',
  description: 'Repeat nested movement groups with parenthesized round counts or ladders.',
  example: '21-15-9\n  Thrusters 95lb\n  Pull-ups',
  docsPath: '/docs/syntax/rounds',
};

interface SyntaxGroupWorkbenchArgs {
  category: string;
  title: string;
  description: string;
  example: string;
  invalidConfig: boolean;
  onOpenDocs: (docsPath: string) => void;
}

function SyntaxGroupWorkbench(args: SyntaxGroupWorkbenchArgs) {
  const [openedPath, setOpenedPath] = useState<string>('none');
  const config: SyntaxGroupWidgetConfig = args.invalidConfig
    ? { category: '', icon: '', title: '', description: '', example: '', docsPath: '' }
    : {
        category: args.category,
        icon: '⏱',
        title: args.title,
        description: args.description,
        example: args.example,
        docsPath: TIMERS_CONFIG.docsPath,
      };

  return (
    <WorkbenchStage
      title="SyntaxGroupWidget"
      description="Whiteboard Language reference card with syntax example and Docs link button."
      maxWidth="md"
      padding="none"
      footer={
        <StateBar
          items={[
            { label: 'category', value: config.category || '(invalid)' },
            { label: 'lastDocsPath', value: openedPath, tone: openedPath !== 'none' ? 'primary' : 'default' },
          ]}
        />
      }
    >
      <SyntaxGroupWidget
        config={config}
        onOpenDocs={(p) => {
          setOpenedPath(p);
          args.onOpenDocs(p);
        }}
      />
    </WorkbenchStage>
  );
}

const meta: Meta<typeof SyntaxGroupWidget> = {
  title: '2. Molecules/SyntaxGroupWidget',
  component: SyntaxGroupWidget,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
};

export default meta;

export const Workbench: StoryObj<SyntaxGroupWorkbenchArgs> = {
  args: {
    category: TIMERS_CONFIG.category,
    title: TIMERS_CONFIG.title,
    description: TIMERS_CONFIG.description,
    example: TIMERS_CONFIG.example,
    invalidConfig: false,
    onOpenDocs: fn(),
  },
  argTypes: {
    category: { control: 'text' },
    title: { control: 'text' },
    description: { control: 'text' },
    example: { control: 'text' },
    invalidConfig: { control: 'boolean' },
  },
  render: (args) => <SyntaxGroupWorkbench {...args} />,
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="SyntaxGroupWidget Cards"
      description="Valid syntax documentation cards and invalid-config warning state."
      columns={2}
    >
      <MatrixCell label="Timers" meta={TIMERS_CONFIG.docsPath} align="stretch">
        <SyntaxGroupWidget config={TIMERS_CONFIG} onOpenDocs={() => {}} />
      </MatrixCell>
      <MatrixCell label="Rounds & Ladders" meta={ROUNDS_CONFIG.docsPath} align="stretch">
        <SyntaxGroupWidget config={ROUNDS_CONFIG} onOpenDocs={() => {}} />
      </MatrixCell>
      <MatrixCell label="Invalid Config" meta="missing required fields" align="stretch">
        <SyntaxGroupWidget
          config={{ category: '', icon: '', title: '', description: '', example: '', docsPath: '' }}
          onOpenDocs={() => {}}
        />
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const OpenDocsClickCheck: StoryObj<SyntaxGroupWorkbenchArgs> = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  args: {
    category: TIMERS_CONFIG.category,
    title: TIMERS_CONFIG.title,
    description: TIMERS_CONFIG.description,
    example: TIMERS_CONFIG.example,
    invalidConfig: false,
    onOpenDocs: fn(),
  },
  render: (args) => <SyntaxGroupWidget config={TIMERS_CONFIG} onOpenDocs={args.onOpenDocs} />,
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: /Docs/i }));
    await expect(args.onOpenDocs).toHaveBeenCalledWith(TIMERS_CONFIG.docsPath);
  },
};
