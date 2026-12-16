import { useEffect, useMemo, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { ScriptRuntimeProvider } from '@bitcobblers/wod-wiki-engine/react';
import type { ScriptBlock } from '@/components/Editor/types';
import { createRuntimeForBlock } from '@/app/editor/runtimeTimerModel';
import {
  ClockCommandBoard,
  ClockControlModeToggle,
  ClockKeyCheckDialog,
  ClockKeyLegend,
} from '@/clock/ClockCommandBoard';
import { ClockValueEntry } from '@/clock/ClockValueEntry';
import { ClockAnchor } from '@/clock/anchors/ClockAnchor';
import { DigitalClock } from '@/clock/components/DigitalClock';
import type { ClockEntry, ClockKeyMode, ClockSnapshot } from '@/clock/clockCommands';
import { MatrixCell, StateBar, VariantMatrix, WorkbenchStage } from '../../testing/workbench';

const SAMPLE_BLOCK: ScriptBlock = {
  id: 'clock-controls-block',
  dialect: 'time',
  startLine: 0,
  endLine: 3,
  content: '5:00 Row\n10:00 Bike Erg',
  state: 'parsed',
  widgetIds: {},
  version: 1,
  createdAt: 0,
};

const SAMPLE_NUMERIC_ENTRY: ClockEntry = {
  fieldId: 'back-squat-load',
  label: 'Back Squat Load',
  metricType: 'resistance',
  domain: 'decimal',
  intent: 'actual',
  required: false,
  value: null,
  unit: 'kg',
  index: 0,
  total: 2,
};

const SAMPLE_CHOICE_ENTRY: ClockEntry = {
  fieldId: 'thruster-rx',
  label: 'Thrusters Load',
  metricType: 'resistance',
  domain: 'choice',
  intent: 'target',
  required: true,
  value: 95,
  unit: 'lb',
  index: 0,
  total: 1,
  selectedIndex: 0,
  alternatives: [
    { label: '95 lb (Rx)', value: 95 },
    { label: '65 lb (Scaled)', value: 65 },
    { label: '45 lb (Technique)', value: 45 },
  ],
};

function makeClockSnapshot(overrides: Partial<ClockSnapshot> = {}): ClockSnapshot {
  return {
    runId: 'story-clock-1',
    phase: 'live',
    status: 'running',
    canNext: true,
    canStop: true,
    stopRequested: false,
    reps: [
      { occurrenceId: 'occ-1', label: 'Kettlebell Swings', actual: 21, target: 21 },
      { occurrenceId: 'occ-2', label: 'Pull-ups', actual: 8, target: 12 },
    ],
    selectedOccurrenceId: 'occ-2',
    entry: null,
    error: null,
    saving: false,
    ...overrides,
  };
}

interface ClockControlsArgs {
  surface: 'commandBoard' | 'valueEntry' | 'clockAnchor' | 'digitalClock';
  keyMode: ClockKeyMode;
  timerType: 'countdown' | 'countup';
  durationSeconds: number;
  entryDomain: 'decimal' | 'choice';
  keyCheckOpen: boolean;
}

function ClockControlsWorkbench({
  surface,
  keyMode,
  timerType,
  durationSeconds,
  entryDomain,
  keyCheckOpen,
}: ClockControlsArgs) {
  const [mode, setMode] = useState<ClockKeyMode>(keyMode);
  const [showKeyCheck, setShowKeyCheck] = useState(keyCheckOpen);
  const [lastCommand, setLastCommand] = useState('none');
  const [snapshot, setSnapshot] = useState<ClockSnapshot>(() => makeClockSnapshot());
  const [running, setRunning] = useState(false);

  const runtime = useMemo(() => createRuntimeForBlock(SAMPLE_BLOCK), []);
  useEffect(() => () => runtime?.dispose(), [runtime]);

  const activeBlockKey = runtime?.stack.current?.key.toString() ?? 'clock-block-1';

  return (
    <WorkbenchStage
      title="Clock Controls, Entry & Anchors"
      description="ClockCommandBoard, ClockValueEntry, ClockAnchor, and DigitalClock."
      maxWidth="xl"
      toolbar={
        <ClockControlModeToggle
          mode={mode}
          onModeChange={(next) => {
            setMode(next);
            setLastCommand(`mode:${next}`);
          }}
        />
      }
      footer={
        <StateBar
          items={[
            { label: 'Surface', value: surface, tone: 'primary' },
            { label: 'Key Mode', value: mode },
            { label: 'Last Command', value: lastCommand },
          ]}
        />
      }
    >
      <div className="space-y-4">
        <ClockKeyLegend mode={mode} />

        {surface === 'commandBoard' && (
          <ClockCommandBoard
            snapshot={snapshot}
            dispatch={(cmd) => {
              setLastCommand(cmd.kind);
              if (cmd.kind === 'stop-request') {
                setSnapshot((prev) => ({ ...prev, stopRequested: true }));
              } else if (cmd.kind === 'stop-cancel' || cmd.kind === 'stop-confirm' || cmd.kind === 'stop-discard') {
                setSnapshot((prev) => ({ ...prev, stopRequested: false }));
              }
              return true;
            }}
          />
        )}

        {surface === 'valueEntry' && (
          <div className="max-w-md">
            <ClockValueEntry
              key={entryDomain}
              entry={entryDomain === 'choice' ? SAMPLE_CHOICE_ENTRY : SAMPLE_NUMERIC_ENTRY}
              saving={false}
              error={null}
              initialDraft={entryDomain === 'choice' ? '' : '102.5'}
              onSave={(val) => setLastCommand(`save:${val}`)}
              onCancel={() => setLastCommand('cancel')}
              onSkip={() => setLastCommand('skip')}
              onChoice={(idx) => setLastCommand(`choice:${idx}`)}
            />
          </div>
        )}

        {runtime && (surface === 'clockAnchor' || surface === 'digitalClock') && (
          <ScriptRuntimeProvider runtime={runtime}>
            {surface === 'clockAnchor' && (
              <ClockAnchor
                blockKey={activeBlockKey}
                title="AMRAP 20"
                description="As Many Rounds As Possible"
                duration={timerType === 'countdown' ? durationSeconds * 1000 : undefined}
                showProgress
                showControls
                workoutType="AMRAP"
                currentRound={2}
                isRunning={running}
                onPlay={() => {
                  setRunning(true);
                  setLastCommand('play');
                }}
                onPause={() => {
                  setRunning(false);
                  setLastCommand('pause');
                }}
                onReset={() => {
                  setRunning(false);
                  setLastCommand('reset');
                }}
              />
            )}
            {surface === 'digitalClock' && (
              <DigitalClock
                blockKey={activeBlockKey}
                title="Session Timer"
                duration={timerType === 'countdown' ? durationSeconds * 1000 : undefined}
                timerType={timerType}
                currentRound={3}
                metrics={[
                  { label: 'Reps', value: 63 },
                  { label: 'Load', value: 24, unit: 'kg' },
                ]}
                nextCardLabel="Next: 12 Pull-ups"
              />
            )}
          </ScriptRuntimeProvider>
        )}

        <ClockKeyCheckDialog
          open={showKeyCheck}
          onClose={() => setShowKeyCheck(false)}
        />
      </div>
    </WorkbenchStage>
  );
}

const meta: Meta<ClockControlsArgs> = {
  title: '3. Organisms/Timer & Cast/Clock Controls & Entry',
  component: ClockControlsWorkbench,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    domainState: 'activeSession',
  },
  args: {
    surface: 'commandBoard',
    keyMode: 'navigation',
    timerType: 'countdown',
    durationSeconds: 300,
    entryDomain: 'decimal',
    keyCheckOpen: false,
  },
  argTypes: {
    surface: {
      control: 'select',
      options: ['commandBoard', 'valueEntry', 'clockAnchor', 'digitalClock'],
      description: 'Clock organism to inspect on stage',
    },
    keyMode: {
      control: 'inline-radio',
      options: ['navigation', 'keypad'],
      description: 'Keyboard / USB keypad command mode',
    },
    timerType: {
      control: 'inline-radio',
      options: ['countdown', 'countup'],
      description: 'Timer direction for ClockAnchor and DigitalClock',
    },
    durationSeconds: {
      control: { type: 'range', min: 30, max: 1200, step: 30 },
      description: 'Countdown duration in seconds',
    },
    entryDomain: {
      control: 'inline-radio',
      options: ['decimal', 'choice'],
      description: 'ClockValueEntry input domain',
    },
    keyCheckOpen: { control: 'boolean', description: 'Open ClockKeyCheckDialog hardware key probe' },
  },
};

export default meta;
type Story = StoryObj<ClockControlsArgs>;

export const Workbench: Story = {
  render: (args) => <ClockControlsWorkbench key={`${args.keyCheckOpen}-${args.keyMode}`} {...args} />,
};

export const Matrix: Story = {
  parameters: { controls: { disable: true } },
  render: () => <ClockControlsMatrix />,
};

function ClockControlsMatrix() {
  const runtime = useMemo(() => createRuntimeForBlock(SAMPLE_BLOCK), []);
  useEffect(() => () => runtime?.dispose(), [runtime]);
  const activeBlockKey = runtime?.stack.current?.key.toString() ?? 'clock-block-matrix';

  return (
    <VariantMatrix
      title="Clock Control & Entry Organisms"
      description="Command board, numeric & choice value entry, ClockAnchor, and DigitalClock."
      columns={2}
    >
      <MatrixCell label="ClockCommandBoard + Legend" meta="live running" align="stretch">
        <ClockControlModeToggle mode="navigation" />
        <ClockKeyLegend mode="navigation" />
        <ClockCommandBoard snapshot={makeClockSnapshot()} dispatch={() => true} />
      </MatrixCell>
      <MatrixCell label="ClockValueEntry (Choice)" meta='domain="choice"' align="stretch">
        <ClockValueEntry
          entry={SAMPLE_CHOICE_ENTRY}
          saving={false}
          error={null}
          onSave={() => {}}
          onCancel={() => {}}
          onChoice={() => {}}
        />
      </MatrixCell>
      {runtime ? (
        <ScriptRuntimeProvider runtime={runtime}>
          <MatrixCell label="ClockAnchor" meta="countdown + progress" align="stretch">
            <ClockAnchor
              blockKey={activeBlockKey}
              title="Helen Cap"
              description="3 Rounds For Time"
              duration={300_000}
              showProgress
              showControls
              workoutType="FOR_TIME"
              currentRound={2}
            />
          </MatrixCell>
          <MatrixCell label="DigitalClock" meta="metrics + next cue" align="stretch">
            <DigitalClock
              blockKey={activeBlockKey}
              title="Interval Clock"
              duration={300_000}
              timerType="countdown"
              currentRound={2}
              metrics={[{ label: 'Load', value: 24, unit: 'kg' }]}
            />
          </MatrixCell>
        </ScriptRuntimeProvider>
      ) : null}
    </VariantMatrix>
  );
}
