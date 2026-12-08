import { Link } from 'react-router-dom';
import { Check, Play, Square, ArrowRight, RotateCcw } from 'lucide-react';
import { Button } from '@bitcobblers/wod-wiki-ui/primitives';
import { ROUTE_PATTERNS } from '../../lib/routes';
import { TEST_IDS } from '@/lib/testIds';
import {
  LANDING_EXAMPLES,
  WALKTHROUGH_STEPS,
  type WalkthroughProgressState,
} from './landingExamples';
import { cn } from '@/lib/utils';

export interface LandingWalkthroughBarProps {
  readonly activeExampleId: string;
  readonly onSelectExample: (exampleId: string) => void;
  readonly activeStepIndex: number;
  readonly onSelectStep: (index: number) => void;
  readonly progress: WalkthroughProgressState;
  readonly onStepAction: (stepId: string) => void;
  readonly isAutoDemoPlaying: boolean;
  readonly onToggleAutoDemo: () => void;
  readonly onResetAll: () => void;
}

export function LandingWalkthroughBar({
  activeExampleId,
  onSelectExample,
  activeStepIndex,
  onSelectStep,
  progress,
  onStepAction,
  isAutoDemoPlaying,
  onToggleAutoDemo,
  onResetAll,
}: LandingWalkthroughBarProps) {
  const activeStep = WALKTHROUGH_STEPS[activeStepIndex] ?? WALKTHROUGH_STEPS[0]!;
  const completedCount = WALKTHROUGH_STEPS.filter((step) => step.isComplete(progress)).length;
  const allComplete = completedCount === WALKTHROUGH_STEPS.length;

  return (
    <section
      aria-label="Guided walkthrough and starter examples"
      data-testid={TEST_IDS.LANDING_WALKTHROUGH_BAR}
      className="rounded-2xl border border-border bg-card p-3.5 sm:p-5"
    >
      <div className="flex flex-col gap-3 border-b border-border pb-3.5 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Starter workouts">
          <span className="mr-1 text-xs font-medium text-muted-foreground">Examples:</span>
          {LANDING_EXAMPLES.map((example) => {
            const isSelected = example.id === activeExampleId;
            return (
              <button
                key={example.id}
                type="button"
                onClick={() => onSelectExample(example.id)}
                data-testid={`landing-example-${example.id}`}
                aria-pressed={isSelected}
                className={cn(
                  'min-h-9 rounded-full border px-3 py-1 text-xs font-medium transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                  isSelected
                    ? 'border-primary bg-primary/12 text-primary font-semibold'
                    : 'border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground',
                )}
              >
                {example.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant={isAutoDemoPlaying ? 'destructive' : 'outline'}
            size="sm"
            onClick={onToggleAutoDemo}
            data-testid={TEST_IDS.LANDING_AUTO_DEMO_TOGGLE}
            className="min-h-10 gap-1.5 rounded-full px-4"
          >
            {isAutoDemoPlaying ? (
              <>
                <Square className="size-3.5 fill-current" aria-hidden="true" />
                <span>Stop Demo</span>
              </>
            ) : (
              <>
                <Play className="size-3.5 fill-current" aria-hidden="true" />
                <span>Auto-Demo</span>
              </>
            )}
          </Button>
          {allComplete && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onResetAll}
              className="min-h-10 gap-1.5 rounded-full px-3 text-muted-foreground"
            >
              <RotateCcw className="size-3.5" aria-hidden="true" />
              <span>Restart</span>
            </Button>
          )}
        </div>
      </div>

      <div className="mt-3.5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0 flex-1 space-y-2">
          <div
            className="flex flex-wrap items-center gap-1.5"
            role="tablist"
            aria-label="Walkthrough steps"
          >
            {WALKTHROUGH_STEPS.map((step, index) => {
              const done = step.isComplete(progress);
              const isCurrent = index === activeStepIndex;
              return (
                <button
                  key={step.id}
                  type="button"
                  role="tab"
                  aria-selected={isCurrent}
                  onClick={() => onSelectStep(index)}
                  data-testid={`landing-walkthrough-step-${step.id}`}
                  className={cn(
                    'inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                    isCurrent
                      ? 'border-primary bg-primary text-primary-foreground'
                      : done
                        ? 'border-success/40 bg-success/10 text-success'
                        : 'border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground',
                  )}
                >
                  {done ? (
                    <Check className="size-3.5 shrink-0" aria-hidden="true" />
                  ) : (
                    <span className="font-mono text-[11px] tabular-nums">{index + 1}</span>
                  )}
                  <span>{step.title}</span>
                </button>
              );
            })}
          </div>

          <p className="text-sm text-muted-foreground leading-relaxed">
            <span className="font-semibold text-foreground">{activeStep.title}:</span>{' '}
            {activeStep.body}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-3">
          <span className="font-mono text-xs text-muted-foreground tabular-nums">
            {completedCount}/{WALKTHROUGH_STEPS.length} done
          </span>
          {allComplete ? (
            <Link
              to={ROUTE_PATTERNS.journal}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-primary px-4 text-xs font-semibold text-primary-foreground no-underline transition-colors hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <span>Open Full App</span>
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          ) : (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => onStepAction(activeStep.id)}
              data-testid={TEST_IDS.LANDING_WALKTHROUGH_ACTION}
              className="min-h-11 gap-1.5 rounded-full px-4 font-semibold"
            >
              <span>{activeStep.actionLabel}</span>
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}
