import { useEffect, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import { Button } from '@bitcobblers/wod-wiki-ui/primitives';
import {
  WidgetComposerDialog,
  type WidgetComposerApply,
} from '@app/views/dashboards/WidgetComposerDialog';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../../testing/workbench';

interface WidgetComposerWorkbenchArgs {
  open: boolean;
  mode: 'add' | 'edit' | 'inspect';
  title: string;
  question: string;
  initialWql: string;
  applyLabel: string;
}

function WidgetComposerWorkbenchHarness({
  open: initialOpen,
  mode,
  title,
  question,
  initialWql,
  applyLabel,
}: WidgetComposerWorkbenchArgs) {
  const [open, setOpen] = useState(initialOpen);
  const [lastApplied, setLastApplied] = useState('none');

  useEffect(() => {
    setOpen(initialOpen);
  }, [initialOpen]);

  const handleApply = async (spec: WidgetComposerApply) => {
    setLastApplied(`${spec.title ?? 'Untitled'} (${spec.type || 'table'})`);
  };

  return (
    <WorkbenchStage
      title="WidgetComposerDialog"
      description="Shared studio dialog over QueryObjectBuilder supporting add, edit, and read-only inspect modes."
      maxWidth="lg"
      toolbar={
        <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
          Open Widget Composer
        </Button>
      }
      footer={
        <StateBar
          items={[
            { label: 'open', value: String(open), tone: open ? 'success' : 'default' },
            { label: 'mode', value: mode, tone: 'primary' },
            { label: 'lastApplied', value: lastApplied },
          ]}
        />
      }
    >
      <p className="text-xs text-muted-foreground">
        In <code className="font-mono text-foreground">inspect</code> mode the composer switches to read-only and hides the Apply/Cancel footer unless custom <code className="font-mono text-foreground">footerExtra</code> actions are passed.
      </p>
      <WidgetComposerDialog
        key={`${mode}-${title}-${initialWql}`}
        open={open}
        onClose={() => setOpen(false)}
        mode={mode}
        initialWql={initialWql}
        initial={{
          title,
          question,
          type: 'timeseries',
          spanCols: 2,
        }}
        applyLabel={applyLabel || undefined}
        onApply={mode === 'inspect' ? undefined : handleApply}
      />
    </WorkbenchStage>
  );
}

type MatrixMode = 'add' | 'edit' | 'inspect' | null;

function WidgetComposerMatrixHarness() {
  const [activeMode, setActiveMode] = useState<MatrixMode>(null);

  return (
    <>
      <VariantMatrix
        title="WidgetComposerDialog — Lifecycle Modes"
        description="Compare blank widget authoring, seeded widget editing, and read-only prebuilt inspection."
        columns={3}
      >
        <MatrixCell label="Add Widget" meta="mode='add'">
          <p className="text-xs text-muted-foreground">
            Starts from a default query with primary &ldquo;Add widget&rdquo; submission button.
          </p>
          <Button size="sm" onClick={() => setActiveMode('add')}>
            Open Add Mode
          </Button>
        </MatrixCell>

        <MatrixCell label="Edit Widget" meta="mode='edit'">
          <p className="text-xs text-muted-foreground">
            Hydrates title, question, span, and WQL from an existing dashboard section.
          </p>
          <Button size="sm" variant="secondary" onClick={() => setActiveMode('edit')}>
            Open Edit Mode
          </Button>
        </MatrixCell>

        <MatrixCell label="Inspect Prebuilt (Read-Only)" meta="mode='inspect'">
          <p className="text-xs text-muted-foreground">
            Locks every builder control so authors can review a prebuilt widget before cloning.
          </p>
          <Button size="sm" variant="outline" onClick={() => setActiveMode('inspect')}>
            Open Inspect Mode
          </Button>
        </MatrixCell>
      </VariantMatrix>

      {activeMode && (
        <WidgetComposerDialog
          key={activeMode}
          open
          onClose={() => setActiveMode(null)}
          mode={activeMode}
          initialWql={
            activeMode === 'add'
              ? 'sum:sessionLoad{} by {week} last 8w'
              : 'sum:totalVolume{effort:back-squat} by {week} in lb'
          }
          initial={
            activeMode === 'add'
              ? { title: 'Weekly Sessions', type: 'bar' }
              : {
                  title: 'Back Squat Weekly Tonnage',
                  question: 'How is total squat volume trending week-over-week?',
                  type: 'timeseries',
                  spanCols: 2,
                }
          }
          onApply={activeMode === 'inspect' ? undefined : async () => {}}
        />
      )}
    </>
  );
}

const meta: Meta<typeof WidgetComposerDialog> = {
  title: '3. Organisms/Navigation, Streams & Dialogs/WidgetComposerDialog',
  component: WidgetComposerDialog,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
  },
};

export default meta;

export const Workbench: StoryObj<WidgetComposerWorkbenchArgs> = {
  args: {
    open: true,
    mode: 'edit',
    title: 'Weekly Session Load',
    question: 'How is total session load trending week-over-week?',
    initialWql: 'sum:totalVolume{} by {week} last 12w',
    applyLabel: 'Apply changes',
  },
  argTypes: {
    open: {
      control: 'boolean',
      description: 'Controls visibility of the widget composer sheet',
    },
    mode: {
      control: 'inline-radio',
      options: ['add', 'edit', 'inspect'],
      description: 'Authoring mode controlling heading, editability, and footer actions',
    },
    title: {
      control: 'text',
      description: 'Seed widget heading displayed in the composer',
    },
    question: {
      control: 'text',
      description: 'Seed guiding question shown under the widget title',
    },
    initialWql: {
      control: 'text',
      description: 'Initial WQL query parsed into the QueryObjectBuilder',
    },
    applyLabel: {
      control: 'text',
      description: 'Custom submit button label when not in inspect mode',
    },
  },
  render: (args) => <WidgetComposerWorkbenchHarness {...args} />,
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => <WidgetComposerMatrixHarness />,
};

export const ApplyValidWidgetFlow: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => (
    <WidgetComposerWorkbenchHarness
      open
      mode="add"
      title="Weekly Load"
      question="Track total weekly session load"
      initialWql="sum:totalVolume{} by {week} last 8w"
      applyLabel="Add widget"
    />
  ),
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const applyBtn = await body.findByTestId('widget-composer-apply');
    await expect(applyBtn).toBeEnabled();
    await userEvent.click(applyBtn);
    await expect(within(canvasElement).getByTestId('workbench-state-bar')).toHaveTextContent(
      'Weekly Load',
    );
  },
};
