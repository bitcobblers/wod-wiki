import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from 'bun:test';

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import { useEffect, useState } from 'react';
import type { QueryResult } from '@bitcobblers/wod-wiki-engine';
import { dashboardSlug, parseDocument, renameDashboardContent } from '@bitcobblers/wod-wiki-wql';

// EditorDialog focuses via requestAnimationFrame on open — polyfill where
// the test env lacks it.
if (typeof globalThis.requestAnimationFrame !== 'function') {
  globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) =>
    setTimeout(() => cb(Date.now()), 0)) as unknown as typeof requestAnimationFrame;
  globalThis.cancelAnimationFrame = ((id: number) => clearTimeout(id)) as unknown as typeof cancelAnimationFrame;
}

const DASH_RAW = `---
dashboard: true
title: Stale Board
slug: stale-board
---

## Volume
How much?

\`\`\`query:value
sum:totalVolume{}
\`\`\`
`;

// Every heading shape the outline must survive: a titled heading, two
// consecutive standalone headings, and a trailing heading after the last
// widget block.
const HEADING_RAW = `---
dashboard: true
title: Outline Board
slug: outline-board
---

# Outline Board

## First
What's first?

\`\`\`query:value
sum:totalVolume{}
\`\`\`

## Standalone A
## Standalone B
## Widget Two
Question two?

\`\`\`query:value
sum:tis{}
\`\`\`

## Trailing
`;

// The store behind the spied journalNotes — mutated directly to simulate
// a concurrent writer (another tab, another surface).
let storedRaw = DASH_RAW;
let updateCalls: string[] = [];
// dashboardNotes.deleteDashboard / renameDashboard spy ledgers.
let deleteDashboardCalls: string[] = [];
let renameDashboardCalls: Array<{ noteId: string; nextTitle: string }> = [];
let renameDashboardImpl: ((noteId: string, nextTitle: string) => Promise<{ record: { id: string; rawContent: string }; title: string; slug: string }>) | null = null;

function resultOf(raw: string): QueryResult {
  return {
    parsed: { family: 'aggregate', raw, agg: 'sum', metric: 'totalVolume', filters: [], groupBy: [] },
    series: [{ key: 'total', label: 'total', points: [{ ts: Date.now(), value: 42 }], unit: 'reps' }],
    stages: { selected: 1, buckets: 1, aggregated: 1, groups: 0 },
    matched: [],
    unit: 'reps',
  } as unknown as QueryResult;
}

import { journalNotes } from '../../services/journalNotes';
import { dashboardNotes } from '../../services/dashboardNotes';
import { queryService } from '@/services/queryService';
import { storageService } from '@/services/storage';
import * as sampleModule from '@/services/analytics/sample';
import * as useAnalyticsRangeModule from '../../hooks/useAnalyticsRange';
import * as ResponsiveActionsModule from '../../nav/ResponsiveActions';
import * as useDashboardsModule from '../../hooks/useDashboards';

// Mirrors useDashboardSource's real transition semantics: a refreshKey bump
// flips loading to true but KEEPS the previously resolved source until the
// new resolution lands.
function useFakeDashboardSource(slug: string | undefined, refreshKey?: number) {
  const [source, setSource] = useState<{
    slug: string; title: string; rawContent: string; editable: boolean; noteId: string;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void Promise.resolve().then(() => {
      if (cancelled || !slug) return;
      setSource({ slug, title: 'Stale Board', rawContent: storedRaw, editable: true, noteId: 'n1' });
      setLoading(false);
    });
    return () => { cancelled = true; };
  }, [slug, refreshKey]);
  return { source, loading };
}

// Spies over the production singletons — no module replacement, so sibling
// test files in the same process keep their real imports.
function installSpies(): void {
  spyOn(journalNotes, 'getById').mockImplementation((async () => ({ id: 'n1', rawContent: storedRaw })) as never);
  spyOn(journalNotes, 'update').mockImplementation((async (_note: unknown, raw: string) => {
    updateCalls.push(raw);
    storedRaw = raw;
    return { id: 'n1', rawContent: raw };
  }) as never);
  spyOn(journalNotes, 'resolve').mockImplementation((async () => ({ id: 'n1', rawContent: storedRaw })) as never);
  spyOn(journalNotes, 'create').mockImplementation((async () => { throw new Error('not used'); }) as never);
  spyOn(journalNotes, 'listByDate').mockImplementation((async () => []) as never);
  spyOn(dashboardNotes, 'createDashboard').mockImplementation((async () => { throw new Error('not used'); }) as never);
  spyOn(dashboardNotes, 'cloneDashboard').mockImplementation((async () => { throw new Error('not used'); }) as never);
  deleteDashboardCalls = [];
  spyOn(dashboardNotes, 'deleteDashboard').mockImplementation((async (noteId: string) => {
    deleteDashboardCalls.push(noteId);
  }) as never);
  renameDashboardCalls = [];
  renameDashboardImpl = null;
  spyOn(dashboardNotes, 'renameDashboard').mockImplementation((async (noteId: string, nextTitle: string) => {
    renameDashboardCalls.push({ noteId, nextTitle });
    if (renameDashboardImpl) return renameDashboardImpl(noteId, nextTitle);
    const nextSlug = dashboardSlug(nextTitle);
    const renamed = renameDashboardContent(storedRaw, nextTitle, nextSlug);
    storedRaw = renamed.rawContent;
    return { record: { id: noteId, rawContent: storedRaw }, title: renamed.title, slug: renamed.slug };
  }) as never);
  spyOn(queryService, 'runQuery').mockImplementation((async (raw: string) => resultOf(raw)) as never);
  spyOn(queryService, 'runFind').mockImplementation((async () => ({})) as never);
  spyOn(queryService, 'runRows').mockImplementation((async () => ({})) as never);
  spyOn(storageService, 'countEvents').mockImplementation((async () => 1) as never);
  spyOn(sampleModule, 'loadSampleData').mockImplementation((async () => ({ facts: 0, notesCreated: 0, sessionsCreated: 0 })) as never);
  spyOn(sampleModule, 'purgeSampleData').mockImplementation((async () => undefined) as never);
  spyOn(sampleModule, 'hasSampleData').mockImplementation((async () => false) as never);
  spyOn(useAnalyticsRangeModule, 'useAnalyticsRange').mockImplementation((() => [16, () => {}]) as never);
  // Pass-through: the real dock registers with a provider the test doesn't mount.
  spyOn(ResponsiveActionsModule, 'ResponsiveActions').mockImplementation(((props: { primary?: unknown; children?: unknown }) => (
    <>
      {props.primary}
      {props.children}
    </>
  )) as never);
  spyOn(useDashboardsModule, 'useDashboardSource').mockImplementation(useFakeDashboardSource as never);
}

import { notifyResultSaved } from '@/services/resultRecorder';
import { DashboardViewPage } from './DashboardViewPage';
import { NavContext, NavProvider, initialNavState } from '../../nav/NavContext';
import { SecondaryNav } from '../../nav/SecondaryNav';
import type { NavItemL3 } from '../../nav/navTypes';
import type { GroupedL3ActionItem } from '../../pages/shared/useNotePageNav';
import { TEST_IDS } from '@/lib/testIds';

afterEach(cleanup);
afterEach(() => mock.restore());

beforeEach(() => {
  installSpies();
  storedRaw = DASH_RAW;
  updateCalls = [];
});

function renderPage(slug = 'stale-board') {
  return render(
    <NuqsTestingAdapter>
      <MemoryRouter initialEntries={[`/dashboard/${slug}`]} initialIndex={0}>
        <NavProvider tree={[]}>
          <Routes>
            <Route path="/dashboard/:slug" element={<DashboardViewPage />} />
            <Route path="/dashboards" element={<div data-testid="dashboards-landing" />} />
          </Routes>
          <SecondaryNav />
        </NavProvider>
      </MemoryRouter>
    </NuqsTestingAdapter>,
  );
}

function renderMissingDashboardPage(slug = 'ghost-board') {
  // Real store lookups, no dashboard source resolution: exercises the
  // !sourceReady || !source "Dashboard not found" fallback.
  return render(
    <NuqsTestingAdapter>
      <MemoryRouter initialEntries={[`/dashboard/${slug}`]} initialIndex={0}>
        <NavProvider tree={[]}>
          <Routes>
            <Route path="/dashboard/:slug" element={<DashboardViewPage />} />
            <Route path="/dashboards" element={<div data-testid="dashboards-landing" />} />
            <Route path="/dashboard" element={<div data-testid="legacy-dashboard-route" />} />
          </Routes>
          <SecondaryNav />
        </NavProvider>
      </MemoryRouter>
    </NuqsTestingAdapter>,
  );
}

describe('DashboardViewPage missing dashboard (WW-292)', () => {
  it('shows Dashboard not found and routes Back to explorer to /dashboards (never legacy /dashboard)', async () => {
    // installSpies wires the resolving fake; a missing slug resolves to null.
    const sourceModule = await import('../../hooks/useDashboards');
    spyOn(sourceModule, 'useDashboardSource').mockImplementation((() => ({
      source: null,
      loading: false,
    })) as never);

    renderMissingDashboardPage();

    const notFound = await screen.findByTestId('dashboard-not-found');
    expect(within(notFound).getByText('Dashboard not found')).toBeTruthy();

    fireEvent.click(within(notFound).getByRole('button', { name: 'Back to explorer' }));

    await waitFor(() => expect(screen.getByTestId('dashboards-landing')).toBeTruthy());
    expect(screen.queryByTestId('legacy-dashboard-route')).toBeNull();
  });
});

describe('DashboardViewPage delete dashboard (late finding #7)', () => {
  it('deletes a user-owned vault dashboard after confirmation and lands on /dashboards', async () => {
    renderPage();

    await waitFor(() => expect(screen.getByText('Volume')).toBeDefined());
    const editBtn = await screen.findByTestId(TEST_IDS.DASHBOARD_EDIT_TOGGLE);
    const header = document.querySelector('[data-page-sticky-boundary="true"]') as HTMLElement;
    expect(within(header).queryByTestId(TEST_IDS.DASHBOARD_EDIT_TOGGLE)).toBeNull();
    expect(within(header).getByTestId(TEST_IDS.PAGE_HEADER_PARENT_BREADCRUMB).getAttribute('href')).toBe('/dashboards');
    fireEvent.click(editBtn);

    // Visible Delete affordance in the Edit-mode toolbar…
    fireEvent.click(screen.getByTestId('delete-dashboard-button'));
    // …guarded by a confirmation dialog; Cancel closes it without deleting.
    fireEvent.click(screen.getByTestId('cancel-delete-dashboard'));
    expect(screen.queryByTestId('confirm-delete-dashboard')).toBeNull();
    expect(deleteDashboardCalls).toHaveLength(0);

    // Confirming deletes the note, notifies listeners, and navigates away.
    fireEvent.click(screen.getByTestId('delete-dashboard-button'));
    fireEvent.click(screen.getByTestId('confirm-delete-dashboard'));
    await waitFor(() => expect(deleteDashboardCalls).toEqual(['n1']));
    await waitFor(() => expect(screen.getByTestId('dashboards-landing')).toBeTruthy());
  });

  it('offers no delete affordance on read-only prebuilt dashboards', async () => {
    const sourceModule = await import('../../hooks/useDashboards');
    spyOn(sourceModule, 'useDashboardSource').mockImplementation(((slug: string | undefined, refreshKey?: number) => {
      const base = useFakeDashboardSource(slug, refreshKey);
      return { ...base, source: base.source ? { ...base.source, editable: false } : null };
    }) as never);

    renderPage();

    await waitFor(() => expect(screen.getByText('Volume')).toBeDefined());
    expect(screen.queryByTestId('delete-dashboard-button')).toBeNull();
    expect(screen.getByTestId('clone-dashboard')).toBeTruthy();
  });
});

describe('DashboardViewPage stale-refresh transition', () => {
  it('keeps the composer draft and refusal banner mounted across the refresh a failed Apply triggers', async () => {
    renderPage();

    // Board resolved in view mode.
    await waitFor(() => expect(screen.getByText('Volume')).toBeDefined());

    // Enter edit mode, open the widget composer, type a draft title.
    fireEvent.click(await screen.findByTestId(TEST_IDS.DASHBOARD_EDIT_TOGGLE));
    fireEvent.click(await screen.findByRole('button', { name: 'Edit widget Volume' }));

    const titleInput = (await screen.findByTestId('widget-composer-title')) as HTMLInputElement;
    fireEvent.change(titleInput, { target: { value: 'Keep this draft' } });

    // Concurrent writer lands before Apply; this page never sees a
    // refreshKey for it — the refusal must come from the revision check.
    storedRaw = `${DASH_RAW}\nExternal update\n`;
    updateCalls = [];

    fireEvent.click(screen.getByTestId('widget-composer-apply'));

    // Visible refusal…
    await waitFor(() =>
      expect(screen.getByTestId('widget-composer-error').textContent).toContain('changed'),
    );
    // …the draft survives the refreshKey bump the refusal triggers…
    expect((screen.getByTestId('widget-composer-title') as HTMLInputElement).value).toBe('Keep this draft');
    // …nothing was written…
    expect(updateCalls.length).toBe(0);
    // …and the page never dropped to the loading placeholder mid-refresh.
    expect(screen.queryByText('Loading dashboard…')).toBeNull();

    // Sanity: the composer is the open dialog, and the banner is inside it.
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByTestId('widget-composer-error')).toBeDefined();
  });
});

describe('DashboardViewPage widget layers', () => {
  it('compiles, previews, and persists goal, baseline, and comparison series', async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText('Volume')).toBeDefined());
    const editBtn = await screen.findByTestId(TEST_IDS.DASHBOARD_EDIT_TOGGLE);
    const header = document.querySelector('[data-page-sticky-boundary="true"]') as HTMLElement;
    expect(within(header).queryByTestId(TEST_IDS.DASHBOARD_EDIT_TOGGLE)).toBeNull();
    expect(within(header).getByTestId(TEST_IDS.PAGE_HEADER_PARENT_BREADCRUMB).getAttribute('href')).toBe('/dashboards');
    fireEvent.click(editBtn);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit widget Volume' }));

    fireEvent.change(await screen.findByTestId('widget-composer-type'), { target: { value: 'timeseries' } });
    fireEvent.click(screen.getByTestId('legend-chip-goal'));
    fireEvent.click(screen.getByTestId('legend-chip-baseline'));
    fireEvent.click(screen.getByTestId('legend-chip-compare'));

    const draft = screen.getByTestId('widget-composer-wql').textContent ?? '';
    const parsed = parseDocument(draft);
    expect(parsed.diagnostics).toEqual([]);
    expect(parsed.doc.show).toEqual(['primary', 'goal', 'baseline_4w', 'secondary']);
    expect(draft).toContain('goal = primary * 0 + 150');
    expect(draft).toContain('baseline_4w = sum:totalVolume{}.rollup(4w)');
    expect(draft).toContain('secondary = sum:reps{}');
    expect(screen.getByTestId('widget-composer-apply').getAttribute('disabled')).toBeNull();

    await screen.findByText('primary');
    await screen.findByText('baseline_4w');
    await screen.findByText('secondary');

    fireEvent.click(screen.getByTestId('legend-chip-baseline'));
    expect(screen.getByTestId('widget-composer-wql').textContent).toContain('baseline_12w');
    expect(screen.getByRole('button', { name: 'Remove goal' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Remove comparison' })).toBeDefined();

    fireEvent.click(screen.getByTestId('widget-composer-apply'));
    await waitFor(() => expect(updateCalls).toHaveLength(1));
    expect(updateCalls[0]).toContain('view: timeseries');
    expect(updateCalls[0]).toContain('formula: primary * 0 + 150');
    expect(updateCalls[0]).toContain('query: sum:totalVolume{}.rollup(12w)');
    expect(updateCalls[0]).toContain('query: sum:reps{}');
  });
});

describe('DashboardViewPage L3 3-slot contract', () => {
  it('publishes pure structural anchors to l3Items, Range/Units to analyticsControls, and grouped board actions to l3Actions with a clean Cast-only sticky header', async () => {
    storedRaw = HEADING_RAW;
    const capturedOutline: NavItemL3[][] = [];
    let capturedAnalytics: unknown = null;
    let capturedActions: GroupedL3ActionItem[] = [];
    const { container } = render(
      <MemoryRouter initialEntries={['/dashboard/outline-board']} initialIndex={0}>
        <NavContext.Provider
          value={{
            tree: [],
            navState: initialNavState,
            dispatch: () => {},
            l3Items: [],
            setL3Items: (items: NavItemL3[]) => capturedOutline.push(items),
            setL3Actions: (actions) => { capturedActions = actions as GroupedL3ActionItem[]; },
            setAnalyticsControls: (controls) => { capturedAnalytics = controls; },
            secondarySpec: undefined,
            setSecondarySpec: () => {},
            scrollToSection: () => {},
            registerScrollFn: () => {},
            setContextNav: () => {},
            setStreamControls: () => {},
            openCreateJournal: () => {},
            registerCreateJournal: () => {},
          }}
        >
          <Routes>
            <Route path="/dashboard/:slug" element={<DashboardViewPage />} />
          </Routes>
        </NavContext.Provider>
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByText('Standalone A')).toBeDefined());
    await waitFor(() => {
      const ids = capturedOutline.at(-1)?.map((item) => item.id) ?? [];
      // Slot 2 ("On this page") holds ONLY pure document/widget anchors in document order.
      expect(ids).toEqual([
        'dashboard-title', 'widget-w0', 'note-h4', 'note-h5', 'widget-w1', 'note-h9',
      ]);
    });

    // StickyPageHeader has `< Dashboards` parent breadcrumb and ZERO standalone Edit button.
    const stickyHeader = container.querySelector('[data-page-sticky-boundary="true"]') as HTMLElement;
    expect(within(stickyHeader).getByTestId(TEST_IDS.PAGE_HEADER_PARENT_BREADCRUMB).textContent).toContain('Dashboards');
    expect(within(stickyHeader).queryByTestId(TEST_IDS.DASHBOARD_EDIT_TOGGLE)).toBeNull();

    // Slot 1 (Modifiers): null on dashboards — Range, Units, Filter, and Edit layout live exclusively on the Canvas Toolbar.
    expect(capturedAnalytics).toBeNull();

    // Slot 3 ("Actions"): purely secondary document actions (Rename, Copy link, Delete) — zero duplicated Edit/Add widget.
    expect(capturedActions.map((a) => [a.id, a.group])).toEqual([
      ['helpful-rename-dashboard', 'author'],
      ['helpful-copy-link', 'share'],
      ['helpful-delete-dashboard', 'danger'],
    ]);

    // Every heading entry targets a rendered anchor — no fake targets.
    for (const id of ['dashboard-title', 'note-h4', 'note-h5', 'note-h9']) {
      expect(globalThis.document.getElementById(id)).not.toBeNull();
    }
  });

  it('never exposes Edit in L3 Actions on read-only prebuilt boards and pins Clone to vault as primary', async () => {
    spyOn(useDashboardsModule, 'useDashboardSource').mockImplementation(((slug: string | undefined, refreshKey?: number) => {
      const base = useFakeDashboardSource(slug, refreshKey);
      return { ...base, source: base.source ? { ...base.source, editable: false } : null };
    }) as never);

    let capturedActions: GroupedL3ActionItem[] = [];
    render(
      <MemoryRouter initialEntries={['/dashboard/stale-board']} initialIndex={0}>
        <NavContext.Provider
          value={{
            tree: [],
            navState: initialNavState,
            dispatch: () => {},
            l3Items: [],
            setL3Items: () => {},
            setL3Actions: (actions) => { capturedActions = actions as GroupedL3ActionItem[]; },
            setAnalyticsControls: () => {},
            secondarySpec: undefined,
            setSecondarySpec: () => {},
            scrollToSection: () => {},
            registerScrollFn: () => {},
            setContextNav: () => {},
            setStreamControls: () => {},
            openCreateJournal: () => {},
            registerCreateJournal: () => {},
          }}
        >
          <Routes>
            <Route path="/dashboard/:slug" element={<DashboardViewPage />} />
          </Routes>
        </NavContext.Provider>
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByText('Volume')).toBeDefined());
    await waitFor(() => {
      expect(capturedActions.some((a) => a.id === 'helpful-edit' || a.label === 'Edit')).toBe(false);
      expect(capturedActions.map((a) => [a.id, a.group])).toEqual([
        ['helpful-clone', 'primary'],
        ['helpful-copy-link', 'share'],
      ]);
    });
  });

  it('WW-155: Clone to vault shows pending state, prevents duplicate concurrent clones, and clears pending on completion', async () => {
    spyOn(useDashboardsModule, 'useDashboardSource').mockImplementation(((slug: string | undefined, refreshKey?: number) => {
      const base = useFakeDashboardSource(slug, refreshKey);
      return { ...base, source: base.source ? { ...base.source, editable: false } : null };
    }) as never);

    const cloneGate = Promise.withResolvers<void>();
    let cloneCalls = 0;
    const { dashboardNotes } = await import('../../services/dashboardNotes');
    spyOn(dashboardNotes, 'cloneDashboard').mockImplementation((async () => {
      cloneCalls += 1;
      await cloneGate.promise;
    }) as never);

    render(
      <MemoryRouter initialEntries={['/dashboard/stale-board']} initialIndex={0}>
        <Routes>
          <Route path="/dashboard/:slug" element={<DashboardViewPage />} />
        </Routes>
      </MemoryRouter>,
    );

    const cloneBtn = await waitFor(() => screen.getByTestId('clone-dashboard') as HTMLButtonElement);
    expect(cloneBtn.disabled).toBe(false);

    // Double-click while in flight — must guard duplicate clone calls and show pending state.
    fireEvent.click(cloneBtn);
    fireEvent.click(cloneBtn);
    await waitFor(() => {
      expect(cloneBtn.disabled).toBe(true);
      expect(cloneBtn.getAttribute('aria-busy')).toBe('true');
      expect(cloneBtn.textContent).toContain('Cloning');
    });
    expect(cloneCalls).toBe(1);

    cloneGate.resolve();
    await waitFor(() => {
      expect(cloneBtn.disabled).toBe(false);
      expect(cloneBtn.textContent).toBe('Clone to vault');
    });
  });

  it('WW-155: Clone to vault toast includes clickable Open note action link that navigates to the created note', async () => {
    spyOn(useDashboardsModule, 'useDashboardSource').mockImplementation(((slug: string | undefined, refreshKey?: number) => {
      const base = useFakeDashboardSource(slug, refreshKey);
      return { ...base, source: base.source ? { ...base.source, editable: false } : null };
    }) as never);

    const { dashboardNotes } = await import('../../services/dashboardNotes');
    spyOn(dashboardNotes, 'cloneDashboard').mockResolvedValue({
      id: 'dashboard/stale-board',
      title: 'Stale Board',
      rawContent: DASH_RAW,
      sourceRevision: 1,
      blocks: {},
      createdAt: Date.now(),
    } as never);

    const toastModule = await import('@/hooks/use-toast');
    const toastSpy = spyOn(toastModule, 'toast');

    let observedPath = '';
    const PathProbe = () => {
      observedPath = useLocation().pathname;
      return null;
    };

    try {
      render(
        <MemoryRouter initialEntries={['/dashboard/stale-board']} initialIndex={0}>
          <PathProbe />
          <Routes>
            <Route path="/dashboard/:slug" element={<DashboardViewPage />} />
            <Route path="/note/:noteId" element={<div data-testid="cloned-note-route" />} />
          </Routes>
        </MemoryRouter>,
      );

      const cloneBtn = await waitFor(() => screen.getByTestId('clone-dashboard'));
      fireEvent.click(cloneBtn);

      await waitFor(() => {
        expect(toastSpy).toHaveBeenCalled();
      });

      const toastArg = toastSpy.mock.calls.find(
        (call) => (call[0] as { title?: unknown })?.title === 'Cloned to vault',
      )?.[0] as
        | {
            action?: {
              label?: unknown;
              href?: string;
              onAction?: (event?: unknown) => void;
            };
          }
        | undefined;

      expect(toastArg?.action?.label).toBe('Open note');
      expect(toastArg?.action?.href).toBe('/note/dashboard%2Fstale-board');
      expect(typeof toastArg?.action?.onAction).toBe('function');

      await act(async () => {
        toastArg?.action?.onAction?.({ preventDefault: () => {} });
      });

      await waitFor(() => {
        expect(observedPath).toBe('/note/dashboard%2Fstale-board');
      });
    } finally {
      toastSpy.mockRestore();
    }
  });
});

describe('DashboardViewPage live reactivity (WW-056)', () => {
  it('re-runs widget queries when a new workout result is saved without reloading the route', async () => {
    let queryCalls = 0;
    let currentValue = 42;
    spyOn(queryService, 'runQuery').mockImplementation((async (raw: string) => {
      queryCalls += 1;
      return {
        parsed: { family: 'aggregate', raw, agg: 'sum', metric: 'totalVolume', filters: [], groupBy: [] },
        series: [{ key: 'total', label: 'total', points: [{ ts: Date.now(), value: currentValue }], unit: 'reps' }],
        stages: { selected: 1, buckets: 1, aggregated: 1, groups: 0 },
        matched: [],
        unit: 'reps',
      } as unknown as QueryResult;
    }) as never);

    renderPage();
    await waitFor(() => expect(screen.getByText('42')).toBeDefined());
    const initialCalls = queryCalls;

    currentValue = 84;
    act(() => {
      notifyResultSaved({ id: 'sess-new' } as never);
    });

    await waitFor(() => expect(queryCalls).toBeGreaterThan(initialCalls));
    await waitFor(() => expect(screen.getByText('84')).toBeDefined());
  });
});

function LocationProbe() {
  const loc = useLocation();
  return <div data-testid="location-probe">{loc.pathname}</div>;
}

describe('DashboardViewPage rename dashboard (WW-254)', () => {
  it('exposes header, L3, and edit-mode rename triggers on editable dashboards and persists rename + slug navigation', async () => {
    render(
      <NuqsTestingAdapter>
        <MemoryRouter initialEntries={['/dashboard/stale-board']} initialIndex={0}>
          <NavProvider tree={[]}>
            <LocationProbe />
            <Routes>
              <Route path="/dashboard/:slug" element={<DashboardViewPage />} />
              <Route path="/dashboards" element={<div data-testid="dashboards-landing" />} />
            </Routes>
            <SecondaryNav />
          </NavProvider>
        </MemoryRouter>
      </NuqsTestingAdapter>,
    );

    await waitFor(() => expect(screen.getByText('Volume')).toBeDefined());

    // Header Pencil button + L3 PAGE OPTIONS button are both present in View mode.
    expect(screen.getByTestId(TEST_IDS.DASHBOARD_HEADER_RENAME_BTN)).toBeDefined();
    expect(await screen.findByTestId(TEST_IDS.L3_DASHBOARD_RENAME)).toBeDefined();

    // Entering Edit mode hides the header Pencil button so there are no duplicate Rename buttons on the canvas.
    fireEvent.click(screen.getByTestId(TEST_IDS.DASHBOARD_EDIT_TOGGLE));
    expect(screen.queryByTestId(TEST_IDS.DASHBOARD_HEADER_RENAME_BTN)).toBeNull();
    const editRenameBtn = screen.getByTestId(TEST_IDS.RENAME_DASHBOARD_BUTTON);
    expect(editRenameBtn).toBeDefined();

    // Open rename dialog via the single Edit-mode Rename button.
    fireEvent.click(editRenameBtn);
    const dialog = await screen.findByTestId(TEST_IDS.DASHBOARD_RENAME_DIALOG);
    const input = within(dialog).getByTestId(TEST_IDS.DASHBOARD_RENAME_INPUT) as HTMLInputElement;
    expect(input.value).toBe('Stale Board');

    // Blank / whitespace input disables submit and immediately displays accessible inline validation.
    fireEvent.change(input, { target: { value: '   ' } });
    const submitBtn = within(dialog).getByTestId(TEST_IDS.DASHBOARD_RENAME_SUBMIT) as HTMLButtonElement;
    expect(submitBtn.disabled).toBe(true);
    const liveAlert = within(dialog).getByRole('alert');
    expect(liveAlert.id).toBe('dashboard-rename-title-error');
    expect(liveAlert.textContent).toContain('empty');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toBe('dashboard-rename-title-error');
    fireEvent.submit(input.closest('form')!);
    expect(renameDashboardCalls).toHaveLength(0);

    // Valid title clears inline validation + ARIA error attributes, submits, persists, and navigates.
    fireEvent.change(input, { target: { value: 'Spring Volume Board' } });
    expect(within(dialog).queryByRole('alert')).toBeNull();
    expect(input.getAttribute('aria-invalid')).toBeNull();
    expect(input.getAttribute('aria-describedby')).toBeNull();
    expect(submitBtn.disabled).toBe(false);
    fireEvent.click(submitBtn);

    await waitFor(() => expect(renameDashboardCalls).toEqual([{ noteId: 'n1', nextTitle: 'Spring Volume Board' }]));
    await waitFor(() => expect(screen.getByTestId('location-probe').textContent).toBe('/dashboard/spring-volume-board'));
    await waitFor(() => {
      const h1 = globalThis.document.querySelector('h1');
      expect(h1?.textContent).toContain('Spring Volume Board');
    });
    expect(globalThis.document.title).toBe('WOD Wiki - Spring Volume Board');
    expect(screen.queryByTestId(TEST_IDS.DASHBOARD_RENAME_DIALOG)).toBeNull();
  });

  it('hides all rename controls on read-only prebuilt dashboards', async () => {
    spyOn(useDashboardsModule, 'useDashboardSource').mockImplementation(((slug: string | undefined, refreshKey?: number) => {
      const base = useFakeDashboardSource(slug, refreshKey);
      return { ...base, source: base.source ? { ...base.source, editable: false } : null };
    }) as never);

    renderPage();
    await waitFor(() => expect(screen.getByText('Volume')).toBeDefined());

    expect(screen.queryByTestId(TEST_IDS.DASHBOARD_HEADER_RENAME_BTN)).toBeNull();
    expect(screen.queryByTestId(TEST_IDS.L3_DASHBOARD_RENAME)).toBeNull();
    expect(screen.queryByTestId(TEST_IDS.RENAME_DASHBOARD_BUTTON)).toBeNull();
  });

  it('shows an inline empty-state CTA with Add widget and Explore metrics when an editable dashboard has zero widgets', async () => {
    storedRaw = `---\ndashboard: true\ntitle: Blank Board\nslug: blank-board\n---\n`;

    renderPage('blank-board');
    const emptyState = await screen.findByTestId(TEST_IDS.DASHBOARD_EMPTY_STATE);
    expect(within(emptyState).getByRole('button', { name: /Add widget/i })).toBeDefined();
    expect(within(emptyState).getByRole('link', { name: /Explore metrics/i }).getAttribute('href')).toBe('/dashboards');

    // Clicking Add widget opens the WidgetComposerDialog directly.
    fireEvent.click(within(emptyState).getByRole('button', { name: /Add widget/i }));
    await waitFor(() => expect(screen.getByRole('dialog')).toBeDefined());
  });
});

describe('DashboardViewPage working-context peek-first wiring', () => {
  it('opens Note and Session rows in EntityPeekDrawer via openPeek while preserving Cmd/Ctrl+Click full-page links', async () => {
    storedRaw = `---
dashboard: true
title: Peek Board
slug: peek-board
---

## Recent Notes

\`\`\`query:list
:note{}
\`\`\`

## Latest Session

\`\`\`query:summary
:session{}
\`\`\`
`;

    spyOn(queryService, 'runFind').mockImplementation((async (parsed?: { target?: string }) => {
      if (parsed?.target === 'session') {
        return {
          parsed: { family: 'find', raw: ':session{}', target: 'session', filters: [] },
          notes: [],
          blocks: [],
          runs: [
            {
              resultId: 'sess-dash-1',
              noteId: 'note-fran-dash',
              timestamp: Date.parse('2026-10-01T10:00:00Z'),
              summary: {
                noteTitle: 'Fran Benchmark',
                elapsedMs: 245_000,
                roundsCompleted: 3,
                totalReps: 90,
                totalVolumeKg: 1000,
                totalDistanceM: 0,
                totalCalories: 0,
                prs: [],
                effortRollups: [],
              },
              segments: [],
              events: [],
            },
          ],
          stages: { selected: 1, matched: 1 },
        };
      }
      return {
        parsed: { family: 'find', raw: ':note{}', target: 'note', filters: [] },
        notes: [
          {
            id: 'note-fran-dash',
            title: 'Fran Benchmark',
            createdAt: Date.parse('2026-10-01T10:00:00Z'),
            type: 'note',
            sourceId: 'journal',
          },
        ],
        blocks: [],
        stages: { selected: 1, matched: 1 },
      };
    }) as never);

    let observedLocation = '';
    function SearchProbe() {
      const loc = useLocation();
      observedLocation = `${loc.pathname}${loc.search}`;
      return null;
    }

    render(
      <NuqsTestingAdapter>
        <MemoryRouter initialEntries={['/dashboard/peek-board']} initialIndex={0}>
          <NavProvider tree={[]}>
            <SearchProbe />
            <Routes>
              <Route path="/dashboard/:slug" element={<DashboardViewPage />} />
            </Routes>
          </NavProvider>
        </MemoryRouter>
      </NuqsTestingAdapter>,
    );

    const noteLink = await screen.findByRole('link', { name: 'Fran Benchmark' });
    expect(noteLink.getAttribute('href')).toBe('/note/note-fran-dash');

    // Cmd/Ctrl+Click must NOT open peek (allows browser native new-tab navigation)
    fireEvent.click(noteLink, { metaKey: true });
    fireEvent.click(noteLink, { ctrlKey: true });
    expect(observedLocation).toBe('/dashboard/peek-board');

    // Normal unmodified click opens EntityPeekDrawer via ?peek=note:... without leaving dashboard
    fireEvent.click(noteLink);
    await waitFor(() => {
      expect(observedLocation).toBe('/dashboard/peek-board?peek=note:note-fran-dash');
    });

    // Clicking Results on the session summary card peeks the session via ?peek=session:...
    const resultsBtn = await screen.findByTestId('session-summary-open-results');
    fireEvent.click(resultsBtn);
    await waitFor(() => {
      expect(observedLocation).toBe('/dashboard/peek-board?peek=session:sess-dash-1');
    });
  });
});

describe('DashboardViewPage shared range, filter inheritance, prebuilt token previews, and undo remove', () => {
  it('wires L3 and canvas RangeSelector (4w / 8w / 16w / All) to setWeeks and clears rangeStart on All', async () => {
    const setWeeksSpy = mock(() => {});
    let currentRange: 4 | 8 | 16 | 'all' = 16;
    spyOn(useAnalyticsRangeModule, 'useAnalyticsRange').mockImplementation((() => [currentRange, setWeeksSpy]) as never);
    const runQuerySpy = spyOn(queryService, 'runQuery').mockImplementation((async (raw: string) => resultOf(raw)) as never);

    const { rerender } = renderPage();
    await waitFor(() => expect(screen.getByText('Volume')).toBeDefined());

    // Canvas toolbar exposes RangeSelector (4w / 8w / 16w / All) and AnalyticsUnitPreference (kg / lb).
    const toolbar = screen.getByTestId('dashboard-canvas-toolbar');
    expect(within(toolbar).getByTestId('range-option-all')).toBeDefined();
    expect(within(toolbar).getByTestId('analytics-unit-preference')).toBeDefined();
    fireEvent.click(within(toolbar).getByTestId('range-option-4'));
    expect(setWeeksSpy).toHaveBeenCalledWith(4);
    fireEvent.click(within(toolbar).getByTestId('range-option-all'));
    expect(setWeeksSpy).toHaveBeenCalledWith('all');

    // When range is 'all', rangeStart and rangeEnd are undefined (unbounded).
    runQuerySpy.mockClear();
    currentRange = 'all';
    rerender(
      <NuqsTestingAdapter>
        <MemoryRouter initialEntries={['/dashboard/stale-board']} initialIndex={0}>
          <NavProvider tree={[]}>
            <Routes>
              <Route path="/dashboard/:slug" element={<DashboardViewPage />} />
            </Routes>
            <SecondaryNav />
          </NavProvider>
        </MemoryRouter>
      </NuqsTestingAdapter>,
    );
    await waitFor(() => {
      expect(runQuerySpy).toHaveBeenCalledWith(
        'sum:totalVolume{}',
        expect.objectContaining({ rangeStart: undefined, rangeEnd: undefined }),
      );
    });
  });

  it('filters widgets transiently via the canvas Filter bar and allows live goal-token previews on prebuilt boards', async () => {
    storedRaw = `---
dashboard: true
title: Road to a 560 kg Total
slug: road-to-560-total
dashboard.squatGoal: 200
---

\`\`\`query
title: Squat goal
view: goal-rings
goal: $squatGoal
query: max:calc.e1rm{effort:back-squat}
\`\`\`

\`\`\`query
title: Weekly tonnage
view: value
query: sum:totalVolume{}
\`\`\`
`;
    let cachedSource: ReturnType<typeof useFakeDashboardSource>['source'] = null;
    let cachedBaseSource: ReturnType<typeof useFakeDashboardSource>['source'] = null;
    spyOn(useDashboardsModule, 'useDashboardSource').mockImplementation(((slug: string | undefined, refreshKey?: number) => {
      const base = useFakeDashboardSource(slug, refreshKey);
      if (base.source !== cachedBaseSource) {
        cachedBaseSource = base.source;
        cachedSource = base.source
          ? { ...base.source, title: 'Road to a 560 kg Total', editable: false }
          : null;
      }
      return {
        ...base,
        source: cachedSource,
      };
    }) as never);
    const runQuerySpy = spyOn(queryService, 'runQuery').mockImplementation((async (raw: string) => resultOf(raw)) as never);

    renderPage('road-to-560-total');
    await waitFor(() => expect(screen.getByText('Weekly tonnage')).toBeDefined());

    // Prebuilt token input is interactive (never disabled) and shows Modified — Clone to save on change.
    const squatInput = screen.getByLabelText('Token squatGoal') as HTMLInputElement;
    expect(squatInput.disabled).toBe(false);
    fireEvent.change(squatInput, { target: { value: '220' } });
    fireEvent.blur(squatInput);

    await waitFor(() => expect(screen.getByTestId('prebuilt-tokens-modified')).toBeDefined());
    expect(screen.getByTestId('prebuilt-tokens-modified').textContent).toContain('Modified — Clone to save');

    // Entering a shared filter via the WqlComposer Filter bar inherits into widget queries transiently.
    const filterBar = screen.getByTestId('dashboard-scope-filter-bar');
    const inlineInput = within(filterBar).getByTestId('wql-inline-text-input');
    fireEvent.change(inlineInput, { target: { value: 'effort:deadlift' } });
    fireEvent.keyDown(within(filterBar).getByTestId('wql-picker-search'), { key: 'Enter' });

    await waitFor(() => {
      expect(runQuerySpy).toHaveBeenCalledWith(
        'sum:totalVolume{effort:deadlift}',
        expect.anything(),
      );
    });
    // Squat widget pins its own effort:back-squat, so it surfaces the unified Pinned filter badge.
    expect(screen.getByTestId('widget-locked-window-badge').textContent).toContain('Pinned filter');

    // Reset clears transient edits cleanly.
    fireEvent.click(screen.getByTestId('reset-transient-tokens'));
    await waitFor(() => expect(screen.queryByTestId('prebuilt-tokens-modified')).toBeNull());
    expect(screen.queryByTestId('dashboard-scope-filter-clear')).toBeNull();
  });

  it('preserves transient token edits when async source metadata settles (editable undefined → false)', async () => {
    storedRaw = `---
dashboard: true
title: Resolve Race
dashboard.squatGoal: 200
---

\`\`\`query
title: Weekly tonnage
view: value
query: sum:totalVolume{}
\`\`\`
`;
    let currentSource: Record<string, unknown> = {
      slug: 'resolve-race',
      title: 'Resolve Race',
      rawContent: storedRaw,
      editable: undefined as unknown as boolean,
      noteId: 'n1',
    };
    spyOn(useDashboardsModule, 'useDashboardSource').mockImplementation((() => ({
      source: currentSource,
      loading: false,
    })) as never);
    spyOn(queryService, 'runQuery').mockImplementation((async (raw: string) => resultOf(raw)) as never);

    const buildTree = () => (
      <NuqsTestingAdapter>
        <MemoryRouter initialEntries={['/dashboard/resolve-race']} initialIndex={0}>
          <NavProvider tree={[]}>
            <Routes>
              <Route path="/dashboard/:slug" element={<DashboardViewPage />} />
              <Route path="/dashboards" element={<div data-testid="dashboards-landing" />} />
            </Routes>
            <SecondaryNav />
          </NavProvider>
        </MemoryRouter>
      </NuqsTestingAdapter>
    );

    const { rerender } = render(buildTree());
    const input = await screen.findByLabelText('Token squatGoal', {}, { timeout: 3000 });

    fireEvent.change(input, { target: { value: '220' } });
    fireEvent.blur(input);
    await waitFor(() => expect(screen.getByTestId('prebuilt-tokens-modified')).toBeDefined(), { timeout: 3000 });

    // Async source resolution finishes after the edit committed.
    currentSource = { ...currentSource, editable: false };
    await act(async () => {
      rerender(buildTree());
    });

    expect(screen.getByTestId('prebuilt-tokens-modified')).toBeDefined();
    expect((screen.getByLabelText('Token squatGoal') as HTMLInputElement).value).toBe('220');
  });

  it('manages custom goal tokens via the Edit-mode Goal tokens popover and offers Undo toast on widget removal', async () => {
    const toastModule = await import('@/hooks/use-toast');
    const toastSpy = spyOn(toastModule, 'toast');

    try {
      renderPage();
      await waitFor(() => expect(screen.getByText('Volume')).toBeDefined());

      // Enter Edit mode via canvas toolbar button (single canonical DASHBOARD_EDIT_TOGGLE).
      fireEvent.click(screen.getByTestId(TEST_IDS.DASHBOARD_EDIT_TOGGLE));

      // Open Goal tokens popover and add a new $squatGoal token.
      fireEvent.click(screen.getByTestId('goal-tokens-trigger'));
      const popover = await screen.findByTestId('goal-tokens-popover');
      fireEvent.change(within(popover).getByTestId('goal-token-new-name'), { target: { value: 'squatGoal' } });
      fireEvent.change(within(popover).getByTestId('goal-token-new-value'), { target: { value: '200' } });
      fireEvent.click(within(popover).getByTestId('goal-token-add-submit'));

      await waitFor(() => expect(storedRaw).toContain('dashboard.squatGoal: 200'));

      // Remove widget via overflow menu and trigger Undo from the toast action.
      const beforeRemove = storedRaw;
      fireEvent.click(screen.getByTestId('widget-actions-w0'));
      fireEvent.click(await screen.findByTestId('widget-remove-w0'));

      await waitFor(() => expect(storedRaw).not.toContain('sum:totalVolume{}'));
      const undoCall = toastSpy.mock.calls.find(
        (call) => (call[0] as { title?: unknown })?.title === 'Widget removed',
      )?.[0] as { action?: { label?: string; onAction?: () => void } } | undefined;
      expect(undoCall?.action?.label).toBe('Undo');

      await act(async () => {
        undoCall?.action?.onAction?.();
      });
      await waitFor(() => expect(storedRaw).toBe(beforeRemove));
    } finally {
      toastSpy.mockRestore();
    }
  });
});


describe('DashboardViewPage sample-data card spacing (WW-315)', () => {
  it('wraps the layout="card" SampleDataPrompt in an mb-4 margin wrapper at 375px', async () => {
    // Empty vault: countEvents -> 0 puts the page in the hasFacts === false
    // branch that renders the card-layout prompt (installSpies mocks
    // hasSampleData -> false so the card shows the load prompt).
    spyOn(storageService, 'countEvents').mockImplementation((async () => 0) as never);

    renderPage();

    const loadButton = await screen.findByTestId(TEST_IDS.SAMPLE_DATA_LOAD_BUTTON);
    // The prompt must sit inside a trailing-margin wrapper so the first
    // widget card keeps vertical spacing at 375px.
    const wrapper = loadButton.closest('div.mb-4');
    expect(wrapper).toBeTruthy();
  });
});
