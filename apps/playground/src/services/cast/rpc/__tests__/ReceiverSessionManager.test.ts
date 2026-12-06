import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { IRpcTransport, RpcUnsubscribe } from '../IRpcTransport';
import type { RpcMessage, WorkbenchDisplayState } from '../RpcMessages';
import {
  createReceiverSession,
  DEFAULT_SENDER_STALE_TIMEOUT_MS,
  type ReceiverSessionDeps,
} from '../ReceiverSessionManager';

class MockTransport implements IRpcTransport {
  connected = true;
  sent: RpcMessage[] = [];
  disposed = 0;
  private readonly messageHandlers = new Set<(m: RpcMessage) => void>();
  private readonly disconnectedHandlers = new Set<() => void>();
  private readonly connectedHandlers = new Set<() => void>();

  send(message: RpcMessage): void {
    this.sent.push(message);
  }

  onMessage(handler: (m: RpcMessage) => void): RpcUnsubscribe {
    this.messageHandlers.add(handler);
    return () => this.messageHandlers.delete(handler);
  }

  onConnected(handler: () => void): RpcUnsubscribe {
    this.connectedHandlers.add(handler);
    return () => this.connectedHandlers.delete(handler);
  }

  onDisconnected(handler: () => void): RpcUnsubscribe {
    this.disconnectedHandlers.add(handler);
    return () => this.disconnectedHandlers.delete(handler);
  }

  get needsClockSync(): boolean {
    return false;
  }
  async connect(): Promise<void> {}
  dispose(): void {
    this.disposed += 1;
    this.connected = false;
  }

  receive(msg: RpcMessage): void {
    for (const h of [...this.messageHandlers]) h(msg);
  }

  disconnect(): void {
    for (const h of [...this.disconnectedHandlers]) h();
  }
}

function makeDeps(initialNowMs = 10_000): {
  deps: ReceiverSessionDeps;
  playCalls: { name: string; volume: number }[];
  setEnabledCalls: boolean[];
  setNowMs: (ms: number) => void;
} {
  let currentNowMs = initialNowMs;
  const playCalls: { name: string; volume: number }[] = [];
  const setEnabledCalls: boolean[] = [];
  return {
    deps: {
      now: { now: () => new Date(currentNowMs), nowMs: () => currentNowMs },
      playAudio: (name, volume) => {
        playCalls.push({ name, volume });
      },
      setAudioEnabled: (enabled) => {
        setEnabledCalls.push(enabled);
      },
    },
    playCalls,
    setEnabledCalls,
    setNowMs: (ms: number) => {
      currentNowMs = ms;
    },
  };
}

describe('createReceiverSession (stateless frame receiver)', () => {
  let transport: MockTransport;
  let mgr: ReturnType<typeof makeDeps>;

  beforeEach(() => {
    transport = new MockTransport();
    mgr = makeDeps(10_000);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('enables audio by default and routes rpc-audio messages', () => {
    const handle = createReceiverSession(transport, undefined, mgr.deps);
    expect(mgr.setEnabledCalls).toEqual([true]);

    transport.receive({ type: 'rpc-audio', name: 'beep', volume: 0.75 });
    expect(mgr.playCalls).toEqual([{ name: 'beep', volume: 0.75 }]);
    handle.dispose();
  });

  it('skips enabling audio when options.audio = false', () => {
    const handle = createReceiverSession(transport, { audio: false }, mgr.deps);
    expect(mgr.setEnabledCalls).toEqual([]);
    handle.dispose();
  });

  it('answers clock-sync requests and applies clockOffsetMs to getSenderNowMs()', () => {
    const handle = createReceiverSession(transport, { audio: false }, mgr.deps);
    transport.receive({ type: 'rpc-clock-sync-request', timestamp: 9_500 });
    expect(transport.sent).toEqual([
      {
        type: 'rpc-clock-sync-response',
        requestTimestamp: 9_500,
        receiverTimestamp: 10_000,
      },
    ]);

    transport.receive({ type: 'rpc-clock-sync-result', offsetMs: 400, rttMs: 20 });
    expect(handle.getSenderNowMs()).toBe(9_600);
    handle.dispose();
  });

  it('preserves previewData title across active mode transitions and clears sessionFrame on idle', () => {
    const handle = createReceiverSession(transport, { audio: false }, mgr.deps);
    const states: WorkbenchDisplayState[] = [];
    handle.onWorkbenchUpdate((s) => states.push(s));

    transport.receive({
      type: 'rpc-workbench-update',
      mode: 'preview',
      previewData: { title: 'Fran', blocks: [] },
    });
    transport.receive({
      type: 'rpc-workbench-update',
      mode: 'active',
    });

    expect(states[states.length - 1]).toEqual({
      mode: 'active',
      previewData: { title: 'Fran', blocks: [] },
    });
    handle.dispose();
  });

  it('forwards transport disconnect, auto-disposes handle so persistent transport does not leak, and keeps dispose() idempotent', () => {
    const handle = createReceiverSession(
      transport,
      { audio: false, disposeTransportOnDisconnect: false },
      mgr.deps,
    );
    const calls: number[] = [];
    handle.onDisconnected(() => calls.push(1));

    transport.disconnect();
    expect(calls).toEqual([1]);

    // After transport disconnect, handle must already be unsubscribed from persistent transport
    transport.receive({ type: 'rpc-audio', name: 'beep', volume: 0.5 });
    transport.receive({ type: 'rpc-clock-sync-request', timestamp: 1234 });
    expect(mgr.playCalls).toEqual([]);
    expect(transport.sent).toEqual([]);

    expect(() => handle.dispose()).not.toThrow();
  });

  it('tracks rpc-heartbeat timestamps, marks sender stale after 35s, and clears immediately on any incoming message', () => {
    vi.useFakeTimers();
    const handle = createReceiverSession(transport, { audio: false }, mgr.deps);
    const staleTransitions: boolean[] = [];
    handle.onSenderStale((stale) => staleTransitions.push(stale));

    // Initial callback reports fresh (false)
    expect(staleTransitions).toEqual([false]);
    expect(handle.isSenderStale()).toBe(false);
    expect(handle.getLastHeartbeatMs()).toBeNull();

    // Heartbeat updates lastHeartbeatMs and keeps session fresh
    mgr.setNowMs(20_000);
    transport.receive({ type: 'rpc-heartbeat', timestamp: 19_950 });
    expect(handle.getLastHeartbeatMs()).toBe(20_000);
    expect(handle.isSenderStale()).toBe(false);

    // 34.9s without messages is still fresh
    vi.advanceTimersByTime(DEFAULT_SENDER_STALE_TIMEOUT_MS - 100);
    expect(handle.isSenderStale()).toBe(false);

    // Crossing 35s triggers stale transition
    vi.advanceTimersByTime(100);
    expect(handle.isSenderStale()).toBe(true);
    expect(staleTransitions).toEqual([false, true]);

    // Any incoming RPC message (not just heartbeat) clears stale immediately
    mgr.setNowMs(60_000);
    transport.receive({ type: 'rpc-audio', name: 'beep', volume: 0.5 });
    expect(handle.isSenderStale()).toBe(false);
    expect(handle.getLastHeartbeatMs()).toBe(60_000);
    expect(staleTransitions).toEqual([false, true, false]);

    // Timer was re-armed and triggers again after another 35s of silence
    vi.advanceTimersByTime(DEFAULT_SENDER_STALE_TIMEOUT_MS);
    expect(handle.isSenderStale()).toBe(true);
    expect(staleTransitions).toEqual([false, true, false, true]);

    handle.dispose();
  });

  it('notifies onDisconnected on rpc-dispose without disposing a persistent transport when disposeTransportOnDisconnect is false', () => {
    const handle = createReceiverSession(
      transport,
      { audio: false, disposeTransportOnDisconnect: false },
      mgr.deps,
    );
    let disconnects = 0;
    handle.onDisconnected(() => {
      disconnects += 1;
    });

    transport.receive({ type: 'rpc-dispose' });

    expect(disconnects).toBe(1);
    expect(transport.disposed).toBe(0);
    handle.dispose();
  });

  it('normalizes null-stripped rpc-clock-snapshot payloads (entry/error/selectedOccurrenceId/snapshot omitted on Android Cast)', () => {
    const handle = createReceiverSession(transport, { audio: false }, mgr.deps);
    const snapshots: Array<ReturnType<typeof handle.getClockSnapshot>> = [];
    handle.onClockSnapshot((snap) => snapshots.push(snap));

    // Simulate Android Chrome Cast sendMessage stripping null properties
    transport.receive({
      type: 'rpc-clock-snapshot',
      snapshot: {
        runId: 'welcome-run-1',
        phase: 'ready',
        status: 'paused',
        canNext: true,
        canStop: false,
        stopRequested: false,
        reps: [],
        saving: false,
      },
    } as unknown as RpcMessage);

    expect(handle.getClockSnapshot()).toEqual({
      runId: 'welcome-run-1',
      phase: 'ready',
      status: 'paused',
      canNext: true,
      canStop: false,
      stopRequested: false,
      reps: [],
      selectedOccurrenceId: null,
      entry: null,
      saving: false,
      error: null,
    });

    // Simulate Android Chrome stripping snapshot: null -> { type: 'rpc-clock-snapshot' }
    transport.receive({
      type: 'rpc-clock-snapshot',
    } as unknown as RpcMessage);

    expect(handle.getClockSnapshot()).toBeNull();
    expect(snapshots[snapshots.length - 1]).toBeNull();
    handle.dispose();
  });

  it('normalizes null-stripped rpc-session-frame payloads and filters nullish timers/summaries', () => {
    const handle = createReceiverSession(transport, { audio: false }, mgr.deps);

    transport.receive({
      type: 'rpc-session-frame',
      frame: {
        mainLabel: 'Count Down',
        activeSpans: [],
        sessionSpans: [],
        isRunning: true,
        isComplete: false,
        direction: 'down',
        durationMs: 3_000,
        secondaryTimers: [null, { label: 'Rest', spans: [], isRunning: false }],
        repTargets: [null],
      },
      telemetry: {
        summaries: [null, { label: 'Count Down', value: '0:03' }],
        splits: [null],
      },
      displayMode: 'active',
    } as unknown as RpcMessage);

    const msg = handle.getSessionFrame();
    expect(msg).not.toBeNull();
    expect(msg?.frame.upNext).toBeNull();
    expect(msg?.frame.secondaryTimers).toHaveLength(1);
    expect(msg?.frame.secondaryTimers[0]?.label).toBe('Rest');
    expect(msg?.frame.repTargets).toEqual([]);
    expect(msg?.telemetry.summaries).toHaveLength(1);
    expect(msg?.telemetry.summaries[0]?.label).toBe('Count Down');
    expect(msg?.telemetry.splits).toEqual([]);
    handle.dispose();
  });
});
