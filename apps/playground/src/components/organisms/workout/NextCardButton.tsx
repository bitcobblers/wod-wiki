/**
 * NextCardButton — pure presentational Next card (no runtime hooks).
 *
 * Top line is the Next action bar; below it sits the caller-supplied metric
 * labels node. The whole card is a single clickable button, making it safe for
 * stateless Chromecast receivers (Chromium 92) as well as live browser views.
 *
 * `w-full` is on the button itself so it fills block wrappers too (HTML
 * `<button>` with `display:flex` otherwise shrink-wraps in a block parent).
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
  /** `default` for phone/tablet/desktop; `tv` scales header and lookahead for 10-foot legibility. */
  readonly size?: 'default' | 'tv';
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
  size = 'default',
}) => {
  const [lockNudge, setLockNudge] = useState(0);
  const locked = isNextDisabled || isRequiredLockActive;
  const isTv = size === 'tv';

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
        'tv-focusable group flex w-full self-stretch flex-col overflow-hidden border bg-card text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
        isTv ? 'min-h-[6.5rem] rounded-2xl' : 'min-h-12 rounded-xl',
        isNextPrimary ? 'border-primary/60 ring-1 ring-primary/15 hover:border-primary' : 'border-border hover:border-primary/40',
        isNextDisabled && 'cursor-not-allowed opacity-70',
        isRequiredLockActive && 'cursor-not-allowed',
        className,
      )}
    >
      {/* Top line: Next action bar */}
      <span
        data-slot="next-action-bar"
        className={cn(
          'flex w-full items-center justify-center font-bold uppercase tracking-wider transition-colors',
          isTv ? 'h-14 gap-2.5 text-lg' : 'h-11 gap-2 text-xs',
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
          {locked
            ? <Lock aria-hidden="true" className={isTv ? 'size-5' : 'size-4'} />
            : <SkipForward aria-hidden="true" className={isTv ? 'size-5' : 'size-4'} />}
          <span>Next</span>
        </span>
      </span>

      {/* Metric labels — bounded height keeps card geometry stable across states */}
      <span
        {...(labelsTestId ? { 'data-testid': labelsTestId } : {})}
        className={cn(
          'flex w-full min-w-0 flex-col items-stretch justify-center gap-1 overflow-hidden border-t border-border/50 bg-card text-left',
          isTv ? 'max-h-20 px-5 py-2.5' : 'max-h-14 px-3 py-1.5',
        )}
      >
        {labels}
      </span>
    </button>
  );
};
