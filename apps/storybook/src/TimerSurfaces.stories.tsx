/**
 * Components / Timer / Timer Surfaces — Minimal (Phone) & General (Chromecast TV 16:9) tiers.
 *
 * Uses Storybook's real Viewport presets (`mobilePortrait` 375x812 and
 * `chromecastTv` 1920x1080) instead of inner double-framed device bezels so
 * responsive layout and 10-foot legibility can be tested accurately.
 */
import type { Meta, StoryObj } from '@storybook/react-vite';
import { MinimalTimerSurface } from '@/components/organisms/workout/MinimalTimerSurface';
import { GeneralTimerSurface } from '@/components/organisms/workout/GeneralTimerSurface';
import type { TimerSurfaceModel } from '@/components/organisms/workout/useTimerSurfaceModel';
import { MatrixCell, StateBar, VariantMatrix, WorkbenchStage } from './testing/workbench';

type TimerSurfaceStoryArgs = TimerSurfaceModel & {
  surface: 'minimal' | 'general';
  workoutTitle?: string;
  showPrompts?: boolean;
};

const meta: Meta<TimerSurfaceStoryArgs> = {
  title: '3. Organisms/Timer & Cast/Timer Surfaces',
  tags: ['autodocs'],
  parameters: { layout: 'fullscreen', domainState: 'activeSession' },
  args: {
    surface: 'minimal',
    mainLabel: 'Rest',
    displayMs: 38_000,
    sessionElapsedMs: 767_000,
    roundCurrent: 2,
    roundTotal: 3,
    roundLabel: 'Round 2 of 3',
    upNext: 'Run 400 m',
    isRunning: true,
    isPaused: false,
    isNextDisabled: false,
    workoutTitle: 'Helen',
    showPrompts: false,
  },
  argTypes: {
    surface: {
      control: 'inline-radio',
      options: ['minimal', 'general'],
      description: 'Surface tier: Minimal (phone) or General (Chromecast TV 16:9)',
    },
    mainLabel: { control: 'text', description: 'Primary active movement or state label' },
    displayMs: { control: { type: 'number', min: 0, step: 1000 }, description: 'Clock time in ms' },
    roundLabel: { control: 'text', description: 'Round badge caption' },
    upNext: { control: 'text', description: 'Up next movement cue' },
    isRunning: { control: 'boolean' },
    isPaused: { control: 'boolean' },
    showPrompts: { control: 'boolean', description: 'Render live-metric prompt slot' },
    workoutTitle: { control: 'text', description: 'Workout title (General TV surface)' },
  },
};

export default meta;

const restModel: TimerSurfaceModel = {
  mainLabel: 'Rest',
  subLabels: ['Round 2 of 3'],
  displayMs: 38_000,
  sessionElapsedMs: 767_000,
  roundCurrent: 2,
  roundTotal: 3,
  roundLabel: 'Round 2 of 3',
  secondaryTimers: [{ id: 'rest', label: 'Rest', displayMs: 38_000 }],
  upNext: 'Run 400 m',
  isRunning: true,
  isPaused: false,
  isNextDisabled: false,
  skipFlash: false,
  skipFlashKey: 0,
};

const workModel: TimerSurfaceModel = {
  ...restModel,
  mainLabel: 'Kettlebell Swings',
  subLabels: ['21 reps · 16 kg'],
  displayMs: 56_000,
  secondaryTimers: [],
  upNext: 'Pull-ups',
};

const handlers = {
  onStart: () => {},
  onPause: () => {},
  onStop: () => {},
  onNext: () => {},
};

export const Workbench: StoryObj<typeof meta> = {
  parameters: { layout: 'padded' },
  render: (args) => {
    const model: TimerSurfaceModel = { ...restModel, ...args };
    const slot = args.showPrompts ? promptRow : undefined;
    return (
      <WorkbenchStage
        title="Timer Surfaces"
        description="Switch between Minimal (phone) and General (TV 16:9) timer tiers with live Controls."
        maxWidth="xl"
        padding="sm"
        footer={
          <StateBar
            items={[
              { label: 'Tier', value: args.surface, tone: 'primary' },
              { label: 'State', value: args.isPaused ? 'paused' : args.isRunning ? 'running' : 'idle' },
              { label: 'Prompts', value: args.showPrompts ? 'shown' : 'hidden' },
            ]}
          />
        }
      >
        {args.surface === 'general' ? (
          <div className="aspect-video w-full overflow-hidden rounded-lg border border-border bg-background">
            <GeneralTimerSurface
              model={model}
              workoutTitle={args.workoutTitle ?? 'Helen'}
              promptRow={slot}
              {...handlers}
            />
          </div>
        ) : (
          <div className="mx-auto h-[640px] w-[375px] max-w-full overflow-hidden rounded-lg border border-border bg-background">
            <MinimalTimerSurface model={model} promptRow={slot} {...handlers} />
          </div>
        )}
      </WorkbenchStage>
    );
  },
};

export const Matrix: StoryObj<typeof meta> = {
  parameters: { layout: 'padded', controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="Timer Surface Matrix (Minimal & General)"
      description="Work vs Rest states across Minimal Phone and General TV 16:9 surfaces."
      columns={2}
    >
      <MatrixCell label="Minimal — Work" meta="375px · active" align="center">
        <div className="h-[520px] w-[320px] max-w-full overflow-hidden rounded-lg border border-border bg-background">
          <MinimalTimerSurface model={workModel} {...handlers} />
        </div>
      </MatrixCell>
      <MatrixCell label="Minimal — Rest + Prompts" meta="375px · rest" align="center">
        <div className="h-[520px] w-[320px] max-w-full overflow-hidden rounded-lg border border-border bg-background">
          <MinimalTimerSurface model={restModel} promptRow={promptRow} {...handlers} />
        </div>
      </MatrixCell>
      <MatrixCell label="General TV — Work" meta="16:9 · active" align="stretch">
        <div className="aspect-video w-full overflow-hidden rounded-lg border border-border bg-background">
          <GeneralTimerSurface density="tv" model={workModel} workoutTitle="Helen" {...handlers} />
        </div>
      </MatrixCell>
      <MatrixCell label="General TV — Rest + Prompts" meta="16:9 · rest" align="stretch">
        <div className="aspect-video w-full overflow-hidden rounded-lg border border-border bg-background">
          <GeneralTimerSurface density="tv" model={restModel} workoutTitle="Helen" promptRow={promptRow} {...handlers} />
        </div>
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const MinimalRest: StoryObj<typeof meta> = {
  parameters: {
    viewport: { defaultViewport: 'mobilePortrait' },
  },
  args: { ...restModel },
  render: (args) => (
    <div className="h-screen w-full overflow-hidden bg-background">
      <MinimalTimerSurface model={{ ...restModel, ...args }} {...handlers} />
    </div>
  ),
};

export const MinimalWork: StoryObj<typeof meta> = {
  parameters: {
    viewport: { defaultViewport: 'mobilePortrait' },
  },
  args: { ...workModel },
  render: (args) => (
    <div className="h-screen w-full overflow-hidden bg-background">
      <MinimalTimerSurface model={{ ...workModel, ...args }} {...handlers} />
    </div>
  ),
};

export const GeneralTv: StoryObj<typeof meta> = {
  parameters: {
    viewport: { defaultViewport: 'chromecastTv' },
  },
  args: { ...restModel, workoutTitle: 'Helen' },
  render: (args) => (
    <div className="aspect-video w-full overflow-hidden bg-background">
      <GeneralTimerSurface density="tv" model={{ ...restModel, ...args }} workoutTitle={args.workoutTitle ?? 'Helen'} {...handlers} />
    </div>
  ),
};

export const GeneralTvWork: StoryObj<typeof meta> = {
  parameters: {
    viewport: { defaultViewport: 'chromecastTv' },
  },
  args: { ...workModel, workoutTitle: 'Helen' },
  render: (args) => (
    <div className="aspect-video w-full overflow-hidden bg-background">
      <GeneralTimerSurface density="tv" model={{ ...workModel, ...args }} workoutTitle={args.workoutTitle ?? 'Helen'} {...handlers} />
    </div>
  ),
};

/** Fixture for the live-metric prompt slot (MetricTrackerCard in the app). */
const promptRow = (
  <div className="flex gap-2 px-4 py-1.5 text-xs text-muted-foreground" data-testid="prompts-fixture">
    <span className="rounded-full bg-muted px-2.5 py-1 font-mono">Load 2,340 kg</span>
    <span className="rounded-full bg-muted px-2.5 py-1 font-mono">Reps 42</span>
    <span className="rounded-full bg-muted px-2.5 py-1 font-mono">RPE 8</span>
  </div>
);

export const MinimalPrompts: StoryObj<typeof meta> = {
  parameters: {
    viewport: { defaultViewport: 'mobilePortrait' },
  },
  args: { ...restModel },
  render: (args) => (
    <div className="h-screen w-full overflow-hidden bg-background">
      <MinimalTimerSurface model={{ ...restModel, ...args }} promptRow={promptRow} {...handlers} />
    </div>
  ),
};

export const GeneralPrompts: StoryObj<typeof meta> = {
  parameters: {
    viewport: { defaultViewport: 'chromecastTv' },
  },
  args: { ...restModel, workoutTitle: 'Helen' },
  render: (args) => (
    <div className="aspect-video w-full overflow-hidden bg-background">
      <GeneralTimerSurface density="tv" model={{ ...restModel, ...args }} workoutTitle={args.workoutTitle ?? 'Helen'} promptRow={promptRow} {...handlers} />
    </div>
  ),
};


/** Tablet General density: scaled-up phone hierarchy, not shrunken TV cqw chrome. */
export const TabletGeneral: StoryObj<typeof meta> = {
  parameters: {
    viewport: { defaultViewport: 'tablet' },
  },
  args: { ...workModel, workoutTitle: 'Helen' },
  render: (args) => (
    <div className="h-screen w-full overflow-hidden bg-background">
      <GeneralTimerSurface
        density="tablet"
        model={{ ...workModel, ...args }}
        workoutTitle={args.workoutTitle ?? 'Helen'}
        {...handlers}
      />
    </div>
  ),
};
