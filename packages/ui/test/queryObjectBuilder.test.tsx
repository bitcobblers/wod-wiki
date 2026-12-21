import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
  parseQueryBlock,
  serializeQueryBlock,
  type QueryBlockObject,
} from '@bitcobblers/wod-wiki-wql';
import {
  QueryObjectBuilder,
  bindTokenParamIntoWql,
  bindTokenToQueryObject,
  getWidgetWindowOf,
  setWidgetWindowOnObject,
  wqlToPills,
  type WidgetRecipe,
} from '../src/composer';
import { WqlQueryInspectorModal } from '../src/blocks/WqlQueryInspectorModal';
import type { QueryExecutor } from '../src/contracts/query';

afterEach(cleanup);

describe('ParamRef pills and AST token binding', () => {
  it('represents $scope spread filters and $param values as lossless composer pills', () => {
    const pills = wqlToPills(':segment{$scope, effort:$effort} last $weeks w');
    expect(pills).not.toBeNull();
    expect(pills?.find((p) => p.type === 'scope')?.value).toBe('$scope');
    expect(pills?.find((p) => p.type === 'effort')?.value).toBe('$effort');
    expect(pills?.find((p) => p.type === 'time')?.value).toBe('last $weeks w');
  });

  it('binds $scope and named $tokens via AST without regex corruption', () => {
    const withScope = bindTokenParamIntoWql('sum:totalVolume{} by {week}', 'scope');
    expect(withScope).toBe('sum:totalVolume{$scope} by {week}');

    const withEffort = bindTokenParamIntoWql(withScope, 'effort');
    expect(withEffort).toBe('sum:totalVolume{$scope,effort:$effort} by {week}');
  });
});

describe('QueryObjectBuilder densities', () => {
  it('bar density syncs single-truth Group By into the WQL AST and switches View', () => {
    let latest: QueryBlockObject = parseQueryBlock(':note{source:journal}');
    const handleChange = vi.fn((next: QueryBlockObject) => {
      latest = next;
    });

    const { rerender } = render(
      <QueryObjectBuilder density="bar" value={latest} onChange={handleChange} />,
    );

    fireEvent.change(screen.getByTestId('query-bar-groupby'), { target: { value: 'week' } });
    expect(latest.query).toBe(':note{source:journal} by {week}');
    expect(latest.groupBy).toEqual(['week']);

    rerender(<QueryObjectBuilder density="bar" value={latest} onChange={handleChange} />);
    fireEvent.change(screen.getByTestId('query-bar-view'), { target: { value: 'list' } });
    expect(latest.view).toBe('list');
  });

  it('inline density keeps 1-line session shorthand minimal until presentation fields are customized', async () => {
    const applied: string[] = [];
    const onClose = vi.fn();

    render(
      <WqlQueryInspectorModal
        isOpen
        onClose={onClose}
        initialQuery=":session{result:r-42}"
        onApply={(q) => {
          applied.push(q);
        }}
      />,
    );

    expect(screen.getByTestId('wql-inspector-draft').textContent).toBe(':session{result:r-42}');

    // Customize presentation -> upgrades automatically to YAML
    fireEvent.change(screen.getByTestId('query-inline-title'), {
      target: { value: 'Fran Breakdown' },
    });
    fireEvent.change(screen.getByTestId('query-inline-columns'), {
      target: { value: 'effort, reps, calc.e1rm' },
    });
    fireEvent.change(screen.getByTestId('query-inline-sort'), {
      target: { value: 'calc.e1rm desc' },
    });

    const draftYaml = screen.getByTestId('wql-inspector-draft').textContent ?? '';
    expect(draftYaml).toContain('title: Fran Breakdown');
    expect(draftYaml).toContain('columns: [effort, reps, calc.e1rm]');
    expect(draftYaml).toContain('sort: [calc.e1rm desc]');

    fireEvent.click(screen.getByTestId('wql-inspector-apply'));
    expect(applied).toHaveLength(1);
    const reparsed = parseQueryBlock(applied[0]!);
    expect(reparsed.title).toBe('Fran Breakdown');
    expect(reparsed.columns).toEqual(['effort', 'reps', 'calc.e1rm']);
    expect(reparsed.sort).toEqual([{ col: 'calc.e1rm', dir: 'desc' }]);
  });

  it('studio density composes multi-series YAML with goal, rolling baseline, formula, and token chips', () => {
    let current: QueryBlockObject = parseQueryBlock('sum:totalVolume{} by {week}', {
      fenceTag: 'query:timeseries',
    });
    const { rerender } = render(
      <QueryObjectBuilder
        density="studio"
        value={current}
        onChange={(next) => {
          current = next;
        }}
        tokenValues={{ scope: 'discipline:strength' }}
      />,
    );

    // Bind +$scope via AST
    fireEvent.click(screen.getByText('+$scope'));
    rerender(
      <QueryObjectBuilder
        density="studio"
        value={current}
        onChange={(next) => {
          current = next;
        }}
        tokenValues={{ scope: 'discipline:strength' }}
      />,
    );
    expect(current.query).toBe('sum:totalVolume{$scope} by {week}');

    // Add goal + baseline layers
    fireEvent.click(screen.getByTestId('legend-chip-goal'));
    rerender(
      <QueryObjectBuilder
        density="studio"
        value={current}
        onChange={(next) => {
          current = next;
        }}
        tokenValues={{ scope: 'discipline:strength' }}
      />,
    );
    fireEvent.click(screen.getByTestId('legend-chip-baseline'));
    rerender(
      <QueryObjectBuilder
        density="studio"
        value={current}
        onChange={(next) => {
          current = next;
        }}
        tokenValues={{ scope: 'discipline:strength' }}
      />,
    );

    const yaml = serializeQueryBlock(current);
    expect(yaml).toContain('view: timeseries');
    expect(yaml).toContain('id: primary');
    expect(yaml).toContain('formula: primary * 0 + 150');
    expect(yaml).toContain('id: baseline_4w');
  });

  it('supports Recipe chips, Follow page vs Override window toggle, filtered Chart styles, and zero sub-12px classes', () => {
    let current: QueryBlockObject = parseQueryBlock('sum:totalVolume{} by {week}', {
      fenceTag: 'query:timeseries',
    });
    const onChange = (next: QueryBlockObject) => {
      current = next;
    };

    const { container, rerender } = render(
      <QueryObjectBuilder
        density="studio"
        value={current}
        onChange={onChange}
        targetLabel="Adding to: Back Squat"
        tokenValues={{ squatGoal: '315', scope: 'effort:back-squat' }}
      />,
    );

    expect(screen.getByTestId('widget-composer-target').textContent).toContain('Adding to: Back Squat');
    // Zero sub-12px typography or raw amber/emerald color utilities
    expect(container.innerHTML).not.toContain('text-[10px]');
    expect(container.innerHTML).not.toContain('text-[11px]');
    expect(container.innerHTML).not.toContain('text-amber-');
    expect(container.innerHTML).not.toContain('text-emerald-');

    // Simple Mode starts with Advanced collapsed and Follow page active
    const advancedDetails = screen.getByTestId('query-builder-advanced') as HTMLDetailsElement;
    expect(advancedDetails.open).toBe(false);
    expect(screen.getByTestId('widget-range-follow').getAttribute('aria-pressed')).toBe('true');

    // Single filtered chart style picker capped to 4 primary styles in Simple Mode (Goal Ring appears once a goal is set)
    expect(screen.getByTestId('widget-style-timeseries')).toBeDefined();
    expect(screen.getByTestId('widget-style-bar')).toBeDefined();
    expect(screen.getByTestId('widget-style-value')).toBeDefined();
    expect(screen.getByTestId('widget-style-table')).toBeDefined();
    expect(screen.queryByTestId('widget-style-goal-rings')).toBeNull();
    expect(screen.queryByTestId('widget-style-list')).toBeNull();
    expect(screen.queryByTestId('widget-style-summary')).toBeNull();

    // Click Recipe chip ("PR Progression")
    fireEvent.click(screen.getByTestId('widget-recipe-pr-progression'));
    expect(current.query).toBe('max:calc.e1rm{} by {week}');
    expect(current.title).toBe('PR Progression');
    rerender(
      <QueryObjectBuilder
        density="studio"
        value={current}
        onChange={onChange}
        targetLabel="Adding to: Back Squat"
        tokenValues={{ squatGoal: '315', scope: 'effort:back-squat' }}
      />,
    );

    // Override on this widget -> sets explicit last 8w, switch to 16w, then back to Follow page clears window
    fireEvent.click(screen.getByTestId('widget-range-override'));
    expect(getWidgetWindowOf(current)).toEqual({ kind: 'relative', size: 8, unit: 'w' });
    expect(current.query).toBe('max:calc.e1rm{} by {week} last 8w');
    rerender(
      <QueryObjectBuilder
        density="studio"
        value={current}
        onChange={onChange}
        targetLabel="Adding to: Back Squat"
        tokenValues={{ squatGoal: '315', scope: 'effort:back-squat' }}
      />,
    );

    fireEvent.click(screen.getByTestId('widget-window-16w'));
    expect(current.query).toBe('max:calc.e1rm{} by {week} last 16w');
    rerender(
      <QueryObjectBuilder
        density="studio"
        value={current}
        onChange={onChange}
        targetLabel="Adding to: Back Squat"
        tokenValues={{ squatGoal: '315', scope: 'effort:back-squat' }}
      />,
    );

    // Override -> All pins ignoreRange: 'true' instead of silently re-inheriting board range
    fireEvent.click(screen.getByTestId('widget-window-all'));
    expect(current.attributes?.ignoreRange).toBe('true');
    expect(current.query).toBe('max:calc.e1rm{} by {week}');
    rerender(
      <QueryObjectBuilder
        density="studio"
        value={current}
        onChange={onChange}
        targetLabel="Adding to: Back Squat"
        tokenValues={{ squatGoal: '315', scope: 'effort:back-squat' }}
      />,
    );
    expect(screen.getByTestId('widget-range-locked-badge').textContent).toBe('Locked: All time');

    // Lock filter pins ignoreScope: 'true' and merges into the unified badge
    fireEvent.click(screen.getByTestId('widget-scope-lock'));
    expect(current.attributes?.ignoreScope).toBe('true');
    rerender(
      <QueryObjectBuilder
        density="studio"
        value={current}
        onChange={onChange}
        targetLabel="Adding to: Back Squat"
        tokenValues={{ squatGoal: '315', scope: 'effort:back-squat' }}
      />,
    );
    expect(screen.getByTestId('widget-range-locked-badge').textContent).toBe('Locked: All time · Filter locked');

    fireEvent.click(screen.getByTestId('widget-range-follow'));
    expect(getWidgetWindowOf(current)).toBeUndefined();
    expect(current.attributes?.ignoreRange).toBeUndefined();
    expect(current.attributes?.ignoreScope).toBeUndefined();
    expect(current.query).toBe('max:calc.e1rm{} by {week}');

    // Clicking a *Goal $token chip sets `goal: { param: 'squatGoal' }` and syncs params input (no stale draft!)
    fireEvent.click(screen.getByText('+$squatGoal'));
    expect(current.goal).toEqual({ param: 'squatGoal' });
    expect(current.query).not.toContain('squatGoal:$squatGoal');
    rerender(
      <QueryObjectBuilder
        density="studio"
        value={current}
        onChange={onChange}
        targetLabel="Adding to: Back Squat"
        tokenValues={{ squatGoal: '315', scope: 'effort:back-squat' }}
      />,
    );
    expect((screen.getByTestId('widget-composer-params') as HTMLInputElement).value).toBe('goal=$squatGoal');
  });

  it('supports custom recipes prop and pure AST helpers for goal binding & window overrides', () => {
    const customRecipes: WidgetRecipe[] = [
      {
        id: 'custom-splits',
        label: 'Session Splits',
        apply: (cur) => ({ ...cur, view: 'table', title: 'Session Splits', query: ':session{result:r-1}' }),
      },
    ];
    let current: QueryBlockObject = { view: 'timeseries', query: 'sum:totalVolume{} by {week}' };
    render(
      <QueryObjectBuilder
        density="studio"
        value={current}
        onChange={(n) => {
          current = n;
        }}
        recipes={customRecipes}
      />,
    );
    fireEvent.click(screen.getByTestId('widget-recipe-custom-splits'));
    expect(current.query).toBe(':session{result:r-1}');
    expect(current.view).toBe('table');

    const withGoal = bindTokenToQueryObject({ view: 'goal-rings', query: 'sum:totalVolume{}' }, 'squatGoal');
    expect(withGoal.goal).toEqual({ param: 'squatGoal' });
    expect(withGoal.query).toBe('sum:totalVolume{}');

    const locked = setWidgetWindowOnObject({ view: 'timeseries', query: 'sum:totalVolume{} by {week}' }, { kind: 'relative', size: 4, unit: 'w' });
    expect(locked.query).toBe('sum:totalVolume{} by {week} last 4w');
    const cleared = setWidgetWindowOnObject(locked, undefined);
    expect(cleared.query).toBe('sum:totalVolume{} by {week}');
  });

  it('WqlQueryInspectorModal renders live preview when executor is supplied', async () => {
    const runQuery = vi.fn(async () => ({
      parsed: { family: 'aggregate' as const, raw: 'sum:totalVolume{}', agg: 'sum' as const, metric: 'totalVolume', filters: [], groupBy: [] },
      series: [{ key: 'v', label: 'Volume', points: [{ ts: Date.now(), value: 1200 }], unit: 'lb' }],
      stages: { selected: 1, buckets: 1, aggregated: 1, groups: 1 },
      matched: [],
    }));
    const executor: QueryExecutor = {
      runQuery,
      runFind: vi.fn(async () => ({ parsed: { family: 'find' as const, raw: ':note', target: 'note', filters: [] }, notes: [], blocks: [], runs: [], stages: { selected: 0, matched: 0 } })),
      runRows: vi.fn(async () => ({ runs: [], events: [], summary: undefined }) as never),
      run: vi.fn(async () => ({}) as never),
    };

    render(
      <WqlQueryInspectorModal
        isOpen
        onClose={() => {}}
        initialQuery="sum:totalVolume{}"
        initialWidgetType="value"
        executor={executor}
        onApply={() => {}}
      />,
    );

    expect(screen.getByText('Live Preview')).toBeDefined();
    await waitFor(() => expect(runQuery).toHaveBeenCalled());
  });
});
