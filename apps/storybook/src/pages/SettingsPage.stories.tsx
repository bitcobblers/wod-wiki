import { useEffect, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { SettingsPage } from '@app/pages/SettingsPage';
import { storyActions } from '../testing/storyActions';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
  type WorkbenchMaxWidth,
} from '../testing/workbench';

type SettingsSectionChoice =
  | 'appearance'
  | 'profile'
  | 'storage'
  | 'queries'
  | 'tags'
  | 'sound-profiles'
  | 'calcs'
  | 'system';

interface SettingsPageWorkbenchArgs {
  section: SettingsSectionChoice;
  frameWidth: WorkbenchMaxWidth;
  showStateBar: boolean;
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

const meta: Meta<SettingsPageWorkbenchArgs> = {
  title: '5. Pages/SettingsPage',
  component: SettingsPage,
  tags: ['autodocs'],
  parameters: {
    domainState: 'populatedJournal',
    layout: 'fullscreen',
    route: '/settings/appearance',
    routePath: '/settings/*',
  },
};

export default meta;

export const Workbench: StoryObj<SettingsPageWorkbenchArgs> = {
  args: {
    section: 'appearance',
    frameWidth: 'full',
    showStateBar: true,
  },
  argTypes: {
    section: {
      control: 'select',
      options: [
        'appearance',
        'profile',
        'storage',
        'queries',
        'tags',
        'sound-profiles',
        'calcs',
        'system',
      ],
      description: 'Active settings route synced live to `/settings/<section>`',
    },
    frameWidth: {
      control: 'inline-radio',
      options: ['md', 'lg', 'xl', 'full'],
      description: 'Container width of the settings stage',
    },
    showStateBar: {
      control: 'boolean',
      description: 'Show active settings section and route in footer StateBar',
    },
  },
  render: ({ section, frameWidth, showStateBar }) => {
    const route = `/settings/${section}`;
    return (
      <RouteSync to={route}>
        <div className="min-h-screen bg-background p-4">
          <WorkbenchStage
            title="SettingsPage"
            description="Multi-section settings surface routing across appearance, profile, storage, queries, sound profiles, calcs, and system."
            maxWidth={frameWidth}
            padding="none"
            footer={
              showStateBar ? (
                <StateBar
                  items={[
                    { label: 'section', value: section, tone: 'primary' },
                    { label: 'route', value: route },
                  ]}
                />
              ) : undefined
            }
          >
            <div className="min-h-[560px] bg-background">
              <SettingsPage />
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
    route: '/settings/appearance',
    routePath: '/settings/*',
  },
  render: () => (
    <VariantMatrix
      title="SettingsPage — Desktop vs Compact"
      description="Appearance settings layout across fluid desktop and 375px phone widths."
      columns={2}
    >
      <MatrixCell label="Desktop Stage" meta="/settings/appearance · fluid" align="stretch">
        <div className="max-h-[520px] overflow-auto rounded-md border border-border bg-background">
          <SettingsPage />
        </div>
      </MatrixCell>
      <MatrixCell label="Compact Phone" meta="375px · /settings/appearance" align="stretch">
        <div className="mx-auto max-h-[520px] w-[375px] max-w-full overflow-auto rounded-md border border-border bg-background">
          <SettingsPage />
        </div>
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const RendersAppearanceSection: StoryObj = {
  tags: ['!dev'],
  parameters: {
    controls: { disable: true },
    domainState: 'populatedJournal',
    layout: 'fullscreen',
    route: '/settings/appearance',
    routePath: '/settings/*',
  },
  render: () => <SettingsPage />,
  play: async ({ canvasElement }) => {
    await storyActions.waitForHydrated(canvasElement);
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('heading', { name: 'Interface Theme' })).toBeVisible();
    await expect(canvas.getByTestId('theme-option-light')).toBeVisible();
    await expect(canvas.getByTestId('theme-option-dark')).toBeVisible();
  },
};

export const RendersSystemSection: StoryObj = {
  tags: ['!dev'],
  parameters: {
    controls: { disable: true },
    domainState: 'populatedJournal',
    layout: 'fullscreen',
    route: '/settings/system',
    routePath: '/settings/*',
  },
  render: () => <SettingsPage />,
  play: async ({ canvasElement }) => {
    await storyActions.waitForHydrated(canvasElement);
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('settings-about')).toBeVisible();
    await expect(canvas.getByTestId('sound-toggle')).toBeVisible();
    await expect(canvas.getByTestId('reset-cache-button')).toBeVisible();
  },
};
