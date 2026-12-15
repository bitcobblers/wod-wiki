import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { SoundProfilesSettingsSection } from '@app/pages/SoundProfilesSettingsSection';
import { storyActions } from '../testing/storyActions';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
  type WorkbenchMaxWidth,
} from '../testing/workbench';

interface SoundProfilesWorkbenchArgs {
  frameWidth: WorkbenchMaxWidth;
  showStateBar: boolean;
}

const meta: Meta<SoundProfilesWorkbenchArgs> = {
  title: '5. Pages/SoundProfilesSettingsSection',
  component: SoundProfilesSettingsSection,
  tags: ['autodocs'],
  parameters: {
    domainState: 'populatedJournal',
    layout: 'fullscreen',
    route: '/settings/sound-profiles',
    routePath: '/settings/sound-profiles',
  },
};

export default meta;

export const Workbench: StoryObj<SoundProfilesWorkbenchArgs> = {
  args: {
    frameWidth: 'lg',
    showStateBar: true,
  },
  argTypes: {
    frameWidth: {
      control: 'inline-radio',
      options: ['sm', 'md', 'lg', 'xl', 'full'],
      description: 'Container width of the sound profiles editor stage',
    },
    showStateBar: {
      control: 'boolean',
      description: 'Show route and trigger notation summary in the footer',
    },
  },
  render: ({ frameWidth, showStateBar }) => (
    <div className="min-h-screen bg-background p-4">
      <WorkbenchStage
        title="SoundProfilesSettingsSection"
        description="CRUD editor for named workout audio trigger profiles (/settings/sound-profiles)."
        maxWidth={frameWidth}
        footer={
          showStateBar ? (
            <StateBar
              items={[
                { label: 'route', value: '/settings/sound-profiles', tone: 'primary' },
                { label: 'syntax', value: ':00, -:03, -:00' },
              ]}
            />
          ) : undefined
        }
      >
        <SoundProfilesSettingsSection />
      </WorkbenchStage>
    </div>
  ),
};

export const Matrix: StoryObj = {
  parameters: {
    controls: { disable: true },
    layout: 'padded',
    domainState: 'populatedJournal',
    route: '/settings/sound-profiles',
    routePath: '/settings/sound-profiles',
  },
  render: () => (
    <VariantMatrix
      title="SoundProfilesSettingsSection — Responsive Layout"
      description="Profile creation form and rules list across desktop and 375px phone widths."
      columns={2}
    >
      <MatrixCell label="Desktop Stage" meta="/settings/sound-profiles · fluid" align="stretch">
        <div className="rounded-md border border-border bg-background p-4">
          <SoundProfilesSettingsSection />
        </div>
      </MatrixCell>
      <MatrixCell label="Compact Phone" meta="375px · stacked form" align="stretch">
        <div className="mx-auto w-[375px] max-w-full rounded-md border border-border bg-background p-4">
          <SoundProfilesSettingsSection />
        </div>
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const RendersProfileCreationForm: StoryObj = {
  tags: ['!dev'],
  parameters: {
    controls: { disable: true },
    domainState: 'populatedJournal',
    layout: 'padded',
    route: '/settings/sound-profiles',
    routePath: '/settings/sound-profiles',
  },
  render: () => <SoundProfilesSettingsSection />,
  play: async ({ canvasElement }) => {
    await storyActions.waitForHydrated(canvasElement);
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('heading', { name: 'Sound Profiles' })).toBeVisible();
    await expect(canvas.getByRole('button', { name: /Add Profile/i })).toBeVisible();
  },
};
