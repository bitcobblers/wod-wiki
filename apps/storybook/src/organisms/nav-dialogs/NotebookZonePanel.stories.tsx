import type { Meta, StoryObj } from '@storybook/react-vite';
import { MemoryRouter, useLocation } from 'react-router-dom';
import {
  JournalViewConditionsPanel,
  NotebookZonePanel,
} from '@app/nav/panels/NotebookZonePanel';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../../testing/workbench';

type NotebookRoute = '/journal' | '/day/2026-09-24' | '/notebooks' | '/notebook/hero-wods';
type PanelMode = 'auto-zone' | 'journal-direct';

interface NotebookZonePanelWorkbenchArgs {
  panelMode: PanelMode;
  route: NotebookRoute;
  customQuery: string;
}

function NotebookZoneWorkbenchInner({ panelMode }: { panelMode: PanelMode }) {
  const location = useLocation();
  const isJournalRoute =
    location.pathname.startsWith('/journal') ||
    location.pathname.startsWith('/day') ||
    location.pathname.startsWith('/playground');

  return (
    <WorkbenchStage
      title="NotebookZonePanel"
      description="Route-switched L2 panel selecting JournalViewConditionsPanel on /journal|/day|/playground and NotebooksConditionsPanel on /notebooks."
      maxWidth="sm"
      footer={
        <StateBar
          items={[
            { label: 'Mode', value: panelMode, tone: 'primary' },
            { label: 'Resolved view', value: panelMode === 'journal-direct' || isJournalRoute ? 'Journal' : 'Notebooks' },
            { label: 'Pathname', value: location.pathname },
          ]}
        />
      }
    >
      <div className="w-64 rounded-lg border border-border bg-card px-4 py-2">
        {panelMode === 'journal-direct' ? (
          <JournalViewConditionsPanel currentPath={location.pathname} location={location} />
        ) : (
          <NotebookZonePanel currentPath={location.pathname} location={location} />
        )}
      </div>
    </WorkbenchStage>
  );
}

function NotebookZoneWorkbenchHarness({
  panelMode,
  route,
  customQuery,
}: NotebookZonePanelWorkbenchArgs) {
  const trimmed = customQuery.trim();
  const initialUrl = trimmed ? `${route}?q=${encodeURIComponent(trimmed)}` : route;

  return (
    <MemoryRouter key={`${panelMode}-${initialUrl}`} initialEntries={[initialUrl]}>
      <NotebookZoneWorkbenchInner panelMode={panelMode} />
    </MemoryRouter>
  );
}

function MatrixNotebookCell({
  initialUrl,
  directJournal = false,
}: {
  initialUrl: string;
  directJournal?: boolean;
}) {
  return (
    <MemoryRouter initialEntries={[initialUrl]}>
      <MatrixNotebookInner directJournal={directJournal} />
    </MemoryRouter>
  );
}

function MatrixNotebookInner({ directJournal }: { directJournal: boolean }) {
  const location = useLocation();
  return (
    <div className="w-full rounded-lg border border-border bg-card px-4 py-2">
      {directJournal ? (
        <JournalViewConditionsPanel currentPath={location.pathname} location={location} />
      ) : (
        <NotebookZonePanel currentPath={location.pathname} location={location} />
      )}
    </div>
  );
}

const meta: Meta<typeof NotebookZonePanel> = {
  title: '3. Organisms/Navigation, Streams & Dialogs/NotebookZonePanel',
  component: NotebookZonePanel,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
  },
};

export default meta;

export const Workbench: StoryObj<NotebookZonePanelWorkbenchArgs> = {
  args: {
    panelMode: 'auto-zone',
    route: '/journal',
    customQuery: '',
  },
  argTypes: {
    panelMode: {
      control: 'inline-radio',
      options: ['auto-zone', 'journal-direct'],
      description: 'Renders NotebookZonePanel (auto-switching) or JournalViewConditionsPanel directly',
    },
    route: {
      control: 'select',
      options: ['/journal', '/day/2026-09-24', '/notebooks', '/notebook/hero-wods'],
      description: 'Active route selecting between Journal and Notebooks sub-panels',
    },
    customQuery: {
      control: 'text',
      description: 'Optional WQL query appended to ?q=',
    },
  },
  render: (args) => <NotebookZoneWorkbenchHarness {...args} />,
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="NotebookZonePanel & JournalViewConditionsPanel"
      description="Auto-switched Notebooks vs Journal routes alongside direct JournalViewConditionsPanel rendering."
      columns={3}
    >
      <MatrixCell label="Notebooks View" meta="/notebooks" align="stretch">
        <MatrixNotebookCell initialUrl="/notebooks" />
      </MatrixCell>

      <MatrixCell label="Journal Auto-Switch" meta="/journal" align="stretch">
        <MatrixNotebookCell initialUrl="/journal" />
      </MatrixCell>

      <MatrixCell label="JournalViewConditionsPanel" meta="/day/2026-09-24 · direct" align="stretch">
        <MatrixNotebookCell
          initialUrl={`/day/2026-09-24?q=${encodeURIComponent(':note{tags:benchmark}')}`}
          directJournal
        />
      </MatrixCell>
    </VariantMatrix>
  ),
};
