import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { Copy, Trash2 } from 'lucide-react';
import {
  WidgetEditButton,
  WidgetFrame,
  WidgetToolButton,
} from '@bitcobblers/wod-wiki-ui';
import { MatrixCell, StateBar, VariantMatrix, WorkbenchStage } from '../testing/workbench';

interface WidgetFrameWorkbenchArgs {
  title: string;
  question: string;
  query: string;
  showQuery: boolean;
  showToolbar: boolean;
  onInspect: () => void;
  onOpenInExplorer: () => void;
}

function WidgetFrameWorkbench(args: WidgetFrameWorkbenchArgs) {
  const [lastAction, setLastAction] = useState('none');

  return (
    <WorkbenchStage
      title="WidgetFrame, WidgetToolButton & WidgetEditButton"
      description="Dashboard card shell with coaching question, optional WQL reveal, and edit toolbar controls."
      maxWidth="md"
      footer={
        <StateBar
          items={[
            { label: 'showQuery', value: String(args.showQuery) },
            { label: 'lastAction', value: lastAction, tone: lastAction !== 'none' ? 'primary' : 'default' },
          ]}
        />
      }
    >
      <WidgetFrame
        title={args.title}
        question={args.question}
        query={args.query}
        showQuery={args.showQuery}
        onInspect={() => {
          setLastAction('inspect');
          args.onInspect();
        }}
        onOpenInExplorer={() => {
          setLastAction('open-explorer');
          args.onOpenInExplorer();
        }}
        toolbar={
          args.showToolbar ? (
            <div className="flex items-center gap-1">
              <WidgetEditButton title={args.title} onClick={() => setLastAction('edit')} />
              <WidgetToolButton label="Duplicate widget" onClick={() => setLastAction('duplicate')}>
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              </WidgetToolButton>
              <WidgetToolButton label="Remove widget" onClick={() => setLastAction('remove')}>
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </WidgetToolButton>
            </div>
          ) : undefined
        }
      >
        <div className="flex h-32 items-center justify-center rounded-md border border-dashed border-border bg-muted/20 font-mono text-xs text-muted-foreground">
          Widget chart body
        </div>
      </WidgetFrame>
    </WorkbenchStage>
  );
}

const meta: Meta<typeof WidgetFrame> = {
  title: '2. Molecules/WidgetFrame',
  component: WidgetFrame,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    a11y: { test: 'error' },
  },
};

export default meta;

export const Workbench: StoryObj<WidgetFrameWorkbenchArgs> = {
  args: {
    title: 'Weekly Tonnage',
    question: 'Is total training volume trending up over the last 8 weeks?',
    query: 'sum:totalVolume{} by {week} last 8w',
    showQuery: true,
    showToolbar: true,
    onInspect: fn(),
    onOpenInExplorer: fn(),
  },
  argTypes: {
    title: { control: 'text' },
    question: { control: 'text' },
    query: { control: 'text' },
    showQuery: { control: 'boolean' },
    showToolbar: { control: 'boolean' },
  },
  render: (args) => <WidgetFrameWorkbench {...args} />,
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="WidgetFrame Modes"
      description="View-first clean card vs authoring card with exposed WQL query and edit toolbar."
      columns={2}
    >
      <MatrixCell label="View Mode" meta="showQuery=false" align="stretch">
        <WidgetFrame
          title="Average Sleep"
          question="Are recovery hours staying above 7.5h?"
          onInspect={() => {}}
          onOpenInExplorer={() => {}}
        >
          <div className="flex h-24 items-center justify-center rounded bg-muted/20 font-mono text-lg font-bold text-foreground">
            7.8 h
          </div>
        </WidgetFrame>
      </MatrixCell>
      <MatrixCell label="Authoring Mode" meta="showQuery=true + toolbar" align="stretch">
        <WidgetFrame
          title="Weekly Volume"
          question="Which effort drives the most load?"
          query="sum:totalVolume{} by {effort} last 8w"
          showQuery
          toolbar={
            <div className="flex items-center gap-1">
              <WidgetEditButton title="Weekly Volume" onClick={() => {}} />
              <WidgetToolButton label="Duplicate" onClick={() => {}} active>
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              </WidgetToolButton>
            </div>
          }
        >
          <div className="flex h-24 items-center justify-center rounded bg-muted/20 font-mono text-xs text-muted-foreground">
            Chart slot
          </div>
        </WidgetFrame>
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const InspectAndExplorerActionCheck: StoryObj<WidgetFrameWorkbenchArgs> = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  args: {
    title: 'Weekly Tonnage',
    question: 'Is total training volume trending up?',
    query: 'sum:totalVolume{} by {week}',
    showQuery: true,
    showToolbar: false,
    onInspect: fn(),
    onOpenInExplorer: fn(),
  },
  render: (args) => <WidgetFrameWorkbench {...args} />,
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: /Inspect query for Weekly Tonnage/i }));
    await expect(args.onInspect).toHaveBeenCalledTimes(1);
    await userEvent.click(canvas.getByRole('button', { name: /Open Weekly Tonnage in explorer/i }));
    await expect(args.onOpenInExplorer).toHaveBeenCalledTimes(1);
  },
};
