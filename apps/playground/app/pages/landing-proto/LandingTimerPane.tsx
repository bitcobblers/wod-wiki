import type React from 'react';
import {
  Play,
  Pause,
  SkipForward,
  RotateCcw,
  Timer,
  Layers,
  Maximize2,
  ArrowRight,
  CheckCircle2,
} from 'lucide-react';
import {
  formatTimeMMSS,
  type IScriptRuntime,
  type SessionVisualPolarity,
} from '@bitcobblers/wod-wiki-engine';
import { useSessionClockProjection } from '@bitcobblers/wod-wiki-engine/react';
import { Badge, Button } from '@bitcobblers/wod-wiki-ui/primitives';
import type { LandingExecutionStatus } from './useLandingRuntime';
import { VisualStatePanel } from '@/panels/visual-state-panel';
import { TEST_IDS } from '@/lib/testIds';
import { cn } from '@/lib/utils';

export interface LandingTimerPaneProps {
  readonly runtime: IScriptRuntime | null;
  readonly executionStatus: LandingExecutionStatus;
  readonly elapsedTime: number;
  readonly canStart: boolean;
  readonly canNext: boolean;
  readonly isCompleted: boolean;
  readonly recordCount: number;
  readonly isExpanded: boolean;
  readonly isMobile: boolean;
  readonly onExpand: () => void;
  readonly onInspectData: () => void;
  readonly onStart: () => void;
  readonly onPause: () => void;
  readonly onNext: () => void;
  readonly onReset: () => void;
  readonly suppressExpandedTestId?: boolean;
}

export function resolvePolarityBadge(
  polarity: SessionVisualPolarity | undefined,
  status: LandingExecutionStatus,
): { label: string; className: string } {
  if (status === 'completed') {
    return {
      label: 'Complete',
      className: 'border-success/40 bg-success/15 text-success',
    };
  }
  if (status === 'idle') {
    return {
      label: 'Ready',
      className: 'border-border bg-muted text-muted-foreground',
    };
  }
  if (polarity === 'paused' || status === 'paused') {
    return {
      label: 'Paused',
      className: 'border-warning/40 bg-warning/15 text-warning',
    };
  }
  if (polarity === 'rest') {
    return {
      label: 'Rest',
      className: 'border-metric-rest/40 bg-metric-rest/15 text-metric-rest',
    };
  }
  if (polarity === 'final5') {
    return {
      label: 'Final 5s',
      className: 'border-destructive/40 bg-destructive/15 text-destructive',
    };
  }
  return {
    label: 'Work',
    className: 'border-primary/40 bg-primary/15 text-primary',
  };
}

export function LandingTimerPane({
  runtime,
  executionStatus,
  elapsedTime,
  canStart,
  canNext,
  isCompleted,
  recordCount,
  isExpanded,
  isMobile,
  onExpand,
  onInspectData,
  onStart,
  onPause,
  onNext,
  onReset,
  suppressExpandedTestId = false,
}: LandingTimerPaneProps) {
  const projectionStatus =
    executionStatus === 'error' ? 'idle' : executionStatus;

  const frame = useSessionClockProjection({
    runtime,
    executionStatus: projectionStatus,
    active: Boolean(runtime),
  });

  const isRunning = executionStatus === 'running';
  const isPaused = executionStatus === 'paused';
  const isIdle = executionStatus === 'idle';
  const displayMs = isIdle ? 0 : frame.displayMs || elapsedTime;
  const polarityBadge = resolvePolarityBadge(frame.polarity, executionStatus);
  const hasStarted = !isIdle || recordCount > 0;

  const stopBubble = (fn: () => void) => (e: React.MouseEvent<HTMLElement>) => {
    e.stopPropagation();
    fn();
  };

  if (!isExpanded) {
    return (
      <div
        onClick={onExpand}
        data-testid={TEST_IDS.LANDING_PHASE_TIMER}
        className="group relative flex h-full w-full flex-col justify-between text-left cursor-pointer"
      >
        {/* Flush header aligned horizontally across all 3 slices */}
        <div className="shrink-0 border-b border-border/60 bg-muted/25">
          <div
            className={cn(
              'flex h-10 items-center justify-between gap-2 px-4',
              !isMobile && 'ml-[36%] w-[33.5%]',
            )}
          >
            <div className="flex items-center gap-2 min-w-0">
              <Timer className="size-4 shrink-0 text-metric-time" aria-hidden="true" />
              <span className="truncate text-sm font-semibold tracking-tight text-foreground">
                Timer
              </span>
            </div>
            <span
              className={cn(
                'inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold',
                polarityBadge.className,
              )}
            >
              {polarityBadge.label}
            </span>
          </div>
        </div>

        <div
          className={cn(
            'flex min-h-0 flex-1 flex-col items-center justify-center px-4 py-3 text-center',
            !isMobile && 'mx-auto w-[30%] px-2',
          )}
        >
          <div className="mb-1 flex flex-wrap items-center justify-center gap-1.5">
            {frame.roundCurrent !== undefined && (
              <span className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-2 py-0.5 text-[11px] font-medium text-muted-foreground tabular-nums">
                <Layers className="size-3 text-metric-rounds" aria-hidden="true" />
                <span>
                  Rd {frame.roundCurrent}
                  {frame.roundTotal !== undefined ? `/${frame.roundTotal}` : ''}
                </span>
              </span>
            )}
            <span className="max-w-[16rem] truncate text-xs font-semibold text-foreground">
              {isCompleted ? 'Session Complete' : isIdle ? 'Ready to Start' : frame.mainLabel}
            </span>
          </div>

          <div
            data-testid={TEST_IDS.LANDING_TIMER_CLOCK}
            className={cn(
              'font-mono font-bold tracking-tight tabular-nums leading-none',
              isMobile ? 'text-4xl' : 'text-[clamp(2.25rem,3.6vw,3.25rem)]',
              frame.polarity === 'rest'
                ? 'text-metric-rest'
                : isCompleted
                  ? 'text-success'
                  : 'text-foreground',
            )}
          >
            {formatTimeMMSS(displayMs)}
          </div>

          <div className="mt-1.5 h-4 max-w-full truncate text-[11px] text-muted-foreground">
            {isCompleted ? (
              <span>{recordCount} records emitted</span>
            ) : frame.upNext ? (
              <span>Up next: {frame.upNext}</span>
            ) : (
              <span>Step through with Next</span>
            )}
          </div>

          {/* Direct interactive runtime controls — work without expanding */}
          <div
            className="mt-3 flex flex-wrap items-center justify-center gap-2"
            onClick={(e) => e.stopPropagation()}
          >
            {isCompleted ? (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={stopBubble(onReset)}
                  data-testid={TEST_IDS.LANDING_TIMER_RESET}
                  className="min-h-11 gap-1.5 rounded-full px-4"
                >
                  <RotateCcw className="size-3.5" aria-hidden="true" />
                  <span>Run Again</span>
                </Button>
                <Button
                  type="button"
                  variant="default"
                  size="sm"
                  onClick={stopBubble(onInspectData)}
                  data-testid={TEST_IDS.LANDING_TIMER_INSPECT_DATA}
                  className="min-h-11 gap-1.5 rounded-full px-4"
                >
                  <span>Inspect Data</span>
                  <ArrowRight className="size-3.5" aria-hidden="true" />
                </Button>
              </>
            ) : (
              <>
                <Button
                  type="button"
                  variant={isIdle ? 'default' : 'outline'}
                  size="sm"
                  onClick={stopBubble(isRunning ? onPause : onStart)}
                  disabled={!isRunning && !canStart}
                  data-testid={TEST_IDS.LANDING_TIMER_PLAY_PAUSE}
                  className="min-h-11 gap-1.5 rounded-full px-4"
                >
                  {isRunning ? (
                    <>
                      <Pause className="size-3.5" aria-hidden="true" />
                      <span>Pause</span>
                    </>
                  ) : (
                    <>
                      <Play className="size-3.5 fill-current" aria-hidden="true" />
                      <span>{isPaused ? 'Resume' : 'Start'}</span>
                    </>
                  )}
                </Button>

                <Button
                  type="button"
                  variant={isIdle ? 'outline' : 'default'}
                  size="sm"
                  onClick={stopBubble(onNext)}
                  disabled={!canNext}
                  data-testid={TEST_IDS.LANDING_TIMER_NEXT}
                  className="min-h-11 gap-1.5 rounded-full px-4 font-semibold"
                >
                  <span>Next</span>
                  <SkipForward className="size-3.5" aria-hidden="true" />
                </Button>

                {hasStarted && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={stopBubble(onReset)}
                    aria-label="Reset workout timer"
                    title="Reset workout timer"
                    data-testid={TEST_IDS.LANDING_TIMER_RESET}
                    className="min-h-11 min-w-11 rounded-full"
                  >
                    <RotateCcw className="size-4" aria-hidden="true" />
                  </Button>
                )}
              </>
            )}
          </div>
        </div>

        {/* Flush footer aligned horizontally across all 3 slices */}
        <div className="shrink-0 border-t border-border/50 bg-card/80">
          <div
            className={cn(
              'flex h-9 items-center justify-between gap-2 px-4 text-xs text-muted-foreground',
              !isMobile && 'ml-[30.5%] w-[33%]',
            )}
          >
            <span className="truncate font-mono text-[11px] tabular-nums">
              Session {formatTimeMMSS(isIdle ? 0 : frame.sessionElapsedMs || elapsedTime)}
            </span>
            <button
              type="button"
              onClick={stopBubble(onExpand)}
              className="inline-flex shrink-0 items-center gap-1 font-medium text-primary cursor-pointer hover:text-primary/80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <Maximize2 className="size-3" aria-hidden="true" />
              <span>Stack view</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid={suppressExpandedTestId ? undefined : TEST_IDS.LANDING_PHASE_TIMER_EXPANDED}
      className="grid h-full min-h-0 w-full grid-cols-1 divide-y divide-border lg:grid-cols-12 lg:divide-x lg:divide-y-0"
    >
      <div className="flex min-h-0 flex-col justify-between bg-card p-5 lg:col-span-7 lg:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span
              className={cn(
                'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold',
                polarityBadge.className,
              )}
            >
              {polarityBadge.label}
            </span>
            {frame.roundCurrent !== undefined && (
              <Badge variant="outline" className="gap-1 font-mono tabular-nums">
                <Layers className="size-3 text-metric-rounds" aria-hidden="true" />
                <span>
                  Round {frame.roundCurrent}
                  {frame.roundTotal !== undefined ? ` / ${frame.roundTotal}` : ''}
                </span>
              </Badge>
            )}
          </div>
          <span className="font-mono text-xs text-muted-foreground tabular-nums">
            Total {formatTimeMMSS(isIdle ? 0 : frame.sessionElapsedMs || elapsedTime)}
          </span>
        </div>

        <div className="my-4 flex flex-col items-center justify-center text-center">
          <p className="text-base font-semibold text-foreground sm:text-lg">
            {isCompleted ? (
              <span className="inline-flex items-center gap-1.5 text-success">
                <CheckCircle2 className="size-4" aria-hidden="true" />
                Session Complete
              </span>
            ) : isIdle ? (
              'Ready to Start'
            ) : (
              frame.mainLabel
            )}
          </p>
          {frame.subLabels && frame.subLabels.length > 0 && !isIdle && !isCompleted && (
            <p className="mt-1 text-xs text-muted-foreground">{frame.subLabels.join(' · ')}</p>
          )}

          <div
            data-testid={suppressExpandedTestId ? undefined : TEST_IDS.LANDING_TIMER_CLOCK_EXPANDED}
            className={cn(
              'mt-3 font-mono text-6xl font-bold tracking-tight tabular-nums sm:text-7xl',
              frame.polarity === 'rest'
                ? 'text-metric-rest'
                : isCompleted
                  ? 'text-success'
                  : 'text-foreground',
            )}
          >
            {formatTimeMMSS(displayMs)}
          </div>

          <p className="mt-2 min-h-5 text-xs text-muted-foreground">
            {isCompleted
              ? `${recordCount} execution records ready in Drill Down`
              : frame.upNext
                ? `Up next: ${frame.upNext}`
                : 'Click Next to complete the active block'}
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-2.5">
          {isCompleted ? (
            <>
              <Button
                type="button"
                variant="outline"
                onClick={onReset}
                className="min-h-11 gap-2 rounded-full px-5"
              >
                <RotateCcw className="size-4" aria-hidden="true" />
                <span>Run Again</span>
              </Button>
              <Button
                type="button"
                variant="default"
                onClick={onInspectData}
                className="min-h-11 gap-2 rounded-full px-5"
              >
                <span>Open Drill Down</span>
                <ArrowRight className="size-4" aria-hidden="true" />
              </Button>
            </>
          ) : (
            <>
              <Button
                type="button"
                variant={isIdle ? 'default' : 'outline'}
                onClick={isRunning ? onPause : onStart}
                disabled={!isRunning && !canStart}
                className="min-h-11 gap-2 rounded-full px-5"
              >
                {isRunning ? (
                  <>
                    <Pause className="size-4" aria-hidden="true" />
                    <span>Pause</span>
                  </>
                ) : (
                  <>
                    <Play className="size-4 fill-current" aria-hidden="true" />
                    <span>{isPaused ? 'Resume' : 'Start'}</span>
                  </>
                )}
              </Button>

              <Button
                type="button"
                variant={isIdle ? 'outline' : 'default'}
                onClick={onNext}
                disabled={!canNext}
                className="min-h-11 gap-2 rounded-full px-6 font-semibold"
              >
                <span>Next</span>
                <SkipForward className="size-4" aria-hidden="true" />
              </Button>

              <Button
                type="button"
                variant="ghost"
                onClick={onReset}
                disabled={!hasStarted}
                className="min-h-11 gap-1.5 rounded-full px-4"
              >
                <RotateCcw className="size-4" aria-hidden="true" />
                <span>Reset</span>
              </Button>
            </>
          )}
        </div>
      </div>

      <div className="flex min-h-0 flex-col bg-background lg:col-span-5">
        <div className="flex items-center justify-between border-b border-border bg-muted/30 px-4 py-2.5">
          <span className="text-xs font-semibold text-foreground">Live RuntimeStack</span>
          <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
            {runtime ? `${runtime.stack.count} active` : 'Idle'}
          </span>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {runtime ? (
            <VisualStatePanel />
          ) : (
            <div className="p-4 text-xs text-muted-foreground">
              Add a valid workout block in Markdown to inspect the runtime stack.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
