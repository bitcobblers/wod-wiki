import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from 'bun:test';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import type { EventRecord } from '@bitcobblers/wod-wiki-core';
import type { FindQueryResult, QueryResult, RowsRun } from '@bitcobblers/wod-wiki-wql';
import { TEST_IDS } from '@/lib/testIds';
import { resetFeedReadinessForTest } from '@/services/feed/feedReadiness';
import * as queryServiceModule from '@/services/queryService';
import * as rpeModule from '@/services/analytics/captureSessionRpe';
import * as correctionModule from '@/services/analytics/captureMetricCorrection';
import * as seedContentModule from '@/services/content/seedContent';
import * as useDashboardsModule from '../hooks/useDashboards';
import * as journalScheduleModule from '../services/journalSchedule';
import { storageService } from '@/services/storage';
import { MainLandmark } from '@/templates/SidebarLayout';
import { MobileQuerySlotProvider, MobileQuerySlotTarget } from '@/panels/page-shells';
import { NavProvider } from '../nav/NavContext';
import { SecondaryNav } from '../nav/SecondaryNav';
import { SessionResultsPage } from './SessionResultsPage';

if (typeof globalThis.requestAnimationFrame !== 'function') {
  globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) =>
    setTimeout(() => cb(Date.now()), 0)) as unknown as typeof requestAnimationFrame;
  globalThis.cancelAnimationFrame = ((id: number) => clearTimeout(id)) as unknown as typeof cancelAnimationFrame;
}

if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
}

const T0 = Date.parse('2026-10-24T10:00:00Z');

function makeSegEvent(
  id: string,
  effort: string,
  reps: number,
  loadKg: number,
  started: number,
  ended: number,
): EventRecord {
  return {
    id,
    resultId: 'res-fran-1',
    noteId: 'note-fran',
    blockId: 'wod-1',
    blockVersion: 1,
    blockContentId: 'bc-fran',
    timestamp: started,
    grain: 'event',
    outputType: 'segment',
    effortSlug: effort,
    sourceBlockKey: `blk-${id}`,
    sourceStatementId: 1,
    stackLevel: 0,
    timeSpan: { started, ended },
    metrics: [
      { type: 'effort', value: effort, origin: 'parser' },
      { type: 'rep', value: reps, unit: 'reps', origin: 'parser' },
      { type: 'weight', value: loadKg, unit: 'kg', origin: 'parser' },
      { type: 'elapsed', value: ended - started, unit: 'ms', origin: 'runtime' },
    ],
  } as EventRecord;
}

const BASE_EVENTS: EventRecord[] = [
  makeSegEvent('ev-1', 'kettlebell-swing', 21, 24, T0, T0 + 45_000),
  makeSegEvent('ev-2', 'burpee', 15, 0, T0 + 45_000, T0 + 95_000),
];

const BASE_RUN: RowsRun = {
  resultId: 'res-fran-1',
  noteId: 'note-fran',
  timestamp: T0,
  durationMs: 95_000,
  events: BASE_EVENTS,
  summary: {
    noteTitle: 'KB Fran Benchmark',
    blockContentId: 'bc-fran',
    notebooks: ['notebook/benchmarks'],
    elapsedMs: 95_000,
    totalReps: 36,
    totalVolume: 504,
    volumeUnit: 'kg',
    totalDistance: 0,
    distanceUnit: 'm',
    tis: 48,
    rpe: 8,
    roundsCompleted: 1,
    splitCount: 2,
    efforts: ['kettlebell-swing', 'burpee'],
    movementRollup: [
      {
        effortSlug: 'kettlebell-swing',
        label: 'Kettlebell Swing',
        splits: 1,
        totalReps: 21,
        bestWeight: 24,
        totalVolume: 504,
        volumeUnit: 'kg',
        totalDistance: 0,
        totalElapsedMs: 45_000,
      },
      {
        effortSlug: 'burpee',
        label: 'Burpee',
        splits: 1,
        totalReps: 15,
        totalVolume: 0,
        volumeUnit: 'kg',
        totalDistance: 0,
        totalElapsedMs: 50_000,
      },
    ],
  },
};

const PRIOR_RUN: RowsRun = {
  resultId: 'res-fran-prior',
  noteId: 'note-fran',
  timestamp: T0 - 7 * 86_400_000,
  durationMs: 112_000,
  events: [makeSegEvent('ev-prior', 'kettlebell-swing', 21, 24, T0 - 7 * 86_400_000, T0 - 7 * 86_400_000 + 60_000)],
  summary: {
    noteTitle: 'KB Fran Benchmark',
    blockContentId: 'bc-fran',
    elapsedMs: 112_000,
    totalReps: 36,
    totalVolume: 504,
    volumeUnit: 'kg',
    totalDistance: 0,
    distanceUnit: 'm',
    rpe: 9,
    roundsCompleted: 1,
    splitCount: 2,
    efforts: ['kettlebell-swing', 'burpee'],
    movementRollup: [],
  },
};

function renderAt(path: string, withMobileSlot = false) {
  const tree = (
    <NuqsTestingAdapter>
      <MemoryRouter initialEntries={[path]}>
        <NavProvider tree={[]}>
          <MainLandmark>
            <Routes>
              <Route path="/results/:sessionId" element={<SessionResultsPage />} />
            </Routes>
          </MainLandmark>
          <SecondaryNav />
          {withMobileSlot && <MobileQuerySlotTarget />}
        </NavProvider>
      </MemoryRouter>
    </NuqsTestingAdapter>
  );
  return render(withMobileSlot ? <MobileQuerySlotProvider>{tree}</MobileQuerySlotProvider> : tree);
}

const originalMatchMedia = window.matchMedia;

function setMobileViewport(matches: boolean) {
  window.matchMedia = ((query: string) => ({
    matches,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
}

describe('SessionResultsPage', () => {
  beforeEach(() => {
    act(() => resetFeedReadinessForTest());
    spyOn(seedContentModule, 'useSeedContent').mockReturnValue({});
    spyOn(useDashboardsModule, 'useDashboardList').mockReturnValue({
      items: [{ slug: 'my-board', title: 'My Board', editable: true }],
      loading: false,
    } as never);
    spyOn(queryServiceModule, 'setContextualPageSources').mockResolvedValue(new Map());
    spyOn(queryServiceModule, 'clearContextualPageSources').mockImplementation(() => {});
    spyOn(rpeModule, 'captureSessionRpe').mockResolvedValue('captured');
    spyOn(correctionModule, 'clearMetricCorrection').mockResolvedValue('captured');
    spyOn(queryServiceModule.queryService, 'runQuery').mockResolvedValue({
      parsed: { family: 'aggregate', raw: 'count:rep{}', agg: 'count', metric: 'rep', filters: [], groupBy: [] },
      series: [],
      stages: { selected: 0, buckets: 0, aggregated: 0, groups: 0 },
      matched: [],
    } as unknown as QueryResult);
    spyOn(queryServiceModule.queryService, 'runFind').mockImplementation((async (parsed) => {
      if (parsed.raw.includes('!result:')) {
        return { parsed, notes: [], blocks: [], runs: [PRIOR_RUN], stages: { selected: 1, matched: 1 } } as FindQueryResult;
      }
      if (parsed.target === 'segment') {
        const effortFilter = parsed.filters.find((f) => f.key === 'effort')?.values[0]?.value;
        const filtered = effortFilter
          ? BASE_EVENTS.filter((ev) => ev.effortSlug === effortFilter)
          : BASE_EVENTS;
        return {
          parsed,
          notes: [],
          blocks: [],
          events: filtered,
          stages: { selected: BASE_EVENTS.length, matched: filtered.length },
        } as FindQueryResult;
      }
      if (parsed.raw.includes('missing-session')) {
        return { parsed, notes: [], blocks: [], runs: [], stages: { selected: 0, matched: 0 } } as FindQueryResult;
      }
      return {
        parsed,
        notes: [],
        blocks: [],
        runs: [BASE_RUN],
        stages: { selected: 1, matched: 1 },
      } as FindQueryResult;
    }) as never);
  });

  afterEach(() => {
    cleanup();
    mock.restore();
    window.matchMedia = originalMatchMedia;
    act(() => resetFeedReadinessForTest());
  });

  it('renders SessionSummaryCard hero, Compare Runs history, and Spreadsheet splits on desktop', async () => {
    renderAt('/results/res-fran-1');

    const kpiStrip = await screen.findByTestId(TEST_IDS.RESULTS_SESSION_KPI_STRIP);
    expect(kpiStrip.textContent).toContain('KB Fran Benchmark');
    expect(kpiStrip.textContent).toContain('RPE 8/10');

    const table = screen.getByTestId(TEST_IDS.PROPERTY_TABLE);
    const tbody = table.querySelector('tbody')!;
    expect(tbody.textContent).toMatch(/Kettlebell Swing/i);
    expect(tbody.textContent).toMatch(/Burpee/i);

    fireEvent.click(screen.getByTestId('results-tab-compare'));
    const comparePanel = await screen.findByTestId('results-tab-panel-compare');
    expect(comparePanel.textContent).toContain('1:52');

    await waitFor(() => {
      expect(screen.getByRole('main').getAttribute('data-agent-status')).toBe('ready');
    });
  });

  it('narrows ResultsSpreadsheetGrid rows when ?q=:segment{...effort:...} is supplied', async () => {
    const q = ':segment{result:res-fran-1,effort:kettlebell-swing}';
    renderAt(`/results/res-fran-1?q=${encodeURIComponent(q)}`);

    const table = await screen.findByTestId(TEST_IDS.PROPERTY_TABLE);
    await waitFor(() => {
      const text = table.querySelector('tbody')?.textContent ?? '';
      expect(text).toMatch(/Kettlebell Swing/i);
      expect(text).not.toMatch(/Burpee/i);
    });
  });

  it('opens AddToDashboardSheet from L3 action and keeps StickyPageHeader free of standalone S3 actions', async () => {
    renderAt('/results/res-fran-1');

    const header = document.querySelector('[data-page-sticky-boundary="true"]') as HTMLElement;
    expect(header).toBeTruthy();
    const breadcrumb = within(header).getByTestId(TEST_IDS.PAGE_HEADER_PARENT_BREADCRUMB);
    expect(breadcrumb.getAttribute('href')).toBe('/sessions');
    expect(within(header).queryByTestId(TEST_IDS.RESULTS_ADD_DASHBOARD_BTN)).toBeNull();
    expect(within(header).queryByTestId(TEST_IDS.SAVE_STREAM_QUERY)).toBeNull();
    expect(within(header).queryByTestId(TEST_IDS.RESULTS_SOURCE_DRAWER_BTN)).toBeNull();

    // WW-171: StickyPageHeader shows the workout title and never leaks the raw session UUID
    await waitFor(() => {
      expect(within(header).getByRole('heading', { name: 'KB Fran Benchmark' })).toBeDefined();
    });
    expect(header.textContent).not.toContain('res-fran-1');
    expect(within(header).queryByTestId('token-slot-result')).toBeNull();

    const cta = await screen.findByTestId(TEST_IDS.RESULTS_ADD_DASHBOARD_BTN);
    expect(cta.textContent).toContain('Track on Dashboard');
    // No competing duplicate "Add to dashboard" action in L3 rail
    expect(screen.queryByTestId(TEST_IDS.SAVE_STREAM_QUERY)).toBeNull();
    expect(screen.getByTestId(TEST_IDS.RESULTS_SOURCE_DRAWER_BTN)).toBeDefined();
    fireEvent.click(cta);

    const sheet = await screen.findByTestId(TEST_IDS.ADD_DASHBOARD_SHEET);
    expect(sheet).toBeDefined();
    expect(within(sheet).getByText('Chart style')).toBeDefined();
  });

  it('renders empty recovery panel and settles main data-agent-status="ready" when session is missing', async () => {
    renderAt('/results/missing-session');

    const recovery = await screen.findByTestId(TEST_IDS.RESULTS_EMPTY_RECOVERY);
    expect(recovery.textContent).toContain('missing-session');
    await waitFor(() => {
      expect(screen.getByRole('main').getAttribute('data-agent-status')).toBe('ready');
    });
  });

  it('renders RESULTS_MOBILE_BAR below lg (lg:hidden) lifted by --thumb-dock-lift above MobileQueryFooter', async () => {
    setMobileViewport(true);
    renderAt('/results/res-fran-1', true);

    const mobileBar = await screen.findByTestId(TEST_IDS.RESULTS_MOBILE_BAR);
    expect(mobileBar.className).toContain('lg:hidden');
    expect(mobileBar.className).not.toContain('sm:hidden');
    expect(mobileBar.className).toContain('sticky');
    expect(mobileBar.className).toContain('z-[25]');
    expect(mobileBar.getAttribute('style')).toContain('bottom: var(--thumb-dock-lift, 0px)');

    // Scroll wrapper clears both RESULTS_MOBILE_BAR and MobileQueryFooter below lg
    const scrollWrapper = mobileBar.previousElementSibling as HTMLElement;
    expect(scrollWrapper.className).toContain('pb-32');
    expect(scrollWrapper.className).toContain('lg:pb-8');
    expect(scrollWrapper.className).not.toContain('sm:pb-8');

    expect(within(mobileBar).getByText('RPE 8/10')).toBeDefined();
    expect(within(mobileBar).getByRole('button', { name: /Source/i })).toBeDefined();
    expect(within(mobileBar).getByTestId(TEST_IDS.RESULTS_ADD_DASHBOARD_BTN)).toBeDefined();

    // Compact StreamQueryBar is portaled cleanly into the mobile slot alongside the bar
    const mobileSlot = screen.getByTestId('mobile-query-slot');
    expect(mobileSlot.children.length).toBeGreaterThan(0);
  });

  it('Decision 5: renders Changed since run pill when session.noteSourceRevision < parentNote.sourceRevision with snapshot and latest link', async () => {
    spyOn(storageService, 'getSessionById').mockResolvedValue({
      id: 'res-fran-1',
      noteId: 'note-fran',
      noteSourceRevision: 1,
      blockId: 'wod-1',
      blockVersion: 1,
      startTime: T0,
      endTime: T0 + 95_000,
      duration: 95_000,
      completed: true,
      createdAt: T0,
    });
    spyOn(storageService, 'getNote').mockResolvedValue({
      id: 'note-fran',
      title: 'KB Fran Benchmark v2',
      rawContent: '# KB Fran Benchmark v2\n',
      sourceRevision: 2,
      blocks: {},
      createdAt: T0,
    });
    spyOn(journalScheduleModule.journalSchedule, 'getNoteRevision').mockResolvedValue({
      noteId: 'note-fran',
      version: 1,
      title: 'KB Fran Benchmark v1',
      rawContent: '# KB Fran Benchmark v1\n21-15-9\n',
      blocks: {},
      savedAt: T0 - 10_000,
    });

    renderAt('/results/res-fran-1');

    const pill = await screen.findByTestId(TEST_IDS.CHANGED_SINCE_RUN_PILL);
    expect(pill.textContent).toContain('Changed since run');

    const latestLink = screen.getByTestId(TEST_IDS.CHANGED_SINCE_RUN_LATEST_LINK);
    expect(latestLink.getAttribute('href')).toBe('/note/note-fran');

    fireEvent.click(screen.getByTestId(TEST_IDS.CHANGED_SINCE_RUN_INSPECT_BTN));
    const snapshotPanel = await screen.findByTestId(TEST_IDS.CHANGED_SINCE_RUN_SNAPSHOT_PANEL);
    expect(snapshotPanel.textContent).toContain('KB Fran Benchmark v1');
  });

  it('WW-273: renders From Note badge and /note/<id> source-note backlink (not Ad-hoc Session) for note-backed unscheduled session', async () => {
    spyOn(storageService, 'getSessionById').mockResolvedValue({
      id: 'res-fran-1',
      noteId: 'note-fran',
      blockId: 'wod-1',
      blockVersion: 1,
      startTime: T0,
      endTime: T0 + 95_000,
      duration: 95_000,
      completed: true,
      createdAt: T0,
    });
    spyOn(storageService, 'getNote').mockResolvedValue({
      id: 'note-fran',
      title: 'KB Fran Benchmark',
      rawContent: '# KB Fran Benchmark\n',
      blocks: {},
      createdAt: T0,
      sourceRevision: 1,
    });
    spyOn(journalScheduleModule.journalSchedule, 'findNearbyMatches').mockResolvedValue([]);

    renderAt('/results/res-fran-1');

    const card = await screen.findByTestId(TEST_IDS.SESSION_ATTRIBUTION_CARD);
    const sourceLink = await within(card).findByTestId(TEST_IDS.SESSION_SOURCE_NOTE_LINK);
    expect(sourceLink.getAttribute('href')).toBe('/note/note-fran');
    expect(sourceLink.textContent).toContain('KB Fran Benchmark');
    expect(card.textContent).toContain('From Note');
    expect(card.textContent).not.toContain('Ad-hoc Session');
  });

  it('WW-273: preserves /note/<id> source-note backlink alongside Linked plan badge for scheduled session', async () => {
    spyOn(storageService, 'getSessionById').mockResolvedValue({
      id: 'res-fran-1',
      noteId: 'note-fran',
      scheduleItemId: 'sched-1',
      sessionDate: '2026-10-24',
      blockId: 'wod-1',
      blockVersion: 1,
      startTime: T0,
      endTime: T0 + 95_000,
      duration: 95_000,
      completed: true,
      createdAt: T0,
    });
    spyOn(storageService, 'getNote').mockResolvedValue({
      id: 'note-fran',
      title: 'KB Fran Benchmark',
      rawContent: '# KB Fran Benchmark\n',
      blocks: {},
      createdAt: T0,
      sourceRevision: 1,
    });
    spyOn(journalScheduleModule.journalSchedule, 'listForNote').mockResolvedValue([
      {
        id: 'sched-1',
        noteId: 'note-fran',
        date: '2026-10-24',
        slot: 'AM',
        position: 0,
        status: 'completed',
        createdAt: T0,
        updatedAt: T0,
      },
    ]);

    renderAt('/results/res-fran-1');

    const card = await screen.findByTestId(TEST_IDS.SESSION_ATTRIBUTION_CARD);
    await waitFor(() => {
      expect(card.textContent).toContain('Linked plan: 2026-10-24 (AM)');
    });
    const sourceLink = within(card).getByTestId(TEST_IDS.SESSION_SOURCE_NOTE_LINK);
    expect(sourceLink.getAttribute('href')).toBe('/note/note-fran');
    expect(card.textContent).not.toContain('Ad-hoc Session');
  });

  it('WW-273: falls back to Ad-hoc Session without source-note backlink when originating note no longer exists', async () => {
    spyOn(storageService, 'getSessionById').mockResolvedValue({
      id: 'res-fran-1',
      noteId: 'deleted-note',
      blockId: 'wod-1',
      blockVersion: 1,
      startTime: T0,
      endTime: T0 + 95_000,
      duration: 95_000,
      completed: true,
      createdAt: T0,
    });
    spyOn(storageService, 'getNote').mockResolvedValue(undefined);
    spyOn(journalScheduleModule.journalSchedule, 'findNearbyMatches').mockResolvedValue([]);

    renderAt('/results/res-fran-1');

    const card = await screen.findByTestId(TEST_IDS.SESSION_ATTRIBUTION_CARD);
    await waitFor(() => {
      expect(card.textContent).toContain('Ad-hoc Session');
    });
    expect(within(card).queryByTestId(TEST_IDS.SESSION_SOURCE_NOTE_LINK)).toBeNull();
  });
});
