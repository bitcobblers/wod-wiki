/**
 * Components / Cast / Chromecast Library & Views
 *
 * Interactive 16:9 (1920×1080) Chromecast TV receiver views for multi-level
 * remote library browsing, block selection, and workout completion review:
 *  - Level 1: Subscribed notebooks grid + live Focus Inspector
 *  - Level 2: Drilled-in notebook list with sort cycle, runnable/tag filters,
 *    24-item pagination, aligned `WodBlockCard` live preview, and contextual
 *    Year / Month / 2-column A–Z jump rails
 *  - Level 3: Block selector (`ReceiverPreviewPanel`) with aligned `WodBlockCard`
 *  - Level 4: Workout summary (`ReceiverReviewPanel`)
 *  - End-to-End Interactive Remote Flow (`Level 1 ↔ Level 2 ↔ Level 3`)
 */
import React, { useEffect, useMemo, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  CornerDownLeft,
  Undo2,
} from 'lucide-react';
import { ReceiverLibraryPanel } from '@/panels/library-panel-chromecast';
import { ReceiverPreviewPanel } from '@/panels/preview-panel-chromecast';
import { ReceiverReviewPanel } from '@/panels/review-panel-chromecast';
import { useSpatialNavigation } from '@/hooks/useSpatialNavigation';
import {
  buildNotebookBrowseState,
  defaultLibrarySortForNotes,
  type CastLibraryNoteInput,
  type CastLibraryQuery,
} from '@/services/cast/rpc/castLibraryModel';
import type {
  LibraryBrowseEventPayload,
  RpcLibraryEntry,
  RpcLibraryState,
  WorkbenchDisplayState,
} from '@/services/cast/rpc/RpcMessages';

const ARCHIVE_WODS = [
  {
    name: 'Threshold Engine',
    tags: ['metcon', 'erg'],
    body: '20:00 EMOM\n  + 18/14 Cal Row\n  + 12 Burpees Over Erg\n  + 200m Run',
  },
  {
    name: 'Heavy Front Squat',
    tags: ['strength', 'barbell'],
    body: '12:00 Cap\n  5-5-3-3-1 Front Squat 225lb\n  *:90 Rest',
  },
  {
    name: 'Barbell Cycling Sprint',
    tags: ['metcon', 'barbell'],
    body: '(5)\n  10 Power Cleans 155lb\n  10 Shoulder-to-Overhead 155lb\n  :45 Rest',
  },
  {
    name: 'Gymnastics Capacity',
    tags: ['gymnastics', 'conditioning'],
    body: 'AMRAP 15\n  8 Chest-to-Bar Pull-ups\n  12 Ring Dips\n  40 Double-Unders',
  },
  {
    name: 'Aerobic Threshold',
    tags: ['erg', 'conditioning'],
    body: '(4)\n  500m Row\n  25 Kettlebell Swings 24kg\n  1:00 Rest',
  },
] as const;

function buildOpenArchiveNotes(): CastLibraryNoteInput[] {
  const notes: CastLibraryNoteInput[] = [];
  for (let idx = 240; idx >= 1; idx -= 1) {
    const year = 2018 + Math.floor(((idx - 1) / 240) * 9);
    const month = ((idx * 3) % 12) + 1;
    const day = ((idx * 7) % 27) + 1;
    const date = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const tpl = ARCHIVE_WODS[idx % ARCHIVE_WODS.length]!;
    const isReferenceOnly = idx % 5 === 0;
    const rawContent = isReferenceOnly
      ? `# Coaching Notes #${idx}\n\nMobility and pacing notes for week ${(idx % 8) + 1}.`
      : `# ${tpl.name} #${idx}\n\n\`\`\`time\n${tpl.body}\n\`\`\`\n`;
    notes.push({
      id: `archive-${idx}`,
      title: `${tpl.name} #${idx}`,
      href: `/notebook/crossfit-open-archive/${date}/session-${idx}`,
      date,
      createdAt: Date.parse(`${date}T12:00:00Z`),
      tags: [...tpl.tags],
      rawContent,
    });
  }
  return notes;
}

const GIRLS_WODS: ReadonlyArray<{ title: string; tags: string[]; script: string }> = [
  {
    title: 'Annie',
    tags: ['benchmark', 'gymnastics'],
    script: '50-40-30-20-10\n  Double-Unders\n  Sit-ups',
  },
  {
    title: 'Barbara',
    tags: ['benchmark', 'bodyweight'],
    script: '(5)\n  20 Pull-ups\n  30 Push-ups\n  40 Sit-ups\n  50 Air Squats\n  *3:00 Rest',
  },
  {
    title: 'Chelsea',
    tags: ['benchmark', 'emom'],
    script: '(30) :60 EMOM\n  5 Pull-ups\n  10 Push-ups\n  15 Air Squats',
  },
  {
    title: 'Cindy',
    tags: ['benchmark', 'amrap'],
    script: 'AMRAP 20\n  5 Pull-ups\n  10 Push-ups\n  15 Air Squats',
  },
  {
    title: 'Diane',
    tags: ['benchmark', 'barbell'],
    script: '21-15-9\n  Deadlifts 225lb\n  Handstand Push-ups',
  },
  {
    title: 'Elizabeth',
    tags: ['benchmark', 'barbell'],
    script: '21-15-9\n  Cleans 135lb\n  Ring Dips',
  },
  {
    title: 'Fran',
    tags: ['benchmark', 'sprint'],
    script: '21-15-9\n  Thrusters 95lb\n  Pull-ups',
  },
  {
    title: 'Grace',
    tags: ['benchmark', 'barbell'],
    script: '10:00 Cap\n  30 Clean & Jerks 135lb',
  },
  {
    title: 'Helen',
    tags: ['benchmark', 'metcon'],
    script: '(3)\n  400m Run\n  21 Kettlebell Swings 24kg\n  12 Pull-ups',
  },
  {
    title: 'Isabel',
    tags: ['benchmark', 'olympic'],
    script: '10:00 Cap\n  30 Snatches 135lb',
  },
  {
    title: 'Jackie',
    tags: ['benchmark', 'metcon'],
    script: '1000m Row\n50 Thrusters 45lb\n30 Pull-ups',
  },
  {
    title: 'Karen',
    tags: ['benchmark', 'monostructural'],
    script: '15:00 Cap\n  150 Wall Balls 20lb',
  },
  {
    title: 'Kelly',
    tags: ['benchmark', 'metcon'],
    script: '(5)\n  400m Run\n  30 Box Jumps\n  30 Wall Balls 20lb',
  },
  {
    title: 'Murph',
    tags: ['hero', 'benchmark'],
    script: '1000m Run\n100 Pull-ups\n200 Push-ups\n300 Air Squats\n1000m Run',
  },
  {
    title: 'Nancy',
    tags: ['benchmark', 'barbell'],
    script: '(5)\n  400m Run\n  15 Overhead Squats 95lb',
  },
];

function buildGirlsNotes(): CastLibraryNoteInput[] {
  return GIRLS_WODS.map((wod, idx) => ({
    id: `girl-${wod.title.toLowerCase()}`,
    title: wod.title,
    href: `/notebook/girls/${wod.title.toLowerCase()}`,
    createdAt: 1700000000000 + idx * 1000,
    tags: wod.tags,
    rawContent: `# ${wod.title}\n\n\`\`\`time\n${wod.script}\n\`\`\`\n`,
  }));
}

function buildJournalNotes(): CastLibraryNoteInput[] {
  const entries: CastLibraryNoteInput[] = [];
  for (let m = 12; m >= 1; m -= 1) {
    for (let k = 1; k <= 2; k += 1) {
      const day = k === 1 ? '06' : '19';
      const date = `2026-${String(m).padStart(2, '0')}-${day}`;
      const tpl = ARCHIVE_WODS[(m + k) % ARCHIVE_WODS.length]!;
      entries.push({
        id: `journal-${m}-${k}`,
        title: `${tpl.name} — ${date}`,
        href: `/journal/${date}`,
        date,
        createdAt: Date.parse(`${date}T08:00:00Z`),
        tags: [...tpl.tags],
        rawContent: `# ${tpl.name}\n\n\`\`\`time\n${tpl.body}\n\`\`\`\n`,
      });
    }
  }
  return entries;
}

const ARCHIVE_NOTES = buildOpenArchiveNotes();
const GIRLS_NOTES = buildGirlsNotes();
const JOURNAL_NOTES = buildJournalNotes();

const NOTEBOOK_ENTRIES: RpcLibraryEntry[] = [
  {
    notebookId: 'journal',
    title: 'Training Journal',
    href: '/journal',
    itemCount: JOURNAL_NOTES.length,
    runnableCount: JOURNAL_NOTES.length,
    sourceLabel: 'Journal',
    origin: 'user',
    firstDate: '2026-01-06',
    latestDate: '2026-12-19',
    description: 'Daily logged training notes, scheduled blocks, and session benchmarks.',
    previewTitles: JOURNAL_NOTES.slice(0, 4).map((n) => n.title),
  },
  {
    notebookId: 'crossfit-open-archive',
    title: 'CrossFit Open Archive',
    href: '/notebook/crossfit-open-archive',
    itemCount: ARCHIVE_NOTES.length,
    runnableCount: 192,
    sourceLabel: 'CrossFit Feed',
    origin: 'feed',
    firstDate: '2018-01-04',
    latestDate: '2026-12-22',
    categories: ['conditioning'],
    description: '240 multi-year workouts with runnable scripts, conditioning EMOMs, and strength sessions.',
    previewTitles: ARCHIVE_NOTES.slice(0, 4).map((n) => n.title),
  },
  {
    notebookId: 'girls',
    title: 'The Girls Benchmarks',
    href: '/notebook/girls',
    itemCount: GIRLS_NOTES.length,
    runnableCount: GIRLS_NOTES.length,
    sourceLabel: 'Core Benchmarks',
    origin: 'core',
    categories: ['benchmarks'],
    description: 'Classic named CrossFit benchmarks sorted alphabetically with 2-column A–Z jump navigation.',
    previewTitles: ['Annie', 'Barbara', 'Chelsea', 'Cindy'],
  },
  {
    notebookId: 'olympic-lifting',
    title: 'Olympic Lifting Cycles',
    href: '/notebook/olympic-lifting',
    itemCount: 18,
    runnableCount: 12,
    sourceLabel: 'Coach Feed',
    origin: 'feed',
    firstDate: '2026-06-01',
    latestDate: '2026-11-28',
    categories: ['strength'],
    description: 'Snatch and Clean & Jerk complexes, tempo pulls, and EMOM technical work.',
    previewTitles: ['10:00 Snatch EMOM', 'Clean Pull + Squat Clean', 'Pause Jerk Doubles'],
  },
];

const NOTEBOOK_NOTES_BY_ID: Record<string, CastLibraryNoteInput[]> = {
  journal: JOURNAL_NOTES,
  'crossfit-open-archive': ARCHIVE_NOTES,
  girls: GIRLS_NOTES,
  'olympic-lifting': ARCHIVE_NOTES.slice(0, 18),
};

function makeState(
  activeNotebookId: string | null,
  query?: Partial<CastLibraryQuery>,
): RpcLibraryState {
  if (!activeNotebookId) {
    return {
      type: 'rpc-library-state',
      view: 'notebooks',
      entries: NOTEBOOK_ENTRIES,
      activeNotebook: null,
    };
  }
  const entry =
    NOTEBOOK_ENTRIES.find((e) => e.notebookId === activeNotebookId) ?? NOTEBOOK_ENTRIES[0]!;
  const notes = NOTEBOOK_NOTES_BY_ID[entry.notebookId] ?? [];
  const fullQuery: CastLibraryQuery = {
    sort: query?.sort ?? defaultLibrarySortForNotes(notes),
    filter: query?.filter ?? { runnableOnly: false, tag: null, jump: null },
    offset: query?.offset ?? 0,
    limit: query?.limit,
  };
  return {
    type: 'rpc-library-state',
    view: 'notebook',
    entries: NOTEBOOK_ENTRIES,
    activeNotebook: buildNotebookBrowseState({
      notebook: entry,
      notes,
      query: fullQuery,
    }),
  };
}

function TvStage({
  library,
  initialFocusId,
  onOpenNotebook,
  onLibraryBrowse,
}: {
  library: RpcLibraryState;
  initialFocusId: string;
  onOpenNotebook?: (href: string) => void;
  onLibraryBrowse?: (payload: LibraryBrowseEventPayload) => void;
}) {
  const { focusedId, getFocusProps, reset } = useSpatialNavigation({
    enabled: true,
    initialFocusId,
  });

  useEffect(() => {
    reset(initialFocusId);
  }, [initialFocusId, reset]);

  return (
    <div className="h-screen w-full overflow-hidden bg-background">
      <ReceiverLibraryPanel
        library={library}
        focusedId={focusedId}
        getFocusProps={getFocusProps}
        onOpenNotebook={onOpenNotebook ?? (() => {})}
        onLibraryBrowse={onLibraryBrowse}
      />
    </div>
  );
}

const PREVIEW_DATA: NonNullable<WorkbenchDisplayState['previewData']> = {
  title: 'Friday Benchmark Session',
  blocks: [
    {
      id: 'block-warmup',
      title: 'General Warm-Up',
      dialect: 'time',
      timerHint: '6:00',
      statementCount: 3,
      contentPreview: '6:00 EMOM\n  10 Kettlebell Swings 16kg\n  10 Air Squats\n  :30 Rest',
    },
    {
      id: 'block-fran',
      title: 'Fran (Rx)',
      dialect: 'time',
      timerHint: '8:00',
      statementCount: 3,
      contentPreview: '21-15-9\n  Thrusters 95lb\n  Pull-ups',
    },
    {
      id: 'block-cooldown',
      title: 'Accessory Strength Log',
      dialect: 'log',
      statementCount: 2,
      contentPreview: '3x10 Weighted Ring Rows\n3x30s Hollow Hold',
    },
  ],
};

function PreviewTvStage({
  onBlockSelect,
  onBack,
}: {
  onBlockSelect?: (blockId: string, index: number) => void;
  onBack?: () => void;
}) {
  const { getFocusProps } = useSpatialNavigation({
    enabled: true,
    initialFocusId: 'preview-block-0',
  });

  return (
    <div className="h-screen w-full overflow-hidden bg-background">
      <ReceiverPreviewPanel
        previewData={PREVIEW_DATA}
        getFocusProps={getFocusProps}
        backLabel="The Girls Benchmarks"
        onBack={onBack}
        onBlockSelect={onBlockSelect}
      />
    </div>
  );
}

function ReviewTvStage({ onDismiss }: { onDismiss?: () => void }) {
  const { getFocusProps } = useSpatialNavigation({
    enabled: true,
    initialFocusId: 'btn-dismiss',
  });

  return (
    <div className="h-screen w-full overflow-hidden bg-background">
      <ReceiverReviewPanel
        reviewData={{
          totalDurationMs: 245_000,
          completedSegments: 6,
          rows: [
            { label: 'Total Time', value: '04:05' },
            { label: 'Reps', value: '90' },
          ],
        }}
        analyticsSummary={{
          totalDurationMs: 245_000,
          completedSegments: 6,
          projections: [
            { name: 'Reps', value: 90, unit: 'reps', metricType: 'rep' },
            { name: 'Volume', value: 4275, unit: 'lb', metricType: 'volume' },
            { name: 'Distance', value: 1200, unit: 'm', metricType: 'distance' },
            { name: 'Average Load', value: 95, unit: 'lb', metricType: 'load' },
          ],
        }}
        getFocusProps={getFocusProps}
        onDismiss={onDismiss}
      />
    </div>
  );
}

function sendRemoteKey(key: string) {
  document.dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
  );
}

function InteractiveRemoteHarness({
  showRemoteOverlay = true,
}: {
  showRemoteOverlay?: boolean;
}) {
  const [activeNotebookId, setActiveNotebookId] = useState<string | null>(null);
  const [queries, setQueries] = useState<Record<string, CastLibraryQuery>>({});
  const [selectedNoteTitle, setSelectedNoteTitle] = useState<string | null>(null);

  const libraryState = useMemo(() => {
    if (!activeNotebookId) return makeState(null);
    return makeState(activeNotebookId, queries[activeNotebookId]);
  }, [activeNotebookId, queries]);

  const navInitialId = selectedNoteTitle
    ? 'preview-block-0'
    : activeNotebookId
      ? 'lib-note-0'
      : 'library-0';

  const { focusedId, getFocusProps, reset } = useSpatialNavigation({
    enabled: true,
    initialFocusId: navInitialId,
  });

  useEffect(() => {
    reset(navInitialId);
  }, [navInitialId, reset]);

  const handleBrowse = (payload: LibraryBrowseEventPayload) => {
    switch (payload.action) {
      case 'open-notebook':
        if (payload.notebookId) {
          setSelectedNoteTitle(null);
          setActiveNotebookId(payload.notebookId);
        }
        return;
      case 'list-notebooks':
        setSelectedNoteTitle(null);
        setActiveNotebookId(null);
        return;
      case 'set-query':
        if (!payload.notebookId) return;
        setQueries((prev) => {
          const targetId = payload.notebookId!;
          const notes = NOTEBOOK_NOTES_BY_ID[targetId] ?? [];
          const current = prev[targetId] ?? {
            sort: defaultLibrarySortForNotes(notes),
            filter: { runnableOnly: false, tag: null, jump: null },
            offset: 0,
          };
          return {
            ...prev,
            [targetId]: {
              sort: payload.sort ?? current.sort,
              filter: payload.filter ?? current.filter,
              offset: payload.offset ?? 0,
            },
          };
        });
        return;
      case 'open-note':
        if (payload.href) {
          const matched = Object.values(NOTEBOOK_NOTES_BY_ID)
            .flat()
            .find((n) => n.href === payload.href);
          setSelectedNoteTitle(matched?.title ?? 'Workout');
        }
        return;
      case 'back':
        if (selectedNoteTitle) {
          setSelectedNoteTitle(null);
        } else {
          setActiveNotebookId(null);
        }
        return;
    }
  };

  const activeEntry = NOTEBOOK_ENTRIES.find((e) => e.notebookId === activeNotebookId);

  return (
    <div className="relative h-screen w-full overflow-hidden bg-background">
      {selectedNoteTitle ? (
        <ReceiverPreviewPanel
          previewData={{
            title: selectedNoteTitle,
            blocks: PREVIEW_DATA.blocks,
          }}
          getFocusProps={getFocusProps}
          backLabel={activeEntry?.title ?? 'Library'}
          onBack={() => setSelectedNoteTitle(null)}
          onBlockSelect={() => {}}
        />
      ) : (
        <ReceiverLibraryPanel
          library={libraryState}
          focusedId={focusedId}
          getFocusProps={getFocusProps}
          onOpenNotebook={() => {}}
          onLibraryBrowse={handleBrowse}
        />
      )}

      {showRemoteOverlay && (
        <div
          aria-label="Chromecast remote overlay"
          className="fixed bottom-5 right-5 z-30 flex items-center gap-2 rounded-2xl border border-border bg-card/95 px-3 py-2.5 shadow-lg"
        >
          <button
            type="button"
            aria-label="Remote Up"
            onClick={() => sendRemoteKey('ArrowUp')}
            className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-border bg-muted text-foreground hover:border-primary/60"
          >
            <ArrowUp className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="Remote Down"
            onClick={() => sendRemoteKey('ArrowDown')}
            className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-border bg-muted text-foreground hover:border-primary/60"
          >
            <ArrowDown className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="Remote Left"
            onClick={() => sendRemoteKey('ArrowLeft')}
            className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-border bg-muted text-foreground hover:border-primary/60"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="Remote Right"
            onClick={() => sendRemoteKey('ArrowRight')}
            className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-border bg-muted text-foreground hover:border-primary/60"
          >
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="Remote Select"
            onClick={() => sendRemoteKey('Enter')}
            className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg bg-primary px-2.5 text-xs font-semibold text-primary-foreground"
          >
            <CornerDownLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Select</span>
          </button>
          <button
            type="button"
            aria-label="Remote Back"
            onClick={() => handleBrowse({ action: 'back' })}
            className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-border bg-muted px-2.5 text-xs font-semibold text-foreground hover:border-primary/60"
          >
            <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Back</span>
          </button>
        </div>
      )}
    </div>
  );
}

const meta: Meta<{
  showRemoteOverlay?: boolean;
  onOpenNotebook?: (href: string) => void;
  onLibraryBrowse?: (payload: LibraryBrowseEventPayload) => void;
  onBlockSelect?: (blockId: string, index: number) => void;
  onBack?: () => void;
  onDismiss?: () => void;
}> = {
  title: 'Components/Cast/Chromecast Library & Views',
  globals: { theme: 'dark' },
  parameters: {
    layout: 'fullscreen',
    viewport: { defaultViewport: 'chromecastTv' },
  },
  args: {
    showRemoteOverlay: true,
    onOpenNotebook: fn(),
    onLibraryBrowse: fn(),
    onBlockSelect: fn(),
    onBack: fn(),
    onDismiss: fn(),
  },
};

export default meta;
type Story = StoryObj<typeof meta>;

export const Level1SubscribedNotebooks: Story = {
  render: (args) => (
    <TvStage
      library={makeState(null)}
      initialFocusId="library-0"
      onOpenNotebook={args.onOpenNotebook}
      onLibraryBrowse={args.onLibraryBrowse}
    />
  ),
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('4 subscribed')).toBeVisible();
    const openArchiveCard = canvas.getByRole('button', { name: /CrossFit Open Archive/ });
    await userEvent.click(openArchiveCard);
    await expect(args.onLibraryBrowse).toHaveBeenCalledWith({
      action: 'open-notebook',
      notebookId: 'crossfit-open-archive',
      href: '/notebook/crossfit-open-archive',
    });
  },
};

export const Level2LargeArchive: Story = {
  render: (args) => (
    <TvStage
      library={makeState('crossfit-open-archive')}
      initialFocusId="lib-note-0"
      onOpenNotebook={args.onOpenNotebook}
      onLibraryBrowse={args.onLibraryBrowse}
    />
  ),
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('Showing 1–24 of 240')).toBeVisible();
    await expect(canvas.getByText('Sort: Newest')).toBeVisible();

    await userEvent.click(canvas.getByText('Runnable only'));
    await expect(args.onLibraryBrowse).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'set-query',
        notebookId: 'crossfit-open-archive',
        filter: expect.objectContaining({ runnableOnly: true }),
      }),
    );

    await userEvent.click(canvas.getByText('2022'));
    await expect(args.onLibraryBrowse).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'set-query',
        notebookId: 'crossfit-open-archive',
        filter: expect.objectContaining({ jump: '2022' }),
      }),
    );
  },
};

export const Level2BenchmarksAZ: Story = {
  render: (args) => (
    <TvStage
      library={makeState('girls')}
      initialFocusId="lib-note-6"
      onOpenNotebook={args.onOpenNotebook}
      onLibraryBrowse={args.onLibraryBrowse}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('Sort: A–Z')).toBeVisible();
    await waitFor(async () => {
      await expect(canvas.getByRole('heading', { name: 'Fran' })).toBeVisible();
    });
    await expect(canvasElement.querySelector('[data-metric-type="rounds"]')?.textContent).toBe('21-15-9');
  },
};

export const Level2SingleYearMonths: Story = {
  render: (args) => (
    <TvStage
      library={makeState('journal')}
      initialFocusId="lib-note-0"
      onOpenNotebook={args.onOpenNotebook}
      onLibraryBrowse={args.onLibraryBrowse}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('heading', { name: 'Training Journal' })).toBeVisible();
    await expect(canvas.getByRole('navigation', { name: 'Quick jump' })).toBeVisible();
    await expect(canvas.getByText('Nov')).toBeVisible();
  },
};

export const Level2FilteredEmpty: Story = {
  render: (args) => (
    <TvStage
      library={makeState('crossfit-open-archive', {
        filter: { runnableOnly: true, tag: 'nonexistent', jump: null },
      })}
      initialFocusId="lib-empty-clear"
      onOpenNotebook={args.onOpenNotebook}
      onLibraryBrowse={args.onLibraryBrowse}
    />
  ),
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('No notes match the active filters.')).toBeVisible();
    await userEvent.click(canvas.getByText('Clear filters'));
    await expect(args.onLibraryBrowse).toHaveBeenCalledWith({
      action: 'set-query',
      notebookId: 'crossfit-open-archive',
      sort: 'newest',
      filter: { runnableOnly: false, tag: null, jump: null },
      offset: 0,
    });
  },
};

export const Level3WorkoutPreview: Story = {
  render: (args) => (
    <PreviewTvStage onBlockSelect={args.onBlockSelect} onBack={args.onBack} />
  ),
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('heading', { name: 'Friday Benchmark Session' })).toBeVisible();
    await expect(canvas.getByText('General Warm-Up')).toBeVisible();
    await expect(canvas.getByText('Fran (Rx)')).toBeVisible();
    await expect(canvas.getByText('Accessory Strength Log')).toBeVisible();

    await userEvent.click(canvas.getByText('Fran (Rx)'));
    await expect(args.onBlockSelect).toHaveBeenCalledWith('block-fran', 1);

    await userEvent.click(canvas.getByRole('button', { name: 'The Girls Benchmarks' }));
    await expect(args.onBack).toHaveBeenCalledTimes(1);
  },
};

export const Level4WorkoutReview: Story = {
  render: (args) => <ReviewTvStage onDismiss={args.onDismiss} />,
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('heading', { name: 'Workout Complete' })).toBeVisible();
    await expect(canvas.getByText('Total Reps')).toBeVisible();
    await expect(canvas.getByText('Total Volume')).toBeVisible();

    await userEvent.click(canvas.getByRole('button', { name: 'Dismiss' }));
    await expect(args.onDismiss).toHaveBeenCalledTimes(1);
  },
};

export const InteractiveRemoteFlow: Story = {
  render: (args) => (
    <InteractiveRemoteHarness showRemoteOverlay={args.showRemoteOverlay ?? true} />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    // Start at Level 1: Subscribed Notebooks
    await expect(canvas.getByText('4 subscribed')).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: /The Girls Benchmarks/ }));

    // Land in Level 2: The Girls Benchmarks sorted A-Z
    await waitFor(async () => {
      await expect(canvas.getByText('Sort: A–Z')).toBeVisible();
    });
    await userEvent.click(canvas.getByRole('button', { name: /^Fran\b/ }));

    // Land in Level 3: Block selector with aligned WodBlockCard blocks
    await waitFor(async () => {
      await expect(canvas.getByText('Select a workout block to start')).toBeVisible();
    });

    // Back -> Level 2 -> Back -> Level 1
    await userEvent.click(canvas.getByRole('button', { name: 'Remote Back' }));
    await waitFor(async () => {
      await expect(canvas.getByText('Sort: A–Z')).toBeVisible();
    });
    await userEvent.click(canvas.getByRole('button', { name: 'Remote Back' }));
    await waitFor(async () => {
      await expect(canvas.getByText('4 subscribed')).toBeVisible();
    });
  },
};
