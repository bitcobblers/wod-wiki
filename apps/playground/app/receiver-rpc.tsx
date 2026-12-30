/**
 * receiver-rpc.tsx — Stateless React Chromecast receiver.
 *
 * Consumes projected `RpcSessionFrame` + authoritative `ClockSnapshot` streams
 * from `ReceiverSessionManager` with zero `ChromecastProxyRuntime` or
 * `ProxyBlock` stubs. Auto-fades interactive button chrome after 5s of D-pad
 * inactivity while keeping focusable buttons mounted in the DOM.
 */

import React, { useEffect, useState, useCallback, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { CAST_NAMESPACE } from '@/types/cast/messages';
import { CastNamespaceRpcTransport } from '@/services/cast/rpc/CastNamespaceRpcTransport';
import type {
  CastReceiverTheme,
  RpcLibraryState,
  RpcSessionFrame,
  WorkbenchDisplayState,
} from '@/services/cast/rpc/RpcMessages';
import type {
  CastReceiverContextLike,
  CastReceiverSystemEvent,
} from '@/types/cast/sdk';
import {
  createReceiverSession,
  type ReceiverSessionHandle,
} from '@/services/cast/rpc/ReceiverSessionManager';
import type { IRpcTransport } from '@/services/cast/rpc/IRpcTransport';
import { PanelSizeProvider } from '@/panels/panel-system/PanelSizeContext';
import { ReceiverTimerPanel } from '@/panels/wallclock-panel-chromecast';
import { ReceiverPreviewPanel } from '@/panels/preview-panel-chromecast';
import { ReceiverLibraryPanel } from '@/panels/library-panel-chromecast';
import { ReceiverReviewPanel } from '@/panels/review-panel-chromecast';
import { TvMenuButton, TvSideMenu } from '@/components/organisms/cast/TvSideMenu';
import { useSpatialNavigation } from '@/hooks/useSpatialNavigation';
import {
  ClockCommandBoard,
  ClockControlModeToggle,
  ClockKeyCheckDialog,
} from '@/clock/ClockCommandBoard';
import {
  applyEntryKey,
  getClockDraft,
  getClockKeyMode,
  parseClockDraftValue,
  setClockKeyMode,
  writeClockDraft,
} from '@/clock/clockCommands';
import type { ClockCommand, ClockKeyAction, ClockKeyMode, ClockSnapshot } from '@/clock/clockCommands';
import { audioService } from '@/services/AudioService';
import { telemetry, engagementMs } from '@/services/telemetry';
import {
  armReceiverBootFallback,
  dismissReceiverBootLoader,
  RECEIVER_BOOT_DEGRADED_STATUS,
  RECEIVER_BOOT_READY_TIMEOUT_MS,
} from '@/services/cast/receiverBootLoader';
import { TEST_IDS } from '@/lib/testIds';
import '@/index.css';

const IDLE_CHROME_FADE_MS = 5000;

export const ReceiverApp: React.FC = () => {
  const [sessionConnected, setSessionConnected] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState('waiting-for-cast');
  const [senderStale, setSenderStale] = useState(false);
  const [workbenchState, setWorkbenchState] = useState<WorkbenchDisplayState>({ mode: 'idle' });
  const [sessionFrame, setSessionFrame] = useState<RpcSessionFrame | null>(null);
  const [library, setLibrary] = useState<RpcLibraryState | null>(null);
  const [clockSnapshot, setClockSnapshot] = useState<ClockSnapshot | null>(null);
  const [controlsIdleHidden, setControlsIdleHidden] = useState(false);
  const [dpadFlash, setDpadFlash] = useState(false);
  const [keyCheckOpen, setKeyCheckOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [tvTheme, setTvTheme] = useState<CastReceiverTheme>('dark');
  const [controlMode, setControlMode] = useState<ClockKeyMode>(() => getClockKeyMode());

  const transportRef = useRef<IRpcTransport | null>(null);
  const castContextRef = useRef<CastReceiverContextLike | null>(null);
  const activeSessionHandleRef = useRef<ReceiverSessionHandle | null>(null);
  const bootFadeTimerRef = useRef<Parameters<typeof clearTimeout>[0]>(undefined);
  const bootTimeoutRef = useRef<Parameters<typeof clearTimeout>[0]>(undefined);
  const idleControlsTimerRef = useRef<Parameters<typeof clearTimeout>[0]>(undefined);
  const disconnectTimerRef = useRef<Parameters<typeof clearTimeout>[0]>(undefined);
  const menuReturnFocusRef = useRef<string | null>(null);

  const clockSnapshotRef = useRef<ClockSnapshot | null>(null);
  clockSnapshotRef.current = clockSnapshot;
  const workbenchStateRef = useRef(workbenchState);
  workbenchStateRef.current = workbenchState;
  const libraryRef = useRef(library);
  libraryRef.current = library;
  const menuOpenRef = useRef(menuOpen);
  menuOpenRef.current = menuOpen;

  const lastModeRef = useRef<string | null>(null);
  const lastTitleRef = useRef<string | undefined>(undefined);
  const modeStartRef = useRef<number>(Date.now());

  useEffect(() => {
    document.documentElement.classList.toggle('dark', tvTheme === 'dark');
    document.documentElement.classList.toggle('light', tvTheme === 'light');
  }, [tvTheme]);

  const libraryVisible =
    library !== null &&
    (library.entries.length > 0 || (library.view === 'notebook' && library.activeNotebook != null)) &&
    (!sessionConnected ||
      workbenchState.mode === 'idle' ||
      (workbenchState.mode === 'preview' &&
        (!workbenchState.previewData || workbenchState.previewData.blocks.length === 0)));

  const libraryVisibleRef = useRef(libraryVisible);
  libraryVisibleRef.current = libraryVisible;

  const wakeRemoteControls = useCallback(() => {
    setControlsIdleHidden(false);
    clearTimeout(idleControlsTimerRef.current);
    if (workbenchStateRef.current.mode === 'active') {
      idleControlsTimerRef.current = setTimeout(() => {
        setControlsIdleHidden(true);
      }, IDLE_CHROME_FADE_MS);
    }
  }, []);

  useEffect(() => {
    if (workbenchState.mode !== 'active') {
      clearTimeout(idleControlsTimerRef.current);
      setControlsIdleHidden(false);
      return undefined;
    }
    wakeRemoteControls();
    const onActivity = () => wakeRemoteControls();
    window.addEventListener('keydown', onActivity, true);
    window.addEventListener('pointerdown', onActivity, true);
    return () => {
      clearTimeout(idleControlsTimerRef.current);
      window.removeEventListener('keydown', onActivity, true);
      window.removeEventListener('pointerdown', onActivity, true);
    };
  }, [workbenchState.mode, wakeRemoteControls]);

  const sendEvent = useCallback((eventName: string, data?: unknown) => {
    activeSessionHandleRef.current?.sendEvent(eventName, data);
  }, []);

  const sendCommand = useCallback((command: ClockCommand) => {
    const handle = activeSessionHandleRef.current;
    const snapshot = clockSnapshotRef.current;
    if (!handle || !snapshot) return;
    handle.sendEvent('clock-command', { runId: snapshot.runId, command });
  }, []);

  const sendSelectBlock = useCallback(
    (blockId: string, index: number) => {
      sendEvent('select-block', { blockId, index });
    },
    [sendEvent],
  );

  const flash = useCallback(() => {
    setDpadFlash(true);
    setTimeout(() => setDpadFlash(false), 200);
  }, []);

  const dismissBootLoader = useCallback((reason: 'ready' | 'timeout' | 'error') => {
    const loader = document.getElementById('initial-loader');
    if (!loader || loader.dataset.bootDismissed === 'true') {
      return;
    }
    loader.dataset.bootDismissed = reason;
    loader.style.opacity = '0';
    clearTimeout(bootFadeTimerRef.current);
    bootFadeTimerRef.current = setTimeout(() => {
      loader.style.display = 'none';
      bootFadeTimerRef.current = undefined;
    }, 500);
  }, []);

  const dismissToWaiting = useCallback(() => {
    sendEvent('dismiss');
    setWorkbenchState({ mode: 'idle' });
  }, [sendEvent]);

  const dismissReview = useCallback(() => {
    if (clockSnapshotRef.current) {
      sendCommand({ kind: 'dismiss' });
      return;
    }
    dismissToWaiting();
  }, [sendCommand, dismissToWaiting]);

  const dispatchBoardCommand = useCallback(
    (command: ClockCommand) => {
      sendCommand(command);
      return true;
    },
    [sendCommand],
  );

  const handleSelectElement = useCallback(
    (elementId: string, element: HTMLElement) => {
      flash();
      wakeRemoteControls();
      void audioService.playSound('select', 0.5);

      if (elementId.startsWith('preview-block-')) {
        const index = Number(elementId.slice('preview-block-'.length));
        const block = workbenchStateRef.current.previewData?.blocks[index];
        if (block) {
          sendSelectBlock(block.id, index);
        }
        return;
      }
      switch (elementId) {
        case 'btn-dismiss':
          dismissReview();
          break;
        default:
          element.click();
          break;
      }
    },
    [flash, wakeRemoteControls, dismissReview, sendSelectBlock],
  );

  const { focusedId, getFocusProps, setFocusedId, reset } = useSpatialNavigation({
    enabled: true,
    initialFocusId:
      workbenchState.mode === 'preview'
        ? 'preview-block-0'
        : workbenchState.mode === 'review'
          ? 'btn-dismiss'
          : 'btn-next',
    entryOpen: clockSnapshot?.entry != null,
    onClockAction: useCallback(
      (
        action: Extract<
          ClockKeyAction,
          { kind: 'playback' | 'cancel' | 'values' | 'reps-adjust' | 'primary' | 'digit' | 'back' }
        >,
      ) => {
        flash();
        wakeRemoteControls();
        switch (action.kind) {
          case 'playback':
            sendCommand({ kind: 'playback' });
            return;
          case 'cancel': {
            if (menuOpenRef.current) {
              setMenuOpen(false);
              return;
            }
            const snapshot = clockSnapshotRef.current;
            if (snapshot?.entry) {
              sendCommand({ kind: 'entry-cancel' });
            } else if (snapshot?.stopRequested) {
              sendCommand({ kind: 'stop-cancel' });
            } else if (libraryVisibleRef.current) {
              if (libraryRef.current?.view === 'notebook') {
                sendEvent('library-browse', { action: 'list-notebooks' });
              }
            } else if (snapshot) {
              if (
                snapshot.phase === 'review' ||
                snapshot.phase === 'ready' ||
                !snapshot.canStop
              ) {
                sendCommand({ kind: 'dismiss' });
              } else {
                sendCommand({ kind: 'stop-request' });
              }
            } else if (workbenchStateRef.current.mode === 'review') {
              dismissReview();
            } else if (workbenchStateRef.current.mode === 'active') {
              sendEvent('stop');
            } else if (workbenchStateRef.current.mode === 'preview' && libraryRef.current !== null) {
              sendEvent('library-browse', { action: 'back' });
            } else if (workbenchStateRef.current.mode === 'idle' && sessionConnected) {
              sendEvent('library-browse', { action: 'list-notebooks' });
            }
            return;
          }
          case 'values':
            sendCommand({ kind: 'values-open' });
            return;
          case 'reps-adjust': {
            const selected = clockSnapshotRef.current?.selectedOccurrenceId;
            if (selected) {
              sendCommand({ kind: 'reps-adjust', occurrenceId: selected, delta: action.delta });
            }
            return;
          }
          case 'digit':
            if (clockSnapshotRef.current?.entry) {
              writeClockDraft(
                applyEntryKey(clockSnapshotRef.current.entry.domain, getClockDraft(), action.digit),
              );
            }
            return;
          case 'back':
            if (clockSnapshotRef.current?.entry) {
              writeClockDraft(
                applyEntryKey(clockSnapshotRef.current.entry.domain, getClockDraft(), 'back'),
              );
            }
            return;
          case 'primary': {
            const snapshot = clockSnapshotRef.current;
            if (snapshot?.entry) {
              const parsed = parseClockDraftValue(getClockDraft(), snapshot.entry.domain);
              if (parsed.ok) {
                sendCommand({
                  kind: 'entry-save',
                  fieldId: snapshot.entry.fieldId,
                  value: parsed.value,
                });
              }
              return;
            }
            // Treat Enter / NumpadEnter / DPAD_CENTER identically across the TV UI:
            // activate whichever spatial-nav control currently holds focus (notebooks,
            // notes, back buttons, preview blocks, Start Workout, Next/Pause/Stop,
            // Stop-confirm buttons, Dismiss, or idle controls).
            const focusedEl = document.querySelector<HTMLElement>('[data-nav-focused="true"]');
            const focusedNavId = focusedEl?.getAttribute('data-nav-id');
            if (focusedEl && focusedNavId) {
              handleSelectElement(focusedNavId, focusedEl);
              return;
            }
            if (!snapshot) return;
            if (snapshot.stopRequested) {
              sendCommand({ kind: 'stop-cancel' });
              return;
            }
            if (snapshot.phase === 'ready' || snapshot.phase === 'collection') {
              sendCommand({ kind: 'ready-start' });
              return;
            }
            if (snapshot.phase === 'review') {
              sendCommand({ kind: 'dismiss' });
              return;
            }
            sendCommand({ kind: 'next' });
            return;
          }
        }
      },
      [flash, wakeRemoteControls, sendCommand, sendEvent, dismissReview, handleSelectElement],
    ),
    onFocusChanged: useCallback(() => {
      wakeRemoteControls();
      void audioService.playSound('click', 0.3);
    }, [wakeRemoteControls]),
    onSelect: handleSelectElement,
  });

  const renderSenderStaleBadge = (positionClass = 'pointer-events-none fixed left-1/2 top-3 z-40 -translate-x-1/2') =>
    sessionConnected && senderStale ? (
      <div
        role="status"
        aria-live="polite"
        data-testid={TEST_IDS.RECEIVER_SENDER_STALE_BADGE}
        className={`flex items-center gap-2.5 whitespace-nowrap rounded-full border border-signal-caution/40 bg-card px-4 py-2 font-mono text-sm font-medium text-foreground shadow-md ${positionClass}`}
      >
        <span className="h-2.5 w-2.5 rounded-full bg-signal-caution" aria-hidden="true" />
        <span>Phone asleep — timer still running</span>
      </div>
    ) : null;

  const renderTimerHeaderActions = () => (
    <div className="flex items-center gap-3">
      {renderSenderStaleBadge('')}
      <TvMenuButton
        onOpen={openMenu}
        getFocusProps={getFocusProps}
        className={`tv-focusable inline-flex h-12 shrink-0 cursor-pointer items-center gap-2.5 rounded-xl border border-border bg-card px-4 text-base font-semibold text-foreground transition-opacity ${
          controlsIdleHidden && !menuOpen ? 'opacity-80' : 'opacity-100'
        } hover:border-primary/60`}
      />
    </div>
  );

  const renderConnectionWatermark = () => (
    <div className="pointer-events-none absolute bottom-2 right-2 font-mono text-[8px] uppercase tracking-tighter opacity-10">
      {connectionStatus}
    </div>
  );

  const renderClockBoard = () =>
    clockSnapshot ? (
      <div className="absolute inset-x-0 bottom-0 flex w-full shrink-0 justify-center px-10 pb-6">
        <ClockCommandBoard
          snapshot={clockSnapshot}
          dispatch={dispatchBoardCommand}
          getFocusProps={getFocusProps}
        />
      </div>
    ) : null;

  const librarySurfaceKey = libraryVisible
    ? library?.view === 'notebook' && library.activeNotebook
      ? `notebook:${library.activeNotebook.notebookId}`
      : 'notebooks'
    : null;
  const prevLibrarySurfaceKeyRef = useRef<string | null>(null);
  const focusedIdRef = useRef<string | null>(focusedId);
  focusedIdRef.current = focusedId;

  const openMenu = useCallback(() => {
    menuReturnFocusRef.current = focusedIdRef.current;
    setControlMode(getClockKeyMode());
    wakeRemoteControls();
    setMenuOpen(true);
  }, [wakeRemoteControls]);

  const closeMenu = useCallback(() => {
    setMenuOpen(false);
    const restoreId = menuReturnFocusRef.current;
    menuReturnFocusRef.current = null;
    if (restoreId) {
      setFocusedId(restoreId);
    }
  }, [setFocusedId]);

  const handleBackToLibrary = useCallback(() => {
    const snap = clockSnapshotRef.current;
    if (snap && (snap.phase === 'ready' || snap.phase === 'review' || !snap.canStop)) {
      sendCommand({ kind: 'dismiss' });
    }
    sendEvent('library-browse', { action: 'list-notebooks' });
    setWorkbenchState({ mode: 'idle' });
    setMenuOpen(false);
    menuReturnFocusRef.current = null;
  }, [sendCommand, sendEvent]);

  const handleToggleTheme = useCallback(() => {
    setTvTheme((prev) => {
      const next: CastReceiverTheme = prev === 'dark' ? 'light' : 'dark';
      sendEvent('receiver-settings', { theme: next });
      return next;
    });
  }, [sendEvent]);

  const handleToggleControlMode = useCallback(() => {
    const next: ClockKeyMode = getClockKeyMode() === 'keypad' ? 'navigation' : 'keypad';
    setClockKeyMode(next);
    setControlMode(next);
  }, []);

  const handleDisconnect = useCallback(() => {
    setMenuOpen(false);
    menuReturnFocusRef.current = null;
    sendEvent('receiver-disconnect', { reason: 'user-exit' });
    setConnectionStatus('disconnected');
    setSessionConnected(false);
    clearTimeout(disconnectTimerRef.current);
    disconnectTimerRef.current = setTimeout(() => {
      disconnectTimerRef.current = undefined;
      try {
        castContextRef.current?.stop?.();
      } catch {
        // Ignore stop errors outside live Cast hardware
      }
      activeSessionHandleRef.current?.dispose();
    }, 150);
  }, [sendEvent]);

  // Remote Menu key / keyboard `m` toggles the TV side menu from any screen.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || e.metaKey || e.isComposing) return;
      if (document.body.dataset.clockModal) return;
      if (clockSnapshotRef.current?.entry) return;
      if (e.key === 'ContextMenu' || e.key === 'Menu' || e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        if (menuOpenRef.current) {
          closeMenu();
        } else {
          openMenu();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [openMenu, closeMenu]);

  useEffect(() => {
    if (menuOpen) {
      setFocusedId('tv-menu-home');
      return;
    }
    if (libraryVisible) {
      if (prevLibrarySurfaceKeyRef.current !== librarySurfaceKey) {
        prevLibrarySurfaceKeyRef.current = librarySurfaceKey;
        if (library?.view === 'notebook' && library.activeNotebook) {
          reset(library.activeNotebook.items.length > 0 ? 'lib-note-0' : 'lib-empty-clear');
        } else {
          reset('library-0');
        }
      } else if (library?.view === 'notebook' && library.activeNotebook) {
        const nb = library.activeNotebook;
        const cur = focusedIdRef.current;
        if (nb.items.length === 0 && (cur?.startsWith('lib-note-') || cur?.startsWith('lib-page-'))) {
          setFocusedId('lib-empty-clear');
        } else if (cur === 'lib-page-prev' && nb.offset === 0) {
          setFocusedId(nb.items.length > 0 ? 'lib-note-0' : 'lib-back');
        } else if (cur === 'lib-page-next' && nb.offset + nb.items.length >= nb.filteredCount) {
          setFocusedId(nb.items.length > 0 ? 'lib-note-0' : 'lib-back');
        }
      }
      return;
    }
    prevLibrarySurfaceKeyRef.current = null;
    if (clockSnapshot?.entry) {
      setFocusedId('entry-digit-1');
      return;
    }
    if (clockSnapshot?.stopRequested) {
      setFocusedId('board-stop-cancel');
      return;
    }
    if (clockSnapshot?.phase === 'ready') {
      setFocusedId('board-ready-start');
      return;
    }
    if (workbenchState.mode === 'preview') {
      if (workbenchState.previewData && workbenchState.previewData.blocks.length > 0) {
        setFocusedId('preview-block-0');
      }
    } else if (workbenchState.mode === 'active') {
      const preferPause =
        clockSnapshot?.status === 'paused' || clockSnapshot?.canNext === false;
      setFocusedId(preferPause ? 'btn-pause' : 'btn-next');
    } else if (workbenchState.mode === 'review') {
      setFocusedId('btn-dismiss');
    }
  }, [
    libraryVisible,
    librarySurfaceKey,
    library,
    workbenchState.mode,
    workbenchState.previewData,
    clockSnapshot?.entry,
    clockSnapshot?.stopRequested,
    clockSnapshot?.phase,
    clockSnapshot?.status,
    clockSnapshot?.canNext,
    menuOpen,
    reset,
    setFocusedId,
  ]);

  const effectiveTitle = sessionFrame?.workoutTitle ?? workbenchState.previewData?.title;

  useEffect(() => {
    const currentMode = workbenchState.mode;
    const currentTitle = effectiveTitle;

    if (lastModeRef.current === currentMode && lastTitleRef.current === currentTitle) {
      return;
    }

    const now = Date.now();
    const prevMode = lastModeRef.current;
    const durationMs = now - modeStartRef.current;

    const modeCategory: Record<string, string> = {
      preview: 'browsing',
      active: 'timer',
      review: 'showing_results',
      idle: 'idle',
    };

    if (prevMode && durationMs >= 1000 && telemetry.consent) {
      window.gtag?.('event', 'receiver_mode_duration', {
        receiver_mode: modeCategory[prevMode] ?? prevMode,
        duration_seconds: Math.round(durationMs / 1000),
        engagement_time_msec: durationMs,
        workout_title: lastTitleRef.current,
      });
    }

    const titleMap: Record<string, string> = {
      idle: 'Wod.Wiki TV - Idle',
      preview: `Wod.Wiki TV - Browsing${currentTitle ? ': ' + currentTitle : ''}`,
      active: `Wod.Wiki TV - Timer${currentTitle ? ': ' + currentTitle : ''}`,
      review: `Wod.Wiki TV - Showing Results${currentTitle ? ': ' + currentTitle : ''}`,
    };
    const pathMap: Record<string, string> = {
      idle: '/tv/idle',
      preview: '/tv/browsing',
      active: '/tv/timer',
      review: '/tv/results',
    };

    const pageTitle = titleMap[currentMode] || `Wod.Wiki TV - ${currentMode}`;
    const pagePath = pathMap[currentMode] || `/tv/${currentMode}`;

    document.title = pageTitle;
    if (telemetry.consent) {
      window.gtag?.('event', 'page_view', {
        page_title: pageTitle,
        page_path: pagePath,
        page_location: window.location.href,
        engagement_time_msec: engagementMs(),
      });
    }

    lastModeRef.current = currentMode;
    lastTitleRef.current = currentTitle;
    modeStartRef.current = now;
  }, [workbenchState.mode, effectiveTitle]);

  useEffect(() => {
    const flush = () => {
      const mode = lastModeRef.current;
      const durationMs = Date.now() - modeStartRef.current;
      const modeCategory: Record<string, string> = {
        preview: 'browsing',
        active: 'timer',
        review: 'showing_results',
        idle: 'idle',
      };
      if (mode && durationMs >= 1000 && telemetry.consent) {
        window.gtag?.('event', 'receiver_mode_duration', {
          receiver_mode: modeCategory[mode] ?? mode,
          duration_seconds: Math.round(durationMs / 1000),
          engagement_time_msec: durationMs,
          workout_title: lastTitleRef.current,
        });
      }
    };

    window.addEventListener('beforeunload', flush);
    return () => {
      window.removeEventListener('beforeunload', flush);
      flush();
    };
  }, []);

  useEffect(() => {
    const handleGlobalClick = (e: MouseEvent) => {
      const target = e.target;
      if (target instanceof HTMLElement && target.closest('button')) {
        void audioService.playSound('click', 0.5);
      }
    };
    window.addEventListener('click', handleGlobalClick, true);
    return () => window.removeEventListener('click', handleGlobalClick, true);
  }, []);

  const clearSessionRefs = useCallback(() => {
    activeSessionHandleRef.current = null;
    transportRef.current = null;
  }, []);

  const wireSession = useCallback(
    (
      handle: ReceiverSessionHandle,
      options: {
        ownsLifetime: boolean;
        transport?: IRpcTransport | null;
        disconnectedLog: string;
      },
    ): (() => void) => {
      activeSessionHandleRef.current = handle;
      if (options.transport) {
        transportRef.current = options.transport;
      }
      setSessionConnected(true);
      setConnectionStatus('connected');
      setSenderStale(false);
      setSessionFrame(null);
      setClockSnapshot(null);
      setLibrary(null);
      setWorkbenchState({ mode: 'idle' });
      dismissBootLoader('ready');

      const unsubWorkbench = handle.onWorkbenchUpdate(setWorkbenchState);
      const unsubFrame = handle.onSessionFrame(setSessionFrame);
      const unsubLibrary = handle.onLibraryUpdate(setLibrary);
      const unsubClock = handle.onClockSnapshot(setClockSnapshot);
      const unsubSettings = handle.onReceiverSettings((settings) => {
        if (settings?.theme === 'dark' || settings?.theme === 'light') {
          setTvTheme(settings.theme);
        }
      });
      const unsubStale = handle.onSenderStale(setSenderStale);
      let unsubDisconnect: () => void = () => {};
      let cleanedUp = false;

      const cleanupSession = () => {
        if (cleanedUp) return;
        cleanedUp = true;
        unsubWorkbench();
        unsubFrame();
        unsubClock();
        unsubLibrary();
        unsubSettings();
        unsubStale();
        unsubDisconnect();
        if (options.ownsLifetime) {
          handle.dispose();
        }
        if (activeSessionHandleRef.current === handle) {
          activeSessionHandleRef.current = null;
        }
      };

      unsubDisconnect = handle.onDisconnected(() => {
        console.log(options.disconnectedLog);
        setConnectionStatus('disconnected');
        setSessionConnected(false);
        setSenderStale(false);
        setSessionFrame(null);
        setClockSnapshot(null);
        setLibrary(null);
        setWorkbenchState({ mode: 'idle' });
        cleanupSession();
        if (options.transport instanceof CastNamespaceRpcTransport) {
          options.transport.resetConnection();
        } else if (options.transport && transportRef.current === options.transport) {
          transportRef.current = null;
        }
      });

      return cleanupSession;
    },
    [dismissBootLoader],
  );

  useEffect(() => {
    const castGlobal = (
      window as unknown as {
        cast?: {
          framework?: {
            CastReceiverContext?: { getInstance(): CastReceiverContextLike };
            system?: {
              EventType?: {
                READY?: string;
                SENDER_CONNECTED?: string;
                SENDER_DISCONNECTED?: string;
              };
            };
          };
        };
      }
    ).cast;
    const castContext = castGlobal?.framework?.CastReceiverContext?.getInstance();
    castContextRef.current = castContext ?? null;
    if (!castContext) {
      setConnectionStatus('error: no Cast SDK');
      const bootMsg = document.getElementById('booting-msg');
      if (bootMsg) bootMsg.textContent = 'Receiver error: Cast SDK did not load';
      dismissBootLoader('error');
      return undefined;
    }

    const eventTypes = castGlobal?.framework?.system?.EventType;
    const readyEvent = eventTypes?.READY ?? 'ready';
    const senderConnectedEvent = eventTypes?.SENDER_CONNECTED ?? 'senderconnected';
    const senderDisconnectedEvent = eventTypes?.SENDER_DISCONNECTED ?? 'senderdisconnected';

    // Single persistent transport over the Cast custom namespace — eliminates
    // WebRTC/ICE negotiation and per-offer teardown races.
    const transport = new CastNamespaceRpcTransport('receiver', castContext, {
      namespace: CAST_NAMESPACE,
      readyEventType: readyEvent,
    });
    transportRef.current = transport;

    let sessionCleanup: (() => void) | null = null;

    const ensureSession = () => {
      if (activeSessionHandleRef.current) return;
      sessionCleanup?.();
      sessionCleanup = null;
      const handle = createReceiverSession(transport, {
        disposeTransportOnDisconnect: false,
      });
      sessionCleanup = wireSession(handle, {
        ownsLifetime: true,
        transport,
        disconnectedLog: '[ReceiverApp] RPC transport disconnected — returning to waiting screen',
      });
    };

    const unsubConnected = transport.onConnected(() => {
      ensureSession();
    });

    // When a different sender takes over an existing Cast session without a prior
    // SENDER_DISCONNECTED, clear stale non-active preview/review workbench state
    // so the new sender's library view is not shadowed (WW-361).
    const unsubTakeover = transport.onSenderTakeover(() => {
      if (workbenchStateRef.current.mode !== 'active') {
        setWorkbenchState({ mode: 'idle' });
      }
    });

    const onReady = () => {
      dismissBootLoader('ready');
      clearTimeout(bootTimeoutRef.current);
      bootTimeoutRef.current = undefined;
      setConnectionStatus((prev) => (prev === 'connected' ? prev : 'cast-ready'));
    };

    const onSenderConnected = (event: CastReceiverSystemEvent) => {
      // Proactively announce readiness so newly joined or reconnected senders
      // resolve connect() immediately without waiting on a retry tick.
      transport.broadcastReady(event.senderId);
    };

    const onSenderDisconnected = (event: CastReceiverSystemEvent) => {
      transport.handleSenderDisconnected(event.senderId);
    };

    castContext.addEventListener?.(readyEvent, onReady);
    castContext.addEventListener?.(senderConnectedEvent, onSenderConnected);
    castContext.addEventListener?.(senderDisconnectedEvent, onSenderDisconnected);

    castContext.start?.({
      customNamespaces: {
        [CAST_NAMESPACE]: 'JSON',
      },
      disableIdleTimeout: true,
    });
    setConnectionStatus('cast-ready');

    bootTimeoutRef.current = armReceiverBootFallback(() => {
      setConnectionStatus(RECEIVER_BOOT_DEGRADED_STATUS);
      dismissBootLoader('timeout');
    }, RECEIVER_BOOT_READY_TIMEOUT_MS);

    return () => {
      clearTimeout(bootTimeoutRef.current);
      bootTimeoutRef.current = undefined;
      clearTimeout(bootFadeTimerRef.current);
      bootFadeTimerRef.current = undefined;
      clearTimeout(disconnectTimerRef.current);
      disconnectTimerRef.current = undefined;
      castContextRef.current = null;
      castContext.removeEventListener?.(readyEvent, onReady);
      castContext.removeEventListener?.(senderConnectedEvent, onSenderConnected);
      castContext.removeEventListener?.(senderDisconnectedEvent, onSenderDisconnected);
      unsubConnected();
      unsubTakeover();
      sessionCleanup?.();
      sessionCleanup = null;
      activeSessionHandleRef.current?.dispose();
      transport.dispose();
      clearSessionRefs();
    };
  }, [wireSession, dismissBootLoader, clearSessionRefs]);

  const renderTvOverlays = () => (
    <>
      <TvSideMenu
        open={menuOpen}
        theme={tvTheme}
        controlMode={controlMode}
        canReturnHome={Boolean(library && library.entries.length > 0)}
        onClose={closeMenu}
        onBackToLibrary={handleBackToLibrary}
        onToggleTheme={handleToggleTheme}
        onToggleControlMode={handleToggleControlMode}
        onOpenKeyCheck={() => {
          setMenuOpen(false);
          setKeyCheckOpen(true);
        }}
        onDisconnect={handleDisconnect}
        getFocusProps={getFocusProps}
      />
      <ClockKeyCheckDialog
        open={keyCheckOpen}
        onClose={() => setKeyCheckOpen(false)}
        getFocusProps={getFocusProps}
      />
    </>
  );

  if (libraryVisible && library) {
    return (
      <div className="h-screen w-screen overflow-hidden bg-background text-foreground">
        {dpadFlash && (
          <div className="pointer-events-none fixed inset-0 z-50 bg-primary/10 animate-in fade-in duration-150" />
        )}
        <ReceiverLibraryPanel
          library={library}
          focusedId={focusedId}
          onOpenNotebook={(href) => sendEvent('open-notebook', { href })}
          onLibraryBrowse={(payload) => sendEvent('library-browse', payload)}
          getFocusProps={getFocusProps}
          onOpenMenu={openMenu}
        />
        {renderSenderStaleBadge()}
        {renderTvOverlays()}
        {renderConnectionWatermark()}
      </div>
    );
  }

  if (!sessionConnected || workbenchState.mode === 'idle') {
    return (
      <div className="relative flex h-screen w-screen flex-col items-center justify-center bg-background font-mono uppercase tracking-[0.5em] text-muted-foreground">
        <div className="absolute right-8 top-7 font-sans tracking-normal normal-case">
          <TvMenuButton onOpen={openMenu} getFocusProps={getFocusProps} />
        </div>
        <div className="animate-pulse">Wod.Wiki // {connectionStatus}</div>
        <div className="mt-8 flex items-center gap-4 font-mono tracking-normal normal-case">
          <ClockControlModeToggle
            mode={controlMode}
            onModeChange={setControlMode}
            className="font-mono text-xs text-muted-foreground"
            getFocusProps={getFocusProps}
          />
          <button
            type="button"
            {...getFocusProps('idle-key-check')}
            onClick={() => setKeyCheckOpen(true)}
            className="tv-focusable rounded-md px-3 py-2 font-mono text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
          >
            Key check
          </button>
        </div>
        {renderTvOverlays()}
      </div>
    );
  }

  if (workbenchState.mode === 'preview' && workbenchState.previewData) {
    return (
      <div className="h-screen w-screen overflow-hidden bg-background text-foreground">
        {dpadFlash && (
          <div className="pointer-events-none fixed inset-0 z-50 bg-primary/10 animate-in fade-in duration-150" />
        )}
        <ReceiverPreviewPanel
          previewData={workbenchState.previewData}
          focusedId={focusedId}
          getFocusProps={getFocusProps}
          onBlockSelect={(blockId, index) => sendSelectBlock(blockId, index)}
          onBack={library ? () => sendEvent('library-browse', { action: 'back' }) : undefined}
          backLabel={library?.activeNotebook?.title ?? 'Library'}
          onOpenMenu={openMenu}
        />
        {renderSenderStaleBadge()}
        {renderClockBoard()}
        {renderTvOverlays()}
        {renderConnectionWatermark()}
      </div>
    );
  }

  if (workbenchState.mode === 'review' && workbenchState.reviewData) {
    return (
      <div className="relative h-screen w-screen overflow-hidden bg-background text-foreground">
        {dpadFlash && (
          <div className="pointer-events-none fixed inset-0 z-50 bg-primary/10 animate-in fade-in duration-150" />
        )}
        <div className="absolute right-8 top-7 z-40">
          <TvMenuButton onOpen={openMenu} getFocusProps={getFocusProps} />
        </div>
        <ReceiverReviewPanel
          reviewData={workbenchState.reviewData}
          analyticsSummary={workbenchState.analyticsSummary}
          onDismiss={dismissReview}
          getFocusProps={getFocusProps}
        />
        {renderSenderStaleBadge()}
        {renderClockBoard()}
        {renderTvOverlays()}
        {renderConnectionWatermark()}
      </div>
    );
  }

  return (
    <PanelSizeProvider>
      <div className="relative h-screen w-screen overflow-hidden bg-background text-foreground">
        {dpadFlash && (
          <div className="pointer-events-none fixed inset-0 z-50 bg-primary/10 animate-in fade-in duration-150" />
        )}
        <ReceiverTimerPanel
          sessionFrame={sessionFrame}
          getSenderNowMs={() => activeSessionHandleRef.current?.getSenderNowMs() ?? Date.now()}
          controlsIdleHidden={controlsIdleHidden}
          snapshot={clockSnapshot}
          sendCommand={sendCommand}
          getFocusProps={getFocusProps}
          workoutTitle={effectiveTitle}
          headerActions={renderTimerHeaderActions()}
        />
        {renderTvOverlays()}
        {renderConnectionWatermark()}
      </div>
    </PanelSizeProvider>
  );
};

interface ReceiverErrorBoundaryState {
  error: Error | null;
}

class ReceiverErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ReceiverErrorBoundaryState
> {
  state: ReceiverErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ReceiverErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('[ReceiverApp] render error', error, info);
    dismissReceiverBootLoader('error');
  }

  render(): React.ReactNode {
    if (this.state.error) {
      return (
        <div className="flex min-h-screen w-screen flex-col items-center justify-center bg-black p-8 text-white">
          <div className="max-w-2xl space-y-4 text-center">
            <div className="text-2xl font-bold text-red-400">Receiver error</div>
            <div className="break-words text-sm text-zinc-300">{this.state.error.message}</div>
            <div className="pt-4 text-xs text-zinc-500">
              You can close this tab and try casting again from the sender.
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const container = document.getElementById('root');
if (container) {
  createRoot(container).render(
    <ReceiverErrorBoundary>
      <ReceiverApp />
    </ReceiverErrorBoundary>,
  );
}
