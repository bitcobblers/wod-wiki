import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { CastButtonRpc } from '../CastButtonRpc';
import type { CastSessionHandle, ICastBackendState, IRpcTransport } from '@/hooks/useCastSignaling';

const toastMock = vi.fn();
let mockBackendState: string = 'unavailable';
let stateListener: ((state: ICastBackendState) => void) | null = null;
const startSessionMock = vi.fn();
const resumeSessionMock = vi.fn();
const endSessionMock = vi.fn();

const sendDisposeSignalMock = vi.fn();
const requestResyncMock = vi.fn();
const disposeMock = vi.fn();
const connectMock = vi.fn();
let mockActiveHandle: CastSessionHandle | null = null;
let mockIsConnected = false;

vi.mock('@/hooks/use-toast', () => ({
  toast: (...args: unknown[]) => toastMock(...args),
}));

vi.mock('@/hooks/useCastSignaling', () => ({
  sharedCastSessionManager: {
    get isConnected() {
      return mockIsConnected;
    },
    getActiveHandle: () => mockActiveHandle,
    disconnect: vi.fn(),
    connect: (...args: unknown[]) => connectMock(...args),
    dispose: (...args: unknown[]) => disposeMock(...args),
    sendDisposeSignal: (...args: unknown[]) => sendDisposeSignalMock(...args),
    requestResync: (...args: unknown[]) => requestResyncMock(...args),
    onResyncRequested: () => () => {},
  },
  getCastBackend: () => ({
    get state() {
      return mockBackendState as ICastBackendState;
    },
    onStateChanged: (handler: (state: ICastBackendState) => void) => {
      stateListener = handler;
      return () => {
        if (stateListener === handler) stateListener = null;
      };
    },
    startSession: startSessionMock,
    resumeSession: resumeSessionMock,
    endSession: endSessionMock,
  }),
  setActiveCastTransport: vi.fn(),
  clockCommandForLegacyEvent: () => null,
  parseClockCommandPayload: () => null,
}));

function makeFakeHandle(connected = true) {
  const sent: unknown[] = [];
  const transport: IRpcTransport = {
    connected,
    needsClockSync: true,
    connect: vi.fn().mockResolvedValue(undefined),
    send: vi.fn((msg: unknown) => sent.push(msg)),
    onMessage: () => () => {},
    onConnected: () => () => {},
    onDisconnected: () => () => {},
    dispose: vi.fn(),
  };
  const pushInitialWorkbench = vi.fn();
  const eventListeners = new Set<(event: { name: string; timestamp: Date; data?: unknown }) => void>();
  const handle: CastSessionHandle = {
    transport,
    eventProvider: {
      dispatch: vi.fn(),
      onEvent: (fn: (event: { name: string; timestamp: Date; data?: unknown }) => void) => {
        eventListeners.add(fn);
        return () => {
          eventListeners.delete(fn);
        };
      },
      dispose: vi.fn(),
    },
    subscription: {
      id: 'chromecast',
      onStackSnapshot: vi.fn(),
      onOutput: vi.fn(),
      sendAnalyticsSummary: vi.fn(),
      dispose: vi.fn(),
    },
    pushInitialWorkbench,
    requestResync: requestResyncMock,
    onResyncRequested: () => () => {},
    dispose: disposeMock,
  };
  return {
    handle,
    transport,
    sent,
    pushInitialWorkbench,
    emitEvent: (name: string, data?: unknown) => {
      for (const fn of eventListeners) fn({ name, timestamp: new Date(), data });
    },
  };
}

function setVisibilityState(value: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    value,
  });
}

afterEach(() => {
  cleanup();
  toastMock.mockClear();
  startSessionMock.mockReset();
  resumeSessionMock.mockReset();
  endSessionMock.mockReset();
  sendDisposeSignalMock.mockReset();
  requestResyncMock.mockReset();
  disposeMock.mockReset();
  connectMock.mockReset();
  mockBackendState = 'unavailable';
  mockActiveHandle = null;
  mockIsConnected = false;
  stateListener = null;
  setVisibilityState('visible');
  vi.restoreAllMocks();
});

describe('WW-066 — CastButtonRpc user-visible feedback', () => {
  it('keeps unavailable cast control enabled and clickable for diagnostics + toast feedback', () => {
    mockBackendState = 'unavailable';
    render(<CastButtonRpc />);

    const btn = screen.getByRole('button', { name: 'Cast to TV (unavailable)' });
    expect(btn.getAttribute('aria-disabled')).toBeNull();
    expect((btn as HTMLButtonElement).disabled).toBe(false);

    fireEvent.click(btn);
    expect(toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Cast unavailable' }),
    );
  });

  it('shows destructive toast when startSession rejects with a non-cancel error', async () => {
    mockBackendState = 'ready';
    startSessionMock.mockRejectedValueOnce(new Error('session_error: No receiver responded'));
    render(<CastButtonRpc />);

    const btn = screen.getByRole('button', { name: 'Cast to TV' });
    fireEvent.click(btn);

    await waitFor(() => {
      expect(toastMock).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Cast failed',
          variant: 'destructive',
          description: expect.stringContaining('session_error'),
        }),
      );
    });
  });

  it('shows a clear non-destructive toast when no Cast receiver is available', async () => {
    mockBackendState = 'ready';
    startSessionMock.mockRejectedValueOnce({ code: 'receiver_unavailable' });
    render(<CastButtonRpc />);

    const btn = screen.getByRole('button', { name: 'Cast to TV' });
    fireEvent.click(btn);

    await waitFor(() => {
      expect(toastMock).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'No Cast receiver available',
        }),
      );
    });
  });
});

describe('Phase 1 — Mobile lifecycle hardening & diagnostics', () => {
  it('does NOT send rpc-dispose on window.pagehide while casting (Bug B6)', () => {
    const { handle, sent } = makeFakeHandle(true);
    mockBackendState = 'session-active';
    mockIsConnected = true;
    mockActiveHandle = handle;

    render(<CastButtonRpc />);

    fireEvent(window, new Event('pagehide'));

    expect(sendDisposeSignalMock).not.toHaveBeenCalled();
    expect(disposeMock).not.toHaveBeenCalled();
    expect(sent.some((m) => (m as { type?: string }).type === 'rpc-dispose')).toBe(false);
  });

  it('still calls dispose(true) and backend.endSession() on explicit Disconnect click', () => {
    const { handle } = makeFakeHandle(true);
    mockBackendState = 'session-active';
    mockIsConnected = true;
    mockActiveHandle = handle;

    render(<CastButtonRpc />);

    const btn = screen.getByRole('button', { name: 'Stop casting' });
    fireEvent.click(btn);

    expect(disposeMock).toHaveBeenCalledWith(true);
    expect(endSessionMock).toHaveBeenCalledTimes(1);
  });

  it('resyncs clock snapshot, workbench state, and sessionManager on visibilitychange -> visible', () => {
    const { handle, sent, pushInitialWorkbench } = makeFakeHandle(true);
    mockBackendState = 'session-active';
    mockIsConnected = true;
    mockActiveHandle = handle;

    render(<CastButtonRpc />);
    const initialClockSends = sent.filter(
      (m) => (m as { type?: string }).type === 'rpc-clock-snapshot',
    ).length;

    // Phone locks / goes background
    setVisibilityState('hidden');
    fireEvent(document, new Event('visibilitychange'));
    expect(requestResyncMock).not.toHaveBeenCalled();

    // Phone unlocks / returns to foreground
    setVisibilityState('visible');
    fireEvent(document, new Event('visibilitychange'));

    const afterClockSends = sent.filter(
      (m) => (m as { type?: string }).type === 'rpc-clock-snapshot',
    ).length;
    expect(afterClockSends).toBeGreaterThan(initialClockSends);
    expect(pushInitialWorkbench).toHaveBeenCalledTimes(1);
    expect(requestResyncMock).toHaveBeenCalledTimes(1);
  });

  it('re-adopts live CAF session on visibilitychange -> visible if local transport dropped', async () => {
    const dead = makeFakeHandle(false);
    const fresh = makeFakeHandle(true);
    mockBackendState = 'session-active';
    mockIsConnected = true;
    mockActiveHandle = dead.handle;

    disposeMock.mockImplementation(() => {
      mockIsConnected = false;
      mockActiveHandle = null;
    });
    resumeSessionMock.mockResolvedValueOnce(fresh.transport);
    connectMock.mockReturnValueOnce(fresh.handle);

    render(<CastButtonRpc />);

    setVisibilityState('visible');
    await act(async () => {
      fireEvent(document, new Event('visibilitychange'));
    });

    await waitFor(() => {
      expect(resumeSessionMock).toHaveBeenCalledTimes(1);
      expect(connectMock).toHaveBeenCalledWith(fresh.transport, null);
    });
  });

  it('renders loading backend state gracefully as disabled-safe busy control without claiming unavailable', () => {
    mockBackendState = 'loading';
    render(<CastButtonRpc />);

    const btn = screen.getByRole('button', { name: 'Cast to TV (loading)' });
    expect(btn.getAttribute('aria-disabled')).toBe('true');
    expect(btn.getAttribute('aria-busy')).toBe('true');

    fireEvent.click(btn);
    expect(startSessionMock).not.toHaveBeenCalled();
    expect(toastMock).not.toHaveBeenCalled();
  });

  it('opens diagnostics dialog on unavailable click and copies formatted report via Copy diagnostics', async () => {
    mockBackendState = 'unavailable';
    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: writeTextMock },
    });

    render(<CastButtonRpc />);

    fireEvent.click(screen.getByRole('button', { name: 'Cast to TV (unavailable)' }));

    const copyBtn = await screen.findByRole('button', { name: /Copy diagnostics/i });
    expect(copyBtn).toBeDefined();

    fireEvent.click(copyBtn);

    await waitFor(() => {
      expect(writeTextMock).toHaveBeenCalledTimes(1);
      const copied = writeTextMock.mock.calls[0][0] as string;
      expect(copied).toContain('WOD Wiki Cast Diagnostics');
      expect(copied).toContain('Backend State: unavailable');
      expect(copied).toContain('Cast App ID:');
    });
  });

  it('deduplicates visibilitychange wake resync and session adoption across multiple mounted buttons', async () => {
    const fake = makeFakeHandle(true);
    mockBackendState = 'session-active';
    mockIsConnected = true;
    mockActiveHandle = fake.handle;

    render(
      <>
        <CastButtonRpc />
        <CastButtonRpc />
      </>,
    );

    const sentBefore = fake.sent.length;
    setVisibilityState('visible');
    await act(async () => {
      fireEvent(document, new Event('visibilitychange'));
    });

    expect(requestResyncMock).toHaveBeenCalledTimes(1);
    expect(fake.pushInitialWorkbench).toHaveBeenCalledTimes(1);
    expect(fake.sent.length - sentBefore).toBe(1);
  });

  it('coalesces concurrent session adoption across multiple mounted buttons on reload', async () => {
    const fresh = makeFakeHandle(true);
    mockBackendState = 'session-active';
    mockIsConnected = false;
    mockActiveHandle = null;

    let resolveResume!: (t: IRpcTransport) => void;
    resumeSessionMock.mockImplementation(
      () => new Promise<IRpcTransport>((resolve) => { resolveResume = resolve; }),
    );
    connectMock.mockImplementation(() => {
      mockIsConnected = true;
      mockActiveHandle = fresh.handle;
      return fresh.handle;
    });

    render(
      <>
        <CastButtonRpc />
        <CastButtonRpc />
      </>,
    );

    expect(resumeSessionMock).toHaveBeenCalledTimes(1);
    await act(async () => {
      resolveResume(fresh.transport);
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(connectMock).toHaveBeenCalledTimes(1);
    });
  });

  it('ends the sender Cast session cleanly when the TV sends receiver-disconnect', async () => {
    const fake = makeFakeHandle(true);
    mockBackendState = 'ready';
    startSessionMock.mockResolvedValue(fake.transport);
    connectMock.mockImplementation(() => {
      mockIsConnected = true;
      mockActiveHandle = fake.handle;
      return fake.handle;
    });

    render(<CastButtonRpc />);
    const btn = screen.getByRole('button', { name: 'Cast to TV' });
    await act(async () => {
      btn.click();
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(connectMock).toHaveBeenCalledTimes(1);
    });

    act(() => {
      fake.emitEvent('receiver-disconnect', { reason: 'user-exit' });
    });

    expect(disposeMock).toHaveBeenCalledWith(false);
    expect(endSessionMock).toHaveBeenCalledTimes(1);
    expect(toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Cast session ended' }),
    );
  });
});
