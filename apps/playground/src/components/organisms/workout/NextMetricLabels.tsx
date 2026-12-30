/**
 * NextMetricLabels — single live lookahead label renderer shared by every
 * Next card (Minimal, tablet General, Detail TimerStackView, and TV receiver).
 *
 * Renders grouped metric chips when `useNextPreview()` has preview metrics,
 * and falls back to the `Up next: …` caption from the session projection.
 */

import React, { useMemo } from 'react';
import { useNextPreview, useOptionalScriptRuntime } from '@bitcobblers/wod-wiki-engine/react';
import type { IMetric } from '@bitcobblers/wod-wiki-engine';
import { presentThemedGroup, type ThemedMetricPresentationToken } from '@/components/metrics/presentation';
import { cn } from '@/lib/utils';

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

export interface NextMetricLabelsProps {
  readonly fallbackLabel?: string | null;
  readonly size?: 'default' | 'tv';
}

const NextMetricFallback: React.FC<Required<Pick<NextMetricLabelsProps, 'size'>> & Pick<NextMetricLabelsProps, 'fallbackLabel'>> = ({ fallbackLabel, size }) => (
  <span
    className={cn(
      'block leading-snug text-muted-foreground',
      size === 'tv' ? 'text-xl font-semibold text-foreground' : 'text-sm',
    )}
  >
    Up next: <b className={cn('font-semibold', size !== 'tv' && 'text-foreground')}>{fallbackLabel || '—'}</b>
  </span>
);

export const NextMetricLabels: React.FC<NextMetricLabelsProps> = (props) => {
  const runtime = useOptionalScriptRuntime();
  if (!runtime) return <NextMetricFallback fallbackLabel={props.fallbackLabel} size={props.size ?? 'default'} />;
  return <RuntimeNextMetricLabels {...props} />;
};

const RuntimeNextMetricLabels: React.FC<NextMetricLabelsProps> = ({ fallbackLabel, size = 'default' }) => {
  const preview = useNextPreview();
  const groups = useMemo<ThemedMetricPresentationToken[][]>(() => {
    if (!preview) return [];
    return groupNextStatementMetrics([...preview.metrics])
      .map((row) =>
        presentThemedGroup(row, 'runtime-badge')
          .filter((t) => t.visible && t.renderKind !== 'comment'),
      )
      .filter((row) => row.length > 0);
  }, [preview]);

  if (groups.length === 0) {
    return <NextMetricFallback fallbackLabel={fallbackLabel} size={size} />;
  }

  return (
    <>
      {groups.map((rowTokens, rowIdx) => (
        <span key={rowIdx} className="flex flex-wrap items-center justify-start gap-1">
          {rowIdx > 0 && (
            <span className="inline-flex w-4 shrink-0 items-center justify-center font-mono text-xs font-bold text-muted-foreground" aria-hidden="true">
              +
            </span>
          )}
          {rowTokens.map((token, idx) => (
            <span
              key={idx}
              title={token.tooltip}
              className={cn(
                'inline-flex items-center gap-1 whitespace-nowrap rounded-md border font-mono font-semibold tabular-nums leading-tight',
                size === 'tv' ? 'px-3 py-1 text-base' : 'px-2 py-0.5 text-xs',
                token.colorClasses,
              )}
            >
              {token.icon && <span className={size === 'tv' ? 'text-sm leading-none' : 'text-xs leading-none'} aria-hidden="true">{token.icon}</span>}
              <span>{token.label}</span>
            </span>
          ))}
        </span>
      ))}
    </>
  );
};
