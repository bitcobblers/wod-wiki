/**
 * NextCardButton — pure presentational condensed Next card (no runtime hooks).
 *
 * Top line is the Next action bar; below it sits the caller-supplied metric
 * labels node. The whole card is a single clickable button, making it safe for
 * stateless Chromecast receivers (Chromium 92) as well as live browser views.
 */

import React, { useState } from 'react';
import { Lock, SkipForward } from 'lucide-react';
import { TEST_IDS } from '@/lib/testIds';
import { cn } from '@/lib/utils';
import type { FocusProps } from '@/hooks/useSpatialNavigation';

export interface NextCardButtonProps {
  readonly onNext: () => void;
  readonly isNextPrimary: boolean;
  readonly isNextDisabled?: boolean;
  readonly isRequiredLockActive?: boolean;
  readonly skipFlash?: boolean;
  readonly skipFlashKey?: number;
  readonly labels: React.ReactNode;
  readonly getFocusProps?: (id: string) => FocusProps;
  readonly className?: string;
  readonly testId?: string;
  readonly labelsTestId?: string;
}

export const NextCardButton: React.FC<NextCardButtonProps> = ({
  onNext,
  isNextPrimary,
  isNextDisabled = false,
  isRequiredLockActive = false,
  skipFlash = false,
  skipFlashKey = 0,
  labels,
  getFocusProps,
  className,
  testId = TEST_IDS.TIMER_NEXT_BLOCK,
  labelsTestId,
}) => {
  const [lockNudge, setLockNudge] = useState(0);
  const locked = isNextDisabled || isRequiredLockActive;

  return (
    <button
      type="button"
      onClick={() => {
        if (isRequiredLockActive) {
          setLockNudge((n) => n + 1);
          return;
        }
        onNext();
      }}
      disabled={isNextDisabled}
      aria-disabled={locked ? 'true' : undefined}
      {...(getFocusProps ? getFocusProps('btn-next') : {})}
      aria-label="Next Block"
      title="Next Block"
      data-testid={testId}
      className={cn(
        'tv-focusable group flex self-stretch flex-col overflow-hidden rounded-xl border bg-card text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
        isNextPrimary ? 'border-primary/60 ring-1 ring-primary/15 hover:border-primary' : 'border-border hover:border-primary/40',
        isNextDisabled && 'cursor-not-allowed opacity-70',
        isRequiredLockActive && 'cursor-not-allowed',
        className,
      )}
    >
      {/* Top line: Next action bar */}
      <span
        className={cn(
          'flex h-11 w-full items-center justify-center gap-2 text-xs font-bold uppercase tracking-wider transition-colors',
          isNextPrimary
            ? 'bg-primary text-primary-foreground group-hover:bg-primary/90'
            : 'bg-muted/60 text-foreground group-hover:bg-muted',
          isRequiredLockActive && 'bg-muted text-muted-foreground',
        )}
      >
        <span
          key={`next-card-${lockNudge}-${skipFlashKey}`}
          className={cn(
            'inline-flex items-center gap-2 rounded px-1 py-0.5',
            (skipFlash || lockNudge > 0) && locked && 'timer-skip-shake',
          )}
        >
          {locked ? <Lock aria-hidden="true" className="size-4" /> : <SkipForward aria-hidden="true" className="size-4" />}
          <span>Next</span>
        </span>
      </span>

      {/* Metric labels */}
      <span
        {...(labelsTestId ? { 'data-testid': labelsTestId } : {})}
        className="flex w-full flex-col items-stretch gap-1 border-t border-border/50 bg-card px-3 py-1.5 text-left"
      >
        {labels}
      </span>
    </button>
  );
};
