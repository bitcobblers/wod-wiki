import type { Meta, StoryObj } from '@storybook/react-vite';
import { MemoryRouter, useLocation } from 'react-router-dom';
import {
  createPagesZonePanel,
  pagesVariationChildren,
} from '@app/nav/panels/PagesZonePanel';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../../testing/workbench';

const ORPHANED_NOTES_URL = `/notes?q=${encodeURIComponent(':note{!notebook:*}')}`;

type PagesRouteOption = '/pages' | '/notes' | typeof ORPHANED_NOTES_URL | '/page/mobility-guide';

interface PagesZonePanelWorkbenchArgs {
  route: PagesRouteOption;
  showVariationSummary: boolean;
}

const PagesZonePanel = createPagesZonePanel([]);
const VARIATION_CHILDREN = pagesVariationChildren([]);

function PagesZoneWorkbenchInner({
  showVariationSummary,
}: {
  showVariationSummary: boolean;
}) {
  const location = useLocation();

  return (
    <WorkbenchStage
      title="PagesZonePanel"
      description="Factory-built L2 panel switching between My Pages, All Notes, and Orphaned Notes views."
      maxWidth="md"
      footer={
        <StateBar
          items={[
            { label: 'Pathname', value: location.pathname, tone: 'primary' },
            { label: 'Search', value: location.search || 'none' },
            { label: 'Variations', value: VARIATION_CHILDREN.length },
          ]}
        />
      }
    >
      <div className="flex flex-wrap items-start gap-4">
        <div className="w-64 rounded-lg border border-border bg-card px-4 py-2">
          <PagesZonePanel currentPath={location.pathname} location={location} />
        </div>

        {showVariationSummary && (
          <div className="min-w-52 flex-1 rounded-lg border border-border bg-muted/20 p-3 space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              pagesVariationChildren()
            </h3>
            <ul className="space-y-1.5 text-xs">
              {VARIATION_CHILDREN.map((child) => (
                <li
                  key={child.id}
                  className="flex items-center justify-between gap-2 rounded-md border border-border/60 bg-card px-2.5 py-1.5"
                >
                  <span className="font-medium text-foreground">{child.label}</span>
                  <code className="font-mono text-[11px] text-muted-foreground">
                    {child.id}
                  </code>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </WorkbenchStage>
  );
}

function PagesZoneWorkbenchHarness({
  route,
  showVariationSummary,
}: PagesZonePanelWorkbenchArgs) {
  return (
    <MemoryRouter key={route} initialEntries={[route]}>
      <PagesZoneWorkbenchInner showVariationSummary={showVariationSummary} />
    </MemoryRouter>
  );
}

function MatrixPagesCell({ initialUrl }: { initialUrl: string }) {
  return (
    <MemoryRouter initialEntries={[initialUrl]}>
      <MatrixPagesInner />
    </MemoryRouter>
  );
}

function MatrixPagesInner() {
  const location = useLocation();
  return (
    <div className="w-full rounded-lg border border-border bg-card px-4 py-2">
      <PagesZonePanel currentPath={location.pathname} location={location} />
    </div>
  );
}

const meta: Meta<typeof PagesZonePanel> = {
  title: '3. Organisms/Navigation, Streams & Dialogs/PagesZonePanel',
  component: PagesZonePanel,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
  },
};

export default meta;

export const Workbench: StoryObj<PagesZonePanelWorkbenchArgs> = {
  args: {
    route: '/notes',
    showVariationSummary: true,
  },
  argTypes: {
    route: {
      control: 'select',
      options: ['/pages', '/notes', ORPHANED_NOTES_URL, '/page/mobility-guide'],
      description: 'Active route driving panel selection inside createPagesZonePanel()',
    },
    showVariationSummary: {
      control: 'boolean',
      description: 'Displays the metadata list returned by pagesVariationChildren()',
    },
  },
  render: (args) => <PagesZoneWorkbenchHarness {...args} />,
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="PagesZonePanel Route Modes"
      description="Pages landing, Notes stream with variation links, and Orphaned Notes filtered view."
      columns={3}
    >
      <MatrixCell label="My Pages" meta="/pages" align="stretch">
        <MatrixPagesCell initialUrl="/pages" />
      </MatrixCell>

      <MatrixCell label="Notes + Variations" meta="/notes" align="stretch">
        <MatrixPagesCell initialUrl="/notes" />
      </MatrixCell>

      <MatrixCell label="Orphaned Notes Filter" meta="/notes?q=:note{!notebook:*}" align="stretch">
        <MatrixPagesCell initialUrl={ORPHANED_NOTES_URL} />
      </MatrixCell>
    </VariantMatrix>
  ),
};
