import { useEffect, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import { Button } from '@bitcobblers/wod-wiki-ui/primitives';
import {
  CreateJournalNoteDialog,
  type ResourceKind,
} from '@app/components/organisms/journal/CreateJournalNoteDialog';
import { storyActions } from '../../testing/storyActions';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../../testing/workbench';

interface CreateJournalNoteWorkbenchArgs {
  open: boolean;
  defaultKind: ResourceKind;
  defaultDate: string;
  defaultNoteMode: 'write' | 'pick';
}

function CreateJournalNoteWorkbenchHarness({
  open: initialOpen,
  defaultKind,
  defaultDate,
  defaultNoteMode,
}: CreateJournalNoteWorkbenchArgs) {
  const [open, setOpen] = useState(initialOpen);
  const [createdTitle, setCreatedTitle] = useState<string>('none');

  useEffect(() => {
    setOpen(initialOpen);
  }, [initialOpen]);

  return (
    <WorkbenchStage
      title="CreateJournalNoteDialog"
      description="Unified creation composer for journal notes, notebook entries, pages, playgrounds, notebooks, efforts, equipment, and tags."
      maxWidth="lg"
      toolbar={
        <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
          Open Composer
        </Button>
      }
      footer={
        <StateBar
          items={[
            { label: 'open', value: String(open), tone: open ? 'success' : 'default' },
            { label: 'kind', value: defaultKind, tone: 'primary' },
            { label: 'noteMode', value: defaultNoteMode },
            { label: 'date', value: defaultDate || 'today' },
            { label: 'lastCreated', value: createdTitle },
          ]}
        />
      }
    >
      <p className="text-xs text-muted-foreground">
        Hydrated against the <code className="font-mono text-foreground">populatedJournal</code> domain state so existing notebooks and workout templates appear in the picker.
      </p>
      <CreateJournalNoteDialog
        key={`${defaultKind}-${defaultNoteMode}-${defaultDate}`}
        open={open}
        onOpenChange={setOpen}
        defaultKind={defaultKind}
        defaultDate={defaultDate || undefined}
        defaultNoteMode={defaultNoteMode}
        onCreated={(entry) => setCreatedTitle(entry.title || entry.id)}
      />
    </WorkbenchStage>
  );
}

interface MatrixLaunchSpec {
  id: string;
  defaultKind: ResourceKind;
  defaultDate?: string;
  defaultNoteMode?: 'write' | 'pick';
}

function CreateJournalNoteMatrixHarness() {
  const [active, setActive] = useState<MatrixLaunchSpec | null>(null);

  return (
    <>
      <VariantMatrix
        title="CreateJournalNoteDialog — Entry Points & Resource Kinds"
        description="Each trigger seeds the unified creation dialog with a distinct starting resource kind or workflow tab."
        columns={3}
      >
        <MatrixCell label="Journal Note (Write)" meta="defaultKind='journal'">
          <p className="text-xs text-muted-foreground">
            Default daily journal composer with date binding and optional workout auto-fencing.
          </p>
          <Button
            size="sm"
            onClick={() =>
              setActive({
                id: 'journal',
                defaultKind: 'journal',
                defaultDate: '2026-09-24',
                defaultNoteMode: 'write',
              })
            }
          >
            Open Journal Note
          </Button>
        </MatrixCell>

        <MatrixCell label="Pick / Log Existing Workout" meta="defaultNoteMode='pick'">
          <p className="text-xs text-muted-foreground">
            Starts on the workout picker tab to reuse existing journal or notebook scripts.
          </p>
          <Button
            size="sm"
            variant="secondary"
            onClick={() =>
              setActive({
                id: 'pick',
                defaultKind: 'note',
                defaultDate: '2026-09-24',
                defaultNoteMode: 'pick',
              })
            }
          >
            Open Workout Picker
          </Button>
        </MatrixCell>

        <MatrixCell label="Named Page Route" meta="defaultKind='page'">
          <p className="text-xs text-muted-foreground">
            Expands advanced options with `/page/&lt;slug&gt;` routing pre-enabled.
          </p>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setActive({ id: 'page', defaultKind: 'page' })}
          >
            Open Page Composer
          </Button>
        </MatrixCell>

        <MatrixCell label="New Notebook" meta="defaultKind='notebook'">
          <p className="text-xs text-muted-foreground">
            Switches to collection creation with emoji icon selector and description.
          </p>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setActive({ id: 'notebook', defaultKind: 'notebook' })}
          >
            Open Notebook Composer
          </Button>
        </MatrixCell>

        <MatrixCell label="Catalog Effort" meta="defaultKind='effort'">
          <p className="text-xs text-muted-foreground">
            Creates a new movement definition in the local Effort catalog.
          </p>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setActive({ id: 'effort', defaultKind: 'effort' })}
          >
            Open Effort Composer
          </Button>
        </MatrixCell>

        <MatrixCell label="Catalog Tag" meta="defaultKind='tag'">
          <p className="text-xs text-muted-foreground">
            Creates a reusable tag contribution record for frontmatter and scripts.
          </p>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setActive({ id: 'tag', defaultKind: 'tag' })}
          >
            Open Tag Composer
          </Button>
        </MatrixCell>
      </VariantMatrix>

      {active && (
        <CreateJournalNoteDialog
          key={active.id}
          open
          onOpenChange={(next) => {
            if (!next) setActive(null);
          }}
          defaultKind={active.defaultKind}
          defaultDate={active.defaultDate}
          defaultNoteMode={active.defaultNoteMode}
        />
      )}
    </>
  );
}

const meta: Meta<typeof CreateJournalNoteDialog> = {
  title: '3. Organisms/Navigation, Streams & Dialogs/CreateJournalNoteDialog',
  component: CreateJournalNoteDialog,
  tags: ['autodocs'],
  parameters: {
    domainState: 'populatedJournal',
    layout: 'padded',
  },
};

export default meta;

export const Workbench: StoryObj<CreateJournalNoteWorkbenchArgs> = {
  args: {
    open: true,
    defaultKind: 'journal',
    defaultDate: '2026-09-24',
    defaultNoteMode: 'write',
  },
  argTypes: {
    open: {
      control: 'boolean',
      description: 'Controls whether the composer modal is open',
    },
    defaultKind: {
      control: 'select',
      options: ['journal', 'note', 'page', 'playground', 'notebook', 'effort', 'equipment', 'tag'],
      description: 'Initial resource kind selected when the dialog opens',
    },
    defaultDate: {
      control: 'text',
      description: 'ISO YYYY-MM-DD journal date prefilled for note creation',
    },
    defaultNoteMode: {
      control: 'inline-radio',
      options: ['write', 'pick'],
      description: 'Initial tab when authoring a Note (Write vs Pick workout)',
    },
  },
  render: (args) => <CreateJournalNoteWorkbenchHarness {...args} />,
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => <CreateJournalNoteMatrixHarness />,
};

export const CancelDialogFlow: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => (
    <CreateJournalNoteWorkbenchHarness
      open
      defaultKind="notebook"
      defaultDate="2026-09-24"
      defaultNoteMode="write"
    />
  ),
  play: async ({ canvasElement }) => {
    await storyActions.waitForHydrated(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    const dialog = await body.findByRole('dialog');
    await expect(dialog).toBeVisible();
    const cancelBtn = within(dialog).getByRole('button', { name: /Cancel/i });
    await userEvent.click(cancelBtn);
  },
};
