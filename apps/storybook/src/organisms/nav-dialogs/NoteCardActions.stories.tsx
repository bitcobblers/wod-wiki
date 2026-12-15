import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Copy, FolderInput, Link2, Pencil, Play, Trash2 } from 'lucide-react';
import { expect, userEvent, within } from 'storybook/test';
import { NoteCardActions } from '@app/pages/shared/NoteCardActions';
import type { NoteHelpfulAction } from '@app/pages/shared/useNotePageNav';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../../testing/workbench';

interface NoteCardActionsWorkbenchArgs {
  noteTitle: string;
  includeRun: boolean;
  includeEdit: boolean;
  includeClone: boolean;
  includeMove: boolean;
  includeDelete: boolean;
  disableDelete: boolean;
}

function NoteCardActionsHarness({
  noteTitle,
  includeRun,
  includeEdit,
  includeClone,
  includeMove,
  includeDelete,
  disableDelete,
}: NoteCardActionsWorkbenchArgs) {
  const [lastAction, setLastAction] = useState<string>('none');

  const actions: NoteHelpfulAction[] = [
    ...(includeRun
      ? [{ id: 'run-note', label: 'Run Workout', icon: Play, testId: 'run', onRun: () => setLastAction('Run Workout') }]
      : []),
    ...(includeEdit
      ? [{ id: 'edit-note', label: 'Edit Note', icon: Pencil, testId: 'edit', onRun: () => setLastAction('Edit Note') }]
      : []),
    ...(includeClone
      ? [{ id: 'clone-note', label: 'Clone to Journal', icon: Copy, testId: 'clone', onRun: () => setLastAction('Clone to Journal') }]
      : []),
    ...(includeMove
      ? [{ id: 'move-note', label: 'Move to Notebook', icon: FolderInput, testId: 'move', onRun: () => setLastAction('Move to Notebook') }]
      : []),
    ...(includeDelete
      ? [{
          id: 'delete-note',
          label: 'Delete Note',
          icon: Trash2,
          testId: 'delete',
          disabled: disableDelete,
          onRun: () => setLastAction('Delete Note'),
        }]
      : []),
  ];

  return (
    <WorkbenchStage
      title="NoteCardActions"
      description="Overflow action menu for workout note cards with destructive styling on delete-note and stopPropagation guard."
      footer={
        <StateBar
          items={[
            { label: 'noteTitle', value: noteTitle || '(untitled)' },
            { label: 'actions', value: actions.length },
            {
              label: 'lastAction',
              value: lastAction,
              tone: lastAction === 'Delete Note' ? 'destructive' : lastAction !== 'none' ? 'primary' : 'default',
            },
          ]}
        />
      }
    >
      <div className="flex items-center justify-between gap-4 rounded-lg border border-border bg-background px-4 py-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-foreground">{noteTitle || 'Untitled Note'}</p>
          <p className="text-xs text-muted-foreground">Click the overflow trigger to inspect available note actions.</p>
        </div>
        <NoteCardActions noteId="note-fran-wb" noteTitle={noteTitle} actions={actions} />
      </div>
    </WorkbenchStage>
  );
}

const meta: Meta<typeof NoteCardActions> = {
  title: '3. Organisms/Navigation, Streams & Dialogs/NoteCardActions',
  component: NoteCardActions,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
  },
};

export default meta;

export const Workbench: StoryObj<NoteCardActionsWorkbenchArgs> = {
  args: {
    noteTitle: 'Morning Benchmark — Fran',
    includeRun: true,
    includeEdit: true,
    includeClone: true,
    includeMove: true,
    includeDelete: true,
    disableDelete: false,
  },
  argTypes: {
    noteTitle: { control: 'text', description: 'Note title used in the trigger aria-label' },
    includeRun: { control: 'boolean' },
    includeEdit: { control: 'boolean' },
    includeClone: { control: 'boolean' },
    includeMove: { control: 'boolean' },
    includeDelete: { control: 'boolean' },
    disableDelete: { control: 'boolean' },
  },
  render: (args) => <NoteCardActionsHarness {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const trigger = canvas.getByTestId('note-card-options-note-fran-wb');
    await expect(trigger).toBeVisible();
    await userEvent.click(trigger);
    const body = within(canvasElement.ownerDocument.body);
    const cloneItem = await body.findByTestId('card-clone-note-fran-wb');
    await userEvent.click(cloneItem);
    await expect(canvas.getByTestId('workbench-state-bar')).toHaveTextContent('Clone to Journal');
  },
};

const FULL_ACTIONS: NoteHelpfulAction[] = [
  { id: 'run-note', label: 'Run Workout', icon: Play, onRun: () => {} },
  { id: 'edit-note', label: 'Edit Note', icon: Pencil, onRun: () => {} },
  { id: 'clone-note', label: 'Clone to Journal', icon: Copy, onRun: () => {} },
  { id: 'delete-note', label: 'Delete Note', icon: Trash2, onRun: () => {} },
];

const FEED_ACTIONS: NoteHelpfulAction[] = [
  { id: 'run-note', label: 'Run Workout', icon: Play, onRun: () => {} },
  { id: 'clone-note', label: 'Clone to Journal', icon: Copy, onRun: () => {} },
  { id: 'copy-link', label: 'Copy Link', icon: Link2, onRun: () => {} },
];

const DISABLED_DELETE_ACTIONS: NoteHelpfulAction[] = [
  { id: 'edit-note', label: 'Edit Note', icon: Pencil, onRun: () => {} },
  { id: 'delete-note', label: 'Delete Note (Locked)', icon: Trash2, disabled: true, onRun: () => {} },
];

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="NoteCardActions Configurations"
      description="Compares editable user notes, read-only feed notes, disabled destructive items, and the empty-actions null guard."
      columns={2}
    >
      <MatrixCell label="User Note (Full CRUD)" meta="4 actions · destructive delete">
        <div className="flex w-full items-center justify-between gap-2">
          <span className="text-xs text-muted-foreground">Fran — Journal Entry</span>
          <NoteCardActions noteId="mat-user" noteTitle="Fran" actions={FULL_ACTIONS} />
        </div>
      </MatrixCell>

      <MatrixCell label="Feed Note (Read-Only)" meta="3 actions · no delete">
        <div className="flex w-full items-center justify-between gap-2">
          <span className="text-xs text-muted-foreground">Helen — CrossFit Girls</span>
          <NoteCardActions noteId="mat-feed" noteTitle="Helen" actions={FEED_ACTIONS} />
        </div>
      </MatrixCell>

      <MatrixCell label="Disabled Destructive Item" meta="disabled: true">
        <div className="flex w-full items-center justify-between gap-2">
          <span className="text-xs text-muted-foreground">Active Session Note</span>
          <NoteCardActions noteId="mat-disabled" noteTitle="Active Session" actions={DISABLED_DELETE_ACTIONS} />
        </div>
      </MatrixCell>

      <MatrixCell label="Empty Actions Guard" meta="actions=[] -> null">
        <div className="flex w-full items-center justify-between gap-2">
          <span className="text-xs text-muted-foreground">Renders no trigger button when actions is empty.</span>
          <NoteCardActions noteId="mat-empty" noteTitle="Empty" actions={[]} />
        </div>
      </MatrixCell>
    </VariantMatrix>
  ),
};
