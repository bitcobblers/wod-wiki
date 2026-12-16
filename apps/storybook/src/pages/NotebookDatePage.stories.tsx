import { useMemo, type ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { NavProvider } from '@app/nav/NavContext';
import { buildAppNavTree } from '@app/nav/appNavTree';
import { NotebookDatePage } from '@app/pages/NotebookDatePage';
import journalDateStackFixture from '../screens/data/journal-date-stack';
import { storyActions } from '../testing/storyActions';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
  type WorkbenchMaxWidth,
} from '../testing/workbench';

interface NotebookDatePageWorkbenchArgs {
  slug: string;
  date: string;
  theme: 'vs' | 'dark';
  frameWidth: WorkbenchMaxWidth;
  showStateBar: boolean;
}

function IsolatedNav({ children }: { children: ReactNode }) {
  const tree = useMemo(() => buildAppNavTree(() => {}, []), []);
  return <NavProvider tree={tree}>{children}</NavProvider>;
}

const meta: Meta<NotebookDatePageWorkbenchArgs> = {
  title: '5. Pages/NotebookDatePage',
  component: NotebookDatePage,
  tags: ['autodocs'],
  parameters: {
    domainState: 'populatedJournal',
    layout: 'fullscreen',
    route: `/notebook/journal/${journalDateStackFixture.date}`,
    routePath: '/notebook/:slug/:date',
  },
};

export default meta;

export const Workbench: StoryObj<NotebookDatePageWorkbenchArgs> = {
  args: {
    slug: 'journal',
    date: journalDateStackFixture.date,
    theme: 'vs',
    frameWidth: 'full',
    showStateBar: true,
  },
  argTypes: {
    slug: {
      control: 'select',
      options: ['journal', 'barbell-club'],
      description: 'Notebook slug scoped for date grouping',
    },
    date: {
      control: 'select',
      options: [journalDateStackFixture.date, '2026-09-25'],
      description: 'Civil date key (`YYYY-MM-DD`) listed in the notebook',
    },
    theme: {
      control: 'inline-radio',
      options: ['vs', 'dark'],
      description: 'Theme token passed to NotebookDatePage',
    },
    frameWidth: {
      control: 'inline-radio',
      options: ['md', 'lg', 'xl', 'full'],
      description: 'Container width of the stage frame',
    },
    showStateBar: {
      control: 'boolean',
      description: 'Show active notebook slug and date in the footer',
    },
  },
  render: ({ slug, date, theme, frameWidth, showStateBar }) => (
    <div className="min-h-screen bg-background p-4">
      <WorkbenchStage
        title="NotebookDatePage"
        description="Date-scoped notebook listing (/notebook/:slug/:date) grouped by tag."
        maxWidth={frameWidth}
        padding="none"
        footer={
          showStateBar ? (
            <StateBar
              items={[
                { label: 'notebook', value: slug, tone: 'primary' },
                { label: 'date', value: date },
              ]}
            />
          ) : undefined
        }
      >
        <div className="min-h-[460px] bg-background">
          <NotebookDatePage slug={slug} date={date} theme={theme} />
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
    route: `/notebook/journal/${journalDateStackFixture.date}`,
    routePath: '/notebook/:slug/:date',
  },
  render: () => (
    <VariantMatrix
      title="NotebookDatePage — Populated vs Empty Date"
      description="Tag-grouped notebook notes on 2026-09-24 compared against an empty date."
      columns={2}
    >
      <MatrixCell label="Populated Notebook Date" meta="journal · 2026-09-24" align="stretch">
        <div className="max-h-[460px] overflow-auto rounded-md border border-border bg-background">
          <IsolatedNav>
            <NotebookDatePage slug="journal" date={journalDateStackFixture.date} theme="vs" />
          </IsolatedNav>
        </div>
      </MatrixCell>
      <MatrixCell label="Empty Notebook Date" meta="journal · 2026-09-25" align="stretch">
        <div className="max-h-[460px] overflow-auto rounded-md border border-border bg-background">
          <IsolatedNav>
            <NotebookDatePage slug="journal" date="2026-09-25" theme="vs" />
          </IsolatedNav>
        </div>
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const ShowsEmptyFallbackForUnloggedDate: StoryObj = {
  tags: ['!dev'],
  parameters: {
    controls: { disable: true },
    domainState: 'populatedJournal',
    layout: 'fullscreen',
    route: '/notebook/journal/2026-09-25',
    routePath: '/notebook/:slug/:date',
  },
  render: () => <NotebookDatePage slug="journal" date="2026-09-25" theme="vs" />,
  play: async ({ canvasElement }) => {
    await storyActions.waitForHydrated(canvasElement);
    const canvas = within(canvasElement);
    await expect(
      canvas.findByText('No notes in this notebook for 2026-09-25.'),
    ).resolves.toBeVisible();
  },
};
