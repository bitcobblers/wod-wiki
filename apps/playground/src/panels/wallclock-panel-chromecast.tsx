/**
 * wallclock-panel-chromecast.tsx — Stateless Chromecast receiver timer panel.
 *
 * Renders the General TV (`density="tv"`) timer view directly from a
 * transported `RpcSessionFrame` (interpolated locally from serialized spans)
 * from a transported `RpcSessionFrame` (interpolated locally from spans). Renders
 * a pure hero (no session bar by default) plus a bottom-left Stop/Pause group and a
 * bottom-right Next stack (menu button above floating next group above Next button).
 *
 * Idle fade applies ONLY to the non-interactive D-pad hint legend. Primary
 * buttons (Start Workout, Stop, Pause, Next) and menu actions never fade to
 * `opacity-0` while remaining mounted in the spatial-navigation ring.
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  interpolateSessionClockFrame,
  type SessionClockFrame,
} from '@bitcobblers/wod-wiki-engine';
import { useOptionalScriptRuntime } from '@bitcobblers/wod-wiki-engine/react';
import { GeneralTimerSurface } from '@/components/organisms/workout/GeneralTimerSurface';
import { MetricTrackerCard } from '@/components/organisms/track/MetricTrackerCard';
import {
  useTimerSurfaceModel,
  type TimerSurfaceModel,
} from '@/components/organisms/workout/useTimerSurfaceModel';
import { ClockCommandBoard, type ClockCommandBoardProps } from '@/clock/ClockCommandBoard';
import { cn } from '@/lib/utils';
import { TEST_IDS } from '@/lib/testIds';
import type { ClockCommand, ClockSnapshot } from '@/clock/clockCommands';
import type { FocusProps } from '@/hooks/useSpatialNavigation';
import type { RpcSessionFrame } from '@/services/cast/rpc/RpcMessages';

export interface ReceiverTimerPanelProps {
  /** Transported authoritative command snapshot; `null` disables every control. */
  readonly snapshot: ClockSnapshot | null;
  /** Transported projected Session frame (clock spans + typed Summary Metrics). */
  readonly sessionFrame?: RpcSessionFrame | null;
  /** Sender clock source adjusted by measured RTT offset. */
  readonly getSenderNowMs?: () => number;
  /** Idle state for secondary legend hints; primary transport controls stay visible. */
  readonly controlsIdleHidden?: boolean;
  /** Send one command to the browser authority. */
  readonly sendCommand: (command: ClockCommand) => void;
  readonly getFocusProps?: (id: string) => FocusProps;
  /** Fallback workout title when not carried on `sessionFrame`. */
  readonly workoutTitle?: string;
  /** Clock command board slot; defaults to the shared ClockCommandBoard. */
  readonly CommandBoardSlot?: React.ComponentType<ClockCommandBoardProps>;
  /** TV menu button placed above the floating Next card in the bottom-right corner stack. */
  readonly menuAction?: React.ReactNode;
}

function frameToSurfaceModel(
  frame: SessionClockFrame,
  isPaused: boolean,
  canNext: boolean,
): TimerSurfaceModel {
  return {
    mainLabel: frame.mainLabel,
    subLabels: frame.subLabels,
    displayMs: frame.displayMs,
    sessionElapsedMs: frame.sessionElapsedMs,
    roundCurrent: frame.roundCurrent,
    roundTotal: frame.roundTotal,
    roundLabel: frame.roundLabel,
    secondaryTimers: (frame.secondaryTimers ?? [])
      .filter((st): st is NonNullable<typeof st> => Boolean(st))
      .map((st) => ({
        id: st.id,
        label: st.label ?? 'Timer',
        displayMs: st.displayMs,
      })),
    upNext: frame.upNext ?? null,
    isRunning: frame.isRunning,
    isPaused,
    isNextDisabled: isPaused || !canNext,
    skipFlash: frame.skipFlash,
    skipFlashKey: frame.skipFlashKey,
    polarity: frame.polarity,
    isRequiredLockActive: frame.isRequiredLockActive,
  };
}

export const ReceiverTimerPanel: React.FC<ReceiverTimerPanelProps> = ({
  snapshot,
  sessionFrame,
  getSenderNowMs,
  controlsIdleHidden = false,
  sendCommand,
  getFocusProps,
  workoutTitle,
  CommandBoardSlot = ClockCommandBoard,
  menuAction,
}) => {
  const contextRuntime = useOptionalScriptRuntime();
  const resolveNow = useMemo(
    () => getSenderNowMs ?? (() => Date.now()),
    [getSenderNowMs],
  );
  const [nowMs, setNowMs] = useState<number>(() => resolveNow());

  const command = (cmd: ClockCommand): void => {
    if (!snapshot) return;
    sendCommand(cmd);
  };

  const isPaused = !snapshot || snapshot.status === 'paused';
  const canNext = snapshot?.canNext ?? false;

  const handlers = {
    onStart: () =>
      command(snapshot?.phase === 'ready' ? { kind: 'ready-start' } : { kind: 'playback' }),
    onPause: () => command({ kind: 'playback' }),
    onStop: () => command({ kind: 'stop-request' }),
    onNext: () => command({ kind: 'next' }),
    isPaused,
    canNext,
  };

  const fallbackRuntimeModel = useTimerSurfaceModel(handlers, {
    active: !sessionFrame && Boolean(contextRuntime),
  });

  const isFrameTicking = Boolean(
    sessionFrame && sessionFrame.frame.isRunning && !isPaused,
  );

  useEffect(() => {
    if (!isFrameTicking || typeof requestAnimationFrame !== 'function') return undefined;
    let frameId = 0;
    let mounted = true;
    const tick = () => {
      if (!mounted) return;
      setNowMs(resolveNow());
      frameId = requestAnimationFrame(tick);
    };
    frameId = requestAnimationFrame(tick);
    return () => {
      mounted = false;
      cancelAnimationFrame(frameId);
    };
  }, [isFrameTicking, resolveNow]);

  const model: TimerSurfaceModel = useMemo(() => {
    if (!sessionFrame) return fallbackRuntimeModel;
    const interpolated = isFrameTicking
      ? interpolateSessionClockFrame(sessionFrame.frame, nowMs)
      : sessionFrame.frame;
    return frameToSurfaceModel(interpolated, isPaused, canNext);
  }, [sessionFrame, fallbackRuntimeModel, isFrameTicking, nowMs, isPaused, canNext]);

  const effectiveTitle = sessionFrame?.workoutTitle ?? workoutTitle;
  const effectiveFormat = sessionFrame?.workoutFormat;

  const summaries = sessionFrame?.telemetry?.summaries;
  const promptRow =
    summaries && summaries.length > 0 ? (
      <div className="shrink-0 py-1">
        <MetricTrackerCard summariesOverride={summaries} size="tv" />
      </div>
    ) : undefined;

  const isReady = snapshot?.phase === 'ready';
  const legendIdleHidden =
    controlsIdleHidden &&
    snapshot != null &&
    snapshot.entry == null &&
    !snapshot.stopRequested &&
    !isReady;

  return (
    <div className="flex h-full min-h-0 w-full flex-col">
      <GeneralTimerSurface
        density="tv"
        model={model}
        onStart={handlers.onStart}
        onPause={handlers.onPause}
        onStop={handlers.onStop}
        onNext={handlers.onNext}
        workoutTitle={effectiveTitle}
        workoutFormat={effectiveFormat}
        showSessionClock={false}
        promptRow={promptRow}
        tvMenuAction={menuAction}
        showReceiverIndicators={false}
        controlsIdleHidden={false}
        hideControls={isReady}
        getFocusProps={getFocusProps}
      />

      {!snapshot && (
        <div
          data-testid="receiver-controls-disabled"
          className="shrink-0 pb-4 text-center font-mono text-base uppercase tracking-widest text-muted-foreground"
        >
          No active clock — controls disabled
        </div>
      )}
      {snapshot && (
        <div
          className="flex shrink-0 flex-col items-center gap-2 px-6 pb-3 pt-1"
          data-clock-panel
        >
          <CommandBoardSlot
            snapshot={snapshot}
            dispatch={(cmd) => {
              command(cmd);
              return true;
            }}
            getFocusProps={getFocusProps}
          />
          <p
            data-testid={TEST_IDS.RECEIVER_DPAD_LEGEND}
            className={cn(
              'font-mono text-base tracking-wide text-muted-foreground transition-opacity duration-300',
              legendIdleHidden ? 'pointer-events-none opacity-0' : 'opacity-100',
            )}
          >
            {isReady
              ? 'Select Start Workout · Back Return to blocks'
              : 'D-Pad Move · Select Activate · Play/Pause Toggle · Back Stop'}
          </p>
        </div>
      )}
    </div>
  );
};
