import { useEffect, useMemo, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { NavProvider } from '@app/nav/NavContext';
import { buildAppNavTree } from '@app/nav/appNavTree';
import { EquipmentDetailPage } from '@app/pages/EquipmentDetailPage';
import { TEST_IDS } from '@/lib/testIds';
import { storyActions } from '../testing/storyActions';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
  type WorkbenchMaxWidth,
} from '../testing/workbench';

type EquipmentSlugChoice = 'kettlebell' | 'unknown-barbell' | 'new';

interface EquipmentDetailPageWorkbenchArgs {
  slug: EquipmentSlugChoice;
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

const meta: Meta<EquipmentDetailPageWorkbenchArgs> = {
  title: '5. Pages/EquipmentDetailPage',
  component: EquipmentDetailPage,
  tags: ['autodocs'],
  parameters: {
    domainState: 'populatedJournal',
    layout: 'fullscreen',
    route: '/equipment/kettlebell',
    routePath: '/equipment/:slug',
  },
};

export default meta;

export const Workbench: StoryObj<EquipmentDetailPageWorkbenchArgs> = {
  args: {
    slug: 'kettlebell',
    frameWidth: 'full',
    showStateBar: true,
  },
  argTypes: {
    slug: {
      control: 'select',
      options: ['kettlebell', 'unknown-barbell', 'new'],
      description: 'Equipment slug synced live to `/equipment/:slug` (use `new` for create mode)',
    },
    frameWidth: {
      control: 'inline-radio',
      options: ['md', 'lg', 'xl', 'full'],
      description: 'Container width of the detail stage',
    },
    showStateBar: {
      control: 'boolean',
      description: 'Show active route and mode readout in the footer',
    },
  },
  render: ({ slug, frameWidth, showStateBar }) => {
    const route = slug === 'new' ? '/equipment/new?mode=create' : `/equipment/${slug}`;
    return (
      <RouteSync to={route}>
        <div className="min-h-screen bg-background p-4">
          <WorkbenchStage
            title="EquipmentDetailPage"
            description="First-class equipment note page with PropertyLayerStrip, NoteEditor, create mode, and not-found prompt."
            maxWidth={frameWidth}
            padding="none"
            footer={
              showStateBar ? (
                <StateBar
                  items={[
                    { label: 'route', value: route, tone: 'primary' },
                    { label: 'mode', value: slug === 'new' ? 'create' : 'detail' },
                  ]}
                />
              ) : undefined
            }
          >
            <div className="min-h-[520px] bg-background">
              <EquipmentDetailPage />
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
    route: '/equipment/kettlebell',
    routePath: '/equipment/:slug',
  },
  render: () => (
    <VariantMatrix
      title="EquipmentDetailPage — Responsive Frames"
      description="Live Kettlebell equipment page hydrated via StoryDomainStateProvider."
      columns={2}
    >
      <MatrixCell label="Desktop Stage" meta="/equipment/kettlebell · fluid" align="stretch">
        <div className="max-h-[520px] overflow-auto rounded-md border border-border bg-background">
          <IsolatedNav>
            <EquipmentDetailPage />
          </IsolatedNav>
        </div>
      </MatrixCell>
      <MatrixCell label="Compact Phone" meta="375px · /equipment/kettlebell" align="stretch">
        <div className="mx-auto max-h-[520px] w-[375px] max-w-full overflow-auto rounded-md border border-border bg-background">
          <IsolatedNav>
            <EquipmentDetailPage />
          </IsolatedNav>
        </div>
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const BundledEquipmentReadOnly: StoryObj = {
  tags: ['!dev'],
  parameters: {
    controls: { disable: true },
    domainState: 'populatedJournal',
    route: '/equipment/kettlebell',
    routePath: '/equipment/:slug',
    layout: 'fullscreen',
  },
  render: () => <EquipmentDetailPage />,
  play: async ({ canvasElement }) => {
    await storyActions.waitForHydrated(canvasElement);
    const canvas = within(canvasElement);
    await expect(canvas.findByTestId(TEST_IDS.EQUIPMENT_DETAIL_ROOT)).resolves.toBeVisible();
    await expect(canvas.getByTestId(TEST_IDS.EQUIPMENT_DETAIL_LABEL)).toHaveTextContent('Kettlebell');
    await expect(canvas.getByTestId(TEST_IDS.EQUIPMENT_DETAIL_SOURCE)).toHaveTextContent('Bundled');
  },
};

export const UnresolvedEquipmentNotFound: StoryObj = {
  tags: ['!dev'],
  parameters: {
    controls: { disable: true },
    domainState: 'populatedJournal',
    route: '/equipment/unknown-barbell',
    routePath: '/equipment/:slug',
    layout: 'fullscreen',
  },
  render: () => <EquipmentDetailPage />,
  play: async ({ canvasElement }) => {
    await storyActions.waitForHydrated(canvasElement);
    const canvas = within(canvasElement);
    await expect(canvas.findByTestId(TEST_IDS.EQUIPMENT_NOT_FOUND)).resolves.toBeVisible();
    await expect(canvas.getByTestId(TEST_IDS.EQUIPMENT_NOT_FOUND_CREATE_BTN)).toBeVisible();
  },
};
