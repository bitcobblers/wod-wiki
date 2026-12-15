import { useMemo, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { MemoryRouter } from 'react-router-dom';
import { expect, userEvent, within } from 'storybook/test';
import { InMemoryStorage } from '@bitcobblers/wod-wiki-storage';
import { Button } from '@bitcobblers/wod-wiki-ui/primitives';
import type { Session } from '@/types/storage';
import {
  ForkToMyNotesDialog,
  OwnershipPillBadge,
  PublicationPill,
  resolveOwnershipPresentation,
  WorkoutSessionsList,
} from '@/components/molecules/PublicationPill';
import { MatrixCell, StateBar, VariantMatrix, WorkbenchStage } from '../testing/workbench';

const T0 = Date.parse('2026-10-24T10:00:00Z');

const SAMPLE_SESSIONS: Session[] = [
  {
    id: 'sess-1',
    noteId: 'note-fran',
    status: 'completed',
    completed: true,
    startTime: T0,
    createdAt: T0,
    duration: 215_000,
    roundsCompleted: 3,
  } as unknown as Session,
  {
    id: 'sess-2',
    noteId: 'note-fran',
    status: 'completed',
    completed: false,
    startTime: T0 - 7 * 86_400_000,
    createdAt: T0 - 7 * 86_400_000,
    duration: 140_000,
    roundsCompleted: 2,
  } as unknown as Session,
];

interface PublicationPillWorkbenchArgs {
  ownershipKind: 'user' | 'feed' | 'feed-archived' | 'system';
  showSessionsList: boolean;
}

function PublicationPillWorkbench({
  ownershipKind,
  showSessionsList,
}: PublicationPillWorkbenchArgs) {
  const storage = useMemo(() => new InMemoryStorage(), []);
  const [forkOpen, setForkOpen] = useState(false);

  const ownershipOverride =
    ownershipKind === 'user'
      ? { kind: 'user' as const, editable: true, canPublish: true }
      : ownershipKind === 'feed'
        ? {
            kind: 'feed' as const,
            editable: false,
            canPublish: false,
            feedSourceId: 'sport-crossfit',
            upstreamStatus: 'live' as const,
          }
        : ownershipKind === 'feed-archived'
          ? {
              kind: 'feed-archived' as const,
              editable: false,
              canPublish: false,
              feedSourceId: 'sport-hyrox',
              upstreamStatus: 'live' as const,
            }
          : { kind: 'system' as const, editable: false, canPublish: false };

  return (
    <WorkbenchStage
      title="PublicationPill & Ownership Family"
      description="Visibility/authorship pill, OwnershipPillBadge, WorkoutSessionsList, and ForkToMyNotesDialog."
      maxWidth="lg"
      footer={
        <StateBar
          items={[
            { label: 'ownership', value: ownershipKind, tone: 'primary' },
            { label: 'sessions', value: SAMPLE_SESSIONS.length },
          ]}
        />
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <PublicationPill
            noteId="note-fran"
            notebookId="notebook/journal"
            sessions={SAMPLE_SESSIONS}
            ownershipOverride={ownershipOverride}
            storageOverride={storage}
          />
          <Button type="button" variant="outline" size="sm" onClick={() => setForkOpen(true)}>
            Preview Fork Dialog
          </Button>
        </div>

        {showSessionsList && <WorkoutSessionsList sessions={SAMPLE_SESSIONS} />}

        <ForkToMyNotesDialog
          open={forkOpen}
          onOpenChange={setForkOpen}
          sourceNoteId="note-fran"
          sourceTitle="Fran (21-15-9)"
          storageInstance={storage}
        />
      </div>
    </WorkbenchStage>
  );
}

const meta: Meta<typeof PublicationPill> = {
  title: '2. Molecules/PublicationPill',
  component: PublicationPill,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <MemoryRouter>
        <Story />
      </MemoryRouter>
    ),
  ],
  parameters: { layout: 'padded' },
};

export default meta;

export const Workbench: StoryObj<PublicationPillWorkbenchArgs> = {
  args: {
    ownershipKind: 'user',
    showSessionsList: true,
  },
  argTypes: {
    ownershipKind: {
      control: 'inline-radio',
      options: ['user', 'feed', 'feed-archived', 'system'],
      description: 'Authorship & read-only ownership tier',
    },
    showSessionsList: { control: 'boolean' },
  },
  render: (args) => <PublicationPillWorkbench {...args} />,
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => {
    const presentations = [
      resolveOwnershipPresentation(undefined, {
        ownershipOverride: { kind: 'user', editable: true, canPublish: true },
      }),
      resolveOwnershipPresentation(undefined, {
        ownershipOverride: {
          kind: 'feed',
          editable: false,
          canPublish: false,
          feedSourceId: 'sport-crossfit',
          upstreamStatus: 'live',
        },
      }),
      resolveOwnershipPresentation(undefined, {
        ownershipOverride: {
          kind: 'feed-archived',
          editable: false,
          canPublish: false,
          feedSourceId: 'sport-hyrox',
          upstreamStatus: 'live',
        },
      }),
      resolveOwnershipPresentation(undefined, {
        ownershipOverride: { kind: 'system', editable: false, canPublish: false },
      }),
    ];

    return (
      <VariantMatrix
        title="Ownership Badges & WorkoutSessionsList"
        description="All 4 authorship states plus populated and empty WorkoutSessionsList panels."
        columns={2}
      >
        <MatrixCell label="OwnershipPillBadge States" meta="4 kinds">
          {presentations.map((p) => (
            <OwnershipPillBadge key={p.kind} presentation={p} />
          ))}
        </MatrixCell>
        <MatrixCell label="WorkoutSessionsList (Populated)" meta="2 sessions" align="stretch">
          <WorkoutSessionsList sessions={SAMPLE_SESSIONS} />
        </MatrixCell>
        <MatrixCell label="WorkoutSessionsList (Empty)" meta="0 sessions" align="stretch">
          <WorkoutSessionsList sessions={[]} />
        </MatrixCell>
      </VariantMatrix>
    );
  },
};

export const PillAndForkDialogCheck: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => <PublicationPillWorkbench ownershipKind="feed" showSessionsList />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    await expect(canvas.getByTestId('publication-pill')).toHaveTextContent('From CrossFit');
    await expect(canvas.getByText(/Logged Workouts \(2\)/i)).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Preview Fork Dialog' }));
    await expect(await body.findByRole('heading', { name: /Fork to My Notes/i })).toBeVisible();
  },
};
