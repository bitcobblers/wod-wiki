import { useEffect } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { DashboardsNavPanel } from '@app/nav/panels/DashboardsNavPanel';
import type { DashboardListItem } from '@app/hooks/useDashboards';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../../testing/workbench';

type DashboardRoute = '/dashboards' | '/dashboard/training-load' | '/dashboard/weekly-volume';
type DashboardItemSet = 'mixed' | 'saved-only' | 'prebuilt-only' | 'empty';

interface DashboardsNavPanelWorkbenchArgs {
  activeRoute: DashboardRoute;
  hideExplorerRow: boolean;
  itemSet: DashboardItemSet;
}

const SAVED_ITEMS: DashboardListItem[] = [
  { slug: 'training-load', title: 'Training Load & RPE', editable: true },
  { slug: 'olympic-cycle', title: 'Olympic Lifting Cycle', editable: true },
];

const PREBUILT_ITEMS: DashboardListItem[] = [
  { slug: 'weekly-volume', title: 'Weekly Volume Overview', editable: false },
  { slug: 'benchmark-prs', title: 'Benchmark PR Tracker', editable: false },
];

const ITEM_SETS: Record<DashboardItemSet, DashboardListItem[]> = {
  mixed: [...SAVED_ITEMS, ...PREBUILT_ITEMS],
  'saved-only': SAVED_ITEMS,
  'prebuilt-only': PREBUILT_ITEMS,
  empty: [],
};

function DashboardsWorkbenchHarness({
  activeRoute,
  hideExplorerRow,
  itemSet,
}: DashboardsNavPanelWorkbenchArgs) {
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    if (location.pathname !== activeRoute) {
      void navigate(activeRoute, { replace: true });
    }
  }, [activeRoute, navigate, location.pathname]);

  const items = ITEM_SETS[itemSet];

  return (
    <WorkbenchStage
      title="DashboardsNavPanel"
      description="L2 dashboards switcher showing Explorer, editable Saved dashboards, read-only Prebuilt boards, and + New dashboard."
      maxWidth="sm"
      footer={
        <StateBar
          items={[
            { label: 'Route', value: location.pathname, tone: 'primary' },
            { label: 'Items', value: items.length },
            { label: 'Explorer row', value: hideExplorerRow ? 'Hidden' : 'Visible' },
          ]}
        />
      }
    >
      <div className="w-64 rounded-lg border border-border bg-card p-2">
        <DashboardsNavPanel
          currentPath={location.pathname}
          location={location}
          itemsOverride={items}
          hideExplorerRow={hideExplorerRow}
        />
      </div>
    </WorkbenchStage>
  );
}

function MatrixDashboardsCell({
  route,
  items,
  hideExplorerRow = false,
}: {
  route: string;
  items: DashboardListItem[];
  hideExplorerRow?: boolean;
}) {
  return (
    <MemoryRouter initialEntries={[route]}>
      <MatrixDashboardsInner items={items} hideExplorerRow={hideExplorerRow} />
    </MemoryRouter>
  );
}

function MatrixDashboardsInner({
  items,
  hideExplorerRow,
}: {
  items: DashboardListItem[];
  hideExplorerRow: boolean;
}) {
  const location = useLocation();
  return (
    <div className="w-full rounded-lg border border-border bg-card p-2">
      <DashboardsNavPanel
        currentPath={location.pathname}
        location={location}
        itemsOverride={items}
        hideExplorerRow={hideExplorerRow}
      />
    </div>
  );
}

const meta: Meta<typeof DashboardsNavPanel> = {
  title: '3. Organisms/Navigation, Streams & Dialogs/DashboardsNavPanel',
  component: DashboardsNavPanel,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
  },
};

export default meta;

export const Workbench: StoryObj<DashboardsNavPanelWorkbenchArgs> = {
  parameters: {
    domainState: 'populatedJournal',
    route: '/dashboards',
  },
  args: {
    activeRoute: '/dashboards',
    hideExplorerRow: false,
    itemSet: 'mixed',
  },
  argTypes: {
    activeRoute: {
      control: 'select',
      options: ['/dashboards', '/dashboard/training-load', '/dashboard/weekly-volume'],
      description: 'Active dashboard route highlighting Explorer, a Saved board, or a Prebuilt board',
    },
    hideExplorerRow: {
      control: 'boolean',
      description: 'Omits the top Explorer link when embedded inside AnalyzeZonePanel',
    },
    itemSet: {
      control: 'inline-radio',
      options: ['mixed', 'saved-only', 'prebuilt-only', 'empty'],
      description: 'Deterministic dashboard list dataset passed via itemsOverride',
    },
  },
  render: (args) => <DashboardsWorkbenchHarness {...args} />,
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="DashboardsNavPanel States"
      description="Explorer active, Saved board active, embedded inside AnalyzeZonePanel, and empty catalog state."
      columns={2}
    >
      <MatrixCell label="Explorer + Mixed Catalog" meta="/dashboards" align="stretch">
        <MatrixDashboardsCell route="/dashboards" items={ITEM_SETS.mixed} />
      </MatrixCell>

      <MatrixCell label="Saved Dashboard Active" meta="/dashboard/training-load" align="stretch">
        <MatrixDashboardsCell route="/dashboard/training-load" items={ITEM_SETS.mixed} />
      </MatrixCell>

      <MatrixCell label="Embedded (No Explorer Row)" meta="hideExplorerRow=true" align="stretch">
        <MatrixDashboardsCell
          route="/dashboard/weekly-volume"
          items={ITEM_SETS.mixed}
          hideExplorerRow
        />
      </MatrixCell>

      <MatrixCell label="Empty State" meta="itemsOverride=[]" align="stretch">
        <MatrixDashboardsCell route="/dashboards" items={ITEM_SETS.empty} />
      </MatrixCell>
    </VariantMatrix>
  ),
};
