/**
 * GeneralTimerSurface — Tier 2 surface for mid-size browser hosts (tablet /
 * landscape phone) and, with `density="tv"`, the Chromecast receiver.
 *
 * Shares `TimerHero` and `TimerControls` with Minimal phone, but with explicit
 * density tokens rather than TV `cqw` units on portrait tablets:
 * - Tablet (`density="tablet"`): 14px metadata, 12px format label floor, 96px
 *   hero digits, and Stop / Pause / Next card in one bottom action cluster.
 * - TV (`density="tv"`): 10-foot type and D-pad-scaled controls. Primary
 *   transport controls never fade to invisible while focusable.
 */

import React from 'react';
import { Cast, Timer, Volume2 } from 'lucide-react';
import { formatTimeMMSS } from '@bitcobblers/wod-wiki-engine';
import { TimerControls, TimerHero, useTimerSwipeGestures } from './TimerCore';
import type { TimerSurfaceProps } from './MinimalTimerSurface';
import { cn } from '@/lib/utils';
import { TEST_IDS } from '@/lib/testIds';

export interface GeneralTimerSurfaceProps extends TimerSurfaceProps {
  /** Workout title shown in the top bar (hidden when unknown) */
  workoutTitle?: string;
  /** Optional protocol format badge (e.g. "3 Rounds", "20:00 AMRAP") */
  workoutFormat?: string;
  /** Optional live-metric prompt row rendered under the top bar */
  promptRow?: React.ReactNode;
  /** Show passive Cast/Audio status icons (off on browser hosts and when headerActions is supplied) */
  showReceiverIndicators?: boolean;
  /** Deprecated for primary controls — transport controls always stay visible; retained for API compatibility. */
  controlsIdleHidden?: boolean;
  /** Omit the Stop/Pause/Next control cluster (e.g. during Ready-to-Start phase) */
  hideControls?: boolean;
  /** Omit only Next from the cluster. */
  hideNextControl?: boolean;
  /** Optional header action slot (Stack drawer toggle on tablet, status + menu on TV) */
  headerActions?: React.ReactNode;
  /** Explicit density: `tablet` for browser General hosts, `tv` for Chromecast receiver. */
  density?: 'tablet' | 'tv';
  /** Show the session elapsed clock chip in the top bar (receiver TV hides it by default). */
  showSessionClock?: boolean;
  /** TV menu button rendered above the floating Next card in the bottom-right corner stack. */
  tvMenuAction?: React.ReactNode;
}

export const GeneralTimerSurface: React.FC<GeneralTimerSurfaceProps> = ({
  model,
  onStart,
  onPause,
  onStop,
  onNext,
  workoutTitle,
  workoutFormat,
  promptRow,
  showReceiverIndicators = false,
  hideControls = false,
  hideNextControl = false,
  headerActions,
  enableGestures = false,
  getFocusProps,
  density = 'tablet',
  showSessionClock = true,
  tvMenuAction,
}) => {
  const isTv = density === 'tv';
  const swipe = useTimerSwipeGestures(
    onNext,
    onStop,
    enableGestures,
    model.isNextDisabled,
  );

  return (
    <div
      className={cn(
        '@container flex h-full min-h-0 w-full flex-1 flex-col bg-background text-foreground',
        isTv ? 'px-[3cqw] pb-4 pt-4' : 'px-4 pb-4 pt-3 sm:px-6 sm:pt-4',
      )}
      onTouchStart={swipe.onTouchStart}
      onTouchMove={swipe.onTouchMove}
      onTouchEnd={swipe.onTouchEnd}
      data-testid={TEST_IDS.TIMER_SURFACE_GENERAL}
      data-density={density}
    >
      {/* Top bar: session + title + format + optional host actions */}
      {(showSessionClock || workoutTitle || workoutFormat || headerActions) && (
      <div className={cn('flex shrink-0 items-center', isTv ? 'gap-[1.2cqw]' : 'gap-3')}>
        {showSessionClock && (
          <span
            className={cn(
              'flex shrink-0 items-center gap-1.5 font-mono text-muted-foreground tabular-nums',
              isTv ? 'gap-[0.6cqw] text-[1.5cqw]' : 'text-sm',
            )}
          >
            <Timer className={cn('shrink-0', isTv ? 'h-[1.8cqw] w-[1.8cqw]' : 'h-4 w-4')} aria-hidden="true" />
            <span>Session {formatTimeMMSS(model.sessionElapsedMs)}</span>
          </span>
        )}
        {workoutTitle && (
          <span
            className={cn(
              'min-w-0 truncate font-semibold tracking-tight',
              isTv ? 'text-[2cqw]' : 'text-lg',
            )}
          >
            {workoutTitle}
          </span>
        )}
        {workoutFormat && (
          <span
            className={cn(
              'shrink-0 rounded-full bg-muted font-mono text-muted-foreground tabular-nums',
              isTv ? 'px-[1cqw] py-[0.25cqw] text-[1.3cqw]' : 'px-2.5 py-1 text-xs',
            )}
          >
            {workoutFormat}
          </span>
        )}
        {headerActions && (
          <div className={cn('ml-auto flex shrink-0 items-center', isTv ? 'gap-3' : 'gap-2')}>
            {headerActions}
          </div>
        )}
        {showReceiverIndicators && !headerActions && (
          <span className="ml-auto flex shrink-0 items-center gap-2 text-muted-foreground" aria-hidden="true">
            <Cast className={cn(isTv ? 'h-5 w-5' : 'h-4 w-4')} />
            <Volume2 className={cn(isTv ? 'h-5 w-5' : 'h-4 w-4')} />
          </span>
        )}
      </div>
      )}

      {promptRow && <div className="shrink-0">{promptRow}</div>}

      <TimerHero
        model={model}
        onStart={onStart}
        onPause={onPause}
        size={density}
        showChips
        getFocusProps={getFocusProps}
      />

      {!hideControls ? (
        <div className="shrink-0">
          <TimerControls
            model={model}
            onStart={onStart}
            onPause={onPause}
            onStop={onStop}
            onNext={onNext}
            size={density}
            getFocusProps={getFocusProps}
            hideNextControl={hideNextControl}
            aboveNext={tvMenuAction}
          />
        </div>
      ) : isTv && tvMenuAction ? (
        <div className="flex shrink-0 justify-end pb-2">{tvMenuAction}</div>
      ) : null}
    </div>
  );
};
