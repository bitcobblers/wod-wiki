import { useEffect, useMemo, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import { slugifyRefLabel } from '@bitcobblers/wod-wiki-lang';
import { Button } from '@bitcobblers/wod-wiki-ui/primitives';
import {
  CreateReferenceFromLabelDialog,
  CreateReferenceFromLabelHost,
  openCreateReferenceDialog,
} from '@app/components/organisms/references/CreateReferenceFromLabelDialog';
import type { UnrecognizedFacet } from '@app/pages/shared/useLiveNoteFacets';
import { storyActions } from '../../testing/storyActions';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../../testing/workbench';

interface CreateReferenceWorkbenchArgs {
  open: boolean;
  rawLabel: string;
  suggestedKind: 'effort' | 'equipment' | 'tag';
  suggestedCategory: string;
}

function CreateReferenceWorkbenchHarness({
  open: initialOpen,
  rawLabel,
  suggestedKind,
  suggestedCategory,
}: CreateReferenceWorkbenchArgs) {
  const [open, setOpen] = useState(initialOpen);
  const [lastCreated, setLastCreated] = useState('none');

  useEffect(() => {
    setOpen(initialOpen);
  }, [initialOpen]);

  const item = useMemo<UnrecognizedFacet>(
    () => ({
      rawLabel: rawLabel.trim() || 'Macebell 360s',
      candidateSlug: slugifyRefLabel(rawLabel.trim() || 'Macebell 360s'),
      suggestedKind,
      ...(suggestedKind === 'tag' && suggestedCategory.trim()
        ? { suggestedCategory: suggestedCategory.trim() }
        : {}),
    }),
    [rawLabel, suggestedKind, suggestedCategory],
  );

  return (
    <WorkbenchStage
      title="CreateReferenceFromLabelDialog"
      description="In-place creation modal promoting an unrecognized phrase on a note into a canonical Effort, Equipment, or Tag."
      maxWidth="lg"
      toolbar={
        <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
          Open Define Modal
        </Button>
      }
      footer={
        <StateBar
          items={[
            { label: 'open', value: String(open), tone: open ? 'success' : 'default' },
            { label: 'rawLabel', value: item.rawLabel, tone: 'primary' },
            { label: 'suggestedKind', value: suggestedKind },
            { label: 'lastCreated', value: lastCreated },
          ]}
        />
      }
    >
      <p className="text-xs text-muted-foreground">
        Multi-word phrases automatically surface clickable phrase chips so authors can define equipment (e.g. &ldquo;Macebell&rdquo;) separately from movements.
      </p>
      <CreateReferenceFromLabelDialog
        open={open}
        onClose={() => setOpen(false)}
        item={item}
        noteId="note-murph-memorial"
        onCreated={(res) => setLastCreated(`${res.kind}:${res.slug}`)}
      />
    </WorkbenchStage>
  );
}

function CreateReferenceMatrixHarness() {
  const [directItem, setDirectItem] = useState<UnrecognizedFacet | null>(null);

  return (
    <>
      <VariantMatrix
        title="CreateReferenceFromLabelDialog & Host — Kind Presets"
        description="Launch direct controlled dialog presets or trigger the singleton CreateReferenceFromLabelHost imperatively."
        columns={2}
      >
        <MatrixCell label="Multi-Word Effort Phrase" meta="suggestedKind='effort'">
          <p className="text-xs text-muted-foreground">
            Surfaces phrase split chips (&ldquo;Macebell 360s&rdquo;, &ldquo;Macebell&rdquo;, &ldquo;360s&rdquo;) alongside auto-slugified input.
          </p>
          <Button
            size="sm"
            onClick={() =>
              setDirectItem({
                rawLabel: 'Macebell 360s',
                candidateSlug: 'macebell-360s',
                suggestedKind: 'effort',
              })
            }
          >
            Define Effort
          </Button>
        </MatrixCell>

        <MatrixCell label="Equipment Suggestion" meta="suggestedKind='equipment'">
          <p className="text-xs text-muted-foreground">
            Pre-selects the Equipment tab for defining a new piece of gear.
          </p>
          <Button
            size="sm"
            variant="secondary"
            onClick={() =>
              setDirectItem({
                rawLabel: 'Sandbag',
                candidateSlug: 'sandbag',
                suggestedKind: 'equipment',
              })
            }
          >
            Define Equipment
          </Button>
        </MatrixCell>

        <MatrixCell label="Typed Tag Suggestion" meta="suggestedKind='tag'">
          <p className="text-xs text-muted-foreground">
            Pre-selects the Tag tab and reveals the tag category selector hydrated from storage.
          </p>
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              setDirectItem({
                rawLabel: 'grip-endurance',
                candidateSlug: 'grip-endurance',
                suggestedKind: 'tag',
                suggestedCategory: 'general',
              })
            }
          >
            Define Tag
          </Button>
        </MatrixCell>

        <MatrixCell label="Imperative Singleton Host" meta="CreateReferenceFromLabelHost">
          <p className="text-xs text-muted-foreground">
            Mounted once at the app shell and triggered via <code className="font-mono text-foreground">openCreateReferenceDialog()</code>.
          </p>
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              openCreateReferenceDialog({
                item: {
                  rawLabel: 'Bulgarian Split Squat',
                  candidateSlug: 'bulgarian-split-squat',
                  suggestedKind: 'effort',
                },
                noteId: 'note-murph-memorial',
              })
            }
          >
            Trigger Singleton Host
          </Button>
        </MatrixCell>
      </VariantMatrix>

      <CreateReferenceFromLabelDialog
        open={directItem !== null}
        onClose={() => setDirectItem(null)}
        item={directItem}
      />
      <CreateReferenceFromLabelHost />
    </>
  );
}

const meta: Meta<typeof CreateReferenceFromLabelDialog> = {
  title: '3. Organisms/Navigation, Streams & Dialogs/CreateReferenceFromLabelDialog',
  component: CreateReferenceFromLabelDialog,
  tags: ['autodocs'],
  parameters: {
    domainState: 'populatedJournal',
    layout: 'padded',
  },
};

export default meta;

export const Workbench: StoryObj<CreateReferenceWorkbenchArgs> = {
  args: {
    open: true,
    rawLabel: 'Macebell 360s',
    suggestedKind: 'effort',
    suggestedCategory: 'general',
  },
  argTypes: {
    open: {
      control: 'boolean',
      description: 'Controls whether the reference creation dialog is open',
    },
    rawLabel: {
      control: 'text',
      description: 'Authored unrecognized text from the note',
    },
    suggestedKind: {
      control: 'inline-radio',
      options: ['effort', 'equipment', 'tag'],
      description: 'Initial entity tab selected inside the dialog',
    },
    suggestedCategory: {
      control: 'text',
      description: 'Initial tag category when suggestedKind is "tag"',
    },
  },
  render: (args) => <CreateReferenceWorkbenchHarness {...args} />,
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => <CreateReferenceMatrixHarness />,
};

export const SwitchKindAndDismiss: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => (
    <CreateReferenceWorkbenchHarness
      open
      rawLabel="Macebell 360s"
      suggestedKind="effort"
      suggestedCategory="general"
    />
  ),
  play: async ({ canvasElement }) => {
    await storyActions.waitForHydrated(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    const dialogBody = await body.findByTestId('create-reference-dialog');
    await expect(dialogBody).toBeVisible();
    await userEvent.click(within(dialogBody).getByTestId('create-reference-kind-tag'));
    await expect(within(dialogBody).getByTestId('create-reference-tag-category')).toBeVisible();
    await userEvent.click(within(dialogBody).getByRole('button', { name: 'Cancel' }));
  },
};
