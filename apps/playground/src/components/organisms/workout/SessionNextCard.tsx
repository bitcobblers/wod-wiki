/**
 * SessionNextCard — runtime-connected Next card adapter.
 *
 * Thin wrapper around the shared `NextCardButton` shell + `NextMetricLabels`
 * renderer; `groupNextStatementMetrics` is re-exported for compatibility.
 */

import React from 'react';
import { useScriptRuntime, useSessionClockProjection } from '@bitcobblers/wod-wiki-engine/react';
import { useActiveRunStore } from '@/stores/activeRunStore';
import { TEST_IDS } from '@/lib/testIds';
import { NextCardButton } from './NextCardButton';
import { NextMetricLabels } from './NextMetricLabels';
import type { FocusProps } from '@/hooks/useSpatialNavigation';

export { groupNextStatementMetrics } from './NextMetricLabels';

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

  return (
    <NextCardButton
      onNext={onNext}
      isNextPrimary={frame.isRunning && !frame.isPaused}
      isNextDisabled={frame.isNextDisabled}
      isRequiredLockActive={frame.isRequiredLockActive}
      skipFlash={frame.skipFlash}
      skipFlashKey={frame.skipFlashKey}
      labels={<NextMetricLabels fallbackLabel={frame.upNext} />}
      getFocusProps={getFocusProps}
      labelsTestId={TEST_IDS.TIMER_UP_NEXT_CAPTION}
      className={className}
    />
  );
};
