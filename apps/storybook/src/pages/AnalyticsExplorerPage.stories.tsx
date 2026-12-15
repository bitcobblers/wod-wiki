import { useMemo, type ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { NavProvider } from '@app/nav/NavContext';
import { buildAppNavTree } from '@app/nav/appNavTree';
import { AnalyticsExplorerPage } from '@app/views/analytics/AnalyticsExplorerPage';
import { TEST_IDS } from '@/lib/testIds';
import { storyActions } from '../testing/storyActions';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
  type WorkbenchMaxWidth,
} from '../testing/workbench';

interface AnalyticsExplorerWorkbenchArgs {
  frameWidth: WorkbenchMaxWidth;
  showStateBar: boolean;
}

function IsolatedNav({ children }: { children: ReactNode }) {
  const tree = useMemo(() => buildAppNavTree(() => {}, []), []);
  return <NavProvider tree={tree}>{children}</NavProvider>;
}

const meta: Meta = {
  title: '5. Pages/AnalyticsExplorerPage',
  component: AnalyticsExplorerPage,
  tags: ['autodocs'],
  parameters: {
    domainState: 'populatedJournal',
    layout: 'fullscreen',
    route: '/analytics/explorer',
    routePath: '/analytics/explorer',
  },
};

export default meta;

export const Workbench: StoryObj<AnalyticsExplorerWorkbenchArgs> = {
  args: {
    frameWidth: 'full',
    showStateBar: true,
  },
  argTypes: {
    frameWidth: {
      control: 'inline-radio',
      options: ['md', 'lg', 'xl', 'full'],
      description: 'Container width of the WQL Metric Explorer stage',
    },
    showStateBar: {
      control: 'boolean',
      description: 'Show active explorer route and width in footer StateBar',
    },
  },
  render: ({ frameWidth, showStateBar }) => (
    <div className="min-h-screen bg-background p-4">
      <WorkbenchStage
        title="AnalyticsExplorerPage"
        description="WQL Metric Explorer workbench (/analytics/explorer) with WqlComposer, inline range/unit bar, and live results."
        maxWidth={frameWidth}
        padding="none"
        footer={
          showStateBar ? (
            <StateBar
              items={[
                { label: 'route', value: '/analytics/explorer', tone: 'primary' },
                { label: 'width', value: frameWidth },
              ]}
            />
          ) : undefined
        }
      >
        <div className="flex min-h-[560px] flex-col bg-background">
          <AnalyticsExplorerPage />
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
    route: '/analytics/explorer',
    routePath: '/analytics/explorer',
  },
  render: () => (
    <VariantMatrix
      title="AnalyticsExplorerPage — Desktop vs Compact"
      description="Metric Explorer command bar and results surface across fluid desktop and 375px phone widths."
      columns={2}
    >
      <MatrixCell label="Desktop Stage" meta="/analytics/explorer · fluid" align="stretch">
        <div className="max-h-[540px] overflow-auto rounded-md border border-border bg-background">
          <IsolatedNav>
            <AnalyticsExplorerPage />
          </IsolatedNav>
        </div>
      </MatrixCell>
      <MatrixCell label="Compact Phone" meta="375px · /analytics/explorer" align="stretch">
        <div className="mx-auto max-h-[540px] w-[375px] max-w-full overflow-auto rounded-md border border-border bg-background">
          <IsolatedNav>
            <AnalyticsExplorerPage />
          </IsolatedNav>
        </div>
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const RendersComposerAndInlineControls: StoryObj = {
  tags: ['!dev'],
  parameters: {
    controls: { disable: true },
    domainState: 'populatedJournal',
    layout: 'fullscreen',
    route: '/analytics/explorer',
    routePath: '/analytics/explorer',
  },
  render: () => <AnalyticsExplorerPage />,
  play: async ({ canvasElement }) => {
    await storyActions.waitForHydrated(canvasElement);
    const canvas = within(canvasElement);
    await expect(canvas.findByTestId(TEST_IDS.EXPLORER_INLINE_BAR)).resolves.toBeVisible();
    await expect(canvas.getByTestId(TEST_IDS.EXPLORER_RUN_BTN)).toBeVisible();
    await expect(canvas.getByTestId(TEST_IDS.EXPLORER_EXAMPLES_TRIGGER)).toBeVisible();
  },
};
