import { useMemo, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { MdTimerRuntime } from '@/hooks/useRuntimeParser';
import type { ICodeStatement, SessionVisualPolarity } from '@bitcobblers/wod-wiki-engine';
import { AudioProvider } from '@/contexts/AudioContext';
import { PanelSizeProvider } from '@/panels/panel-system/PanelSizeContext';
import { GlobalHaltedRunBar } from '@app/components/organisms/GlobalHaltedRunBar';
import { TimerControls as CoreTimerControls, TimerHero } from '@/components/organisms/workout/TimerCore';
import { FitArea, TimerStackView } from '@/components/organisms/workout/TimerStackView';
import { TimerStatusStrip } from '@/components/organisms/workout/TimerStatusStrip';
import { TimerSurface } from '@/components/organisms/workout/TimerSurface';
import { TrackViewShell } from '@/components/organisms/workout/TrackViewShell';
import { StatementList } from '@/components/organisms/workout/StatementList';
import type { TimerSurfaceModel } from '@/components/organisms/workout/useTimerSurfaceModel';
import { MatrixCell, StateBar, VariantMatrix, WorkbenchStage } from '../../testing/workbench';

const parser = new MdTimerRuntime();
const SAMPLE_STATEMENTS = parser.read(
  '(3)\n  400m Run\n  21 Kettlebell Swings 24kg\n  12 Pull-ups\n  *1:00 Rest',
).statements as ICodeStatement[];

function makeSurfaceModel(overrides: Partial<TimerSurfaceModel> = {}): TimerSurfaceModel {
  return {
    mainLabel: '21 Kettlebell Swings',
    subLabels: ['24 kg · Round 2 of 3'],
    displayMs: 44_000,
    sessionElapsedMs: 312_000,
    roundCurrent: 2,
    roundTotal: 3,
    roundLabel: 'Round 2 of 3',
    secondaryTimers: [{ id: 'total', label: 'Session', displayMs: 312_000 }],
    upNext: '12 Pull-ups',
    isRunning: true,
    isPaused: false,
    isNextDisabled: false,
    skipFlash: false,
    skipFlashKey: 0,
    polarity: 'work',
    ...overrides,
  };
}

const NOOP_HANDLERS = {
  onStart: () => {},
  onPause: () => {},
  onStop: () => {},
  onNext: () => {},
};

interface TimerModulesArgs {
  surface: 'timerCore' | 'timerStackView' | 'timerSurface' | 'trackViewShell' | 'statusStrip' | 'statementList';
  polarity: SessionVisualPolarity;
  isCompact: boolean;
  isRunning: boolean;
  isPaused: boolean;
  roundCurrent: number;
  roundTotal: number;
}

function TimerModulesWorkbench({
  surface,
  polarity,
  isCompact,
  isRunning,
  isPaused,
  roundCurrent,
  roundTotal,
}: TimerModulesArgs) {
  const [lastEvent, setLastEvent] = useState('idle');

  const model = useMemo(
    () =>
      makeSurfaceModel({
        polarity,
        isRunning,
        isPaused,
        roundCurrent,
        roundTotal,
        roundLabel: `Round ${roundCurrent} of ${roundTotal}`,
      }),
    [polarity, isRunning, isPaused, roundCurrent, roundTotal],
  );

  const handlers = {
    onStart: () => setLastEvent('start'),
    onPause: () => setLastEvent('pause'),
    onStop: () => setLastEvent('stop'),
    onNext: () => setLastEvent('next'),
  };

  return (
    <AudioProvider>
      <PanelSizeProvider>
        <WorkbenchStage
          title="Workout Timer Modules"
          description="TimerCore (TimerHero + TimerControls), TimerStackView + FitArea, TimerStatusStrip, TimerSurface, TrackViewShell, StatementList, and GlobalHaltedRunBar."
          maxWidth="xl"
          footer={
            <StateBar
              items={[
                { label: 'Module', value: surface, tone: 'primary' },
                { label: 'Polarity', value: polarity },
                { label: 'Last Event', value: lastEvent },
              ]}
            />
          }
        >
          <GlobalHaltedRunBar />

          {surface === 'timerCore' && (
            <div className="@container flex h-[420px] flex-col justify-between rounded-lg border border-border bg-background p-4">
              <TimerHero
                model={model}
                onStart={handlers.onStart}
                onPause={handlers.onPause}
                size={isCompact ? 'mobile' : 'tv'}
                showChips={!isCompact}
              />
              <CoreTimerControls model={model} size={isCompact ? 'mobile' : 'tv'} {...handlers} />
            </div>
          )}

          {surface === 'timerStackView' && (
            <div className="h-[460px] rounded-lg border border-border bg-background">
              <TimerStackView
                elapsedMs={model.displayMs}
                hasActiveBlock
                isRunning={isRunning}
                isPaused={isPaused}
                compact={isCompact}
                polarity={polarity}
                roundLabel={model.roundLabel}
                upNext={model.upNext}
                primaryTimer={{
                  id: 'primary',
                  ownerId: 'primary',
                  timerMemoryId: 'mem-1',
                  label: model.mainLabel,
                  format: 'down',
                  accumulatedMs: model.displayMs,
                  durationMs: 60_000,
                  role: 'primary',
                }}
                {...handlers}
              />
            </div>
          )}

          {surface === 'timerSurface' && (
            <div className="h-[480px] overflow-hidden rounded-lg border border-border bg-background">
              <TimerSurface
                elapsedMs={model.displayMs}
                hasActiveBlock
                isRunning={isRunning}
                isPaused={isPaused}
                workoutTitle="Helen"
                workoutFormat="3 Rounds For Time"
                modelOverride={model}
                showMetricPrompts={false}
                {...handlers}
              />
            </div>
          )}

          {surface === 'trackViewShell' && (
            <div className="h-[360px] overflow-hidden rounded-lg border border-border">
              <TrackViewShell
                isCompact={isCompact}
                leftPanelId="track-visual-panel"
                rightPanelId="track-clock-panel"
                leftPanel={
                  <div className="p-3">
                    <StatementList
                      statements={SAMPLE_STATEMENTS}
                      activeStatementIds={new Set([SAMPLE_STATEMENTS[1]?.id ?? 2])}
                    />
                  </div>
                }
                rightPanel={
                  <div className="flex h-full flex-col justify-between p-4">
                    <TimerStatusStrip
                      sessionElapsedMs={model.sessionElapsedMs}
                      roundCurrent={roundCurrent}
                      roundTotal={roundTotal}
                    />
                    <div className="h-20">
                      <FitArea>
                        <div className="font-mono text-4xl font-bold text-foreground">00:44</div>
                      </FitArea>
                    </div>
                    <CoreTimerControls model={model} size={isCompact ? 'mobile' : 'tv'} {...handlers} />
                  </div>
                }
              />
            </div>
          )}

          {surface === 'statusStrip' && (
            <div className="max-w-md rounded-lg border border-border bg-background">
              <TimerStatusStrip
                sessionElapsedMs={model.sessionElapsedMs}
                roundCurrent={roundCurrent}
                roundTotal={roundTotal}
              />
            </div>
          )}

          {surface === 'statementList' && (
            <StatementList
              statements={SAMPLE_STATEMENTS}
              activeStatementIds={new Set([SAMPLE_STATEMENTS[2]?.id ?? 3])}
            />
          )}
        </WorkbenchStage>
      </PanelSizeProvider>
    </AudioProvider>
  );
}

const meta: Meta<TimerModulesArgs> = {
  title: '3. Organisms/Timer & Cast/Timer Modules',
  component: TimerModulesWorkbench,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    domainState: 'activeSession',
  },
  args: {
    surface: 'timerCore',
    polarity: 'work',
    isCompact: false,
    isRunning: true,
    isPaused: false,
    roundCurrent: 2,
    roundTotal: 3,
  },
  argTypes: {
    surface: {
      control: 'select',
      options: ['timerCore', 'timerStackView', 'timerSurface', 'trackViewShell', 'statusStrip', 'statementList'],
      description: 'Timer module organism to render',
    },
    polarity: {
      control: 'inline-radio',
      options: ['work', 'rest', 'final5', 'paused'],
      description: 'Semantic visual polarity',
    },
    isCompact: { control: 'boolean', description: 'Compact mobile layout mode' },
    isRunning: { control: 'boolean' },
    isPaused: { control: 'boolean' },
    roundCurrent: { control: { type: 'number', min: 1, max: 10 } },
    roundTotal: { control: { type: 'number', min: 1, max: 10 } },
  },
};

export default meta;
type Story = StoryObj<TimerModulesArgs>;

export const Workbench: Story = {
  render: (args) => <TimerModulesWorkbench {...args} />,
};

export const Matrix: Story = {
  parameters: { controls: { disable: true } },
  render: () => {
    const workModel = makeSurfaceModel({ polarity: 'work' });
    const restModel = makeSurfaceModel({ polarity: 'rest', mainLabel: 'Rest', displayMs: 28_000 });
    return (
      <AudioProvider>
        <PanelSizeProvider>
          <VariantMatrix
            title="Workout Timer Module Matrix"
            description="TimerStatusStrip, FitArea, TimerHero + TimerControls, TrackViewShell, TimerStackView, and StatementList."
            columns={2}
          >
            <MatrixCell label="TimerStatusStrip" meta="Round 2 of 5" align="stretch">
              <div className="rounded-lg border border-border bg-background">
                <TimerStatusStrip sessionElapsedMs={412_000} roundCurrent={2} roundTotal={5} />
              </div>
            </MatrixCell>
            <MatrixCell label="StatementList" meta="active line highlighted" align="stretch">
              <StatementList
                statements={SAMPLE_STATEMENTS}
                activeStatementIds={new Set([SAMPLE_STATEMENTS[1]?.id ?? 2])}
              />
            </MatrixCell>
            <MatrixCell label="TimerHero + TimerControls (Work)" meta='polarity="work"' align="stretch">
              <div className="@container flex h-[320px] flex-col justify-between rounded-lg border border-border bg-background p-3">
                <TimerHero model={workModel} onStart={() => {}} onPause={() => {}} size="mobile" showChips />
                <CoreTimerControls model={workModel} size="mobile" {...NOOP_HANDLERS} />
              </div>
            </MatrixCell>
            <MatrixCell label="TimerStackView (Rest)" meta='polarity="rest"' align="stretch">
              <div className="h-[320px] overflow-hidden rounded-lg border border-border bg-background">
                <TimerStackView
                  elapsedMs={restModel.displayMs}
                  hasActiveBlock
                  isRunning
                  compact
                  polarity="rest"
                  roundLabel="Round 2 of 3"
                  upNext="400m Run"
                  {...NOOP_HANDLERS}
                />
              </div>
            </MatrixCell>
          </VariantMatrix>
        </PanelSizeProvider>
      </AudioProvider>
    );
  },
};
