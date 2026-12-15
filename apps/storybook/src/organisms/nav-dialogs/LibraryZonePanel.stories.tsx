import type { Meta, StoryObj } from '@storybook/react-vite';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { LibraryZonePanel } from '@app/nav/panels/LibraryZonePanel';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../../testing/workbench';

type LibraryPlace = 'notes' | 'notebooks' | 'pages' | 'feeds';

interface LibraryZonePanelWorkbenchArgs {
  activePlace: LibraryPlace;
  customQuery: string;
}

const PLACE_ROUTES: Record<LibraryPlace, string> = {
  notes: '/notes',
  notebooks: '/notebooks',
  pages: '/pages',
  feeds: '/feeds',
};

function LibraryWorkbenchInner({ activePlace }: { activePlace: LibraryPlace }) {
  const location = useLocation();

  return (
    <WorkbenchStage
      title="LibraryZonePanel"
      description="Consolidated L2 place switcher for All Notes, Notebooks, Pages, and Feeds & Sources."
      maxWidth="sm"
      footer={
        <StateBar
          items={[
            { label: 'Selected place', value: activePlace, tone: 'primary' },
            { label: 'Pathname', value: location.pathname },
            { label: 'Query', value: new URLSearchParams(location.search).get('q') || 'default' },
          ]}
        />
      }
    >
      <div className="w-64 rounded-lg border border-border bg-card p-3">
        <LibraryZonePanel currentPath={location.pathname} location={location} />
      </div>
    </WorkbenchStage>
  );
}

function LibraryWorkbenchHarness({ activePlace, customQuery }: LibraryZonePanelWorkbenchArgs) {
  const base = PLACE_ROUTES[activePlace];
  const trimmed = customQuery.trim();
  const initialUrl = trimmed ? `${base}?q=${encodeURIComponent(trimmed)}` : base;

  return (
    <MemoryRouter key={initialUrl} initialEntries={[initialUrl]}>
      <LibraryWorkbenchInner activePlace={activePlace} />
    </MemoryRouter>
  );
}

function MatrixLibraryCell({ route }: { route: string }) {
  return (
    <MemoryRouter initialEntries={[route]}>
      <MatrixLibraryInner />
    </MemoryRouter>
  );
}

function MatrixLibraryInner() {
  const location = useLocation();
  return (
    <div className="w-full rounded-lg border border-border bg-card p-3">
      <LibraryZonePanel currentPath={location.pathname} location={location} />
    </div>
  );
}

const meta: Meta<typeof LibraryZonePanel> = {
  title: '3. Organisms/Navigation, Streams & Dialogs/LibraryZonePanel',
  component: LibraryZonePanel,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
  },
};

export default meta;

export const Workbench: StoryObj<LibraryZonePanelWorkbenchArgs> = {
  args: {
    activePlace: 'notes',
    customQuery: '',
  },
  argTypes: {
    activePlace: {
      control: 'inline-radio',
      options: ['notes', 'notebooks', 'pages', 'feeds'],
      description: 'Active Library sub-surface switching the place highlight and route-keyed ConditionsNavPanel',
    },
    customQuery: {
      control: 'text',
      description: 'Optional WQL query string (e.g. :note{!notebook:*}) appended as ?q=',
    },
  },
  render: (args) => <LibraryWorkbenchHarness {...args} />,
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="LibraryZonePanel Places"
      description="All four Library sub-zones side-by-side with active place highlighting and route-specific saved views."
      columns={2}
    >
      <MatrixCell label="All Notes" meta="/notes" align="stretch">
        <MatrixLibraryCell route="/notes" />
      </MatrixCell>

      <MatrixCell label="Notebooks" meta="/notebooks" align="stretch">
        <MatrixLibraryCell route="/notebooks" />
      </MatrixCell>

      <MatrixCell label="Pages" meta="/pages" align="stretch">
        <MatrixLibraryCell route="/pages" />
      </MatrixCell>

      <MatrixCell label="Feeds & Sources" meta="/feeds" align="stretch">
        <MatrixLibraryCell route="/feeds" />
      </MatrixCell>
    </VariantMatrix>
  ),
};
