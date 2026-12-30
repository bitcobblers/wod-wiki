/**
 * SessionNextCard — runtime-connected Next card (uses live preview metric groups).
 * Wraps the pure NextCardButton shell so tablet/Chromecast floating placements
 * share the exact same card chrome.
 */

import React, { useMemo } from 'react';
import {
  useNextPreview,
  useScriptRuntime,
  useSessionClockProjection,
} from '@bitcobblers/wod-wiki-engine/react';
import type { IMetric } from '@bitcobblers/wod-wiki-engine';
import { useActiveRunStore } from '@/stores/activeRunStore';
import { presentThemedGroup, type ThemedMetricPresentationToken } from '@/components/metrics/presentation';
import { TEST_IDS } from '@/lib/testIds';
import { cn } from '@/lib/utils';
import { NextCardButton } from './NextCardButton';
import type { FocusProps } from '@/hooks/useSpatialNavigation';

/**
 * Rebuild statement groupings from the flat metric:next preview container.
 * UpdateNextPreviewAction merges all next statements into one list; each new
 * statement starts when a fresh lead metric (rep/time/another effort) appears
 * after the previous effort, while load/distance parameters stay with theirs.
 */
export function groupNextStatementMetrics(metrics: IMetric[]): IMetric[][] {
  const groups: IMetric[][] = [];
  let current: IMetric[] = [];
  let hasEffort = false;

  for (const metric of metrics) {
    const type = String(metric.type).toLowerCase();
    const isEffort = type === 'effort' || type === 'action';
    const startsNewGroup =
      current.length > 0 &&
      hasEffort &&
      (isEffort || type === 'rep' || type === 'reps' || type === 'time' || type === 'duration' || type === 'elapsed');

    if (startsNewGroup) {
      groups.push(current);
      current = [];
      hasEffort = false;
    }
    current.push(metric);
    if (isEffort) hasEffort = true;
  }

  if (current.length > 0) groups.push(current);
  return groups;
}

export interface SessionNextCardProps {
  readonly onNext: () => void;
  readonly canNext?: boolean;
  readonly getFocusProps?: (id: string) => FocusProps;
  readonly className?: string;
}

export const SessionNextCard: React.FC<SessionNextCardProps> = ({
  onNext,
  canNext,
  getFocusProps,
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

  const preview = useNextPreview();
  const metricGroups = useMemo<ThemedMetricPresentationToken[][]>(() => {
    if (!preview) return [];
    return groupNextStatementMetrics([...preview.metrics])
      .map((group) => presentThemedGroup(group, 'runtime-badge').filter((t) => t.visible && t.renderKind !== 'comment'))
      .filter((row) => row.length > 0);
  }, [preview]);

  const labels = metricGroups.length > 0 ? (
    metricGroups.map((rowTokens, rowIdx) => (
      <span key={rowIdx} className="flex flex-wrap items-center justify-start gap-1">
        <span
          className="inline-flex w-4 shrink-0 items-center justify-center self-stretch font-mono text-xs font-bold text-muted-foreground"
          aria-hidden="true"
        >
          {rowIdx > 0 ? '+' : ''}
        </span>
        {rowTokens.map((token, idx) => (
          <span
            key={idx}
            title={token.tooltip}
            className={cn(
              'inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-2 py-0.5 text-xs font-mono font-semibold tabular-nums leading-tight',
              token.colorClasses,
            )}
          >
            {token.icon && <span className="text-xs leading-none" aria-hidden="true">{token.icon}</span>}
            <span>{token.label}</span>
          </span>
        ))}
      </span>
    ))
  ) : (
    <span className="text-xs text-muted-foreground">{frame.upNext || '—'}</span>
  );

  return (
    <NextCardButton
      onNext={onNext}
      isNextPrimary={frame.isRunning && !frame.isPaused}
      isNextDisabled={frame.isNextDisabled}
      isRequiredLockActive={frame.isRequiredLockActive}
      skipFlash={frame.skipFlash}
      skipFlashKey={frame.skipFlashKey}
      labels={labels}
      getFocusProps={getFocusProps}
      labelsTestId={TEST_IDS.TIMER_UP_NEXT_CAPTION}
      className={className}
    />
  );
};
