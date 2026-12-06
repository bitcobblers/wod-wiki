/**
 * Focused visual inspector for a single frozen RuntimeStepSnapshot.
 *
 * Surfaces the essential workflow state inline (clock projection, call stack,
 * push/pop diffs, and pinned assertions) while tucking per-block raw metrics,
 * emitted output logs, and assertion-pinning menus behind popovers and dialogs.
 */

import { useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  Clock,
  Layers,
  MinusCircle,
  Pin,
  PlusCircle,
  Radio,
  Tag,
  X,
  XCircle,
} from 'lucide-react';
import {
  formatActionToken,
  formatDurationToken,
  type RuntimeStepExpectation,
  type RuntimeStepSnapshot,
} from '@bitcobblers/wod-wiki-engine';
import { ScenarioDialog, ScenarioPopover } from './OverlayPrimitives';

const POLARITY_BADGE: Record<string, string> = {
  work: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  rest: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
  final5: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  paused: 'bg-slate-500/15 text-slate-700 dark:text-slate-300',
  overrun: 'bg-red-500/15 text-red-700 dark:text-red-300',
};

const STATUS_BADGE: Record<string, string> = {
  idle: 'bg-slate-500/15 text-slate-600 dark:text-slate-300',
  running: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  paused: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  completed: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300',
};

function formatClockMs(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export interface StepInspectorProps {
  snapshot: RuntimeStepSnapshot;
  editable?: boolean;
  onUpdateNote?: (note: string) => void;
  onUpdateExpect?: (next: RuntimeStepExpectation | undefined) => void;
}

export function StepInspector({
  snapshot,
  editable = false,
  onUpdateNote,
  onUpdateExpect,
}: StepInspectorProps) {
  const [pinMenuOpen, setPinMenuOpen] = useState(false);
  const [outputsOpen, setOutputsOpen] = useState(false);
  const [openMetricBlockKey, setOpenMetricBlockKey] = useState<string | null>(null);

  const pushedKeys = new Set(snapshot.pushedBlocks.map((b) => b.key));
  const exp = snapshot.expect ?? {};

  const pinField = <K extends keyof RuntimeStepExpectation>(
    key: K,
    value: RuntimeStepExpectation[K],
  ) => {
    if (!onUpdateExpect) return;
    onUpdateExpect({ ...exp, [key]: value });
    setPinMenuOpen(false);
  };

  const removeField = (key: keyof RuntimeStepExpectation) => {
    if (!onUpdateExpect) return;
    const next = { ...exp };
    delete next[key];
    onUpdateExpect(Object.keys(next).length > 0 ? next : undefined);
  };

  const firstRoundBlock = snapshot.stack.find((b) => b.round !== undefined);
  const firstPopReason =
    snapshot.poppedBlocks.find((b) => b.completionReason)?.completionReason ??
    snapshot.outputsAdded.find((o) => o.popReason)?.popReason;

  const pinAllActuals = () => {
    if (!onUpdateExpect) return;
    const next: RuntimeStepExpectation = {
      depth: snapshot.depth,
      stack: snapshot.stack.map((b) => b.blockType),
      status: snapshot.clockFrame.status,
      ...(firstRoundBlock?.round
        ? {
            round: {
              blockType: firstRoundBlock.blockType,
              current: firstRoundBlock.round.current,
              ...(firstRoundBlock.round.total !== undefined
                ? { total: firstRoundBlock.round.total }
                : {}),
            },
          }
        : {}),
      ...(firstPopReason ? { popReason: firstPopReason } : {}),
    };
    onUpdateExpect(next);
    setPinMenuOpen(false);
  };

  const expectationKeys = snapshot.expect
    ? (Object.keys(snapshot.expect) as Array<keyof RuntimeStepExpectation>)
    : [];

  return (
    <div
      className="space-y-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/50 p-4 text-xs"
      data-testid="step-inspector"
    >
      {/* Hero State Summary */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-700 pb-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded bg-slate-100 dark:bg-slate-800 px-2 py-0.5 font-mono text-[11px] font-semibold">
              #{snapshot.stepIndex} {formatActionToken(snapshot.action)}
            </span>
            <span className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-500 dark:text-slate-400">
              <Clock size={12} />
              T+{formatDurationToken(snapshot.clockMs)}
            </span>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                STATUS_BADGE[snapshot.clockFrame.status] ?? STATUS_BADGE.idle
              }`}
            >
              {snapshot.clockFrame.status}
            </span>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                POLARITY_BADGE[snapshot.clockFrame.polarity] ?? POLARITY_BADGE.work
              }`}
            >
              {snapshot.clockFrame.polarity}
            </span>
          </div>
          <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {snapshot.clockFrame.mainLabel}
            {snapshot.clockFrame.subLabels && snapshot.clockFrame.subLabels.length > 0 && (
              <span className="ml-2 text-xs font-normal text-slate-500 dark:text-slate-400">
                · {snapshot.clockFrame.subLabels.join(' · ')}
              </span>
            )}
          </div>
        </div>

        <div className="text-right">
          <div className="font-mono text-xl font-semibold tabular-nums leading-none">
            {formatClockMs(snapshot.clockFrame.displayMs)}
          </div>
          {snapshot.clockFrame.durationMs !== undefined && (
            <div className="mt-1 font-mono text-[11px] text-slate-400">
              of {formatClockMs(snapshot.clockFrame.durationMs)} ({snapshot.clockFrame.direction})
            </div>
          )}
        </div>
      </div>

      {/* Optional collaborative step note */}
      {(editable || snapshot.note) && (
        <div>
          {editable && onUpdateNote ? (
            <input
              type="text"
              value={snapshot.note ?? ''}
              onChange={(e) => onUpdateNote(e.target.value)}
              placeholder="Add a note explaining what should happen on this step…"
              aria-label="Step note"
              className="w-full rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-950/40 px-2.5 py-1.5 text-xs placeholder:text-slate-400"
            />
          ) : (
            <p className="text-xs italic text-slate-500 dark:text-slate-400">{snapshot.note}</p>
          )}
        </div>
      )}

      {/* Call Stack (Root -> Leaf) */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            <Layers size={12} />
            Call Stack (depth {snapshot.depth})
          </span>
          <button
            type="button"
            onClick={() => setOutputsOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 px-2 py-1 text-[11px] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            data-testid="open-outputs-dialog"
          >
            <Radio size={12} />
            Outputs ({snapshot.outputsAdded.length} this step · {snapshot.totalOutputs} total)
          </button>
        </div>

        {snapshot.stack.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 px-3 py-3 text-center text-xs text-slate-500 dark:text-slate-400">
            Stack empty — session completed.
          </div>
        ) : (
          <div className="space-y-1.5">
            {snapshot.stack.map((block, idx) => {
              const isPushed = pushedKeys.has(block.key);
              const isLeaf = idx === snapshot.stack.length - 1;
              const metricsOpen = openMetricBlockKey === block.key;

              return (
                <div
                  key={block.key}
                  style={{ marginLeft: `${idx * 16}px` }}
                  className={`flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 ${
                    isPushed
                      ? 'border-emerald-400/70 bg-emerald-500/10'
                      : isLeaf
                        ? 'border-indigo-400/60 bg-indigo-500/5'
                        : 'border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40'
                  }`}
                >
                  <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {block.blockType}
                  </span>
                  <span className="text-xs text-slate-600 dark:text-slate-300">{block.label}</span>
                  {isPushed && (
                    <span className="inline-flex items-center gap-0.5 rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                      <PlusCircle size={10} /> pushed
                    </span>
                  )}
                  {block.round && (
                    <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-medium text-amber-800 dark:text-amber-300">
                      R {block.round.current}
                      {block.round.total !== undefined ? `/${block.round.total}` : ''}
                    </span>
                  )}
                  {block.timer && (
                    <span className="rounded bg-sky-500/15 px-1.5 py-0.5 font-mono text-[10px] text-sky-800 dark:text-sky-300">
                      {formatClockMs(block.timer.elapsedMs)}
                      {block.timer.durationMs !== undefined
                        ? ` / ${formatClockMs(block.timer.durationMs)}`
                        : ''}{' '}
                      {block.timer.direction}
                      {block.timer.paused ? ' (paused)' : ''}
                    </span>
                  )}

                  {block.displayMetrics.length > 0 && (
                    <div className="ml-auto">
                      <ScenarioPopover
                        open={metricsOpen}
                        onOpenChange={(next) => setOpenMetricBlockKey(next ? block.key : null)}
                        widthClass="w-72"
                        trigger={
                          <button
                            type="button"
                            onClick={() => setOpenMetricBlockKey(metricsOpen ? null : block.key)}
                            aria-expanded={metricsOpen}
                            aria-haspopup="dialog"
                            className="inline-flex items-center gap-1 rounded border border-slate-200 dark:border-slate-700 bg-white/80 dark:bg-slate-900/60 px-1.5 py-0.5 text-[10px] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <Tag size={10} />
                            {block.displayMetrics.length} metrics
                          </button>
                        }
                      >
                        <div className="space-y-1.5">
                          <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                            {block.blockType} Display Metrics
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {block.displayMetrics.map((m, mi) => (
                              <span
                                key={mi}
                                className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 font-mono text-[10px]"
                              >
                                {m}
                              </span>
                            ))}
                          </div>
                        </div>
                      </ScenarioPopover>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {snapshot.poppedBlocks.length > 0 && (
          <div className="space-y-1 pt-1">
            {snapshot.poppedBlocks.map((block) => (
              <div
                key={block.key}
                className="flex flex-wrap items-center gap-2 rounded-lg border border-red-300/70 dark:border-red-800/70 bg-red-500/10 px-3 py-1.5 text-[11px]"
              >
                <span className="inline-flex items-center gap-0.5 font-mono text-[10px] font-semibold text-red-700 dark:text-red-300">
                  <MinusCircle size={10} /> popped
                </span>
                <span className="font-mono font-medium">{block.blockType}</span>
                <span className="text-slate-600 dark:text-slate-300">{block.label}</span>
                {block.completionReason && (
                  <span className="ml-auto rounded bg-red-500/20 px-1.5 py-0.5 font-mono text-[10px] text-red-800 dark:text-red-200">
                    reason: {block.completionReason}
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Assertions Bar */}
      <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 dark:border-slate-700 pt-3">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
          Assertions
        </span>

        {expectationKeys.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {expectationKeys.map((field) => {
              const diff = snapshot.diffs.find((d) => d.field === field);
              const val = snapshot.expect![field];
              const displayVal =
                field === 'stack' && Array.isArray(val)
                  ? val.length === 0
                    ? '(empty)'
                    : val.join(' > ')
                  : field === 'assertions' && Array.isArray(val)
                    ? val.join('; ')
                    : field === 'round' && typeof val === 'object' && val !== null && !Array.isArray(val)
                      ? `${val.blockType ? `${val.blockType} ` : ''}${val.current}${val.total !== undefined ? `/${val.total}` : ''}`
                      : String(val);

              return (
                <span
                  key={field}
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[11px] ${
                    diff
                      ? 'bg-red-500/15 text-red-700 dark:text-red-300'
                      : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                  }`}
                >
                  {diff ? <XCircle size={11} /> : <CheckCircle2 size={11} />}
                  <span className="font-semibold">{field}:</span>
                  <span>{displayVal}</span>
                  {diff && <span className="opacity-80">(got {diff.actual})</span>}
                  {editable && (
                    <button
                      type="button"
                      onClick={() => removeField(field)}
                      className="ml-0.5 opacity-60 hover:opacity-100"
                      aria-label={`Remove ${field} assertion`}
                    >
                      <X size={10} />
                    </button>
                  )}
                </span>
              );
            })}
          </div>
        ) : (
          <span className="text-[11px] text-slate-400">None pinned</span>
        )}

        {editable && (
          <div className="ml-auto">
            <ScenarioPopover
              open={pinMenuOpen}
              onOpenChange={setPinMenuOpen}
              widthClass="w-56"
              trigger={
                <button
                  type="button"
                  onClick={() => setPinMenuOpen((o) => !o)}
                  aria-expanded={pinMenuOpen}
                  aria-haspopup="menu"
                  data-testid="pin-assertions-trigger"
                  className="inline-flex items-center gap-1 rounded-md border border-slate-300 dark:border-slate-600 px-2.5 py-1 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <Pin size={11} />
                  Pin assertion
                  <ChevronDown size={11} />
                </button>
              }
            >
              <div className="space-y-1 text-xs">
                <button
                  type="button"
                  onClick={pinAllActuals}
                  data-testid="pin-all-actuals"
                  className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left font-medium hover:bg-indigo-500/10 text-indigo-700 dark:text-indigo-300"
                >
                  <span>Pin all actuals</span>
                  <Pin size={11} />
                </button>
                <div className="my-1 border-t border-slate-200 dark:border-slate-700" />
                <button
                  type="button"
                  onClick={() => pinField('depth', snapshot.depth)}
                  className="flex w-full items-center justify-between rounded px-2 py-1 text-left hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <span>Depth</span>
                  <span className="font-mono text-[11px] text-slate-500">{snapshot.depth}</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    pinField(
                      'stack',
                      snapshot.stack.map((b) => b.blockType),
                    )
                  }
                  className="flex w-full items-center justify-between rounded px-2 py-1 text-left hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <span>Call stack</span>
                  <span className="font-mono text-[10px] text-slate-500">
                    {snapshot.stack.length} blocks
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => pinField('status', snapshot.clockFrame.status)}
                  className="flex w-full items-center justify-between rounded px-2 py-1 text-left hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <span>Status</span>
                  <span className="font-mono text-[11px] text-slate-500">
                    {snapshot.clockFrame.status}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => pinField('polarity', snapshot.clockFrame.polarity)}
                  className="flex w-full items-center justify-between rounded px-2 py-1 text-left hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <span>Polarity</span>
                  <span className="font-mono text-[11px] text-slate-500">
                    {snapshot.clockFrame.polarity}
                  </span>
                </button>
                {firstRoundBlock?.round && (
                  <button
                    type="button"
                    onClick={() =>
                      pinField('round', {
                        blockType: firstRoundBlock.blockType,
                        current: firstRoundBlock.round!.current,
                        ...(firstRoundBlock.round!.total !== undefined
                          ? { total: firstRoundBlock.round!.total }
                          : {}),
                      })
                    }
                    className="flex w-full items-center justify-between rounded px-2 py-1 text-left hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <span>Round</span>
                    <span className="font-mono text-[11px] text-slate-500">
                      {firstRoundBlock.round.current}
                      {firstRoundBlock.round.total !== undefined
                        ? `/${firstRoundBlock.round.total}`
                        : ''}
                    </span>
                  </button>
                )}
                {firstPopReason && (
                  <button
                    type="button"
                    onClick={() => pinField('popReason', firstPopReason)}
                    className="flex w-full items-center justify-between rounded px-2 py-1 text-left hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <span>Pop reason</span>
                    <span className="font-mono text-[11px] text-slate-500">{firstPopReason}</span>
                  </button>
                )}
              </div>
            </ScenarioPopover>
          </div>
        )}
      </div>

      {/* Outputs Dialog */}
      <ScenarioDialog
        open={outputsOpen}
        onClose={() => setOutputsOpen(false)}
        title={`Outputs at Step #${snapshot.stepIndex} (${formatActionToken(snapshot.action)})`}
        subtitle={`${snapshot.outputsAdded.length} emitted on this step · ${snapshot.totalOutputs} cumulative outputs`}
        data-testid="outputs-dialog"
      >
        {snapshot.outputsAdded.length === 0 ? (
          <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
            No outputs were emitted on this step.
          </div>
        ) : (
          <div className="space-y-2">
            {snapshot.outputsAdded.map((out) => (
              <div
                key={out.id}
                className="space-y-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/50 p-2.5 font-mono text-[11px]"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded bg-slate-200 dark:bg-slate-700 px-1.5 py-0.5 font-semibold">
                    {out.outputType}
                  </span>
                  <span className="text-slate-500">@{formatDurationToken(out.elapsedMs)}</span>
                  {out.popReason && (
                    <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-amber-800 dark:text-amber-200">
                      pop: {out.popReason}
                    </span>
                  )}
                  {out.completionReason && (
                    <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 text-indigo-700 dark:text-indigo-300">
                      {out.completionReason}
                    </span>
                  )}
                </div>
                {out.metrics.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {out.metrics.map((m, mi) => (
                      <span
                        key={mi}
                        className="rounded bg-white dark:bg-slate-900 px-1.5 py-0.5 text-[10px] text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700"
                      >
                        {m}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </ScenarioDialog>
    </div>
  );
}
