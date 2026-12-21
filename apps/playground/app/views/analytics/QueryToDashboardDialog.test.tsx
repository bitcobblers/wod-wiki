import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from 'bun:test';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { QueryResult } from '@bitcobblers/wod-wiki-wql';
import { TEST_IDS } from '@/lib/testIds';
import * as queryServiceModule from '@/services/queryService';
import * as seedContentModule from '@/services/content/seedContent';
import * as useDashboardsModule from '../../hooks/useDashboards';
import { buildDashboardSeeds } from '../../lib/dashboardSeeds';
import * as dashboardNotesModule from '../../services/dashboardNotes';
import { dashboardNotes } from '../../services/dashboardNotes';
import { journalNotes } from '../../services/journalNotes';
import { QueryToDashboardDialog } from './QueryToDashboardDialog';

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

const PREBUILT_RAW = `---
dashboard: true
title: Conditioning Trends
slug: conditioning-trends
---

# Conditioning Trends
`;

import { buildDashboardScaffold, type DashboardScaffoldOptions, type WidgetSpec } from '@bitcobblers/wod-wiki-wql';

describe('QueryToDashboardDialog — atomic dashboard delegation', () => {
  let createdCalls: Array<{ title?: string; options?: DashboardScaffoldOptions }> = [];
  let clonedCalls: Array<{ slug: string; rawContent: string; extraWidgets?: WidgetSpec[] }> = [];
  let appendedCalls: Array<{ target: string; spec: WidgetSpec }> = [];
  let updateCalls = 0;
  let useSeedContentSpy: ReturnType<typeof spyOn>;

  beforeEach(() => {
    createdCalls = [];
    clonedCalls = [];
    appendedCalls = [];
    updateCalls = 0;

    useSeedContentSpy = spyOn(seedContentModule, 'useSeedContent');
    spyOn(dashboardNotesModule, 'usePrebuiltDashboardSeeds').mockReturnValue(
      buildDashboardSeeds({
        'markdown/dashboards/conditioning-trends.md': PREBUILT_RAW,
      }),
    );
    spyOn(useDashboardsModule, 'useDashboardList').mockReturnValue({
      items: [{ slug: 'conditioning-trends', title: 'Conditioning Trends', editable: false }],
      loading: false,
    } as never);
    spyOn(queryServiceModule.queryService, 'runQuery').mockResolvedValue({
      parsed: { family: 'aggregate', raw: 'sum:totalVolume{} by {week}', agg: 'sum', metric: 'totalVolume', filters: [], groupBy: ['week'] },
      series: [{ key: 's', label: 's', points: [{ ts: Date.now(), value: 1200 }], unit: 'lb' }],
      stages: { selected: 1, buckets: 1, aggregated: 1, groups: 1 },
      matched: [],
    } as unknown as QueryResult);
    spyOn(dashboardNotes, 'createDashboard').mockImplementation((async (title?: string, options?: DashboardScaffoldOptions) => {
      createdCalls.push({ title, options });
      const rawContent = buildDashboardScaffold(title ?? 'My Dashboard', options);
      return { id: 'dash-new', slug: 'my-board', rawContent };
    }) as never);
    spyOn(dashboardNotes, 'cloneDashboard').mockImplementation((async (slug, rawContent, titleOrOptions) => {
      const extraWidgets = typeof titleOrOptions === 'object' ? titleOrOptions?.extraWidgets : undefined;
      clonedCalls.push({ slug, rawContent, extraWidgets });
      return { id: `clone-${slug}`, slug, rawContent };
    }) as never);
    spyOn(dashboardNotes, 'appendWidgetToDashboard').mockImplementation((async (target, spec) => {
      appendedCalls.push({ target, spec });
      return { id: 'dash-existing', slug: target, rawContent: '' };
    }) as never);
    spyOn(journalNotes, 'update').mockImplementation((async (note, rawContent) => {
      updateCalls += 1;
      return { ...note, rawContent };
    }) as never);
  });

  afterEach(() => {
    cleanup();
    mock.restore();
  });

  it('creates a new dashboard in one atomic write containing only the saved widget (no Weekly Trend)', async () => {
    const onOpenChange = mock(() => {});
    render(
      <MemoryRouter>
        <QueryToDashboardDialog
          open
          onOpenChange={onOpenChange}
          initialQuery="sum:totalVolume{} by {week}"
          subsetQuery={null}
        />
      </MemoryRouter>,
    );

    fireEvent.change(await screen.findByTestId('widget-composer-title'), { target: { value: 'Saved Volume' } });
    // Editing the seeded Explorer query offers a 1-click Reset button
    expect(screen.getByTestId('query-dialog-reset-seed')).toBeDefined();

    // Advance to Step 2 (Destination) and create a new board
    fireEvent.click(screen.getByTestId(TEST_IDS.ADD_DASHBOARD_STEP_NEXT));
    const newTitleInput = await screen.findByTestId('dashboard-new-title');
    fireEvent.change(newTitleInput, { target: { value: 'Volume Focus' } });
    fireEvent.click(screen.getByTestId(TEST_IDS.WIDGET_COMPOSER_APPLY));

    await waitFor(() => expect(createdCalls).toHaveLength(1));
    expect(createdCalls[0]?.title).toBe('Volume Focus');
    expect(createdCalls[0]?.options?.widgets).toHaveLength(1);
    expect(createdCalls[0]?.options?.widgets?.[0]?.title).toBe('Saved Volume');
    expect(createdCalls[0]?.options?.widgets?.[0]?.wql).toBe('sum:totalVolume{} by {week}');
    expect(updateCalls).toBe(0);
    expect(useSeedContentSpy).toHaveBeenCalledTimes(0);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('clones a prebuilt seed dashboard with the composed widget in one atomic write', async () => {
    const onOpenChange = mock(() => {});
    render(
      <MemoryRouter>
        <QueryToDashboardDialog
          open
          onOpenChange={onOpenChange}
          initialQuery="sum:totalVolume{} by {week}"
          subsetQuery={null}
        />
      </MemoryRouter>,
    );

    fireEvent.click(await screen.findByTestId(TEST_IDS.ADD_DASHBOARD_STEP_NEXT));
    const cloneBtn = await screen.findByTestId(TEST_IDS.DASHBOARD_DEST_CLONE);
    fireEvent.click(cloneBtn);

    fireEvent.click(screen.getByTestId(TEST_IDS.WIDGET_COMPOSER_APPLY));

    await waitFor(() => expect(clonedCalls).toHaveLength(1));
    expect(clonedCalls[0]?.slug).toBe('conditioning-trends');
    expect(clonedCalls[0]?.extraWidgets).toHaveLength(1);
    expect(clonedCalls[0]?.extraWidgets?.[0]?.wql).toBe('sum:totalVolume{} by {week}');
    expect(updateCalls).toBe(0);
    expect(useSeedContentSpy).toHaveBeenCalledTimes(0);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('auto-selects the first editable vault board once async useDashboardList finishes loading', async () => {
    let listState: { items: Array<{ slug: string; title: string; editable: boolean }>; loading: boolean } = {
      items: [],
      loading: true,
    };
    const listSpy = spyOn(useDashboardsModule, 'useDashboardList').mockImplementation(() => listState as never);

    const onOpenChange = mock(() => {});
    const { rerender } = render(
      <MemoryRouter>
        <QueryToDashboardDialog
          open
          onOpenChange={onOpenChange}
          initialQuery="sum:totalVolume{} by {week}"
          subsetQuery={null}
        />
      </MemoryRouter>,
    );

    // Advance to Step 2 while dashboard list is still loading
    fireEvent.click(await screen.findByTestId(TEST_IDS.ADD_DASHBOARD_STEP_NEXT));
    expect(screen.getByText('Loading dashboards…')).toBeDefined();

    // Async list settles with an editable vault board
    listState = {
      items: [
        { slug: 'my-training', title: 'My Training', editable: true },
        { slug: 'conditioning-trends', title: 'Conditioning Trends', editable: false },
      ],
      loading: false,
    };
    rerender(
      <MemoryRouter>
        <QueryToDashboardDialog
          open
          onOpenChange={onOpenChange}
          initialQuery="sum:totalVolume{} by {week}"
          subsetQuery={null}
        />
      </MemoryRouter>,
    );

    const existingTab = await screen.findByTestId('dashboard-dest-existing');
    await waitFor(() => expect(existingTab.getAttribute('aria-pressed')).toBe('true'));

    fireEvent.click(screen.getByTestId(TEST_IDS.WIDGET_COMPOSER_APPLY));
    await waitFor(() => expect(appendedCalls).toHaveLength(1));
    expect(appendedCalls[0]?.target).toBe('my-training');
    expect(listSpy).toHaveBeenCalled();
  });

  it('uses max-lg:text-base on newTitle input and contains zero sub-12px classes', async () => {
    const { container } = render(
      <MemoryRouter>
        <QueryToDashboardDialog
          open
          onOpenChange={() => {}}
          initialQuery="sum:totalVolume{} by {week}"
          subsetQuery={null}
        />
      </MemoryRouter>,
    );
    fireEvent.click(await screen.findByTestId(TEST_IDS.ADD_DASHBOARD_STEP_NEXT));
    const newTitleInput = await screen.findByTestId('dashboard-new-title');
    expect(newTitleInput.className).toContain('max-lg:text-base');
    expect(container.innerHTML).not.toContain('text-[11px]');
    expect(container.innerHTML).not.toContain('text-[10px]');
  });
});
