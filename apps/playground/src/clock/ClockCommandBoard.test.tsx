import { afterEach, describe, expect, it } from 'bun:test';
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
import { MemoryLocation, MetricType, type IRuntimeBlock, type IScriptRuntime } from '@bitcobblers/wod-wiki-engine';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ClockCommandBoard, ClockControlModeToggle } from './ClockCommandBoard';
import { setClockKeyMode } from './clockCommands';
import { useLiveClockAuthority } from './useLiveClockAuthority';
import type { ClockSnapshot } from './clockCommands';

afterEach(() => {
  setClockKeyMode('navigation');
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
