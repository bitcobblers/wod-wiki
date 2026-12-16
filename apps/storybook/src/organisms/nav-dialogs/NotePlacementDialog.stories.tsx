import { useEffect, useMemo, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import { Button } from '@bitcobblers/wod-wiki-ui/primitives';
import {
  NotePlacementDialog,
  type NotePlacementMode,
} from '@app/components/organisms/journal/NotePlacementDialog';
import type { IContentProvider } from '@/types/content-provider';
import type { HistoryRecord } from '@/types/history';
import { TEST_IDS } from '@/lib/testIds';
import { storyActions } from '../../testing/storyActions';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../../testing/workbench';

interface NotePlacementWorkbenchArgs {
  open: boolean;
  mode: NotePlacementMode;
  withExistingPlacements: boolean;
  withSourceLineage: boolean;
}

const SOURCE_CANDIDATE: HistoryRecord = {
  id: 'note-murph-memorial',
  title: 'Murph (Hero WOD)',
  createdAt: 1789977600000,
  updatedAt: 1789977600000,
  targetDate: 1789977600000,
  rawContent: '# Murph (Hero WOD)\n\n```time\n1 mi Run\n100 Pull-ups\n200 Push-ups\n300 Squats\n1 mi Run\n```',
  tags: ['hero', 'benchmark'],
  schemaVersion: 1,
  type: 'note',
};

function buildSampleEntry(withPlacements: boolean, withSource: boolean): HistoryRecord {
  return {
    id: 'note-c4d8e2a1-7b3f-4890-a51b-18f9e6123456',
    title: 'Morning Functional Triplet',
    createdAt: 1790236800000,
    updatedAt: 1790236800000,
    targetDate: 1790236800000,
    journalDate: withPlacements ? '2026-09-24' : undefined,
    placements: withPlacements
      ? [
          {
            pageId: 'page-2026-09-24',
            noteId: 'note-c4d8e2a1-7b3f-4890-a51b-18f9e6123456',
            date: '2026-09-24',
            position: 0,
            createdAt: 1790236800000,
          },
          {
            pageId: 'page-fall-block',
            noteId: 'note-c4d8e2a1-7b3f-4890-a51b-18f9e6123456',
            slug: 'fall-conditioning',
            position: 1,
            createdAt: 1790236800000,
          },
        ]
      : [],
    rawContent:
      '# Morning Functional Triplet\n\n```time\n5 Rounds\n  15 Kettlebell Swings 24 kg\n  12 Push-ups\n  9 Box Jumps 24 in\n```',
    tags: ['conditioning', 'kettlebell'],
    schemaVersion: 1,
    type: 'journal',
    sourceId: withSource ? SOURCE_CANDIDATE.id : undefined,
  };
}

function createMockContentProvider(
  getEntry: () => HistoryRecord,
  setEntry: (next: HistoryRecord) => void,
): IContentProvider {
  return {
    mode: 'history',
    capabilities: {
      canWrite: true,
      canDelete: true,
      canFilter: true,
      canMultiSelect: true,
      supportsHistory: true,
    },
    getRecords: async () => [getEntry(), SOURCE_CANDIDATE],
    getRecord: async (id) => (id === getEntry().id ? getEntry() : id === SOURCE_CANDIDATE.id ? SOURCE_CANDIDATE : null),
    saveRecord: async (input) => ({
      ...getEntry(),
      ...input,
      id: input.id ?? `note-saved-${Date.now()}`,
      createdAt: input.createdAt ?? Date.now(),
      updatedAt: Date.now(),
      schemaVersion: 1,
    }),
    cloneRecord: async () => ({
      ...getEntry(),
      id: `note-clone-${Date.now()}`,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }),
    updateRecord: async (_id, patch) => {
      const updated: HistoryRecord = {
        ...getEntry(),
        ...(patch.sourceId !== undefined ? { sourceId: patch.sourceId ?? undefined } : {}),
        updatedAt: Date.now(),
      };
      setEntry(updated);
      return updated;
    },
    deleteRecord: async () => {},
    addRecordPlacement: async (_id, target) => {
      const current = getEntry();
      const nextPlacement =
        'date' in target && target.date
          ? {
              pageId: `page-${target.date}`,
              noteId: current.id,
              date: target.date,
              position: current.placements?.length ?? 0,
              createdAt: Date.now(),
            }
          : {
              pageId: `page-${target.slug ?? 'named'}`,
              noteId: current.id,
              slug: target.slug,
              position: current.placements?.length ?? 0,
              createdAt: Date.now(),
            };
      const updated: HistoryRecord = {
        ...current,
        placements: [...(current.placements ?? []), nextPlacement],
      };
      setEntry(updated);
      return updated;
    },
    removeRecordPlacement: async (_id, pageId) => {
      const current = getEntry();
      const updated: HistoryRecord = {
        ...current,
        placements: (current.placements ?? []).filter((p) => p.pageId !== pageId),
      };
      setEntry(updated);
      return updated;
    },
    moveRecordPlacement: async (_id, fromPageId, target) => {
      const current = getEntry();
      const moved =
        'date' in target && target.date
          ? {
              pageId: `page-${target.date}`,
              noteId: current.id,
              date: target.date,
              position: 0,
              createdAt: Date.now(),
            }
          : {
              pageId: `page-${target.slug ?? 'named'}`,
              noteId: current.id,
              slug: target.slug,
              position: 0,
              createdAt: Date.now(),
            };
      const updated: HistoryRecord = {
        ...current,
        placements: (current.placements ?? []).map((p) => (p.pageId === fromPageId ? moved : p)),
      };
      setEntry(updated);
      return updated;
    },
    getPageRecords: async () => [getEntry()],
    getAttachments: async () => [],
    saveAttachment: async (_noteId, attachment) => ({
      ...attachment,
      id: attachment.id ?? 'att-1',
      noteId: getEntry().id,
      createdAt: Date.now(),
    }),
    deleteAttachment: async () => {},
  };
}

function NotePlacementWorkbenchHarness({
  open: initialOpen,
  mode,
  withExistingPlacements,
  withSourceLineage,
}: NotePlacementWorkbenchArgs) {
  const [open, setOpen] = useState(initialOpen);
  const [entry, setEntry] = useState<HistoryRecord>(() =>
    buildSampleEntry(withExistingPlacements, withSourceLineage),
  );
  const [lastEvent, setLastEvent] = useState('idle');

  useEffect(() => {
    setOpen(initialOpen);
  }, [initialOpen]);

  useEffect(() => {
    setEntry(buildSampleEntry(withExistingPlacements, withSourceLineage));
  }, [withExistingPlacements, withSourceLineage]);

  const provider = useMemo(
    () => createMockContentProvider(() => entry, setEntry),
    [entry],
  );

  return (
    <WorkbenchStage
      title="NotePlacementDialog"
      description="Manages many-to-many page placements, calendar schedules, source lineage, and independent note cloning."
      maxWidth="lg"
      toolbar={
        <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
          Open Placement Dialog
        </Button>
      }
      footer={
        <StateBar
          items={[
            { label: 'open', value: String(open), tone: open ? 'success' : 'default' },
            { label: 'mode', value: mode, tone: 'primary' },
            { label: 'placements', value: entry.placements?.length ?? 0 },
            { label: 'lastEvent', value: lastEvent },
          ]}
        />
      }
    >
      <p className="text-xs text-muted-foreground">
        Canonical route <code className="font-mono text-foreground">/note/{entry.id}</code> stays stable across every add, move, and remove placement operation.
      </p>
      <NotePlacementDialog
        open={open}
        onOpenChange={setOpen}
        entry={entry}
        mode={mode}
        provider={provider}
        onSaved={(updated) => {
          setEntry(updated);
          setLastEvent(`saved (${updated.placements?.length ?? 0} placements)`);
        }}
        onCloned={(cloned) => setLastEvent(`cloned -> ${cloned.title}`)}
      />
    </WorkbenchStage>
  );
}

type MatrixPreset = 'relationships-populated' | 'relationships-unplaced' | 'clone' | null;

function NotePlacementMatrixHarness() {
  const [preset, setPreset] = useState<MatrixPreset>(null);
  const [entry, setEntry] = useState<HistoryRecord>(() => buildSampleEntry(true, true));

  const provider = useMemo(
    () => createMockContentProvider(() => entry, setEntry),
    [entry],
  );

  const launch = (next: Exclude<MatrixPreset, null>) => {
    setEntry(buildSampleEntry(next !== 'relationships-unplaced', next === 'relationships-populated'));
    setPreset(next);
  };

  return (
    <>
      <VariantMatrix
        title="NotePlacementDialog — Placement & Clone Modes"
        description="Launch each dialog configuration to inspect page membership management, empty placement states, and cloning."
        columns={3}
      >
        <MatrixCell label="Relationships (Multi-Placed)" meta="mode='relationships'">
          <p className="text-xs text-muted-foreground">
            Note placed on both a calendar date and a named `/page/` with existing source lineage.
          </p>
          <Button size="sm" onClick={() => launch('relationships-populated')}>
            Open Relationships
          </Button>
        </MatrixCell>

        <MatrixCell label="Relationships (Unplaced)" meta="placements=[]">
          <p className="text-xs text-muted-foreground">
            Shows the empty placement state ready for first date or named-page assignment.
          </p>
          <Button size="sm" variant="secondary" onClick={() => launch('relationships-unplaced')}>
            Open Unplaced Note
          </Button>
        </MatrixCell>

        <MatrixCell label="Clone Mode" meta="mode='clone'">
          <p className="text-xs text-muted-foreground">
            Creates an independent copy seeded with the note&apos;s date without duplicating telemetry results.
          </p>
          <Button size="sm" variant="outline" onClick={() => launch('clone')}>
            Open Clone Dialog
          </Button>
        </MatrixCell>
      </VariantMatrix>

      {preset && (
        <NotePlacementDialog
          open
          onOpenChange={(next) => {
            if (!next) setPreset(null);
          }}
          entry={entry}
          mode={preset === 'clone' ? 'clone' : 'relationships'}
          provider={provider}
        />
      )}
    </>
  );
}

const meta: Meta<typeof NotePlacementDialog> = {
  title: '3. Organisms/Navigation, Streams & Dialogs/NotePlacementDialog',
  component: NotePlacementDialog,
  tags: ['autodocs'],
  parameters: {
    domainState: 'populatedJournal',
    layout: 'padded',
  },
};

export default meta;

export const Workbench: StoryObj<NotePlacementWorkbenchArgs> = {
  args: {
    open: true,
    mode: 'relationships',
    withExistingPlacements: true,
    withSourceLineage: true,
  },
  argTypes: {
    open: {
      control: 'boolean',
      description: 'Controls visibility of the placement sheet',
    },
    mode: {
      control: 'inline-radio',
      options: ['relationships', 'clone'],
      description: 'Switches between managing page placements/lineage and cloning the note',
    },
    withExistingPlacements: {
      control: 'boolean',
      description: 'Populates sample date and named-page placements on the entry',
    },
    withSourceLineage: {
      control: 'boolean',
      description: 'Prefills a source note reference in the lineage field',
    },
  },
  render: (args) => <NotePlacementWorkbenchHarness {...args} />,
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => <NotePlacementMatrixHarness />,
};

export const SuggestedSlugAndCancel: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => (
    <NotePlacementWorkbenchHarness
      open
      mode="relationships"
      withExistingPlacements
      withSourceLineage={false}
    />
  ),
  play: async ({ canvasElement }) => {
    await storyActions.waitForHydrated(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    const suggestBtn = await body.findByTestId('note-placement-suggest-slug');
    await userEvent.click(suggestBtn);
    const slugInput = body.getByTestId(TEST_IDS.PLACEMENT_SLUG_INPUT);
    await expect(slugInput).toHaveValue('morning-functional-triplet');
    const cancelBtn = body.getByRole('button', { name: 'Cancel' });
    await userEvent.click(cancelBtn);
  },
};
