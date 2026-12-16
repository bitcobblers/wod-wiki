import { useEffect } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { CatalogZonePanel } from '@app/nav/panels/CatalogZonePanel';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../../testing/workbench';

type CatalogPlace = 'efforts' | 'equipment' | 'tags';

interface CatalogZonePanelWorkbenchArgs {
  activePlace: CatalogPlace;
  customQuery: string;
}

const PLACE_ROUTES: Record<CatalogPlace, string> = {
  efforts: '/efforts',
  equipment: '/equipment',
  tags: '/tags',
};

function CatalogZoneWorkbenchHarness({
  activePlace,
  customQuery,
}: CatalogZonePanelWorkbenchArgs) {
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    const base = PLACE_ROUTES[activePlace];
    const trimmed = customQuery.trim();
    const nextUrl = trimmed ? `${base}?q=${encodeURIComponent(trimmed)}` : base;
    if (`${location.pathname}${location.search}` !== nextUrl) {
      void navigate(nextUrl, { replace: true });
    }
  }, [activePlace, customQuery, navigate, location.pathname, location.search]);

  return (
    <WorkbenchStage
      title="CatalogZonePanel"
      description="Consolidated L2 place switcher for Efforts, Equipment, and Tags with route-keyed saved views."
      maxWidth="sm"
      footer={
        <StateBar
          items={[
            { label: 'Place', value: activePlace, tone: 'primary' },
            { label: 'Pathname', value: location.pathname },
            { label: 'Query', value: new URLSearchParams(location.search).get('q') || 'default' },
          ]}
        />
      }
    >
      <div className="w-64 rounded-lg border border-border bg-card p-3">
        <CatalogZonePanel currentPath={location.pathname} location={location} />
      </div>
    </WorkbenchStage>
  );
}

function CatalogZoneCellPreview({ initialRoute }: { initialRoute: string }) {
  return (
    <MemoryRouter initialEntries={[initialRoute]}>
      <CatalogZoneCellInner />
    </MemoryRouter>
  );
}

function CatalogZoneCellInner() {
  const location = useLocation();
  return (
    <div className="w-full rounded-lg border border-border bg-card p-3">
      <CatalogZonePanel currentPath={location.pathname} location={location} />
    </div>
  );
}

const meta: Meta<typeof CatalogZonePanel> = {
  title: '3. Organisms/Navigation, Streams & Dialogs/CatalogZonePanel',
  component: CatalogZonePanel,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
  },
};

export default meta;

export const Workbench: StoryObj<CatalogZonePanelWorkbenchArgs> = {
  parameters: {
    domainState: 'populatedJournal',
    route: '/efforts',
  },
  args: {
    activePlace: 'efforts',
    customQuery: '',
  },
  argTypes: {
    activePlace: {
      control: 'inline-radio',
      options: ['efforts', 'equipment', 'tags'],
      description: 'Active catalog sub-zone switching both the highlighted place row and conditions panel',
    },
    customQuery: {
      control: 'text',
      description: 'Optional WQL query appended to ?q= (e.g. :effort{text:squat})',
    },
  },
  render: (args) => <CatalogZoneWorkbenchHarness {...args} />,
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="CatalogZonePanel Places"
      description="Efforts, Equipment, and Tags sub-surfaces with their route-keyed ConditionsNavPanels."
      columns={3}
    >
      <MatrixCell label="Efforts" meta="/efforts" align="stretch">
        <CatalogZoneCellPreview initialRoute="/efforts" />
      </MatrixCell>

      <MatrixCell label="Equipment" meta="/equipment" align="stretch">
        <CatalogZoneCellPreview initialRoute="/equipment" />
      </MatrixCell>

      <MatrixCell label="Tags" meta="/tags" align="stretch">
        <CatalogZoneCellPreview initialRoute="/tags" />
      </MatrixCell>
    </VariantMatrix>
  ),
};
