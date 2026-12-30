import { afterEach, describe, expect, it, spyOn } from 'bun:test';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { RowsRun } from '@bitcobblers/wod-wiki-wql';
import type { ScriptBlock, Sessions } from '@/components/Editor/types';
import {
  InMemoryStorage,
  resetStorageForTesting,
  setStorageForTesting,
  storageService,
} from '@/hooks/useBrowserServices';
import { FullscreenTimer, findMatchingVaultDashboards } from './FullscreenTimer';
import { WodOverlayHost, resetToastDedupeForTests, dismissToast } from '@bitcobblers/wod-wiki-ui/primitives';

const initialized: ScriptBlock[] = [];
// Slot stand-ins: the spy records which block reached the runtime surface;
// cast/audio controls are inert here (the real ones own cast transports).
const RuntimePanelSpy = ({ block }: { block: ScriptBlock }) => {
  initialized.push(block);
  return <div aria-label="Running saved workout">{block.content}</div>;
};
const slots = {
  RuntimePanelSlot: RuntimePanelSpy,
  CastButtonSlot: () => null,
  AudioToggleSlot: () => null,
};

const draft: ScriptBlock = { id: 'occurrence', content: 'mutable draft', dialect: 'time', startLine: 0, endLine: 2, state: 'idle', widgetIds: {}, version: 1, createdAt: 0 };
const pinned: ScriptBlock = { ...draft, content: '10 Pushups', dialect: 'log', sport: 'crossfit', version: 2 };
afterEach(() => {
  cleanup();
  initialized.length = 0;
  dismissToast();
  resetToastDedupeForTests();
});

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="timer-router-location">{location.pathname}</output>;
}

function makeCompletedRun(): RowsRun {
  return {
    resultId: 'res-fran-99',
    noteId: 'note-fran-1',
    timestamp: 1_735_689_600_000,
    durationMs: 185_000,
    events: [
      {
        id: 'ev-1',
        resultId: 'res-fran-99',
        noteId: 'note-fran-1',
        timestamp: 1_735_689_600_000,
        grain: 'event',
        outputType: 'segment',
        effortSlug: 'thruster',
        blockContentId: 'blk-fran',
        sourceBlockKey: 'seg-1',
        timeSpan: { started: 1_735_689_600_000, ended: 1_735_689_690_000 },
        metrics: [
          { type: 'effort', value: 'thruster', image: 'Thrusters', origin: 'parser' },
          { type: 'rep', value: 21, unit: 'reps', origin: 'runtime' },
          { type: 'resistance', value: 45, unit: 'kg', origin: 'parser' },
        ],
      },
    ],
    summary: {
      elapsedMs: 185_000,
      totalReps: 21,
      totalVolume: 945,
      volumeUnit: 'kg',
      totalDistance: 0,
      roundsCompleted: 3,
      splitCount: 1,
      efforts: ['thruster', 'pull-up'],
      blockContentId: 'blk-fran',
      noteTitle: 'Fran Benchmark',
      notebooks: ['notebook/benchmarks'],
      completed: true,
    },
  } as unknown as RowsRun;
}

describe('saved runtime start gate', () => {
  it('does not initialize the runtime until persistence returns the frozen saved block', async () => {
    const gate = Promise.withResolvers<ScriptBlock>();
    render(<FullscreenTimer block={draft} prepareRun={() => gate.promise} onClose={() => {}} autoStart {...slots} />);
    expect(screen.getByRole('status').textContent).toContain('Saving workout before starting');
    expect(initialized).toEqual([]);
    gate.resolve(pinned);
    await waitFor(() => expect(screen.getByLabelText('Running saved workout').textContent).toBe('10 Pushups'));
    expect(initialized.every(block => block === pinned)).toBe(true);
    expect(initialized.some(block => block === draft)).toBe(false);
  });

  it('keeps a failed start outside the runtime and retries through persistence', async () => {
    let attempts = 0;
    render(<FullscreenTimer block={draft} prepareRun={async () => {
      if (++attempts === 1) throw new Error('Stale source revision');
      return pinned;
    }} onClose={() => {}} autoStart {...slots} />);
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Stale source revision'));
    expect(initialized).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Retry start' }));
    await waitFor(() => expect(screen.getByLabelText('Running saved workout').textContent).toBe('10 Pushups'));
    expect(attempts).toBe(2);
    expect(initialized.every(block => block === pinned)).toBe(true);
  });

  it('renders exactly one Stop Session control between dialog header and timer body', async () => {
    const StopBodySlot = () => <button type="button" title="Stop Session">Stop</button>;
    render(
      <FullscreenTimer
        block={pinned}
        onClose={() => {}}
        prepareRun={async () => pinned}
        RuntimePanelSlot={StopBodySlot}
        CastButtonSlot={() => null}
        AudioToggleSlot={() => null}
      />,
    );
    await waitFor(() => expect(screen.getAllByTitle('Stop Session').length).toBe(1));
  });

  it('emits page_view and runtime_dialog_loaded when the runtime dialog mounts', () => {
    const events: Array<{ name: string; payload?: unknown }> = [];
    window.gtag = (cmd, name, payload) => {
      if (cmd === 'event') events.push({ name: name as string, payload });
    };
    const blockWithLabel: ScriptBlock = { ...pinned, label: 'Hero WOD' };
    render(<FullscreenTimer block={blockWithLabel} onClose={() => {}} {...slots} />);

    expect(document.title).toBe('Wod.Wiki - Workout Timer: Hero WOD');
    const pageView = events.find(e => e.name === 'page_view');
    expect(pageView).toBeDefined();
    expect(pageView?.payload).toMatchObject({
      page_title: 'Wod.Wiki - Workout Timer: Hero WOD',
      page_path: '/workout/timer',
    });

    const dialogLoaded = events.find(e => e.name === 'runtime_dialog_loaded');
    expect(dialogLoaded).toBeDefined();
    expect(dialogLoaded?.payload).toMatchObject({
      workout_label: 'Hero WOD',
    });
  });
});

describe('findMatchingVaultDashboards', () => {
  it('matches vault dashboards by block, effort, notebook, token defaults, and produced metrics while excluding non-matching scopes', () => {
    const run = makeCompletedRun();
    const boards = [
      {
        slug: 'squat-only',
        title: 'Squat Strength',
        rawContent: '---\ndashboard: true\nslug: squat-only\ntitle: Squat Strength\n---\n\n```query\nmax:calc.e1rm{effort:back-squat} by {week}\n```\n',
      },
      {
        slug: 'fran-block',
        title: 'Fran Progress',
        rawContent: '---\ndashboard: true\nslug: fran-block\ntitle: Fran Progress\ntoken.block: blk-fran\n---\n\n```query\navg:elapsed{block:$block} by {session}\n```\n',
      },
      {
        slug: 'thruster-board',
        title: 'Thruster Tracking',
        rawContent: '---\ndashboard: true\nslug: thruster-board\ntitle: Thruster Tracking\n---\n\n```query\nsum:totalVolume{effort:thruster} by {week}\n```\n',
      },
      {
        slug: 'general-volume',
        title: 'All Volume',
        rawContent: '---\ndashboard: true\nslug: general-volume\ntitle: All Volume\n---\n\n```query\nsum:totalVolume{} by {week}\n```\n',
      },
    ];

    const matches = findMatchingVaultDashboards(boards, run, 'note-fran-1');
    expect(matches.map((m) => m.slug)).toEqual(['fran-block', 'thruster-board', 'general-volume']);
  });
});

describe('post-run dashboard pinning UX', () => {
  it('surfaces matching vault dashboards and keeps Workout Complete open with a toast action after saving to a dashboard', async () => {
    const memStorage = new InMemoryStorage();
    setStorageForTesting(memStorage);
    await storageService.saveNoteSource({
      noteId: 'dash-1',
      expectedSourceRevision: 0,
      rawContent: '---\ndashboard: true\nslug: thruster-board\ntitle: Thruster Tracking\n---\n\n```query\nsum:totalVolume{effort:thruster} by {week}\n```\n',
      metadata: {
        title: 'Thruster Tracking',
        type: 'dashboard',
        sourceId: 'dashboards',
      },
    });
    const getEventsSpy = spyOn(storageService, 'getEventsByResult').mockResolvedValue(
      makeCompletedRun().events as never,
    );

    let closedCount = 0;
    const AutoCompletePanel = ({
      block: b,
      onComplete,
    }: {
      block: ScriptBlock;
      onComplete?: (blockId: string, results: Sessions) => void;
    }) => (
      <button
        type="button"
        onClick={() =>
          onComplete?.(b.id, {
            completed: true,
            duration: 185_000,
            startTime: 1_735_689_600_000,
            logs: [],
          } as unknown as Sessions)
        }
      >
        Finish Run
      </button>
    );

    try {
      render(
        <MemoryRouter initialEntries={['/journal']}>
          <WodOverlayHost />
          <Routes>
            <Route
              path="/journal"
              element={
                <>
                  <FullscreenTimer
                    block={{ ...pinned, label: 'Fran Benchmark' }}
                    resultId="res-fran-99"
                    noteId="note-fran-1"
                    onClose={() => {
                      closedCount += 1;
                    }}
                    RuntimePanelSlot={AutoCompletePanel as never}
                    CastButtonSlot={() => null}
                    AudioToggleSlot={() => null}
                  />
                  <LocationProbe />
                </>
              }
            />
            <Route path="/dashboard/:slug" element={<LocationProbe />} />
          </Routes>
        </MemoryRouter>,
      );

      fireEvent.click(screen.getByRole('button', { name: 'Finish Run' }));

      // SessionSummaryCard shows "Track on Dashboard" and matching vault board pill
      const trackBtn = await screen.findByTestId('session-summary-add-dashboard');
      expect(trackBtn.textContent).toContain('Track on Dashboard');
      await waitFor(() => {
        expect(screen.getByTestId('session-summary-matching-dashboards').textContent).toContain('Thruster Tracking');
      });

      // Open AddToDashboardSheet -> Step 2 -> select Existing Vault Board -> Save Widget
      fireEvent.click(trackBtn);
      fireEvent.click(await screen.findByTestId('add-dashboard-step-next'));
      const existingModeBtn = await screen.findByTestId('add-dashboard-mode-existing');
      await waitFor(() => expect((existingModeBtn as HTMLButtonElement).disabled).toBe(false));
      fireEvent.click(existingModeBtn);
      fireEvent.click(await screen.findByTestId('add-dashboard-commit'));

      // Toast appears with "Added to Thruster Tracking" and "Open dashboard →" action
      await waitFor(() => {
        expect(document.body.textContent).toContain('Added to Thruster Tracking');
      });

      // Still on Workout Complete dialog (not abruptly ripped away!)
      expect(closedCount).toBe(0);
      expect(screen.getByTestId('timer-router-location').textContent).toBe('/journal');
      expect(screen.getByTestId('session-summary-card')).toBeTruthy();

      const openLink = await screen.findByRole('link', { name: /Open dashboard/i });
      fireEvent.click(openLink);

      await waitFor(() => {
        expect(closedCount).toBe(1);
        expect(screen.getByTestId('timer-router-location').textContent).toBe('/dashboard/thruster-board');
      });
    } finally {
      getEventsSpy.mockRestore();
      resetStorageForTesting();
    }
  });

  it('matches scaffolded workout dashboards using dashboard.block frontmatter tokens', () => {
    const matches = findMatchingVaultDashboards(
      [
        {
          slug: 'fran-board',
          title: 'Fran Dashboard',
          rawContent: [
            '---',
            'dashboard: true',
            'title: Fran Dashboard',
            'dashboard.block: blk-fran',
            '---',
            '',
            '```query:timeseries',
            'sum:totalVolume{block:$block} by {week}',
            '```',
          ].join('\n'),
        },
        {
          slug: 'unrelated',
          title: 'Squat Board',
          rawContent: [
            '---',
            'dashboard: true',
            'title: Squat Board',
            'dashboard.block: blk-other',
            '---',
            '',
            '```query:timeseries',
            'sum:totalVolume{block:$block} by {week}',
            '```',
          ].join('\n'),
        },
      ],
      makeCompletedRun(),
      'note-fran-1',
    );
    expect(matches).toEqual([{ slug: 'fran-board', title: 'Fran Dashboard' }]);
  });
});
