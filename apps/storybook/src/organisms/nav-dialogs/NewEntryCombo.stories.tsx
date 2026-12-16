import { useEffect, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { MemoryRouter } from 'react-router-dom';
import { expect, userEvent, within } from 'storybook/test';
import { appNavTree } from '@app/nav/appNavTree';
import { NavProvider, useNav, type CreateWizardOptions } from '@app/nav/NavContext';
import {
  MobileNewEntryCombo,
  NewEntryCombo,
  resolveNewEntryRoute,
  routeSupportsCreation,
} from '@app/pages/shared/NewEntryCombo';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../../testing/workbench';

const ROUTE_OPTIONS = [
  '/journal',
  '/notebooks',
  '/pages',
  '/efforts',
  '/equipment',
  '/tags',
  '/playground',
  '/day/2026-10-20',
  '/notebook/guides',
] as const;

type DemoRoute = (typeof ROUTE_OPTIONS)[number];

interface NewEntryComboWorkbenchArgs {
  route: DemoRoute;
  mountMobileSlot: boolean;
}

function NewEntryComboPreview({
  route,
  mountMobileSlot,
}: NewEntryComboWorkbenchArgs) {
  const { registerCreateJournal } = useNav();
  const [lastTriggered, setLastTriggered] = useState<CreateWizardOptions | null>(null);
  const routeCtx = resolveNewEntryRoute(route);
  const supportsCreation = routeSupportsCreation(route);

  useEffect(() => {
    registerCreateJournal((opts) => {
      setLastTriggered(opts ?? { kind: 'journal' });
    });
    return () => registerCreateJournal(() => {});
  }, [registerCreateJournal]);

  return (
    <WorkbenchStage
      title="NewEntryCombo"
      description="Route-aware creation button that adapts its icon, accessible label, and clone fallback to the active pathname. MobileNewEntryCombo renders only on mobile viewports (<1024px)."
      footer={
        <StateBar
          items={[
            { label: 'route', value: route },
            { label: 'defaultKind', value: routeCtx.defaultKind, tone: 'primary' },
            { label: 'supportsCreation', value: String(supportsCreation) },
            {
              label: 'lastTriggered',
              value: lastTriggered ? (lastTriggered.kind ?? 'journal') : 'none',
              tone: lastTriggered ? 'success' : 'default',
            },
          ]}
        />
      }
    >
      <div className="flex flex-wrap items-center gap-3">
        <NewEntryCombo />
        {mountMobileSlot && (
          <div className="inline-flex items-center gap-2 rounded-md border border-dashed border-border px-2.5 py-1.5 text-xs text-muted-foreground">
            <span className="font-mono">MobileNewEntryCombo slot</span>
            <MobileNewEntryCombo />
          </div>
        )}
      </div>
    </WorkbenchStage>
  );
}

const meta: Meta<typeof NewEntryCombo> = {
  title: '3. Organisms/Navigation, Streams & Dialogs/NewEntryCombo',
  component: NewEntryCombo,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
  },
};

export default meta;

export const Workbench: StoryObj<NewEntryComboWorkbenchArgs> = {
  args: {
    route: '/journal',
    mountMobileSlot: true,
  },
  argTypes: {
    route: {
      control: 'select',
      options: [...ROUTE_OPTIONS],
      description: 'Active router pathname used by resolveNewEntryRoute()',
    },
    mountMobileSlot: {
      control: 'boolean',
      description: 'Mounts MobileNewEntryCombo alongside NewEntryCombo (renders pill below 1024px)',
    },
  },
  render: (args) => (
    <MemoryRouter key={args.route} initialEntries={[args.route]}>
      <NavProvider tree={appNavTree}>
        <NewEntryComboPreview {...args} />
      </NavProvider>
    </MemoryRouter>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const btn = canvas.getByTestId('new-entry-primary');
    await expect(btn).toBeVisible();
    await userEvent.click(btn);
    await expect(canvas.getByTestId('workbench-state-bar')).toHaveTextContent('journal');
  },
};

const MATRIX_ROUTES: ReadonlyArray<{ label: string; route: string; meta: string }> = [
  { label: 'Journal Stream', route: '/journal', meta: 'kind: journal' },
  { label: 'Notebooks Gallery', route: '/notebooks', meta: 'kind: notebook' },
  { label: 'Efforts Catalog', route: '/efforts', meta: 'kind: effort' },
  { label: 'Equipment Catalog', route: '/equipment', meta: 'kind: equipment' },
  { label: 'Tags Index', route: '/tags', meta: 'kind: tag' },
  { label: 'Read-Only System Notebook', route: '/notebook/guides', meta: 'Clone notebook' },
];

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="NewEntryCombo Route Adaptations"
      description="Each route resolves a distinct creation kind or read-only clone verb from the pathname."
      columns={3}
    >
      {MATRIX_ROUTES.map(({ label, route, meta: metaLabel }) => (
        <MatrixCell key={route} label={label} meta={metaLabel}>
          <MemoryRouter initialEntries={[route]}>
            <NavProvider tree={appNavTree}>
              <div className="flex items-center gap-2">
                <NewEntryCombo />
                <MobileNewEntryCombo />
              </div>
            </NavProvider>
          </MemoryRouter>
        </MatrixCell>
      ))}
    </VariantMatrix>
  ),
};
