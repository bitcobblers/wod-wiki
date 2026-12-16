import { useEffect, useMemo, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import type { DomainWorldInput } from '@bitcobblers/wod-wiki-core/testing';
import { NavProvider } from '@app/nav/NavContext';
import { buildAppNavTree } from '@app/nav/appNavTree';
import { DashboardViewPage } from '@app/views/dashboards/DashboardViewPage';
import { DOMAIN_STATE_PRESETS } from '../testing/domainStates';
import { storyActions } from '../testing/storyActions';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
  type WorkbenchMaxWidth,
} from '../testing/workbench';

const VAULT_DASHBOARD_RAW = `---
dashboard: true
slug: training-overview
title: Training Overview
---

# Training Overview

## Weekly Conditioning

\`\`\`query
sum:reps{} by {effort}
\`\`\`

## Session Activity

\`\`\`query
count:sessions{}
\`\`\`
`;

const PREBUILT_DASHBOARD_RAW = `---
dashboard: true
slug: benchmark-summary
title: Benchmark Summary
---

# Benchmark Summary

\`\`\`query
count:sessions{}
\`\`\`
`;

const dashboardWorld: DomainWorldInput = {
  ...DOMAIN_STATE_PRESETS.populatedJournal,
  notes: [
    ...(DOMAIN_STATE_PRESETS.populatedJournal.notes ?? []),
    {
      id: 'dash-training-overview',
      type: 'dashboard',
      title: 'Training Overview',
      rawContent: VAULT_DASHBOARD_RAW,
      createdAt: 1790236800000,
      tags: ['dashboard'],
    },
    {
      id: 'dash-prebuilt-summary',
      type: 'dashboard',
      title: 'Benchmark Summary',
      rawContent: PREBUILT_DASHBOARD_RAW,
      createdAt: 1790236800000,
      seedOrigin: 'seed',
      sourcePath: 'markdown/dashboards/benchmark-summary.md',
      tags: ['dashboard'],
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

type DashboardSlugChoice = 'training-overview' | 'benchmark-summary' | 'missing-dashboard';

interface DashboardViewPageWorkbenchArgs {
  slug: DashboardSlugChoice;
  frameWidth: WorkbenchMaxWidth;
  showStateBar: boolean;
}

const meta: Meta<DashboardViewPageWorkbenchArgs> = {
  title: '5. Pages/DashboardViewPage',
  component: DashboardViewPage,
  tags: ['autodocs'],
  parameters: {
    domainState: dashboardWorld,
    layout: 'fullscreen',
    route: '/dashboard/training-overview',
    routePath: '/dashboard/:slug',
  },
};

export default meta;

export const Workbench: StoryObj<DashboardViewPageWorkbenchArgs> = {
  args: {
    slug: 'training-overview',
    frameWidth: 'full',
    showStateBar: true,
  },
  argTypes: {
    slug: {
      control: 'select',
      options: ['training-overview', 'benchmark-summary', 'missing-dashboard'],
      description: 'Dashboard slug routed to `/dashboard/:slug` (editable vault, prebuilt read-only, or not-found)',
    },
    frameWidth: {
      control: 'inline-radio',
      options: ['md', 'lg', 'xl', 'full'],
      description: 'Container width of the dashboard page stage',
    },
    showStateBar: {
      control: 'boolean',
      description: 'Show active dashboard slug and mode in footer StateBar',
    },
  },
  render: ({ slug, frameWidth, showStateBar }) => {
    const route = `/dashboard/${slug}`;
    return (
      <RouteSync to={route}>
        <div className="min-h-screen bg-background p-4">
          <WorkbenchStage
            title="DashboardViewPage"
            description="Dashboard view route (/dashboard/:slug) supporting editable vault dashboards, prebuilt clone banners, and not-found recovery."
            maxWidth={frameWidth}
            padding="none"
            footer={
              showStateBar ? (
                <StateBar
                  items={[
                    { label: 'slug', value: slug, tone: 'primary' },
                    {
                      label: 'source',
                      value:
                        slug === 'training-overview'
                          ? 'vault (editable)'
                          : slug === 'benchmark-summary'
                            ? 'prebuilt (read-only)'
                            : 'not-found',
                    },
                  ]}
                />
              ) : undefined
            }
          >
            <div className="min-h-[540px] bg-background">
              <DashboardViewPage />
            </div>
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
    domainState: dashboardWorld,
    route: '/dashboard/training-overview',
    routePath: '/dashboard/:slug',
  },
  render: () => (
    <VariantMatrix
      title="DashboardViewPage — Desktop vs Compact"
      description="Hydrated Training Overview dashboard across desktop and 375px phone widths."
      columns={2}
    >
      <MatrixCell label="Desktop Stage" meta="/dashboard/training-overview · fluid" align="stretch">
        <div className="max-h-[540px] overflow-auto rounded-md border border-border bg-background">
          <IsolatedNav>
            <DashboardViewPage />
          </IsolatedNav>
        </div>
      </MatrixCell>
      <MatrixCell label="Compact Phone" meta="375px · /dashboard/training-overview" align="stretch">
        <div className="mx-auto max-h-[540px] w-[375px] max-w-full overflow-auto rounded-md border border-border bg-background">
          <IsolatedNav>
            <DashboardViewPage />
          </IsolatedNav>
        </div>
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const RendersVaultDashboard: StoryObj = {
  tags: ['!dev'],
  parameters: {
    controls: { disable: true },
    domainState: dashboardWorld,
    layout: 'fullscreen',
    route: '/dashboard/training-overview',
    routePath: '/dashboard/:slug',
  },
  render: () => <DashboardViewPage />,
  play: async ({ canvasElement }) => {
    await storyActions.waitForHydrated(canvasElement);
    const canvas = within(canvasElement);
    const matches = await canvas.findAllByText('Training Overview');
    await expect(matches[0]).toBeVisible();
  },
};

export const RendersNotFoundDashboardRecovery: StoryObj = {
  tags: ['!dev'],
  parameters: {
    controls: { disable: true },
    domainState: dashboardWorld,
    layout: 'fullscreen',
    route: '/dashboard/missing-dashboard',
    routePath: '/dashboard/:slug',
  },
  render: () => <DashboardViewPage />,
  play: async ({ canvasElement }) => {
    await storyActions.waitForHydrated(canvasElement);
    const canvas = within(canvasElement);
    await expect(canvas.findByTestId('dashboard-not-found')).resolves.toBeVisible();
  },
};
