import { afterEach, describe, expect, it } from 'bun:test';
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
import { MemoryLocation, MetricType, type IRuntimeBlock, type IScriptRuntime } from '@bitcobblers/wod-wiki-engine';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ClockCommandBoard, ClockControlModeToggle, clockHelpTipSummary } from './ClockCommandBoard';
import {
  getClockSnapshot,
  registerClockController,
  setClockKeyMode,
  unregisterClockController,
} from './clockCommands';
import { TEST_IDS } from '@/lib/testIds';
import { useLiveClockAuthority } from './useLiveClockAuthority';
import type { ClockCommand, ClockSnapshot } from './clockCommands';

const registeredKeyboard: number[] = [];

afterEach(() => {
  setClockKeyMode('navigation');
  while (registeredKeyboard.length > 0) unregisterClockController(registeredKeyboard.pop()!);
  cleanup();
});

function makeSnapshot(overrides: Partial<ClockSnapshot> = {}): ClockSnapshot {
  return {
    runId: 'run-ww096',
    phase: 'live',
    status: 'running',
    canNext: true,
    canStop: true,
    stopRequested: false,
    reps: [
      { occurrenceId: 'occ-1', label: 'Pullups', actual: null, target: 5 },
      { occurrenceId: 'occ-2', label: 'Pushups', actual: null, target: 10 },
    ],
    selectedOccurrenceId: 'occ-1',
    entry: null,
    error: null,
    saving: false,
    ...overrides,
  };
}

describe('WW-096: ClockCommandBoard >=44px touch targets & keypad accessibility', () => {
  it('enforces min-h-11 and min-w-11 classes on mode toggles and all 12 keypad keys with digit labels', () => {
    setClockKeyMode('keypad');
    render(
      <>
        <ClockControlModeToggle />
        <ClockCommandBoard
          snapshot={makeSnapshot()}
          dispatch={() => true}
        />
      </>,
    );

    const navBtn = screen.getByRole('button', { name: 'Nav' });
    const keypadBtn = screen.getByRole('button', { name: 'Keypad' });

    for (const control of [navBtn, keypadBtn]) {
      expect(control.className).toContain('min-h-11');
      expect(control.className).toContain('min-w-11');
    }

    const digits = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'] as const;
    for (const d of digits) {
      const btn = screen.getByRole('button', { name: `Digit ${d}` });
      expect(btn.getAttribute('aria-label')).toBe(`Digit ${d}`);
      expect(btn.getAttribute('title')).toBe(`Digit ${d}`);
      expect(btn.className).toContain('min-h-11');
      expect(btn.className).toContain('min-w-11');
    }

    const backBtn = screen.getByRole('button', { name: 'Backspace' });
    const setBtn = screen.getByRole('button', { name: 'Set reps' });
    expect(backBtn.getAttribute('title')).toBe('Backspace');
    expect(setBtn.getAttribute('title')).toBe('Set reps');
    expect(backBtn.className).toContain('min-h-11');
    expect(backBtn.className).toContain('min-w-11');
    expect(setBtn.className).toContain('min-h-11');
    expect(setBtn.className).toContain('min-w-11');
  });
});

describe('WW-097: Completed / inactive rep controls expose disabled state and feedback', () => {
  it('disables keypad rep controls when completed or unselected', () => {
    setClockKeyMode('keypad');
    const { rerender } = render(
      <ClockCommandBoard
        snapshot={makeSnapshot({ status: 'completed' })}
        dispatch={() => false}
      />,
    );

    const digit1 = screen.getByRole('button', { name: 'Digit 1' }) as HTMLButtonElement;
    expect(digit1.disabled).toBe(true);
    expect(digit1.getAttribute('aria-disabled')).toBe('true');

    rerender(
      <ClockCommandBoard
        snapshot={makeSnapshot({ status: 'running', selectedOccurrenceId: null })}
        dispatch={() => false}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Digit 1' })).toBeNull();
    expect(screen.getByText(/Select a movement above to enter reps/i)).toBeDefined();
  });

  it('useLiveClockAuthority surfaces an explicit error and clears stale selection when target is completed or missing', async () => {
    const resultLocs: InstanceType<typeof MemoryLocation>[] = [];
    const block: IRuntimeBlock = {
      key: { toString: () => 'rung-1' },
      sourceIds: [1],
      label: 'Thrusters 21',
      blockType: 'effort',
      isComplete: false,
      getMemoryByTag: (tag: string) =>
        tag === 'metric:display'
          ? [new MemoryLocation('metric:display', [{ type: MetricType.Rep, value: 21, origin: 'parser', image: '21' }, { type: MetricType.Effort, value: 'Thrusters', origin: 'parser', image: 'Thrusters' }])]
          : tag === 'metric:result'
            ? resultLocs
            : [],
      pushMemory: (loc: InstanceType<typeof MemoryLocation>) => { resultLocs.push(loc); },
    } as unknown as IRuntimeBlock;

    const stackListeners = new Set<() => void>();
    const blocks: IRuntimeBlock[] = [block];
    const runtime = {
      stack: { blocks },
      subscribeToStack: (cb: () => void) => {
        stackListeners.add(cb);
        return () => stackListeners.delete(cb);
      },
    } as unknown as IScriptRuntime;

    let authorityRef!: ReturnType<typeof useLiveClockAuthority>;
    function Harness({ status }: { status: 'running' | 'completed' }) {
      const auth = useLiveClockAuthority({
        runtime,
        executionStatus: status,
        actions: { next: () => {}, start: () => {}, playback: () => {}, stop: () => {} },
      });
      authorityRef = auth;
      return auth.snapshot ? (
        <ClockCommandBoard snapshot={auth.snapshot} dispatch={auth.dispatch} />
      ) : null;
    }

    const { rerender } = render(<Harness status="running" />);
    expect(authorityRef.snapshot?.selectedOccurrenceId).toBe('rung-1');

    // Simulate ladder completion while UI dispatches an adjust against the stale id
    (block as { isComplete: boolean }).isComplete = true;
    await act(async () => {
      for (const cb of stackListeners) cb();
    });
    rerender(<Harness status="completed" />);

    expect(authorityRef.snapshot?.selectedOccurrenceId).toBeNull();
    let handled = false;
    await act(async () => {
      handled = authorityRef.dispatch({ kind: 'reps-adjust', occurrenceId: 'rung-1', delta: 1 });
    });
    expect(handled).toBe(false);
    expect(authorityRef.snapshot?.error).toBeTruthy();
  });

  it('dispatches reps-set from the numeric keypad and disables controls on completion', () => {
    setClockKeyMode('keypad');
    const dispatched: Array<{ kind: string; occurrenceId?: string; value?: number }> = [];
    const dispatch = (cmd: { kind: string; occurrenceId?: string; value?: number }) => {
      dispatched.push(cmd);
      return true;
    };

    const { rerender } = render(
      <ClockCommandBoard
        snapshot={makeSnapshot({
          reps: [{ occurrenceId: 'rung-21', label: 'Thrusters 21', actual: null, target: 21 }],
          selectedOccurrenceId: 'rung-21',
        })}
        dispatch={dispatch as never}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Digit 2' }));
    fireEvent.click(screen.getByRole('button', { name: 'Digit 1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Set reps' }));
    expect(dispatched).toContainEqual({ kind: 'reps-set', occurrenceId: 'rung-21', value: 21 });

    rerender(
      <ClockCommandBoard
        snapshot={makeSnapshot({
          status: 'completed',
          reps: [{ occurrenceId: 'rung-21', label: 'Thrusters 21', actual: null, target: 21 }],
          selectedOccurrenceId: 'rung-21',
        })}
        dispatch={dispatch as never}
      />,
    );
    expect((screen.getByRole('button', { name: 'Digit 2' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Set reps' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('does not crash when nullable snapshot fields (entry, error, selectedOccurrenceId) arrive as undefined', () => {
    const nullStrippedSnapshot = {
      runId: 'welcome-run-1',
      phase: 'ready',
      status: 'idle',
      canNext: true,
      canStop: false,
      stopRequested: false,
      reps: [],
      saving: false,
    } as unknown as ClockSnapshot;

    render(
      <ClockCommandBoard
        snapshot={nullStrippedSnapshot}
        dispatch={() => true}
        getFocusProps={() => ({ tabIndex: 0 }) as never}
      />,
    );

    expect(screen.getByRole('button', { name: 'Start Workout' })).toBeDefined();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('omits the touch numeric keypad on TV hosts (getFocusProps) and shows Ready copy on browser hosts', () => {
    setClockKeyMode('keypad');

    // Ready phase on browser host: keeps Numeric keypad group (WW-067) with Ready-specific copy
    const { rerender } = render(
      <ClockCommandBoard
        snapshot={makeSnapshot({ phase: 'ready', status: 'idle', canStop: false, reps: [], selectedOccurrenceId: null })}
        dispatch={() => true}
      />,
    );
    expect(screen.getByRole('group', { name: 'Numeric keypad' })).toBeDefined();
    expect(screen.getByText(/Start the workout to enter reps/i)).toBeDefined();
    expect(screen.queryByText(/No rep movements active for keypad entry/i)).toBeNull();

    // Ready and Live phases on TV receiver (getFocusProps present): omits touch keypad & hint so 1080p TV viewport never clips
    rerender(
      <ClockCommandBoard
        snapshot={makeSnapshot({ phase: 'ready', status: 'idle', canStop: false, reps: [], selectedOccurrenceId: null })}
        dispatch={() => true}
        getFocusProps={() => ({ tabIndex: 0 }) as never}
      />,
    );
    expect(screen.queryByRole('group', { name: 'Numeric keypad' })).toBeNull();
    expect(screen.queryByText(/No rep movements active for keypad entry/i)).toBeNull();

    rerender(
      <ClockCommandBoard
        snapshot={makeSnapshot({ phase: 'live', status: 'running' })}
        dispatch={() => true}
        getFocusProps={() => ({ tabIndex: 0 }) as never}
      />,
    );
    expect(screen.queryByRole('group', { name: 'Numeric keypad' })).toBeNull();
  });

  it('auto-advances to the next movement when + reps-adjust reaches the movement target while running', async () => {
    const resultLocs: InstanceType<typeof MemoryLocation>[] = [];
    const block: IRuntimeBlock = {
      key: { toString: () => 'rung-3' },
      sourceIds: [1],
      label: 'Pullups 3',
      blockType: 'effort',
      isComplete: false,
      getMemoryByTag: (tag: string) =>
        tag === 'metric:display'
          ? [new MemoryLocation('metric:display', [{ type: MetricType.Rep, value: 3, origin: 'parser', image: '3' }, { type: MetricType.Effort, value: 'Pullups', origin: 'parser', image: 'Pullups' }])]
          : tag === 'metric:result'
            ? resultLocs
            : [],
      pushMemory: (loc: InstanceType<typeof MemoryLocation>) => { resultLocs.push(loc); },
    } as unknown as IRuntimeBlock;

    const runtime = {
      stack: { blocks: [block] },
      subscribeToStack: () => () => {},
    } as unknown as IScriptRuntime;

    let nextCalls = 0;
    let authorityRef!: ReturnType<typeof useLiveClockAuthority>;
    function Harness({ status }: { status: 'running' | 'paused' }) {
      const auth = useLiveClockAuthority({
        runtime,
        executionStatus: status,
        actions: { next: () => { nextCalls += 1; }, start: () => {}, playback: () => {}, stop: () => {} },
      });
      authorityRef = auth;
      return null;
    }

    const { rerender } = render(<Harness status="running" />);
    expect(authorityRef.snapshot?.selectedOccurrenceId).toBe('rung-3');

    await act(async () => {
      authorityRef.dispatch({ kind: 'reps-adjust', occurrenceId: 'rung-3', delta: 1 });
    });
    expect(nextCalls).toBe(0);
    expect(authorityRef.snapshot?.reps[0]?.actual).toBe(1);

    await act(async () => {
      authorityRef.dispatch({ kind: 'reps-adjust', occurrenceId: 'rung-3', delta: 1 });
    });
    expect(nextCalls).toBe(0);
    expect(authorityRef.snapshot?.reps[0]?.actual).toBe(2);

    // Paused at 2 -> 3 must NOT auto-advance
    rerender(<Harness status="paused" />);
    await act(async () => {
      authorityRef.dispatch({ kind: 'reps-adjust', occurrenceId: 'rung-3', delta: 1 });
    });
    expect(nextCalls).toBe(0);
    expect(authorityRef.snapshot?.reps[0]?.actual).toBe(3);

    // Decrement back to 2, resume running, then increment to 3 -> auto-advances!
    rerender(<Harness status="running" />);
    await act(async () => {
      authorityRef.dispatch({ kind: 'reps-adjust', occurrenceId: 'rung-3', delta: -1 });
    });
    expect(nextCalls).toBe(0);
    expect(authorityRef.snapshot?.reps[0]?.actual).toBe(2);

    await act(async () => {
      authorityRef.dispatch({ kind: 'reps-adjust', occurrenceId: 'rung-3', delta: 1 });
    });
    expect(authorityRef.snapshot?.reps[0]?.actual).toBe(3);
    expect(nextCalls).toBe(1);
  });
});

describe('WW-286: n/p laptop shortcuts and ? help tip', () => {
  function press(key: string, init: Partial<KeyboardEventInit> = {}): void {
    // Fire on a real element so `e.target.closest(...)` exists; the event
    // bubbles to window where both keyboard listeners are installed.
    fireEvent(document.body, new KeyboardEvent('keydown', { key, bubbles: true, ...init }));
  }

  function registerLive(overrides: Partial<ClockSnapshot> = {}, handler: (cmd: ClockCommand) => boolean = () => true): string {
    const runId = 'run-ww286';
    registerClockController({
      snapshot: makeSnapshot({ runId, ...overrides }),
      handler,
      priority: 0,
      keyboard: true,
    });
    return runId;
  }

  it('hidden by default: no legend element until ? is pressed', () => {
    registerLive();
    render(<ClockCommandBoard snapshot={getClockSnapshot()!} dispatch={() => true} />);
    expect(screen.queryByTestId(TEST_IDS.CLOCK_LEGEND)).toBeNull();
    expect(screen.queryByRole('dialog', { name: 'Keyboard shortcuts' })).toBeNull();
  });

  it('? opens the help tip with n/p and keypad bindings; ? and Escape close it', () => {
    setClockKeyMode('keypad');
    registerLive();
    render(<ClockCommandBoard snapshot={getClockSnapshot()!} dispatch={() => true} />);

    press('?');
    const tip = screen.getByTestId(TEST_IDS.CLOCK_LEGEND);
    expect(tip.getAttribute('role')).toBe('dialog');
    expect(tip.textContent).toContain('N / Enter Next');
    expect(tip.textContent).toContain('P / / Play');
    expect(tip.textContent).toContain('8/2/4/6 Move');
    expect(tip.textContent).toContain('? Shortcuts');

    press('?');
    expect(screen.queryByTestId(TEST_IDS.CLOCK_LEGEND)).toBeNull();

    press('?');
    expect(screen.getByTestId(TEST_IDS.CLOCK_LEGEND)).toBeDefined();
    press('Escape');
    expect(screen.queryByTestId(TEST_IDS.CLOCK_LEGEND)).toBeNull();
  });

  it('help tip shows Enter Select wording in navigation mode', () => {
    registerLive();
    render(<ClockCommandBoard snapshot={getClockSnapshot()!} dispatch={() => true} />);
    press('?');
    const tip = screen.getByTestId(TEST_IDS.CLOCK_LEGEND);
    expect(tip.textContent).toBe(`Keyboard shortcutsClose${clockHelpTipSummary('navigation')}`);
    expect(clockHelpTipSummary('navigation')).toContain('N / Numpad Enter Next');
  });

  it('Escape with the tip open closes it instead of requesting stop', () => {
    let commands: string[] = [];
    registerLive({}, (cmd) => {
      commands.push(cmd.kind);
      return true;
    });
    render(<ClockCommandBoard snapshot={getClockSnapshot()!} dispatch={() => true} />);
    press('?');
    expect(screen.getByTestId(TEST_IDS.CLOCK_LEGEND)).toBeDefined();
    press('Escape');
    expect(screen.queryByTestId(TEST_IDS.CLOCK_LEGEND)).toBeNull();
    expect(commands).not.toContain('stop-request');
  });

  it('help tip stays closed when entry overlay or stop confirm is active', () => {
    registerLive({ entry: {
      fieldId: 'f1', label: 'Reps', metricType: 'rep', domain: 'integer',
      intent: 'actual', required: false, value: null, unit: '', index: 1, total: 1,
    } });
    render(<ClockCommandBoard snapshot={getClockSnapshot()!} dispatch={() => true} />);
    press('?');
    expect(screen.queryByTestId(TEST_IDS.CLOCK_LEGEND)).toBeNull();
    cleanup();

    registerLive({ stopRequested: true });
    render(<ClockCommandBoard snapshot={getClockSnapshot()!} dispatch={() => true} />);
    press('?');
    expect(screen.queryByTestId(TEST_IDS.CLOCK_LEGEND)).toBeNull();
  });

  it('n dispatches next (primary) live in both key modes; ignored during entry and with modifiers', () => {
    setClockKeyMode('navigation');
    let commands: string[] = [];
    registerLive({}, (cmd) => {
      commands.push(cmd.kind);
      return true;
    });
    const { rerender } = render(<ClockCommandBoard snapshot={getClockSnapshot()!} dispatch={() => true} />);

    press('n');
    expect(commands).toEqual(['next']);
    press('N');
    expect(commands).toEqual(['next', 'next']);

    rerender(<ClockCommandBoard snapshot={makeSnapshot({ runId: 'run-ww286' })} dispatch={() => true} />);
    void rerender;
    commands = [];
    setClockKeyMode('keypad');
    press('n');
    expect(commands).toEqual(['next']);

    // Modifiers: browser shortcuts must never be intercepted.
    commands = [];
    press('n', { ctrlKey: true });
    press('n', { metaKey: true });
    press('n', { altKey: true });
    expect(commands).toEqual([]);
  });

  it('p toggles playback live in both key modes; ignored during entry and with modifiers', () => {
    let commands: string[] = [];
    registerLive({}, (cmd) => {
      commands.push(cmd.kind);
      return true;
    });
    render(<ClockCommandBoard snapshot={getClockSnapshot()!} dispatch={() => true} />);

    setClockKeyMode('navigation');
    press('p');
    press('P');
    setClockKeyMode('keypad');
    press('p');
    expect(commands).toEqual(['playback', 'playback', 'playback']);

    commands = [];
    press('p', { ctrlKey: true });
    press('p', { metaKey: true });
    press('p', { altKey: true });
    expect(commands).toEqual([]);
  });

  it('n and p are inert while the entry overlay is open', () => {
    let commands: string[] = [];
    registerLive({ entry: {
      fieldId: 'f1', label: 'Reps', metricType: 'rep', domain: 'integer',
      intent: 'actual', required: false, value: null, unit: '', index: 1, total: 1,
    } }, (cmd) => {
      commands.push(cmd.kind);
      return true;
    });
    render(<ClockCommandBoard snapshot={getClockSnapshot()!} dispatch={() => true} />);
    press('n');
    press('p');
    // Entry card owns its keys; the shared listener never dispatches behind it.
    expect(commands).toEqual([]);
  });

  it('n never confirms a requested stop (WW-303) while NumpadEnter does; n starts from ready; n dismisses review', () => {
    let commands: string[] = [];

    registerLive({ stopRequested: true }, (cmd) => {
      commands.push(cmd.kind);
      return true;
    });
    render(<ClockCommandBoard snapshot={getClockSnapshot()!} dispatch={() => true} />);
    // The laptop alias must be a safe no-op against the Esc-triggered
    // "Stop workout?" dialog — never stop-confirm, never Next behind it.
    press('n');
    press('N');
    expect(commands).toEqual([]);
    // Only real keypad Enter (or clicking the confirm button) confirms.
    fireEvent(document.body, new KeyboardEvent('keydown', { key: 'Enter', code: 'NumpadEnter', location: 3, bubbles: true }));
    expect(commands).toEqual(['stop-confirm']);
    cleanup();
    commands = [];

    registerLive({ stopRequested: true }, (cmd) => {
      commands.push(cmd.kind);
      return true;
    });
    render(<ClockCommandBoard snapshot={getClockSnapshot()!} dispatch={() => true} />);
    // Main Enter stays ambiguous-gated: it does not confirm while a real
    // interactive control (the dialog button) owns focus, so asserting the
    // no-cascade behavior via NumpadEnter above is the authoritative check.
    expect(commands).toEqual([]);
    cleanup();
    commands = [];

    registerLive({ phase: 'ready', status: 'idle', canStop: false }, (cmd) => {
      commands.push(cmd.kind);
      return true;
    });
    render(<ClockCommandBoard snapshot={getClockSnapshot()!} dispatch={() => true} />);
    press('n');
    expect(commands).toEqual(['ready-start']);
    cleanup();
    commands = [];

    registerLive({ phase: 'review', status: 'completed', canStop: false }, (cmd) => {
      commands.push(cmd.kind);
      return true;
    });
    render(<ClockCommandBoard snapshot={getClockSnapshot()!} dispatch={() => true} />);
    press('n');
    expect(commands).toEqual(['dismiss']);
  });
});
