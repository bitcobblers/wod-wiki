import { useEffect, useMemo, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ScriptRuntime } from '@bitcobblers/wod-wiki-engine';
import {
  ScriptRuntimeProvider,
  useRuntimeExecution,
} from '@bitcobblers/wod-wiki-engine/react';
import type { ScriptBlock } from '@/components/Editor/types';
import { createRuntimeForBlock } from '@/app/editor/runtimeTimerModel';
import { AudioProvider } from '@/contexts/AudioContext';
import { PanelSizeProvider } from '@/panels/panel-system/PanelSizeContext';
import { PlanPanel } from '@/panels/plan-panel';
import { SessionHistory, TimerScreen } from '@/panels/track-panel';
import { VisualStatePanel } from '@/panels/visual-state-panel';
import { TimerDisplay } from '@/panels/wallclock-panel';
import { TimerIndexPanel } from '@/components/organisms/layout/TimerIndexPanel';
import { MatrixCell, StateBar, VariantMatrix, WorkbenchStage } from '../../testing/workbench';

const PANEL_NOTE = [
  '# Helen Benchmark',
  '',
  '```time',
  '(3)',
  '  400m Run',
  '  21 Kettlebell Swings 24kg',
  '  12 Pull-ups',
  '  *1:00 Rest',
  '```',
  '',
].join('\n');

const SAMPLE_BLOCK: ScriptBlock = {
  id: 'runtime-panel-block-1',
  dialect: 'time',
  startLine: 2,
  endLine: 8,
  content: '(3)\n  400m Run\n  21 Kettlebell Swings 24kg\n  12 Pull-ups\n  *1:00 Rest',
  state: 'parsed',
  widgetIds: {},
  version: 1,
  createdAt: 0,
};

interface RuntimePanelsArgs {
  panel: 'planPanel' | 'timerScreen' | 'visualState' | 'timerDisplay' | 'sessionHistory' | 'timerIndex';
  readOnly: boolean;
  compact: boolean;
}

function RuntimePanelsInner({ panel, readOnly, compact }: RuntimePanelsArgs) {
  const [content, setContent] = useState(PANEL_NOTE);
  const [blocks, setBlocks] = useState<ScriptBlock[]>([SAMPLE_BLOCK]);
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [lastAction, setLastAction] = useState('ready');

  const runtime = useMemo(() => createRuntimeForBlock(SAMPLE_BLOCK, PANEL_NOTE), []);

  useEffect(() => {
    return () => {
      runtime?.dispose();
    };
  }, [runtime]);

  const execution = useRuntimeExecution(runtime as unknown as ScriptRuntime | null);

  if (!runtime) return null;

  return (
    <ScriptRuntimeProvider runtime={runtime}>
      <WorkbenchStage
        title="Runtime Panels & Wallclock"
        description="PlanPanel, TimerScreen, VisualStatePanel, TimerDisplay, SessionHistory, and TimerIndexPanel bound to a live ScriptRuntime."
        maxWidth="xl"
        footer={
          <StateBar
            items={[
              { label: 'Panel', value: panel, tone: 'primary' },
              { label: 'Execution', value: execution.status },
              { label: 'Blocks', value: blocks.length },
              { label: 'Action', value: lastAction },
            ]}
          />
        }
      >
        {panel === 'planPanel' && (
          <div className="h-[400px] overflow-hidden rounded-lg border border-border bg-background">
            <PlanPanel
              value={content}
              setContent={setContent}
              setBlocks={setBlocks}
              readOnly={readOnly}
              onStartWorkout={(blk) => setLastAction(`start:${blk.id}`)}
            />
          </div>
        )}

        {panel === 'timerScreen' && (
          <div className="h-[460px] overflow-hidden rounded-lg border border-border bg-background">
            <TimerScreen
              runtime={runtime}
              execution={execution}
              selectedBlock={SAMPLE_BLOCK}
              activeSegmentIds={new Set()}
              activeStatementIds={new Set()}
              hoveredBlockKey={hoveredKey}
              documentItems={blocks}
              activeBlockId={SAMPLE_BLOCK.id}
              onBlockHover={setHoveredKey}
              onBlockClick={(key) => setLastAction(`click:${key}`)}
              onSelectBlock={() => {}}
              onSetActiveBlockId={() => {}}
              onStart={() => {
                execution.start();
                setLastAction('start');
              }}
              onPause={() => {
                execution.pause();
                setLastAction('pause');
              }}
              onStop={() => {
                execution.stop();
                setLastAction('stop');
              }}
              onNext={() => {
                execution.step();
                setLastAction('next');
              }}
              content={content}
            />
          </div>
        )}

        {panel === 'visualState' && (
          <div className="h-[340px] overflow-hidden rounded-lg border border-border bg-background">
            <VisualStatePanel />
          </div>
        )}

        {panel === 'timerDisplay' && (
          <div className="h-[420px] overflow-hidden rounded-lg border border-border bg-background">
            <TimerDisplay
              elapsedMs={execution.elapsedTime}
              hasActiveBlock
              isRunning={execution.status === 'running'}
              isPaused={execution.status === 'paused'}
              compact={compact}
              enableDisplayStack
              onStart={() => execution.start()}
              onPause={() => execution.pause()}
              onStop={() => execution.stop()}
              onNext={() => execution.step()}
            />
          </div>
        )}

        {panel === 'sessionHistory' && (
          <div className="h-[320px] overflow-hidden rounded-lg border border-border bg-background p-3">
            <SessionHistory
              runtime={runtime}
              activeSegmentIds={new Set()}
              activeStatementIds={new Set()}
              hoveredBlockKey={hoveredKey}
              execution={execution}
            />
          </div>
        )}

        {panel === 'timerIndex' && (
          <div className="h-[320px] overflow-hidden rounded-lg border border-border bg-background p-3">
            <TimerIndexPanel
              runtime={runtime as unknown as ScriptRuntime}
              activeSegmentIds={new Set()}
              activeStatementIds={new Set()}
              highlightedBlockKey={hoveredKey}
              workoutStartTime={execution.startTime}
            />
          </div>
        )}
      </WorkbenchStage>
    </ScriptRuntimeProvider>
  );
}

function RuntimePanelsWorkbench(args: RuntimePanelsArgs) {
  return (
    <AudioProvider>
      <PanelSizeProvider>
        <RuntimePanelsInner {...args} />
      </PanelSizeProvider>
    </AudioProvider>
  );
}

const meta: Meta<RuntimePanelsArgs> = {
  title: '3. Organisms/Timer & Cast/Runtime Panels',
  component: RuntimePanelsWorkbench,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    domainState: 'activeSession',
  },
  args: {
    panel: 'timerDisplay',
    readOnly: false,
    compact: false,
  },
  argTypes: {
    panel: {
      control: 'select',
      options: ['planPanel', 'timerScreen', 'visualState', 'timerDisplay', 'sessionHistory', 'timerIndex'],
      description: 'Runtime panel organism to inspect',
    },
    readOnly: { control: 'boolean', description: 'Read-only mode for PlanPanel' },
    compact: { control: 'boolean', description: 'Compact layout for TimerDisplay' },
  },
};

export default meta;
type Story = StoryObj<RuntimePanelsArgs>;

export const Workbench: Story = {
  render: (args) => <RuntimePanelsWorkbench {...args} />,
};

export const Matrix: Story = {
  parameters: { controls: { disable: true } },
  render: () => <RuntimePanelsMatrix />,
};

function RuntimePanelsMatrix() {
  const runtime = useMemo(() => createRuntimeForBlock(SAMPLE_BLOCK, PANEL_NOTE), []);
  useEffect(() => () => runtime?.dispose(), [runtime]);
  const execution = useRuntimeExecution(runtime as unknown as ScriptRuntime | null);

  if (!runtime) return null;

  return (
    <AudioProvider>
      <PanelSizeProvider>
        <ScriptRuntimeProvider runtime={runtime}>
          <VariantMatrix
            title="Runtime Panel Organisms"
            description="PlanPanel, VisualStatePanel, TimerDisplay, and TimerIndexPanel / SessionHistory side by side."
            columns={2}
          >
            <MatrixCell label="PlanPanel" meta="NoteEditor + BlockHistory" align="stretch">
              <div className="h-[300px] overflow-hidden rounded-lg border border-border bg-background">
                <PlanPanel
                  initialContent={PANEL_NOTE}
                  setBlocks={() => {}}
                  setContent={() => {}}
                  onStartWorkout={() => {}}
                />
              </div>
            </MatrixCell>
            <MatrixCell label="VisualStatePanel" meta="RuntimeStackView + Lookahead" align="stretch">
              <div className="h-[300px] overflow-hidden rounded-lg border border-border bg-background">
                <VisualStatePanel />
              </div>
            </MatrixCell>
            <MatrixCell label="TimerDisplay" meta="Detail wallclock" align="stretch">
              <div className="h-[320px] overflow-hidden rounded-lg border border-border bg-background">
                <TimerDisplay
                  elapsedMs={execution.elapsedTime}
                  hasActiveBlock
                  isRunning={false}
                  compact
                  enableDisplayStack
                  onStart={() => {}}
                  onPause={() => {}}
                  onStop={() => {}}
                  onNext={() => {}}
                />
              </div>
            </MatrixCell>
            <MatrixCell label="SessionHistory & TimerIndexPanel" meta="live output stream" align="stretch">
              <div className="h-[320px] overflow-hidden rounded-lg border border-border bg-background p-3">
                <SessionHistory
                  runtime={runtime}
                  activeSegmentIds={new Set()}
                  activeStatementIds={new Set()}
                  hoveredBlockKey={null}
                  execution={execution}
                />
              </div>
            </MatrixCell>
          </VariantMatrix>
        </ScriptRuntimeProvider>
      </PanelSizeProvider>
    </AudioProvider>
  );
}
