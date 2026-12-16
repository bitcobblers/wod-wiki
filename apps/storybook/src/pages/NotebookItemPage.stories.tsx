import { useMemo, type ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { NavProvider } from '@app/nav/NavContext';
import { buildAppNavTree } from '@app/nav/appNavTree';
import { NotebookItemPage } from '@app/pages/NotebookItemPage';
import journalDateStackFixture from '../screens/data/journal-date-stack';
import noteEditorFixture from '../screens/data/note-editor';
import { storyActions } from '../testing/storyActions';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
  type WorkbenchMaxWidth,
} from '../testing/workbench';

interface NotebookItemPageWorkbenchArgs {
  slug: string;
  itemDate: string;
  item: string;
  theme: 'vs' | 'dark';
  frameWidth: WorkbenchMaxWidth;
  showStateBar: boolean;
}

function IsolatedNav({ children }: { children: ReactNode }) {
  const tree = useMemo(() => buildAppNavTree(() => {}, []), []);
  return <NavProvider tree={tree}>{children}</NavProvider>;
}

const meta: Meta<NotebookItemPageWorkbenchArgs> = {
  title: '5. Pages/NotebookItemPage',
  component: NotebookItemPage,
  tags: ['autodocs'],
  parameters: {
    domainState: 'populatedJournal',
    layout: 'fullscreen',
    route: `/notebook/journal/${journalDateStackFixture.date}/${noteEditorFixture.note.id}`,
    routePath: '/notebook/:slug/:itemDate/:item',
  },
};

export default meta;

export const Workbench: StoryObj<NotebookItemPageWorkbenchArgs> = {
  args: {
    slug: 'journal',
    itemDate: journalDateStackFixture.date,
    item: noteEditorFixture.note.id,
    theme: 'vs',
    frameWidth: 'full',
    showStateBar: true,
  },
  argTypes: {
    slug: {
      control: 'select',
      options: ['journal', 'crossfit-girls'],
      description: 'Notebook slug',
    },
    itemDate: {
      control: 'text',
      description: 'Item date segment (`YYYY-MM-DD`)',
    },
    item: {
      control: 'select',
      options: [noteEditorFixture.note.id, 'missing-workout'],
      description: 'Workout note id or slug within the notebook',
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
      description: 'Show item route parameters in the footer StateBar',
    },
  },
  render: ({ slug, itemDate, item, theme, frameWidth, showStateBar }) => (
    <div className="min-h-screen bg-background p-4">
      <WorkbenchStage
        title="NotebookItemPage"
        description="Read-only dated notebook workout view (/notebook/:slug/:itemDate/:item) with Start/Log and Fork controls."
        maxWidth={frameWidth}
        padding="none"
        footer={
          showStateBar ? (
            <StateBar
              items={[
                { label: 'slug', value: slug, tone: 'primary' },
                { label: 'itemDate', value: itemDate },
                { label: 'item', value: item },
              ]}
            />
          ) : undefined
        }
      >
        <div className="min-h-[520px] bg-background">
          <NotebookItemPage
            slug={slug}
            itemDate={itemDate}
            item={item}
            theme={theme}
          />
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
    route: `/notebook/journal/${journalDateStackFixture.date}/${noteEditorFixture.note.id}`,
    routePath: '/notebook/:slug/:itemDate/:item',
  },
  render: () => (
    <VariantMatrix
      title="NotebookItemPage — Resolved vs Unavailable"
      description="Compare a hydrated notebook workout item against the unavailable fallback."
      columns={2}
    >
      <MatrixCell label="Resolved Workout" meta="Morning Functional Triplet" align="stretch">
        <div className="max-h-[500px] overflow-auto rounded-md border border-border bg-background">
          <IsolatedNav>
            <NotebookItemPage
              slug="journal"
              itemDate={journalDateStackFixture.date}
              item={noteEditorFixture.note.id}
              theme="vs"
            />
          </IsolatedNav>
        </div>
      </MatrixCell>
      <MatrixCell label="Workout Unavailable" meta="item='missing-workout'" align="stretch">
        <div className="max-h-[500px] overflow-auto rounded-md border border-border bg-background">
          <IsolatedNav>
            <NotebookItemPage
              slug="journal"
              itemDate={journalDateStackFixture.date}
              item="missing-workout"
              theme="vs"
            />
          </IsolatedNav>
        </div>
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const RendersUnavailableRecovery: StoryObj = {
  tags: ['!dev'],
  parameters: {
    controls: { disable: true },
    domainState: 'populatedJournal',
    layout: 'fullscreen',
    route: '/notebook/journal/2026-09-24/missing-workout',
    routePath: '/notebook/:slug/:itemDate/:item',
  },
  render: () => (
    <NotebookItemPage
      slug="journal"
      itemDate="2026-09-24"
      item="missing-workout"
      theme="vs"
    />
  ),
  play: async ({ canvasElement }) => {
    await storyActions.waitForHydrated(canvasElement);
    const canvas = within(canvasElement);
    await expect(canvas.findByText('Workout unavailable')).resolves.toBeVisible();
  },
};
