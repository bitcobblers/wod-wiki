import { useMemo, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { CalcScope } from '@bitcobblers/wod-wiki-engine';
import { CalcAuthoringPanel } from '@/components/organisms/calc-authoring/CalcAuthoringPanel';
import { CalcDiagnosticsStrip } from '@/components/organisms/calc-authoring/CalcDiagnosticsStrip';
import { CalcLineEditor } from '@/components/organisms/calc-authoring/CalcLineEditor';
import { CalcPreviewPanel } from '@/components/organisms/calc-authoring/CalcPreviewPanel';
import { analyzeCalcLine } from '@/components/organisms/calc-authoring/calcDiagnostics';
import { MatrixCell, StateBar, VariantMatrix, WorkbenchStage } from '../../testing/workbench';

const VALID_SEGMENT_CALC = [
  '# segment calc line',
  'segmentVolume = reps * resistance (library) when has(reps) and has(resistance)',
].join('\n');

const VALID_WORKOUT_CALC = [
  '# workout calc line',
  'totalVolume = sum(reps * resistance)',
].join('\n');

const INVALID_CALC = [
  '# broken calc line',
  'badMetric = unknownSymbol +',
].join('\n');

interface CalcAuthoringArgs {
  surface: 'composedPanel' | 'modularSplit';
  scope: CalcScope;
  source: string;
  readOnly: boolean;
}

function CalcAuthoringWorkbench({ surface, scope, source, readOnly }: CalcAuthoringArgs) {
  const [draft, setDraft] = useState(source);
  const analysis = useMemo(() => analyzeCalcLine(draft, scope), [draft, scope]);

  return (
    <WorkbenchStage
      title="Calc-Line Authoring Suite"
      description="Composed CalcAuthoringPanel and standalone CalcLineEditor, CalcDiagnosticsStrip, and CalcPreviewPanel."
      maxWidth="xl"
      footer={
        <StateBar
          items={[
            { label: 'Mode', value: surface, tone: 'primary' },
            { label: 'Scope', value: scope },
            {
              label: 'Diagnostics',
              value: analysis.diagnostics.length,
              tone: analysis.diagnostics.length > 0 ? 'warning' : 'success',
            },
          ]}
        />
      }
    >
      {surface === 'composedPanel' ? (
        <CalcAuthoringPanel key={scope} defaultScope={scope} />
      ) : (
        <div className="space-y-3">
          <CalcLineEditor
            value={draft}
            onChange={setDraft}
            scope={scope}
            readOnly={readOnly}
          />
          <CalcDiagnosticsStrip analysis={analysis} />
          <CalcPreviewPanel scope={scope} analysis={analysis} />
        </div>
      )}
    </WorkbenchStage>
  );
}

const meta: Meta<CalcAuthoringArgs> = {
  title: '3. Organisms/Editor & Authoring/Calc Authoring',
  component: CalcAuthoringWorkbench,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    domainState: 'populatedJournal',
  },
  args: {
    surface: 'modularSplit',
    scope: 'segment',
    source: VALID_SEGMENT_CALC,
    readOnly: false,
  },
  argTypes: {
    surface: {
      control: 'inline-radio',
      options: ['modularSplit', 'composedPanel'],
      description: 'Inspect modular editor/diagnostics/preview trio or full CalcAuthoringPanel',
    },
    scope: {
      control: 'inline-radio',
      options: ['segment', 'workout', 'store'],
      description: 'Calc evaluation scope',
    },
    source: { control: 'text', description: 'Calc-line DSL source for modular split view' },
    readOnly: { control: 'boolean', description: 'Make CalcLineEditor read-only' },
  },
};

export default meta;
type Story = StoryObj<CalcAuthoringArgs>;

export const Workbench: Story = {
  render: (args) => (
    <CalcAuthoringWorkbench key={`${args.surface}-${args.scope}-${args.source}`} {...args} />
  ),
};

export const Matrix: Story = {
  parameters: { controls: { disable: true } },
  render: () => {
    const validSegment = analyzeCalcLine(VALID_SEGMENT_CALC, 'segment');
    const validWorkout = analyzeCalcLine(VALID_WORKOUT_CALC, 'workout');
    const invalidAnalysis = analyzeCalcLine(INVALID_CALC, 'segment');

    return (
      <VariantMatrix
        title="Calc Authoring States & Scopes"
        description="Segment vs Workout valid formulas, invalid syntax diagnostics, and composed CalcAuthoringPanel."
        columns={2}
      >
        <MatrixCell label="Segment Scope (Valid)" meta="CalcLineEditor + Diagnostics + Preview" align="stretch">
          <CalcLineEditor value={VALID_SEGMENT_CALC} onChange={() => {}} scope="segment" readOnly />
          <CalcDiagnosticsStrip analysis={validSegment} />
          <CalcPreviewPanel scope="segment" analysis={validSegment} />
        </MatrixCell>
        <MatrixCell label="Syntax Error State" meta="CalcDiagnosticsStrip" align="stretch">
          <CalcLineEditor value={INVALID_CALC} onChange={() => {}} scope="segment" readOnly />
          <CalcDiagnosticsStrip analysis={invalidAnalysis} />
          <CalcPreviewPanel scope="segment" analysis={invalidAnalysis} />
        </MatrixCell>
        <MatrixCell label="Workout Scope Preview" meta='scope="workout"' align="stretch">
          <CalcDiagnosticsStrip analysis={validWorkout} />
          <CalcPreviewPanel scope="workout" analysis={validWorkout} />
        </MatrixCell>
        <MatrixCell label="Composed CalcAuthoringPanel" meta="IndexedDB user calcs" align="stretch">
          <CalcAuthoringPanel defaultScope="segment" />
        </MatrixCell>
      </VariantMatrix>
    );
  },
};
