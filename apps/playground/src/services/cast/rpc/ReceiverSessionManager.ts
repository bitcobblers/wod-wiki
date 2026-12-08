/**
 * ReceiverSessionManager — stateless receiver-side session orchestration.
 *
 * Replaces `ChromecastProxyRuntime` + `ProxyBlock` completely. Given a
 * connected `IRpcTransport`, this module owns:
 *   1. `rpc-audio` routing to the local `AudioService`
 *   2. Clock offset handshake (`rpc-clock-sync-request` / `rpc-clock-sync-result`)
 *   3. Workbench display state (`rpc-workbench-update` + `rpc-analytics-summary`),
 *      preserving `previewData` title across `mode: 'active'` transitions
 *   4. Projected Session frames (`rpc-session-frame`)
 *   5. Authoritative clock snapshots (`rpc-clock-snapshot`)
 *   6. Library catalog listings (`rpc-library-state`)
 *   7. Sender liveness heartbeat / stale detection (`rpc-heartbeat` & any incoming RPC)
 *   8. Outbound `rpc-event` dispatch back to the browser authority
 */

import { wallClockNow, type INowProvider } from '@bitcobblers/wod-wiki-engine';
import { audioService } from '@/services/AudioService';
import type { ClockSnapshot } from '@/clock/clockCommands';
import type { IRpcTransport, RpcUnsubscribe } from './IRpcTransport';
import {
  isRpcClockSnapshot,
  isRpcHeartbeat,
  isRpcLibraryState,
  isRpcReceiverSettings,
  isRpcSessionFrame,
  normalizeClockSnapshot,
  normalizeLibraryState,
  normalizeSessionFrame,
  type RpcLibraryState,
  type RpcMessage,
  type RpcReceiverSettings,
  type RpcSessionFrame,
  type WorkbenchDisplayState,
} from './RpcMessages';

/** Default duration (ms) without any incoming RPC message before marking sender stale. */
export const DEFAULT_SENDER_STALE_TIMEOUT_MS = 35_000;

export interface ReceiverSessionHandle {
  onDisconnected(handler: () => void): () => void;
  onWorkbenchUpdate(handler: (state: WorkbenchDisplayState) => void): () => void;
  getWorkbenchState(): WorkbenchDisplayState;
  onSessionFrame(handler: (frame: RpcSessionFrame | null) => void): () => void;
  getSessionFrame(): RpcSessionFrame | null;
  onClockSnapshot(handler: (snapshot: ClockSnapshot | null) => void): () => void;
  getClockSnapshot(): ClockSnapshot | null;
  onLibraryUpdate(handler: (library: RpcLibraryState | null) => void): () => void;
  /** Subscribe to sender-pushed receiver display settings (theme, etc.). Invoked immediately with current value. */
  onReceiverSettings(handler: (settings: RpcReceiverSettings | null) => void): () => void;
  getReceiverSettings(): RpcReceiverSettings | null;
  /** Subscribe to sender liveness stale state (`true` = silent >35s, `false` = fresh). Invoked immediately with current value. */
  onSenderStale(handler: (stale: boolean) => void): () => void;
  /** Whether the sender has exceeded the stale heartbeat threshold. */
  isSenderStale(): boolean;
  /** Receiver-clock epoch ms of the most recent incoming RPC message/heartbeat, or `null` if none yet. */
  getLastHeartbeatMs(): number | null;
  sendEvent(name: string, data?: unknown): void;
  getSenderNowMs(): number;
  dispose(): void;
}

export interface ReceiverSessionOptions {
  audio?: boolean;
  disposeTransportOnDisconnect?: boolean;
  /**
   * Duration (ms) without any incoming RPC message (including `rpc-heartbeat`)
   * before marking the sender as stale (e.g., phone asleep). Set to `0` to
   * disable stale detection. Default: `35_000` (35s).
   */
  senderStaleTimeoutMs?: number;
}

export interface ReceiverSessionDeps {
  now?: INowProvider;
  playAudio: (name: string, volume: number) => void;
  setAudioEnabled: (enabled: boolean) => void;
}

const defaultDeps: ReceiverSessionDeps = {
  now: wallClockNow,
  playAudio: (name, volume) => { void audioService.playSound(name, volume); },
  setAudioEnabled: (enabled) => audioService.setEnabled(enabled),
};

export function createReceiverSession(
  transport: IRpcTransport,
  options: ReceiverSessionOptions = {},
  deps: ReceiverSessionDeps = defaultDeps,
): ReceiverSessionHandle {
  const nowProvider = deps.now ?? wallClockNow;
  const audioEnabled = options.audio ?? true;
  if (audioEnabled) {
    deps.setAudioEnabled(true);
  }

  const staleTimeoutMs = options.senderStaleTimeoutMs ?? DEFAULT_SENDER_STALE_TIMEOUT_MS;

  let disposed = false;
  let disconnectedNotified = false;
  let clockOffsetMs = 0;
  let workbenchState: WorkbenchDisplayState = { mode: 'idle' };
  let latestSessionFrame: RpcSessionFrame | null = null;
  let latestClockSnapshot: ClockSnapshot | null = null;
  let latestLibrary: RpcLibraryState | null = null;
  let latestSettings: RpcReceiverSettings | null = null;
  let lastHeartbeatMs: number | null = null;
  let senderStale = false;
  let staleTimer: ReturnType<typeof setTimeout> | null = null;

  const disconnectHandlers = new Set<() => void>();
  const workbenchListeners = new Set<(state: WorkbenchDisplayState) => void>();
  const sessionFrameListeners = new Set<(frame: RpcSessionFrame | null) => void>();
  const clockSnapshotListeners = new Set<(snapshot: ClockSnapshot | null) => void>();
  const libraryListeners = new Set<(library: RpcLibraryState | null) => void>();
  const settingsListeners = new Set<(settings: RpcReceiverSettings | null) => void>();
  const senderStaleListeners = new Set<(stale: boolean) => void>();

  const notifyWorkbench = () => {
    for (const listener of workbenchListeners) listener(workbenchState);
  };

  const notifySessionFrame = () => {
    for (const listener of sessionFrameListeners) listener(latestSessionFrame);
  };

  const setSenderStale = (next: boolean) => {
    if (senderStale === next) return;
    senderStale = next;
    for (const listener of [...senderStaleListeners]) listener(next);
  };

  const clearStaleTimer = () => {
    if (staleTimer !== null) {
      clearTimeout(staleTimer);
      staleTimer = null;
    }
  };

  const armStaleTimer = () => {
    clearStaleTimer();
    if (disposed || staleTimeoutMs <= 0) return;
    staleTimer = setTimeout(() => {
      staleTimer = null;
      if (!disposed) {
        setSenderStale(true);
      }
    }, staleTimeoutMs);
  };

  const recordSenderActivity = () => {
    lastHeartbeatMs = nowProvider.nowMs();
    setSenderStale(false);
    armStaleTimer();
  };

  const notifyDisconnectedOnce = () => {
    if (disconnectedNotified || disposed) return;
    disconnectedNotified = true;
    clearStaleTimer();
    setSenderStale(false);
    latestSessionFrame = null;
    latestClockSnapshot = null;
    latestLibrary = null;
    for (const handler of [...disconnectHandlers]) handler();
  };

  // Start watching sender liveness as soon as the receiver session attaches.
  armStaleTimer();

  const messageUnsub: RpcUnsubscribe = transport.onMessage((msg: RpcMessage) => {
    if (disposed) return;

    if (msg.type === 'rpc-dispose') {
      clearStaleTimer();
      setSenderStale(false);
      if (options.disposeTransportOnDisconnect) {
        transport.dispose();
      }
      notifyDisconnectedOnce();
      handle.dispose();
      return;
    }

    // Any incoming RPC message (including rpc-heartbeat) proves the sender is
    // alive and immediately clears stale state.
    recordSenderActivity();

    if (isRpcHeartbeat(msg)) {
      return;
    }

    if (msg.type === 'rpc-audio') {
      deps.playAudio(msg.name, msg.volume ?? 1);
      return;
    }

    if (msg.type === 'rpc-clock-sync-request') {
      transport.send({
        type: 'rpc-clock-sync-response',
        requestTimestamp: msg.timestamp,
        receiverTimestamp: nowProvider.nowMs(),
      });
      return;
    }

    if (msg.type === 'rpc-clock-sync-result') {
      clockOffsetMs = msg.offsetMs;
      return;
    }

    if (msg.type === 'rpc-workbench-update') {
      // Preserve previewData when transitioning into 'active' without a new
      // previewData payload so workoutTitle never blanks out mid-workout.
      const nextPreviewData =
        msg.previewData !== undefined
          ? msg.previewData
          : msg.mode === 'active' || msg.mode === 'review'
            ? workbenchState.previewData
            : undefined;
      workbenchState = {
        mode: msg.mode,
        ...(nextPreviewData ? { previewData: nextPreviewData } : {}),
        ...(msg.reviewData ? { reviewData: msg.reviewData } : {}),
      };
      if (msg.mode === 'idle') {
        latestSessionFrame = null;
        notifySessionFrame();
      }
      notifyWorkbench();
      return;
    }

    if (msg.type === 'rpc-analytics-summary') {
      workbenchState = {
        ...workbenchState,
        analyticsSummary: {
          totalDurationMs: msg.totalDurationMs,
          completedSegments: msg.completedSegments,
          projections: msg.projections,
        },
      };
      notifyWorkbench();
      return;
    }

    if (isRpcSessionFrame(msg)) {
      latestSessionFrame = normalizeSessionFrame(msg);
      notifySessionFrame();
      return;
    }

    if (isRpcClockSnapshot(msg)) {
      const normalized = normalizeClockSnapshot(msg.snapshot);
      latestClockSnapshot = normalized;
      for (const listener of clockSnapshotListeners) listener(normalized);
      return;
    }

    if (isRpcLibraryState(msg)) {
      const normalized = normalizeLibraryState(msg);
      latestLibrary = normalized;
      for (const listener of libraryListeners) listener(normalized);
      return;
    }

    if (isRpcReceiverSettings(msg)) {
      latestSettings = msg;
      for (const listener of settingsListeners) listener(msg);
      return;
    }
  });

  const transportDisconnectedUnsub: RpcUnsubscribe = transport.onDisconnected(() => {
    if (options.disposeTransportOnDisconnect) {
      transport.dispose();
    }
    notifyDisconnectedOnce();
    handle.dispose();
  });

  const handle: ReceiverSessionHandle = {
    onDisconnected(handler) {
      if (disposed) return () => {};
      disconnectHandlers.add(handler);
      return () => disconnectHandlers.delete(handler);
    },
    onWorkbenchUpdate(handler) {
      if (disposed) return () => {};
      workbenchListeners.add(handler);
      handler(workbenchState);
      return () => workbenchListeners.delete(handler);
    },
    getWorkbenchState() {
      return workbenchState;
    },
    onSessionFrame(handler) {
      if (disposed) return () => {};
      sessionFrameListeners.add(handler);
      handler(latestSessionFrame);
      return () => sessionFrameListeners.delete(handler);
    },
    getSessionFrame() {
      return latestSessionFrame;
    },
    onClockSnapshot(handler) {
      if (disposed) return () => {};
      clockSnapshotListeners.add(handler);
      handler(latestClockSnapshot);
      return () => clockSnapshotListeners.delete(handler);
    },
    getClockSnapshot() {
      return latestClockSnapshot;
    },
    onLibraryUpdate(handler) {
      if (disposed) return () => {};
      libraryListeners.add(handler);
      handler(latestLibrary);
      return () => libraryListeners.delete(handler);
    },
    onReceiverSettings(handler) {
      if (disposed) return () => {};
      settingsListeners.add(handler);
      handler(latestSettings);
      return () => settingsListeners.delete(handler);
    },
    getReceiverSettings() {
      return latestSettings;
    },
    onSenderStale(handler) {
      if (disposed) return () => {};
      senderStaleListeners.add(handler);
      handler(senderStale);
      return () => senderStaleListeners.delete(handler);
    },
    isSenderStale() {
      return senderStale;
    },
    getLastHeartbeatMs() {
      return lastHeartbeatMs;
    },
    sendEvent(name: string, data?: unknown) {
      if (disposed || !transport.connected) return;
      transport.send({
        type: 'rpc-event',
        name,
        timestamp: nowProvider.nowMs(),
        data,
      });
    },
    getSenderNowMs() {
      return nowProvider.nowMs() - clockOffsetMs;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      clearStaleTimer();
      messageUnsub();
      transportDisconnectedUnsub();
      disconnectHandlers.clear();
      workbenchListeners.clear();
      sessionFrameListeners.clear();
      clockSnapshotListeners.clear();
      libraryListeners.clear();
      settingsListeners.clear();
      senderStaleListeners.clear();
      latestSessionFrame = null;
      latestClockSnapshot = null;
      latestLibrary = null;
      latestSettings = null;
    },
  };

  return handle;
}
