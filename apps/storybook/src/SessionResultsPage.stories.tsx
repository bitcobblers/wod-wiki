import { useEffect, useMemo, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import { reconcileNoteBlocks } from '@bitcobblers/wod-wiki-core';
import type { DomainWorldInput } from '@bitcobblers/wod-wiki-core/testing';
import { NavProvider } from '@app/nav/NavContext';
import { buildAppNavTree } from '@app/nav/appNavTree';
import { SecondaryNav } from '@app/nav/SecondaryNav';
import { SessionResultsPage } from '@app/pages/SessionResultsPage';
import { TEST_IDS } from '@/lib/testIds';
import sessionDetailFixture from './screens/data/session-detail';
import { storyActions } from './testing/storyActions';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from './testing/workbench';

const versionContinuityWorld: DomainWorldInput = {
  propertyNotes: [
    {
      kind: 'effort',
      slug: 'thruster',
      label: 'Thruster',
      aliases: ['thrusters'],
      baseAttributes: { met: 8.5, discipline: 'strength' },
    },
    {
      kind: 'effort',
      slug: 'pull-up',
      label: 'Pull-up',
      aliases: ['pull-ups', 'pullups'],
      baseAttributes: { met: 8.0, discipline: 'gymnastics' },
    },
  ],
  notes: [
    {
      id: 'note-fran-versioned',
      title: 'Fran (Updated v3)',
      sourceRevision: 3,
      rawContent:
        '# Fran (Updated v3)\n\n```time\n21-15-9\n  Thrusters 115lb\n  Chest-to-bar Pull-ups\n```\n',
      notebookIds: ['notebook/journal'],
      tags: ['benchmark'],
    },
  ],
  noteRevisions: [
    {
      noteId: 'note-fran-versioned',
      version: 1,
      title: 'Fran (v1 Rx)',
      rawContent: '# Fran (v1 Rx)\n\n```time\n21-15-9\n  Thrusters 95lb\n  Pull-ups\n```\n',
      tags: ['benchmark'],
      notebookIds: ['notebook/journal'],
      blocks: reconcileNoteBlocks('# Fran (v1 Rx)\n\n```time\n21-15-9\n  Thrusters 95lb\n  Pull-ups\n```\n', {
        sourceRevision: 1,
      }),
      savedAt: 1790236800000,
    },
  ],
  sessions: [
    {
      id: 'sess-fran-versioned-v1',
      noteId: 'note-fran-versioned',
      noteSourceRevision: 1,
      startedAt: 1790236800000,
      completedAt: 1790237010000,
      durationMs: 210_000,
      origin: 'journal',
      notebookIds: ['notebook/journal'],
      events: [
        {
          id: 'sess-fran-versioned-v1:0',
          outputType: 'segment',
          timestamp: 1790236900000,
          text: '21 Thrusters 95lb',
          effortSlug: 'thruster',
          metrics: [
            { type: 'rep', value: 21, origin: 'parser' },
            { type: 'resistance', value: 95, unit: 'lb', origin: 'parser' },
          ],
        },
        {
          id: 'sess-fran-versioned-v1:1',
          outputType: 'completion',
          timestamp: 1790237010000,
          text: 'Completed Fran',
          metrics: [{ type: 'elapsed', value: 210_000, unit: 'ms', origin: 'runtime' }],
        },
      ],
    },
  ],
};

function IsolatedNav({ children }: { children: ReactNode }) {
  const tree = useMemo(() => buildAppNavTree(() => {}, []), []);
  return <NavProvider tree={tree}>{children}</NavProvider>;
}

function RouteSync({ to, children }: { to: string; children: ReactNode }) {
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    const current = `${location.pathname}${location.search}`;
    if (current !== to) {
      void navigate(to, { replace: true });
    }
  }, [location.pathname, location.search, navigate, to]);

  return <>{children}</>;
}

function ResultsShell({
  showSecondaryNav = true,
}: {
  showSecondaryNav?: boolean;
}) {
  return (
    <div className="flex min-h-[600px] w-full bg-background">
      <div className="min-w-0 flex-1">
        <SessionResultsPage />
      </div>
      {showSecondaryNav && (
        <aside className="w-60 shrink-0 border-l border-border/50 bg-background/72">
          <SecondaryNav />
        </aside>
      )}
    </div>
  );
}

interface SessionResultsWorkbenchArgs {
  sessionId: string;
  showSecondaryNav: boolean;
  showStateBar: boolean;
}

const meta: Meta<SessionResultsWorkbenchArgs> = {
  title: '5. Pages/Session Results',
  component: SessionResultsPage,
  tags: ['autodocs'],
  parameters: {
    layout: 'fullscreen',
    domainState: 'populatedJournal',
    route: `/results/${sessionDetailFixture.session.id}`,
    routePath: '/results/:sessionId',
  },
};
export default meta;

export const Workbench: StoryObj<SessionResultsWorkbenchArgs> = {
  args: {
    sessionId: sessionDetailFixture.session.id,
    showSecondaryNav: true,
    showStateBar: true,
  },
  argTypes: {
    sessionId: {
      control: 'select',
      options: [sessionDetailFixture.session.id, 'missing-session-story'],
      description: 'Session ID routed to `/results/:sessionId`',
    },
    showSecondaryNav: {
      control: 'boolean',
      description: 'Toggle the right-hand SecondaryNav L3 rail',
    },
    showStateBar: {
      control: 'boolean',
      description: 'Show the route readout bar in the stage footer',
    },
  },
  render: ({ sessionId, showSecondaryNav, showStateBar }) => {
    const route = `/results/${sessionId}`;
    return (
      <RouteSync to={route}>
        <div className="min-h-screen bg-background p-4">
          <WorkbenchStage
            title="Session Results Page"
            description="Inspect KPI strips, movement rollups, source drawer, and missing-session recovery."
            maxWidth="full"
            padding="none"
            footer={
              showStateBar ? (
                <StateBar
                  items={[
                    { label: 'route', value: route, tone: 'primary' },
                    { label: 'secondaryNav', value: showSecondaryNav ? 'visible' : 'hidden' },
                  ]}
                />
              ) : undefined
            }
          >
            <ResultsShell showSecondaryNav={showSecondaryNav} />
          </WorkbenchStage>
        </div>
      </RouteSync>
    );
  },
};

export const Matrix: StoryObj = {
  parameters: {
    controls: { disable: true },
    layout: 'padded',
    domainState: 'populatedJournal',
    route: `/results/${sessionDetailFixture.session.id}`,
    routePath: '/results/:sessionId',
  },
  render: () => (
    <VariantMatrix
      title="Session Results — Shell Modes"
      description="Compare desktop 2-column layout with the SecondaryNav rail against a compact rail-free frame."
      columns={2}
    >
      <MatrixCell label="With SecondaryNav Rail" meta="Desktop · L3 rail mounted" align="stretch">
        <div className="max-h-[540px] overflow-auto rounded-md border border-border">
          <IsolatedNav>
            <ResultsShell showSecondaryNav={true} />
          </IsolatedNav>
        </div>
      </MatrixCell>
      <MatrixCell label="Compact Focus Layout" meta="No L3 rail" align="stretch">
        <div className="max-h-[540px] overflow-auto rounded-md border border-border">
          <IsolatedNav>
            <ResultsShell showSecondaryNav={false} />
          </IsolatedNav>
        </div>
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const PopulatedMurphResults: StoryObj = {
  tags: ['!dev'],
  parameters: {
    controls: { disable: true },
    domainState: 'populatedJournal',
    route: `/results/${sessionDetailFixture.session.id}`,
    routePath: '/results/:sessionId',
    layout: 'fullscreen',
  },
  render: () => <ResultsShell showSecondaryNav />,
  play: async ({ canvasElement }) => {
    await storyActions.waitForHydrated(canvasElement);
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);

    const kpiStrip = await canvas.findByTestId(TEST_IDS.RESULTS_SESSION_KPI_STRIP);
    await expect(kpiStrip).toBeVisible();
    await expect(canvas.getByTestId(TEST_IDS.PROPERTY_TABLE)).toBeVisible();

    await userEvent.click(canvas.getByTestId('results-tab-movement'));
    await expect(canvas.getByTestId('results-tab-panel-movement')).toBeVisible();

    const sourceBtn = await canvas.findByTestId(TEST_IDS.RESULTS_SOURCE_DRAWER_BTN);
    await userEvent.click(sourceBtn);
    await expect(body.findByTestId(TEST_IDS.RESULTS_SOURCE_DRAWER)).resolves.toBeVisible();
  },
};

export const MissingSessionRecovery: StoryObj = {
  tags: ['!dev'],
  parameters: {
    controls: { disable: true },
    domainState: 'populatedJournal',
    route: '/results/missing-session-story',
    routePath: '/results/:sessionId',
    layout: 'fullscreen',
  },
  render: () => <ResultsShell showSecondaryNav />,
  play: async ({ canvasElement }) => {
    await storyActions.waitForHydrated(canvasElement);
    const canvas = within(canvasElement);
    const recovery = await canvas.findByTestId(TEST_IDS.RESULTS_EMPTY_RECOVERY);
    await expect(recovery).toBeVisible();
    await expect(recovery).toHaveTextContent('missing-session-story');
  },
};

export const ChangedSinceRunOnSessionResults: StoryObj = {
  tags: ['!dev'],
  parameters: {
    controls: { disable: true },
    domainState: versionContinuityWorld,
    route: '/results/sess-fran-versioned-v1',
    routePath: '/results/:sessionId',
    layout: 'fullscreen',
  },
  render: () => <ResultsShell showSecondaryNav />,
  play: async ({ canvasElement }) => {
    await storyActions.waitForHydrated(canvasElement);
    const canvas = within(canvasElement);

    const pill = await canvas.findByTestId(TEST_IDS.CHANGED_SINCE_RUN_PILL);
    await expect(pill).toHaveTextContent('Changed since run');
    await expect(canvas.getByText('Recorded run used v1; note is now v3.')).toBeVisible();
    await expect(canvas.queryByTestId(TEST_IDS.CHANGED_SINCE_RUN_SNAPSHOT_PANEL)).toBeNull();

    const inspectBtn = canvas.getByTestId(TEST_IDS.CHANGED_SINCE_RUN_INSPECT_BTN);
    await userEvent.click(inspectBtn);

    const panel = await canvas.findByTestId(TEST_IDS.CHANGED_SINCE_RUN_SNAPSHOT_PANEL);
    await expect(panel).toBeVisible();
    await expect(panel).toHaveTextContent('Pinned Snapshot v1: Fran (v1 Rx)');
    await expect(panel).toHaveTextContent('Thrusters 95lb');
  },
};
