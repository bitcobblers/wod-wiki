/**
 * 5. Pages / Effort Detail
 *
 * Mounts the real `EffortDetailPage` (`/effort/:slug`) over isolated in-memory
 * domain states (`parameters.domainState`) with live route Controls and
 * deterministic behavioral regression tests:
 * 1. `BundledEffortReadOnly` — bundled catalog entry rendered read-only with a
 *    `Bundled` source badge.
 * 2. `ScopedPropertyOverrideEffort` — effort whose slug has scoped property
 *    overrides present in storage.
 * 3. `UnresolvedEffortAliasPrompt` — unknown slug falls back to the not-found
 *    prompt offering Create / Link-as-alias.
 */
import { useEffect, useMemo, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { NavProvider } from '@app/nav/NavContext';
import { buildAppNavTree } from '@app/nav/appNavTree';
import { EffortDetailPage } from '@app/pages/EffortDetailPage';
import { TEST_IDS } from '@/lib/testIds';
import { storyActions } from './testing/storyActions';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
  type WorkbenchMaxWidth,
} from './testing/workbench';

type EffortSlugChoice =
  | 'kettlebell-swing'
  | 'back-squat'
  | 'snatch'
  | 'unknown-kb-movement';

interface EffortDetailWorkbenchArgs {
  slug: EffortSlugChoice;
  frameWidth: WorkbenchMaxWidth;
  showStateBar: boolean;
}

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

const meta: Meta<EffortDetailWorkbenchArgs> = {
  title: '5. Pages/Effort Detail',
  component: EffortDetailPage,
  tags: ['autodocs'],
  parameters: {
    layout: 'fullscreen',
    domainState: 'populatedJournal',
    route: '/effort/kettlebell-swing',
    routePath: '/effort/:slug',
  },
};

export default meta;

export const Workbench: StoryObj<EffortDetailWorkbenchArgs> = {
  args: {
    slug: 'kettlebell-swing',
    frameWidth: 'full',
    showStateBar: true,
  },
  argTypes: {
    slug: {
      control: 'select',
      options: ['kettlebell-swing', 'back-squat', 'snatch', 'unknown-kb-movement'],
      description: 'Route slug synced live into `/effort/:slug`',
    },
    frameWidth: {
      control: 'inline-radio',
      options: ['md', 'lg', 'xl', 'full'],
      description: 'Container width of the page stage',
    },
    showStateBar: {
      control: 'boolean',
      description: 'Show the route and resolution readout bar below the page',
    },
  },
  render: ({ slug, frameWidth, showStateBar }) => {
    const route = `/effort/${slug}`;
    return (
      <RouteSync to={route}>
        <div className="min-h-screen bg-background p-4">
          <WorkbenchStage
            title="Effort Detail Page"
            description="Flip the toolbar Domain State preset (Journal, Override, Empty) or route slug control to inspect live resolution."
            maxWidth={frameWidth}
            padding="none"
            footer={
              showStateBar ? (
                <StateBar
                  items={[
                    { label: 'route', value: route, tone: 'primary' },
                    { label: 'slug', value: slug },
                    { label: 'width', value: frameWidth },
                  ]}
                />
              ) : undefined
            }
          >
            <div className="min-h-[540px] bg-background">
              <EffortDetailPage />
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
    domainState: 'populatedJournal',
    route: '/effort/kettlebell-swing',
    routePath: '/effort/:slug',
  },
  render: () => (
    <VariantMatrix
      title="Effort Detail — Responsive Frame Comparison"
      description="Live EffortDetailPage hydrated from StoryDomainStateProvider at desktop and compact phone container widths."
      columns={2}
    >
      <MatrixCell label="Desktop Width" meta="/effort/kettlebell-swing · fluid" align="stretch">
        <div className="max-h-[560px] overflow-auto rounded-md border border-border bg-background">
          <IsolatedNav>
            <EffortDetailPage />
          </IsolatedNav>
        </div>
      </MatrixCell>
      <MatrixCell label="Compact Phone Container" meta="375px · /effort/kettlebell-swing" align="stretch">
        <div className="mx-auto max-h-[560px] w-[375px] max-w-full overflow-auto rounded-md border border-border bg-background">
          <IsolatedNav>
            <EffortDetailPage />
          </IsolatedNav>
        </div>
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const BundledEffortReadOnly: StoryObj = {
  tags: ['!dev'],
  parameters: {
    controls: { disable: true },
    domainState: 'populatedJournal',
    route: '/effort/kettlebell-swing',
    routePath: '/effort/:slug',
    layout: 'fullscreen',
  },
  play: async ({ canvasElement }) => {
    await storyActions.waitForHydrated(canvasElement);
    const canvas = within(canvasElement);
    await expect(canvas.findByTestId(TEST_IDS.EFFORT_DETAIL_ROOT)).resolves.toBeVisible();
    await expect(canvas.getByTestId(TEST_IDS.EFFORT_DETAIL_LABEL)).toHaveTextContent('Kettlebell Swing');
    await expect(canvas.getByTestId(TEST_IDS.EFFORT_DETAIL_SOURCE)).toHaveTextContent('Bundled');
  },
};

export const ScopedPropertyOverrideEffort: StoryObj = {
  tags: ['!dev'],
  parameters: {
    controls: { disable: true },
    domainState: 'scopedPropertyOverride',
    route: '/effort/snatch',
    routePath: '/effort/:slug',
    layout: 'fullscreen',
  },
  play: async ({ canvasElement }) => {
    await storyActions.waitForHydrated(canvasElement);
    const canvas = within(canvasElement);
    await expect(canvas.findByTestId(TEST_IDS.EFFORT_DETAIL_ROOT)).resolves.toBeVisible();
    await expect(canvas.getByTestId(TEST_IDS.EFFORT_DETAIL_LABEL)).toHaveTextContent('Snatch');
  },
};

export const UnresolvedEffortAliasPrompt: StoryObj = {
  tags: ['!dev'],
  parameters: {
    controls: { disable: true },
    domainState: 'populatedJournal',
    route: '/effort/unknown-kb-movement',
    routePath: '/effort/:slug',
    layout: 'fullscreen',
  },
  play: async ({ canvasElement }) => {
    await storyActions.waitForHydrated(canvasElement);
    const canvas = within(canvasElement);
    await expect(canvas.findByTestId(TEST_IDS.EFFORT_NOT_FOUND)).resolves.toBeVisible();
    await expect(canvas.getByTestId(TEST_IDS.EFFORT_NOT_FOUND_CREATE_BTN)).toBeVisible();
    await expect(canvas.getByTestId(TEST_IDS.EFFORT_NOT_FOUND_ALIAS_BTN)).toBeVisible();
  },
};
