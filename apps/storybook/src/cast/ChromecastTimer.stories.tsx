/**
 * Components / Cast / Chromecast Timer & Remote
 *
 * All Chromecast TV timer & modal states driven by `ReceiverTimerPanel`,
 * `useSpatialNavigation`, and the `/impeccable` `ChromecastRemoteControl` silhouette:
 *  - ReadyToStart (`phase: 'ready'`, single focused Start Workout CTA)
 *  - ActiveWorkRunning (work countdown, round chip, telemetry metrics, Next focused)
 *  - ActiveRestCountdown (`polarity: 'rest'`, Rest Countdown badge, secondary timer)
 *  - ActiveFinalFiveSeconds (`polarity: 'final5'`, 00:04 finish urgency)
 *  - ActivePaused (`polarity: 'paused'`, Continue CTA focused, Next disabled)
 *  - SpectatorIdleFade (`controlsIdleHidden`, secondary D-pad legend fades while transport stays visible + remote wake)
 *  - StopConfirmDialog (`stopRequested`, Keep going default focus + Discard / Save partial)
 *  - LiveValueEntryOverlay (`entry != null`, choice/numeric weight prompt)
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { ReceiverTimerPanel } from '@/panels/wallclock-panel-chromecast';
import { ChromecastRemoteControl } from '@/components/organisms/cast/ChromecastRemoteControl';
import { TvMenuButton } from '@/components/organisms/cast/TvSideMenu';
import { useSpatialNavigation, type FocusProps } from '@/hooks/useSpatialNavigation';
import { TEST_IDS } from '@/lib/testIds';
import type { ClockCommand, ClockSnapshot } from '@/clock/clockCommands';
import type { RpcSessionFrame } from '@/services/cast/rpc/RpcMessages';
import { MatrixCell, VariantMatrix } from '../testing/workbench';

const FIXED_NOW_MS = 1_790_236_800_000;

function makeSnapshot(overrides: Partial<ClockSnapshot> = {}): ClockSnapshot {
  return {
    runId: 'story-timer-1',
    phase: 'live',
    status: 'running',
    canNext: true,
    canStop: true,
    stopRequested: false,
    reps: [],
    selectedOccurrenceId: null,
    entry: null,
    error: null,
    saving: false,
    ...overrides,
  };
}

function makeFrame(overrides: Partial<RpcSessionFrame['frame']> = {}): RpcSessionFrame {
  return {
    type: 'rpc-session-frame',
    workoutTitle: 'Helen',
    workoutFormat: '3 Rounds For Time',
    frame: {
      mainLabel: '21 Kettlebell Swings',
      subLabels: ['24 kg · Round 2 of 3'],
      displayMs: 44_000,
      direction: 'down',
      durationMs: 60_000,
      activeSpans: [{ started: FIXED_NOW_MS - 16_000 }],
      basePolarity: 'work',
      required: false,
      sessionElapsedMs: 312_000,
      sessionSpans: [{ started: FIXED_NOW_MS - 312_000 }],
      polarity: 'work',
      isRequiredLockActive: false,
      roundCurrent: 2,
      roundTotal: 3,
      roundLabel: 'Round 2 of 3',
      secondaryTimers: [],
      upNext: '12 Pull-ups',
      repTargets: [],
      isRunning: true,
      isPaused: false,
      isNextDisabled: false,
      skipFlash: false,
      skipFlashKey: 0,
      ...overrides,
    },
    telemetry: {
      summaries: [
        { key: 'reps', label: 'Reps', value: 63, unit: 'reps', metricType: 'rep' },
        { key: 'load', label: 'Load', value: 24, unit: 'kg', metricType: 'resistance' },
        { key: 'dist', label: 'Distance', value: 800, unit: 'm', metricType: 'distance' },
      ],
      splits: [],
    },
  };
}

interface TimerStageProps {
  initialSnapshot: ClockSnapshot;
  initialFrame: RpcSessionFrame;
  initialFocusId: string;
  initialIdleHidden?: boolean;
  showRemote?: boolean;
  onCommand?: (cmd: ClockCommand) => void;
}

const TimerTvStage: React.FC<TimerStageProps> = ({
  initialSnapshot,
  initialFrame,
  initialFocusId,
  initialIdleHidden = false,
  showRemote = true,
  onCommand,
}) => {
  const [snapshot, setSnapshot] = useState<ClockSnapshot>(initialSnapshot);
  const [frame, setFrame] = useState<RpcSessionFrame>(initialFrame);
  const [idleHidden, setIdleHidden] = useState(initialIdleHidden);

  const dispatchCommand = useCallback(
    (cmd: ClockCommand) => {
      setIdleHidden(false);
      onCommand?.(cmd);

      switch (cmd.kind) {
        case 'ready-start':
          setSnapshot((prev) => ({
            ...prev,
            phase: 'live',
            status: 'running',
            stopRequested: false,
          }));
          setFrame((prev) => ({
            ...prev,
            frame: {
              ...prev.frame,
              isRunning: true,
              isPaused: false,
              isNextDisabled: false,
              polarity: 'work',
            },
          }));
          return;
        case 'playback':
          setSnapshot((prev) => {
            const nextPaused = prev.status !== 'paused';
            setFrame((f) => ({
              ...f,
              frame: {
                ...f.frame,
                isRunning: !nextPaused,
                isPaused: nextPaused,
                isNextDisabled: nextPaused || !prev.canNext,
                polarity: nextPaused ? 'paused' : 'work',
              },
            }));
            return { ...prev, status: nextPaused ? 'paused' : 'running' };
          });
          return;
        case 'stop-request':
          setSnapshot((prev) => ({ ...prev, stopRequested: true }));
          return;
        case 'stop-cancel':
        case 'stop-discard':
        case 'stop-confirm':
          setSnapshot((prev) => ({ ...prev, stopRequested: false }));
          return;
        case 'entry-cancel':
        case 'entry-save':
        case 'entry-skip':
        case 'choice-select':
          setSnapshot((prev) => ({ ...prev, entry: null }));
          return;
      }
    },
    [onCommand],
  );

  const computedInitialFocus = snapshot.entry
    ? initialFocusId
    : snapshot.stopRequested
      ? 'board-stop-cancel'
      : snapshot.phase === 'ready'
        ? 'board-ready-start'
        : snapshot.status === 'paused' || !snapshot.canNext
          ? 'btn-pause'
          : 'btn-next';

  const { getFocusProps, reset } = useSpatialNavigation({
    enabled: true,
    initialFocusId: computedInitialFocus,
    entryOpen: snapshot.entry != null,
    onClockAction: useCallback(
      (action) => {
        setIdleHidden(false);
        switch (action.kind) {
          case 'playback':
            dispatchCommand({ kind: 'playback' });
            return;
          case 'cancel':
            if (snapshot.entry) dispatchCommand({ kind: 'entry-cancel' });
            else if (snapshot.stopRequested) dispatchCommand({ kind: 'stop-cancel' });
            else dispatchCommand({ kind: 'stop-request' });
            return;
          case 'primary':
            if (snapshot.stopRequested) dispatchCommand({ kind: 'stop-confirm' });
            else if (snapshot.phase === 'ready') dispatchCommand({ kind: 'ready-start' });
            else dispatchCommand({ kind: 'next' });
            return;
        }
      },
      [dispatchCommand, snapshot.entry, snapshot.phase, snapshot.stopRequested],
    ),
  });

  const prevFocusRef = useRef(computedInitialFocus);
  useEffect(() => {
    if (prevFocusRef.current !== computedInitialFocus) {
      prevFocusRef.current = computedInitialFocus;
      reset(computedInitialFocus);
    }
  }, [computedInitialFocus, reset]);

  return (
    <div
      className="relative flex h-screen w-full flex-col overflow-hidden bg-background text-foreground"
      onPointerDown={() => setIdleHidden(false)}
    >
      <ReceiverTimerPanel
        snapshot={snapshot}
        sessionFrame={frame}
        getSenderNowMs={() => FIXED_NOW_MS}
        controlsIdleHidden={idleHidden}
        sendCommand={dispatchCommand}
        getFocusProps={getFocusProps}
        workoutTitle={frame.workoutTitle}
        menuAction={<TvMenuButton onOpen={() => {}} getFocusProps={getFocusProps} className="tv-focusable inline-flex h-12 min-w-36 cursor-pointer items-center justify-center gap-2 rounded-xl border border-border bg-card px-5 text-base font-semibold text-foreground hover:border-primary/60" />}
      />

      {showRemote && (
        <div className="fixed bottom-6 right-6 z-40">
          <ChromecastRemoteControl
            variant="compact"
            isPlaying={snapshot.status === 'running'}
            onPlayPause={() =>
              dispatchCommand(
                snapshot.phase === 'ready' ? { kind: 'ready-start' } : { kind: 'playback' },
              )
            }
            onStop={() =>
              dispatchCommand(
                snapshot.stopRequested ? { kind: 'stop-cancel' } : { kind: 'stop-request' },
              )
            }
            onBack={() => {
              if (snapshot.entry) dispatchCommand({ kind: 'entry-cancel' });
              else if (snapshot.stopRequested) dispatchCommand({ kind: 'stop-cancel' });
              else dispatchCommand({ kind: 'stop-request' });
            }}
          />
        </div>
      )}
    </div>
  );
};

interface ChromecastTimerStoryArgs {
  phase: 'ready' | 'live';
  polarity: 'work' | 'rest' | 'final5' | 'paused';
  workoutTitle: string;
  mainLabel: string;
  displayMs: number;
  stopRequested: boolean;
  idleHidden: boolean;
  showRemote: boolean;
  onCommand?: (cmd: ClockCommand) => void;
}

const meta: Meta<ChromecastTimerStoryArgs> = {
  title: '3. Organisms/Timer & Cast/Chromecast Timer & Remote',
  tags: ['autodocs'],
  globals: { theme: 'dark' },
  parameters: {
    layout: 'fullscreen',
    viewport: { defaultViewport: 'chromecastTv' },
  },
  args: {
    phase: 'live',
    polarity: 'work',
    workoutTitle: 'Helen',
    mainLabel: '21 Kettlebell Swings',
    displayMs: 44_000,
    stopRequested: false,
    idleHidden: false,
    showRemote: true,
    onCommand: fn(),
  },
  argTypes: {
    phase: {
      control: 'inline-radio',
      options: ['ready', 'live'],
      description: 'Pre-start ready gate vs active live timer',
    },
    polarity: {
      control: 'inline-radio',
      options: ['work', 'rest', 'final5', 'paused'],
      description: 'Active clock polarity and accent treatment',
    },
    workoutTitle: { control: 'text', description: 'Workout title in TV header' },
    mainLabel: { control: 'text', description: 'Primary movement or state label' },
    displayMs: { control: { type: 'number', min: 0, step: 1000 }, description: 'Displayed clock time (ms)' },
    stopRequested: { control: 'boolean', description: 'Show Stop workout confirmation dialog' },
    idleHidden: { control: 'boolean', description: 'Spectator idle fade of secondary D-pad legend (transport controls stay visible)' },
    showRemote: { control: 'boolean', description: 'Show floating ChromecastRemoteControl overlay' },
    onCommand: { table: { disable: true } },
  },
};

export default meta;
type Story = StoryObj<typeof meta>;

export const Workbench: Story = {
  render: (args) => {
    const isReady = args.phase === 'ready';
    const isPaused = args.polarity === 'paused';
    const snapshot = makeSnapshot({
      phase: args.phase,
      status: isReady ? 'idle' : isPaused ? 'paused' : 'running',
      canNext: !isReady && !isPaused,
      stopRequested: args.stopRequested,
    });
    const baseFrame = makeFrame({
      mainLabel: isReady ? 'Ready to Start' : args.mainLabel,
      displayMs: args.displayMs,
      polarity: args.polarity,
      basePolarity: args.polarity === 'rest' ? 'rest' : 'work',
      isRunning: !isReady && !isPaused,
      isPaused,
      isNextDisabled: isReady || isPaused,
      activeSpans: isReady || isPaused ? [] : [{ started: FIXED_NOW_MS - 16_000 }],
    });
    const frame: RpcSessionFrame = { ...baseFrame, workoutTitle: args.workoutTitle };
    const focusId = args.stopRequested
      ? 'board-stop-cancel'
      : isReady
        ? 'board-ready-start'
        : isPaused
          ? 'btn-pause'
          : 'btn-next';

    return (
      <TimerTvStage
        key={`${args.phase}-${args.polarity}-${args.stopRequested}-${args.idleHidden}-${args.workoutTitle}-${args.mainLabel}-${args.displayMs}`}
        initialFocusId={focusId}
        initialIdleHidden={args.idleHidden}
        initialSnapshot={snapshot}
        initialFrame={frame}
        showRemote={args.showRemote}
        onCommand={args.onCommand}
      />
    );
  },
};

export const Matrix: Story = {
  parameters: { layout: 'padded', controls: { disable: true } },
  render: () => {
    const noopFocus = (id: string): FocusProps => ({
      'data-nav-id': id,
      'data-nav-focused': false,
      tabIndex: -1,
      ref: () => {},
      onFocus: () => {},
    });
    const noopCmd = () => {};
    const variants: Array<{
      label: string;
      meta: string;
      snapshot: ClockSnapshot;
      frame: RpcSessionFrame;
    }> = [
      {
        label: 'Work Running',
        meta: 'polarity="work"',
        snapshot: makeSnapshot(),
        frame: makeFrame(),
      },
      {
        label: 'Rest Countdown',
        meta: 'polarity="rest"',
        snapshot: makeSnapshot(),
        frame: makeFrame({
          mainLabel: 'Set 2 · Recover',
          displayMs: 38_000,
          polarity: 'rest',
          basePolarity: 'rest',
          secondaryTimers: [{ id: 'rest', label: 'Rest Timer', displayMs: 38_000, direction: 'down', spans: [] }],
        }),
      },
      {
        label: 'Final 5 Seconds',
        meta: 'polarity="final5"',
        snapshot: makeSnapshot(),
        frame: makeFrame({
          mainLabel: '12 Pull-ups',
          displayMs: 4_000,
          polarity: 'final5',
          roundCurrent: 3,
          roundLabel: 'Round 3 of 3',
        }),
      },
      {
        label: 'Paused',
        meta: 'polarity="paused"',
        snapshot: makeSnapshot({ status: 'paused', canNext: false }),
        frame: makeFrame({
          polarity: 'paused',
          isRunning: false,
          isPaused: true,
          isNextDisabled: true,
          activeSpans: [],
        }),
      },
    ];

    return (
      <VariantMatrix
        title="Chromecast Timer Polarities"
        description="16:9 TV timer presentations across Work, Rest, Final 5s, and Paused states."
        columns={2}
      >
        {variants.map((v) => (
          <MatrixCell key={v.label} label={v.label} meta={v.meta} align="stretch">
            <div className="aspect-video w-full overflow-hidden rounded-lg border border-border bg-background">
              <ReceiverTimerPanel
                snapshot={v.snapshot}
                sessionFrame={v.frame}
                getSenderNowMs={() => FIXED_NOW_MS}
                sendCommand={noopCmd}
                getFocusProps={noopFocus}
                workoutTitle={v.frame.workoutTitle}
              />
            </div>
          </MatrixCell>
        ))}
      </VariantMatrix>
    );
  },
};

export const ReadyToStart: Story = {
  render: (args) => (
    <TimerTvStage
      initialFocusId="board-ready-start"
      initialSnapshot={makeSnapshot({ phase: 'ready', status: 'idle', canNext: false })}
      initialFrame={makeFrame({
        mainLabel: 'Ready to Start',
        subLabels: ['3 Rounds: 400m Run, 21 KB Swings, 12 Pull-ups'],
        displayMs: 0,
        sessionElapsedMs: 0,
        activeSpans: [],
        sessionSpans: [],
        isRunning: false,
        isNextDisabled: true,
        upNext: '400m Run',
      })}
      showRemote={args.showRemote}
      onCommand={args.onCommand}
    />
  ),
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const startBtn = canvas.getByRole('button', { name: 'Start Workout' });
    await expect(startBtn).toBeVisible();
    await waitFor(async () => {
      await expect(startBtn.getAttribute('data-nav-focused')).toBe('true');
    });

    await userEvent.click(startBtn);
    await expect(args.onCommand).toHaveBeenCalledWith({ kind: 'ready-start' });
  },
};

export const ActiveWorkRunning: Story = {
  render: (args) => (
    <TimerTvStage
      initialFocusId="btn-next"
      initialSnapshot={makeSnapshot()}
      initialFrame={makeFrame()}
      showRemote={args.showRemote}
      onCommand={args.onCommand}
    />
  ),
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('21 Kettlebell Swings')).toBeVisible();
    await expect(canvas.getByText('Round 2 of 3')).toBeVisible();

    const nextBtn = canvas.getByTestId(TEST_IDS.TIMER_NEXT_BLOCK);
    await waitFor(async () => {
      await expect(nextBtn.getAttribute('data-nav-focused')).toBe('true');
    });

    await userEvent.click(canvas.getByTestId(TEST_IDS.TIMER_PLAY_PAUSE));
    await expect(args.onCommand).toHaveBeenCalledWith({ kind: 'playback' });
  },
};

export const NextCornerDpadFlow: Story = {
  args: { showRemote: false },
  render: (args) => (
    <TimerTvStage
      initialFocusId="btn-next"
      initialSnapshot={makeSnapshot()}
      initialFrame={makeFrame()}
      showRemote={false}
      onCommand={args.onCommand}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const nextBtn = canvas.getByTestId(TEST_IDS.TIMER_NEXT_BLOCK);

    // Default focus on Next in the bottom-right corner stack.
    await waitFor(async () => {
      await expect(nextBtn.getAttribute('data-nav-focused')).toBe('true');
    });

    // D-pad Up from Next focuses the TV Menu button above the floating group card.
    await userEvent.keyboard('{ArrowUp}');
    await waitFor(async () => {
      await expect(canvas.getByLabelText('TV settings menu').getAttribute('data-nav-focused')).toBe('true');
    });

    // Back down to Next, then D-pad Left reaches Pause/Start and then Stop.
    await userEvent.keyboard('{ArrowDown}');
    await waitFor(async () => {
      await expect(nextBtn.getAttribute('data-nav-focused')).toBe('true');
    });

    await userEvent.keyboard('{ArrowLeft}');
    await waitFor(async () => {
      await expect(canvas.getByTestId(TEST_IDS.TIMER_PLAY_PAUSE).getAttribute('data-nav-focused')).toBe('true');
    });

    await userEvent.keyboard('{ArrowLeft}');
    await waitFor(async () => {
      await expect(canvas.getByTestId(TEST_IDS.TIMER_STOP_SESSION).getAttribute('data-nav-focused')).toBe('true');
    });
  },
};

export const ActiveRestCountdown: Story = {
  render: (args) => (
    <TimerTvStage
      initialFocusId="btn-next"
      initialSnapshot={makeSnapshot({ canNext: true })}
      initialFrame={makeFrame({
        mainLabel: 'Set 2 · Recover',
        subLabels: ['Prepare for 400m Run'],
        displayMs: 38_000,
        durationMs: 54_000,
        polarity: 'rest',
        basePolarity: 'rest',
        secondaryTimers: [{ id: 'rest', label: 'Rest Timer', displayMs: 38_000, direction: 'down', spans: [] }],
        upNext: '400m Run',
      })}
      showRemote={args.showRemote}
      onCommand={args.onCommand}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('Rest Countdown')).toBeVisible();
    await expect(canvas.getByText('Rest Timer')).toBeVisible();
  },
};

export const ActiveFinalFiveSeconds: Story = {
  render: (args) => (
    <TimerTvStage
      initialFocusId="btn-next"
      initialSnapshot={makeSnapshot()}
      initialFrame={makeFrame({
        mainLabel: '12 Pull-ups',
        subLabels: ['Final sprint — Round 3 of 3'],
        displayMs: 4_000,
        durationMs: 20_000,
        activeSpans: [{ started: FIXED_NOW_MS - 16_000 }],
        polarity: 'final5',
        roundCurrent: 3,
        roundLabel: 'Round 3 of 3',
        upNext: 'Finish',
      })}
      showRemote={args.showRemote}
      onCommand={args.onCommand}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('Final 5s')).toBeVisible();
    await expect(canvas.getByText('00:04')).toBeVisible();
  },
};

export const ActivePaused: Story = {
  render: (args) => (
    <TimerTvStage
      initialFocusId="btn-pause"
      initialSnapshot={makeSnapshot({ status: 'paused', canNext: false })}
      initialFrame={makeFrame({
        polarity: 'paused',
        isRunning: false,
        isPaused: true,
        isNextDisabled: true,
        activeSpans: [],
      })}
      showRemote={args.showRemote}
      onCommand={args.onCommand}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('Paused')).toBeVisible();
    const continueBtn = canvas.getByTestId(TEST_IDS.TIMER_PLAY_PAUSE);
    await waitFor(async () => {
      await expect(continueBtn.getAttribute('data-nav-focused')).toBe('true');
    });
    const nextBtn = canvas.getByTestId<HTMLButtonElement>(TEST_IDS.TIMER_NEXT_BLOCK);
    await expect(nextBtn.disabled).toBe(true);
  },
};

export const SpectatorIdleFade: Story = {
  render: (args) => (
    <TimerTvStage
      initialFocusId="btn-next"
      initialIdleHidden={true}
      initialSnapshot={makeSnapshot()}
      initialFrame={makeFrame()}
      showRemote={args.showRemote}
      onCommand={args.onCommand}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const legend = canvas.getByTestId(TEST_IDS.RECEIVER_DPAD_LEGEND);
    const nextBtn = canvas.getByTestId(TEST_IDS.TIMER_NEXT_BLOCK);
    const pauseBtn = canvas.getByTestId(TEST_IDS.TIMER_PLAY_PAUSE);

    // Primary transport controls never fade into invisible D-pad focus targets.
    await expect(legend.className).toContain('opacity-0');
    await expect(nextBtn.closest('.opacity-0')).toBeNull();
    await expect(pauseBtn.closest('.opacity-0')).toBeNull();

    // D-pad input wakes the secondary hint legend again.
    await userEvent.click(canvas.getByRole('button', { name: 'Remote Down' }));
    await waitFor(async () => {
      await expect(legend.className).toContain('opacity-100');
    });
  },
};

export const StopConfirmDialog: Story = {
  render: (args) => (
    <TimerTvStage
      initialFocusId="board-stop-cancel"
      initialSnapshot={makeSnapshot({ stopRequested: true })}
      initialFrame={makeFrame()}
      showRemote={args.showRemote}
      onCommand={args.onCommand}
    />
  ),
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alertdialog', { name: 'Stop workout?' })).toBeVisible();
    const keepGoing = canvas.getByTestId(TEST_IDS.CLOCK_STOP_CONFIRM_CANCEL);
    await waitFor(async () => {
      await expect(keepGoing.getAttribute('data-nav-focused')).toBe('true');
    });

    await userEvent.click(canvas.getByTestId(TEST_IDS.CLOCK_STOP_CONFIRM_ACCEPT));
    await expect(args.onCommand).toHaveBeenCalledWith({ kind: 'stop-confirm' });
  },
};

export const LiveValueEntryOverlay: Story = {
  render: (args) => (
    <TimerTvStage
      initialFocusId="entry-cancel"
      initialSnapshot={makeSnapshot({
        entry: {
          fieldId: 'thrusters-load',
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
        },
      })}
      initialFrame={makeFrame()}
      showRemote={args.showRemote}
      onCommand={args.onCommand}
    />
  ),
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('dialog', { name: 'Enter Thrusters Load' })).toBeVisible();
    await userEvent.click(canvas.getByRole('radio', { name: /65 lb \(Scaled\)/ }));
    await expect(args.onCommand).toHaveBeenCalledWith({
      kind: 'choice-select',
      fieldId: 'thrusters-load',
      index: 1,
    });
  },
};
