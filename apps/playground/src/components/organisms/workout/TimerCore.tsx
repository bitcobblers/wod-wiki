/**
 * TimerCore — shared hero + control cluster for Minimal (phone), tablet
 * General, and Chromecast TV (10-foot) surfaces.
 *
 * One core across tiers: hero clock (tap to pause), reserved label band,
 * secondary chips, and a unified bottom cluster of Stop / Pause + Next card.
 * The Next card always uses `NextCardButton` + `NextMetricLabels` so the
 * lookahead anatomy and placement match across every target.
 */

import React, { useCallback, useRef } from 'react';
import { Play, Pause, Square, Timer, Layers } from 'lucide-react';
import { formatTimeMMSS } from '@bitcobblers/wod-wiki-engine';
import { useOptionalScriptRuntime, useStackDisplayRows } from '@bitcobblers/wod-wiki-engine/react';
import { type ThemedMetricPresentationToken } from '@/components/metrics/presentation';
import { cn } from '@/lib/utils';
import type { FocusProps } from '@/hooks/useSpatialNavigation';
import { useAudio } from '@/contexts/AudioContext';
import type { AudioContextType } from '@/contexts/AudioContext';
import { TEST_IDS } from '@/lib/testIds';
import { FitArea, resolveActiveMetricTokenGroups } from '@/components/organisms/workout/TimerStackView';
import { NextCardButton } from './NextCardButton';
import { NextMetricLabels } from './NextMetricLabels';
import type { TimerSurfaceModel } from './useTimerSurfaceModel';
import { resolvePolarityVisuals, resolveTimerHeroLabels, TimerPolarityBadges } from './timerPolarityVisuals';

const formatTime = formatTimeMMSS;

export type TimerSurfaceSize = 'mobile' | 'tablet' | 'tv';

export interface TimerCoreControlProps {
  model: TimerSurfaceModel;
  onStart: () => void;
  onPause: () => void;
  onStop: () => void;
  onNext: () => void;
  getFocusProps?: (id: string) => FocusProps;
}

export interface TimerHeroProps {
  model: TimerSurfaceModel;
  onStart: () => void;
  onPause: () => void;
  /** mobile: phone sizing; tablet: rem-based tablet density; tv: 10-foot sizing. */
  size: TimerSurfaceSize;
  /** Show secondary timer + round chips (Minimal passes false). */
  showChips: boolean;
  getFocusProps?: (id: string) => FocusProps;
}

type HeroLabels = ReturnType<typeof resolveTimerHeroLabels>;

const HeroLabelFallback: React.FC<{ heroLabels: HeroLabels; size?: TimerSurfaceSize }> = ({
  heroLabels,
  size = 'mobile',
}) => {
  const isTv = size === 'tv';
  const isTablet = size === 'tablet';
  return (
    <div className="flex min-h-[64px] w-full items-center justify-center overflow-hidden">
      <FitArea>
        {heroLabels.isPeerGroup ? (
          <div className={cn('flex flex-wrap items-center justify-center', isTv ? 'gap-[0.8cqw]' : 'gap-2')}>
            {[heroLabels.heading, ...heroLabels.subLines]
              .filter((line): line is string => Boolean(line))
              .map((line, i) => (
                <span
                  key={i}
                  className={cn(
                    'whitespace-nowrap rounded-md border border-border/65 bg-muted/40 font-semibold tracking-tight text-foreground',
                    isTv ? 'px-[1.2cqw] py-[0.4cqw] text-[2cqw]' : isTablet ? 'px-4 py-1.5 text-lg' : 'px-3 py-1 text-sm',
                  )}
                >
                  {line}
                </span>
              ))}
          </div>
        ) : (
          <div className="flex flex-col items-center">
            {heroLabels.heading && (
              <h2
                className={cn(
                  'font-semibold tracking-tight text-foreground',
                  isTv ? 'text-[3.2cqw]' : isTablet ? 'text-3xl' : 'text-xl',
                )}
              >
                {heroLabels.heading}
              </h2>
            )}
            {heroLabels.subLines.length > 0 && (
              <div className={cn(isTv ? 'mt-[0.4cqw] space-y-[0.3cqw]' : 'mt-1 space-y-0.5')}>
                {heroLabels.subLines.map((line, i) => (
                  <p
                    key={i}
                    className={cn(
                      'text-muted-foreground',
                      isTv ? 'text-[1.9cqw]' : isTablet ? 'text-base' : 'text-sm',
                    )}
                  >
                    {line}
                  </p>
                ))}
              </div>
            )}
          </div>
        )}
      </FitArea>
    </div>
  );
};

const RuntimeMobileHeroGroups: React.FC<{ heroLabels: HeroLabels; roundLabel?: string }> = ({ heroLabels, roundLabel }) => {
  const stackItems = useStackDisplayRows();
  const groups = resolveActiveMetricTokenGroups(stackItems);
  if (groups.length === 0) return <HeroLabelFallback heroLabels={heroLabels} />;
  return (
    <div className="mx-auto flex w-fit max-w-full flex-col items-center gap-1.5 py-1 text-left">
      {roundLabel && (
        <div aria-label={roundLabel} className="inline-flex items-center gap-1.5 rounded-lg border border-metric-rounds/40 bg-metric-rounds/15 px-2.5 py-1 text-metric-rounds">
          <Layers className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="font-mono text-xs font-bold tabular-nums leading-none">{roundLabel}</span>
        </div>
      )}
      <div role="group" aria-label={heroLabels.heading} className="flex flex-col items-stretch gap-1">
        {groups.map((rowTokens: ThemedMetricPresentationToken[], rowIdx: number) => (
          <div key={rowIdx} className="flex flex-wrap items-center justify-start gap-1">
            {rowIdx > 0 && (
              <span className="inline-flex w-4 shrink-0 items-center justify-center font-mono text-xs font-bold text-muted-foreground" aria-hidden="true">
                +
              </span>
            )}
            {rowTokens.map((token, idx) => (
              <span
                key={idx}
                title={token.tooltip}
                className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-2 py-1 font-mono text-xs font-bold tabular-nums leading-tight', token.colorClasses)}
              >
                {token.icon && <span className="text-xs leading-none" aria-hidden="true">{token.icon}</span>}
                <span>{token.label}</span>
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
};

const MobileHeroLabelBand: React.FC<{ heroLabels: HeroLabels; roundLabel?: string; size: TimerSurfaceSize }> = ({
  heroLabels,
  roundLabel,
  size,
}) => {
  const contextRuntime = useOptionalScriptRuntime();
  if (!contextRuntime || size !== 'mobile') {
    return <HeroLabelFallback heroLabels={heroLabels} size={size} />;
  }
  return <RuntimeMobileHeroGroups heroLabels={heroLabels} roundLabel={roundLabel} />;
};

const useClickAudio = (): AudioContextType | null => {
  let audio: AudioContextType | null = null;
  try {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    audio = useAudio();
  } catch { /* ignore if provider missing */ }
  return audio;
};

/** Skip-attempt flash bubble, anchored above the hero. */
const SkipFlash: React.FC<{ model: TimerSurfaceModel }> = ({ model }) => {
  if (!model.skipFlash) return null;
  return (
    <div
      key={model.skipFlashKey}
      className="timer-surface-flash absolute -top-2 left-1/2 z-20 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-full border border-signal-caution bg-card px-4 py-1.5 text-sm font-semibold text-foreground shadow-md pointer-events-none"
      role="status"
      aria-live="polite"
    >
      Timer can&#39;t be skipped!
    </div>
  );
};

/**
 * TimerHero — reserved label band, hero clock (tap to pause), chips band.
 * `size="tv"` uses container-query units; the host must set
 * `container-type: inline-size` (Tailwind `@container`).
 */
export const TimerHero: React.FC<TimerHeroProps> = ({
  model,
  onStart,
  onPause,
  size,
  showChips,
  getFocusProps,
}) => {
  const audio = useClickAudio();

  const handleStart = useCallback(() => {
    audio?.playClick();
    onStart();
  }, [audio, onStart]);

  const handlePause = useCallback(() => {
    audio?.playClick();
    onPause();
  }, [audio, onPause]);

  const { isRunning, isPaused } = model;
  const primaryControlLabel = isPaused ? 'Continue' : isRunning ? 'Pause' : 'Start';
  const handleClockClick = isPaused ? handleStart : isRunning ? handlePause : handleStart;

  const isTv = size === 'tv';
  const isTablet = size === 'tablet';
  const polarityVisuals = resolvePolarityVisuals(model.polarity);
  const heroLabels = resolveTimerHeroLabels({
    mainLabel: model.mainLabel,
    subLabels: model.subLabels,
    roundLabel: model.roundLabel,
    badgeLabel: polarityVisuals.badgeLabel,
    showRoundChipBand: showChips,
  });

  return (
    <div className="relative flex min-h-0 w-full flex-1 flex-col items-center justify-center overflow-hidden text-center">
      <SkipFlash model={model} />

      <div
        className={cn(
          'flex min-h-0 w-full flex-col items-center justify-center px-2 py-1',
          polarityVisuals.containerTintClassName,
          isTv ? 'gap-[1cqw] py-[1cqw]' : isTablet ? 'gap-3 py-4' : 'gap-2',
        )}
      >
        {(!heroLabels.badgeRedundant || model.isRequiredLockActive) && (
          <TimerPolarityBadges
            size={isTv ? 'tv' : 'default'}
            polarityVisuals={heroLabels.badgeRedundant ? { ...polarityVisuals, badgeLabel: null } : polarityVisuals}
            isRequiredLockActive={model.isRequiredLockActive}
          />
        )}

        {/* Label band — reserved height on every size, FitArea bounds content */}
        <div
          className={cn(
            'flex w-full items-center justify-center overflow-hidden',
            isTv ? 'h-[7.4cqw]' : isTablet ? 'h-24' : 'h-16',
          )}
        >
          {size === 'mobile' ? (
            <FitArea>
              <MobileHeroLabelBand heroLabels={heroLabels} roundLabel={model.roundLabel} size={size} />
            </FitArea>
          ) : (
            <HeroLabelFallback heroLabels={heroLabels} size={size} />
          )}
        </div>

        {/* Hero clock — shrink-0 prevents flex compression of digit band */}
        <button
          type="button"
          onClick={handleClockClick}
          {...(isTv || !getFocusProps ? {} : getFocusProps('timer-main'))}
          className={cn(
            'group relative z-10 flex min-h-[56px] w-full shrink-0 items-center justify-center focus:outline-none focus-visible:outline-2 focus-visible:outline-ring',
          )}
          aria-label={primaryControlLabel}
          title={primaryControlLabel}
        >
          <FitArea>
            <span
              className={cn(
                'block font-mono font-bold leading-none tracking-tight tabular-nums',
                polarityVisuals.digitClassName,
                isTv ? 'text-[12.5cqw]' : isTablet ? 'text-8xl' : 'text-[20cqw]',
              )}
              role="timer"
              aria-live="polite"
              aria-atomic="true"
              data-testid={TEST_IDS.TIMER_DISPLAY}
            >
              {formatTime(model.displayMs)}
            </span>
          </FitArea>
        </button>

        {/* Secondary chips — auto height with minimum band so pills never compress */}
        {showChips && (
          <div
            className={cn(
              'flex w-full flex-wrap items-center justify-center',
              isTv ? 'min-h-14 gap-[1cqw]' : isTablet ? 'min-h-11 gap-2' : 'min-h-8 gap-2',
            )}
          >
            {model.secondaryTimers.map((st) => (
              <div
                key={st.id}
                className={cn(
                  'flex shrink-0 items-center rounded-lg border border-border bg-muted/40 text-muted-foreground',
                  isTv ? 'gap-3 px-5 py-2 text-[1.5cqw]' : 'gap-2 px-3 py-1.5 text-sm',
                )}
                role="timer"
                aria-label={`${st.label} ${formatTime(st.displayMs)}`}
                aria-atomic="true"
              >
                <Timer className={cn('shrink-0', isTv ? 'h-[1.8cqw] w-[1.8cqw]' : 'h-3.5 w-3.5')} aria-hidden="true" />
                <span className="max-w-[10em] truncate font-medium">{st.label}</span>
                <span className="font-mono font-semibold tabular-nums">{formatTime(st.displayMs)}</span>
              </div>
            ))}
            {heroLabels.roundChip && (
              <div
                className={cn(
                  'flex shrink-0 items-center rounded-lg border border-border bg-muted/40 text-muted-foreground',
                  isTv ? 'gap-3 px-5 py-2 text-[1.5cqw]' : 'gap-2 px-3 py-1.5 text-sm',
                )}
                aria-label={heroLabels.roundChip}
              >
                <Layers className={cn('shrink-0 text-metric-rounds', isTv ? 'h-[1.8cqw] w-[1.8cqw]' : 'h-3.5 w-3.5')} aria-hidden="true" />
                <span className="font-medium">{heroLabels.roundChip}</span>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export interface TimerControlsProps extends TimerCoreControlProps {
  size: TimerSurfaceSize;
  /** Omit Next from the cluster (e.g. ready gate renders one Start Workout CTA). */
  hideNextControl?: boolean;
}

/**
 * TimerControls — Stop + Pause/Start + Next card in one contiguous cluster on
 * tablet and TV, and Stop/Pause above the full-width Next card on Minimal phone.
 * All targets share `NextCardButton` so Next's bar and lookahead never diverge.
 */
export const TimerControls: React.FC<TimerControlsProps> = ({
  model,
  onStart,
  onPause,
  onStop,
  onNext,
  size,
  getFocusProps,
  hideNextControl = false,
}) => {
  const audio = useClickAudio();

  const { isRunning, isPaused, isNextDisabled } = model;
  const primaryControlLabel = isPaused ? 'Continue' : isRunning ? 'Pause' : 'Start';

  const handleStart = useCallback(() => {
    audio?.playClick();
    onStart();
  }, [audio, onStart]);

  const handlePause = useCallback(() => {
    audio?.playClick();
    onPause();
  }, [audio, onPause]);

  const handleStop = useCallback(() => {
    audio?.playClick();
    onStop();
  }, [audio, onStop]);

  const isTv = size === 'tv';
  const isTablet = size === 'tablet';

  const stopButton = (
    <button
      type="button"
      onClick={handleStop}
      {...(getFocusProps ? getFocusProps('btn-stop') : {})}
      className={cn(
        'tv-focusable group flex shrink-0 items-center justify-center border border-border bg-muted transition-colors hover:bg-muted/80 active:scale-95 focus-visible:outline-2 focus-visible:outline-ring',
        isTv
          ? 'h-16 min-w-16 gap-3 rounded-2xl px-6'
          : isTablet
            ? 'h-12 gap-2 rounded-xl px-4'
            : 'min-h-12 min-w-12 gap-1.5 rounded-full px-3',
      )}
      aria-label="Stop Session"
      title="Stop Session"
      data-testid={TEST_IDS.TIMER_STOP_SESSION}
    >
      <Square aria-hidden="true" className={cn('shrink-0 text-foreground group-hover:text-destructive', isTv ? 'h-5 w-5' : 'h-4 w-4')} />
      <span className={isTv ? 'text-lg font-medium' : isTablet ? 'text-sm font-semibold' : 'text-xs font-medium'}>Stop</span>
    </button>
  );

  const pauseButton = (
    <button
      type="button"
      onClick={isPaused ? handleStart : isRunning ? handlePause : handleStart}
      {...(getFocusProps ? getFocusProps('btn-pause') : {})}
      className={cn(
        'flex shrink-0 items-center justify-center bg-primary text-primary-foreground transition-opacity hover:opacity-95 active:scale-95 focus-visible:outline-2 focus-visible:outline-ring',
        isTv
          ? 'h-20 min-w-20 gap-3 rounded-2xl px-7'
          : isTablet
            ? 'h-12 gap-2 rounded-xl px-5'
            : 'min-h-[54px] min-w-[54px] gap-1.5 rounded-full px-3.5',
      )}
      aria-label={primaryControlLabel}
      title={primaryControlLabel}
      data-testid={TEST_IDS.TIMER_PLAY_PAUSE}
    >
      {isPaused ? (
        <Play aria-hidden="true" className={isTv ? 'h-6 w-6 shrink-0' : 'h-5 w-5 shrink-0'} />
      ) : isRunning ? (
        <Pause aria-hidden="true" className={isTv ? 'h-6 w-6 shrink-0' : 'h-5 w-5 shrink-0'} />
      ) : (
        <Play aria-hidden="true" className={isTv ? 'h-6 w-6 shrink-0' : 'h-5 w-5 shrink-0'} />
      )}
      <span className={isTv ? 'text-xl font-semibold' : isTablet ? 'text-sm font-semibold' : 'text-xs font-semibold'}>{primaryControlLabel}</span>
    </button>
  );

  const nextCard = (
    <NextCardButton
      onNext={onNext}
      isNextPrimary={isRunning && !isPaused}
      isNextDisabled={isNextDisabled}
      isRequiredLockActive={model.isRequiredLockActive}
      skipFlash={model.skipFlash}
      skipFlashKey={model.skipFlashKey}
      getFocusProps={getFocusProps}
      size={isTv ? 'tv' : 'default'}
      labels={<NextMetricLabels fallbackLabel={model.upNext} size={isTv ? 'tv' : 'default'} />}
      labelsTestId={TEST_IDS.TIMER_UP_NEXT_CAPTION}
      className={cn(
        'shrink-0',
        isTv ? 'w-80' : isTablet ? 'w-72 max-w-full' : 'w-full',
      )}
    />
  );

  if (hideNextControl) {
    return (
      <div className={cn('flex items-center justify-center', isTv ? 'gap-5' : 'gap-3')}>
        {stopButton}
        {pauseButton}
      </div>
    );
  }

  if (!isTv && !isTablet) {
    return (
      <div className="flex w-full min-w-0 flex-col gap-2.5">
        <div className="flex min-w-0 items-center justify-center gap-3">
          {stopButton}
          {pauseButton}
        </div>
        {nextCard}
      </div>
    );
  }

  return (
    <div
      className={cn(
        'flex w-full items-center justify-center',
        isTv ? 'gap-6' : 'flex-wrap gap-4 px-4 pb-1',
      )}
    >
      {stopButton}
      {pauseButton}
      {nextCard}
    </div>
  );
};

// ── Swipe gestures (mobile): left = Next, right = Stop ────────────────

export interface SwipeHandlers {
  onTouchStart: (e: React.TouchEvent) => void;
  onTouchMove: (e: React.TouchEvent) => void;
  onTouchEnd: () => void;
}

export function useTimerSwipeGestures(
  onNext: () => void,
  onStop: () => void,
  enabled: boolean,
  isNextDisabled: boolean,
): SwipeHandlers {
  const touchStart = useRef<number | null>(null);
  const touchEnd = useRef<number | null>(null);
  const minSwipeDistance = 50;
  const callbacks = useRef({ onNext, onStop, isNextDisabled });
  callbacks.current = { onNext, onStop, isNextDisabled };

  const onTouchStart = useCallback((e: React.TouchEvent) => {
    touchEnd.current = null;
    touchStart.current = e.targetTouches[0].clientX;
  }, []);

  const onTouchMove = useCallback((e: React.TouchEvent) => {
    touchEnd.current = e.targetTouches[0].clientX;
  }, []);

  const onTouchEnd = useCallback(() => {
    const { onNext: next, onStop: stop, isNextDisabled: disabled } = callbacks.current;
    if (!enabled || !touchStart.current || !touchEnd.current) return;

    const distance = touchStart.current - touchEnd.current;
    const activeEl = document.activeElement;
    const isTyping =
      activeEl &&
      (activeEl.tagName === 'INPUT' ||
        activeEl.tagName === 'TEXTAREA' ||
        (activeEl as HTMLElement).isContentEditable);

    if (!isTyping) {
      if (distance > minSwipeDistance) {
        if (!disabled) next();
      } else if (distance < -minSwipeDistance) {
        stop();
      }
    }

    touchStart.current = null;
    touchEnd.current = null;
  }, [enabled]);

  return { onTouchStart, onTouchMove, onTouchEnd };
}
