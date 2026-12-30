/**
 * GeneralTimerSurface — Tier 2: Chromecast receiver default, and mid-size
 * browser hosts via TimerSurface (ADR 0003).
 *
 * Design: Kimi_Agent_WOD Timer UI Prototypes/app/index.html, Tier 2 (General).
 * Room-scale reading, no interaction history:
 * - Top bar adds context, not history: session clock, workout title, and
 *   cast/audio indicators.
 * - Center column is the shared TimerCore hero with secondary chips
 *   (rest countdown, round position) restored.
 * - 10-foot controls: same Stop / Pause / Next triad, same up-next caption,
 *   scaled for D-pad distance. Swipe gestures do not apply on TV.
 *
 * Short hosts render this same full hero layout — the prototype's strip
 * compression was removed: one General view everywhere (ADR 0003).
 */

import React from 'react';
import { Cast, Timer, Volume2 } from 'lucide-react';
import { formatTimeMMSS } from '@bitcobblers/wod-wiki-engine';
import { TimerControls, TimerHero, useTimerSwipeGestures } from './TimerCore';
import type { TimerSurfaceProps } from './MinimalTimerSurface';
import { TEST_IDS } from '@/lib/testIds';

export interface GeneralTimerSurfaceProps extends TimerSurfaceProps {
  /** Workout title shown in the top bar (hidden when unknown) */
  workoutTitle?: string;
  /** Optional protocol format badge (e.g. "3 Rounds", "20:00 AMRAP") */
  workoutFormat?: string;
  /** Optional live-metric prompt row rendered under the top bar */
  promptRow?: React.ReactNode;
  /** Show passive Cast/Audio status icons (TV receiver only; off on browser hosts) */
  showReceiverIndicators?: boolean;
  /** Visual opacity fade for passive TV idle while keeping focusable buttons mounted */
  controlsIdleHidden?: boolean;
  /** Omit the Stop/Pause/Next control triad (e.g. during Ready-to-Start phase) */
  hideControls?: boolean;
  /** Omit only Next + caption from the triad (floating Next card owns Next). */
  hideNextControl?: boolean;
  /** Optional header action slot (e.g. Coach iPad Stack & Splits drawer toggle) */
  headerActions?: React.ReactNode;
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
  controlsIdleHidden = false,
  hideControls = false,
  hideNextControl = false,
  headerActions,
  enableGestures = false,
  getFocusProps,
}) => {
  const swipe = useTimerSwipeGestures(
    onNext,
    onStop,
    enableGestures,
    model.isNextDisabled,
  );

  return (
    <div
      className="@container flex h-full flex-col bg-background p-[3cqw_4cqw] text-foreground"
      onTouchStart={swipe.onTouchStart}
      onTouchMove={swipe.onTouchMove}
      onTouchEnd={swipe.onTouchEnd}
      data-testid={TEST_IDS.TIMER_SURFACE_GENERAL}
    >
      {/* Top bar: session + title + receiver indicators */}
      <div className="flex shrink-0 items-center gap-[1.4cqw]">
        <span className="flex items-center gap-[0.7cqw] font-mono text-[1.7cqw] text-muted-foreground tabular-nums">
          <Timer className="h-[1.9cqw] w-[1.9cqw]" />
          Session {formatTimeMMSS(model.sessionElapsedMs)}
        </span>
        {workoutTitle && (
          <span className="truncate text-[2cqw] font-semibold tracking-tight">{workoutTitle}</span>
        )}
        {workoutFormat && (
          <span className="rounded-full bg-muted px-[1cqw] py-[0.25cqw] font-mono text-[1.3cqw] text-muted-foreground">
            {workoutFormat}
          </span>
        )}
        {headerActions && <div className="ml-auto flex items-center gap-2">{headerActions}</div>}
        {showReceiverIndicators && !headerActions && (
          <span className="ml-auto flex items-center gap-[1.4cqw] text-muted-foreground">
            <Cast className="h-[2.4cqw] w-[2.4cqw]" aria-hidden="true" />
            <Volume2 className="h-[2.4cqw] w-[2.4cqw]" aria-hidden="true" />
          </span>
        )}
      </div>

      {promptRow && <div className="shrink-0">{promptRow}</div>}

      <TimerHero
        model={model}
        onStart={onStart}
        onPause={onPause}
        size="tv"
        showChips
        getFocusProps={getFocusProps}
      />

      {!hideControls && (
        <div
          className={`shrink-0 transition-opacity duration-300 ${
            controlsIdleHidden ? 'pointer-events-none opacity-0' : 'opacity-100'
          }`}
        >
          <TimerControls
            model={model}
            onStart={onStart}
            onPause={onPause}
            onStop={onStop}
            onNext={onNext}
            size="tv"
            getFocusProps={getFocusProps}
            hideNextControl={hideNextControl}
          />
        </div>
      )}
    </div>
  );
};
