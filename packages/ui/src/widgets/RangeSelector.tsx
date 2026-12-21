"use client";

import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from '@ui-sdk/react/segmented-control';
import { useState } from 'react';
import { cn } from '../utils/cn';

export type AnalyticsRangeWeeks = 4 | 8 | 16;
export type AnalyticsRangeValue = AnalyticsRangeWeeks | 'all';

export interface RangeSelectorProps<T extends number | 'all' = AnalyticsRangeValue> {
  weeks?: T;
  onWeeksChange?: (weeks: T) => void;
  /** Include an unbounded 'All' segment alongside 4w / 8w / 16w (defaults to true). */
  allowAll?: boolean;
  className?: string;
}

export function RangeSelector<T extends number | 'all' = AnalyticsRangeValue>({
  weeks: weeksProp,
  onWeeksChange,
  allowAll = true,
  className,
}: RangeSelectorProps<T>) {
  const [internalWeeks, setInternalWeeks] = useState<number | 'all'>(16);
  const currentWeeks = weeksProp ?? internalWeeks;

  const handleSelect = (next: string | null) => {
    if (!next) return;
    const parsed: number | 'all' = next === 'all' ? 'all' : Number(next);
    if (onWeeksChange) {
      onWeeksChange(parsed as T);
    } else {
      setInternalWeeks(parsed);
    }
  };

  const options: ReadonlyArray<number | 'all'> = allowAll ? [4, 8, 16, 'all'] : [4, 8, 16];

  return (
    <SegmentedControl
      aria-label="Analytics range"
      data-testid="range-selector"
      value={String(currentWeeks)}
      onValueChange={handleSelect}
      className={cn(
        'inline-flex items-center gap-0.5 rounded-lg border border-border bg-card p-0.5',
        className,
      )}
    >
      <SegmentedControlIndicator className="border-0 bg-transparent shadow-none" />
      {options.map((w) => (
        <SegmentedControlItem
          key={w}
          value={String(w)}
          data-testid={`range-option-${w}`}
          className="min-h-8 max-lg:min-h-11 max-lg:min-w-11 px-2.5 py-1 text-xs rounded-md transition-colors flex items-center justify-center font-medium tabular-nums text-muted-foreground hover:text-foreground data-checked:bg-primary data-checked:text-primary-foreground"
        >
          {w === 'all' ? 'All' : `${w}w`}
        </SegmentedControlItem>
      ))}
    </SegmentedControl>
  );
}
