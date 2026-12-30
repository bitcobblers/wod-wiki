/**
 * NextDockButton — fixed bottom Next button with a floating next-group card above.
 *
 * The button never moves when next-statement content changes: in `floating`
 * layout the card is absolutely anchored above the button and grows upward;
 * in `stacked` layout (TV right-corner column) the whole stack is bottom-aligned
 * by its parent so the Next button bottom edge stays pinned.
 *
 * Visual cue tying card to button: a primary connector stem + downward chevron
 * centered on the Next button axis between card and button. Screen readers get
 * the same association via `aria-describedby` on the Next button.
 */

import React, { useId, useState } from 'react';
import { ChevronDown, Lock, SkipForward } from 'lucide-react';
import { useScriptRuntime, useSessionClockProjection } from '@bitcobblers/wod-wiki-engine/react';
import { useActiveRunStore } from '@/stores/activeRunStore';
import { TEST_IDS } from '@/lib/testIds';
import { cn } from '@/lib/utils';
import type { FocusProps } from '@/hooks/useSpatialNavigation';
import { NextMetricLabels } from './NextMetricLabels';

export type NextDockSize = 'mobile' | 'tablet' | 'desktop' | 'tv';

export interface NextDockButtonProps {
  readonly onNext: () => void;
  readonly isNextPrimary?: boolean;
  readonly isNextDisabled?: boolean;
  readonly isRequiredLockActive?: boolean;
  readonly skipFlash?: boolean;
  readonly skipFlashKey?: number;
  readonly labels?: React.ReactNode;
  readonly fallbackLabel?: string | null;
  readonly size?: NextDockSize;
  readonly layout?: 'floating' | 'stacked';
  readonly getFocusProps?: (id: string) => FocusProps;
  /** Optional slot above the floating card (e.g. TV menu button in stacked layout). */
  readonly topSlot?: React.ReactNode;
  readonly className?: string;
  readonly cardClassName?: string;
}

export const NextDockButton: React.FC<NextDockButtonProps> = ({
  onNext,
  isNextPrimary = false,
  isNextDisabled = false,
  isRequiredLockActive = false,
  skipFlash = false,
  skipFlashKey = 0,
  labels,
  fallbackLabel,
  size = 'mobile',
  layout = 'floating',
  getFocusProps,
  topSlot,
  className,
  cardClassName,
}) => {
  const cardId = useId();
  const [lockNudge, setLockNudge] = useState(0);
  const locked = isNextDisabled || isRequiredLockActive;
  const isTv = size === 'tv';
  const isDesktop = size === 'desktop';

  const advance = () => {
    if (isRequiredLockActive) {
      setLockNudge((n) => n + 1);
      return;
    }
    if (isNextDisabled) return;
    onNext();
  };

  const labelNode = labels ?? <NextMetricLabels fallbackLabel={fallbackLabel} size={isTv ? 'tv' : 'default'} />;

  const card = (
    <div
      id={cardId}
      onClick={advance}
      title="Next block"
      className={cn(
        'rounded-xl border bg-card shadow-md transition-colors',
        layout === 'floating'
          ? 'absolute bottom-[calc(100%+1rem)] right-0 z-20 max-h-48 overflow-y-auto'
          : 'relative z-10 w-full',
        isDesktop && layout === 'floating' && 'left-0 w-full',
        isTv ? 'max-h-48 px-4 py-3' : isDesktop ? 'max-h-44 px-3 py-2' : 'px-3 py-2.5',
        size === 'mobile' && layout === 'floating' && 'w-64 max-w-[calc(100vw-2rem)]',
        size === 'tablet' && layout === 'floating' && 'w-72 max-w-[calc(100vw-2rem)]',
        locked ? 'cursor-not-allowed opacity-90' : 'cursor-pointer hover:border-primary/60',
        isNextPrimary ? 'border-primary/50' : 'border-border',
        cardClassName,
      )}
    >
      <div
        data-testid={TEST_IDS.TIMER_UP_NEXT_CAPTION}
        className="flex w-full min-w-0 flex-col gap-1 overflow-hidden"
      >
        {labelNode}
      </div>
    </div>
  );

  const connector = (
    <div
      className={cn(
        'pointer-events-none relative z-30 flex w-full items-center justify-center text-primary',
        layout === 'floating' ? 'absolute -top-4 left-0 h-4' : 'h-4',
      )}
      aria-hidden="true"
    >
      <span className="absolute top-0 h-1.5 w-0.5 bg-primary/45" />
      <ChevronDown
        className="relative size-3.5"
        strokeWidth={2.75}
        aria-hidden="true"
      />
    </div>
  );

  const button = (
    <button
      type="button"
      onClick={advance}
      disabled={isNextDisabled}
      aria-disabled={locked ? 'true' : undefined}
      aria-label="Next Block"
      aria-describedby={cardId}
      title="Next Block"
      data-testid={TEST_IDS.TIMER_NEXT_BLOCK}
      {...(getFocusProps ? getFocusProps('btn-next') : {})}
      className={cn(
        'tv-focusable relative z-30 flex w-full items-center justify-center gap-2 font-bold uppercase tracking-wider transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
        isTv ? 'h-16 rounded-2xl text-xl' : isDesktop ? 'h-12 rounded-xl text-xs' : 'h-14 rounded-xl text-sm',
        isNextPrimary
          ? 'bg-primary text-primary-foreground hover:bg-primary/90'
          : 'border border-border bg-muted text-foreground hover:bg-muted/80',
        locked && 'bg-muted text-muted-foreground',
        isNextDisabled && 'cursor-not-allowed opacity-70',
        isRequiredLockActive && 'cursor-not-allowed',
      )}
    >
      <span
        key={`next-dock-${lockNudge}-${skipFlashKey}`}
        className={cn(
          'inline-flex items-center gap-2 rounded px-1',
          (skipFlash || lockNudge > 0) && locked && 'timer-skip-shake',
        )}
      >
        {locked
          ? <Lock aria-hidden="true" className={isTv ? 'size-5' : 'size-4'} />
          : <SkipForward aria-hidden="true" className={isTv ? 'size-5' : 'size-4'} />}
        <span>Next</span>
      </span>
    </button>
  );

  if (layout === 'stacked') {
    return (
      <div className={cn('flex flex-col items-stretch', className)}>
        {topSlot && <div className="mb-3 flex w-full justify-center">{topSlot}</div>}
        {card}
        {connector}
        {button}
      </div>
    );
  }

  return (
    <div className={cn('relative flex w-full flex-col', className)}>
      {card}
      {connector}
      {button}
    </div>
  );
};

export interface RuntimeNextDockProps {
  readonly onNext: () => void;
  readonly canNext?: boolean;
  readonly getFocusProps?: (id: string) => FocusProps;
  readonly size?: NextDockSize;
  readonly className?: string;
}

/** Runtime-connected dock for Detail session rails (SessionClockProjection). */
export const RuntimeNextDock: React.FC<RuntimeNextDockProps> = ({
  onNext,
  canNext,
  getFocusProps,
  size = 'desktop',
  className,
}) => {
  const runtime = useScriptRuntime();
  const executionStatus = useActiveRunStore((s) => s.execution.status);
  const normalizedStatus =
    executionStatus === 'paused'
      ? 'paused'
      : executionStatus === 'error'
        ? 'idle'
        : executionStatus;

  const frame = useSessionClockProjection({
    runtime,
    executionStatus: normalizedStatus,
    canNextOverride: canNext,
  });

  return (
    <NextDockButton
      onNext={onNext}
      isNextPrimary={frame.isRunning && !frame.isPaused}
      isNextDisabled={frame.isNextDisabled}
      isRequiredLockActive={frame.isRequiredLockActive}
      skipFlash={frame.skipFlash}
      skipFlashKey={frame.skipFlashKey}
      fallbackLabel={frame.upNext}
      getFocusProps={getFocusProps}
      size={size}
      className={className}
    />
  );
};
