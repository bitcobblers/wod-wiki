import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from 'bun:test';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { SessionActionContext } from '@bitcobblers/wod-wiki-ui';
import type { QueryResult } from '@bitcobblers/wod-wiki-wql';
import { TEST_IDS } from '@/lib/testIds';
import * as queryServiceModule from '@/services/queryService';
import * as seedContentModule from '@/services/content/seedContent';
import * as useDashboardsModule from '../../hooks/useDashboards';
import { buildDashboardSeeds } from '../../lib/dashboardSeeds';
import * as dashboardNotesModule from '../../services/dashboardNotes';
import { dashboardNotes } from '../../services/dashboardNotes';
import { journalNotes } from '../../services/journalNotes';
import { AddToDashboardSheet } from './AddToDashboardSheet';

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

const CONTEXT: SessionActionContext = {
  resultId: 'res-fran-1',
  noteId: 'note-fran',
  noteTitle: 'Fran',
  blockContentId: 'bc-fran',
  notebooks: ['notebook/benchmarks'],
  summary: {
    noteTitle: 'Fran',
    blockContentId: 'bc-fran',
    notebooks: ['notebook/benchmarks'],
    elapsedMs: 185_000,
    totalReps: 90,
    totalVolume: 4275,
    volumeUnit: 'lb',
    totalDistance: 0,
    distanceUnit: 'm',
    roundsCompleted: 3,
    splitCount: 6,
    efforts: ['thruster', 'pull-up'],
    movementRollup: [
      { effortSlug: 'thruster', label: 'Thruster', splits: 3, totalReps: 45, totalVolume: 4275, volumeUnit: 'lb', totalDistance: 0, totalElapsedMs: 95_000 },
      { effortSlug: 'pull-up', label: 'Pull-up', splits: 3, totalReps: 45, totalVolume: 0, volumeUnit: 'lb', totalDistance: 0, totalElapsedMs: 90_000 },
    ],
  },
};

const PREBUILT_SEED = `---
dashboard: true
title: Strength Overview
slug: strength-overview
---

# Strength Overview
`;

import { buildWorkoutDashboardScaffold, appendWidget, type WidgetSpec } from '@bitcobblers/wod-wiki-wql';

describe('AddToDashboardSheet', () => {
  let appendedCalls: Array<{ target: string; spec: WidgetSpec }> = [];
  let createdWorkoutCalls: Array<{ title: string; rawContent: string; extraWidgets?: WidgetSpec[] }> = [];
  let clonedCalls: Array<{ slug: string; extraWidgets?: WidgetSpec[] }> = [];
  let updateCalls = 0;
  let useSeedContentSpy: ReturnType<typeof spyOn>;

  beforeEach(() => {
    appendedCalls = [];
    createdWorkoutCalls = [];
    clonedCalls = [];
    updateCalls = 0;

    useSeedContentSpy = spyOn(seedContentModule, 'useSeedContent');
    spyOn(dashboardNotesModule, 'usePrebuiltDashboardSeeds').mockReturnValue(
      buildDashboardSeeds({
        'markdown/dashboards/strength-overview.md': PREBUILT_SEED,
      }),
    );
    spyOn(useDashboardsModule, 'useDashboardList').mockReturnValue({
      items: [
        { slug: 'my-training', title: 'My Training', editable: true },
        { slug: 'strength-overview', title: 'Strength Overview', editable: false },
      ],
      loading: false,
    } as never);
    spyOn(queryServiceModule, 'setContextualPageSources').mockResolvedValue(new Map());
    spyOn(queryServiceModule.queryService, 'runQuery').mockResolvedValue({
      parsed: { family: 'aggregate', raw: 'sum:totalVolume{}', agg: 'sum', metric: 'totalVolume', filters: [], groupBy: [] },
      series: [{ key: 's', label: 's', points: [{ ts: Date.now(), value: 4275 }], unit: 'lb' }],
      stages: { selected: 1, buckets: 1, aggregated: 1, groups: 1 },
      matched: [],
    } as unknown as QueryResult);
    spyOn(queryServiceModule.queryService, 'runFind').mockResolvedValue({
      parsed: { family: 'find', raw: ':session{result:res-fran-1}', target: 'session', filters: [] },
      notes: [],
      blocks: [],
      runs: [],
      stages: { selected: 0, matched: 0 },
    } as never);

    spyOn(journalNotes, 'update').mockImplementation((async (note, rawContent) => {
      updateCalls += 1;
      return { ...note, rawContent };
    }) as never);
    spyOn(dashboardNotes, 'appendWidgetToDashboard').mockImplementation((async (target, spec) => {
      appendedCalls.push({ target, spec });
      return { id: 'dash-existing', slug: target, rawContent: appendWidget('---\ndashboard: true\n---\n', spec) };
    }) as never);
    spyOn(dashboardNotes, 'cloneDashboard').mockImplementation((async (slug, rawContent, titleOrOptions) => {
      const extraWidgets = typeof titleOrOptions === 'object' ? titleOrOptions?.extraWidgets : undefined;
      clonedCalls.push({ slug, extraWidgets });
      return { id: `cloned-${slug}`, slug, rawContent };
    }) as never);
    spyOn(dashboardNotes, 'createWorkoutDashboard').mockImplementation((async (options) => {
      let rawContent = buildWorkoutDashboardScaffold(options);
      for (const extra of options.extraWidgets ?? []) {
        rawContent = appendWidget(rawContent, extra);
      }
      createdWorkoutCalls.push({ title: options.title, rawContent, extraWidgets: options.extraWidgets });
      return { id: 'dash-new-1', slug: 'fran-block-tracker', title: options.title, rawContent };
    }) as never);
  });

  afterEach(() => {
    cleanup();
    mock.restore();
  });

  it('configures measure/scope/token options with YAML disclosure and appends widget to existing dashboard', async () => {
    const onOpenChange = mock(() => {});
    const onNav = mock(() => {});

    render(
      <MemoryRouter>
        <AddToDashboardSheet open onOpenChange={onOpenChange} context={CONTEXT} onNavigateDashboard={onNav} />
      </MemoryRouter>,
    );

    await screen.findByTestId(TEST_IDS.ADD_DASHBOARD_SHEET);

    // Open Advanced disclosure and toggle YAML preview (hidden by default)
    fireEvent.click(screen.getByTestId(TEST_IDS.ADD_DASHBOARD_WQL_DISCLOSURE));
    expect(screen.queryByTestId('query-builder-yaml-preview')).toBeNull();
    fireEvent.click(screen.getByTestId('query-builder-yaml-toggle'));
    expect(screen.getByText(/view:\s*timeseries/)).toBeDefined();

    // Advance to Step 2 and commit to existing dashboard
    fireEvent.click(screen.getByTestId(TEST_IDS.ADD_DASHBOARD_STEP_NEXT));
    fireEvent.click(await screen.findByTestId(TEST_IDS.ADD_DASHBOARD_COMMIT));

    await waitFor(() => expect(appendedCalls).toHaveLength(1));
    expect(appendedCalls[0]!.target).toBe('my-training');
    expect(appendedCalls[0]!.spec.wql).toContain('sum:totalVolume');
    expect(updateCalls).toBe(0);
    expect(useSeedContentSpy).toHaveBeenCalledTimes(0);
    expect(onNav).toHaveBeenCalledWith('my-training');
  });

  it('supports Clone Prebuilt & Add destination mode in one atomic write', async () => {
    const onOpenChange = mock(() => {});
    const onNav = mock(() => {});

    render(
      <MemoryRouter>
        <AddToDashboardSheet open onOpenChange={onOpenChange} context={CONTEXT} onNavigateDashboard={onNav} />
      </MemoryRouter>,
    );

    fireEvent.click(await screen.findByTestId(TEST_IDS.ADD_DASHBOARD_STEP_NEXT));
    fireEvent.click(screen.getByTestId(TEST_IDS.ADD_DASHBOARD_MODE_CLONE));
    fireEvent.click(screen.getByTestId(TEST_IDS.ADD_DASHBOARD_COMMIT));

    await waitFor(() => expect(clonedCalls).toHaveLength(1));
    expect(clonedCalls[0]!.slug).toBe('strength-overview');
    expect(clonedCalls[0]!.extraWidgets).toHaveLength(1);
    expect(updateCalls).toBe(0);
    expect(useSeedContentSpy).toHaveBeenCalledTimes(0);
    expect(onNav).toHaveBeenCalledWith('strength-overview');
  });

  it('scaffolds a linked 4-panel workout dashboard via dashboardNotes.createWorkoutDashboard', async () => {
    const onOpenChange = mock(() => {});
    const onNav = mock(() => {});

    render(
      <MemoryRouter>
        <AddToDashboardSheet open onOpenChange={onOpenChange} context={CONTEXT} onNavigateDashboard={onNav} />
      </MemoryRouter>,
    );

    // Unmodified default widget creates the clean 4-panel workout board without a duplicate 5th widget
    fireEvent.click(await screen.findByTestId(TEST_IDS.ADD_DASHBOARD_STEP_NEXT));
    fireEvent.click(screen.getByTestId(TEST_IDS.ADD_DASHBOARD_MODE_NEW));
    fireEvent.change(screen.getByTestId(TEST_IDS.ADD_DASHBOARD_NEW_TITLE), {
      target: { value: 'Fran Block Tracker' },
    });
    fireEvent.click(screen.getByTestId(TEST_IDS.ADD_DASHBOARD_COMMIT));

    await waitFor(() => expect(createdWorkoutCalls).toHaveLength(1));
    expect(createdWorkoutCalls[0]!.title).toBe('Fran Block Tracker');
    expect(createdWorkoutCalls[0]!.extraWidgets).toBeUndefined();
    expect(createdWorkoutCalls[0]!.rawContent).toContain('view: summary');
    expect(createdWorkoutCalls[0]!.rawContent).toContain(':session{block:$block}');
    expect(createdWorkoutCalls[0]!.rawContent).toContain('dashboard.block: bc-fran');
    expect(useSeedContentSpy).toHaveBeenCalledTimes(0);
    expect(onNav).toHaveBeenCalledWith('fran-block-tracker');
  });

  it('preserves chosen metric when switching comparison scope or movement filter', async () => {
    render(
      <MemoryRouter>
        <AddToDashboardSheet open onOpenChange={() => {}} context={CONTEXT} onNavigateDashboard={() => {}} />
      </MemoryRouter>,
    );

    await screen.findByTestId(TEST_IDS.ADD_DASHBOARD_SHEET);
    // Change metric from totalVolume to reps
    fireEvent.change(screen.getByTestId('widget-sentence-metric'), { target: { value: 'reps' } });
    // Switch scope to "All history" — must preserve reps instead of resetting to totalVolume
    fireEvent.click(screen.getByRole('button', { name: 'All history' }));

    fireEvent.click(screen.getByTestId(TEST_IDS.ADD_DASHBOARD_STEP_NEXT));
    fireEvent.click(await screen.findByTestId(TEST_IDS.ADD_DASHBOARD_COMMIT));

    await waitFor(() => expect(appendedCalls).toHaveLength(1));
    expect(appendedCalls[0]!.spec.wql).toContain('sum:reps');
  });

  it('auto-selects first editable vault board after async useDashboardList loads and enforces semantic styling + 12px type floor', async () => {
    let listState: { items: Array<{ slug: string; title: string; editable: boolean }>; loading: boolean } = {
      items: [],
      loading: true,
    };
    spyOn(useDashboardsModule, 'useDashboardList').mockImplementation(() => listState as never);

    const onOpenChange = mock(() => {});
    const onSaved = mock(() => {});
    const { rerender } = render(
      <MemoryRouter>
        <AddToDashboardSheet open onOpenChange={onOpenChange} context={CONTEXT} onSaved={onSaved} />
      </MemoryRouter>,
    );

    const sheet = await screen.findByTestId(TEST_IDS.ADD_DASHBOARD_SHEET);
    expect(sheet.innerHTML).not.toContain('text-[11px]');
    expect(sheet.innerHTML).not.toContain('text-[10px]');
    expect(sheet.innerHTML).not.toContain('text-emerald-');

    // Click workout recipe chip
    fireEvent.click(screen.getByTestId('widget-recipe-session-summary'));
    fireEvent.click(screen.getByTestId(TEST_IDS.ADD_DASHBOARD_STEP_NEXT));

    // Async dashboard list resolves
    listState = {
      items: [{ slug: 'vault-board', title: 'Vault Board', editable: true }],
      loading: false,
    };
    rerender(
      <MemoryRouter>
        <AddToDashboardSheet open onOpenChange={onOpenChange} context={CONTEXT} onSaved={onSaved} />
      </MemoryRouter>,
    );

    await waitFor(() =>
      expect(screen.getByTestId(TEST_IDS.ADD_DASHBOARD_MODE_EXISTING).getAttribute('aria-pressed')).toBe('true'),
    );
    fireEvent.click(screen.getByTestId(TEST_IDS.ADD_DASHBOARD_COMMIT));
    await waitFor(() => expect(appendedCalls).toHaveLength(1));
    expect(appendedCalls[0]!.target).toBe('vault-board');
    expect(onSaved).toHaveBeenCalledWith('vault-board');
  });
});
