/**
 * 3. Organisms / Analytics & WQL / WQL Composer
 *
 * Renders the shared WqlComposer organism exported from @bitcobblers/wod-wiki-ui.
 * Visible stories provide a live-controlled Workbench and a multi-variant Matrix;
 * host-configuration and interaction regression harnesses remain testable under
 * `tags: ['!dev']`.
 */

import React, { useEffect, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import {
  WqlComposer,
  WqlQueryInspectorModal,
  composerRegistry,
  dateRangeSlot,
  type QueryExecutor,
  type WqlExecutor,
  type WqlValidationState,
} from '@bitcobblers/wod-wiki-ui';
import type { AnyParsedQuery, FindQueryResult, QueryResult } from '@bitcobblers/wod-wiki-engine';
import { isFindQuery } from '@bitcobblers/wod-wiki-engine';
import { JOURNALS, buildServiceForJournal } from './gallery/journals';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from './testing/workbench';

const journalService = buildServiceForJournal(JOURNALS.crossfit);

const anchoredExecutor: QueryExecutor = {
  runQuery: (query, options) => journalService.runQuery(query, options),
  runFind: (parsed, options) => journalService.runFind(parsed, options),
  runRows: (parsed, options) => journalService.runRows(parsed, options),
};

const liveExecute: WqlExecutor = async (ast: AnyParsedQuery) => {
  if (isFindQuery(ast)) return anchoredExecutor.runFind(ast);
  return journalService.runQuery(ast.raw);
};

interface WqlComposerWorkbenchArgs {
  initialQuery: string;
  showDiagnostics: boolean;
  compact: boolean;
  surface: 'inline' | 'popover' | 'sheet';
  diagnosticsPosition: 'bottom' | 'top';
  defaultExpanded: boolean;
}

function WqlComposerWorkbenchHarness(args: WqlComposerWorkbenchArgs) {
  const [liveWql, setLiveWql] = useState(args.initialQuery);
  const [validation, setValidation] = useState<WqlValidationState>({ valid: true });

  useEffect(() => {
    setLiveWql(args.initialQuery);
  }, [args.initialQuery]);

  return (
    <WorkbenchStage
      title="WQL Composer"
      description="Shared omni WQL command bar with segment traversal, live stage diagnostics, and surface variants."
      maxWidth="lg"
      footer={
        <StateBar
          items={[
            { label: 'status', value: validation.valid ? 'valid' : 'invalid', tone: validation.valid ? 'success' : 'destructive' },
            { label: 'surface', value: args.surface, tone: 'primary' },
            { label: 'compact', value: String(args.compact) },
            { label: 'query', value: liveWql || '(empty)' },
          ]}
        />
      }
    >
      <WqlComposer
        key={`${args.initialQuery}|${args.surface}|${String(args.defaultExpanded)}`}
        initialQuery={args.initialQuery}
        showDiagnostics={args.showDiagnostics}
        compact={args.compact}
        surface={args.surface}
        diagnosticsPosition={args.diagnosticsPosition}
        defaultExpanded={args.defaultExpanded}
        onQueryChange={setLiveWql}
        onValidationChange={setValidation}
        execute={liveExecute}
      />
    </WorkbenchStage>
  );
}

const meta: Meta<WqlComposerWorkbenchArgs> = {
  title: '3. Organisms/Analytics & WQL/WQL Composer',
  component: WqlComposerWorkbenchHarness,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
  args: {
    initialQuery: ':note{tags:benchmark} last 8w',
    showDiagnostics: true,
    compact: false,
    surface: 'inline',
    diagnosticsPosition: 'bottom',
    defaultExpanded: false,
  },
  argTypes: {
    initialQuery: { control: 'text', description: 'Initial WQL query string' },
    showDiagnostics: { control: 'boolean', description: 'Show the live stage-count diagnostics strip' },
    compact: { control: 'boolean', description: 'Compact single-row composer styling' },
    surface: {
      control: 'inline-radio',
      options: ['inline', 'popover', 'sheet'],
      description: 'Surface geometry for dropdown / scope map presentation',
    },
    diagnosticsPosition: {
      control: 'inline-radio',
      options: ['bottom', 'top'],
      description: 'Placement of the diagnostics strip relative to the query bar',
    },
    defaultExpanded: {
      control: 'boolean',
      description: 'Expand the scope map by default on mount',
    },
  },
};

export default meta;
type Story = StoryObj<WqlComposerWorkbenchArgs>;

export const Workbench: Story = {
  render: (args) => <WqlComposerWorkbenchHarness {...args} />,
};

export const Matrix: Story = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="WQL Composer Surface & Plane Configurations"
      description="Find vs. Measure planes, compact popover mode, custom action slots, and mobile sheet framing."
      columns={1}
    >
      <MatrixCell label="Default Inline Find Composer" meta="surface=inline · diagnostics=on" align="stretch">
        <WqlComposer initialQuery=":note{tags:benchmark} last 8w" execute={liveExecute} />
      </MatrixCell>
      <MatrixCell label="Compact Stream Popover" meta="compact · surface=popover · hidden source" align="stretch">
        <WqlComposer
          initialQuery=":note last 2w"
          compact
          surface="popover"
          showDiagnostics={false}
          hiddenClauseTypes={['source']}
          execute={liveExecute}
        />
      </MatrixCell>
      <MatrixCell label="Analytics Measure Composition" meta="aggregate plane · actionLabel=Run" align="stretch">
        <WqlComposer
          initialQuery="sum:totalVolume{} by {week}"
          surface="inline"
          actionLabel="Run"
          showDiagnostics
          execute={liveExecute}
        />
      </MatrixCell>
      <MatrixCell label="Custom Trailing Slot" meta="customSlots" align="stretch">
        <WqlComposer
          initialQuery=":effort{discipline:strength}"
          execute={liveExecute}
          customSlots={
            <button
              type="button"
              className="ml-auto rounded-md border border-border bg-background px-2 py-1 text-xs font-medium text-muted-foreground hover:text-foreground"
            >
              Run ▶
            </button>
          }
        />
      </MatrixCell>
      <MatrixCell label="Palette Sheet Container" meta="surface=sheet · diagnosticsPosition=top" align="stretch">
        <div className="rounded-lg border border-border bg-background px-3 py-2 shadow-sm">
          <WqlComposer
            initialQuery=":note last 2w"
            execute={liveExecute}
            diagnosticsPosition="top"
            surface="sheet"
          />
        </div>
      </MatrixCell>
    </VariantMatrix>
  ),
};

// ── Host & Behavioral Regression Tests (!dev) ────────────────────────────────

const ControlledHarness: React.FC = () => {
  const [wql, setWql] = useState(':note last 2w');
  const [validation, setValidation] = useState<WqlValidationState>({ valid: true });
  const [ast, setAst] = useState<AnyParsedQuery | null>(null);

  return (
    <div className="max-w-3xl space-y-3">
      <WqlComposer
        query={wql}
        onQueryChange={setWql}
        onValidationChange={setValidation}
        onAstChange={setAst}
      />
      <div className="font-mono text-xs break-all">
        <span className={validation.valid ? 'text-signal-positive' : 'text-signal-negative'}>
          {validation.valid ? 'valid' : `error: ${validation.error}`}
        </span>
        {' — '}
        {wql}
      </div>
      <pre className="text-[10px] text-muted-foreground overflow-x-auto">
        {JSON.stringify(ast, null, 2)}
      </pre>
    </div>
  );
};

export const Controlled: Story = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => <ControlledHarness />,
};

export const CustomSlots: Story = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => (
    <div className="max-w-3xl">
      <WqlComposer
        customSlots={
          <button
            type="button"
            className="ml-auto rounded-md border border-border bg-background px-2 py-1 text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            Run ▶
          </button>
        }
      />
    </div>
  ),
};

const RegisteredSlotHarness: React.FC = () => {
  const [wql, setWql] = useState('');
  const [validation, setValidation] = useState<WqlValidationState>({ valid: true });

  useEffect(() => composerRegistry.registerSlot(dateRangeSlot), []);

  return (
    <div className="max-w-3xl space-y-3">
      <WqlComposer onQueryChange={setWql} onValidationChange={setValidation} />
      <div className="font-mono text-xs break-all">
        <span className={validation.valid ? 'text-signal-positive' : 'text-signal-negative'}>
          {validation.valid ? 'valid' : `error: ${validation.error}`}
        </span>
        {' — '}
        {wql}
      </div>
    </div>
  );
};

export const RegisteredSlot: Story = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => <RegisteredSlotHarness />,
};

const LiveDiagnosticsHarness: React.FC = () => {
  const execute: WqlExecutor = async (ast: AnyParsedQuery) => {
    if (isFindQuery(ast)) {
      return {
        parsed: ast,
        notes: [],
        blocks: [],
        stages: { selected: 128, matched: Math.max(0, 128 - ast.filters.length * 37) },
      } as FindQueryResult;
    }
    return {
      parsed: ast as QueryResult['parsed'],
      series: [],
      stages: { selected: 0, buckets: 0, aggregated: 0, groups: 0 },
      matched: [],
    };
  };

  return (
    <div className="max-w-3xl space-y-2">
      <WqlComposer execute={execute} />
    </div>
  );
};

export const LiveDiagnostics: Story = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => <LiveDiagnosticsHarness />,
};

const AnalyticsCompositionHarness: React.FC = () => {
  const [wql, setWql] = useState('sum:totalVolume{} by {week}');

  const execute: WqlExecutor = async (ast: AnyParsedQuery) => ({
    parsed: ast as QueryResult['parsed'],
    series: [],
    stages: { selected: 12, buckets: 4, aggregated: 4, groups: 2 },
    matched: [],
  });

  return (
    <div className="max-w-3xl space-y-2">
      <WqlComposer query={wql} onQueryChange={setWql} execute={execute} />
    </div>
  );
};

export const AnalyticsComposition: Story = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => <AnalyticsCompositionHarness />,
};

const LIBRARY_SCOPES = ['journal', 'feeds', 'guides'] as const;
type LibraryScope = (typeof LIBRARY_SCOPES)[number] | 'all';

const LibraryHarness: React.FC = () => {
  const [wql, setWql] = useState(':note last 2w');
  const [scope, setScope] = useState<LibraryScope>('all');

  const pickScope = (next: LibraryScope) => {
    setScope(next);
    const window = wql.match(/last \S+/)?.[0] ?? '';
    const filters = next === 'all' ? '' : `{source:${next}}`;
    setWql(`:note${filters}${window ? ` ${window}` : ''}`);
  };

  return (
    <div className="max-w-3xl space-y-2">
      <div className="flex gap-1">
        {(['all', ...LIBRARY_SCOPES] as const).map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => pickScope(s)}
            className={
              'rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors ' +
              (s === scope
                ? 'border-primary bg-primary/10 text-primary'
                : 'border-border text-muted-foreground hover:text-foreground')
            }
          >
            {s}
          </button>
        ))}
      </div>
      <WqlComposer
        query={wql}
        onQueryChange={setWql}
        execute={liveExecute}
        compact
        surface="popover"
        showDiagnostics={false}
        hiddenClauseTypes={['source']}
      />
    </div>
  );
};

export const HostLibraryPage: Story = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => <LibraryHarness />,
};

const EffortsHarness: React.FC = () => {
  const [wql, setWql] = useState(':effort');

  return (
    <div className="max-w-3xl space-y-2">
      <WqlComposer
        query={wql}
        onQueryChange={setWql}
        execute={liveExecute}
        compact
        surface="popover"
        showDiagnostics={false}
        hiddenClauseTypes={['source']}
      />
    </div>
  );
};

export const HostEffortsCatalog: Story = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => <EffortsHarness />,
};

const EXPLORER_EXAMPLES = [
  'sum:totalVolume{} by {week}',
  'sum:tis{} by {discipline}',
  'avg:heartRate{} by {day}',
];

const ExplorerHarness: React.FC = () => {
  const [draft, setDraft] = useState(EXPLORER_EXAMPLES[0]);
  const [lastRun, setLastRun] = useState<string | null>(null);
  const [valid, setValid] = useState(true);

  return (
    <div className="max-w-3xl space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[10px] uppercase tracking-wider text-muted-foreground">Examples</span>
        {EXPLORER_EXAMPLES.map((ex) => (
          <button
            key={ex}
            type="button"
            onClick={() => setDraft(ex)}
            className="rounded-md border border-border px-2 py-0.5 font-mono text-[10px] text-muted-foreground hover:text-foreground"
          >
            {ex}
          </button>
        ))}
      </div>
      <WqlComposer
        query={draft}
        onQueryChange={setDraft}
        onValidationChange={(s) => setValid(s.valid)}
        onSubmit={(wql) => setLastRun(wql)}
        surface="inline"
        defaultExpanded
        actionLabel="Run"
        showDiagnostics={false}
        placeholder="agg:metric{filters} by {dims} .rollup(period)"
        diagnosticsActions={
          <button
            type="button"
            disabled={!valid}
            title="Save this query — decide where it lands (dashboard, …)"
            className="flex items-center gap-1.5 rounded-lg border border-primary/40 text-primary px-3 py-1 text-[11px] font-semibold hover:bg-primary/10 transition-all shrink-0 disabled:opacity-40"
          >
            Save
          </button>
        }
      />
      <div className="font-mono text-[10px] text-muted-foreground">
        last run: {lastRun ?? '—'}
      </div>
    </div>
  );
};

export const HostAnalyticsExplorer: Story = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => <ExplorerHarness />,
};

const DASHBOARD_SUBSETS = [
  { label: 'whole store', seed: 'sum:totalVolume{} by {week}' },
  { label: 'effort:fran', seed: 'sum:totalVolume{effort:fran} by {week}' },
];

const QueryToDashboardHarness: React.FC = () => {
  const [subset, setSubset] = useState(DASHBOARD_SUBSETS[0]);
  const [combined, setCombined] = useState('');

  return (
    <div className="max-w-3xl space-y-2">
      <div className="flex gap-1.5">
        {DASHBOARD_SUBSETS.map((s) => (
          <button
            key={s.label}
            type="button"
            onClick={() => setSubset(s)}
            className={
              'rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors ' +
              (s.label === subset.label
                ? 'border-primary bg-primary/10 text-primary'
                : 'border-border text-muted-foreground hover:text-foreground')
            }
          >
            {s.label}
          </button>
        ))}
      </div>
      <WqlComposer
        key={subset.label}
        initialQuery={subset.seed}
        hiddenClauseTypes={['source']}
        onQueryChange={setCombined}
      />
      <div
        className="rounded-md border border-primary/30 bg-primary/[0.04] px-3 py-2 font-mono text-xs break-all"
        data-testid="story-combined-query"
      >
        {combined || subset.seed}
      </div>
    </div>
  );
};

export const HostQueryToDashboard: Story = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => <QueryToDashboardHarness />,
};

const WidgetEditorHarness: React.FC = () => {
  const [editWql, setEditWql] = useState('sum:totalVolume{} by {week}');
  const [isValid, setIsValid] = useState(true);
  const [saved, setSaved] = useState<string | null>(null);

  return (
    <div className="max-w-3xl space-y-2">
      <WqlComposer
        query={editWql}
        onQueryChange={setEditWql}
        onValidationChange={(state) => setIsValid(state.valid)}
        execute={liveExecute}
      />
      <div className="flex items-center justify-end gap-3 pt-3 border-t border-border">
        {saved && (
          <span className="mr-auto font-mono text-[10px] text-signal-positive">saved: {saved}</span>
        )}
        <button
          type="button"
          onClick={() => setSaved(null)}
          className="px-4 py-2 text-xs font-semibold rounded-lg border border-border text-muted-foreground hover:text-foreground"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={!isValid}
          onClick={() => setSaved(editWql)}
          className="px-4 py-2 text-xs font-semibold rounded-lg bg-primary text-primary-foreground hover:opacity-90 disabled:opacity-40"
        >
          Save
        </button>
      </div>
    </div>
  );
};

export const HostDashboardWidgetEditor: Story = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => <WidgetEditorHarness />,
};

const PaletteHarness: React.FC = () => {
  const [seq, setSeq] = useState(0);
  const [wql, setWql] = useState('');

  return (
    <div className="max-w-3xl space-y-2">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setSeq((n) => n + 1)}
          className="rounded-md border border-border px-2 py-0.5 text-[11px] font-medium text-muted-foreground hover:text-foreground"
        >
          Reopen palette
        </button>
        <span className="font-mono text-[10px] text-muted-foreground">open #{seq + 1}</span>
      </div>
      <div className="rounded-lg border border-border bg-card px-3 py-2 shadow-sm">
        <WqlComposer
          key={seq}
          initialQuery=":note last 2w"
          onQueryChange={setWql}
          execute={liveExecute}
          diagnosticsPosition="top"
          surface="sheet"
          defaultExpanded
        />
      </div>
      <div className="font-mono text-[10px] text-muted-foreground">{wql || '—'}</div>
    </div>
  );
};

export const HostCommandPalette: Story = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => <PaletteHarness />,
};

const InspectorModalHarness: React.FC = () => {
  const [open, setOpen] = useState(true);
  const [applied, setApplied] = useState<string | null>(null);

  return (
    <div className="max-w-3xl space-y-2">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="rounded-md border border-border px-2 py-0.5 text-[11px] font-medium text-muted-foreground hover:text-foreground"
        >
          Edit block query
        </button>
        {applied && (
          <span className="font-mono text-[10px] text-signal-positive">applied: {applied}</span>
        )}
      </div>
      <WqlQueryInspectorModal
        isOpen={open}
        onClose={() => setOpen(false)}
        initialQuery=":note last 12w"
        onApply={(q) => {
          setApplied(q);
          setOpen(false);
        }}
        executor={anchoredExecutor}
      />
    </div>
  );
};

export const HostQueryInspectorModal: Story = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => <InspectorModalHarness />,
};

const WorkbenchFilterHarness: React.FC = () => {
  const [filterText, setFilterText] = useState('');

  return (
    <div className="max-w-3xl space-y-2">
      <div className="rounded-lg border border-border/70 bg-background/80 p-2 shadow-xs" data-testid="story-workbench-composer">
        <WqlComposer query={filterText} onQueryChange={setFilterText} />
      </div>
      <div className="font-mono text-[10px] text-muted-foreground">{filterText || '—'}</div>
    </div>
  );
};

export const HostWorkbenchFilter: Story = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => <WorkbenchFilterHarness />,
};

export const SegmentTraversalInteraction: Story = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => (
    <div className="max-w-3xl" data-testid="wql-segment-traversal-story">
      <WqlComposer initialQuery=":note{tags:benchmark} last 8w" compact execute={liveExecute} />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const root = canvas.getByTestId('wql-segment-traversal-story');
    const firstToken = root.querySelector<HTMLElement>(
      '[data-testid^="token-slot-"]:not([data-testid^="token-slot-remove-"]):not([data-testid^="token-slot-value-"])',
    )!;
    await userEvent.click(firstToken);
    await waitFor(async () => {
      await expect(canvas.getByTestId('wql-field-picker')).toBeVisible();
    });

    const initialLabel = canvas.getByTestId('wql-picker-search').getAttribute('aria-label');
    await userEvent.click(canvas.getByTestId('wql-segment-next'));
    await waitFor(async () => {
      await expect(canvas.getByTestId('wql-picker-search').getAttribute('aria-label')).not.toBe(initialLabel);
    });

    await userEvent.click(canvas.getByTestId('wql-segment-previous'));
    await waitFor(async () => {
      await expect(canvas.getByTestId('wql-picker-search').getAttribute('aria-label')).toBe(initialLabel);
    });
  },
};

export const SingleBarScopeMapFlow: Story = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => (
    <div className="max-w-3xl pb-80" data-testid="wql-single-bar-flow-story">
      <WqlComposer
        initialQuery=":note{tags:benchmark} last 8w"
        compact
        surface="popover"
        showDiagnostics={false}
        execute={liveExecute}
      />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const storyRoot = canvas.getByTestId('wql-single-bar-flow-story');

    await expect(storyRoot.querySelectorAll('[role="textbox"]').length).toBe(0);

    await userEvent.click(canvas.getByTestId('wql-scope-toggle'));
    await waitFor(async () => {
      await expect(canvas.getByTestId('wql-scope-map')).toBeVisible();
      await expect(storyRoot.querySelectorAll('[role="textbox"]').length).toBe(1);
    });

    for (const zone of ['what', 'where', 'when', 'group']) {
      await expect(canvas.getByTestId(`wql-zone-${zone}`)).toBeVisible();
    }

    await userEvent.click(canvas.getByTestId('token-slot-tag'));
    await waitFor(async () => {
      await expect(canvas.getByTestId('wql-field-picker')).toBeVisible();
    });

    await userEvent.keyboard('{Escape}');
    await waitFor(async () => {
      await expect(canvas.queryByTestId('wql-field-picker')).not.toBeInTheDocument();
      await expect(canvas.getByTestId('wql-scope-map')).toBeVisible();
    });

    await userEvent.click(canvas.getByTestId('wql-scope-close'));
    await waitFor(async () => {
      await expect(canvas.queryByTestId('wql-scope-map')).not.toBeInTheDocument();
      await expect(storyRoot.querySelectorAll('[role="textbox"]').length).toBe(0);
    });
  },
};

const MobileSheetHideHarness: React.FC = () => {
  const [view, setView] = useState<'results' | 'edit'>('results');
  return (
    <div
      className="w-[375px] max-w-full space-y-2 rounded-xl border border-border bg-card p-3"
      data-testid="wql-mobile-sheet-story"
    >
      <div
        className="inline-flex rounded-lg border border-border bg-muted/60 p-0.5"
        role="group"
        aria-label="Sheet view"
      >
        <button
          type="button"
          onClick={() => setView('edit')}
          className={`min-h-11 rounded-md px-2.5 text-xs font-semibold ${
            view === 'edit' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'
          }`}
        >
          Edit filter
        </button>
        <button
          type="button"
          onClick={() => setView('results')}
          className={`min-h-11 rounded-md px-2.5 text-xs font-semibold ${
            view === 'results' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'
          }`}
        >
          Results
        </button>
      </div>
      <WqlComposer
        initialQuery=":note{notebook:journal} last 4w"
        diagnosticsPosition="top"
        surface="sheet"
        defaultExpanded
        hideScopeMap={view === 'results'}
        execute={liveExecute}
      />
    </div>
  );
};

export const MobileSheetHideScopeMap: Story = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => <MobileSheetHideHarness />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const storyRoot = canvas.getByTestId('wql-mobile-sheet-story');

    await waitFor(async () => {
      await expect(canvas.getByTestId('wql-scope-map')).not.toBeVisible();
      await expect(storyRoot.scrollWidth).toBeLessThanOrEqual(storyRoot.clientWidth + 1);
    });

    await userEvent.click(canvas.getByRole('button', { name: 'Edit filter' }));
    await waitFor(async () => {
      await expect(canvas.getByTestId('wql-scope-map')).toBeVisible();
      await expect(canvas.getByTestId('wql-zone-what')).toBeVisible();
      await expect(storyRoot.scrollWidth).toBeLessThanOrEqual(storyRoot.clientWidth + 1);
    });
  },
};
