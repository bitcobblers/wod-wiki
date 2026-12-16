import { useEffect, useMemo, useRef, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import {
  createCompiler,
  createParser,
  MetricType,
  RuntimeFactory,
  type IOutputStatement,
  type IScriptRuntime,
} from '@bitcobblers/wod-wiki-engine';
import { ScriptRuntimeProvider } from '@bitcobblers/wod-wiki-engine/react';
import {
  HistorySummaryView,
  LookaheadView,
  RuntimeStackView,
} from '@/components/atoms/VisualStateComponents';
import type { ScriptBlock } from '@/components/Editor/types';
import { MatrixCell, StateBar, VariantMatrix, WorkbenchStage } from '../testing/workbench';

const DEFAULT_WORKOUT = [
  '(3)',
  '  21 Thrusters 95lb',
  '  21 Pull-ups',
  '  *:45 Rest',
].join('\n');

const T0 = 1790000000000;

function makeOutput(
  id: number,
  effort: string,
  reps: number,
  elapsedMs: number,
  stackLevel = 2,
): IOutputStatement {
  const metrics = [
    { type: MetricType.Effort, value: effort, image: effort, origin: 'parser' },
    { type: MetricType.Rep, value: reps, image: String(reps), origin: 'parser' },
    { type: MetricType.Elapsed, value: elapsedMs, image: `${elapsedMs}ms`, origin: 'runtime' },
  ];
  return {
    id,
    outputType: 'segment',
    sourceBlockKey: `seg-${id}`,
    sourceStatementId: id,
    stackLevel,
    timeSpan: { started: T0, ended: T0 + elapsedMs },
    metrics: Object.assign([...metrics], { rawMetrics: metrics }),
    getMetric: (type: MetricType) => metrics.find((m) => m.type === type),
  } as unknown as IOutputStatement;
}

const SAMPLE_OUTPUTS: IOutputStatement[] = [
  makeOutput(1, 'Thrusters', 21, 42_000),
  makeOutput(2, 'Pull-ups', 21, 35_000),
];

function buildScriptBlock(script: string): ScriptBlock {
  const parsed = createParser().read(script);
  return {
    id: 'visual-state-story-block',
    dialect: 'time',
    startLine: 0,
    endLine: script.split('\n').length,
    content: script,
    statements: parsed.statements,
    state: 'idle',
    version: 1,
    createdAt: T0,
    widgetIds: {},
  };
}

interface VisualStateWorkbenchArgs {
  script: string;
  debug: boolean;
  showHistory: boolean;
  showLookahead: boolean;
}

function VisualStateHarness({
  script,
  debug,
  showHistory,
  showLookahead,
}: VisualStateWorkbenchArgs) {
  const block = useMemo(() => buildScriptBlock(script), [script]);
  const factoryRef = useRef<RuntimeFactory | null>(null);
  if (!factoryRef.current) {
    factoryRef.current = new RuntimeFactory(createCompiler());
  }
  const [runtime, setRuntime] = useState<IScriptRuntime | null>(null);

  useEffect(() => {
    const factory = factoryRef.current;
    if (!factory) return;
    const rt = factory.createRuntime(block, { debugMode: debug });
    setRuntime(rt);
    return () => {
      if (rt) factory.disposeRuntime(rt);
    };
  }, [block, debug]);

  return (
    <WorkbenchStage
      title="VisualStateComponents"
      description="Live RuntimeStackView, HistorySummaryView, and LookaheadView bound to an IScriptRuntime."
      maxWidth="lg"
      footer={
        <StateBar
          items={[
            { label: 'stackDepth', value: runtime?.stack.blocks.length ?? 0, tone: 'primary' },
            { label: 'debug', value: String(debug) },
            { label: 'completed', value: SAMPLE_OUTPUTS.length },
          ]}
        />
      }
    >
      {runtime ? (
        <ScriptRuntimeProvider runtime={runtime}>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3" data-testid="visual-state-workbench">
            <div className="space-y-2 md:col-span-2">
              <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                RuntimeStackView
              </div>
              <RuntimeStackView runtime={runtime} outputs={SAMPLE_OUTPUTS} debug={debug} />
            </div>
            <div className="space-y-4">
              {showHistory && (
                <div className="space-y-2 rounded-lg border border-border bg-muted/20 p-3">
                  <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    HistorySummaryView
                  </div>
                  <HistorySummaryView outputs={SAMPLE_OUTPUTS} />
                </div>
              )}
              {showLookahead && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    LookaheadView
                  </div>
                  <LookaheadView runtime={runtime} />
                </div>
              )}
            </div>
          </div>
        </ScriptRuntimeProvider>
      ) : (
        <div className="text-xs text-muted-foreground">Initializing runtime…</div>
      )}
    </WorkbenchStage>
  );
}

const meta: Meta<typeof RuntimeStackView> = {
  title: '1. Atoms/VisualStateComponents',
  component: RuntimeStackView,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
  },
};

export default meta;

export const Workbench: StoryObj<VisualStateWorkbenchArgs> = {
  args: {
    script: DEFAULT_WORKOUT,
    debug: false,
    showHistory: true,
    showLookahead: true,
  },
  argTypes: {
    script: { control: 'text', description: 'Whiteboard Script compiled into a live IScriptRuntime' },
    debug: { control: 'boolean', description: 'Expose blockType badges, keys, and debug inspect triggers' },
    showHistory: { control: 'boolean' },
    showLookahead: { control: 'boolean' },
  },
  render: (args) => <VisualStateHarness {...args} />,
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="VisualStateComponents Specimens"
      description="HistorySummaryView (populated vs empty) and live RuntimeStackView + LookaheadView."
      columns={2}
    >
      <MatrixCell label="HistorySummaryView (Populated)" meta="2 segments · 1:17" align="stretch">
        <HistorySummaryView outputs={SAMPLE_OUTPUTS} />
      </MatrixCell>
      <MatrixCell label="HistorySummaryView (Empty)" meta="0 segments · 0:00" align="stretch">
        <HistorySummaryView outputs={[]} />
      </MatrixCell>
      <MatrixCell label="Live Stack + Lookahead" meta="standard mode" align="stretch" className="md:col-span-2">
        <VisualStateHarness script={DEFAULT_WORKOUT} debug={false} showHistory={false} showLookahead />
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const SummaryAndStackRenderCheck: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => <VisualStateHarness script={DEFAULT_WORKOUT} debug={false} showHistory showLookahead />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByTestId('visual-state-workbench')).toBeVisible();
    await expect(canvas.getByText('Completed')).toBeVisible();
    await expect(canvas.getAllByText('1:17').length).toBeGreaterThanOrEqual(1);
  },
};
