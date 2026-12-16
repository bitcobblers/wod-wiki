import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { expect, userEvent, within } from 'storybook/test';
import { NavigationDrawerProvider } from '@app/nav/NavigationDrawerContext';
import { NewEntryButton, PageDownloadAction } from '@app/pages/shared/PageToolbar';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../../testing/workbench';

const SAMPLE_MARKDOWN = `# Benchmark — Fran

\`\`\`time
(21-15-9)
  Thrusters @95lb
  Pull-ups
\`\`\`
`;

interface PageToolbarWorkbenchArgs {
  workoutName: string;
  hasMarkdownContent: boolean;
  showNewEntryButton: boolean;
  showDownloadAction: boolean;
}

function PageToolbarHarness({
  workoutName,
  hasMarkdownContent,
  showNewEntryButton,
  showDownloadAction,
}: PageToolbarWorkbenchArgs) {
  const location = useLocation();
  const [downloadCount, setDownloadCount] = useState(0);
  const [drawerCloseCount, setDrawerCloseCount] = useState(0);

  return (
    <NavigationDrawerProvider close={() => setDrawerCloseCount((n) => n + 1)}>
      <WorkbenchStage
        title="PageToolbar (NewEntryButton & PageDownloadAction)"
        description="Shared toolbar controls: split calendar date-entry button and L3 Markdown export action."
        footer={
          <StateBar
            items={[
              { label: 'location', value: location.pathname, tone: 'primary' },
              { label: 'downloads', value: downloadCount, tone: downloadCount > 0 ? 'success' : 'default' },
              { label: 'drawerCloses', value: drawerCloseCount },
            ]}
          />
        }
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          {showNewEntryButton && (
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-muted-foreground">NewEntryButton</p>
              <NewEntryButton />
            </div>
          )}

          {showDownloadAction && (
            <div className="w-full max-w-xs space-y-1.5 rounded-lg border border-border bg-background p-2">
              <p className="px-2 text-xs font-medium text-muted-foreground">L3 Actions Slot</p>
              <PageDownloadAction
                currentWorkout={{
                  name: workoutName,
                  content: hasMarkdownContent ? SAMPLE_MARKDOWN : '',
                }}
                onDownload={() => setDownloadCount((n) => n + 1)}
              />
              {!hasMarkdownContent && (
                <p className="px-2 py-1 text-xs text-muted-foreground">
                  Hidden automatically when resolved Markdown content is empty.
                </p>
              )}
            </div>
          )}
        </div>
      </WorkbenchStage>
    </NavigationDrawerProvider>
  );
}

const meta: Meta<typeof NewEntryButton> = {
  title: '3. Organisms/Navigation, Streams & Dialogs/PageToolbar',
  component: NewEntryButton,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
  },
};

export default meta;

export const Workbench: StoryObj<PageToolbarWorkbenchArgs> = {
  args: {
    workoutName: 'Benchmark — Fran',
    hasMarkdownContent: true,
    showNewEntryButton: true,
    showDownloadAction: true,
  },
  argTypes: {
    workoutName: { control: 'text', description: 'Exported Markdown filename stem' },
    hasMarkdownContent: {
      control: 'boolean',
      description: 'When false, PageDownloadAction receives empty content and returns null',
    },
    showNewEntryButton: { control: 'boolean' },
    showDownloadAction: { control: 'boolean' },
  },
  render: (args) => (
    <MemoryRouter initialEntries={['/journal']}>
      <PageToolbarHarness {...args} />
    </MemoryRouter>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const downloadBtn = canvas.getByRole('button', { name: /Download Markdown/i });
    await expect(downloadBtn).toBeVisible();
    await userEvent.click(downloadBtn);
    await expect(canvas.getByTestId('workbench-state-bar')).toHaveTextContent('downloads:1');
  },
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="PageToolbar Primitives"
      description="Side-by-side comparison of NewEntryButton and PageDownloadAction states."
      columns={3}
    >
      <MatrixCell label="NewEntryButton" meta="CalendarSplitButton · /day/YYYY-MM-DD">
        <MemoryRouter initialEntries={['/journal']}>
          <NewEntryButton />
        </MemoryRouter>
      </MatrixCell>

      <MatrixCell label="PageDownloadAction (Active)" meta="content.length > 0" align="stretch">
        <NavigationDrawerProvider close={() => {}}>
          <div className="rounded-lg border border-border bg-background p-1.5">
            <PageDownloadAction
              currentWorkout={{ name: 'Fran', content: SAMPLE_MARKDOWN }}
              onDownload={() => {}}
            />
          </div>
        </NavigationDrawerProvider>
      </MatrixCell>

      <MatrixCell label="PageDownloadAction (Empty Guard)" meta="content === '' -> null" align="stretch">
        <NavigationDrawerProvider close={() => {}}>
          <div className="rounded-lg border border-dashed border-border bg-background px-3 py-2 text-xs text-muted-foreground">
            <PageDownloadAction currentWorkout={{ name: 'Draft', content: '' }} />
            <span>No row rendered when document content is empty.</span>
          </div>
        </NavigationDrawerProvider>
      </MatrixCell>
    </VariantMatrix>
  ),
};
