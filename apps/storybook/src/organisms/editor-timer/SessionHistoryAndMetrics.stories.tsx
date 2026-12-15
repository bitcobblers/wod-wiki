import { useEffect, useMemo, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  MetricType,
  type IMetric,
  type IMetricSource,
  type ScriptRuntime,
  type VisualizerSize,
} from '@bitcobblers/wod-wiki-engine';
import { ScriptRuntimeProvider } from '@bitcobblers/wod-wiki-engine/react';
import type { ScriptBlock } from '@/components/Editor/types';
import { createRuntimeForBlock } from '@/app/editor/runtimeTimerModel';
import { MdTimerRuntime } from '@/hooks/useRuntimeParser';
import { PanelSizeProvider } from '@/panels/panel-system/PanelSizeContext';
import { CalendarWidget } from '@/components/organisms/history/CalendarWidget';
import { RuntimeHistoryLog } from '@/components/organisms/history/RuntimeHistoryLog';
import { MetricSourceList } from '@/components/organisms/metrics/MetricSourceList';
import { MetricVisualizer } from '@/views/runtime/MetricVisualizer';
import type { FragmentSourceEntry } from '@/components/molecules/MetricSourceRow';
import { MatrixCell, StateBar, VariantMatrix, WorkbenchStage } from '../../testing/workbench';

const parser = new MdTimerRuntime();

const SAMPLE_BLOCK: ScriptBlock = {
  id: 'history-metrics-block',
  dialect: 'time',
  startLine: 0,
  endLine: 4,
  content: '(3)\n  400m Run\n  21 Kettlebell Swings 24kg\n  12 Pull-ups',
  state: 'parsed',
  widgetIds: {},
  version: 1,
  createdAt: 0,
};

const PARSED_STATEMENTS = parser.read(SAMPLE_BLOCK.content).statements;

const SAMPLE_METRICS: IMetric[] = [
  { type: MetricType.Rounds, value: 3, image: '(3)', origin: 'parser' },
  { type: MetricType.Rep, value: 21, image: '21', origin: 'parser' },
  { type: MetricType.Effort, value: 'Kettlebell Swing', image: 'Kettlebell Swing', origin: 'parser' },
  { type: MetricType.Resistance, value: { amount: 24, unit: 'kg' }, image: '@24kg', origin: 'parser' },
  { type: MetricType.Duration, value: 60_000, image: '1:00', origin: 'runtime' },
];

const SAMPLE_ENTRIES: FragmentSourceEntry[] = PARSED_STATEMENTS.map((stmt, idx) => ({
  source: stmt as unknown as IMetricSource,
  depth: idx === 0 ? 0 : 1,
  isHeader: idx === 0,
  isLinked: idx >= 2,
  label: stmt.metrics.map((m) => m.image ?? '').join(' ').trim() || `Line ${idx + 1}`,
  status: idx === 0 || idx === 1 ? 'completed' : idx === 2 ? 'active' : 'pending',
  duration: idx === 0 ? 540_000 : idx === 1 ? 105_000 : idx === 2 ? 45_000 : undefined,
}));

const ENTRY_DATES = new Set(['2026-10-03', '2026-10-07', '2026-10-12', '2026-10-18', '2026-10-24']);

interface SessionHistoryAndMetricsArgs {
  surface: 'calendar' | 'historyLog' | 'metricSourceList' | 'metricVisualizer';
  size: VisualizerSize;
  compact: boolean;
  showDurations: boolean;
  showParseError: boolean;
}

function SessionHistoryAndMetricsWorkbench({
  surface,
  size,
  compact,
  showDurations,
  showParseError,
}: SessionHistoryAndMetricsArgs) {
  const [monthDate, setMonthDate] = useState(() => new Date(2026, 9, 1));
  const [selectedDates, setSelectedDates] = useState<Set<string>>(() => new Set(['2026-10-24']));
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set([String(SAMPLE_ENTRIES[2]?.source.id ?? '3')]));

  const runtime = useMemo(() => createRuntimeForBlock(SAMPLE_BLOCK), []);
  useEffect(() => () => runtime?.dispose(), [runtime]);

  const handleDateSelect = (date: Date) => {
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    setSelectedDates(new Set([key]));
  };

  const activeSelection = useMemo(() => Array.from(selectedDates).join(', ') || 'none', [selectedDates]);
  const activeId = String(SAMPLE_ENTRIES[2]?.source.id ?? '3');

  if (!runtime) return null;

  return (
    <PanelSizeProvider>
      <ScriptRuntimeProvider runtime={runtime}>
        <WorkbenchStage
          title="Session History & Metric Visualizers"
          description="CalendarWidget, RuntimeHistoryLog, MetricSourceList, and MetricVisualizer (runtime view)."
          maxWidth="xl"
          footer={
            <StateBar
              items={[
                { label: 'Surface', value: surface, tone: 'primary' },
                { label: 'Size', value: size },
                { label: 'Selected Date', value: activeSelection },
              ]}
            />
          }
        >
          {surface === 'calendar' && (
            <div className="max-w-sm">
              <CalendarWidget
                currentDate={monthDate}
                onDateChange={setMonthDate}
                onDateSelect={handleDateSelect}
                entryDates={ENTRY_DATES}
                selectedDates={selectedDates}
                compact={compact}
              />
            </div>
          )}

          {surface === 'historyLog' && (
            <RuntimeHistoryLog
              runtime={runtime as unknown as ScriptRuntime}
              entries={SAMPLE_ENTRIES}
              size={size}
              selectedIds={selectedIds}
              onSelectionChange={(id) => setSelectedIds(id ? new Set([id]) : new Set())}
            />
          )}

          {surface === 'metricSourceList' && (
            <MetricSourceList
              entries={SAMPLE_ENTRIES}
              size={size}
              activeItemId={activeId}
              selectedIds={selectedIds}
              showDurations={showDurations}
              groupLinked
              onSelectionChange={(id) => setSelectedIds(id ? new Set([id]) : new Set())}
            />
          )}

          {surface === 'metricVisualizer' && (
            <MetricVisualizer
              metrics={SAMPLE_METRICS}
              size={size}
              error={
                showParseError
                  ? { message: 'Unexpected token ")" at column 14', line: 3, column: 14 }
                  : null
              }
            />
          )}
        </WorkbenchStage>
      </ScriptRuntimeProvider>
    </PanelSizeProvider>
  );
}

const meta: Meta<SessionHistoryAndMetricsArgs> = {
  title: '3. Organisms/Timer & Cast/Session History & Metrics',
  component: SessionHistoryAndMetricsWorkbench,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    domainState: 'populatedJournal',
  },
  args: {
    surface: 'metricSourceList',
    size: 'normal',
    compact: false,
    showDurations: true,
    showParseError: false,
  },
  argTypes: {
    surface: {
      control: 'select',
      options: ['calendar', 'historyLog', 'metricSourceList', 'metricVisualizer'],
      description: 'History or metric organism to inspect',
    },
    size: {
      control: 'inline-radio',
      options: ['compact', 'normal', 'comfortable'],
      description: 'Metric row and badge density',
    },
    compact: { control: 'boolean', description: 'Compact mode for CalendarWidget' },
    showDurations: { control: 'boolean', description: 'Show per-entry durations in MetricSourceList' },
    showParseError: { control: 'boolean', description: 'Show ParseError state in MetricVisualizer' },
  },
};

export default meta;
type Story = StoryObj<SessionHistoryAndMetricsArgs>;

export const Workbench: Story = {
  render: (args) => <SessionHistoryAndMetricsWorkbench {...args} />,
};

export const Matrix: Story = {
  parameters: { controls: { disable: true } },
  render: () => <SessionHistoryAndMetricsMatrix />,
};

function SessionHistoryAndMetricsMatrix() {
  const runtime = useMemo(() => createRuntimeForBlock(SAMPLE_BLOCK), []);
  useEffect(() => () => runtime?.dispose(), [runtime]);

  if (!runtime) return null;
  const activeId = String(SAMPLE_ENTRIES[2]?.source.id ?? '3');

  return (
    <PanelSizeProvider>
      <ScriptRuntimeProvider runtime={runtime}>
        <VariantMatrix
          title="History & Metric Organisms"
          description="CalendarWidget (full & compact), RuntimeHistoryLog, MetricSourceList, and MetricVisualizer (metrics & error)."
          columns={2}
        >
          <MatrixCell label="CalendarWidget" meta="5 entry dates" align="stretch">
            <CalendarWidget
              currentDate={new Date(2026, 9, 1)}
              onDateChange={() => {}}
              entryDates={ENTRY_DATES}
              selectedDates={new Set(['2026-10-24'])}
            />
          </MatrixCell>
          <MatrixCell label="RuntimeHistoryLog" meta="pre-computed entries" align="stretch">
            <RuntimeHistoryLog
              runtime={runtime as unknown as ScriptRuntime}
              entries={SAMPLE_ENTRIES}
              size="normal"
            />
          </MatrixCell>
          <MatrixCell label="MetricSourceList" meta="groupLinked + durations" align="stretch">
            <MetricSourceList
              entries={SAMPLE_ENTRIES}
              activeItemId={activeId}
              showDurations
              groupLinked
            />
          </MatrixCell>
          <MatrixCell label="MetricVisualizer (Parsed & Error)" meta="views/runtime" align="stretch">
            <MetricVisualizer metrics={SAMPLE_METRICS} size="normal" />
            <MetricVisualizer
              metrics={[]}
              error={{ message: 'Unclosed round group "(" on line 1', line: 1, column: 1 }}
            />
          </MatrixCell>
        </VariantMatrix>
      </ScriptRuntimeProvider>
    </PanelSizeProvider>
  );
}
