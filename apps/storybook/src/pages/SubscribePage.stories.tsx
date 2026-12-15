import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { SubscribePage } from '@app/pages/SubscribePage';
import { TEST_IDS } from '@/lib/testIds';
import { storyActions } from '../testing/storyActions';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
  type WorkbenchMaxWidth,
} from '../testing/workbench';

interface SubscribePageWorkbenchArgs {
  frameWidth: WorkbenchMaxWidth;
  showStateBar: boolean;
}

const meta: Meta<SubscribePageWorkbenchArgs> = {
  title: '5. Pages/SubscribePage',
  component: SubscribePage,
  tags: ['autodocs'],
  parameters: {
    domainState: 'populatedJournal',
    layout: 'fullscreen',
    route: '/subscribe',
    routePath: '/subscribe',
  },
};

export default meta;

export const Workbench: StoryObj<SubscribePageWorkbenchArgs> = {
  args: {
    frameWidth: 'full',
    showStateBar: true,
  },
  argTypes: {
    frameWidth: {
      control: 'inline-radio',
      options: ['md', 'lg', 'xl', 'full'],
      description: 'Container width of the feed subscription intake page',
    },
    showStateBar: {
      control: 'boolean',
      description: 'Show route and intake state readout in the footer',
    },
  },
  render: ({ frameWidth, showStateBar }) => (
    <div className="min-h-screen bg-background p-4">
      <WorkbenchStage
        title="SubscribePage"
        description="Feed directory inspection and one-click community catalog subscription intake (/subscribe)."
        maxWidth={frameWidth}
        padding="none"
        footer={
          showStateBar ? (
            <StateBar
              items={[
                { label: 'route', value: '/subscribe', tone: 'primary' },
                { label: 'width', value: frameWidth },
              ]}
            />
          ) : undefined
        }
      >
        <div className="min-h-[540px] bg-background">
          <SubscribePage />
        </div>
      </WorkbenchStage>
    </div>
  ),
};

export const Matrix: StoryObj = {
  parameters: {
    controls: { disable: true },
    layout: 'padded',
    domainState: 'populatedJournal',
    route: '/subscribe',
    routePath: '/subscribe',
  },
  render: () => (
    <VariantMatrix
      title="SubscribePage — Desktop vs Compact"
      description="Feed URL inspector and community catalog list across desktop and 375px widths."
      columns={2}
    >
      <MatrixCell label="Desktop Stage" meta="/subscribe · fluid" align="stretch">
        <div className="max-h-[540px] overflow-auto rounded-md border border-border bg-background">
          <SubscribePage />
        </div>
      </MatrixCell>
      <MatrixCell label="Compact Phone" meta="375px · /subscribe" align="stretch">
        <div className="mx-auto max-h-[540px] w-[375px] max-w-full overflow-auto rounded-md border border-border bg-background">
          <SubscribePage />
        </div>
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const RendersSubscribeIntakeSurface: StoryObj = {
  tags: ['!dev'],
  parameters: {
    controls: { disable: true },
    domainState: 'populatedJournal',
    layout: 'fullscreen',
    route: '/subscribe',
    routePath: '/subscribe',
  },
  render: () => <SubscribePage />,
  play: async ({ canvasElement }) => {
    await storyActions.waitForHydrated(canvasElement);
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId(TEST_IDS.FEED_SUBSCRIPTION_INTAKE)).toBeVisible();
    await expect(canvas.getByRole('heading', { name: 'Subscribe to a Feed' })).toBeVisible();
    await expect(canvas.getByTestId(TEST_IDS.SUBSCRIBE_INSPECT_BUTTON)).toBeVisible();
  },
};
