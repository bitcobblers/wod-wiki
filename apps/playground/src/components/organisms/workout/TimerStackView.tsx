import React, { useMemo, useRef, useCallback, useLayoutEffect, useState } from 'react';
import { Play, Pause, SkipForward, Square, Timer, Layers, Lock } from 'lucide-react';
import { ITimerDisplayEntry, IDisplayCardEntry } from '@/clock/types/DisplayTypes';
import { formatTimeMMSS, type MetricContainer, type SessionVisualPolarity } from '@bitcobblers/wod-wiki-engine';
import { useNextPreview, useOptionalScriptRuntime } from '@bitcobblers/wod-wiki-engine/react';
import { presentThemedGroup, type ThemedMetricPresentationToken } from '@/components/metrics/presentation';
import { cn } from '@/lib/utils';
import type { FocusProps } from '@/hooks/useSpatialNavigation';
import { useAudio } from '@/contexts/AudioContext';
import type { AudioContextType } from '@/contexts/AudioContext';
import { usePanelSize } from '@/panels/panel-system/PanelSizeContext';
import { TEST_IDS } from '@/lib/testIds';
import { resolvePolarityVisuals, resolveTimerHeroLabels, TimerPolarityBadges } from './timerPolarityVisuals';

export interface TimerStackViewProps {
    elapsedMs: number;
    hasActiveBlock: boolean;
    onStart: () => void;
    onPause: () => void;
    onStop: () => void;
    onNext: () => void;
    isRunning: boolean;
    isPaused?: boolean;
    disableNext?: boolean;
    primaryTimer?: ITimerDisplayEntry;
    currentCard?: IDisplayCardEntry;
    compact?: boolean;
    subLabel?: string;
    subLabels?: string[];

    /** Map of all active timer states by block ID (ownerId) */
    timerStates?: Map<string, {
        elapsed: number;
        duration?: number;
        format: 'down' | 'up';
    }>;
    actions?: unknown[];
    onAction?: (eventName: string, payload?: unknown) => void;
    secondaryTimers?: ITimerDisplayEntry[];
    focusedBlockId?: string;
    stackItems?: unknown[];
    /** Spatial navigation focus props for TV remote support */
    getFocusProps?: (id: string) => FocusProps;
    /** Whether swipe gestures are enabled (e.g. only in 'track' view) */
    enableGestures?: boolean;
    /** When true, flash "Timer can't be skipped!" above the timer circle for 3 seconds */
    skipFlash?: boolean;
    /** Unique key incremented on each skip attempt to restart the animation */
    skipFlashKey?: number;
    /** Semantic state polarity shared with Minimal and General */
    polarity?: SessionVisualPolarity;
    /** Proactive read-side lock indicator for required countdowns */
    isRequiredLockActive?: boolean;
    /** Round position chip label (matching General) */
    roundLabel?: string;
    /** One-line lookahead welded above Next (matching Minimal & General) */
    upNext?: string | null;
    /** Render the Next card in the session panel instead of the timer controls row. */
    hideNextInControls?: boolean;
}

const formatTime = formatTimeMMSS;

/** Colored next-round metric label chips listed on top of the Next card. */
const NextCardMetricLabels: React.FC<{ fallbackLabel?: string | null }> = ({ fallbackLabel }) => {
    const preview = useNextPreview();
    const tokens = useMemo(
        () => (preview
            ? presentThemedGroup([...preview.metrics], 'runtime-badge').filter((t) => t.visible && t.renderKind !== 'comment')
            : []),
        [preview],
    );

    if (tokens.length === 0) {
        return fallbackLabel
            ? <span className="text-xs font-semibold text-foreground">{fallbackLabel}</span>
            : null;
    }

    return (
        <>
            {tokens.map((token, idx) => (
                <span
                    key={idx}
                    title={token.tooltip}
                    className={cn(
                        'inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border px-2 py-0.5 font-mono text-xs font-semibold tabular-nums leading-tight',
                        token.colorClasses,
                    )}
                >
                    {token.icon && <span className="text-xs leading-none" aria-hidden="true">{token.icon}</span>}
                    <span>{token.label}</span>
                </span>
            ))}
        </>
    );
};

interface StackMetricRowSource {
    isLeaf?: boolean;
    displayRows?: MetricContainer[];
}

export function resolveActiveMetricTokenGroups(stackItems: unknown[] | undefined): ThemedMetricPresentationToken[][] {
    if (!stackItems || stackItems.length === 0) return [];
    const entries = stackItems as StackMetricRowSource[];
    const leaf = entries.find((entry) => entry.isLeaf) ?? entries[entries.length - 1];
    if (!leaf?.displayRows) return [];
    return leaf.displayRows
        .map((row) => presentThemedGroup([...row], 'runtime-badge').filter((token) => token.visible))
        .filter((tokens) => tokens.length > 0);
}

export interface RoundLoopBadge {
    readonly key: string;
    readonly label: string;
    readonly current?: number;
    readonly total?: number;
}

interface StackRoundSource {
    readonly depth?: number;
    readonly block?: {
        readonly blockType?: string;
        readonly getMemoryByTag?: (tag: string) => Array<{
            readonly metrics?: Array<{
                readonly current?: unknown;
                readonly total?: unknown;
                readonly value?: unknown;
            }>;
        }>;
    };
}

function readEntryRoundProgress(entry: StackRoundSource): { current?: number; total?: number } | null {
    const mem = entry.block?.getMemoryByTag?.('round')?.[0]?.metrics?.[0];
    if (!mem) return null;
    const record = (mem.value && typeof mem.value === 'object' ? mem.value : mem) as {
        current?: unknown;
        total?: unknown;
    };
    const current = typeof record.current === 'number' ? record.current : undefined;
    const total = typeof record.total === 'number' ? record.total : undefined;
    if (current === undefined) return null;
    // WW-213: single-pass Group wrapper with synthetic totalRounds=1 is not a loop.
    if ((entry.block?.blockType === 'Group' || entry.block?.blockType === 'SessionRoot') && total === 1) return null;
    if (entry.block?.blockType === 'SessionRoot') return null;
    return { current, total };
}

/** Enclosing loops ordered outermost -> innermost so nested loops tack on predictably. */
function resolveRoundLoops(stackItems: unknown[] | undefined, fallbackLabel?: string): RoundLoopBadge[] {
    if (stackItems && stackItems.length > 0) {
        const candidates = stackItems
            .map((item) => ({ item: item as StackRoundSource, progress: readEntryRoundProgress(item as StackRoundSource) }))
            .filter((entry): entry is { item: StackRoundSource; progress: { current?: number; total?: number } } => entry.progress !== null);
        const hasMultiLoop = candidates.some((entry) => entry.progress.total !== 1);
        const loops = candidates
            .filter((entry) => !hasMultiLoop || entry.progress.total !== 1)
            .sort((a, b) => (a.item.depth ?? 0) - (b.item.depth ?? 0))
            .filter((entry, idx, arr) => {
                const label = entry.progress.total !== undefined
                    ? `Round ${entry.progress.current} of ${entry.progress.total}`
                    : `Round ${entry.progress.current}`;
                return arr.findIndex((other) => {
                    const otherLabel = other.progress.total !== undefined
                        ? `Round ${other.progress.current} of ${other.progress.total}`
                        : `Round ${other.progress.current}`;
                    return otherLabel === label;
                }) === idx;
            })
            .map(({ item, progress }, idx) => ({
                key: `loop-${item.depth ?? idx}-${progress.current}-${progress.total ?? 'x'}`,
                current: progress.current,
                total: progress.total,
                label: progress.total !== undefined
                    ? `Round ${progress.current} of ${progress.total}`
                    : `Round ${progress.current}`,
            }));
        if (loops.length > 0) return loops;
    }
    if (!fallbackLabel) return [];
    const match = /^(.*?)\s*(\d+)\s*(?:of\s*(\d+))?\s*$/i.exec(fallbackLabel.trim());
    const current = match && match[2] ? Number(match[2]) : undefined;
    const total = match && match[3] ? Number(match[3]) : undefined;
    return [{ key: 'fallback-round', label: fallbackLabel, current, total }];
}

export function getPrimaryTimerFontSizePx(panelWidth: number, compact: boolean, panelHeight = 0): number {
    const width = panelWidth > 0 ? panelWidth : 800;

    // Five clock characters must fit the measured panel width.
    const widthFit = compact
        ? Math.min(Math.max(width * 0.23, 64), 96, width * 0.28)
        : Math.min(Math.max(width * 0.18, 128), 320, width * 0.3);

    // FitArea trims the remaining band after fixed labels and controls.
    if (panelHeight > 0) {
        const reservedChromePx = compact ? 120 : panelHeight < 560 ? 240 : 400;
        return Math.round(Math.min(widthFit, Math.max(44, panelHeight - reservedChromePx)));
    }

    return Math.round(widthFit);
}

/**
 * FitArea — scales its content to fit the fixed-height band it lives in.
 *
 * Layout stability contract: the clock and controls must never move when
 * label lines change (segment swaps, round counters, grouped statement
 * rows, long effort names). FitArea measures its content against the band
 * and applies a transform scale — transforms don't affect flow, so the
 * band's geometry (and everything anchored around it) stays constant.
 */
export const FitArea: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const outerRef = useRef<HTMLDivElement>(null);
    const innerRef = useRef<HTMLDivElement>(null);
    const [scale, setScale] = useState(1);

    useLayoutEffect(() => {
        const outer = outerRef.current;
        const inner = innerRef.current;
        if (!outer || !inner) return;
        const measure = () => {
            const next = Math.min(
                1,
                outer.clientWidth / Math.max(inner.scrollWidth, 1),
                outer.clientHeight / Math.max(inner.scrollHeight, 1),
            );
            setScale(Number.isFinite(next) ? Math.max(0, next) : 0);
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(outer);
        observer.observe(inner);
        return () => observer.disconnect();
    }, []);

    return (
        <div ref={outerRef} className="flex h-full min-h-0 w-full items-center justify-center">
            <div
                ref={innerRef}
                className="shrink-0 text-center"
                style={{ transform: `scale(${scale})`, transformOrigin: 'center center' }}
            >
                {children}
            </div>
        </div>
    );
};

export const TimerStackView: React.FC<TimerStackViewProps> = ({
    onStart,
    onPause,
    onStop,
    onNext,
    isRunning,
    isPaused = false,
    disableNext,
    primaryTimer,
    compact = false,
    subLabel,
    subLabels,
    secondaryTimers,

    timerStates,
    getFocusProps,
    enableGestures = true,
    skipFlash = false,
    skipFlashKey = 0,
    polarity,
    isRequiredLockActive = false,
    roundLabel,
    upNext,
    stackItems,
    hideNextInControls = false,
}) => {
    const polarityVisuals = resolvePolarityVisuals(polarity);
    const { width: panelWidth, height: panelHeight, isShort: panelIsShort } = usePanelSize();

    let audio: AudioContextType | null = null;
    try {
        // eslint-disable-next-line react-hooks/rules-of-hooks
        audio = useAudio();
    } catch { /* ignore if provider missing */ }

    // Very short hosts fit clock and controls side by side instead of vertically.
    const tight = panelHeight > 0 && panelHeight < 200;

    // Tight hosts need 48px controls even if the context's short flag is false.
    const dense = compact || panelIsShort || tight;

    const primaryTimerFontSizePx = useMemo(
        () => getPrimaryTimerFontSizePx(panelWidth, compact, panelHeight),
        [panelWidth, panelHeight, compact],
    );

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

    const isNextDisabled = disableNext ?? isPaused;
    const primaryControlLabel = isPaused ? 'Continue' : isRunning ? 'Pause' : 'Start';
    // Pre-start: session not yet started. Start is the primary CTA; Next Block demotes to secondary.

    const handleNext = useCallback(() => {
        if (isNextDisabled) return;
        audio?.playClick();
        onNext();
    }, [audio, isNextDisabled, onNext]);

    // --- Swipe Gesture Logic ---
    const touchStart = useRef<number | null>(null);
    const touchEnd = useRef<number | null>(null);
    const minSwipeDistance = 50;

    const onTouchStart = (e: React.TouchEvent) => {
        touchEnd.current = null;
        touchStart.current = e.targetTouches[0].clientX;
    };

    const onTouchMove = (e: React.TouchEvent) => {
        touchEnd.current = e.targetTouches[0].clientX;
    };

    const onTouchEnd = useCallback(() => {
        if (!enableGestures || !touchStart.current || !touchEnd.current) return;
        
        const distance = touchStart.current - touchEnd.current;
        const isLeftSwipe = distance > minSwipeDistance;
        const isRightSwipe = distance < -minSwipeDistance;

        // Don't trigger if user is typing
        const activeEl = document.activeElement;
        const isTyping = activeEl && (
            activeEl.tagName === 'INPUT' || 
            activeEl.tagName === 'TEXTAREA' || 
            (activeEl as HTMLElement).isContentEditable
        );

        if (!isTyping) {
            if (isLeftSwipe) {
                if (isNextDisabled) return;
                console.log('Swipe Left -> Next');
                handleNext();
            } else if (isRightSwipe) {
                console.log('Swipe Right -> Stop');
                handleStop();
            }
        }
        
        touchStart.current = null;
        touchEnd.current = null;
    }, [enableGestures, handleNext, handleStop, isNextDisabled]);

    // Determine which timer is "Focused" for the big ring
    // Default to the primaryTimer (usually the leaf) if no focus override
    // If focusedBlockId is present, try to find that timer.
    const effectivePrimaryTimer = primaryTimer;

    // Calculate progress for the ring based on EFFECTIVE primary timer
    // We need the state for this timer.
    const effectiveTimerState = useMemo(() => {
        if (!effectivePrimaryTimer) return undefined;
        // Try to get from the passed `timerStates` map first for accuracy
        if (timerStates && timerStates.has(effectivePrimaryTimer.ownerId)) {
            return timerStates.get(effectivePrimaryTimer.ownerId);
        }
        // Fallback to timer entry data + global elapsed if it matches the 'active' one?
        // Logic: if effective is THE primary, use elapsedMs.
        return {
            elapsed: effectivePrimaryTimer.accumulatedMs || 0,
            duration: effectivePrimaryTimer.durationMs,
            format: effectivePrimaryTimer.format
        };
    }, [effectivePrimaryTimer, timerStates]);

    const displayTimeMs = useMemo(() => {
        if (!effectiveTimerState) return 0;
        if (effectiveTimerState.format === 'down' && effectiveTimerState.duration) {
            return Math.max(0, effectiveTimerState.duration - effectiveTimerState.elapsed);
        }
        return effectiveTimerState.elapsed;
    }, [effectiveTimerState]);

    // --- Secondary Timers ---
    // Compute live display values for each secondary timer, handling edge cases:
    // - missing timerStates entry → fallback to accumulatedMs
    // - countdown format → show remaining time (clamped to 0)
    // - null/undefined/empty secondaryTimers → hide section entirely
    const secondaryTimerData = useMemo(() => {
        if (!secondaryTimers || secondaryTimers.length === 0) return [];
        return secondaryTimers.map(st => {
            const state = timerStates?.get(st.ownerId);
            const elapsed = state?.elapsed ?? st.accumulatedMs ?? 0;
            const duration = state?.duration ?? st.durationMs;
            const format = state?.format ?? st.format ?? 'up';
            const displayMs = format === 'down' && duration
                ? Math.max(0, duration - elapsed)
                : elapsed;
            return {
                id: st.id,
                ownerId: st.ownerId,
                label: st.label || 'Timer',
                displayMs,
                format,
            };
        });
    }, [secondaryTimers, timerStates]);

    // Deduplicate context labels across all timer block types (work, rest, rounds)
    // so Round and polarity/phase text never double up.
    const heroLabels = useMemo(
        () =>
            resolveTimerHeroLabels({
                mainLabel: primaryTimer?.label,
                subLabels,
                subLabel,
                roundLabel,
                badgeLabel: polarityVisuals.badgeLabel,
                showRoundChipBand: true,
            }),
        [primaryTimer?.label, subLabels, subLabel, roundLabel, polarityVisuals.badgeLabel],
    );

    const activeMetricGroups = resolveActiveMetricTokenGroups(stackItems);
    const roundLoops = resolveRoundLoops(stackItems, heroLabels.roundChip);
    const previewRuntime = useOptionalScriptRuntime();
    const [lockNudge, setLockNudge] = useState(0);

    // --- Responsive layout classes ---
    // compact = mobile/narrow container (from PanelSizeContext)
    // We use different layouts for compact vs wide

    return (
        <div 
            className={`flex w-full min-w-0 max-w-full flex-1 overflow-x-hidden ${tight ? `flex-row items-stretch gap-2 min-h-[80px]` : `flex-col ${dense ? (compact ? 'min-h-[136px]' : 'min-h-[112px]') : 'min-h-[192px]'} ${compact ? '' : dense ? 'gap-2' : 'gap-4'}`}`}
            onTouchStart={onTouchStart}
            onTouchMove={onTouchMove}
            onTouchEnd={onTouchEnd}
        >
            {/* Main Content Area */}
            <div className={`flex-1 min-h-0 flex flex-col items-center justify-center overflow-hidden ${dense ? 'px-4 py-1' : 'p-4'} ${tight ? 'min-w-0' : ''}`}>
                <div className={`flex flex-col items-center justify-center relative w-full px-4 py-3 gap-2.5 ${polarityVisuals.containerTintClassName} ${dense ? 'h-full' : 'min-h-0'}`}>
                    {skipFlash && (
                        <div
                            key={skipFlashKey}
                            className="animate-skip-flash absolute -top-10 left-1/2 -translate-x-1/2 whitespace-nowrap bg-signal-caution text-white dark:text-white text-sm font-semibold px-4 py-1.5 rounded-full shadow-lg pointer-events-none z-20"
                            role="status"
                            aria-live="polite"
                        >
                            Timer can&#39;t be skipped!
                        </div>
                    )}
                    {(!heroLabels.badgeRedundant || isRequiredLockActive) && (
                        <TimerPolarityBadges
                            polarityVisuals={heroLabels.badgeRedundant ? { ...polarityVisuals, badgeLabel: null } : polarityVisuals}
                            isRequiredLockActive={isRequiredLockActive}
                        />
                    )}

                    <div className="flex w-full flex-col items-center gap-2">
<div className="flex w-full max-w-full flex-col items-start gap-2 text-left">
  {roundLoops.length > 0 && (
    <div className="flex flex-wrap items-center justify-start gap-1.5" role="group" aria-label="Loop position">
      {roundLoops.map((loop, idx) => (
        <React.Fragment key={loop.key}>
          {idx > 0 && (
            <svg viewBox="0 0 12 12" className="size-3 shrink-0 text-metric-rounds/60" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4.5 2.5 8 6l-3.5 3.5" />
            </svg>
          )}
          <div
            aria-label={loop.label}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-lg border border-metric-rounds/40 bg-metric-rounds/15 text-metric-rounds',
              dense ? 'px-2 py-1' : 'px-2.5 py-1.5',
            )}
          >
            <Layers className={`shrink-0 ${dense ? 'w-3 h-3' : 'w-3.5 h-3.5'}`} aria-hidden="true" />
            <span className={cn('font-mono font-bold tabular-nums leading-none', dense ? 'text-xs' : 'text-xs sm:text-sm')}>
              {loop.label}
            </span>
          </div>
        </React.Fragment>
      ))}
    </div>
  )}
  {activeMetricGroups.length === 0 ? (
    (heroLabels.isPeerGroup ? (
      <div className="flex flex-wrap items-center justify-start gap-2">
        {[heroLabels.heading, ...heroLabels.subLines]
          .filter((line): line is string => Boolean(line))
          .map((line, i) => (
            <span key={i} className="rounded-md border border-border/65 bg-muted/40 px-3 py-1 text-sm font-semibold text-foreground whitespace-nowrap">
              {line}
            </span>
          ))}
      </div>
    ) : (
      <div className="flex flex-col items-start text-left">
        {heroLabels.heading && (
          <h2 className={`font-semibold text-foreground tracking-tight ${dense ? 'text-lg' : 'text-3xl lg:text-4xl'}`}>
            {heroLabels.heading}
          </h2>
        )}
        {heroLabels.subLines.length > 0 && (
          <p className={`text-muted-foreground ${dense ? 'text-xs' : 'mt-1 text-base lg:text-lg'}`}>
            {heroLabels.subLines.join(' · ')}
          </p>
        )}
      </div>
    ))
  ) : (
    <div role="heading" aria-level={2} aria-label={heroLabels.heading} className="flex w-full flex-col items-stretch gap-1">
      {activeMetricGroups.map((rowTokens, rowIdx) => (
        <div key={rowIdx} className="flex flex-wrap items-center justify-start gap-1.5">
          <span className="inline-flex w-5 shrink-0 items-center justify-center font-mono text-xs font-bold text-primary/80" aria-hidden="true">
            {rowIdx > 0 ? '+' : ''}
          </span>
          {rowTokens.map((token, idx) => token.renderKind === 'comment' ? (
            <span key={idx} className="text-xs italic text-muted-foreground">{token.label}</span>
          ) : (
            <span
              key={idx}
              title={token.tooltip}
              className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border px-3 py-1.5 text-sm font-mono font-bold tabular-nums leading-tight', token.colorClasses)}
            >
              {token.icon && <span className="text-xs leading-none" aria-hidden="true">{token.icon}</span>}
              <span>{token.label}</span>
            </span>
          ))}
        </div>
      ))}
    </div>
  )}
</div>

                      <div className={`relative flex w-full items-center justify-center ${dense ? 'min-h-12 flex-1' : 'min-h-12'}`}>
                          <button
                              type="button"
                              onClick={isPaused ? handleStart : isRunning ? handlePause : handleStart}
                              {...(getFocusProps ? getFocusProps('timer-main') : {})}
                              className={`tv-focusable relative z-10 flex w-full items-center justify-center focus:outline-none focus-visible:outline-2 focus-visible:outline-ring group ${dense ? 'min-h-[48px] py-1' : 'min-h-[48px]'}`}
                              aria-label={primaryControlLabel}
                              title={primaryControlLabel}
                          >
                              <FitArea>
                                  <span
                                      className={`block font-mono font-bold tracking-tighter tabular-nums leading-none ${polarityVisuals.digitClassName}`}
                                      style={{ fontSize: `${primaryTimerFontSizePx}px` }}
                                      role="timer"
                                      aria-live="polite"
                                      aria-atomic="true"
                                      data-testid={TEST_IDS.TIMER_DISPLAY}
                                  >
                                      {formatTime(displayTimeMs)}
                                  </span>
                              </FitArea>
                          </button>
                      </div>
                      {secondaryTimerData.length > 0 && (
                        <div className="flex flex-wrap items-center justify-center gap-2">
                          {secondaryTimerData.map((st, index) => (
                              <div
                                  key={st.id}
                                  {...(getFocusProps ? getFocusProps(`secondary-timer-${index}`) : {})}
                                  className={`tv-focusable flex items-center gap-2 rounded-lg border bg-muted/40 text-muted-foreground ${dense ? 'px-2.5 py-1.5 text-xs' : 'px-4 py-2 text-sm'}`}
                                  title={st.label}
                                  role="timer"
                                  aria-label={`${st.label} ${formatTime(st.displayMs)}`}
                                  aria-atomic="true"
                              >
                                  <Timer className={`shrink-0 ${dense ? 'w-3 h-3' : 'w-4 h-4'}`} />
                                  <span className="font-medium truncate max-w-[120px]">{st.label}</span>
                                  <span className="font-mono font-semibold tabular-nums">
                                      {formatTime(st.displayMs)}
                                  </span>
                              </div>
                          ))}
                        </div>
                      )}
                    </div>
                </div>
            </div>

            <div className="-mt-[22px] flex w-full min-w-0 max-w-full flex-shrink-0 flex-row flex-wrap items-end justify-center gap-3 px-2 pt-0 pb-4">
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={handleStop}
                  {...(getFocusProps ? getFocusProps('btn-stop') : {})}
                  className="h-12 tv-focusable group inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-card px-4 text-xs font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  aria-label="Stop Session"
                  title="Stop Session"
                  data-testid={TEST_IDS.TIMER_STOP_SESSION}
                >
                  <Square aria-hidden="true" className="size-3.5 shrink-0 group-hover:text-destructive" />
                  <span>Stop</span>
                </button>
                <button
                  type="button"
                  onClick={isPaused ? handleStart : isRunning ? handlePause : handleStart}
                  {...(getFocusProps ? getFocusProps('btn-pause') : {})}
                  className={cn(
                    'h-12 tv-focusable inline-flex items-center justify-center gap-2 rounded-xl border px-4 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                    isRunning && !isPaused
                      ? 'border-border bg-card text-foreground hover:bg-muted'
                      : 'border-primary bg-primary text-primary-foreground hover:bg-primary/90',
                  )}
                  aria-label={primaryControlLabel}
                  title={primaryControlLabel}
                  data-testid={TEST_IDS.TIMER_PLAY_PAUSE}
                >
                  {isRunning && !isPaused ? <Pause aria-hidden="true" className="size-4 shrink-0" /> : <Play aria-hidden="true" className="size-4 shrink-0" />}
                  <span>{primaryControlLabel}</span>
                </button>
              </div>

              {!hideNextInControls && (
              <div
                className={cn(
                  'flex min-w-0 w-full max-w-md flex-1 flex-col overflow-hidden rounded-xl border bg-card transition-colors',
                  isRunning && !isPaused ? 'border-primary/60 ring-1 ring-primary/15' : 'border-border',
                )}
              >
                <div className="w-full min-w-0 max-w-full border-b border-border/60 bg-card px-3 py-2">
                  <div className="flex min-w-0 max-w-full shrink items-center">
                    <span
                      data-testid={TEST_IDS.TIMER_UP_NEXT_CAPTION}
                      className="flex max-w-full items-center overflow-hidden text-ellipsis whitespace-nowrap"
                    >
                      <span className="flex flex-wrap items-center gap-1.5">
                        {previewRuntime ? <NextCardMetricLabels fallbackLabel={upNext} /> : (upNext ? <span className="text-xs font-semibold text-foreground">{upNext}</span> : null)}
                      </span>
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (isRequiredLockActive) {
                      setLockNudge((n) => n + 1);
                      return;
                    }
                    handleNext();
                  }}
                  disabled={isNextDisabled}
                  aria-disabled={isNextDisabled || isRequiredLockActive ? 'true' : undefined}
                  {...(getFocusProps ? getFocusProps('btn-next') : {})}
                  aria-label="Next Block"
                  title="Next Block"
                  data-testid={TEST_IDS.TIMER_NEXT_BLOCK}
                  className={cn(
                    'tv-focusable flex h-12 w-full min-w-0 max-w-full items-center justify-center gap-2 text-xs font-bold uppercase tracking-wider transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring',
                    isRunning && !isPaused
                      ? 'bg-primary text-primary-foreground hover:bg-primary/90'
                      : 'bg-muted/60 text-foreground hover:bg-muted',
                    isNextDisabled && 'cursor-not-allowed opacity-70',
                  )}
                >
                  <span
                    key={`card-next-${lockNudge}-${skipFlashKey}`}
                    className={cn(
                      'inline-flex items-center gap-2 rounded px-1 py-0.5',
                      (skipFlash || lockNudge > 0) && (isRequiredLockActive || isNextDisabled) && 'timer-skip-shake',
                    )}
                  >
                    {isNextDisabled || isRequiredLockActive ? <Lock aria-hidden="true" className="size-4" /> : <SkipForward aria-hidden="true" className="size-4" />}
                    <span>Next</span>
                  </span>
                </button>
              </div>
              )}
            </div>
        </div >
    );
};
