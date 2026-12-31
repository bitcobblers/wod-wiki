import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from 'bun:test';

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { EditorView } from '@codemirror/view';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { parseQuery, isFindQuery, type FindQueryResult, type ParsedAggregateQuery, type ParsedFindQuery, type QueryResult } from '@bitcobblers/wod-wiki-engine';
import { queryService } from '@/services/queryService';
import * as sampleModule from '@/services/analytics/sample';
import { dashboardNotes } from '../../services/dashboardNotes';
import { journalNotes } from '../../services/journalNotes';

function resultOf(raw: string): QueryResult {
  return {
    parsed: parseQuery(raw) as ParsedAggregateQuery,
    series: [],
    stages: { selected: 0, buckets: 0, aggregated: 0, groups: 0 },
    matched: [],
  };
}

function scalarResult(raw: string): QueryResult {
  return {
    parsed: parseQuery(raw) as ParsedAggregateQuery,
    series: [{ key: 'total', label: 'total', points: [{ ts: Date.now(), value: 42 }], unit: 'kg' }],
    stages: { selected: 1, buckets: 1, aggregated: 1, groups: 0 },
    matched: [{ timestamp: Date.now(), value: 42, metricKey: 'totalVolume' } as unknown as QueryResult['matched'][number]],
  };
}

function findResultOf(raw: string): FindQueryResult {
  return {
    parsed: parseQuery(raw) as ParsedFindQuery,
    notes: [],
    blocks: [],
    stages: { selected: 0, matched: 0 },
  };
}

// A feed note with a parseable date — feeds the date-grouped find results.
const FEED_NOTE = {
  id: 'feeds/stronglifts/2026-07-01--5x5',
  title: 'StrongLifts 5×5',
  createdAt: Date.parse('2026-07-01T10:00:00Z'),
  type: 'note',
  sourceId: 'notebook:stronglifts',
} as unknown as FindQueryResult['notes'][number];

// Page runs carry { rangeStart, rangeEnd, preferredUnit } options; the
// diagnostics-strip executor calls runQuery(ast.raw) bare. Tests use the
// argument shape to tell the two apart (run-on-submit vs live counts).
let runQueryCalls: Array<{ raw: string; hasOptions: boolean }> = [];
let runQueryImpl = async (raw: string) => resultOf(raw);
let runFindCalls: string[] = [];
let runFindImpl = async (raw: string) => findResultOf(raw);

let sampleDataPresent = false;

import { buildDashboardDocument, buildDashboardScaffold, parseDashboardNote, type DashboardScaffoldOptions } from '@bitcobblers/wod-wiki-wql';

// The save flow persists through dashboardNotes; tests observe the atomic
// writes (exact WQL, zero Weekly Trend, failure surface) without real storage.
let createdDashboards: Array<{ id: string; title: string; slug: string; rawContent: string; options?: DashboardScaffoldOptions }> = [];
let createDashboardImpl = async (title: string, options?: DashboardScaffoldOptions) => {
  const rawContent = buildDashboardScaffold(title, options);
  const note = { id: `dash-${createdDashboards.length + 1}`, title, slug: title.toLowerCase().replace(/\s+/g, '-'), rawContent, options };
  createdDashboards.push(note);
  return note;
};
let noteUpdates: Array<{ id: string; rawContent: string }> = [];
let updateImpl = async (id: string, rawContent: string) => {
  noteUpdates.push({ id, rawContent });
  return { id, rawContent };
};

import { AnalyticsExplorerPage } from './AnalyticsExplorerPage';
import { NavProvider } from '../../nav/NavContext';
import { SecondaryNav } from '../../nav/SecondaryNav';
import { NuqsAdapter } from 'nuqs/adapters/react-router/v7';
import { TEST_IDS } from '@/lib/testIds';
import { EXAMPLE_QUERIES } from '@/utils/analytics/explorerQueries';

afterEach(cleanup);
afterEach(() => mock.restore());

// Spies over the production singletons — no module replacement, so sibling
// test files in the same process keep their real imports.
function installSpies(): void {
  spyOn(queryService, 'runQuery').mockImplementation((async (raw: string, options?: unknown) => {
    runQueryCalls.push({ raw, hasOptions: options !== undefined });
    return runQueryImpl(raw);
  }) as never);
  spyOn(queryService, 'runFind').mockImplementation((async (parsed: { raw?: string }) => {
    runFindCalls.push(parsed.raw ?? '');
    return runFindImpl(parsed.raw ?? '');
  }) as never);
  spyOn(sampleModule, 'loadSampleData').mockImplementation((async () => { sampleDataPresent = true; return { facts: 120, notesCreated: 56, sessionsCreated: 56 }; }) as never);
  spyOn(sampleModule, 'purgeSampleData').mockImplementation((async () => { sampleDataPresent = false; }) as never);
  spyOn(sampleModule, 'hasSampleData').mockImplementation((async () => sampleDataPresent) as never);
  spyOn(dashboardNotes, 'createDashboard').mockImplementation((async (title?: string, options?: DashboardScaffoldOptions) => createDashboardImpl(title ?? 'New Dashboard', options)) as never);
  spyOn(dashboardNotes, 'cloneDashboard').mockImplementation((async () => ({ id: 'clone' })) as never);
  spyOn(journalNotes, 'update').mockImplementation((async (note: { id: string }, rawContent: string) => updateImpl(note.id, rawContent)) as never);
}

let capturedNavigate: ReturnType<typeof useNavigate>;
function NavProbe() {
  capturedNavigate = useNavigate();
  return null;
}

function renderPage(initialQuery: string) {
  const suffix = initialQuery ? `?q=${encodeURIComponent(initialQuery)}` : '';
  return render(
    <MemoryRouter initialEntries={[`/dashboards${suffix}`]} initialIndex={0}>
      <NuqsAdapter>
        <NavProvider tree={[]}>
          <NavProbe />
          <AnalyticsExplorerPage />
          <SecondaryNav />
        </NavProvider>
      </NuqsAdapter>
    </MemoryRouter>,
  );
}

const pageRuns = () => runQueryCalls.filter((c) => c.hasOptions).map((c) => c.raw);

describe('AnalyticsExplorerPage', () => {
  beforeEach(() => {
    installSpies();
    runQueryCalls = [];
    runFindCalls = [];
    runQueryImpl = async (raw: string) => resultOf(raw);
    runFindImpl = async (raw: string) => findResultOf(raw);
    createdDashboards = [];
    noteUpdates = [];
    createDashboardImpl = async (title: string, options?: DashboardScaffoldOptions) => {
      const rawContent = buildDashboardScaffold(title, options);
      const note = { id: `dash-${createdDashboards.length + 1}`, title, slug: title.toLowerCase().replace(/\s+/g, '-'), rawContent, options };
      createdDashboards.push(note);
      return note;
    };
    updateImpl = async (id: string, rawContent: string) => {
      noteUpdates.push({ id, rawContent });
      return { id, rawContent };
    };
  });

  it('lands on a valid default draft — no parse error, grammar as placeholder', () => {
    renderPage('');

    // The first-visit state is calm: a seeded valid draft, not `sum:`.
    expect(screen.queryByText(/Cannot parse/)).toBeNull();
    expect(screen.getByTestId('draft-validity').textContent).toContain('valid');
    expect(screen.getByTestId('wql-text-input').getAttribute('aria-placeholder')).toContain('agg:metric{filters}');
  });

  it('clicking a filter chip in explorer-meta opens its clause inspector', async () => {
    renderPage(':note{tags:pr}');
    const meta = await waitFor(() => screen.getByTestId('explorer-meta'));
    const filterButtons = within(meta).getAllByRole('button');
    const tagBtn = filterButtons.find((btn) => btn.textContent === 'tags' || btn.textContent === 'effort');
    if (tagBtn) {
      fireEvent.click(tagBtn);
      await waitFor(() => expect(screen.getByTestId('wql-clause-editor')).toBeDefined());
    }
  });

  it('the dashboards landing actually searches dashboards (:dashboard{} runs on landing)', async () => {
    renderPage('');
    await waitFor(() => expect(runFindCalls).toContain(':dashboard{}'));
  });

  it('a deep-linked ?q= wins over the landing search', async () => {
    renderPage('sum:totalVolume{}');
    await waitFor(() => expect(pageRuns()).toContain('sum:totalVolume{}'));
    expect(runFindCalls).not.toContain(':dashboard{}');
  });

  it('houses the 13 Explorer examples inside the inline Explorer bar popover and runs selected examples', async () => {
    renderPage('avg:tis{} by {round}');
    await waitFor(() => expect(pageRuns()).toContain('avg:tis{} by {round}'));

    const inlineBar = screen.getByTestId(TEST_IDS.EXPLORER_INLINE_BAR);
    const trigger = within(inlineBar).getByTestId(TEST_IDS.EXPLORER_EXAMPLES_TRIGGER);
    expect(trigger.textContent).toContain(`Examples (${EXAMPLE_QUERIES.length})`);
    expect(screen.queryByTestId(TEST_IDS.EXPLORER_EXAMPLES_POPOVER)).toBeNull();

    fireEvent.click(trigger);
    const popover = screen.getByTestId(TEST_IDS.EXPLORER_EXAMPLES_POPOVER);
    expect(within(popover).getAllByRole('menuitem')).toHaveLength(EXAMPLE_QUERIES.length);

    fireEvent.click(within(popover).getByText('Weekly strength volume'));
    await waitFor(() =>
      expect(pageRuns()).toContain('sum:totalVolume{discipline:strength} by {week}'),
    );
    expect(screen.queryByTestId(TEST_IDS.EXPLORER_EXAMPLES_POPOVER)).toBeNull();
  });

  it('hides pipeline anatomy behind the Inspect pipeline disclosure', async () => {
    renderPage('sum:totalVolume{}');
    await waitFor(() => expect(pageRuns()).toContain('sum:totalVolume{}'));

    // Collapsed by default; stage counts appear once opened.
    expect(screen.queryByTestId('pipeline-anatomy')).toBeNull();
    fireEvent.click(await waitFor(() => screen.getByTestId('inspect-pipeline')));
    await waitFor(() => expect(screen.getByTestId('pipeline-anatomy')).toBeDefined());
  });

  it('renders find results in the Library date-grouped format', async () => {
    runFindImpl = async (raw: string) => ({
      ...findResultOf(raw),
      notes: [FEED_NOTE],
      stages: { selected: 1, matched: 1 },
    });
    renderPage(':note{tags:pr,source:journal}');

    // The shared entry pipeline renders the same grouped rows as the Library.
    await waitFor(() => expect(screen.getByTestId('library-group-count').textContent).toBe('1'));
    expect(screen.getByTestId('library-row-note').textContent).toContain('StrongLifts 5×5');
  });

  it('Save seeds the composer with the exact current draft — no reconstruction', async () => {
    renderPage(':note{tags:pr,source:journal}');
    await waitFor(() => expect(screen.getByTestId('save-query')).toBeDefined());

    fireEvent.click(screen.getByTestId('save-query'));

    // Dataset: the find query is the subset (data source).
    expect(screen.getByTestId('widget-composer-subset').textContent).toContain(':note{tags:pr,source:journal}');
    // The calculation composer seeds the EXACT draft (never a sum:{}
    // reconstruction) — the live preview is what gets persisted.
    await waitFor(() => expect(screen.getByTestId('widget-composer-wql').textContent).toContain(':note{tags:pr,source:journal}'));
    // The seeded find is itself a valid table widget — Step 1 Next is ready.
    expect(screen.getByTestId(TEST_IDS.ADD_DASHBOARD_STEP_NEXT).getAttribute('disabled')).toBeNull();
    // Advance to Step 2 — Destination defaults to creating a new dashboard.
    fireEvent.click(screen.getByTestId(TEST_IDS.ADD_DASHBOARD_STEP_NEXT));
    await waitFor(() =>
      expect(screen.getByTestId('dashboard-dest-new').getAttribute('aria-pressed')).toBe('true'),
    );
    expect(screen.getByTestId('widget-composer-apply').getAttribute('disabled')).toBeNull();
  });

  it('promotes a seeded find only when the widget sentence action is clicked', async () => {
    renderPage(':note{tags:pr,source:journal}');
    fireEvent.click(await waitFor(() => screen.getByTestId('save-query')));

    fireEvent.click(await waitFor(() => screen.getByTestId('widget-promote-to-chart')));

    expect(screen.getByTestId('widget-composer-wql').textContent).toBe(
      'sum:totalVolume{} by {week} where :note{tags:pr,source:journal}',
    );
    expect(screen.getByTestId('widget-composer-type')).toHaveProperty('value', 'timeseries');
    expect(screen.getByTestId('widget-sentence-metric')).toHaveProperty('value', 'totalVolume');
    expect(screen.getByTestId('widget-sentence-group')).toHaveProperty('value', 'week');
    expect(screen.getByTestId('widget-legend-bar')).toBeDefined();
    expect(screen.getByTestId(TEST_IDS.ADD_DASHBOARD_STEP_NEXT).getAttribute('disabled')).toBeNull();
  });

  it('Save persists the exact composed WQL as the only widget on a new dashboard (WW-243)', async () => {
    renderPage(':note{tags:pr,source:journal}');
    fireEvent.click(await waitFor(() => screen.getByTestId('save-query')));

    // Commit a full valid calculation through the composer, replacing the
    // exact find seed.
    const dialog = await waitFor(() => screen.getByRole('dialog'));
    const editorEl = await waitFor(() => within(dialog).getByTestId('wql-text-input'));
    const cm = EditorView.findFromDOM(editorEl)!;
    act(() => {
      cm.dispatch({ changes: { from: 0, to: cm.state.doc.length, insert: 'sum:totalVolume{} where :note{tags:pr,source:journal}' } });
    });
    await waitFor(() =>
      expect(screen.getByTestId('widget-composer-wql').textContent).toContain('sum:totalVolume{} where :note{tags:pr,source:journal}'),
    );

    fireEvent.change(screen.getByTestId('widget-composer-title'), { target: { value: 'PR Volume' } });
    fireEvent.click(screen.getByTestId(TEST_IDS.ADD_DASHBOARD_STEP_NEXT));
    const newTitleInput = await waitFor(() => screen.getByTestId('dashboard-new-title'));
    fireEvent.change(newTitleInput, { target: { value: 'My Board' } });
    fireEvent.click(screen.getByTestId('widget-composer-apply'));

    await waitFor(() => expect(createdDashboards.length).toBe(1));
    expect(noteUpdates.length).toBe(0);
    expect(createdDashboards[0].title).toBe('My Board');
    const raw = createdDashboards[0].rawContent;
    // Self-contained YAML ```query fence: title + exact WQL, zero Weekly Trend.
    expect(raw).toContain('title: PR Volume');
    expect(raw).toContain('```query');
    expect(raw).toContain('sum:totalVolume{} where :note{tags:pr,source:journal}');
    expect(raw).not.toContain('Weekly Trend');
    const parsed = parseDashboardNote(raw);
    const doc = buildDashboardDocument(parsed.sections, parsed.meta);
    expect(doc.widgets.map((w) => w.title)).toEqual(['PR Volume']);
  });

  it('Save keeps the draft open with a visible error when persistence fails', async () => {
    createDashboardImpl = async () => { throw new Error('quota exceeded'); };
    renderPage(':note{tags:pr,source:journal}');
    fireEvent.click(await waitFor(() => screen.getByTestId('save-query')));

    const dialog = await waitFor(() => screen.getByRole('dialog'));
    const editorEl = await waitFor(() => within(dialog).getByTestId('wql-text-input'));
    const cm = EditorView.findFromDOM(editorEl)!;
    act(() => {
      cm.dispatch({ changes: { from: 0, to: cm.state.doc.length, insert: 'sum:totalVolume{} where :note{tags:pr,source:journal}' } });
    });
    await waitFor(() => expect(screen.getByTestId(TEST_IDS.ADD_DASHBOARD_STEP_NEXT).getAttribute('disabled')).toBeNull());
    fireEvent.click(screen.getByTestId(TEST_IDS.ADD_DASHBOARD_STEP_NEXT));
    fireEvent.click(await waitFor(() => screen.getByTestId('widget-composer-apply')));

    await waitFor(() =>
      expect(screen.getByTestId('dashboard-save-error').textContent).toContain('quota exceeded'),
    );
    // Nothing silently dropped: the dialog (and draft) is still open.
    expect(screen.getByTestId('widget-composer-apply')).toBeDefined();
    expect(createdDashboards.length).toBe(0);
    expect(noteUpdates.length).toBe(0);
  });

  it('shows the records behind a calculation as a Library-style list', async () => {
    // The chart renders data (WW-029: the records disclosure only shows
    // alongside a non-empty calculation).
    runQueryImpl = async (raw: string) => ({
      ...resultOf(raw),
      series: [{ key: 'totalVolume', label: 'Total volume', points: [{ ts: Date.now(), value: 42 }], unit: 'kg' }],
      stages: { selected: 1, buckets: 1, aggregated: 1, groups: 1 },
      scalar: 42,
      matched: [{ timestamp: Date.now(), value: 42, metricKey: 'totalVolume' } as unknown as QueryResult['matched'][number]],
    });
    runFindImpl = async (raw: string) => ({
      ...findResultOf(raw),
      notes: raw.includes('tags:pr') ? [FEED_NOTE] : [],
      stages: { selected: 1, matched: 1 },
    });
    renderPage('sum:totalVolume{tags:pr} by {week}');

    // Chart pipeline ran…
    await waitFor(() => expect(pageRuns()).toContain('sum:totalVolume{tags:pr} by {week}'));
    // …and the derived records query sits behind the Records disclosure.
    expect(screen.queryByTestId('records-wql')).toBeNull();
    fireEvent.click(await waitFor(() => screen.getByTestId('records-toggle')));
    // Semantic, not spelling: the derived records query is a find over the
    // chart's tags filter with no clipped window when Explorer is on 'all' (WW-149).
    await waitFor(() => {
      const parsed = parseQuery(screen.getByTestId('records-wql').textContent ?? '');
      expect(isFindQuery(parsed)).toBe(true);
      if (isFindQuery(parsed)) {
        expect(parsed.filters.some((f) => f.key === 'tags' && f.values.some((v) => v.value === 'pr'))).toBe(true);
        expect(parsed.window).toBeUndefined();
      }
    });
    // Switching RangeSelector to 16w applies the 16-week window to recordsWql too.
    const inlineBar = screen.getByTestId(TEST_IDS.EXPLORER_INLINE_BAR);
    fireEvent.click(within(inlineBar).getByText('16w'));
    await waitFor(() => {
      const parsed = parseQuery(screen.getByTestId('records-wql').textContent ?? '');
      expect(isFindQuery(parsed)).toBe(true);
      if (isFindQuery(parsed)) {
        expect(parsed.window).toEqual({ kind: 'relative', size: 16, unit: 'w' });
      }
    });
    await waitFor(() => expect(screen.getByTestId('library-row-note').textContent).toContain('StrongLifts 5×5'));
  });

  it('derives the records behind a piped calculation from its source stage instead of crashing (WW-402)', async () => {
    // `:note{…} | :sum{…}` parses as a pipeline whose filters live on the source
    // stage; the top-level parse has no `filters`, which previously threw
    // "Cannot read properties of undefined (reading 'filter')" and blanked the app.
    runQueryImpl = async (raw: string) => ({
      ...resultOf(raw),
      series: [{ key: 'totalVolume', label: 'Total volume', points: [{ ts: Date.now(), value: 42 }], unit: 'kg' }],
      stages: { selected: 1, buckets: 1, aggregated: 1, groups: 1 },
      scalar: 42,
      matched: [{ timestamp: Date.now(), value: 42, metricKey: 'totalVolume' } as unknown as QueryResult['matched'][number]],
    });
    runFindImpl = async (raw: string) => ({ ...findResultOf(raw), notes: [], stages: { selected: 0, matched: 0 } });
    // `tags` is a note-compatible filter (fact-row filters like `discipline` are
    // excluded from records by design, same as the plain-aggregate branch).
    const piped = ':note{tags:recovery} | :sum{metric:totalVolume} by {week} last 8w';
    renderPage(piped);

    // The chart pipeline runs the authored query and the page stays mounted.
    await waitFor(() => expect(pageRuns()).toContain(piped));
    expect(screen.getByTestId(TEST_IDS.EXPLORER_INLINE_BAR)).toBeTruthy();
    expect(screen.queryByText(/Page not found/i)).toBeNull();

    // Records behind the calculation = the source find (note-compatible filter),
    // windowed by the transform's `last 8w` since the source carries no window.
    fireEvent.click(await waitFor(() => screen.getByTestId('records-toggle')));
    await waitFor(() => {
      const parsed = parseQuery(screen.getByTestId('records-wql').textContent ?? '');
      expect(isFindQuery(parsed)).toBe(true);
      if (isFindQuery(parsed)) {
        expect(parsed.target).toBe('note');
        expect(parsed.filters.some((f) => f.key === 'tags' && f.values.some((v) => v.value === 'recovery'))).toBe(true);
        expect(parsed.window).toEqual({ kind: 'relative', size: 8, unit: 'w' });
      }
    });
  });

  it('hides the records disclosure when the calculation is empty — no "50 records" beside an empty chart (WW-029)', async () => {
    // The calculation has no data in range…
    runQueryImpl = async (raw: string) => resultOf(raw);
    // …but the records query still matches one unscoped note. The fetch is
    // deferred (all pending callers resolve together — re-runs cancel the
    // first fetch) so the assertion below observes the settled state, not
    // the pre-fetch render.
    const pendingResolvers: Array<() => void> = [];
    runFindImpl = async (raw: string) => {
      const { promise, resolve } = Promise.withResolvers<void>();
      pendingResolvers.push(resolve);
      await promise;
      return {
        ...findResultOf(raw),
        notes: raw.includes('tags:pr') ? [FEED_NOTE] : [],
        stages: { selected: 1, matched: 1 },
      };
    };
    renderPage('sum:totalVolume{tags:pr} by {week}');

    await waitFor(() => expect(pageRuns()).toContain('sum:totalVolume{tags:pr} by {week}'));
    await waitFor(() => expect(screen.getByTestId('sample-data-load-button')).toBeTruthy());
    await waitFor(() => expect(pendingResolvers.length).toBeGreaterThan(0));
    // Records resolve behind the closed disclosure…
    await act(async () => { pendingResolvers.splice(0).forEach((resolve) => resolve()); });
    await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
    // …yet an empty calculation must not advertise a record count beside
    // "no data" — the whole disclosure stays hidden (WW-029).
    expect(screen.queryByTestId('records-toggle')).toBeNull();
    expect(screen.queryByTestId('records-wql')).toBeNull();
  });

  it('unifies RangeSelector + Units inside the inline Explorer bar, relocates Available fields below StickyPageHeader, and keeps L3 empty', async () => {
    const { container } = renderPage('sum:totalVolume{}');
    await waitFor(() => expect(pageRuns()).toContain('sum:totalVolume{}'));

    // Explorer hides L3 rail (0px resting L3).
    expect(screen.queryByTestId('l3-analytics-controls')).toBeNull();
    expect(screen.queryByTestId('l3-actions')).toBeNull();

    // Available fields sits BELOW StickyPageHeader in document order.
    const stickyHeader = container.querySelector('[data-page-sticky-boundary="true"]')!;
    const availableFields = screen.getByTestId('available-fields');
    expect(Boolean(stickyHeader.compareDocumentPosition(availableFields) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);

    // Inline Explorer bar holds unified RangeSelector (4w/8w/16w), Units (kg/lb), Run, and Save.
    const inlineBar = screen.getByTestId(TEST_IDS.EXPLORER_INLINE_BAR);
    expect(within(inlineBar).getByText('4w')).toBeDefined();
    expect(within(inlineBar).getByTestId(TEST_IDS.EXPLORER_UNIT_KG)).toBeDefined();
    expect(within(inlineBar).getByTestId(TEST_IDS.EXPLORER_UNIT_LB)).toBeDefined();
    expect(within(inlineBar).getByTestId(TEST_IDS.EXPLORER_RUN_BTN)).toBeDefined();
    expect(within(inlineBar).getByTestId('save-query')).toBeDefined();

    // Changing the unified RangeSelector re-runs the submitted analytics query.
    const runsBefore = pageRuns().length;
    fireEvent.click(within(inlineBar).getByText('4w'));
    await waitFor(() => expect(pageRuns().length).toBeGreaterThan(runsBefore));
  });

  it('renders the shared WqlComposer in place of the legacy WqlQueryComposer', () => {
    renderPage('');
    expect(screen.getByTestId('wql-composer')).toBeDefined();
    // Legacy composer markers are gone.
    expect(screen.queryByText('Composition Mode:')).toBeNull();
    expect(screen.queryByTestId('wql-query-field')).toBeNull();
  });

  it('hydrates the composer from ?q= and runs the query', async () => {
    renderPage('sum:totalVolume{discipline:strength} by {week}');

    // The draft hydrated verbatim (valid indicator, no rewrite)…
    await waitFor(() => expect(screen.getByTestId('draft-validity').textContent).toContain('valid'));
    // …and the deep-linked query ran.
    await waitFor(() => expect(pageRuns()).toContain('sum:totalVolume{discipline:strength} by {week}'));
  });

  it('updates parsed chips while editing before running the query', async () => {
    // An example query with a tag filter — the L2 panel deep-links it as ?q=.
    renderPage('sum:totalVolume{discipline:strength} by {week}');

    // The parsed chips render inside the Inspect pipeline disclosure.
    fireEvent.click(await waitFor(() => screen.getByTestId('inspect-pipeline')));

    // Wait for the initial run to complete and the filter chip to appear.
    await waitFor(() => expect(screen.queryByText('discipline:strength')).not.toBeNull());

    // Remove the filter using the composer pill; this should not submit a new query.
    fireEvent.click(screen.getByTestId('token-slot-remove-discipline'));

    // The chip should disappear immediately because the anatomy is driven by the live draft.
    await waitFor(() => expect(screen.queryByText('discipline:strength')).toBeNull());
  });

  it('runs on submit only: edits do not re-run, Run Query runs the current draft', async () => {
    renderPage('sum:totalVolume{discipline:strength} by {week}');
    await waitFor(() => expect(pageRuns()).toContain('sum:totalVolume{discipline:strength} by {week}'));

    // Edit the draft (remove the discipline filter) — no page run may follow.
    fireEvent.click(screen.getByTestId('token-slot-remove-discipline'));
    await waitFor(() => expect(screen.getByTestId('token-slot-metric')).toBeDefined());
    expect(pageRuns()).not.toContain('sum:totalVolume{} by {week}');

    // Submit via the composer-owned Run button — the page runs the edited draft.
    fireEvent.click(screen.getByRole('button', { name: 'Run' }));
    await waitFor(() => expect(pageRuns()).toContain('sum:totalVolume{} by {week}'));
  });

  it('restores composer state on browser back and re-runs the restored query', async () => {
    renderPage('sum:totalVolume{discipline:strength} by {week}');
    await waitFor(() => expect(screen.getByTestId('token-slot-metric').textContent).toContain('totalVolume'));

    // The L2 panel's example row pushes the second example as a URL — same
    // history shape the promoted examples produce.
    void capturedNavigate(`/dashboards?q=${encodeURIComponent('avg:tis{effort:thruster} by {week}')}`);
    await waitFor(() => expect(screen.getByTestId('token-slot-metric').textContent).toContain('tis'));

    const runsBeforeBack = pageRuns().length;

    // Back restores the previous composer state…
    void capturedNavigate(-1);
    await waitFor(() => expect(screen.getByTestId('token-slot-metric').textContent).toContain('totalVolume'));
    expect(screen.getByTestId('token-slot-discipline').textContent).toContain('strength');

    // …and re-runs what it restored.
    await waitFor(() => expect(pageRuns().length).toBeGreaterThan(runsBeforeBack));
    expect(pageRuns()[pageRuns().length - 1]).toBe('sum:totalVolume{discipline:strength} by {week}');
  });

  it('meta-line metric chip selection populates the composer and submits', async () => {
    renderPage('sum:reps{}');

    fireEvent.click(await waitFor(() => screen.getByText('tis')));
    await waitFor(() => expect(screen.getByTestId('token-slot-metric').textContent).toContain('tis'));
    await waitFor(() => expect(pageRuns()).toContain('sum:tis{}'));
  });

  it('enables metric chips on a find and submits the promoted chart', async () => {
    renderPage(':note{tags:pr,source:journal} last 8w');

    const chip = await waitFor(() => screen.getByText('tis'));
    expect(chip.getAttribute('disabled')).toBeNull();
    fireEvent.click(chip);

    await waitFor(() => expect(pageRuns()).toContain(
      'sum:tis{} by {week} last 8w where :note{tags:pr,source:journal}',
    ));
  });

  it('promotes a find to weekly volume from the sentence control', async () => {
    renderPage(':note{effort:back-squat}');

    fireEvent.click(await waitFor(() => screen.getByTestId('explorer-promote-to-chart')));

    await waitFor(() => expect(pageRuns()).toContain(
      'sum:totalVolume{effort:back-squat} by {week}',
    ));
  });

  it('dispatches find queries through runFind', async () => {
    renderPage(':note{tags:pr,source:journal}');

    await waitFor(() => expect(runFindCalls).toContain(':note{tags:pr,source:journal}'));
    await waitFor(() => expect(screen.queryByText('No notes found.')).not.toBeNull());
  });

  it('runs a non-composer-restorable deep link (negated filter) and still shows pipeline telemetry', async () => {
    // The clause model cannot restore `!tags:fran` (wqlToClauses returns null),
    // but the query must still run and PipelineAnatomy must still appear —
    // the legacy page showed telemetry for any deep-linked q.
    renderPage('sum:totalVolume{!tags:fran}');

    await waitFor(() => expect(pageRuns()).toContain('sum:totalVolume{!tags:fran}'));
    fireEvent.click(await waitFor(() => screen.getByTestId('inspect-pipeline')));
    await waitFor(() => expect(screen.queryByText(/1\. SELECT/)).not.toBeNull());
  });

  it('empty state offers sample-data preview when store is empty', async () => {
    sampleDataPresent = false;
    renderPage('sum:totalVolume{}');

    await waitFor(() => expect(screen.queryByText('Loading…')).toBeNull());
    await waitFor(() => expect(screen.queryByText('Facts appear when you log or run workouts.')).not.toBeNull());
    expect(screen.getByText('Load sample data')).toBeDefined();
  });

  it('shows a purge banner when sample data is present', async () => {
    sampleDataPresent = true;

    renderPage('sum:totalVolume{}');

    await waitFor(() => expect(screen.queryByText('Loading…')).toBeNull());
    await waitFor(() => expect(screen.queryAllByText('Sample data loaded').length).toBeGreaterThan(0));
    expect(screen.getAllByText('Purge sample data').length).toBeGreaterThan(0);
  });

  it('shows the purge banner even when the active query returns results', async () => {
    sampleDataPresent = true;
    runQueryImpl = async (raw: string) => scalarResult(raw);

    renderPage('sum:totalVolume{}');

    await waitFor(() => expect(screen.queryByText('Loading…')).toBeNull());
    await waitFor(() => expect(screen.queryByText('42')).not.toBeNull());
    await waitFor(() => expect(screen.queryAllByText('Sample data loaded').length).toBe(1));
    expect(screen.getByText('Purge sample data')).toBeDefined();
  });

  it('purges sample data from the Explorer banner and re-runs the active query', async () => {
    sampleDataPresent = true;
    runQueryImpl = async (raw: string) => scalarResult(raw);

    renderPage('sum:totalVolume{}');

    await waitFor(() => expect(screen.queryByText('Loading…')).toBeNull());
    await waitFor(() => expect(screen.queryByText('42')).not.toBeNull());

    const callsBeforePurge = runQueryCalls.length;

    const purgeButton = screen.getByText('Purge sample data');
    fireEvent.click(purgeButton);

    await waitFor(() => expect(screen.queryByText('Sample data loaded')).toBeNull());
    // Banner removal and the query re-run are separate async chains; wait on
    // the re-run itself so a slow scheduler can't lose the race.
    await waitFor(() => expect(runQueryCalls.length).toBeGreaterThan(callsBeforePurge));
  });

  it('WW-095: renders at most one Purge sample data banner when sample data is loaded and the query returns empty', async () => {
    sampleDataPresent = true;
    runQueryImpl = async (raw: string) => resultOf(raw);

    renderPage('sum:totalVolume{effort:nonexistent_ww095}');

    await waitFor(() => expect(screen.queryByText('Loading…')).toBeNull());
    await waitFor(() => expect(screen.queryAllByText('Sample data loaded').length).toBe(1));
    await waitFor(() =>
      expect(screen.getByText(/Sample data is loaded, but no facts matched/i)).toBeDefined(),
    );
    expect(screen.getAllByRole('button', { name: /Purge sample data/i })).toHaveLength(1);
  });

  it('WW-038: keeps previous submitted results mounted and offers Restore when live draft is invalid, and flags invalid ?q= URLs', async () => {
    runQueryImpl = async (raw: string) => scalarResult(raw);
    renderPage('sum:totalVolume{}');
    await waitFor(() => expect(screen.queryByText('42')).not.toBeNull());

    const editorEl = await waitFor(() => screen.getByTestId('wql-text-input'));
    const cm = EditorView.findFromDOM(editorEl)!;
    act(() => {
      cm.dispatch({ changes: { from: 0, to: cm.state.doc.length, insert: 'sum:' } });
    });

    const stale = await waitFor(() => screen.getByTestId('explorer-results-stale'));
    expect(stale.textContent).toContain('Stale');
    expect(stale.getAttribute('role')).toBe('alert');
    // Previous result remains visible (dimmed) underneath the stale banner.
    expect(screen.getByText('42')).toBeDefined();
    expect(document.querySelector('[data-stale="true"]')).not.toBeNull();

    fireEvent.click(within(stale).getByRole('button', { name: /Restore last valid query/i }));
    await waitFor(() => expect(screen.queryByTestId('explorer-results-stale')).toBeNull());
    expect(document.querySelector('[data-stale="true"]')).toBeNull();

    // Explicitly running a valid query that returns 0 rows clears the prior chart.
    runQueryImpl = async (raw: string) => resultOf(raw);
    act(() => {
      cm.dispatch({ changes: { from: 0, to: cm.state.doc.length, insert: 'sum:totalVolume{effort:nonexistent}' } });
    });
    fireEvent.click(screen.getByTestId(TEST_IDS.EXPLORER_RUN_BTN));
    await waitFor(() => expect(screen.queryByText('42')).toBeNull());

    cleanup();
    renderPage('sum:tis{} )))garbage((((');
    const alert = await waitFor(() => screen.getByTestId('explorer-invalid-url-alert'));
    expect(alert.textContent).toContain('invalid');
  });

  it('WW-094: groups Find results by the authored by {month} dimension instead of hardcoding date', async () => {
    runFindImpl = async (raw: string) => ({
      ...findResultOf(raw),
      notes: [
        {
          id: 'journal/2026-07-01',
          title: 'StrongLifts 5×5',
          createdAt: Date.parse('2026-07-01T10:00:00Z'),
          targetDate: Date.parse('2026-07-01T10:00:00Z'),
          type: 'note',
          sourceId: 'journal',
        } as unknown as FindQueryResult['notes'][number],
      ],
      stages: { selected: 1, matched: 1 },
    });
    renderPage(':note{source:journal} by {month}');

    await waitFor(() => expect(screen.getByText('July 2026')).toBeDefined());
    expect(screen.getByTestId('library-row-note').textContent).toContain('StrongLifts 5×5');
  });

  it('WW-094: groups :note{} by {week} into distinct week sections with headers and counts', async () => {
    runFindImpl = async (raw: string) => ({
      ...findResultOf(raw),
      notes: [
        {
          id: 'journal/2026-07-01',
          title: 'Wednesday Squat',
          createdAt: Date.parse('2026-07-01T10:00:00Z'),
          targetDate: Date.parse('2026-07-01T10:00:00Z'),
          type: 'note',
          sourceId: 'journal',
        },
        {
          id: 'journal/2026-07-02',
          title: 'Thursday Press',
          createdAt: Date.parse('2026-07-02T10:00:00Z'),
          targetDate: Date.parse('2026-07-02T10:00:00Z'),
          type: 'note',
          sourceId: 'journal',
        },
        {
          id: 'journal/2026-06-24',
          title: 'Prior Week Deadlift',
          createdAt: Date.parse('2026-06-24T10:00:00Z'),
          targetDate: Date.parse('2026-06-24T10:00:00Z'),
          type: 'note',
          sourceId: 'journal',
        },
      ] as unknown as FindQueryResult['notes'],
      stages: { selected: 3, matched: 3 },
    });

    renderPage(':note{} by {week}');

    await waitFor(() => expect(screen.getByText('Week of Jun 29, 2026')).toBeDefined());
    expect(screen.getByText('Week of Jun 22, 2026')).toBeDefined();
    expect(screen.getByText(/by week/i)).toBeDefined();

    const groupCounts = screen.getAllByTestId('library-group-count').map((el) => el.textContent);
    expect(groupCounts).toEqual(['2', '1']);

    const rows = screen.getAllByTestId('library-row-note').map((el) => el.textContent ?? '');
    expect(rows.some((r) => r.includes('Wednesday Squat'))).toBe(true);
    expect(rows.some((r) => r.includes('Thursday Press'))).toBe(true);
    expect(rows.some((r) => r.includes('Prior Week Deadlift'))).toBe(true);
  });

  it('WW-094: groups :note{} by {notebook} and by {tag} into labeled sections', async () => {
    runFindImpl = async (raw: string) => ({
      ...findResultOf(raw),
      notes: [
        {
          id: 'journal/2026-07-01',
          title: 'Journal Note',
          createdAt: Date.parse('2026-07-01T10:00:00Z'),
          targetDate: Date.parse('2026-07-01T10:00:00Z'),
          type: 'note',
          sourceId: 'journal',
          tags: ['strength'],
        },
        {
          id: 'feeds/stronglifts/2026-07-01--5x5',
          title: 'StrongLifts 5×5',
          createdAt: Date.parse('2026-07-01T10:00:00Z'),
          targetDate: Date.parse('2026-07-01T10:00:00Z'),
          type: 'note',
          sourceId: 'notebook:stronglifts',
          tags: [],
        },
      ] as unknown as FindQueryResult['notes'],
      stages: { selected: 2, matched: 2 },
    });

    renderPage(':note{} by {notebook}');
    await waitFor(() => expect(screen.getByText('Journal')).toBeDefined());
    expect(screen.getByText('Stronglifts')).toBeDefined();
    expect(screen.getByText(/by notebook/i)).toBeDefined();

    cleanup();

    renderPage(':note{} by {tag}');
    await waitFor(() => expect(screen.getByText('#strength')).toBeDefined());
    expect(screen.getByText('Untagged')).toBeDefined();
    expect(screen.getByText(/by tag/i)).toBeDefined();
  });

  it('WW-154: defers hidden records find until primary ?q= aggregate query settles', async () => {
    const primaryGate = Promise.withResolvers<void>();
    const findCalls: string[] = [];
    runQueryImpl = async (raw: string) => {
      await primaryGate.promise;
      return {
        ...resultOf(raw),
        series: [{ key: 'note', label: 'note', points: [{ ts: Date.now(), value: 2 }] }],
        stages: { selected: 2, buckets: 1, aggregated: 1, groups: 1 },
        matched: [{ timestamp: Date.now(), value: 1, metricKey: 'note' } as unknown as QueryResult['matched'][number]],
      };
    };
    runFindImpl = async (raw: string) => {
      findCalls.push(raw);
      return { ...findResultOf(raw), notes: [FEED_NOTE], stages: { selected: 1, matched: 1 } };
    };

    renderPage('count:note{} by {week}');
    await waitFor(() => expect(pageRuns()).toContain('count:note{} by {week}'));
    // While primary query is in flight, secondary hidden records find must not run concurrently.
    expect(findCalls).toHaveLength(0);

    primaryGate.resolve();
    await waitFor(() => expect(findCalls.length).toBeGreaterThan(0));
    // Primary query ran exactly once.
    expect(pageRuns().filter((q) => q === 'count:note{} by {week}')).toHaveLength(1);
  });

  it('WW-167: selecting a Time Window preset in WqlComposer immediately re-runs the query so chart and ?q= agree', async () => {
    renderPage('sum:totalVolume{} by {week}');
    await waitFor(() => expect(pageRuns()).toContain('sum:totalVolume{} by {week}'));

    fireEvent.click(screen.getByTestId('token-slot-time'));
    fireEvent.click(screen.getByRole('option', { name: /Past quarter/i }));

    await waitFor(() => expect(pageRuns()).toContain('sum:totalVolume{} by {week} last 12w'));
  });

  it('WW-149: surfaces honest notices when undated or reference-catalog records are excluded from count:note{} by {week}', async () => {
    runQueryImpl = async (raw: string) => ({
      ...resultOf(raw),
      series: [{ key: 'note', label: 'note', points: [{ ts: Date.now(), value: 58 }] }],
      stages: {
        selected: 58,
        buckets: 1,
        aggregated: 1,
        groups: 1,
        excludedCatalog: 278,
        excludedUndated: 2,
      },
      matched: [{ timestamp: Date.now(), value: 1, metricKey: 'note' } as unknown as QueryResult['matched'][number]],
    });

    renderPage('count:note{} by {week}');
    await waitFor(() => expect(screen.getByTestId('explorer-excluded-undated').textContent).toContain('2 undated notes'));
    expect(screen.getByTestId('explorer-excluded-catalog').textContent).toContain('278 reference catalog records');
  });

  it('renders :effort{} find results as clickable LibraryRow <Link>s with secondary Eye peek', async () => {
    runFindImpl = async (raw: string) => ({
      ...findResultOf(raw),
      efforts: [
        {
          id: 'back-squat',
          slug: 'back-squat',
          label: 'Back Squat',
          aliases: ['BS'],
          registrySource: 'bundled' as const,
          baseAttributes: { discipline: 'strength', met: 6.0, intensityTier: 'high' },
        },
      ],
      stages: { selected: 1, matched: 1 },
    });

    let observedLocation = '';
    function LocProbe() {
      const loc = useLocation();
      observedLocation = `${loc.pathname}${loc.search}`;
      return null;
    }

    render(
      <MemoryRouter initialEntries={['/dashboards?q=%3Aeffort%7B%7D']} initialIndex={0}>
        <NuqsAdapter>
          <NavProvider tree={[]}>
            <LocProbe />
            <AnalyticsExplorerPage />
          </NavProvider>
        </NuqsAdapter>
      </MemoryRouter>,
    );

    const effortLink = await screen.findByRole('link', { name: 'Back Squat' });
    expect(effortLink.getAttribute('href')).toBe('/effort/back-squat');

    // Secondary Eye peek button opens ?peek=effort:back-squat
    fireEvent.click(screen.getByRole('button', { name: 'Peek Back Squat' }));
    await waitFor(() => {
      expect(observedLocation).toContain('peek=effort:back-squat');
    });
  });

  it('wires "Records in this calculation" under an active aggregate chart to openPeek while preserving Cmd/Ctrl+Click', async () => {
    runQueryImpl = async (raw: string) => ({
      ...resultOf(raw),
      series: [{ key: 'totalVolume', label: 'Total volume', points: [{ ts: Date.now(), value: 42 }], unit: 'kg' }],
      stages: { selected: 1, buckets: 1, aggregated: 1, groups: 1 },
      scalar: 42,
      matched: [{ timestamp: Date.now(), value: 42, metricKey: 'totalVolume' } as unknown as QueryResult['matched'][number]],
    });
    runFindImpl = async (raw: string) => ({
      ...findResultOf(raw),
      notes: [FEED_NOTE],
      stages: { selected: 1, matched: 1 },
    });

    let observedLocation = '';
    function LocProbe() {
      const loc = useLocation();
      observedLocation = `${loc.pathname}${loc.search}`;
      return null;
    }

    render(
      <MemoryRouter initialEntries={['/dashboards?q=sum%3AtotalVolume%7B%7D']} initialIndex={0}>
        <NuqsAdapter>
          <NavProvider tree={[]}>
            <LocProbe />
            <AnalyticsExplorerPage />
          </NavProvider>
        </NuqsAdapter>
      </MemoryRouter>,
    );

    fireEvent.click(await screen.findByTestId('records-toggle'));
    const recordLink = await screen.findByRole('link', { name: 'StrongLifts 5×5' });
    expect(recordLink.getAttribute('href')).toBe('/notebook/stronglifts');

    // Cmd/Ctrl+Click does NOT open peek
    const beforeClick = observedLocation;
    fireEvent.click(recordLink, { metaKey: true });
    expect(observedLocation).toBe(beforeClick);

    // Unmodified click opens peek without leaving /dashboards or destroying WQL query
    fireEvent.click(recordLink);
    await waitFor(() => {
      expect(observedLocation).toContain('/dashboards');
      expect(observedLocation).toContain('peek=note:');
    });
  });

  it('groups the 13 examples into 4 coaching categories and displays inline metric glosses for TIS and ACWR', async () => {
    renderPage('avg:tis{} by {round}');
    await waitFor(() => expect(pageRuns()).toContain('avg:tis{} by {round}'));

    const gloss = screen.getByTestId('explorer-metric-gloss');
    expect(gloss.textContent).toContain('Training Intensity Score');

    const inlineBar = screen.getByTestId(TEST_IDS.EXPLORER_INLINE_BAR);
    fireEvent.click(within(inlineBar).getByTestId(TEST_IDS.EXPLORER_EXAMPLES_TRIGGER));
    const popover = screen.getByTestId(TEST_IDS.EXPLORER_EXAMPLES_POPOVER);
    expect(within(popover).getByText('Volume & Strength')).toBeDefined();
    expect(within(popover).getByText('Conditioning & Pacing')).toBeDefined();
    expect(within(popover).getByText('Recovery & Load')).toBeDefined();
    expect(within(popover).getByText('Find Notes & Dashboards')).toBeDefined();
    expect(within(popover).getAllByRole('menuitem')).toHaveLength(EXAMPLE_QUERIES.length);

    fireEvent.click(within(popover).getByText('Workload spike risk (ACWR)'));
    await waitFor(() => expect(pageRuns()).toContain('avg:calc.acwr{} by {day}'));
    expect(screen.getByTestId('explorer-metric-gloss').textContent).toContain('Acute:Chronic Workload Ratio');
  });
});
