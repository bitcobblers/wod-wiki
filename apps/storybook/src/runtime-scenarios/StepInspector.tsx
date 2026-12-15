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
  work: 'bg-success/15 text-success',
  rest: 'bg-metric-rest/15 text-metric-rest',
  final5: 'bg-warning/15 text-warning',
  paused: 'bg-muted text-muted-foreground',
  overrun: 'bg-destructive/15 text-destructive',
};

const STATUS_BADGE: Record<string, string> = {
  idle: 'bg-muted text-muted-foreground',
  running: 'bg-success/15 text-success',
  paused: 'bg-warning/15 text-warning',
  completed: 'bg-primary/15 text-primary',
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
      className="space-y-4 rounded-xl border border-border bg-card p-4 text-xs text-card-foreground"
      data-testid="step-inspector"
    >
      {/* Hero State Summary */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded bg-muted px-2 py-0.5 font-mono text-[11px] font-semibold text-foreground">
              #{snapshot.stepIndex} {formatActionToken(snapshot.action)}
            </span>
            <span className="inline-flex items-center gap-1 font-mono text-[11px] text-muted-foreground">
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
          <div className="text-sm font-semibold text-foreground">
            {snapshot.clockFrame.mainLabel}
            {snapshot.clockFrame.subLabels && snapshot.clockFrame.subLabels.length > 0 && (
              <span className="ml-2 text-xs font-normal text-muted-foreground">
                · {snapshot.clockFrame.subLabels.join(' · ')}
              </span>
            )}
          </div>
        </div>

        <div className="text-right">
          <div className="font-mono text-xl font-semibold tabular-nums leading-none text-foreground">
            {formatClockMs(snapshot.clockFrame.displayMs)}
          </div>
          {snapshot.clockFrame.durationMs !== undefined && (
            <div className="mt-1 font-mono text-[11px] text-muted-foreground">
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
              className="w-full rounded-md border border-field-border bg-background px-2.5 py-1.5 text-xs text-foreground placeholder:text-field-placeholder"
            />
          ) : (
            <p className="text-xs italic text-muted-foreground">{snapshot.note}</p>
          )}
        </div>
      )}

      {/* Call Stack (Root -> Leaf) */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            <Layers size={12} />
            Call Stack (depth {snapshot.depth})
          </span>
          <button
            type="button"
            onClick={() => setOutputsOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-2 py-1 text-[11px] text-foreground hover:bg-muted"
            data-testid="open-outputs-dialog"
          >
            <Radio size={12} />
            Outputs ({snapshot.outputsAdded.length} this step · {snapshot.totalOutputs} total)
          </button>
        </div>

        {snapshot.stack.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border px-3 py-3 text-center text-xs text-muted-foreground">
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
                      ? 'border-success/50 bg-success/10'
                      : isLeaf
                        ? 'border-primary/50 bg-primary/10'
                        : 'border-border bg-muted/40'
                  }`}
                >
                  <span className="font-mono text-xs font-semibold text-foreground">
                    {block.blockType}
                  </span>
                  <span className="text-xs text-muted-foreground">{block.label}</span>
                  {isPushed && (
                    <span className="inline-flex items-center gap-0.5 rounded border border-success/40 bg-card px-1.5 py-0.5 font-mono text-[10px] font-medium text-success">
                      <PlusCircle size={10} /> pushed
                    </span>
                  )}
                  {block.round && (
                    <span className="rounded border border-metric-rounds/40 bg-card px-1.5 py-0.5 font-mono text-[10px] font-medium text-metric-rounds">
                      R {block.round.current}
                      {block.round.total !== undefined ? `/${block.round.total}` : ''}
                    </span>
                  )}
                  {block.timer && (
                    <span className="rounded border border-metric-time/40 bg-card px-1.5 py-0.5 font-mono text-[10px] text-metric-time tabular-nums">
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
                            className="inline-flex items-center gap-1 rounded border border-border bg-card px-1.5 py-0.5 text-[10px] text-foreground hover:bg-muted"
                          >
                            <Tag size={10} />
                            {block.displayMetrics.length} metrics
                          </button>
                        }
                      >
                        <div className="space-y-1.5">
                          <div className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                            {block.blockType} Display Metrics
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {block.displayMetrics.map((m, mi) => (
                              <span
                                key={mi}
                                className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-foreground"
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
                className="flex flex-wrap items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-1.5 text-[11px]"
              >
                <span className="inline-flex items-center gap-0.5 font-mono text-[10px] font-semibold text-destructive">
                  <MinusCircle size={10} /> popped
                </span>
                <span className="font-mono font-medium text-foreground">{block.blockType}</span>
                <span className="text-muted-foreground">{block.label}</span>
                {block.completionReason && (
                  <span className="ml-auto rounded border border-destructive/40 bg-card px-1.5 py-0.5 font-mono text-[10px] text-destructive">
                    reason: {block.completionReason}
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Assertions Bar */}
      <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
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
                      ? 'bg-destructive/15 text-destructive'
                      : 'bg-success/15 text-success'
                  }`}
                >
                  {diff ? <XCircle size={11} /> : <CheckCircle2 size={11} />}
                  <span className="font-semibold">{field}:</span>
                  <span>{displayVal}</span>
                  {diff && <span>(got {diff.actual})</span>}
                  {editable && (
                    <button
                      type="button"
                      onClick={() => removeField(field)}
                      className="ml-0.5 hover:opacity-80"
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
          <span className="text-[11px] text-muted-foreground">None pinned</span>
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
                  className="inline-flex items-center gap-1 rounded-md border border-field-border bg-card px-2.5 py-1 text-xs font-medium text-foreground hover:bg-muted"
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
                  className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left font-medium hover:bg-primary/10 text-primary"
                >
                  <span>Pin all actuals</span>
                  <Pin size={11} />
                </button>
                <div className="my-1 border-t border-border" />
                <button
                  type="button"
                  onClick={() => pinField('depth', snapshot.depth)}
                  className="flex w-full items-center justify-between rounded px-2 py-1 text-left text-foreground hover:bg-muted"
                >
                  <span>Depth</span>
                  <span className="font-mono text-[11px] text-muted-foreground">{snapshot.depth}</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    pinField(
                      'stack',
                      snapshot.stack.map((b) => b.blockType),
                    )
                  }
                  className="flex w-full items-center justify-between rounded px-2 py-1 text-left text-foreground hover:bg-muted"
                >
                  <span>Call stack</span>
                  <span className="font-mono text-[10px] text-muted-foreground">
                    {snapshot.stack.length} blocks
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => pinField('status', snapshot.clockFrame.status)}
                  className="flex w-full items-center justify-between rounded px-2 py-1 text-left text-foreground hover:bg-muted"
                >
                  <span>Status</span>
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {snapshot.clockFrame.status}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => pinField('polarity', snapshot.clockFrame.polarity)}
                  className="flex w-full items-center justify-between rounded px-2 py-1 text-left text-foreground hover:bg-muted"
                >
                  <span>Polarity</span>
                  <span className="font-mono text-[11px] text-muted-foreground">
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
                    className="flex w-full items-center justify-between rounded px-2 py-1 text-left text-foreground hover:bg-muted"
                  >
                    <span>Round</span>
                    <span className="font-mono text-[11px] text-muted-foreground">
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
                    className="flex w-full items-center justify-between rounded px-2 py-1 text-left text-foreground hover:bg-muted"
                  >
                    <span>Pop reason</span>
                    <span className="font-mono text-[11px] text-muted-foreground">{firstPopReason}</span>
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
          <div className="py-6 text-center text-xs text-muted-foreground">
            No outputs were emitted on this step.
          </div>
        ) : (
          <div className="space-y-2">
            {snapshot.outputsAdded.map((out) => (
              <div
                key={out.id}
                className="space-y-1.5 rounded-lg border border-border bg-muted/40 p-2.5 font-mono text-[11px]"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded bg-muted px-1.5 py-0.5 font-semibold text-foreground">
                    {out.outputType}
                  </span>
                  <span className="text-muted-foreground">@{formatDurationToken(out.elapsedMs)}</span>
                  {out.popReason && (
                    <span className="rounded bg-warning/15 px-1.5 py-0.5 text-warning">
                      pop: {out.popReason}
                    </span>
                  )}
                  {out.completionReason && (
                    <span className="rounded bg-primary/15 px-1.5 py-0.5 text-primary">
                      {out.completionReason}
                    </span>
                  )}
                </div>
                {out.metrics.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {out.metrics.map((m, mi) => (
                      <span
                        key={mi}
                        className="rounded bg-card px-1.5 py-0.5 text-[10px] text-foreground border border-border"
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
