import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { MemoryRouter } from 'react-router-dom';
import { Download, Pencil, Play, Share2 } from 'lucide-react';
import { Button } from '@bitcobblers/wod-wiki-ui/primitives';
import {
  NavbarActions,
  ResponsiveActions,
  ResponsiveActionsDockPort,
  ResponsiveActionsHeaderControls,
  ResponsiveActionsProvider,
} from '@app/nav/ResponsiveActions';
import { NavProvider } from '@app/nav/NavContext';
import { appNavTree } from '@app/nav/appNavTree';
import type { MenuSpec } from '@app/nav/menuModel';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../../testing/workbench';

interface ResponsiveActionsWorkbenchArgs {
  label: string;
  useProvider: boolean;
  renderDockPort: boolean;
  showSearch: boolean;
  showNavbarAction: boolean;
  showPrimaryAction: boolean;
}

const SAMPLE_SECONDARY_SPEC: MenuSpec = [
  {
    kind: 'section',
    id: 'outline',
    label: 'On this page',
    entries: [
      { kind: 'link', id: 'warmup', label: 'Warmup', sectionId: 'sec-warmup' },
      { kind: 'link', id: 'metcon', label: '21-15-9 Fran', sectionId: 'sec-metcon' },
    ],
  },
];

function ResponsiveActionsHarness({
  label,
  useProvider,
  renderDockPort,
  showSearch,
  showNavbarAction,
  showPrimaryAction,
}: ResponsiveActionsWorkbenchArgs) {
  const [lastAction, setLastAction] = useState('None');
  const [actionCount, setActionCount] = useState(0);

  const record = (name: string) => {
    setLastAction(name);
    setActionCount((n) => n + 1);
  };

  const navbarNode = showNavbarAction ? (
    <Button type="button" size="sm" variant="outline" onClick={() => record('Edit note')}>
      <Pencil className="size-3.5" aria-hidden="true" />
      Edit
    </Button>
  ) : undefined;

  const primaryNode = showPrimaryAction ? (
    <Button type="button" size="sm" onClick={() => record('Run workout')}>
      <Play className="size-3.5" aria-hidden="true" />
      Run
    </Button>
  ) : undefined;

  const pageBody = (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2">
        <span className="text-xs font-semibold text-foreground">Simulated App Header</span>
        <div className="flex items-center gap-1.5">
          <NavbarActions />
          <ResponsiveActionsHeaderControls />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-background p-3">
        <div>
          <p className="text-sm font-semibold text-foreground">Friday Benchmark</p>
          <p className="text-xs text-muted-foreground">
            Desktop renders actions inline; below 1024px they move into the header + bottom sheet.
          </p>
        </div>

        <ResponsiveActions navbar={navbarNode} primary={primaryNode} label={label}>
          <Button type="button" size="sm" variant="ghost" onClick={() => record('Export Markdown')}>
            <Download className="size-3.5" aria-hidden="true" />
            Export
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => record('Share link')}>
            <Share2 className="size-3.5" aria-hidden="true" />
            Share
          </Button>
        </ResponsiveActions>
      </div>

      {useProvider && (
        <ResponsiveActions fallback label="Global options">
          <Button type="button" size="sm" variant="outline" onClick={() => record('Fallback help')}>
            Keyboard shortcuts
          </Button>
        </ResponsiveActions>
      )}

      {useProvider && renderDockPort && <ResponsiveActionsDockPort />}
    </div>
  );

  return (
    <MemoryRouter initialEntries={['/note/demo']}>
      <NavProvider tree={appNavTree}>
        <WorkbenchStage
          title="ResponsiveActions"
          description="Unified desktop inline / mobile header + bottom-sheet page action registry."
          maxWidth="lg"
          footer={
            <StateBar
              items={[
                { label: 'Mode', value: useProvider ? (renderDockPort ? 'Provider + DockPort' : 'Provider (built-in dock)') : 'Standalone inline', tone: 'primary' },
                { label: 'Last action', value: lastAction },
                { label: 'Invocations', value: actionCount },
              ]}
            />
          }
        >
          {useProvider ? (
            <ResponsiveActionsProvider
              renderDock={!renderDockPort}
              onSearch={showSearch ? () => record('Search palette') : undefined}
              secondarySpec={SAMPLE_SECONDARY_SPEC}
            >
              {pageBody}
            </ResponsiveActionsProvider>
          ) : (
            pageBody
          )}
        </WorkbenchStage>
      </NavProvider>
    </MemoryRouter>
  );
}

const meta: Meta<typeof ResponsiveActions> = {
  title: '3. Organisms/Navigation, Streams & Dialogs/ResponsiveActions',
  component: ResponsiveActions,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
  },
};

export default meta;

export const Workbench: StoryObj<ResponsiveActionsWorkbenchArgs> = {
  args: {
    label: 'Workout options',
    useProvider: true,
    renderDockPort: true,
    showSearch: true,
    showNavbarAction: true,
    showPrimaryAction: true,
  },
  argTypes: {
    label: {
      control: 'text',
      description: 'Accessible title for the mobile overflow bottom sheet',
    },
    useProvider: {
      control: 'boolean',
      description: 'Wraps in ResponsiveActionsProvider (false demonstrates standalone inline fallback)',
    },
    renderDockPort: {
      control: 'boolean',
      description: 'Mounts the mobile bottom sheet via explicit ResponsiveActionsDockPort',
    },
    showSearch: {
      control: 'boolean',
      description: 'Provides onSearch handler to ResponsiveActionsHeaderControls',
    },
    showNavbarAction: {
      control: 'boolean',
      description: 'Pins the Edit button to the navbar slot',
    },
    showPrimaryAction: {
      control: 'boolean',
      description: 'Includes the primary Run button',
    },
  },
  render: (args) => <ResponsiveActionsHarness {...args} />,
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="ResponsiveActions Compositions"
      description="Standalone inline mode, provider with header controls, and explicit DockPort + fallback actions."
      columns={3}
    >
      <MatrixCell label="Standalone (No Provider)" meta="Always inline" align="stretch">
        <ResponsiveActions
          navbar={<Button type="button" size="sm" variant="outline">Edit</Button>}
          primary={<Button type="button" size="sm">Run</Button>}
          label="Note actions"
        >
          <Button type="button" size="sm" variant="ghost">Export</Button>
        </ResponsiveActions>
      </MatrixCell>

      <MatrixCell label="Provider + Header Controls" meta="renderDock=true" align="stretch">
        <MemoryRouter initialEntries={['/note/demo']}>
          <NavProvider tree={appNavTree}>
            <ResponsiveActionsProvider onSearch={() => {}}>
              <div className="flex items-center justify-between gap-2 rounded-md border border-border bg-muted/30 px-2.5 py-1.5">
                <span className="text-xs text-muted-foreground">Header</span>
                <div className="flex items-center gap-1">
                  <NavbarActions />
                  <ResponsiveActionsHeaderControls />
                </div>
              </div>
              <ResponsiveActions
                navbar={<Button type="button" size="sm" variant="outline">Edit</Button>}
                primary={<Button type="button" size="sm">Start</Button>}
                label="Session options"
              >
                <Button type="button" size="sm" variant="ghost">Clone</Button>
              </ResponsiveActions>
            </ResponsiveActionsProvider>
          </NavProvider>
        </MemoryRouter>
      </MatrixCell>

      <MatrixCell label="Explicit DockPort + Fallback" meta="renderDock=false" align="stretch">
        <MemoryRouter initialEntries={['/note/demo']}>
          <NavProvider tree={appNavTree}>
            <ResponsiveActionsProvider
              renderDock={false}
              onSearch={() => {}}
              secondarySpec={SAMPLE_SECONDARY_SPEC}
            >
              <div className="flex items-center justify-between gap-2 rounded-md border border-border bg-muted/30 px-2.5 py-1.5">
                <span className="text-xs text-muted-foreground">Header</span>
                <ResponsiveActionsHeaderControls />
              </div>
              <ResponsiveActions fallback label="Global options">
                <Button type="button" size="sm" variant="outline">Quick Help</Button>
              </ResponsiveActions>
              <ResponsiveActions primary={<Button type="button" size="sm">Save</Button>} label="Editor options">
                <Button type="button" size="sm" variant="ghost">Duplicate</Button>
              </ResponsiveActions>
              <ResponsiveActionsDockPort />
            </ResponsiveActionsProvider>
          </NavProvider>
        </MemoryRouter>
      </MatrixCell>
    </VariantMatrix>
  ),
};
