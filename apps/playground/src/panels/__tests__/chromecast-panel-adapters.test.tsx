import React from 'react';
import { afterEach, describe, expect, it, mock } from 'bun:test';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ScriptRuntimeProvider } from '@bitcobblers/wod-wiki-engine/react';
import { TEST_IDS } from '@/lib/testIds';
import type { RpcSessionFrame } from '@/services/cast/rpc/RpcMessages';
import { RuntimeTestBuilder } from '@/testing/harness/RuntimeTestBuilder';
import { ReceiverTimerPanel } from '../wallclock-panel-chromecast';
import { NextDockButton } from '../../components/organisms/workout/NextDockButton';
import { ReceiverStackPanel } from '../track-panel-chromecast';
import type { ClockSnapshot } from '@/clock/clockCommands';

// Slot stand-ins pin each adapter's contract (delegation + command dispatch)
// without mounting the board/panel internals (CollectionFlow/BrowserCommands).
const VisualStateSlot = () => <div data-testid="visual-state-panel" />;
const CommandBoardSlot = ({ snapshot }: { snapshot: { runId: string } }) => (
  <div data-testid="clock-command-board" data-run={snapshot.runId} />
);


function makeFrame(): RpcSessionFrame {
  return {
    type: 'rpc-session-frame',
    workoutTitle: 'Helen',
    frame: {
      mainLabel: '21 Kettlebell Swings',
      subLabels: [],
      displayMs: 44_000,
      direction: 'down',
      activeSpans: [],
      basePolarity: 'work',
      required: false,
      sessionElapsedMs: 60_000,
      sessionSpans: [],
      polarity: 'work',
      isRequiredLockActive: false,
      roundCurrent: 1,
      roundTotal: 3,
      roundLabel: 'Round 1 of 3',
      secondaryTimers: [],
      upNext: '12 Pull-ups',
      repTargets: [],
      isRunning: true,
      isPaused: false,
      isNextDisabled: false,
      skipFlash: false,
      skipFlashKey: 0,
    },
    telemetry: { summaries: [], splits: [] },
  };
}

const liveSnapshot = (overrides: Partial<ClockSnapshot> = {}): ClockSnapshot => ({
  runId: 'run-panel-test',
  phase: 'live',
  status: 'idle',
  canNext: true,
  canStop: true,
  stopRequested: false,
  reps: [],
  selectedOccurrenceId: null,
  entry: null,
  error: null,
  saving: false,
  ...overrides,
});

describe('chromecast panel adapters', () => {
  afterEach(() => {
    cleanup();
  });

  it('ReceiverStackPanel delegates to the shared VisualStatePanel slot', () => {
    render(<ReceiverStackPanel VisualStateSlot={VisualStateSlot} />);

    expect(screen.getByTestId('visual-state-panel')).toBeDefined();
  });

  it('ReceiverTimerPanel renders the General surface and dispatches commands from the snapshot', () => {
    const sendCommand = mock(() => {});
    const harness = new RuntimeTestBuilder().withScript('Helen\n3 Rounds\n400m Run').build();

    render(
      <ScriptRuntimeProvider runtime={harness.runtime}>
        <ReceiverTimerPanel
          snapshot={liveSnapshot()}
          sendCommand={sendCommand}
          workoutTitle="Helen"
          CommandBoardSlot={CommandBoardSlot}
        />
      </ScriptRuntimeProvider>,
    );

    // General (Tier 2) surface chrome: title, session label, control triad,
    // plus the shared command board mounted with the transported snapshot.
    expect(screen.getByText('Helen')).toBeDefined();
    expect(screen.queryByText(/^Session /)).toBeNull();
    expect(screen.getByTestId(TEST_IDS.TIMER_STOP_SESSION)).toBeDefined();
    expect(screen.getByTestId(TEST_IDS.TIMER_PLAY_PAUSE)).toBeDefined();
    expect(screen.getByTestId(TEST_IDS.TIMER_NEXT_BLOCK)).toBeDefined();
    expect(screen.getByTestId('clock-command-board')).toBeDefined();

    fireEvent.click(screen.getByTestId(TEST_IDS.TIMER_STOP_SESSION));
    fireEvent.click(screen.getByTestId(TEST_IDS.TIMER_PLAY_PAUSE));
    fireEvent.click(screen.getByTestId(TEST_IDS.TIMER_NEXT_BLOCK));

    // Idle workout: the pause control shows Play, so its click dispatches
    // playback (resume/start) rather than a dedicated pause.
    const commands = sendCommand.mock.calls.map((call: unknown[]) => call[0]);
    expect(commands).toEqual([
      { kind: 'stop-request' },
      { kind: 'playback' },
      { kind: 'next' },
    ]);

    harness.dispose();
  });

  it('ReceiverTimerPanel disables Next while the authority reports it unavailable', () => {
    const sendCommand = mock(() => {});
    const harness = new RuntimeTestBuilder().withScript('Helen\n3 Rounds\n400m Run').build();

    render(
      <ScriptRuntimeProvider runtime={harness.runtime}>
        <ReceiverTimerPanel
          snapshot={liveSnapshot({ status: 'paused', canNext: false })}
          sendCommand={sendCommand}
          workoutTitle="Paused"
          CommandBoardSlot={CommandBoardSlot}
        />
      </ScriptRuntimeProvider>,
    );

    const next = screen.getByTestId(TEST_IDS.TIMER_NEXT_BLOCK) as HTMLButtonElement;
    expect(next.disabled).toBe(true);
    fireEvent.click(next);
    expect(sendCommand).not.toHaveBeenCalled();

    harness.dispose();
  });

  it('renders one fixed corner Next button with floating group card above it (no floating Next button)', () => {
    const harness = new RuntimeTestBuilder().withScript('Helen\n3 Rounds\n400m Run').build();
    render(
      <ScriptRuntimeProvider runtime={harness.runtime}>
        <ReceiverTimerPanel
          snapshot={liveSnapshot({ status: 'running' })}
          sessionFrame={makeFrame()}
          sendCommand={mock(() => {})}
          workoutTitle="Helen"
          CommandBoardSlot={CommandBoardSlot}
        />
      </ScriptRuntimeProvider>,
    );

    const surface = screen.getByTestId(TEST_IDS.TIMER_SURFACE_GENERAL);
    expect(surface.getAttribute('data-density')).toBe('tv');
    const nextBtns = screen.getAllByTestId(TEST_IDS.TIMER_NEXT_BLOCK);
    expect(nextBtns.length).toBe(1);
    const nextBtn = nextBtns[0];
    expect(surface.contains(nextBtn)).toBe(true);
    expect(nextBtn.className).toContain('w-full');
    expect(nextBtn.parentElement?.className).toContain('w-80');
    expect(nextBtn.parentElement?.className ?? '').not.toContain('absolute');

    expect(screen.getByTestId(TEST_IDS.TIMER_UP_NEXT_CAPTION)).toBeDefined();

    // Standalone NextDockButton button fills its wrapper width.
    cleanup();
    render(<NextDockButton onNext={() => {}} isNextPrimary={false} labels={<span>Run</span>} className="w-80" />);
    expect(screen.getByTestId(TEST_IDS.TIMER_NEXT_BLOCK).className).toContain('w-full');
    harness.dispose();
  });

  it('keeps primary transport controls visible during idle even with entry or stop confirmation active', () => {
    const harness = new RuntimeTestBuilder().withScript('Helen\n3 Rounds\n400m Run').build();
    for (const overrides of [
      {},
      { stopRequested: true },
      { entry: null },
    ]) {
      const view = render(
        <ScriptRuntimeProvider runtime={harness.runtime}>
          <ReceiverTimerPanel
            snapshot={liveSnapshot({ status: 'running', ...overrides })}
            sessionFrame={makeFrame()}
            controlsIdleHidden={true}
            sendCommand={mock(() => {})}
            workoutTitle="Helen"
            CommandBoardSlot={CommandBoardSlot}
          />
        </ScriptRuntimeProvider>,
      );
      for (const testId of [TEST_IDS.TIMER_NEXT_BLOCK, TEST_IDS.TIMER_PLAY_PAUSE, TEST_IDS.TIMER_STOP_SESSION]) {
        const btn = screen.getByTestId(testId);
        expect(btn.closest('.opacity-0')).toBeNull();
      }
      if (!overrides.stopRequested) {
        expect(screen.getByTestId(TEST_IDS.RECEIVER_DPAD_LEGEND).className).toContain('opacity-0');
      } else {
        expect(screen.getByTestId(TEST_IDS.RECEIVER_DPAD_LEGEND).className).toContain('opacity-100');
      }
      view.unmount();
    }
    harness.dispose();
  });

  it('renders TV menuAction above the Next button stack and hides session clock chip by default', () => {
    const harness = new RuntimeTestBuilder().withScript('Helen\n3 Rounds\n400m Run').build();
    render(
      <ScriptRuntimeProvider runtime={harness.runtime}>
        <ReceiverTimerPanel
          snapshot={liveSnapshot({ status: 'running' })}
          sessionFrame={makeFrame()}
          sendCommand={mock(() => {})}
          CommandBoardSlot={CommandBoardSlot}
          workoutTitle="Helen"
          menuAction={<button type="button" data-testid="custom-tv-menu">Menu</button>}
        />
      </ScriptRuntimeProvider>,
    );
    const surface = screen.getByTestId(TEST_IDS.TIMER_SURFACE_GENERAL);
    const nextBtn = screen.getByTestId(TEST_IDS.TIMER_NEXT_BLOCK);
    const menuBtn = screen.getByTestId('custom-tv-menu');
    expect(surface.contains(menuBtn)).toBe(true);
    expect(menuBtn.compareDocumentPosition(nextBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByText(/^Session /)).toBeNull();
    harness.dispose();
  });
});
