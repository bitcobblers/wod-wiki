import { useEffect, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import { Button } from '@bitcobblers/wod-wiki-ui/primitives';
import {
  QuerySettingsDialog,
  QuerySettingsPanel,
} from '@app/components/organisms/wql/QuerySettingsDialog';
import {
  DASHBOARDS_SURFACE,
  PALETTE_SURFACE,
  queryConfigSurface,
  type QueryConfigSurface,
} from '@app/lib/queryConfigSurfaces';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../../testing/workbench';

type SurfaceOption = '/journal' | '/notes' | '/dashboards' | '/palette';

interface QuerySettingsWorkbenchArgs {
  open: boolean;
  surfaceId: SurfaceOption;
  presentation: 'dialog' | 'inline-panel';
}

function resolveSurface(surfaceId: SurfaceOption): QueryConfigSurface {
  return queryConfigSurface(surfaceId) ?? DASHBOARDS_SURFACE;
}

function QuerySettingsWorkbenchHarness({
  open: initialOpen,
  surfaceId,
  presentation,
}: QuerySettingsWorkbenchArgs) {
  const [open, setOpen] = useState(initialOpen);
  const [savedCount, setSavedCount] = useState(0);

  useEffect(() => {
    setOpen(initialOpen);
  }, [initialOpen]);

  const surface = resolveSurface(surfaceId);

  return (
    <WorkbenchStage
      title="QuerySettingsDialog & QuerySettingsPanel"
      description="Per-surface WQL landing defaults, Where-stored scope favorites, Group-By favorites, and saved shortcuts."
      maxWidth="lg"
      toolbar={
        presentation === 'dialog' ? (
          <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
            Open Settings Dialog
          </Button>
        ) : undefined
      }
      footer={
        <StateBar
          items={[
            { label: 'surface', value: surface.label, tone: 'primary' },
            { label: 'presentation', value: presentation },
            { label: 'open', value: presentation === 'dialog' ? String(open) : 'inline', tone: open || presentation === 'inline-panel' ? 'success' : 'default' },
            { label: 'saves', value: savedCount },
          ]}
        />
      }
    >
      {presentation === 'inline-panel' ? (
        <QuerySettingsPanel
          key={surface.id}
          surface={surface}
          onSaved={() => setSavedCount((c) => c + 1)}
        />
      ) : (
        <>
          <p className="text-xs text-muted-foreground">
            Configuring <code className="font-mono text-foreground">{surface.id}</code> inside the sheet modal. Switch <code className="font-mono text-foreground">presentation</code> to inspect <code className="font-mono text-foreground">QuerySettingsPanel</code> inline.
          </p>
          <QuerySettingsDialog
            key={surface.id}
            surface={surface}
            open={open}
            onOpenChange={setOpen}
          />
        </>
      )}
    </WorkbenchStage>
  );
}

const meta: Meta<typeof QuerySettingsDialog> = {
  title: '3. Organisms/Analytics & WQL/QuerySettingsDialog',
  component: QuerySettingsDialog,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
  },
};

export default meta;

export const Workbench: StoryObj<QuerySettingsWorkbenchArgs> = {
  args: {
    open: true,
    surfaceId: '/journal',
    presentation: 'dialog',
  },
  argTypes: {
    open: {
      control: 'boolean',
      description: 'Controls visibility when presentation is "dialog"',
    },
    surfaceId: {
      control: 'select',
      options: ['/journal', '/notes', '/dashboards', '/palette'],
      description: 'Target surface whose WQL defaults, favorites, and shortcuts are edited',
    },
    presentation: {
      control: 'inline-radio',
      options: ['dialog', 'inline-panel'],
      description: 'Renders either QuerySettingsDialog (sheet modal) or QuerySettingsPanel inline',
    },
  },
  render: (args) => <QuerySettingsWorkbenchHarness {...args} />,
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => {
    const journalSurface = resolveSurface('/journal');
    const notesSurface = resolveSurface('/notes');

    return (
      <VariantMatrix
        title="QuerySettingsPanel — Surface Capability Comparison"
        description="Surfaces selectively expose scope favorites, group-by favorites, and saved navigation shortcuts based on their QueryConfigSurface definition."
        columns={2}
      >
        <MatrixCell label="Journal Surface (Full Profile + Shortcuts)" meta="/journal" align="stretch">
          <QuerySettingsPanel surface={journalSurface} />
        </MatrixCell>

        <MatrixCell label="Notes Surface (Full Profile + Shortcuts)" meta="/notes" align="stretch">
          <QuerySettingsPanel surface={notesSurface} />
        </MatrixCell>

        <MatrixCell label="Dashboards Surface (Default WQL Only)" meta="/dashboards" align="stretch">
          <QuerySettingsPanel surface={DASHBOARDS_SURFACE} />
        </MatrixCell>

        <MatrixCell label="Command Palette Surface (Default + Scopes)" meta="/palette" align="stretch">
          <QuerySettingsPanel surface={PALETTE_SURFACE} />
        </MatrixCell>
      </VariantMatrix>
    );
  },
};

export const InvalidWqlValidation: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => (
    <QuerySettingsWorkbenchHarness
      open
      surfaceId="/dashboards"
      presentation="inline-panel"
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const textarea = canvas.getByTestId('query-settings-wql');
    await userEvent.clear(textarea);
    await userEvent.type(textarea, ':::invalid');
    await expect(await canvas.findByTestId('query-settings-wql-error')).toBeVisible();
    await expect(canvas.getByTestId('query-settings-save')).toBeDisabled();
  },
};
