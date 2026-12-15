import { useEffect, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import { Button } from '@bitcobblers/wod-wiki-ui/primitives';
import { SaveWqlShortcutDialog } from '@app/components/organisms/wql/SaveWqlShortcutDialog';
import { ALL_SHORTCUT_ID, type WqlShortcut } from '@app/lib/routeWqlShortcuts';
import type { LayoutMode } from '@app/lib/viewSettingsStorage';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../../testing/workbench';

type ShortcutPreset = 'create-new' | 'edit-custom' | 'edit-landing' | 'edit-route-action';

interface SaveWqlShortcutWorkbenchArgs {
  open: boolean;
  preset: ShortcutPreset;
  route: '/journal' | '/notes' | '/sessions';
  initialQuery: string;
  initialLayout: LayoutMode | 'default';
}

const CUSTOM_SHORTCUT: WqlShortcut = {
  id: 'story-strength-month',
  label: 'Strength this month',
  icon: 'dumbbell',
  wql: ':note{tags:strength} last 4w',
  layout: 'cards',
};

const LANDING_SHORTCUT: WqlShortcut = {
  id: ALL_SHORTCUT_ID,
  label: 'All Journal Notes',
  icon: 'calendar',
  wql: '',
};

const ROUTE_ACTION_SHORTCUT: WqlShortcut = {
  id: 'feeds',
  label: 'Browse Feeds',
  icon: 'rss',
  wql: '',
  to: '/feeds',
};

function editingForPreset(preset: ShortcutPreset): WqlShortcut | null {
  if (preset === 'edit-custom') return CUSTOM_SHORTCUT;
  if (preset === 'edit-landing') return LANDING_SHORTCUT;
  if (preset === 'edit-route-action') return ROUTE_ACTION_SHORTCUT;
  return null;
}

function SaveWqlShortcutWorkbenchHarness({
  open: initialOpen,
  preset,
  route,
  initialQuery,
  initialLayout,
}: SaveWqlShortcutWorkbenchArgs) {
  const [open, setOpen] = useState(initialOpen);

  useEffect(() => {
    setOpen(initialOpen);
  }, [initialOpen]);

  const editing = editingForPreset(preset);

  return (
    <WorkbenchStage
      title="SaveWqlShortcutDialog"
      description="Create or edit per-route WQL navigation shortcuts with live query validation, view layout binding, and icon selection."
      maxWidth="lg"
      toolbar={
        <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
          Open Shortcut Dialog
        </Button>
      }
      footer={
        <StateBar
          items={[
            { label: 'open', value: String(open), tone: open ? 'success' : 'default' },
            { label: 'preset', value: preset, tone: 'primary' },
            { label: 'route', value: route },
            { label: 'layout', value: initialLayout },
          ]}
        />
      }
    >
      <p className="text-xs text-muted-foreground">
        Validates non-empty labels and parser-clean WQL before enabling Save. Built-in route actions lock the query field and keep only label and icon editable.
      </p>
      <SaveWqlShortcutDialog
        key={`${preset}-${route}-${initialLayout}`}
        open={open}
        onOpenChange={setOpen}
        route={route}
        editing={editing}
        initialQuery={initialQuery}
        initialLayout={initialLayout === 'default' ? undefined : initialLayout}
      />
    </WorkbenchStage>
  );
}

function SaveWqlShortcutMatrixHarness() {
  const [active, setActive] = useState<ShortcutPreset | null>(null);

  return (
    <>
      <VariantMatrix
        title="SaveWqlShortcutDialog — Authoring & Edit Modes"
        description="Compare creating a new shortcut, editing a saved query shortcut, customizing the built-in landing link, and inspecting a fixed route action."
        columns={2}
      >
        <MatrixCell label="Create New Shortcut" meta="editing={null}">
          <p className="text-xs text-muted-foreground">
            Prefills the composer&apos;s current WQL draft and prompts for a shortcut label, layout, and icon.
          </p>
          <Button size="sm" onClick={() => setActive('create-new')}>
            Open Create Mode
          </Button>
        </MatrixCell>

        <MatrixCell label="Edit Custom Shortcut" meta="editing={CUSTOM_SHORTCUT}">
          <p className="text-xs text-muted-foreground">
            Pre-populates label, WQL query, bound layout mode, and icon for updating an existing link.
          </p>
          <Button size="sm" variant="secondary" onClick={() => setActive('edit-custom')}>
            Open Edit Mode
          </Button>
        </MatrixCell>

        <MatrixCell label="Edit Landing Link" meta="id='all'">
          <p className="text-xs text-muted-foreground">
            Allows an empty WQL string to represent the route&apos;s default landing view.
          </p>
          <Button size="sm" variant="outline" onClick={() => setActive('edit-landing')}>
            Open Landing Edit
          </Button>
        </MatrixCell>

        <MatrixCell label="Fixed Route Action" meta="to='/feeds'">
          <p className="text-xs text-muted-foreground">
            Displays the fixed destination banner and hides WQL/layout fields.
          </p>
          <Button size="sm" variant="outline" onClick={() => setActive('edit-route-action')}>
            Open Route Action
          </Button>
        </MatrixCell>
      </VariantMatrix>

      {active && (
        <SaveWqlShortcutDialog
          key={active}
          open
          onOpenChange={(next) => {
            if (!next) setActive(null);
          }}
          route="/journal"
          editing={editingForPreset(active)}
          initialQuery=":note{effort:back-squat} last 8w"
          initialLayout="cards"
        />
      )}
    </>
  );
}

const meta: Meta<typeof SaveWqlShortcutDialog> = {
  title: '3. Organisms/Analytics & WQL/SaveWqlShortcutDialog',
  component: SaveWqlShortcutDialog,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
  },
};

export default meta;

export const Workbench: StoryObj<SaveWqlShortcutWorkbenchArgs> = {
  args: {
    open: true,
    preset: 'create-new',
    route: '/journal',
    initialQuery: ':note{effort:back-squat} last 8w',
    initialLayout: 'cards',
  },
  argTypes: {
    open: {
      control: 'boolean',
      description: 'Controls visibility of the shortcut modal',
    },
    preset: {
      control: 'select',
      options: ['create-new', 'edit-custom', 'edit-landing', 'edit-route-action'],
      description: 'Seeds either a new shortcut or one of the built-in/custom edit modes',
    },
    route: {
      control: 'inline-radio',
      options: ['/journal', '/notes', '/sessions'],
      description: 'Target library route whose profile supplies available layout options',
    },
    initialQuery: {
      control: 'text',
      description: 'WQL query prefilled when creating a new shortcut',
    },
    initialLayout: {
      control: 'select',
      options: ['default', 'cards', 'rows', 'calendar', 'grid'],
      description: 'Optional stream layout preselected for new shortcuts',
    },
  },
  render: (args) => <SaveWqlShortcutWorkbenchHarness {...args} />,
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => <SaveWqlShortcutMatrixHarness />,
};

export const ValidateLabelAndCancel: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => (
    <SaveWqlShortcutWorkbenchHarness
      open
      preset="create-new"
      route="/journal"
      initialQuery=":note{tags:benchmark}"
      initialLayout="cards"
    />
  ),
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const saveBtn = await body.findByTestId('shortcut-save');
    await expect(saveBtn).toBeDisabled();
    const labelInput = body.getByTestId('shortcut-label-input');
    await userEvent.type(labelInput, 'Benchmarks');
    await expect(saveBtn).toBeEnabled();
    await userEvent.click(body.getByRole('button', { name: 'Cancel' }));
  },
};
