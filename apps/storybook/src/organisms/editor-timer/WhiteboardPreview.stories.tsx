import { useMemo, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { MdTimerRuntime } from '@/hooks/useRuntimeParser';
import type { ICodeStatement, VisualizerSize } from '@bitcobblers/wod-wiki-engine';
import type { ScriptBlock } from '@/components/Editor/types';
import { AudioProvider } from '@/contexts/AudioContext';
import { WhiteboardScriptVisualizer } from '@/components/organisms/WhiteboardScriptVisualizer';
import { WorkoutPreviewPanel } from '@/components/organisms/workbench/WorkoutPreviewPanel';
import { HaltedRunNotice, RuntimeTimerPanel } from '@/components/organisms/editor/RuntimeTimerPanel';
import { MatrixCell, StateBar, VariantMatrix, WorkbenchStage } from '../../testing/workbench';

const SAMPLE_WORKOUT_SCRIPT = [
  '(3)',
  '  400m Run',
  '  21 Kettlebell Swings 24kg',
  '  12 Pull-ups',
  '  *1:00 Rest',
].join('\n');

const SAMPLE_PREVIEW_NOTE = [
  '# Helen',
  '',
  '3 rounds for time — aim for unbroken swings.',
  '',
  '```time',
  SAMPLE_WORKOUT_SCRIPT,
  '```',
  '',
].join('\n');

const parser = new MdTimerRuntime();

function makeScriptBlock(id: string, content: string): ScriptBlock {
  return {
    id,
    dialect: 'time',
    startLine: 0,
    endLine: content.split('\n').length,
    content,
    state: 'parsed',
    widgetIds: {},
    version: 1,
    createdAt: 0,
  };
}

interface WhiteboardPreviewArgs {
  surface: 'visualizer' | 'workoutPreview' | 'runtimeTimerPanel';
  visualizerSize: VisualizerSize;
  showDurations: boolean;
  isExpanded: boolean;
  script: string;
}

function WhiteboardPreviewWorkbench({
  surface,
  visualizerSize,
  showDurations,
  isExpanded,
  script,
}: WhiteboardPreviewArgs) {
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const statements = useMemo<ICodeStatement[]>(() => {
    try {
      return parser.read(script).statements as ICodeStatement[];
    } catch {
      return [];
    }
  }, [script]);

  const block = useMemo(() => makeScriptBlock('wb-preview-block', script), [script]);

  return (
    <AudioProvider>
      <WorkbenchStage
        title="Whiteboard Preview & Runtime Timer"
        description="WhiteboardScriptVisualizer AST list, read-only WorkoutPreviewPanel, and inline RuntimeTimerPanel."
        maxWidth="xl"
        footer={
          <StateBar
            items={[
              { label: 'Surface', value: surface, tone: 'primary' },
              { label: 'Statements', value: statements.length },
              { label: 'Selected ID', value: selectedId ?? 'none' },
            ]}
          />
        }
      >
        <HaltedRunNotice noteId="wb-preview-note" />
        {surface === 'visualizer' && (
          <WhiteboardScriptVisualizer
            statements={statements}
            size={visualizerSize}
            showDurations={showDurations}
            onSelectionChange={setSelectedId}
            maxHeight={360}
          />
        )}
        {surface === 'workoutPreview' && (
          <div className="h-[360px] overflow-hidden rounded-lg border border-border">
            <WorkoutPreviewPanel
              content={SAMPLE_PREVIEW_NOTE}
              onStartWorkout={() => setSelectedId('started-block')}
            />
          </div>
        )}
        {surface === 'runtimeTimerPanel' && (
          <div className="h-[460px] overflow-hidden rounded-lg border border-border bg-background">
            <RuntimeTimerPanel
              key={`${script}-${isExpanded}`}
              block={block}
              onClose={() => {}}
              isExpanded={isExpanded}
            />
          </div>
        )}
      </WorkbenchStage>
    </AudioProvider>
  );
}

const meta: Meta<WhiteboardPreviewArgs> = {
  title: '3. Organisms/Editor & Authoring/Whiteboard Preview & Runtime',
  component: WhiteboardPreviewWorkbench,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    domainState: 'populatedJournal',
  },
  args: {
    surface: 'visualizer',
    visualizerSize: 'normal',
    showDurations: true,
    isExpanded: true,
    script: SAMPLE_WORKOUT_SCRIPT,
  },
  argTypes: {
    surface: {
      control: 'inline-radio',
      options: ['visualizer', 'workoutPreview', 'runtimeTimerPanel'],
      description: 'Preview or runtime organism to inspect',
    },
    visualizerSize: {
      control: 'inline-radio',
      options: ['compact', 'normal', 'comfortable'],
      description: 'WhiteboardScriptVisualizer density',
    },
    showDurations: { control: 'boolean', description: 'Show durations in WhiteboardScriptVisualizer' },
    isExpanded: { control: 'boolean', description: 'Expanded vs compact RuntimeTimerPanel layout' },
    script: { control: 'text', description: 'Whiteboard Script body' },
  },
};

export default meta;
type Story = StoryObj<WhiteboardPreviewArgs>;

export const Workbench: Story = {
  render: (args) => <WhiteboardPreviewWorkbench {...args} />,
};

export const Matrix: Story = {
  parameters: { controls: { disable: true } },
  render: () => {
    const statements = parser.read(SAMPLE_WORKOUT_SCRIPT).statements as ICodeStatement[];
    return (
      <AudioProvider>
        <VariantMatrix
          title="Whiteboard Preview & Runtime Organisms"
          description="AST statement visualizer, read-only workout preview selector, and inline runtime timer."
          columns={2}
        >
          <MatrixCell label="WhiteboardScriptVisualizer (Normal)" meta="5 statements" align="stretch">
            <WhiteboardScriptVisualizer statements={statements} size="normal" showDurations />
          </MatrixCell>
          <MatrixCell label="WhiteboardScriptVisualizer (Compact)" meta='size="compact"' align="stretch">
            <WhiteboardScriptVisualizer statements={statements} size="compact" />
          </MatrixCell>
          <MatrixCell label="WorkoutPreviewPanel" meta="readonly NoteEditor" align="stretch">
            <div className="h-[340px] overflow-hidden rounded-lg border border-border">
              <WorkoutPreviewPanel content={SAMPLE_PREVIEW_NOTE} onStartWorkout={() => {}} />
            </div>
          </MatrixCell>
          <MatrixCell label="RuntimeTimerPanel" meta="inline runtime" align="stretch">
            <div className="h-[340px] overflow-hidden rounded-lg border border-border bg-background">
              <RuntimeTimerPanel
                block={makeScriptBlock('matrix-runtime', SAMPLE_WORKOUT_SCRIPT)}
                onClose={() => {}}
                isExpanded
              />
            </div>
          </MatrixCell>
        </VariantMatrix>
      </AudioProvider>
    );
  },
};
