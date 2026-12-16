import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import { ProfileSection } from '@app/pages/ProfileSection';
import { storyActions } from '../testing/storyActions';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
  type WorkbenchMaxWidth,
} from '../testing/workbench';

interface ProfileSectionWorkbenchArgs {
  frameWidth: WorkbenchMaxWidth;
  showStateBar: boolean;
}

const meta: Meta<ProfileSectionWorkbenchArgs> = {
  title: '5. Pages/ProfileSection',
  component: ProfileSection,
  tags: ['autodocs'],
  parameters: {
    domainState: 'populatedJournal',
    layout: 'fullscreen',
    route: '/settings/profile',
    routePath: '/settings/profile',
  },
};

export default meta;

export const Workbench: StoryObj<ProfileSectionWorkbenchArgs> = {
  args: {
    frameWidth: 'lg',
    showStateBar: true,
  },
  argTypes: {
    frameWidth: {
      control: 'inline-radio',
      options: ['sm', 'md', 'lg', 'xl', 'full'],
      description: 'Container width of the profile settings stage',
    },
    showStateBar: {
      control: 'boolean',
      description: 'Display route and width readout in the stage footer',
    },
  },
  render: ({ frameWidth, showStateBar }) => (
    <div className="min-h-screen bg-background p-4">
      <WorkbenchStage
        title="ProfileSection"
        description="Local athlete membership settings (/settings/profile): avatar, display name, birth date, and weight/height unit toggles."
        maxWidth={frameWidth}
        footer={
          showStateBar ? (
            <StateBar
              items={[
                { label: 'route', value: '/settings/profile', tone: 'primary' },
                { label: 'width', value: frameWidth },
              ]}
            />
          ) : undefined
        }
      >
        <ProfileSection />
      </WorkbenchStage>
    </div>
  ),
};

export const Matrix: StoryObj = {
  parameters: {
    controls: { disable: true },
    layout: 'padded',
    domainState: 'populatedJournal',
    route: '/settings/profile',
    routePath: '/settings/profile',
  },
  render: () => (
    <VariantMatrix
      title="ProfileSection — Desktop vs Compact"
      description="Profile form grid adapting between desktop two-column and 375px single-column layout."
      columns={2}
    >
      <MatrixCell label="Desktop Width" meta="/settings/profile · 2-col metrics" align="stretch">
        <div className="rounded-md border border-border bg-background p-4">
          <ProfileSection />
        </div>
      </MatrixCell>
      <MatrixCell label="Compact Phone" meta="375px · stacked fields" align="stretch">
        <div className="mx-auto w-[375px] max-w-full rounded-md border border-border bg-background p-4">
          <ProfileSection />
        </div>
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const EditsDisplayNameLocally: StoryObj = {
  tags: ['!dev'],
  parameters: {
    controls: { disable: true },
    domainState: 'populatedJournal',
    layout: 'padded',
    route: '/settings/profile',
    routePath: '/settings/profile',
  },
  render: () => <ProfileSection />,
  play: async ({ canvasElement }) => {
    await storyActions.waitForHydrated(canvasElement);
    const canvas = within(canvasElement);
    const input = await canvas.findByTestId('profile-display-name');
    await expect(input).toBeVisible();
    await userEvent.clear(input);
    await userEvent.type(input, 'Coach Alex');
    await expect(input).toHaveValue('Coach Alex');
  },
};
