import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { JournalZipLoadPage } from '@app/pages/JournalZipLoadPage';
import { TEST_IDS } from '@/lib/testIds';
import { storyActions } from '../testing/storyActions';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
  type WorkbenchMaxWidth,
} from '../testing/workbench';

interface JournalZipLoadPageWorkbenchArgs {
  frameWidth: WorkbenchMaxWidth;
  showStateBar: boolean;
}

const meta: Meta<JournalZipLoadPageWorkbenchArgs> = {
  title: '5. Pages/JournalZipLoadPage',
  component: JournalZipLoadPage,
  tags: ['autodocs'],
  parameters: {
    domainState: 'populatedJournal',
    layout: 'fullscreen',
    route: '/load/journal',
    routePath: '/load/journal',
  },
};

export default meta;

export const Workbench: StoryObj<JournalZipLoadPageWorkbenchArgs> = {
  args: {
    frameWidth: 'lg',
    showStateBar: true,
  },
  argTypes: {
    frameWidth: {
      control: 'inline-radio',
      options: ['sm', 'md', 'lg', 'xl', 'full'],
      description: 'Container width of the journal import page stage',
    },
    showStateBar: {
      control: 'boolean',
      description: 'Display route and fallback status readout',
    },
  },
  render: ({ frameWidth, showStateBar }) => (
    <div className="min-h-screen bg-background p-4">
      <WorkbenchStage
        title="JournalZipLoadPage"
        description="Journal zip-link preview and recoverable missing-bundle upload fallback (/load/journal)."
        maxWidth={frameWidth}
        padding="none"
        footer={
          showStateBar ? (
            <StateBar
              items={[
                { label: 'route', value: '/load/journal', tone: 'primary' },
                { label: 'state', value: 'missing-zip fallback' },
                { label: 'width', value: frameWidth },
              ]}
            />
          ) : undefined
        }
      >
        <div className="flex min-h-[420px] bg-background">
          <JournalZipLoadPage />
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
    route: '/load/journal',
    routePath: '/load/journal',
  },
  render: () => (
    <VariantMatrix
      title="JournalZipLoadPage — Responsive Fallback"
      description="Missing-bundle recovery view across desktop and 375px phone widths."
      columns={2}
    >
      <MatrixCell label="Desktop Stage" meta="/load/journal · fluid" align="stretch">
        <div className="overflow-hidden rounded-md border border-border bg-background">
          <JournalZipLoadPage />
        </div>
      </MatrixCell>
      <MatrixCell label="Compact Phone" meta="375px · /load/journal" align="stretch">
        <div className="mx-auto w-[375px] max-w-full overflow-hidden rounded-md border border-border bg-background">
          <JournalZipLoadPage />
        </div>
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const RendersMissingZipFallback: StoryObj = {
  tags: ['!dev'],
  parameters: {
    controls: { disable: true },
    domainState: 'populatedJournal',
    layout: 'fullscreen',
    route: '/load/journal',
    routePath: '/load/journal',
  },
  render: () => <JournalZipLoadPage />,
  play: async ({ canvasElement }) => {
    await storyActions.waitForHydrated(canvasElement);
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('heading', { name: 'Import Journal Entry' })).toBeVisible();
    await expect(canvas.findByTestId(TEST_IDS.JOURNAL_ZIP_UPLOAD)).resolves.toBeVisible();
  },
};
