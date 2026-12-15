import { useEffect } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { AnalyzeZonePanel } from '@app/nav/panels/AnalyzeZonePanel';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../../testing/workbench';

type AnalyzeRoute = '/sessions' | '/dashboards' | '/sessions?q=%3Asession%7B%7D%20last%207d';

interface AnalyzeZonePanelWorkbenchArgs {
  route: AnalyzeRoute;
}

function AnalyzeZoneWorkbenchHarness({ route }: AnalyzeZonePanelWorkbenchArgs) {
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    const target = `${location.pathname}${location.search}`;
    if (target !== route) {
      void navigate(route, { replace: true });
    }
  }, [route, navigate, location.pathname, location.search]);

  return (
    <WorkbenchStage
      title="AnalyzeZonePanel"
      description="Consolidated L2 sidebar panel grouping Sessions, Metric Explorer, session views, and Dashboards."
      maxWidth="sm"
      footer={
        <StateBar
          items={[
            { label: 'Pathname', value: location.pathname, tone: 'primary' },
            { label: 'Search', value: location.search || 'none' },
          ]}
        />
      }
    >
      <div className="w-64 rounded-lg border border-border bg-card p-3">
        <AnalyzeZonePanel currentPath={location.pathname} location={location} />
      </div>
    </WorkbenchStage>
  );
}

function AnalyzeZoneCellPreview({ initialRoute }: { initialRoute: string }) {
  return (
    <MemoryRouter initialEntries={[initialRoute]}>
      <AnalyzeZoneCellInner />
    </MemoryRouter>
  );
}

function AnalyzeZoneCellInner() {
  const location = useLocation();
  return (
    <div className="w-full rounded-lg border border-border bg-card p-3">
      <AnalyzeZonePanel currentPath={location.pathname} location={location} />
    </div>
  );
}

const meta: Meta<typeof AnalyzeZonePanel> = {
  title: '3. Organisms/Navigation, Streams & Dialogs/AnalyzeZonePanel',
  component: AnalyzeZonePanel,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
  },
};

export default meta;

export const Workbench: StoryObj<AnalyzeZonePanelWorkbenchArgs> = {
  parameters: {
    domainState: 'populatedJournal',
    route: '/sessions',
  },
  args: {
    route: '/sessions',
  },
  argTypes: {
    route: {
      control: 'select',
      options: [
        '/sessions',
        '/dashboards',
        '/sessions?q=%3Asession%7B%7D%20last%207d',
      ],
      description: 'Active Analyze route controlling place highlight and Sessions conditions panel visibility',
    },
  },
  render: (args) => <AnalyzeZoneWorkbenchHarness {...args} />,
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="AnalyzeZonePanel Route States"
      description="Side-by-side comparison across Sessions, Filtered Sessions, and Metric Explorer routes."
      columns={3}
    >
      <MatrixCell label="Sessions Landing" meta="/sessions" align="stretch">
        <AnalyzeZoneCellPreview initialRoute="/sessions" />
      </MatrixCell>

      <MatrixCell label="Filtered Sessions" meta="/sessions?q=:session{} last 7d" align="stretch">
        <AnalyzeZoneCellPreview initialRoute="/sessions?q=%3Asession%7B%7D%20last%207d" />
      </MatrixCell>

      <MatrixCell label="Metric Explorer" meta="/dashboards" align="stretch">
        <AnalyzeZoneCellPreview initialRoute="/dashboards" />
      </MatrixCell>
    </VariantMatrix>
  ),
};
