/**
 * 3. Organisms / Navigation, Streams & Dialogs / NotePromotionSheet
 *
 * Notebook membership and publication visibility over isolated domain states
 * (`parameters.domainState`). A stateful wrapper re-reads live
 * `getNotePublicationSummary` + `getSessionsForNote` rows after every action.
 */
import { useCallback, useEffect, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import type { PublicationVisibilitySummary, Session } from '@bitcobblers/wod-wiki-core';
import type { DomainWorldInput } from '@bitcobblers/wod-wiki-core/testing';
import { getNotePublicationSummary } from '@bitcobblers/wod-wiki-engine';
import { Button } from '@bitcobblers/wod-wiki-ui/primitives';
import { NotePromotionSheet } from '@/components/organisms/notebook/NotePromotionSheet';
import { storage, storageService } from '@/hooks/useBrowserServices';
import { TEST_IDS } from '@/lib/testIds';
import { storyActions } from './testing/storyActions';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from './testing/workbench';

const NOTE_ID = 'note-clean-and-jerk-emom';
const SESSION_ID = 'sess-clean-and-jerk-emom';

const promotionWorld: DomainWorldInput = {
  propertyNotes: [
    {
      kind: 'effort',
      slug: 'clean-and-jerk',
      label: 'Clean & Jerk',
      aliases: ['clean and jerks'],
      baseAttributes: { met: 7.0, discipline: 'strength' },
    },
  ],
  notes: [
    {
      id: 'notebook/gym-wod',
      title: 'Gym WOD',
      rawContent: '---\ndescription: "Shared class programming"\n---\n\n# Gym WOD\n',
      notebookId: 'notebook/gym-wod',
      seedOrigin: 'user',
    },
    {
      id: NOTE_ID,
      title: 'Clean & Jerk EMOM',
      rawContent: '# Clean & Jerk EMOM\n\n```time\n(10) :60 EMOM\n  1 Clean & Jerk 155lb\n```\n',
      notebookIds: ['notebook/journal'],
    },
  ],
  sessions: [
    {
      id: SESSION_ID,
      noteId: NOTE_ID,
      startedAt: 1790323200000,
      durationMs: 600_000,
      origin: 'journal',
    },
  ],
};

function LivePromotionSheet({
  noteId,
  initialOpen = true,
  isReadOnlyFeedNote = false,
  onCloneRequest,
}: {
  noteId: string;
  initialOpen?: boolean;
  isReadOnlyFeedNote?: boolean;
  onCloneRequest?: () => void;
}) {
  const [open, setOpen] = useState(initialOpen);
  const [summary, setSummary] = useState<PublicationVisibilitySummary | null>(null);
  const [noteSessions, setNoteSessions] = useState<readonly Session[]>([]);

  useEffect(() => {
    setOpen(initialOpen);
  }, [initialOpen]);

  const reload = useCallback(async () => {
    setSummary(await getNotePublicationSummary(storage, noteId));
    setNoteSessions(await storageService.getSessionsForNote(noteId));
  }, [noteId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  if (!summary) return null;

  return (
    <div className="min-w-0 w-full overflow-x-hidden">
      <NotePromotionSheet
        open={open}
        onOpenChange={setOpen}
        noteId={noteId}
        storageInstance={storage}
        summary={summary}
        noteSessions={noteSessions}
        isReadOnlyFeedNote={isReadOnlyFeedNote}
        onRefresh={reload}
        onCloneRequest={onCloneRequest}
      />
    </div>
  );
}

interface NotePromotionWorkbenchArgs {
  open: boolean;
  isReadOnlyFeedNote: boolean;
}

function NotePromotionWorkbenchHarness({
  open: initialOpen,
  isReadOnlyFeedNote,
}: NotePromotionWorkbenchArgs) {
  const [open, setOpen] = useState(initialOpen);
  const [summary, setSummary] = useState<PublicationVisibilitySummary | null>(null);
  const [noteSessions, setNoteSessions] = useState<readonly Session[]>([]);
  const [cloneCount, setCloneCount] = useState(0);

  useEffect(() => {
    setOpen(initialOpen);
  }, [initialOpen]);

  const reload = useCallback(async () => {
    setSummary(await getNotePublicationSummary(storage, NOTE_ID));
    setNoteSessions(await storageService.getSessionsForNote(NOTE_ID));
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  return (
    <WorkbenchStage
      title="NotePromotionSheet"
      description="Many-to-many Notebook promotion, public visibility toggle, and per-session telemetry sharing."
      maxWidth="lg"
      className="overflow-x-hidden"
      toolbar={
        <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
          Open Promotion Sheet
        </Button>
      }
      footer={
        <StateBar
          items={[
            { label: 'open', value: String(open), tone: open ? 'primary' : 'default' },
            { label: 'visibility', value: summary?.visibility ?? 'loading' },
            { label: 'readOnlyFeed', value: String(isReadOnlyFeedNote) },
            { label: 'sessions', value: `${summary?.publicSessions ?? 0}/${noteSessions.length} public` },
            { label: 'clones', value: cloneCount },
          ]}
        />
      }
    >
      <p className="text-xs text-muted-foreground">
        Toggle <code>isReadOnlyFeedNote</code> or <code>open</code> in Controls to inspect owned promotion vs. upstream feed fork guidance.
      </p>
      {summary && (
        <NotePromotionSheet
          open={open}
          onOpenChange={setOpen}
          noteId={NOTE_ID}
          storageInstance={storage}
          summary={summary}
          noteSessions={noteSessions}
          isReadOnlyFeedNote={isReadOnlyFeedNote}
          onRefresh={reload}
          onCloneRequest={() => setCloneCount((c) => c + 1)}
        />
      )}
    </WorkbenchStage>
  );
}

const visibilityHeader = (visibility: PublicationVisibilitySummary['visibility']) =>
  `${visibility} · Journal stays private`;

const meta: Meta<NotePromotionWorkbenchArgs> = {
  title: '3. Organisms/Navigation, Streams & Dialogs/NotePromotionSheet',
  component: NotePromotionWorkbenchHarness,
  tags: ['autodocs'],
  parameters: {
    domainState: promotionWorld,
    layout: 'padded',
  },
  args: {
    open: true,
    isReadOnlyFeedNote: false,
  },
  argTypes: {
    open: { control: 'boolean', description: 'Whether the bottom/side promotion drawer is open' },
    isReadOnlyFeedNote: {
      control: 'boolean',
      description: 'Switch between user-owned promotion controls and read-only upstream feed fork controls',
    },
  },
};

export default meta;
type Story = StoryObj<NotePromotionWorkbenchArgs>;

export const Workbench: Story = {
  render: (args) => <NotePromotionWorkbenchHarness {...args} />,
};

function MatrixTriggerCard({
  label,
  isReadOnlyFeedNote,
}: {
  label: string;
  isReadOnlyFeedNote: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="min-w-0 w-full space-y-2">
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        {label}
      </Button>
      {open && (
        <LivePromotionSheet
          noteId={NOTE_ID}
          initialOpen={open}
          isReadOnlyFeedNote={isReadOnlyFeedNote}
          onCloneRequest={() => setOpen(false)}
        />
      )}
    </div>
  );
}

export const Matrix: Story = {
  parameters: { domainState: promotionWorld, controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="NotePromotionSheet Ownership Modes"
      description="Compare user-owned many-to-many notebook promotion against read-only feed fork guidance."
      columns={2}
    >
      <MatrixCell label="User-Owned Journal Note" meta="isReadOnlyFeedNote={false}" align="stretch">
        <MatrixTriggerCard label="Inspect Owned Promotion Sheet" isReadOnlyFeedNote={false} />
      </MatrixCell>
      <MatrixCell label="Read-Only Subscribed Feed Note" meta="isReadOnlyFeedNote={true}" align="stretch">
        <MatrixTriggerCard label="Inspect Read-Only Fork Sheet" isReadOnlyFeedNote />
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const PrivateJournalNote: Story = {
  tags: ['!dev'],
  parameters: { domainState: 'populatedJournal', layout: 'fullscreen', controls: { disable: true } },
  render: () => <LivePromotionSheet noteId="note-murph-memorial" />,
  play: async ({ canvasElement }) => {
    await storyActions.waitForHydrated(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    const sheet = await body.findByTestId('publication-pill-popover');
    await expect(within(sheet).getByText(visibilityHeader('Private'))).toBeVisible();
    await expect(within(sheet).getByText('0 of 1 shared')).toBeVisible();
    await expect(within(sheet).getByTestId('publication-session-toggle-sess-murph-2026-09-21')).not.toBeChecked();
  },
};

export const ReadOnlyFeedNoteClonePrompt: Story = {
  tags: ['!dev'],
  parameters: { domainState: 'readOnlyFeedNote', layout: 'fullscreen', controls: { disable: true } },
  render: () => {
    function ReadOnlyFeedStory() {
      const [cloneRequested, setCloneRequested] = useState(false);
      return (
        <div className="min-w-0 w-full overflow-x-hidden">
          <LivePromotionSheet
            noteId="seed-note-helen"
            isReadOnlyFeedNote
            onCloneRequest={() => setCloneRequested(true)}
          />
          {cloneRequested && <div data-testid="promotion-clone-requested">Clone requested</div>}
        </div>
      );
    }
    return <ReadOnlyFeedStory />;
  },
  play: async ({ canvasElement }) => {
    await storyActions.waitForHydrated(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    const sheet = await body.findByTestId('publication-pill-popover');
    const cloneButton = await within(sheet).findByTestId('promotion-clone-readonly-btn');
    await expect(within(sheet).queryByTestId('promotion-new-notebook-input')).toBeNull();
    await expect(
      within(sheet).getByText('No recorded Sessions yet. Sessions stay private unless opted in.'),
    ).toBeVisible();
    await userEvent.click(cloneButton);
    await waitFor(async () => {
      await expect(body.queryByTestId('publication-pill-popover')).toBeNull();
    });
    await expect(within(canvasElement).getByTestId('promotion-clone-requested')).toBeVisible();
  },
};

export const PromoteToPublishedNoteWithData: Story = {
  tags: ['!dev'],
  parameters: { domainState: promotionWorld, layout: 'fullscreen', controls: { disable: true } },
  render: () => <LivePromotionSheet noteId={NOTE_ID} />,
  play: async ({ canvasElement }) => {
    await storyActions.waitForHydrated(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    const sheet = await body.findByTestId('publication-pill-popover');

    await expect(within(sheet).getByText(visibilityHeader('Private'))).toBeVisible();
    const chip = await body.findByTestId('promotion-notebook-chip-notebook/gym-wod');
    await expect(within(chip).getByRole('checkbox', { name: /Gym WOD/i })).toHaveAttribute('aria-checked', 'false');
    await userEvent.click(within(chip).getByTestId('promotion-notebook-promote-gym-wod'));

    const publicToggle = await body.findByTestId('publication-notebook-public-toggle');
    await waitFor(() => expect(publicToggle).toBeEnabled());
    await expect(within(chip).getByRole('checkbox', { name: /Gym WOD/i })).toHaveAttribute('aria-checked', 'true');
    await expect(within(chip).getByTestId(`${TEST_IDS.PROMOTION_NOTEBOOK_REMOVE_PREFIX}gym-wod`)).toBeVisible();
    await waitFor(async () => {
      await expect((await getNotePublicationSummary(storage, NOTE_ID)).visibility).toBe('Private');
    });

    await userEvent.click(publicToggle);
    await waitFor(async () => {
      await expect(within(sheet).getByText(visibilityHeader('Published Note'))).toBeVisible();
    });
    await waitFor(async () => {
      const live = await getNotePublicationSummary(storage, NOTE_ID);
      await expect(live.visibility).toBe('Published Note');
      await expect(live.notebookPublic).toBe(true);
    });

    await waitFor(() => expect(body.getByTestId(`publication-session-toggle-${SESSION_ID}`)).toBeEnabled());
    await userEvent.click(body.getByTestId(`publication-session-toggle-${SESSION_ID}`));
    await waitFor(async () => {
      await expect(within(sheet).getByText(visibilityHeader('Published Note + Data'))).toBeVisible();
    });
    await waitFor(async () => {
      const live = await getNotePublicationSummary(storage, NOTE_ID);
      await expect(live.visibility).toBe('Published Note + Data');
      await expect(live.publicSessions).toBe(1);
    });
    await expect(body.getByTestId('publication-notebook-public-toggle')).toBeChecked();
    await expect(body.getByTestId(`publication-session-toggle-${SESSION_ID}`)).toBeChecked();
  },
};
