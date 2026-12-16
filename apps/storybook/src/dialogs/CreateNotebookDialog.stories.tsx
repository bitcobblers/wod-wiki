import { useEffect, useMemo, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { Button } from '@bitcobblers/wod-wiki-ui/primitives';
import { CreateNotebookDialog } from '@/components/organisms/notebook/CreateNotebookDialog';
import type { Notebook } from '@/types/notebook';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../testing/workbench';

interface CreateNotebookStoryArgs {
  open: boolean;
  mode: 'create' | 'edit';
  initialName: string;
  initialDescription: string;
}

function CreateNotebookHarness({
  open: initialOpen,
  mode,
  initialName,
  initialDescription,
}: CreateNotebookStoryArgs) {
  const [open, setOpen] = useState(initialOpen);
  const [lastSaved, setLastSaved] = useState<string | null>(null);

  useEffect(() => {
    setOpen(initialOpen);
  }, [initialOpen]);

  const editNotebook = useMemo<Notebook | null>(
    () =>
      mode === 'edit'
        ? {
            id: 'notebook/olympic-block',
            slug: 'olympic-block',
            notebookId: 'notebook/olympic-block',
            origin: 'user',
            name: initialName,
            description: initialDescription,
            icon: '🏋️',
            createdAt: 1790236800000,
          }
        : null,
    [mode, initialName, initialDescription],
  );

  return (
    <WorkbenchStage
      title="CreateNotebookDialog"
      description="Modal for creating or editing a user notebook with emoji icon picker, title, and description."
      maxWidth="lg"
      toolbar={
        <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
          {mode === 'edit' ? 'Open Edit Notebook' : 'Open Create Notebook'}
        </Button>
      }
      footer={
        <StateBar
          items={[
            { label: 'open', value: String(open), tone: open ? 'primary' : 'default' },
            { label: 'mode', value: mode },
            {
              label: 'lastSaved',
              value: (
                <span data-testid="notebook-saved-result">
                  {lastSaved ?? 'none'}
                </span>
              ),
              tone: lastSaved ? 'success' : 'default',
            },
          ]}
        />
      }
    >
      <p className="text-xs text-muted-foreground">
        Switch <code>mode</code> between <code>create</code> and <code>edit</code> in Controls to inspect blank creation vs. pre-populated notebook editing.
      </p>
      <CreateNotebookDialog
        open={open}
        onOpenChange={setOpen}
        notebook={editNotebook}
        onCreate={async (name, description, icon) => {
          setLastSaved(`${icon} ${name}${description ? ` — ${description}` : ''}`);
          const slug = name.toLowerCase().replace(/\s+/g, '-');
          return {
            id: `notebook/${slug}`,
            slug,
            notebookId: `notebook/${slug}`,
            origin: 'user',
            name,
            description,
            icon,
            createdAt: Date.now(),
          };
        }}
        onSave={async (nb, name, description, icon) => {
          setLastSaved(`Updated ${icon} ${name}`);
          return { ...nb, name, description, icon };
        }}
      />
    </WorkbenchStage>
  );
}

function MatrixNotebookLauncher({
  mode,
  buttonLabel,
}: {
  mode: 'create' | 'edit';
  buttonLabel: string;
}) {
  const [open, setOpen] = useState(false);
  const editNotebook = useMemo<Notebook | null>(
    () =>
      mode === 'edit'
        ? {
            id: 'notebook/olympic-block',
            slug: 'olympic-block',
            notebookId: 'notebook/olympic-block',
            origin: 'user',
            name: 'Olympic Lifting Block',
            description: '12-week snatch and clean & jerk progression',
            icon: '🏋️',
            createdAt: 1790236800000,
          }
        : null,
    [mode],
  );

  return (
    <div className="space-y-2 w-full">
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        {buttonLabel}
      </Button>
      <CreateNotebookDialog
        open={open}
        onOpenChange={setOpen}
        notebook={editNotebook}
        onCreate={async (name, description, icon) => ({
          id: `notebook/${name.toLowerCase().replace(/\s+/g, '-')}`,
          slug: name.toLowerCase().replace(/\s+/g, '-'),
          notebookId: `notebook/${name.toLowerCase().replace(/\s+/g, '-')}`,
          origin: 'user',
          name,
          description,
          icon,
          createdAt: Date.now(),
        })}
        onSave={async (nb, name, description, icon) => ({ ...nb, name, description, icon })}
      />
    </div>
  );
}

const meta: Meta<CreateNotebookStoryArgs> = {
  title: '3. Organisms/Navigation, Streams & Dialogs/CreateNotebookDialog',
  component: CreateNotebookHarness,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    a11y: { test: 'error' },
  },
  args: {
    open: true,
    mode: 'create',
    initialName: 'Olympic Lifting Block',
    initialDescription: '12-week snatch and clean & jerk progression',
  },
  argTypes: {
    open: { control: 'boolean', description: 'Whether the dialog is open' },
    mode: { control: 'inline-radio', options: ['create', 'edit'], description: 'Create new notebook vs. edit existing' },
    initialName: { control: 'text', description: 'Pre-populated name when mode is edit' },
    initialDescription: { control: 'text', description: 'Pre-populated description when mode is edit' },
  },
};

export default meta;
type Story = StoryObj<CreateNotebookStoryArgs>;

export const Workbench: Story = {
  render: (args) => <CreateNotebookHarness {...args} />,
};

export const Matrix: Story = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="CreateNotebookDialog Modes"
      description="Compare blank notebook creation against editing an existing notebook."
      columns={2}
    >
      <MatrixCell label="Create Mode" meta="notebook={null}" align="stretch">
        <MatrixNotebookLauncher mode="create" buttonLabel="Launch Create Dialog" />
      </MatrixCell>
      <MatrixCell label="Edit Mode" meta="notebook={olympic-block}" align="stretch">
        <MatrixNotebookLauncher mode="edit" buttonLabel="Launch Edit Dialog" />
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const CreateNotebookSubmitTest: Story = {
  tags: ['!dev'],
  args: {
    open: true,
    mode: 'create',
  },
  render: (args) => <CreateNotebookHarness {...args} />,
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const dialog = await body.findByRole('dialog');
    const nameInput = (await within(dialog).findByPlaceholderText(
      /Morning Routines/i,
    )) as HTMLInputElement;

    // Wait for Dialog open effect and focus trap to settle before typing
    await waitFor(() => {
      expect(nameInput).toBeVisible();
    });
    await userEvent.click(nameInput);
    await userEvent.clear(nameInput);
    await userEvent.type(nameInput, 'Garage Conditioning');
    await waitFor(() => {
      expect(nameInput.value).toBe('Garage Conditioning');
    });

    const submitBtn = within(dialog).getByRole('button', { name: /^(Create Notebook|Create|Save)$/i });
    await waitFor(() => expect(submitBtn).toBeEnabled());
    await userEvent.click(submitBtn);
    await waitFor(async () => {
      await expect(within(canvasElement).getByTestId('notebook-saved-result')).toHaveTextContent(
        'Garage Conditioning',
      );
    });
  },
};
