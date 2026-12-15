import { useEffect, useMemo, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import { DashboardView, type QueryExecutor } from '@bitcobblers/wod-wiki-ui';
import {
  buildDashboardDocument,
  captureContext,
  defaultTokenValues,
  parseDashboardNote,
} from '@bitcobblers/wod-wiki-wql';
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
  runQuery: (query, options) => journalService.runQuery(query, { ...options, context: corpusContext }),
  runFind: (parsed, options) =>
    journalService.runFind(parsed, { ...options, context: corpusContext, anchorNow: corpusNewest }),
  runRows: (parsed, options) =>
    journalService.runRows(parsed, { ...options, context: corpusContext, anchorNow: corpusNewest }),
  runPipeline: (query, options) =>
    journalService.runPipeline(query, { ...options, rangeEnd: corpusNewest, context: corpusContext }),
};

const DEFAULT_DASHBOARD_MARKDOWN = [
  '---',
  'title: Training Block Overview',
  'dashboard: true',
  'dashboard.range:',
  '  - 8w',
  '  - 4w',
  '  - 12w',
  'dashboard.unit:',
  '  - lb',
  '  - kg',
  '---',
  '',
  '# Training Block Overview',
  '',
  'How has Fran training volume trended across weeks?',
  '```query:timeseries',
  'sum:totalVolume{effort:fran} by {week} in $unit last $range',
  '```',
  '',
  'What is the session load distribution by discipline?',
  '```query:bar',
  'sum:sessionLoad{} by {discipline} last $range',
  '```',
  '',
  'Total Fran volume logged',
  '```query:value',
  'sum:totalVolume{effort:fran} in $unit last $range',
  '```',
].join('\n');

const WORKOUT_LINKED_DASHBOARD_MARKDOWN = [
  '---',
  'title: Fran Workout Report',
  'dashboard: true',
  '---',
  '',
  '# Fran Workout Report',
  '',
  'Latest session execution summary',
  '```query:summary',
  ':session{result:res-fran-w0}',
  '```',
  '',
  'Split tonnage progression across the session',
  '```query:timeseries',
  'sum:totalVolume{effort:fran} by {split}',
  '```',
].join('\n');

interface DashboardStoryArgs {
  markdown: string;
  editMode: boolean;
  preferredUnit: 'lb' | 'kg';
}

function DashboardHarness({ markdown, editMode, preferredUnit }: DashboardStoryArgs) {
  const document = useMemo(() => {
    const { meta, sections } = parseDashboardNote(markdown);
    return buildDashboardDocument(sections, meta);
  }, [markdown]);
  const [tokens, setTokens] = useState<Record<string, string>>(() => ({
    ...defaultTokenValues(document.tokens),
    unit: preferredUnit,
  }));

  useEffect(() => {
    setTokens((prev) => ({
      ...defaultTokenValues(document.tokens),
      ...prev,
      unit: preferredUnit,
    }));
  }, [preferredUnit, document]);

  const activeUnit = (tokens['unit'] as 'lb' | 'kg') ?? preferredUnit;
  const activeRange = tokens['range'] ?? 'default';

  return (
    <WorkbenchStage
      title="DashboardView"
      description="Markdown-authored WQL dashboard with interactive frontmatter tokens and optional widget arrangement mode."
      maxWidth="xl"
      data-testid="dashboard-view-story"
      footer={
        <StateBar
          items={[
            { label: 'mode', value: editMode ? 'edit' : 'view', tone: editMode ? 'warning' : 'default' },
            { label: 'unit', value: activeUnit, tone: 'primary' },
            { label: 'range', value: activeRange },
            { label: 'widgets', value: document.widgets.length },
          ]}
        />
      }
    >
      <DashboardView
        document={document}
        executor={executor}
        editMode={editMode}
        preferredUnit={activeUnit}
        tokenValues={tokens}
        onTokenChange={(name, val) => setTokens((prev) => ({ ...prev, [name]: val }))}
        onEditWidget={() => {}}
        onDuplicateWidget={() => {}}
        onRemoveWidget={() => {}}
        onMoveWidget={() => {}}
        onResizeWidget={() => {}}
      />
    </WorkbenchStage>
  );
}

const meta: Meta<DashboardStoryArgs> = {
  title: '3. Organisms/Analytics & WQL/DashboardView',
  component: DashboardHarness,
  tags: ['autodocs'],
  args: {
    markdown: DEFAULT_DASHBOARD_MARKDOWN,
    editMode: false,
    preferredUnit: 'lb',
  },
  argTypes: {
    markdown: {
      control: 'text',
      description: 'Dashboard note Markdown document (with frontmatter tokens and ```query fences)',
    },
    editMode: {
      control: 'boolean',
      description: 'Toggle widget arrangement & authoring toolbar',
    },
    preferredUnit: {
      control: 'inline-radio',
      options: ['lb', 'kg'],
      description: 'Preferred weight unit for query evaluation',
    },
  },
};

export default meta;
type Story = StoryObj<DashboardStoryArgs>;

export const Workbench: Story = {
  render: (args) => <DashboardHarness {...args} />,
};

export const Matrix: Story = {
  parameters: { controls: { disable: true } },
  render: () => {
    const overviewParsed = parseDashboardNote(DEFAULT_DASHBOARD_MARKDOWN);
    const overviewDoc = buildDashboardDocument(overviewParsed.sections, overviewParsed.meta);
    const linkedParsed = parseDashboardNote(WORKOUT_LINKED_DASHBOARD_MARKDOWN);
    const linkedDoc = buildDashboardDocument(linkedParsed.sections, linkedParsed.meta);

    return (
      <VariantMatrix
        title="DashboardView Configurations"
        description="Read-only token dashboard, widget arrange mode, and session-linked workout report."
        columns={1}
      >
        <MatrixCell label="Read Mode (Default Tokens)" meta="editMode={false} · lb · 8w" align="stretch">
          <DashboardView
            document={overviewDoc}
            executor={executor}
            editMode={false}
            preferredUnit="lb"
            tokenValues={defaultTokenValues(overviewDoc.tokens)}
            onTokenChange={() => {}}
          />
        </MatrixCell>
        <MatrixCell label="Edit & Arrange Mode" meta="editMode={true}" align="stretch">
          <DashboardView
            document={overviewDoc}
            executor={executor}
            editMode
            preferredUnit="kg"
            tokenValues={{ ...defaultTokenValues(overviewDoc.tokens), unit: 'kg' }}
            onTokenChange={() => {}}
            onEditWidget={() => {}}
            onDuplicateWidget={() => {}}
            onRemoveWidget={() => {}}
            onMoveWidget={() => {}}
            onResizeWidget={() => {}}
          />
        </MatrixCell>
        <MatrixCell label="Workout-Linked Session Report" meta="query:summary + split timeseries" align="stretch">
          <DashboardView
            document={linkedDoc}
            executor={executor}
            editMode={false}
            preferredUnit="lb"
            tokenValues={defaultTokenValues(linkedDoc.tokens)}
            onTokenChange={() => {}}
          />
        </MatrixCell>
      </VariantMatrix>
    );
  },
};

export const UnitAndRangeInteraction: Story = {
  tags: ['!dev'],
  render: (args) => <DashboardHarness {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('dashboard-view-story')).toBeVisible();
    await expect(canvas.getByTestId('dashboard-token-controls')).toBeVisible();
    await expect(canvas.queryByText(/no data for this range/i)).toBeNull();
    await expect(canvas.queryByText(/unknown token/i)).toBeNull();

    await expect(canvas.getByText(/17,600/)).toBeVisible();
    const kgBtn = canvas.getByRole('radio', { name: 'kg' });
    await userEvent.click(kgBtn);
    await expect(canvas.getByText(/8,000/)).toBeVisible();
    const fourWeeksBtn = canvas.getByRole('radio', { name: '4w' });
    await userEvent.click(fourWeeksBtn);
    await expect(canvas.queryByText(/no data for this range/i)).toBeNull();
  },
};

export const EditModeArrange: Story = {
  tags: ['!dev'],
  args: {
    editMode: true,
  },
  render: (args) => <DashboardHarness {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('dashboard-view-story')).toBeVisible();
    await expect(canvas.getByTestId('widget-toolbar-w0')).toBeVisible();
  },
};

export const WorkoutLinkedDashboard: Story = {
  tags: ['!dev'],
  args: {
    markdown: WORKOUT_LINKED_DASHBOARD_MARKDOWN,
    editMode: false,
  },
  render: (args) => <DashboardHarness {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('dashboard-view-story')).toBeVisible();
    await expect(canvas.findByTestId('session-summary-card')).resolves.toBeVisible();
    await expect(canvas.queryByText(/query execution error/i)).toBeNull();
    await expect(canvas.queryByText(/no data for this range/i)).toBeNull();
  },
};
