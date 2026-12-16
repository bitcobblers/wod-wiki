import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, waitFor, within } from 'storybook/test';
import { QueryBlockView, type QueryExecutor } from '@bitcobblers/wod-wiki-ui';
import { captureContext } from '@bitcobblers/wod-wiki-wql';
import { JOURNALS, buildServiceForJournal } from './gallery/journals';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from './testing/workbench';

const journalService = buildServiceForJournal(JOURNALS.crossfit);
const corpusNewest = Math.max(...JOURNALS.crossfit.records.map((r) => r.timestamp));
const corpusContext = captureContext(corpusNewest, 'UTC');

const executor: QueryExecutor = {
  runQuery: (query, options) =>
    journalService.runQuery(query, { ...options, rangeEnd: corpusNewest, context: corpusContext }),
  runFind: (parsed, options) =>
    journalService.runFind(parsed, { ...options, anchorNow: corpusNewest, context: corpusContext }),
  runRows: (parsed, options) =>
    journalService.runRows(parsed, { ...options, anchorNow: corpusNewest, context: corpusContext }),
  runPipeline: (query, options) =>
    journalService.runPipeline(query, {
      ...options,
      rangeEnd: corpusNewest,
      context: corpusContext,
    }),
};

const meta: Meta<typeof QueryBlockView> = {
  title: '3. Organisms/Analytics & WQL/QueryBlockView',
  component: QueryBlockView,
  tags: ['autodocs'],
  args: {
    query: 'sum:totalVolume{effort:fran} by {week} in lb last 8w',
    widgetType: 'timeseries',
    readOnly: false,
  },
  argTypes: {
    query: {
      control: 'text',
      description: 'WQL query body between ```query fences (aggregate, :rows, or :note)',
    },
    widgetType: {
      control: 'select',
      options: ['', 'value', 'timeseries', 'bar', 'toplist', 'table', 'stacked-bar', 'goal-rings', 'summary'],
      description: 'Fence-tag widget override (e.g. ```query:bar)',
    },
    readOnly: {
      control: 'boolean',
      description: 'Disable inline query inspector modal trigger',
    },
  },
  render: (args) => (
    <WorkbenchStage
      title="QueryBlockView"
      description="Embedded ```query fence renderer executing WQL live against the deterministic CrossFit corpus."
      maxWidth="lg"
      data-testid="query-block-story"
      footer={
        <StateBar
          items={[
            { label: 'widgetType', value: args.widgetType || 'auto', tone: 'primary' },
            { label: 'readOnly', value: String(Boolean(args.readOnly)) },
            { label: 'query', value: args.query },
          ]}
        />
      }
    >
      <QueryBlockView
        {...args}
        executor={executor}
        onSaveQuery={!args.readOnly ? () => {} : undefined}
      />
    </WorkbenchStage>
  ),
};

export default meta;
type Story = StoryObj<typeof QueryBlockView>;

export const Workbench: Story = {};

export const Matrix: Story = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="QueryBlockView Widget Renderers"
      description="Aggregate charts, KPI cards, note find lists, tabular rows, and session summary inlays."
      columns={2}
    >
      <MatrixCell label="Aggregate Timeseries" meta="query:timeseries" align="stretch">
        <QueryBlockView
          query="sum:totalVolume{effort:fran} by {week} in lb last 8w"
          widgetType="timeseries"
          executor={executor}
          onSaveQuery={() => {}}
        />
      </MatrixCell>
      <MatrixCell label="Discipline Bar Chart" meta="query:bar" align="stretch">
        <QueryBlockView
          query="sum:sessionLoad{} by {discipline} last 8w"
          widgetType="bar"
          executor={executor}
          onSaveQuery={() => {}}
        />
      </MatrixCell>
      <MatrixCell label="KPI Value Card" meta="query:value" align="stretch">
        <QueryBlockView
          query="sum:rep{} last 8w"
          widgetType="value"
          executor={executor}
          readOnly
        />
      </MatrixCell>
      <MatrixCell label="Note Find Query" meta="auto (:note)" align="stretch">
        <QueryBlockView
          query=":note{tags:benchmark} last 12w"
          widgetType=""
          executor={executor}
          onSaveQuery={() => {}}
        />
      </MatrixCell>
      <MatrixCell label="Table Query Inlay" meta="query:table" align="stretch">
        <QueryBlockView
          query=":segment{}"
          widgetType="table"
          executor={executor}
          onSaveQuery={() => {}}
        />
      </MatrixCell>
      <MatrixCell label="Session Summary Block" meta="query:summary" align="stretch">
        <QueryBlockView
          query=":session{result:res-fran-w0}"
          widgetType="summary"
          executor={executor}
          readOnly
        />
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const AggregateTimeseriesTest: Story = {
  tags: ['!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const root = canvas.getByTestId('query-block-story');
    await expect(root).toBeVisible();
    await waitFor(async () => {
      await expect(canvas.queryByText('Loading…')).toBeNull();
    });
    await expect(canvas.queryByText(/query execution error/i)).toBeNull();
    await expect(canvas.queryByText(/no data for this range/i)).toBeNull();
    await waitFor(async () => {
      const svg = root.querySelector('svg.recharts-surface');
      await expect(svg).not.toBeNull();
      await expect(svg).toBeVisible();
    });
  },
};

export const TableQueryInlayTest: Story = {
  tags: ['!dev'],
  args: {
    query: ':segment{}',
    widgetType: 'table',
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const root = canvas.getByTestId('query-block-story');
    await expect(root).toBeVisible();
    await waitFor(async () => {
      await expect(canvas.queryByText('Loading…')).toBeNull();
    });
    const table = await canvas.findByTestId('tabular-table');
    await expect(table).toBeVisible();
    await expect(table.querySelectorAll('tbody tr').length).toBeGreaterThan(0);
  },
};

export const SessionSummaryBlockTest: Story = {
  tags: ['!dev'],
  args: {
    query: ':session{result:res-fran-w0}',
    widgetType: 'summary',
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const root = canvas.getByTestId('query-block-story');
    await expect(root).toBeVisible();
    await waitFor(async () => {
      await expect(canvas.queryByText('Loading…')).toBeNull();
    });
    const card = await canvas.findByTestId('session-summary-card');
    await expect(card).toBeVisible();
  },
};
