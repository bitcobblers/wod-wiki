import { useMemo, type ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { NavProvider } from '@app/nav/NavContext';
import { buildAppNavTree } from '@app/nav/appNavTree';
import { JournalDatePage } from '@app/pages/JournalDatePage';
import journalDateStackFixture from '../screens/data/journal-date-stack';
import { storyActions } from '../testing/storyActions';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
  type WorkbenchMaxWidth,
} from '../testing/workbench';

interface JournalDatePageWorkbenchArgs {
  journalDate: string;
  theme: 'vs' | 'dark';
  frameWidth: WorkbenchMaxWidth;
  showStateBar: boolean;
}

function IsolatedNav({ children }: { children: ReactNode }) {
  const tree = useMemo(() => buildAppNavTree(() => {}, []), []);
  return <NavProvider tree={tree}>{children}</NavProvider>;
}

const meta: Meta<JournalDatePageWorkbenchArgs> = {
  title: '5. Pages/JournalDatePage',
  component: JournalDatePage,
  tags: ['autodocs'],
  parameters: {
    domainState: 'populatedJournal',
    layout: 'fullscreen',
    route: `/day/${journalDateStackFixture.date}`,
    routePath: '/day/:date',
  },
};

export default meta;

export const Workbench: StoryObj<JournalDatePageWorkbenchArgs> = {
  args: {
    journalDate: journalDateStackFixture.date,
    theme: 'vs',
    frameWidth: 'full',
    showStateBar: true,
  },
  argTypes: {
    journalDate: {
      control: 'select',
      options: [journalDateStackFixture.date, '2026-09-25'],
      description: 'Date key rendered by JournalDatePage (2026-09-24 populated vs 2026-09-25 empty)',
    },
    theme: {
      control: 'inline-radio',
      options: ['vs', 'dark'],
      description: 'CodeMirror editor theme token',
    },
    frameWidth: {
      control: 'inline-radio',
      options: ['md', 'lg', 'xl', 'full'],
      description: 'Container width of the stage frame',
    },
    showStateBar: {
      control: 'boolean',
      description: 'Show active journal date and theme readout',
    },
  },
  render: ({ journalDate, theme, frameWidth, showStateBar }) => (
    <div className="min-h-screen bg-background p-4">
      <WorkbenchStage
        title="JournalDatePage"
        description="Per-day journal view (/day/:date) showing stacked notes, scheduled plans, and empty-day creation flow."
        maxWidth={frameWidth}
        padding="none"
        footer={
          showStateBar ? (
            <StateBar
              items={[
                { label: 'journalDate', value: journalDate, tone: 'primary' },
                { label: 'editorTheme', value: theme },
                { label: 'state', value: journalDate === journalDateStackFixture.date ? 'populated' : 'empty' },
              ]}
            />
          ) : undefined
        }
      >
        <div className="min-h-[540px] bg-background">
          <JournalDatePage journalDate={journalDate} theme={theme} />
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
    route: `/day/${journalDateStackFixture.date}`,
    routePath: '/day/:date',
  },
  render: () => (
    <VariantMatrix
      title="JournalDatePage — Populated vs Empty Day"
      description="Compare a populated journal date stack (2026-09-24) with an unlogged empty day (2026-09-25)."
      columns={2}
    >
      <MatrixCell label="Populated Day" meta="2026-09-24 · 2 notes" align="stretch">
        <div className="max-h-[540px] overflow-auto rounded-md border border-border bg-background">
          <IsolatedNav>
            <JournalDatePage journalDate={journalDateStackFixture.date} theme="vs" />
          </IsolatedNav>
        </div>
      </MatrixCell>
      <MatrixCell label="Empty Day" meta="2026-09-25 · 0 notes" align="stretch">
        <div className="max-h-[540px] overflow-auto rounded-md border border-border bg-background">
          <IsolatedNav>
            <JournalDatePage journalDate="2026-09-25" theme="vs" />
          </IsolatedNav>
        </div>
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const RendersPopulatedDateNotes: StoryObj = {
  tags: ['!dev'],
  parameters: {
    controls: { disable: true },
    domainState: 'populatedJournal',
    layout: 'fullscreen',
    route: `/day/${journalDateStackFixture.date}`,
    routePath: '/day/:date',
  },
  render: () => <JournalDatePage journalDate={journalDateStackFixture.date} theme="vs" />,
  play: async ({ canvasElement }) => {
    await storyActions.waitForHydrated(canvasElement);
    const canvas = within(canvasElement);
    const matches = await canvas.findAllByText(/Morning Functional Triplet/i);
    await expect(matches[0]).toBeVisible();
  },
};

export const RendersEmptyDayState: StoryObj = {
  tags: ['!dev'],
  parameters: {
    controls: { disable: true },
    domainState: 'empty',
    layout: 'fullscreen',
    route: '/day/2026-09-25',
    routePath: '/day/:date',
  },
  render: () => <JournalDatePage journalDate="2026-09-25" theme="vs" />,
  play: async ({ canvasElement }) => {
    await storyActions.waitForHydrated(canvasElement);
    const canvas = within(canvasElement);
    const matches = await canvas.findAllByText(/2026-09-25|September 25|Add note/i);
    await expect(matches[0]).toBeVisible();
  },
};
