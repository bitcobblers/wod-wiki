/**
 * Live UI Preview at a frozen RuntimeStepSnapshot.
 *
 * Renders the real Playground Wall Clock (`TimerStackView`) and Analytics /
 * Session Outputs surface (`LiveSessionTelemetry` + `SessionOutputsTable`)
 * synchronized to the currently selected timeline step.
 */

import { useMemo } from 'react';
import { ArrowRight, Clock, Timer } from 'lucide-react';
import {
  formatActionToken,
  formatDurationToken,
  type IOutputStatement,
  type RuntimeScenarioAction,
  type RuntimeStepSnapshot,
} from '@bitcobblers/wod-wiki-engine';
import {
  createRuntimeTrace,
  type RuntimeTrace,
  type ScenarioAssertionDiff,
} from '@bitcobblers/wod-wiki-lang';
import { TimerStackView } from '@/components/organisms/workout/TimerStackView';
import { PanelSizeProvider } from '@/panels/panel-system/PanelSizeContext';
import type { ITimerDisplayEntry } from '@/clock/types/DisplayTypes';
import { TraceAnalyticsPanel } from './TraceAnalyticsPanel';

function formatMs(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export interface StepUiPreviewProps {
  snapshot: RuntimeStepSnapshot;
  /** Scenario-level RuntimeTrace (falls back to step-scoped trace if omitted). */
  trace?: RuntimeTrace;
  /** Canonical full output stream (defaults to snapshot.rawOutputs). */
  outputs?: readonly IOutputStatement[];
  /** Finalized analytics output statements from the scenario run. */
  finalizedAnalytics?: readonly IOutputStatement[];
  /** Scenario-level assertion diffs from `runRuntimeScenario`. */
  assertionDiffs?: readonly ScenarioAssertionDiff[];
  /** Currently pinned scenario-level assertion expressions. */
  pinnedAssertions?: readonly string[];
  /** Optional callback to pin a trace assertion expression from the inspector. */
  onPinAssertion?: (expression: string) => void;
  /** Optional callback to remove a pinned trace assertion expression. */
  onRemoveAssertion?: (expression: string) => void;
  /** Optional callback for interactive builder mode so clicking clock buttons appends steps. */
  onDispatchAction?: (action: RuntimeScenarioAction) => void;
}

export function StepUiPreview({
  snapshot,
  trace,
  outputs,
  finalizedAnalytics,
  assertionDiffs,
  pinnedAssertions,
  onPinAssertion,
  onRemoveAssertion,
  onDispatchAction,
}: StepUiPreviewProps) {
  const { clockFrame, telemetry, rawOutputs } = snapshot;

  const effectiveOutputs = outputs ?? rawOutputs;
  const effectiveTrace = useMemo(
    () =>
      trace ??
      createRuntimeTrace({
        outputs: effectiveOutputs,
        telemetry,
        finalizedAnalytics,
      }),
    [trace, effectiveOutputs, telemetry, finalizedAnalytics],
  );

  const primaryTimerEntry: ITimerDisplayEntry = useMemo(
    () => ({
      id: 'scenario-primary-timer',
      ownerId: snapshot.stack[snapshot.stack.length - 1]?.key ?? 'session',
      timerMemoryId: '',
      label: clockFrame.mainLabel,
      format: clockFrame.direction,
      durationMs: clockFrame.durationMs,
      role: 'primary',
      accumulatedMs: clockFrame.displayMs,
    }),
    [clockFrame, snapshot.stack],
  );

  const secondaryTimerEntries: ITimerDisplayEntry[] = useMemo(
    () =>
      clockFrame.secondaryTimers.map((sec) => ({
        id: sec.id,
        ownerId: sec.id,
        timerMemoryId: '',
        label: sec.label,
        format: sec.direction,
        durationMs: sec.durationMs,
        role: 'auto',
        accumulatedMs: sec.displayMs,
      })),
    [clockFrame.secondaryTimers],
  );

  return (
    <div className="space-y-4 pt-2" data-testid="step-ui-preview">
      {/* Section 1: Wall Clock Screen at this step */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/50 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-900/60 px-4 py-2.5">
          <div className="flex items-center gap-2 text-xs font-semibold">
            <Clock size={14} className="text-indigo-500" />
            <span>Wall Clock Screen</span>
            <span className="font-mono text-[11px] font-normal text-slate-500 dark:text-slate-400">
              at Step #{snapshot.stepIndex} ({formatActionToken(snapshot.action)} · T+
              {formatDurationToken(snapshot.clockMs)})
            </span>
          </div>
          {clockFrame.upNext && (
            <span className="inline-flex items-center gap-1 rounded-full bg-slate-200/70 dark:bg-slate-800 px-2.5 py-0.5 text-[11px] text-slate-600 dark:text-slate-300">
              <ArrowRight size={11} />
              Up next: <strong className="font-medium">{clockFrame.upNext}</strong>
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 p-4">
          <div className="md:col-span-8 rounded-lg border border-slate-200/80 dark:border-slate-700/80 bg-slate-50/40 dark:bg-slate-950/40 p-2 min-h-[220px] flex flex-col justify-center">
            <PanelSizeProvider>
              <TimerStackView
                elapsedMs={clockFrame.displayMs}
                hasActiveBlock={snapshot.depth > 0}
                onStart={() => onDispatchAction?.({ kind: 'next' })}
                onPause={() => onDispatchAction?.({ kind: 'pause' })}
                onStop={() => onDispatchAction?.({ kind: 'abort' })}
                onNext={() => onDispatchAction?.({ kind: 'next' })}
                onAction={(eventName) => {
                  if (!onDispatchAction) return;
                  if (eventName === 'next') onDispatchAction({ kind: 'next' });
                  else onDispatchAction({ kind: 'event', name: eventName });
                }}
                isRunning={clockFrame.status === 'running'}
                isPaused={clockFrame.status === 'paused'}
                disableNext={!onDispatchAction || clockFrame.status === 'paused' || snapshot.depth === 0}
                primaryTimer={primaryTimerEntry}
                subLabels={clockFrame.subLabels}
                secondaryTimers={secondaryTimerEntries}
              />
            </PanelSizeProvider>
          </div>

          {/* Right rail: concise live telemetry snapshot beside the clock */}
          <div className="md:col-span-4 flex flex-col justify-between gap-3 rounded-lg border border-slate-200/80 dark:border-slate-700/80 bg-slate-50/50 dark:bg-slate-950/30 p-3 text-xs">
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                <Timer size={12} />
                Clock Readout
              </div>
              <dl className="grid grid-cols-2 gap-y-1.5 text-[11px]">
                <dt className="text-slate-500 dark:text-slate-400">Session Elapsed</dt>
                <dd className="text-right font-mono font-medium">
                  {formatMs(clockFrame.sessionElapsedMs)}
                </dd>
                <dt className="text-slate-500 dark:text-slate-400">Polarity</dt>
                <dd className="text-right font-mono font-medium uppercase">
                  {clockFrame.polarity}
                </dd>
                <dt className="text-slate-500 dark:text-slate-400">Status</dt>
                <dd className="text-right font-mono font-medium uppercase">{clockFrame.status}</dd>
                <dt className="text-slate-500 dark:text-slate-400">Active Blocks</dt>
                <dd className="text-right font-mono font-medium">{snapshot.depth}</dd>
              </dl>
            </div>

            {clockFrame.secondaryTimers.length > 0 && (
              <div className="space-y-1 border-t border-slate-200 dark:border-slate-700 pt-2">
                <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Secondary Timers
                </div>
                {clockFrame.secondaryTimers.map((sec) => (
                  <div
                    key={sec.id}
                    className="flex items-center justify-between font-mono text-[11px]"
                  >
                    <span className="truncate text-slate-600 dark:text-slate-300">{sec.label}</span>
                    <span className="font-semibold">{formatMs(sec.displayMs)}</span>
                  </div>
                ))}
              </div>
            )}

            {!onDispatchAction && (
              <div className="border-t border-slate-200 dark:border-slate-700 pt-2 text-[10px] text-slate-400">
                Frozen preview — scrub the timeline above to inspect each step.
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Section 2: Dual-Lens Trace & Analytics Inspector */}
      <TraceAnalyticsPanel
        trace={effectiveTrace}
        outputs={effectiveOutputs}
        finalizedAnalytics={finalizedAnalytics}
        telemetry={telemetry}
        assertionDiffs={assertionDiffs}
        pinnedAssertions={pinnedAssertions}
        onPinAssertion={onPinAssertion}
        onRemoveAssertion={onRemoveAssertion}
        data-testid="step-analytics-preview"
      />
    </div>
  );
}
