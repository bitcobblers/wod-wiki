/**
 * 3. Organisms / Navigation, Streams & Dialogs / PropertyOverrideSheet
 *
 * Scoped property override target picker over the isolated
 * `scopedPropertyOverride` domain state (`parameters.domainState`).
 */
import { useEffect, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, waitFor, within } from 'storybook/test';
import { listScopedPropertyOverrides } from '@bitcobblers/wod-wiki-engine';
import { Button } from '@bitcobblers/wod-wiki-ui/primitives';
import { PropertyOverrideSheet } from '@/components/organisms/notebook/PropertyOverrideSheet';
import { storage } from '@/hooks/useBrowserServices';
import { storyActions } from './testing/storyActions';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from './testing/workbench';

const SNATCH_DEFINITION = [
  '---',
  'slug: snatch',
  'label: Power Snatch Override',
  'aliases:',
  '  - snatches',
  'baseAttributes:',
  '  met: 8.8',
  '---',
  '# Power Snatch Override',
  '',
].join('\n');

const KETTLEBELL_DEFINITION = [
  '---',
  'slug: kettlebell',
  'label: Competition Kettlebell',
  'aliases:',
  '  - kb',
  '---',
  '# Competition Kettlebell',
  '',
].join('\n');

interface PropertyOverrideWorkbenchArgs {
  open: boolean;
  kind: 'effort' | 'equipment';
  slug: string;
  label: string;
}

function PropertyOverrideWorkbenchHarness({
  open: initialOpen,
  kind,
  slug,
  label,
}: PropertyOverrideWorkbenchArgs) {
  const [open, setOpen] = useState(initialOpen);
  const [savedTarget, setSavedTarget] = useState<string>('none');

  useEffect(() => {
    setOpen(initialOpen);
  }, [initialOpen]);

  return (
    <WorkbenchStage
      title="PropertyOverrideSheet"
      description="Target picker for saving personal or notebook-scoped Property Note overrides without mutating defaults."
      maxWidth="lg"
      toolbar={
        <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
          Open Override Sheet
        </Button>
      }
      footer={
        <StateBar
          items={[
            { label: 'open', value: String(open), tone: open ? 'primary' : 'default' },
            { label: 'kind', value: kind },
            { label: 'slug', value: slug },
            { label: 'lastSaved', value: savedTarget, tone: savedTarget !== 'none' ? 'success' : 'default' },
          ]}
        />
      }
    >
      <p className="text-xs text-muted-foreground">
        Select <code>notebook/custom</code> (personal runtime) or any writable user notebook. Read-only subscribed feeds are excluded automatically.
      </p>
      <PropertyOverrideSheet
        open={open}
        onOpenChange={setOpen}
        kind={kind}
        slug={slug}
        label={label}
        rawContent={kind === 'equipment' ? KETTLEBELL_DEFINITION : SNATCH_DEFINITION}
        storageOverride={storage}
        onSaved={(targetNotebookId) => setSavedTarget(targetNotebookId)}
      />
    </WorkbenchStage>
  );
}

function MatrixOverrideTrigger({
  buttonLabel,
  kind,
  slug,
  label,
  rawContent,
}: {
  buttonLabel: string;
  kind: 'effort' | 'equipment';
  slug: string;
  label: string;
  rawContent: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-2 w-full">
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        {buttonLabel}
      </Button>
      <PropertyOverrideSheet
        open={open}
        onOpenChange={setOpen}
        kind={kind}
        slug={slug}
        label={label}
        rawContent={rawContent}
        storageOverride={storage}
      />
    </div>
  );
}

const meta: Meta<PropertyOverrideWorkbenchArgs> = {
  title: '3. Organisms/Navigation, Streams & Dialogs/PropertyOverrideSheet',
  component: PropertyOverrideWorkbenchHarness,
  tags: ['autodocs'],
  parameters: {
    domainState: 'scopedPropertyOverride',
    layout: 'padded',
  },
  args: {
    open: true,
    kind: 'effort',
    slug: 'snatch',
    label: 'Snatch',
  },
  argTypes: {
    open: { control: 'boolean', description: 'Whether the override target sheet is open' },
    kind: { control: 'inline-radio', options: ['effort', 'equipment'], description: 'Property Note kind being overridden' },
    slug: { control: 'text', description: 'Canonical property slug' },
    label: { control: 'text', description: 'Display name shown in the sheet title' },
  },
};

export default meta;
type Story = StoryObj<PropertyOverrideWorkbenchArgs>;

export const Workbench: Story = {
  render: (args) => <PropertyOverrideWorkbenchHarness {...args} />,
};

export const Matrix: Story = {
  parameters: { domainState: 'scopedPropertyOverride', controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="PropertyOverrideSheet Target Scopes"
      description="Effort override (with existing personal override) vs. Equipment override target selection."
      columns={2}
    >
      <MatrixCell label="Effort Override (Existing Personal)" meta="kind=effort · slug=snatch" align="stretch">
        <MatrixOverrideTrigger
          buttonLabel="Override Snatch"
          kind="effort"
          slug="snatch"
          label="Snatch"
          rawContent={SNATCH_DEFINITION}
        />
      </MatrixCell>
      <MatrixCell label="Equipment Override (Fresh Target)" meta="kind=equipment · slug=kettlebell" align="stretch">
        <MatrixOverrideTrigger
          buttonLabel="Override Kettlebell"
          kind="equipment"
          slug="kettlebell"
          label="Kettlebell"
          rawContent={KETTLEBELL_DEFINITION}
        />
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const PersonalRuntimeScope: Story = {
  tags: ['!dev'],
  parameters: { domainState: 'scopedPropertyOverride', layout: 'fullscreen', controls: { disable: true } },
  render: () => (
    <PropertyOverrideSheet
      open
      onOpenChange={() => {}}
      kind="effort"
      slug="snatch"
      label="Snatch"
      rawContent={SNATCH_DEFINITION}
      storageOverride={storage}
    />
  ),
  play: async ({ canvasElement }) => {
    await storyActions.waitForHydrated(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    const sheet = await body.findByTestId('property-override-sheet');
    await expect(within(sheet).getByText('Override Snatch')).toBeVisible();
    await waitFor(async () => {
      await expect(body.getByTestId('override-target-notebook/custom')).toHaveTextContent('Update override');
      await expect(body.getByTestId('override-remove-notebook/custom')).toBeVisible();
    });
    await expect(body.findByTestId('override-target-notebook/barbell-club')).resolves.toHaveTextContent('Save override');
    await expect(body.queryByTestId('override-target-notebook/olympic-lifting')).toBeNull();
  },
};

export const SelectUserNotebookScope: Story = {
  tags: ['!dev'],
  parameters: { domainState: 'scopedPropertyOverride', layout: 'fullscreen', controls: { disable: true } },
  render: () => {
    function SelectScopeStory() {
      const [savedTarget, setSavedTarget] = useState<string | null>(null);
      return (
        <>
          <PropertyOverrideSheet
            open
            onOpenChange={() => {}}
            kind="effort"
            slug="snatch"
            label="Snatch"
            rawContent={SNATCH_DEFINITION}
            storageOverride={storage}
            onSaved={(targetNotebookId) => setSavedTarget(targetNotebookId)}
          />
          {savedTarget && <div data-testid="override-saved-target">{savedTarget}</div>}
        </>
      );
    }
    return <SelectScopeStory />;
  },
  play: async ({ canvasElement }) => {
    await storyActions.waitForHydrated(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    const barbellClub = await body.findByTestId('override-target-notebook/barbell-club');
    await expect(barbellClub).not.toHaveTextContent('Overridden');

    await storyActions.selectOverrideScope(body, 'notebook/barbell-club');

    await waitFor(async () => {
      await expect(within(canvasElement).getByTestId('override-saved-target')).toHaveTextContent(
        'notebook/barbell-club',
      );
    });
    await waitFor(async () => {
      const overrides = await listScopedPropertyOverrides(storage, { kind: 'effort', slug: 'snatch' });
      await expect(overrides).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            notebookId: 'notebook/barbell-club',
            kind: 'effort',
            slug: 'snatch',
            label: 'Power Snatch Override',
            rawContent: expect.stringContaining('# Power Snatch Override'),
          }),
        ]),
      );
    });
  },
};
