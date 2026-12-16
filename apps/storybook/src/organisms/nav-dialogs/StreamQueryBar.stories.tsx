import { useEffect, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { isFindQuery, type AnyParsedQuery } from '@bitcobblers/wod-wiki-engine';
import type { WqlExecutor } from '@bitcobblers/wod-wiki-ui';
import { expect, within } from 'storybook/test';
import { TEST_IDS } from '@/lib/testIds';
import {
  deriveStreamQueryBarDisplay,
  StreamQueryBar,
} from '@app/views/stream/StreamQueryBar';
import { buildServiceForJournal, JOURNALS } from '../../gallery/journals';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../../testing/workbench';

const journalService = buildServiceForJournal(JOURNALS.crossfit);

const liveExecute: WqlExecutor = async (ast: AnyParsedQuery) => {
  if (isFindQuery(ast)) return journalService.runFind(ast);
  return journalService.runQuery(ast.raw);
};

const SCOPE_OPTIONS = ['journal', 'crossfit-girls', 'crossfit-heroes', 'playground'] as const;

interface StreamQueryBarWorkbenchArgs {
  query: string;
  defaultQuery: string;
  compact: boolean;
  hasAppliedFilters: boolean;
  activeFilterCount: number;
}

function StreamQueryBarHarness({
  query: initialQuery,
  defaultQuery,
  compact,
  hasAppliedFilters,
  activeFilterCount,
}: StreamQueryBarWorkbenchArgs) {
  const [query, setQuery] = useState(initialQuery);

  useEffect(() => {
    setQuery(initialQuery);
  }, [initialQuery]);

  const display = deriveStreamQueryBarDisplay({ query, defaultQuery });

  return (
    <WorkbenchStage
      title="StreamQueryBar"
      description="Header WQL query bar: desktop mounts an inline compact WqlComposer hiding route-implied clauses; mobile compact mode renders a thumb-footer filter trigger."
      footer={
        <StateBar
          items={[
            { label: 'mode', value: compact ? 'mobile-compact' : 'desktop-inline', tone: 'primary' },
            { label: 'summary', value: display.humanSummary },
            { label: 'hidden', value: display.hiddenClauseTypes.join(', ') },
          ]}
        />
      }
    >
      <div className={compact ? 'max-w-sm' : 'w-full'}>
        <StreamQueryBar
          query={query}
          onQueryChange={setQuery}
          defaultQuery={defaultQuery}
          scopeOptions={SCOPE_OPTIONS}
          execute={liveExecute}
          compact={compact}
          hasAppliedFilters={hasAppliedFilters}
          activeFilterCount={activeFilterCount}
        />
      </div>
    </WorkbenchStage>
  );
}

const meta: Meta<typeof StreamQueryBar> = {
  title: '3. Organisms/Navigation, Streams & Dialogs/StreamQueryBar',
  component: StreamQueryBar,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
  },
};

export default meta;

export const Workbench: StoryObj<StreamQueryBarWorkbenchArgs> = {
  args: {
    query: ':note{source:journal, tags:benchmark} last 8w',
    defaultQuery: ':note{source:journal}',
    compact: false,
    hasAppliedFilters: true,
    activeFilterCount: 2,
  },
  argTypes: {
    query: { control: 'text', description: 'Controlled WQL query string' },
    defaultQuery: {
      control: 'text',
      description: 'Route default WQL whose implied source/result/notebook clauses are hidden from the inline bar',
    },
    compact: {
      control: 'boolean',
      description: 'Switches between desktop inline WqlComposer and mobile thumb-footer trigger',
    },
    hasAppliedFilters: {
      control: 'boolean',
      description: 'Shows the active filter count badge in mobile compact mode',
    },
    activeFilterCount: {
      control: { type: 'number', min: 0, max: 12 },
      description: 'Numeric badge count displayed in mobile compact mode',
    },
  },
  render: (args) => <StreamQueryBarHarness {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId(TEST_IDS.STREAM_QUERY_BAR)).toBeVisible();
    await expect(canvas.getByTestId('workbench-state-bar')).toHaveTextContent('desktop-inline');
  },
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="StreamQueryBar Desktop & Mobile Modes"
      description="Compares route-default inline composers, multi-clause filters, and mobile thumb-footer docks."
      columns={2}
    >
      <MatrixCell label="Desktop — Default Journal Scope" meta="implied source:journal hidden" align="stretch">
        <StreamQueryBar
          query=":note{source:journal}"
          defaultQuery=":note{source:journal}"
          onQueryChange={() => {}}
          scopeOptions={SCOPE_OPTIONS}
          execute={liveExecute}
        />
      </MatrixCell>

      <MatrixCell label="Desktop — Active Tag & Window Filter" meta="tags:benchmark · last 4w" align="stretch">
        <StreamQueryBar
          query=":note{source:journal, tags:benchmark} last 4w"
          defaultQuery=":note{source:journal}"
          onQueryChange={() => {}}
          scopeOptions={SCOPE_OPTIONS}
          execute={liveExecute}
        />
      </MatrixCell>

      <MatrixCell label="Mobile Compact Dock — Idle" meta="compact=true · 0 filters" align="stretch">
        <StreamQueryBar
          query=":note{source:journal}"
          defaultQuery=":note{source:journal}"
          onQueryChange={() => {}}
          scopeOptions={SCOPE_OPTIONS}
          execute={liveExecute}
          compact
          hasAppliedFilters={false}
          activeFilterCount={0}
        />
      </MatrixCell>

      <MatrixCell label="Mobile Compact Dock — 3 Active Filters" meta="compact=true · badge=3" align="stretch">
        <StreamQueryBar
          query=":note{tags:benchmark, discipline:weightlifting} last 8w"
          defaultQuery=":note"
          onQueryChange={() => {}}
          scopeOptions={SCOPE_OPTIONS}
          execute={liveExecute}
          compact
          hasAppliedFilters
          activeFilterCount={3}
        />
      </MatrixCell>
    </VariantMatrix>
  ),
};
