/**
 * Timer Screen Gallery — the playground's fullscreen timer screen
 * (`FullscreenTimer` → `RuntimeTimerPanel` → `TimerDisplay`) loaded with
 * predefined workout scripts.
 *
 * Each story overrides the default empty configuration with one script, so
 * the sidebar doubles as an index of clock shapes: plain countdowns, round
 * intervals with forced rest, EMOM laps, for-time count-ups, and AMRAP
 * time-caps. Every story loads in the idle (pre-start) state exactly as the
 * clock appears when the timer screen opens — start any of them with the
 * on-screen play/next controls. One story auto-advances past the start gate
 * to show the running workout clock.
 *
 * Blocks are built the same way the editor hands them to the timer
 * (`ScriptBlock` + runtime parse of the fenced content — see
 * `apps/playground/src/app/editor/runtimeTimerModel.ts`).
 */
import type { Meta, StoryObj } from '@storybook/react-vite';
import { type ComponentType, useEffect } from 'react';
import { FullscreenTimer } from '@/components/organisms/review/FullscreenTimer';
import { RuntimeTimerPanel } from '@/components/organisms/editor/RuntimeTimerPanel';
import type { ScriptBlock } from '@/components/Editor/types';
import { AudioProvider } from '@/contexts/AudioContext';
import { TEST_IDS } from '@/lib/testIds';
import { expect, waitFor } from 'storybook/test';
import { MatrixCell, VariantMatrix } from './testing/workbench';

/** Minimal runnable ScriptBlock — mirrors runtimeTimerModel.test's makeBlock. */
function timerBlock(id: string, content: string): ScriptBlock {
  return {
    id,
    dialect: 'time',
    startLine: 0,
    endLine: 1,
    content,
    state: 'parsed',
    widgetIds: {},
    version: 1,
    createdAt: 0,
  };
}
/**
 * Host stage: renders the fullscreen timer for one script. The dialog is a
 * fixed-viewport takeover, so each story fills the canvas. Close is a no-op —
 * there is no editor underneath to return to.
 *
 * `autoStart` starts the runtime tick loop; `autoAdvance` dismisses the
 * WaitingToStart gate through the real NEXT control. Together they load the
 * story straight into a genuinely running workout clock.
 */
function TimerStage({ id, script, autoAdvance = false, autoStart = false }: { id: string; script: string; autoAdvance?: boolean; autoStart?: boolean }) {
  return (
    <AudioProvider>
      {autoAdvance && <AutoAdvance />}
      <FullscreenTimer block={timerBlock(id, script)} onClose={() => {}} autoStart={autoStart} />
    </AudioProvider>
  );
}

function AutoAdvance() {
  useEffect(() => {
    let attempts = 0;
    const timer = setInterval(() => {
      const next = document.querySelector<HTMLButtonElement>('[data-testid="timer-next-block"]');
      if (next) {
        clearInterval(timer);
        next.click();
      } else if (++attempts > 25) {
        clearInterval(timer);
      }
    }, 200);
    return () => clearInterval(timer);
  }, []);
  return null;
}

/** Sequential duration segments — the plain countdown clock. */
const COUNTDOWN_SCRIPT = ['5:00 Row', '10:00 Bike Erg'].join('\n');

/** Round interval with a forced rest segment — round counter plus rest state. */
const INTERVAL_REST_SCRIPT = ['(5)', '  10 Push-ups', '  *:30 Rest'].join('\n');

/** EMOM protocol with composed laps — minute-window clock with per-minute work. */
const EMOM_SCRIPT = ['(10) :60 EMOM', '  + 2 Burpees', '  + 5 Push Ups', '  + 7 Air Squats'].join('\n');

/** Fixed rounds for time — count-up clock chasing a target. */
const FOR_TIME_SCRIPT = ['3 Rounds', '  10 Pull-ups', '  20 Air Squats'].join('\n');

/** AMRAP time-cap — countdown ceiling with unbounded rounds. */
const AMRAP_SCRIPT = ['AMRAP 20', '  5 Pull-ups', '  10 Push-ups', '  15 Air Squats'].join('\n');

/** Work/rest interval used for the auto-advanced running state. */
const RUNNING_INTERVAL_SCRIPT = ['(5)', '  :40 Work', '  *:20 Rest'].join('\n');

const PRESET_SCRIPTS = {
  countdown: COUNTDOWN_SCRIPT,
  intervals: INTERVAL_REST_SCRIPT,
  emom: EMOM_SCRIPT,
  forTime: FOR_TIME_SCRIPT,
  amrap: AMRAP_SCRIPT,
  running: RUNNING_INTERVAL_SCRIPT,
} as const;

type TimerPresetKey = keyof typeof PRESET_SCRIPTS;

interface FullscreenTimerStoryArgs {
  preset: TimerPresetKey;
  script: string;
  autoStart: boolean;
  autoAdvance: boolean;
}

const meta: Meta<FullscreenTimerStoryArgs> = {
  title: '3. Organisms/Timer & Cast/Fullscreen Timer',
  component: FullscreenTimer as unknown as ComponentType<FullscreenTimerStoryArgs>,
  tags: ['autodocs'],
  parameters: { layout: 'fullscreen', domainState: 'activeSession' },
  args: {
    preset: 'countdown',
    script: COUNTDOWN_SCRIPT,
    autoStart: false,
    autoAdvance: false,
  },
  argTypes: {
    preset: {
      control: 'select',
      options: ['countdown', 'intervals', 'emom', 'forTime', 'amrap', 'running'],
      description: 'Quick-select preset clock script when custom script matches a preset',
    },
    script: { control: 'text', description: 'Whiteboard Script executed by the fullscreen timer' },
    autoStart: { control: 'boolean', description: 'Start runtime loop immediately on mount' },
    autoAdvance: { control: 'boolean', description: 'Auto-advance past the WaitingToStart gate' },
  },
};
export default meta;
type Story = StoryObj<typeof meta>;

export const Workbench: Story = {
  render: (args) => {
    const resolvedScript =
      args.script !== COUNTDOWN_SCRIPT ? args.script : PRESET_SCRIPTS[args.preset];
    return (
      <TimerStage
        key={`${args.preset}-${resolvedScript}-${args.autoStart}-${args.autoAdvance}`}
        id={`gallery-workbench-${args.preset}`}
        script={resolvedScript}
        autoStart={args.autoStart}
        autoAdvance={args.autoAdvance}
      />
    );
  },
};

export const Matrix: Story = {
  parameters: { layout: 'padded', controls: { disable: true } },
  render: () => (
    <AudioProvider>
      <VariantMatrix
        title="Fullscreen Timer Clock Shapes"
        description="Inline comparison of countdown, rest interval, EMOM, and AMRAP scripts rendered by the runtime timer panel."
        columns={2}
      >
        {(
          [
            { id: 'matrix-countdown', label: 'Countdown', meta: '5:00 Row / 10:00 Bike', script: COUNTDOWN_SCRIPT },
            { id: 'matrix-intervals', label: 'Intervals with Rest', meta: '(5) + *:30 Rest', script: INTERVAL_REST_SCRIPT },
            { id: 'matrix-emom', label: 'EMOM Laps', meta: '(10) :60 EMOM', script: EMOM_SCRIPT },
            { id: 'matrix-amrap', label: 'AMRAP Time-Cap', meta: 'AMRAP 20', script: AMRAP_SCRIPT },
          ] as const
        ).map((item) => (
          <MatrixCell key={item.id} label={item.label} meta={item.meta} align="stretch">
            <div className="h-[420px] overflow-hidden rounded-lg border border-border bg-background">
              <RuntimeTimerPanel
                block={timerBlock(item.id, item.script)}
                onClose={() => {}}
                isExpanded
              />
            </div>
          </MatrixCell>
        ))}
      </VariantMatrix>
    </AudioProvider>
  ),
};

/** Plain countdown — two sequential duration segments queued on the stack. */
export const Countdown: Story = {
  args: { preset: 'countdown', script: COUNTDOWN_SCRIPT },
  render: (args) => <TimerStage id="gallery-countdown" script={args.script} autoStart={args.autoStart} autoAdvance={args.autoAdvance} />,
};

/** Rounds with forced rest — shows the round counter and rest-segment styling. */
export const IntervalsWithRest: Story = {
  args: { script: INTERVAL_REST_SCRIPT },
  render: (args) => <TimerStage id="gallery-interval-rest" script={args.script} autoStart={args.autoStart} autoAdvance={args.autoAdvance} />,
};

/** EMOM — every minute on the minute, laps composed inside each window. */
export const Emom: Story = {
  args: { script: EMOM_SCRIPT },
  render: (args) => <TimerStage id="gallery-emom" script={args.script} autoStart={args.autoStart} autoAdvance={args.autoAdvance} />,
};

/** For time — count-up clock with a fixed round target. */
export const ForTime: Story = {
  args: { script: FOR_TIME_SCRIPT },
  render: (args) => <TimerStage id="gallery-for-time" script={args.script} autoStart={args.autoStart} autoAdvance={args.autoAdvance} />,
};

/** AMRAP — capped countdown with open-ended rounds. */
export const Amrap: Story = {
  args: { script: AMRAP_SCRIPT },
  render: (args) => <TimerStage id="gallery-amrap" script={args.script} autoStart={args.autoStart} autoAdvance={args.autoAdvance} />,
};

/** Running clock — starts the runtime and advances past the gate on load. */
export const RunningIntervals: Story = {
  args: { script: RUNNING_INTERVAL_SCRIPT, autoStart: true, autoAdvance: true },
  render: (args) => <TimerStage id="gallery-running" script={args.script} autoStart={args.autoStart} autoAdvance={args.autoAdvance} />,
};

const MULTI_NEXT_SCRIPT = [
  'AMRAP 12',
  '  10 Kettlebell Swings 24kg',
  '  15 Push-ups',
  '  200m Run',
].join('\n');

/**
 * Mobile (`sm`): three equal buttons in one fixed bottom row with the floating
 * next-group card anchored above Next via connector cue and `aria-describedby`.
 */
export const MobileThreeButtonFloatingNext: Story = {
  args: { script: MULTI_NEXT_SCRIPT, autoStart: true, autoAdvance: true },
  parameters: {
    viewport: { defaultViewport: 'mobilePortrait' },
  },
  render: (args) => <TimerStage id="gallery-mobile-floating-next" script={args.script} autoStart autoAdvance />,
  play: async ({ canvasElement }) => {
    await waitFor(async () => {
      const btn = canvasElement.querySelector<HTMLButtonElement>(`[data-testid="${TEST_IDS.TIMER_NEXT_BLOCK}"]`);
      await expect(btn).not.toBeNull();
      await expect(btn!.disabled).toBe(false);
    }, { timeout: 20000 });

    const nextBtn = canvasElement.querySelector<HTMLButtonElement>(`[data-testid="${TEST_IDS.TIMER_NEXT_BLOCK}"]`)!;
    const stopBtn = canvasElement.querySelector<HTMLButtonElement>(`[data-testid="${TEST_IDS.TIMER_STOP_SESSION}"]`)!;
    const pauseBtn = canvasElement.querySelector<HTMLButtonElement>(`[data-testid="${TEST_IDS.TIMER_PLAY_PAUSE}"]`)!;

    const row = stopBtn.parentElement!;
    await expect(row.contains(pauseBtn)).toBe(true);
    await expect(row.contains(nextBtn)).toBe(true);

    const rStop = stopBtn.getBoundingClientRect();
    const rPause = pauseBtn.getBoundingClientRect();
    const rNext = nextBtn.getBoundingClientRect();
    await expect(Math.abs(rStop.top - rNext.top)).toBeLessThan(2);
    await expect(Math.abs(rPause.top - rNext.top)).toBeLessThan(2);
    await expect(Math.abs(rStop.height - rNext.height)).toBeLessThan(2);

    // Floating next-group card sits above Next, linked by aria-describedby.
    const cardId = nextBtn.getAttribute('aria-describedby');
    await expect(cardId).toBeTruthy();
    const card = document.getElementById(cardId!)!;
    await expect(card.getBoundingClientRect().bottom).toBeLessThanOrEqual(rNext.top + 1);
  },
};

/**
 * Desktop (`xl+`) & large-tablet Detail: Next lives in the right session rail at
 * the bottom, aligned on the exact baseline with right-floating Stop / Pause in
 * the clock pane.
 */
export const DetailSessionRailAlignedNext: Story = {
  args: { script: MULTI_NEXT_SCRIPT, autoStart: true, autoAdvance: true },
  parameters: {
    viewport: { defaultViewport: 'desktop' },
  },
  render: (args) => <TimerStage id="gallery-detail-rail-next" script={args.script} autoStart autoAdvance />,
  play: async ({ canvasElement }) => {
    // PanelSizeProvider first renders with default width 800 (isFull=false) before
    // ResizeObserver measures the full container — wait for the settled Detail rail.
    await waitFor(() => {
      const nextBtn = canvasElement.querySelector<HTMLButtonElement>(`[data-testid="${TEST_IDS.TIMER_NEXT_BLOCK}"]`);
      const stopBtn = canvasElement.querySelector<HTMLButtonElement>(`[data-testid="${TEST_IDS.TIMER_STOP_SESSION}"]`);
      if (!nextBtn || !stopBtn || nextBtn.disabled) throw new Error('Next not ready');
      const rn = nextBtn.getBoundingClientRect();
      const rs = stopBtn.getBoundingClientRect();
      const settled =
        rn.left > window.innerWidth * 0.55 &&
        rs.x > window.innerWidth * 0.4 &&
        rs.x + rs.width <= rn.left &&
        Math.abs(rn.bottom - rs.bottom) < 2;
      if (!settled) throw new Error('Detail right-rail baseline not settled');
    }, { timeout: 20000 });

    const nextBtn = canvasElement.querySelector<HTMLButtonElement>(`[data-testid="${TEST_IDS.TIMER_NEXT_BLOCK}"]`)!;
    const cardId = nextBtn.getAttribute('aria-describedby');
    await expect(cardId).toBeTruthy();
    const card = document.getElementById(cardId!)!;
    await expect(card.getBoundingClientRect().bottom).toBeLessThanOrEqual(nextBtn.getBoundingClientRect().top + 1);
  },
};
