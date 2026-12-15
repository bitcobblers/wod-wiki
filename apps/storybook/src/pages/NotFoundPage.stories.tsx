import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { NotFoundPage } from '@app/pages/NotFoundPage';
import { storyActions } from '../testing/storyActions';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
  type WorkbenchMaxWidth,
} from '../testing/workbench';

interface NotFoundPageWorkbenchArgs {
  frameWidth: WorkbenchMaxWidth;
  showStateBar: boolean;
}

const meta: Meta<NotFoundPageWorkbenchArgs> = {
  title: '5. Pages/NotFoundPage',
  component: NotFoundPage,
  tags: ['autodocs'],
  parameters: {
    domainState: 'populatedJournal',
    layout: 'fullscreen',
    route: '/missing/workout-route',
  },
};

export default meta;

export const Workbench: StoryObj<NotFoundPageWorkbenchArgs> = {
  args: {
    frameWidth: 'full',
    showStateBar: true,
  },
  argTypes: {
    frameWidth: {
      control: 'inline-radio',
      options: ['sm', 'md', 'lg', 'xl', 'full'],
      description: 'Container width of the standalone 404 page shell',
    },
    showStateBar: {
      control: 'boolean',
      description: 'Show landmark readiness readout below the page',
    },
  },
  render: ({ frameWidth, showStateBar }) => (
    <div className="min-h-screen bg-background p-4">
      <WorkbenchStage
        title="NotFoundPage"
        description="Standalone 404 fallback page exposing its own nav, ready main landmark, and recovery CTAs."
        maxWidth={frameWidth}
        padding="none"
        footer={
          showStateBar ? (
            <StateBar
              items={[
                { label: 'route', value: '/missing/workout-route', tone: 'warning' },
                { label: 'agentStatus', value: 'ready', tone: 'success' },
                { label: 'width', value: frameWidth },
              ]}
            />
          ) : undefined
        }
      >
        <div className="h-[460px] bg-background">
          <NotFoundPage />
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
    route: '/missing/workout-route',
  },
  render: () => (
    <VariantMatrix
      title="NotFoundPage — Desktop vs Compact"
      description="Standalone 404 navigation bar and centered fallback state across widths."
      columns={2}
    >
      <MatrixCell label="Desktop Width" meta="fluid container" align="stretch">
        <div className="h-[380px] overflow-hidden rounded-md border border-border bg-background">
          <NotFoundPage />
        </div>
      </MatrixCell>
      <MatrixCell label="Compact Phone" meta="375px container" align="stretch">
        <div className="mx-auto h-[380px] w-[375px] max-w-full overflow-hidden rounded-md border border-border bg-background">
          <NotFoundPage />
        </div>
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const ExposesAccessibleLandmarks: StoryObj = {
  tags: ['!dev'],
  parameters: {
    controls: { disable: true },
    domainState: 'populatedJournal',
    layout: 'fullscreen',
    route: '/missing/workout-route',
  },
  render: () => <NotFoundPage />,
  play: async ({ canvasElement }) => {
    await storyActions.waitForHydrated(canvasElement);
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('navigation', { name: 'Not found navigation' })).toBeVisible();
    await expect(canvas.getByRole('heading', { name: 'Page not found' })).toBeVisible();
    await expect(canvas.getByTestId('notfound-go-home')).toBeVisible();
    const main = canvas.getByRole('main');
    await expect(main).toHaveAttribute('data-agent-status', 'ready');
  },
};
