/**
 * Live UI Preview at a frozen RuntimeStepSnapshot.
 *
 * Renders the real Playground Wall Clock (`TimerStackView`) and Analytics /
 * Session Outputs surface (`LiveSessionTelemetry` + `SessionOutputsTable`)
 * synchronized to the currently selected timeline step.
 */

import { useMemo } from 'react';
import { Activity, ArrowRight, Clock, Timer } from 'lucide-react';
import {
  formatActionToken,
  formatDurationToken,
  type RuntimeScenarioAction,
  type RuntimeStepSnapshot,
} from '@bitcobblers/wod-wiki-engine';
import { TimerStackView } from '@/components/organisms/workout/TimerStackView';
import { PanelSizeProvider } from '@/panels/panel-system/PanelSizeContext';
import type { ITimerDisplayEntry } from '@/clock/types/DisplayTypes';
import { SessionOutputsTable } from '../workbench/LanguageWorkbench';

function formatMs(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export interface StepUiPreviewProps {
  snapshot: RuntimeStepSnapshot;
  /** Optional callback for interactive builder mode so clicking clock buttons appends steps. */
  onDispatchAction?: (action: RuntimeScenarioAction) => void;
}

export function StepUiPreview({ snapshot, onDispatchAction }: StepUiPreviewProps) {
  const { clockFrame, telemetry, rawOutputs } = snapshot;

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
                onPause={() => onDispatchAction?.({ kind: 'event', name: 'timer:pause' })}
                onStop={() => onDispatchAction?.({ kind: 'event', name: 'abort' })}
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

      {/* Section 2: Analytics & Session Outputs at this step */}
      <section
        className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/50 overflow-hidden"
        data-testid="step-analytics-preview"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-900/60 px-4 py-2.5">
          <div className="flex items-center gap-2 text-xs font-semibold">
            <Activity size={14} className="text-emerald-500" />
            <span>Analytics &amp; Session Outputs</span>
            <span className="font-mono text-[11px] font-normal text-slate-500 dark:text-slate-400">
              {rawOutputs.length} outputs · {telemetry.splits.length} splits ·{' '}
              {telemetry.summaries.length} summary metrics
            </span>
          </div>
        </div>

        <div className="space-y-4 p-4">
          {/* Summary Metrics & Round Splits */}
          {(telemetry.summaries.length > 0 || telemetry.splits.length > 0) && (
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
              {telemetry.summaries.length > 0 && (
                <div className="md:col-span-5 space-y-1.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Summary Metrics
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {telemetry.summaries.map((m) => (
                      <div
                        key={m.key}
                        className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/40 px-2.5 py-2"
                      >
                        <div className="truncate text-[10px] text-slate-500 dark:text-slate-400">
                          {m.label}
                        </div>
                        <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums">
                          {Number.isInteger(m.value) ? m.value : m.value.toFixed(1)}
                          {m.unit ? (
                            <span className="ml-1 text-[11px] font-normal text-slate-500">
                              {m.unit}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {telemetry.splits.length > 0 && (
                <div
                  className={`${
                    telemetry.summaries.length > 0 ? 'md:col-span-7' : 'md:col-span-12'
                  } space-y-1.5`}
                >
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Round &amp; Effort Splits
                  </div>
                  <div className="max-h-44 overflow-auto rounded-lg border border-slate-200 dark:border-slate-700">
                    <table className="w-full text-left text-[11px]">
                      <thead className="bg-slate-50 dark:bg-slate-800/60 text-[10px] uppercase text-slate-500 dark:text-slate-400">
                        <tr>
                          <th className="px-2.5 py-1.5 font-semibold">Segment</th>
                          <th className="px-2.5 py-1.5 font-semibold">Round</th>
                          <th className="px-2.5 py-1.5 font-semibold text-right">Duration</th>
                          <th className="px-2.5 py-1.5 font-semibold text-right">Delta</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                        {telemetry.splits.map((row) => (
                          <tr key={row.id}>
                            <td className="px-2.5 py-1.5 font-medium">{row.label}</td>
                            <td className="px-2.5 py-1.5 font-mono text-slate-500">
                              {row.round !== undefined
                                ? `R${row.round}${row.totalRounds !== undefined ? `/${row.totalRounds}` : ''}`
                                : '—'}
                            </td>
                            <td className="px-2.5 py-1.5 text-right font-mono tabular-nums">
                              {formatMs(row.elapsedMs)}
                            </td>
                            <td className="px-2.5 py-1.5 text-right font-mono">
                              {row.deltaLabel ? (
                                <span
                                  className={`rounded px-1.5 py-0.5 text-[10px] ${
                                    row.deltaMs && row.deltaMs > 0
                                      ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                      : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                  }`}
                                >
                                  {row.deltaLabel}
                                </span>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Full Session Outputs Table + WQL Filter */}
          <div>
            {rawOutputs.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 p-6 text-center text-xs text-slate-400">
                No session outputs emitted yet at Step #{snapshot.stepIndex}. Advance the timeline
                to watch outputs and analytics accumulate.
              </div>
            ) : (
              <SessionOutputsTable outputs={[...rawOutputs]} initialQuery="all" />
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
