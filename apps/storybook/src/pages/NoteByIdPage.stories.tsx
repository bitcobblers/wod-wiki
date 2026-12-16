import { useMemo, type ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { NavProvider } from '@app/nav/NavContext';
import { buildAppNavTree } from '@app/nav/appNavTree';
import { NoteByIdPage } from '@app/pages/NoteByIdPage';
import noteEditorFixture from '../screens/data/note-editor';
import sessionDetailFixture from '../screens/data/session-detail';
import { storyActions } from '../testing/storyActions';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
  type WorkbenchMaxWidth,
} from '../testing/workbench';

interface NoteByIdPageWorkbenchArgs {
  noteId: string;
  theme: 'vs' | 'dark';
  frameWidth: WorkbenchMaxWidth;
  showStateBar: boolean;
}

function IsolatedNav({ children }: { children: ReactNode }) {
  const tree = useMemo(() => buildAppNavTree(() => {}, []), []);
  return <NavProvider tree={tree}>{children}</NavProvider>;
}

const meta: Meta<NoteByIdPageWorkbenchArgs> = {
  title: '5. Pages/NoteByIdPage',
  component: NoteByIdPage,
  tags: ['autodocs'],
  parameters: {
    domainState: 'populatedJournal',
    layout: 'fullscreen',
    route: `/note/${noteEditorFixture.note.id}`,
    routePath: '/note/:noteId',
  },
};

export default meta;

export const Workbench: StoryObj<NoteByIdPageWorkbenchArgs> = {
  args: {
    noteId: noteEditorFixture.note.id,
    theme: 'vs',
    frameWidth: 'full',
    showStateBar: true,
  },
  argTypes: {
    noteId: {
      control: 'select',
      options: [
        noteEditorFixture.note.id,
        sessionDetailFixture.note.id,
        'missing-note-story',
      ],
      description: 'Canonical note ID loaded by NoteByIdPage',
    },
    theme: {
      control: 'inline-radio',
      options: ['vs', 'dark'],
      description: 'CodeMirror editor theme token',
    },
    frameWidth: {
      control: 'inline-radio',
      options: ['md', 'lg', 'xl', 'full'],
      description: 'Container width of the note stage',
    },
    showStateBar: {
      control: 'boolean',
      description: 'Show active noteId and editor theme in footer StateBar',
    },
  },
  render: ({ noteId, theme, frameWidth, showStateBar }) => (
    <div className="min-h-screen bg-background p-4">
      <WorkbenchStage
        title="NoteByIdPage"
        description="Canonical single-note route (/note/:noteId) supporting read-first, edit mode, provenance, and feed forks."
        maxWidth={frameWidth}
        padding="none"
        footer={
          showStateBar ? (
            <StateBar
              items={[
                { label: 'noteId', value: noteId, tone: 'primary' },
                { label: 'theme', value: theme },
              ]}
            />
          ) : undefined
        }
      >
        <div className="min-h-[540px] bg-background">
          <NoteByIdPage noteId={noteId} theme={theme} />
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
    route: `/note/${noteEditorFixture.note.id}`,
    routePath: '/note/:noteId',
  },
  render: () => (
    <VariantMatrix
      title="NoteByIdPage — Resolved Note vs Missing Note"
      description="Compare a hydrated workout note against the not-found recovery state."
      columns={2}
    >
      <MatrixCell label="Hydrated Journal Note" meta="Morning Functional Triplet" align="stretch">
        <div className="max-h-[520px] overflow-auto rounded-md border border-border bg-background">
          <IsolatedNav>
            <NoteByIdPage noteId={noteEditorFixture.note.id} theme="vs" />
          </IsolatedNav>
        </div>
      </MatrixCell>
      <MatrixCell label="Missing Note Recovery" meta="noteId='missing-note-story'" align="stretch">
        <div className="max-h-[520px] overflow-auto rounded-md border border-border bg-background">
          <IsolatedNav>
            <NoteByIdPage noteId="missing-note-story" theme="vs" />
          </IsolatedNav>
        </div>
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const RendersHydratedJournalNote: StoryObj = {
  tags: ['!dev'],
  parameters: {
    controls: { disable: true },
    domainState: 'populatedJournal',
    layout: 'fullscreen',
    route: `/note/${noteEditorFixture.note.id}`,
    routePath: '/note/:noteId',
  },
  render: () => <NoteByIdPage noteId={noteEditorFixture.note.id} theme="vs" />,
  play: async ({ canvasElement }) => {
    await storyActions.waitForHydrated(canvasElement);
    const canvas = within(canvasElement);
    const matches = await canvas.findAllByText(/Morning Functional Triplet/i);
    await expect(matches[0]).toBeVisible();
  },
};

export const ReadOnlyFeedNotePreset: StoryObj = {
  tags: ['!dev'],
  parameters: {
    controls: { disable: true },
    domainState: 'readOnlyFeedNote',
    layout: 'fullscreen',
    route: '/note/seed-note-helen',
    routePath: '/note/:noteId',
  },
  render: () => <NoteByIdPage noteId="seed-note-helen" theme="vs" />,
  play: async ({ canvasElement }) => {
    await storyActions.waitForHydrated(canvasElement);
    const canvas = within(canvasElement);
    const matches = await canvas.findAllByText(/Helen/i);
    await expect(matches[0]).toBeVisible();
  },
};
