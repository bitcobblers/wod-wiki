/**
 * TimerCore — shared hero + control triad for the Minimal and General
 * timer surfaces.
 *
 * Design: Kimi_Agent_WOD Timer UI Prototypes/app/index.html. Every tier
 * keeps one shared core: the hero clock (tap to pause), the Stop / Pause /
 * Next triad, and an up-next line attached to the Next button. Only chrome
 * changes between tiers — this component is that core; surfaces add their
 * own chrome (status strip / TV top bar).
 *
 * Layout-stability contract (same as TimerStackView): label band, chips
 * band and caption reserve fixed geometry in every state, and FitArea
 * scales content, so segment swaps never shift the clock or controls.
 */

import React, { useCallback, useMemo, useRef } from 'react';
import { Play, Pause, SkipForward, Square, Timer, Layers, Lock } from 'lucide-react';
import { formatTimeMMSS } from '@bitcobblers/wod-wiki-engine';
import { useNextPreview, useOptionalScriptRuntime, useStackDisplayRows } from '@bitcobblers/wod-wiki-engine/react';
import { presentThemedGroup, type ThemedMetricPresentationToken } from '@/components/metrics/presentation';
import { cn } from '@/lib/utils';
import type { FocusProps } from '@/hooks/useSpatialNavigation';
import { useAudio } from '@/contexts/AudioContext';
import type { AudioContextType } from '@/contexts/AudioContext';
import { TEST_IDS } from '@/lib/testIds';
import { FitArea, resolveActiveMetricTokenGroups } from '@/components/organisms/workout/TimerStackView';
import { groupNextStatementMetrics } from './SessionNextCard';
import type { TimerSurfaceModel } from './useTimerSurfaceModel';
import { resolvePolarityVisuals, resolveTimerHeroLabels, TimerPolarityBadges } from './timerPolarityVisuals';

const formatTime = formatTimeMMSS;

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
  /** mobile: phone-size type and chips hidden. tv: container-query sizing. */
  size: 'mobile' | 'tv';
  /** General tier shows secondary chips; Minimal never does */
  showChips: boolean;
  getFocusProps?: (id: string) => FocusProps;
}

type HeroLabels = ReturnType<typeof resolveTimerHeroLabels>;

const HeroLabelFallback: React.FC<{ heroLabels: HeroLabels }> = ({ heroLabels }) => (
  <div className="flex min-h-[72px] w-full items-center justify-center overflow-hidden">
    <FitArea>
      {heroLabels.isPeerGroup ? (
        <div className="flex flex-wrap items-center justify-center gap-2">
          {[heroLabels.heading, ...heroLabels.subLines]
            .filter((line): line is string => Boolean(line))
            .map((line, i) => (
              <span key={i} className="rounded-md border border-border/65 bg-muted/40 px-3 py-1 text-sm font-semibold tracking-tight text-foreground whitespace-nowrap">
                {line}
              </span>
            ))}
        </div>
      ) : (
        <div className="flex flex-col items-center">
          {heroLabels.heading && (
            <h2 className="text-xl font-semibold tracking-tight text-foreground">{heroLabels.heading}</h2>
          )}
          {heroLabels.subLines.length > 0 && (
            <div className="mt-1 space-y-0.5">
              {heroLabels.subLines.map((line, i) => (
                <p key={i} className="text-[13.5px] text-muted-foreground">{line}</p>
              ))}
            </div>
          )}
        </div>
      )}
    </FitArea>
  </div>
);

const RuntimeMobileHeroGroups: React.FC<{ heroLabels: HeroLabels; roundLabel?: string }> = ({ heroLabels, roundLabel }) => {
  const stackItems = useStackDisplayRows();
  const groups = resolveActiveMetricTokenGroups(stackItems);
  if (groups.length === 0) return <HeroLabelFallback heroLabels={heroLabels} />;
  return (
    <div className="mx-auto flex w-fit max-w-full flex-col items-start gap-1.5 py-1 text-left">
      {roundLabel && (
        <div aria-label={roundLabel} className="inline-flex items-center gap-1.5 rounded-lg border border-metric-rounds/40 bg-metric-rounds/15 px-2 py-1 text-metric-rounds">
          <Layers className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="font-mono text-xs font-bold tabular-nums leading-none">{roundLabel}</span>
        </div>
      )}
      <div role="group" aria-label={heroLabels.heading} className="flex flex-col items-stretch gap-1">
        {groups.map((rowTokens: ThemedMetricPresentationToken[], rowIdx: number) => (
          <div key={rowIdx} className="flex flex-wrap items-center justify-start gap-1">
            <span className="inline-flex w-4 shrink-0 items-center justify-center font-mono text-xs font-bold text-muted-foreground" aria-hidden="true">
              {rowIdx > 0 ? '+' : ''}
            </span>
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

const MobileHeroLabelBand: React.FC<{ heroLabels: HeroLabels; roundLabel?: string }> = ({ heroLabels, roundLabel }) => {
  const runtime = useOptionalScriptRuntime();
  if (!runtime) return <HeroLabelFallback heroLabels={heroLabels} />;
  return <RuntimeMobileHeroGroups heroLabels={heroLabels} roundLabel={roundLabel} />;
};

const FallbackNextCaption: React.FC<{ label?: string | null }> = ({ label }) => (
  <span>
    {label ? <>Up next: <b className="font-semibold text-foreground">{label}</b></> : null}
  </span>
);

const RuntimeNextLabelGroups: React.FC<{ fallbackLabel?: string | null }> = ({ fallbackLabel }) => {
  const preview = useNextPreview();
  const groups = useMemo(
    () => (preview
      ? groupNextStatementMetrics([...preview.metrics])
          .map((row) => presentThemedGroup(row, 'runtime-badge').filter((t) => t.visible && t.renderKind !== 'comment'))
          .filter((row) => row.length > 0)
      : []),
    [preview],
  );
  if (groups.length === 0) return <FallbackNextCaption label={fallbackLabel} />;
  return (
    <>
      {groups.map((rowTokens, rowIdx) => (
        <span key={rowIdx} className="flex flex-wrap items-center justify-start gap-1">
          <span className="inline-flex w-4 shrink-0 items-center justify-center font-mono text-xs font-bold text-muted-foreground" aria-hidden="true">
            {rowIdx > 0 ? '+' : ''}
          </span>
          {rowTokens.map((token, idx) => (
            <span
              key={idx}
              title={token.tooltip}
              className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-2 py-0.5 font-mono text-xs font-semibold tabular-nums leading-tight', token.colorClasses)}
            >
              {token.icon && <span className="text-xs leading-none" aria-hidden="true">{token.icon}</span>}
              <span>{token.label}</span>
            </span>
          ))}
        </span>
      ))}
    </>
  );
};

const MobileNextLabelContent: React.FC<{ fallbackLabel?: string | null }> = ({ fallbackLabel }) => {
  const runtime = useOptionalScriptRuntime();
  if (!runtime) return <FallbackNextCaption label={fallbackLabel} />;
  return <RuntimeNextLabelGroups fallbackLabel={fallbackLabel} />;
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
      className="timer-surface-flash absolute -top-2 left-1/2 z-20 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-full bg-signal-caution px-4 py-1.5 text-sm font-semibold text-white shadow-lg pointer-events-none"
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

      {/* Centered group — prototype tiers 1/2 read label, clock and chips as
          one unit in the middle of the hero, not as bands spanning it. The
          label band reserves two sub-lines of height (FitArea shrinks longer
          content) so segment swaps never move the clock. */}
      <div className={`flex min-h-0 w-full flex-col items-center justify-center px-2 py-1 ${polarityVisuals.containerTintClassName} ${isTv ? 'gap-[1.2cqw]' : 'gap-2'}`}>
      {(!heroLabels.badgeRedundant || model.isRequiredLockActive) && (
        <TimerPolarityBadges
          polarityVisuals={heroLabels.badgeRedundant ? { ...polarityVisuals, badgeLabel: null } : polarityVisuals}
          isRequiredLockActive={model.isRequiredLockActive}
        />
      )}
      {/* Label band — reserved height, FitArea scales content */}
      {size === 'mobile' ? (
        <div className="flex w-full items-center justify-center py-0.5">
          <MobileHeroLabelBand heroLabels={heroLabels} roundLabel={model.roundLabel} />
        </div>
      ) : (
      <div className={`flex w-full items-center justify-center overflow-hidden ${isTv ? 'h-[8.6cqw]' : 'h-[72px]'}`}>
        <FitArea>
          {heroLabels.isPeerGroup ? (
            <div className={`flex flex-wrap items-center justify-center ${isTv ? 'gap-[0.8cqw]' : 'gap-2'}`}>
              {[heroLabels.heading, ...heroLabels.subLines]
                .filter((line): line is string => Boolean(line))
                .map((line, i) => (
                  <span
                    key={i}
                    className={`rounded-md border border-border/65 bg-muted/40 font-semibold tracking-tight text-foreground whitespace-nowrap ${isTv ? 'px-[1.2cqw] py-[0.4cqw] text-[2cqw]' : 'px-3 py-1 text-sm'}`}
                  >
                    {line}
                  </span>
                ))}
            </div>
          ) : (
            <>
              {heroLabels.heading && (
                <h2 className={`font-semibold tracking-tight text-foreground ${isTv ? 'text-[3.4cqw]' : 'text-xl'}`}>
                  {heroLabels.heading}
                </h2>
              )}
              {heroLabels.subLines.length > 0 && (
                <div className={`${isTv ? 'mt-[0.6cqw] space-y-[0.4cqw]' : 'mt-1 space-y-0.5'}`}>
                  {heroLabels.subLines.map((line, i) => (
                    <p key={i} className={`text-muted-foreground ${isTv ? 'text-[2cqw]' : 'text-[13.5px]'}`}>
                      {line}
                    </p>
                  ))}
                </div>
              )}
            </>
          )}
        </FitArea>
      </div>
      )}

      {/* Hero clock — tap/click to pause/resume/start (TV excludes clock digit from D-pad ring so arrow keys stay on controls) */}
      <button
        type="button"
        onClick={handleClockClick}
        {...(isTv || !getFocusProps ? {} : getFocusProps('timer-main'))}
        className={`${isTv ? '' : 'tv-focusable '}group relative z-10 flex min-h-[48px] w-full items-center justify-center focus:outline-none`}
        aria-label={primaryControlLabel}
        title={primaryControlLabel}
      >
        <FitArea>
          <span
            className={`block font-mono font-bold leading-none tracking-tighter tabular-nums ${polarityVisuals.digitClassName} ${isTv ? 'text-[13cqw]' : 'text-[21cqw]'}`}
            role="timer"
            aria-live="polite"
            aria-atomic="true"
            data-testid={TEST_IDS.TIMER_DISPLAY}
          >
            {formatTime(model.displayMs)}
          </span>
        </FitArea>
      </button>

      {/* Secondary chips band — collapses on Minimal when showChips is false */}
      {showChips && (model.secondaryTimers.length > 0 || Boolean(heroLabels.roundChip)) && (
        <div className={`flex w-full items-center justify-center overflow-hidden ${isTv ? 'h-[4.4cqw]' : 'h-8'}`}>
          <div className={`flex items-center justify-center ${isTv ? 'gap-[1cqw]' : 'gap-2'}`}>
            {model.secondaryTimers.map(st => (
              <div
                key={st.id}
                className={`flex items-center gap-[0.6em] rounded-lg border border-border bg-muted/40 text-muted-foreground ${isTv ? 'px-[1.4cqw] py-[0.8cqw] text-[1.7cqw]' : 'px-2.5 py-1.5 text-xs'}`}
                role="timer"
                aria-label={`${st.label} ${formatTime(st.displayMs)}`}
                aria-atomic="true"
              >
                <Timer className={`shrink-0 ${isTv ? 'w-[1.8cqw] h-[1.8cqw]' : 'w-3 h-3'}`} />
                <span className="max-w-[10em] truncate font-medium">{st.label}</span>
                <span className="font-mono font-semibold tabular-nums">{formatTime(st.displayMs)}</span>
              </div>
            ))}
            {heroLabels.roundChip && (
              <div
                className={`flex items-center gap-[0.6em] rounded-lg border border-border bg-muted/40 text-muted-foreground ${isTv ? 'px-[1.4cqw] py-[0.8cqw] text-[1.7cqw]' : 'px-2.5 py-1.5 text-xs'}`}
                aria-label={heroLabels.roundChip}
              >
                <Layers className={`shrink-0 text-metric-rounds ${isTv ? 'w-[1.8cqw] h-[1.8cqw]' : 'w-3 h-3'}`} />
                <span className="font-medium">{heroLabels.roundChip}</span>
              </div>
            )}
          </div>
        </div>
      )}
      </div>
    </div>
  );
};

export interface TimerControlsProps extends TimerCoreControlProps {
  size: 'mobile' | 'tv';
  /** Omit Next + caption from the control triad (e.g. when a floating Next card owns Next). */
  hideNextControl?: boolean;
}

/**
 * TimerControls — the Stop / Pause / Next triad with the up-next caption
 * welded to the Next button (design: "one glance ties present to future").
 * Mobile arranges stop+pause beside a full-width Next pill; TV keeps the
 * caption above a Pause/Next pair at 10-foot scale.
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

  const handleNext = useCallback(() => {
    if (isNextDisabled) return;
    audio?.playClick();
    onNext();
  }, [audio, isNextDisabled, onNext]);

  const isTv = size === 'tv';

  const stopButton = (
    <button
      type="button"
      onClick={handleStop}
      {...(getFocusProps ? getFocusProps('btn-stop') : {})}
      className={`tv-focusable group flex shrink-0 items-center justify-center border border-border bg-muted transition-all active:scale-95 ${isTv ? 'h-[6cqw] min-w-[6cqw] gap-[0.8cqw] rounded-full px-[1.8cqw]' : 'min-h-12 min-w-12 gap-1.5 rounded-full px-3'}`}
      aria-label="Stop Session"
      title="Stop Session"
      data-testid={TEST_IDS.TIMER_STOP_SESSION}
    >
      <Square aria-hidden="true" className={`shrink-0 text-foreground transition-colors group-hover:text-destructive ${isTv ? 'h-[2cqw] w-[2cqw]' : 'h-[16px] w-[16px]'}`} />
      <span className={isTv ? 'text-[1.8cqw] font-medium' : 'text-xs font-medium'}>Stop</span>
    </button>
  );

  const pauseButton = (
    <button
      type="button"
      onClick={isPaused ? handleStart : isRunning ? handlePause : handleStart}
      {...(getFocusProps ? getFocusProps('btn-pause') : {})}
      className={`tv-focusable flex shrink-0 items-center justify-center bg-primary text-primary-foreground shadow-lg shadow-primary/20 transition-all active:scale-95 ${isTv ? 'h-[7cqw] min-w-[7cqw] gap-[0.8cqw] rounded-full px-[2.2cqw]' : 'min-h-[54px] min-w-[54px] gap-1.5 rounded-full px-3.5'}`}
      aria-label={primaryControlLabel}
      title={primaryControlLabel}
      data-testid={TEST_IDS.TIMER_PLAY_PAUSE}
    >
      {isPaused
        ? <Play aria-hidden="true" className={`shrink-0 ${isTv ? 'h-[2.4cqw] w-[2.4cqw]' : 'h-[18px] w-[18px]'}`} />
        : isRunning
          ? <Pause aria-hidden="true" className={`shrink-0 ${isTv ? 'h-[2.4cqw] w-[2.4cqw]' : 'h-[18px] w-[18px]'}`} />
          : <Play aria-hidden="true" className={`shrink-0 ${isTv ? 'h-[2.4cqw] w-[2.4cqw]' : 'h-[18px] w-[18px]'}`} />
      }
      <span className={isTv ? 'text-[2cqw] font-semibold' : 'text-xs font-semibold'}>{primaryControlLabel}</span>
    </button>
  );

  const nextButton = (
    <button
      type="button"
      onClick={handleNext}
      disabled={isNextDisabled}
      aria-disabled={isNextDisabled ? 'true' : undefined}
      {...(getFocusProps ? getFocusProps('btn-next') : {})}
      className={`tv-focusable flex shrink-0 items-center justify-center gap-2 bg-primary font-bold uppercase tracking-[0.12em] text-primary-foreground shadow-lg shadow-primary/20 transition-all active:scale-[0.98] disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground disabled:shadow-none ${isTv ? 'h-[7cqw] rounded-[1.4cqw] px-[4cqw] text-[2.2cqw]' : 'min-h-[54px] h-[54px] w-full rounded-2xl text-[15px]'}`}
      aria-label="Next Block"
      title="Next Block"
      data-testid={TEST_IDS.TIMER_NEXT_BLOCK}
    >
      <span>Next</span>
      <SkipForward aria-hidden="true" className={isTv ? 'h-[2.4cqw] w-[2.4cqw]' : 'h-5 w-5'} />
    </button>
  );

  // Up-next caption — fixed-height line above the controls; on mobile it spans
  // the full footer width (right-aligned over Next) so longer movement labels
  // fit without clipping inside the narrow Next column (WW-127).
  const caption = (
    <p
      className={`block w-full min-w-0 truncate text-muted-foreground ${isTv ? 'pl-[0.4cqw] text-[1.8cqw]' : 'text-right text-xs'}`}
      data-testid={TEST_IDS.TIMER_UP_NEXT_CAPTION}
    >
      {model.upNext && (
        <>
          Up next: <b className="font-semibold text-foreground">{model.upNext}</b>
        </>
      )}
    </p>
  );

  if (!isTv) {
    return (
      <div className="flex w-full min-w-0 flex-col gap-2">
        <div className="flex min-w-0 items-center justify-center gap-3">
          {stopButton}
          {pauseButton}
        </div>
        <button
          type="button"
          onClick={handleNext}
          disabled={isNextDisabled}
          aria-disabled={isNextDisabled ? 'true' : undefined}
          {...(getFocusProps ? getFocusProps('btn-next') : {})}
          className={cn(
            'tv-focusable flex min-h-[54px] w-full flex-col overflow-hidden rounded-xl border text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-70',
            isRunning && !isPaused ? 'border-primary bg-card' : 'border-border bg-card',
          )}
          aria-label="Next Block"
          title="Next Block"
          data-testid={TEST_IDS.TIMER_NEXT_BLOCK}
        >
          <span
            className={cn(
              'flex h-11 w-full items-center justify-center gap-2 text-xs font-bold uppercase tracking-wider',
              isRunning && !isPaused ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground',
              model.isRequiredLockActive && 'bg-muted text-muted-foreground',
            )}
          >
            {isNextDisabled || model.isRequiredLockActive ? <Lock aria-hidden="true" className="size-4" /> : <SkipForward aria-hidden="true" className="size-4" />}
            <span>Next</span>
          </span>
          <span
            data-testid={TEST_IDS.TIMER_UP_NEXT_CAPTION}
            className="flex w-full min-w-0 flex-col items-stretch gap-1 truncate overflow-hidden border-t border-border/50 bg-card px-3 py-1.5 text-left"
          >
            <span className="flex w-full min-w-0 flex-col items-stretch gap-1">
              <MobileNextLabelContent fallbackLabel={model.upNext} />
            </span>
          </span>
        </button>
      </div>
    );
  }

  if (hideNextControl) {
    return (
      <div className="flex items-center justify-center gap-[2cqw]">
        {stopButton}
        {pauseButton}
      </div>
    );
  }

  return (
    <div className="flex items-end justify-center gap-[2cqw]">
      {stopButton}
      <div className="flex min-w-0 flex-col items-start gap-[1cqw]">
        {caption}
        <div className="flex items-center gap-[1.6cqw]">{pauseButton}{nextButton}</div>
      </div>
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
