import React, { useMemo, useRef, useCallback, useLayoutEffect, useState } from 'react';
import { Play, Pause, SkipForward, Square, Timer, Layers } from 'lucide-react';
import { ITimerDisplayEntry, IDisplayCardEntry } from '@/clock/types/DisplayTypes';
import { formatTimeMMSS, type SessionVisualPolarity } from '@bitcobblers/wod-wiki-engine';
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
}

const formatTime = formatTimeMMSS;

export function getPrimaryTimerFontSizePx(panelWidth: number, compact: boolean, panelHeight = 0): number {
    const width = panelWidth > 0 ? panelWidth : 800;

    // Five clock characters must fit the measured panel width.
    const widthFit = compact
        ? Math.min(Math.max(width * 0.14, 56), 72, width * 0.3)
        : Math.min(Math.max(width * 0.18, 128), 320, width * 0.3);

    // FitArea trims the remaining band after fixed labels and controls.
    if (panelHeight > 0) {
        const reservedChromePx = compact ? 180 : panelHeight < 560 ? 240 : 400;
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
    const isPreStart = !isRunning && !isPaused;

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

                    <div className={`flex w-full items-center justify-center overflow-hidden ${dense ? 'h-8 min-h-0 shrink' : 'h-[56px] shrink-0'}`}>
                        <FitArea>
                            {heroLabels.isPeerGroup ? (
                                <div className="flex flex-wrap items-center justify-center gap-2">
                                    {[heroLabels.heading, ...heroLabels.subLines]
                                        .filter((line): line is string => Boolean(line))
                                        .map((line, i) => (
                                            <span
                                                key={i}
                                                className={`rounded-md border border-border/65 bg-muted/40 font-semibold text-foreground tracking-tight whitespace-nowrap ${dense ? 'px-2 py-0.5 text-xs' : 'px-3 py-1 text-sm lg:text-base'}`}
                                            >
                                                {line}
                                            </span>
                                        ))}
                                </div>
                            ) : (
                                <div className="flex flex-col items-center">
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
                            )}
                        </FitArea>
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

                    {(secondaryTimerData.length > 0 || Boolean(heroLabels.roundChip)) && (
                        <div className={`flex w-full items-center justify-center overflow-hidden ${dense ? 'mt-1 h-6 min-h-0 shrink' : 'h-8 shrink-0'}`}>
                            <div className={`flex items-center justify-center gap-2 ${dense ? 'flex-wrap' : 'gap-4'}`}>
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
                                {heroLabels.roundChip && (
                                    <div
                                        className={`flex items-center gap-2 rounded-lg border bg-muted/40 text-muted-foreground ${dense ? 'px-2.5 py-1.5 text-xs' : 'px-4 py-2 text-sm'}`}
                                        aria-label={heroLabels.roundChip}
                                    >
                                        <Layers className={`shrink-0 text-metric-rounds ${dense ? 'w-3 h-3' : 'w-4 h-4'}`} />
                                        <span className="font-medium">{heroLabels.roundChip}</span>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}
                </div>
            </div>

            {/* Up next caption — dedicated single-line slot above the controls
                row so Stop, Start/Pause and Next Block share one baseline and
                the caption can never shift the Next Block column (WW-314). */}
            {!compact && !dense && upNext && (
                <div className="flex w-full min-w-0 max-w-full flex-shrink-0 items-start justify-center px-2">
                    <p
                        data-testid={TEST_IDS.TIMER_UP_NEXT_CAPTION}
                        className="block w-full max-w-full sm:max-w-[200px] overflow-hidden text-ellipsis whitespace-nowrap text-center text-xs text-muted-foreground"
                    >
                        Up next: <b className="font-semibold text-foreground">{upNext}</b>
                    </p>
                </div>
            )}

            {/* Controls Row — adapts between mobile (bottom bar) and desktop (centered buttons).
                Sizing follows the dense tier so short embedded contexts keep controls
                usable instead of pushing them out of the panel; the shape (pill vs
                circular) follows the compact tier only. */}
            <div className={`flex w-full min-w-0 max-w-full flex-shrink-0 items-center justify-center flex-wrap ${tight ? 'gap-3 px-2 py-1' : compact ? 'px-4 py-3 bg-background border-t border-border gap-3' : dense ? 'gap-6 px-2 py-1' : 'gap-4 sm:gap-8 px-2 pb-8'}`}>
                {/* Stop Button */}
                <div className={`flex flex-col items-center ${dense ? 'gap-1' : 'gap-2'}`}>
                    {!dense ? (
                        // 80px alignment slot: centers the 64px circle on the
                        // same Y as the 80px Start/Pause and Next circles (WW-314).
                        <div className="flex h-20 items-center justify-center">
                            <button
                                type="button"
                                onClick={handleStop}
                                {...(getFocusProps ? getFocusProps('btn-stop') : {})}
                                className="tv-focusable group flex items-center justify-center rounded-full border transition-all active:scale-95 w-16 h-16 bg-surface-container-low border-outline-variant hover:bg-surface-variant shadow-sm"
                                aria-label="Stop Session"
                                title="Stop Session"
                                data-testid={TEST_IDS.TIMER_STOP_SESSION}
                            >
                                <Square aria-hidden="true" className="w-7 h-7 shrink-0 text-foreground group-hover:text-destructive transition-colors" />
                            </button>
                        </div>
                    ) : (
                        <button
                            type="button"
                            onClick={handleStop}
                            {...(getFocusProps ? getFocusProps('btn-stop') : {})}
                            className="tv-focusable group flex items-center justify-center rounded-full border transition-all active:scale-95 min-h-12 min-w-12 gap-1.5 px-3 bg-muted border-border"
                            aria-label="Stop Session"
                            title="Stop Session"
                            data-testid={TEST_IDS.TIMER_STOP_SESSION}
                        >
                            <Square aria-hidden="true" className="w-4 h-4 shrink-0 text-foreground group-hover:text-destructive transition-colors" />
                            <span className="text-xs font-medium">Stop</span>
                        </button>
                    )}
                    {!dense && <span className="font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">Stop</span>}
                </div>

                {/* Pause/Resume Button */}
                <div className={`flex flex-col items-center ${dense ? 'gap-1' : 'gap-2'}`}>
                    <button
                        type="button"
                        onClick={isPaused ? handleStart : isRunning ? handlePause : handleStart}
                        {...(getFocusProps ? getFocusProps('btn-pause') : {})}
                        className={`tv-focusable group flex items-center justify-center rounded-full transition-all active:scale-95 ${dense ? 'min-h-12 min-w-12 gap-1.5 px-3.5 bg-primary text-primary-foreground shadow-lg shadow-primary/20' : isRunning ? 'w-20 h-20 bg-surface-container-low border border-outline-variant hover:bg-surface-variant shadow-sm' : 'w-20 h-20 bg-primary text-primary-foreground shadow-lg shadow-primary/20 hover:opacity-95'}`}
                        aria-label={primaryControlLabel}
                        title={primaryControlLabel}
                        data-testid={TEST_IDS.TIMER_PLAY_PAUSE}
                    >
                        {isPaused
                            ? <Play aria-hidden="true" className={`${dense ? 'w-4 h-4 text-primary-foreground' : 'w-8 h-8 text-primary-foreground ml-1'} shrink-0`} />
                            : isRunning
                            ? <Pause aria-hidden="true" className={`${dense ? 'w-4 h-4 text-primary-foreground' : 'w-8 h-8 text-foreground'} shrink-0`} />
                            : <Play aria-hidden="true" className={`${dense ? 'w-4 h-4 text-primary-foreground' : 'w-8 h-8 text-primary-foreground ml-1'} shrink-0`} />
                        }
                        {dense && <span className="text-xs font-semibold">{primaryControlLabel}</span>}
                    </button>
                    {!dense && <span className="font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">{primaryControlLabel}</span>}
                </div>

                {/* Next Button */}
                {compact ? (
                    /* Mobile: wide pill button */
                    <button
                        type="button"
                        onClick={handleNext}
                        disabled={isNextDisabled}
                        aria-disabled={isNextDisabled ? 'true' : undefined}
                        {...(getFocusProps ? getFocusProps('btn-next') : {})}
                        className={`tv-focusable ${tight ? 'min-h-12 flex-none px-3' : 'flex-1 min-h-14'} rounded-2xl flex items-center justify-center gap-2 transition-transform shadow-lg ${isNextDisabled ? 'bg-muted text-muted-foreground cursor-not-allowed opacity-60' : 'bg-primary text-primary-foreground shadow-primary/20 active:scale-[0.98]'}`}
                        aria-label="Next Block"
                        title="Next Block"
                        data-testid={TEST_IDS.TIMER_NEXT_BLOCK}
                    >
                        <span className="text-base font-bold tracking-widest uppercase">Next</span>
                        <SkipForward aria-hidden="true" className="w-5 h-5" />
                    </button>
                ) : (
                    /* Desktop: circular button matching the Stop/Start columns —
                        icon-only circle when not dense, with a mono NEXT caption
                        below so all three columns share one baseline (WW-314). */
                    <div className="flex min-w-0 max-w-full shrink flex-col items-center gap-2">
                        <button
                            type="button"
                            onClick={handleNext}
                            disabled={isNextDisabled}
                            aria-disabled={isNextDisabled ? 'true' : undefined}
                            {...(getFocusProps ? getFocusProps('btn-next') : {})}
                            className={`tv-focusable flex items-center justify-center gap-1 rounded-full transition-all ${dense ? 'min-h-12 min-w-12 px-3.5' : 'w-20 h-20'} ${isNextDisabled ? 'bg-muted text-muted-foreground cursor-not-allowed opacity-60' : isPreStart ? 'bg-surface-container-low border border-outline-variant text-foreground hover:bg-surface-variant shadow-sm active:scale-90' : 'bg-primary text-primary-foreground shadow-xl hover:opacity-95 active:scale-90'}`}
                            aria-label="Next Block"
                            title="Next Block"
                            data-testid={TEST_IDS.TIMER_NEXT_BLOCK}
                        >
                            <SkipForward aria-hidden="true" className={`font-bold shrink-0 ${dense ? 'w-4 h-4' : 'w-7 h-7'}`} />
                            {dense && <span className="text-xs font-semibold uppercase tracking-wider leading-none">Next</span>}
                        </button>
                        {!dense && <span className="font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">Next</span>}
                    </div>
                )}
            </div>
        </div >
    );
};
