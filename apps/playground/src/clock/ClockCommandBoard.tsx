/**
 * ClockCommandBoard — the shared snapshot/dispatch command board.
 *
 * Presentational + self-contained: everything it renders is driven by the
 * `snapshot` / `dispatch` props (registry-free), so the browser hosts and the
 * Cast receiver mount the exact same component. Owns no state beyond UI-local
 * mode/key-check toggles and the shared keyboard digit buffer.
 *
 * Exports `ClockKeyLegend`, `ClockControlModeToggle` and `ClockKeyCheckDialog`
 * separately for hosts that want only the chrome (receiver idle screen).
 */

import React, { useEffect, useRef, useState } from 'react';
import { Delete } from 'lucide-react';
import { ClockValueEntry } from '@/clock/ClockValueEntry';
import { TEST_IDS } from '@/lib/testIds';
import type { FocusProps } from '@/hooks/useSpatialNavigation';
import {
  getClockKeyMode,
  setClockKeyMode,
  useClockDraft,
  useClockDraftError,
  writeClockDraft,
  type ClockCommand,
  type ClockKeyMode,
  type ClockSnapshot,
} from './clockCommands';

export interface ClockCommandBoardProps {
  snapshot: ClockSnapshot;
  dispatch: (command: ClockCommand) => boolean;
  className?: string;
  /** Receiver D-pad focus wiring; no-op (undefined) on plain browser hosts. */
  getFocusProps?: (id: string) => FocusProps;
}


const HELP_TIP_NAVIGATION =
  'N / Numpad Enter Next · P / / Play · 8/2/4/6 Move · +/- Reps · * Values · Enter Select · Esc Stop · ? Shortcuts';
const HELP_TIP_KEYPAD =
  'N / Enter Next · P / / Play · 8/2/4/6 Move · +/- Reps · * Values · Esc Stop · ? Shortcuts';

/** The summary shown inside the `?` help tip (mode-adapted Enter semantics). */
export function clockHelpTipSummary(mode: ClockKeyMode): string {
  return mode === 'keypad' ? HELP_TIP_KEYPAD : HELP_TIP_NAVIGATION;
}

export function ClockKeyLegend({ mode, className }: { mode: ClockKeyMode; className?: string }): React.ReactElement {
  return (
    <p
      data-testid={TEST_IDS.CLOCK_LEGEND}
      className={`hidden sm:block px-3 text-[10px] leading-4 text-muted-foreground ${className ?? ''}`}
    >
      {clockHelpTipSummary(mode)}
    </p>
  );
}

export const ClockControlModeToggle: React.FC<{
  mode?: ClockKeyMode;
  onModeChange?: (mode: ClockKeyMode) => void;
  className?: string;
  /** Receiver D-pad focus wiring. */
  getFocusProps?: (id: string) => FocusProps;
}> = ({ mode, onModeChange, className, getFocusProps }) => {
  const [internalMode, setInternalMode] = useState<ClockKeyMode>(() => getClockKeyMode());
  const active = mode ?? internalMode;
  const select = (next: ClockKeyMode) => {
    setClockKeyMode(next);
    setInternalMode(next);
    onModeChange?.(next);
  };
  return (
    <div
      data-testid={TEST_IDS.CLOCK_KEY_MODE_TOGGLE}
      role="group"
      aria-label="Enter key mode"
      className={`inline-flex items-center rounded-full border border-border text-[10px] ${className ?? ''}`}
    >
      {(['navigation', 'keypad'] as const).map((m) => (
        <button
          key={m}
          type="button"
          aria-pressed={active === m}
          onClick={() => select(m)}
          {...getFocusProps?.(`board-keymode-${m}`)}
          className={`tv-focusable min-h-11 min-w-11 rounded-full px-3 py-2 text-xs font-medium ${active === m ? 'bg-foreground text-background' : 'text-muted-foreground hover:text-foreground'}`}
        >
          {m === 'navigation' ? 'Nav' : 'Keypad'}
        </button>
      ))}
    </div>
  );
};

interface KeyEventRecord {
  key: string;
  code: string;
  location: number;
  keyCode: number;
  repeat: boolean;
  count: number;
}

/** Live `key`/`code`/`location`/repeat probe for the hardware acceptance pass.
 * While open it owns the foreground: the shared keyboard listener ignores all
 * clock keys (body[data-clock-modal]) so the probe cannot mutate the workout. */
export const ClockKeyCheckDialog: React.FC<{
  open: boolean;
  onClose: () => void;
  getFocusProps?: (id: string) => FocusProps;
}> = ({ open, onClose, getFocusProps }) => {
  const [events, setEvents] = useState<KeyEventRecord[]>([]);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return undefined;
    document.body.dataset.clockModal = 'key-check';
    const previous = document.activeElement;
    closeRef.current?.focus({ preventScroll: true });
    return () => {
      delete document.body.dataset.clockModal;
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'NumpadEnter' || e.location === 3) e.preventDefault();
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      setEvents((prev) => {
        const last = prev[prev.length - 1];
        if (last && last.key === e.key && last.code === e.code && last.location === e.location) {
          return [...prev.slice(0, -1), { ...last, repeat: e.repeat, count: last.count + 1 }];
        }
        return [
          ...prev.slice(-7),
          // noinspection JSDeprecatedSymbols
          // eslint-disable-next-line @typescript-eslint/no-deprecated -- Key check diagnostic table records raw hardware/TV remote keyCode.
          { key: e.key, code: e.code, location: e.location, keyCode: e.keyCode, repeat: e.repeat, count: 1 },
        ];
      });
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[140] flex items-center justify-center bg-black/60 p-4">
      <div
        data-testid={TEST_IDS.CLOCK_KEY_CHECK_DIALOG}
        role="dialog"
        aria-modal="true"
        onKeyDown={(e) => { if (e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); closeRef.current?.focus(); } }}
        aria-label="Key check"
        tabIndex={-1}
        data-clock-panel
        className="w-full max-w-md rounded-lg border border-border bg-background p-4 shadow-xl outline-none"
      >
        <p className="text-sm font-semibold">Key check</p>
        <p className="mt-1 text-xs text-muted-foreground">
          Press keys to record delivered key / code / location / repeat. Num Lock on and off, keypad and main Enter.
        </p>
        <table className="mt-3 w-full font-mono text-[11px]">
          <thead>
            <tr className="text-left text-muted-foreground">
              <th className="pr-2 font-medium">key</th>
              <th className="pr-2 font-medium">code</th>
              <th className="pr-2 font-medium">loc</th>
              <th className="pr-2 font-medium">keyCode</th>
              <th className="font-medium">repeat</th>
            </tr>
          </thead>
          <tbody>
            {events.map((ev, i) => (
              <tr key={i} className="border-t border-border/60">
                <td className="pr-2">{ev.key}</td>
                <td className="pr-2">{ev.code}</td>
                <td className="pr-2">{ev.location}</td>
                <td className="pr-2">{ev.keyCode}×{ev.count}</td>
                <td>{ev.repeat ? 'yes' : 'no'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="mt-3 flex justify-end">
          <button
            type="button"
            ref={closeRef}
            onClick={onClose}
            {...getFocusProps?.('board-keycheck-close')}
            className="tv-focusable min-h-11 min-w-11 rounded-md border border-border px-3 py-2 text-xs font-medium hover:bg-accent"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};

export const ClockCommandBoard: React.FC<ClockCommandBoardProps> = ({
  snapshot,
  dispatch,
  className,
  getFocusProps,
}) => {
  const draft = useClockDraft();
  const draftError = useClockDraftError();
  const [mode] = useState<ClockKeyMode>(() => getClockKeyMode());

  const focus = (id: string) => getFocusProps?.(id);
  const entry = snapshot.entry ?? null;
  const previousField = useRef(entry?.fieldId ?? null);
  React.useLayoutEffect(() => {
    const field = entry?.fieldId ?? null;
    if (getFocusProps && previousField.current !== field) writeClockDraft('');
    previousField.current = field;
  }, [entry?.fieldId, getFocusProps]);
  const entryError = snapshot.error ?? draftError;
  const isCompleted = snapshot.status === 'completed' || snapshot.phase === 'review';
  const reps = Array.isArray(snapshot.reps) ? snapshot.reps : [];
  const selectedOccurrenceId = snapshot.selectedOccurrenceId ?? null;
  const rep = isCompleted
    ? null
    : (reps.find((r) => r.occurrenceId === selectedOccurrenceId) ?? null);
  const canEditReps =
    snapshot.phase === 'live' &&
    !isCompleted &&
    selectedOccurrenceId !== null &&
    rep !== null;

  // WW-286: the shortcut legend is no longer always-on. `?` toggles a compact
  // help tip; while it is open the clock modal flag keeps the shared keyboard
  // listener (and its Escape → stop-request path) out of the way.
  const [helpOpen, setHelpOpen] = useState(false);
  useEffect(() => {
    if (!helpOpen) return undefined;
    document.body.dataset.clockModal = 'help-tip';
    return () => {
      delete document.body.dataset.clockModal;
    };
  }, [helpOpen]);

  const entryOpen = entry != null;
  const stopPending = snapshot.stopRequested;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || e.metaKey || e.isComposing) return;
      const target = e.target as HTMLElement | null;
      const foreignInput =
        target != null &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      if (e.key === '?') {
        if (foreignInput) return;
        e.preventDefault();
        if (entryOpen || stopPending) return;
        setHelpOpen((open) => !open);
        return;
      }
      if (e.key === 'Escape' && helpOpen) {
        // Close the tip first — never trigger stop-request behind it.
        e.preventDefault();
        e.stopPropagation();
        setHelpOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [entryOpen, stopPending, helpOpen]);

  // The tip never lingers over the entry overlay or stop confirmation.
  useEffect(() => {
    if (entryOpen || stopPending) setHelpOpen(false);
  }, [entryOpen, stopPending]);

  return (
    <div data-testid={TEST_IDS.CLOCK_COMMAND_BOARD} className={className}>
      {entryError != null && (
        <p data-testid={TEST_IDS.CLOCK_ERROR} role="status" className="px-3 pt-1 text-xs text-destructive">
          {entryError}
        </p>
      )}
      {getFocusProps && snapshot.phase === 'ready' && entry == null && (
        <div className="flex justify-center py-2">
          <button
            type="button"
            {...focus('board-ready-start')}
            onClick={() => dispatch({ kind: 'ready-start' })}
            className="tv-focusable cursor-pointer rounded-2xl border border-primary bg-primary px-10 py-4 text-xl font-bold text-primary-foreground transition-transform focus-visible:outline-4 focus-visible:outline-ring"
          >
            Start Workout
          </button>
        </div>
      )}

      {!getFocusProps && mode === 'keypad' && entry == null && snapshot.phase !== 'review' && (
        <div
          role="group"
          aria-label="Numeric keypad"
          className="border-t border-border/60 px-3 py-2"
        >
          {reps.length > 0 && selectedOccurrenceId ? (
            <div className="grid w-full grid-cols-6 gap-1.5">
              {(['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'] as const).map((digit) => (
                <button
                  key={digit}
                  type="button"
                  aria-label={`Digit ${digit}`}
                  title={`Digit ${digit}`}
                  disabled={!canEditReps}
                  aria-disabled={!canEditReps}
                  onClick={() => {
                    if (draft.length < 5) writeClockDraft(draft + digit);
                  }}
                  {...focus(`board-keypad-${digit}`)}
                  className="min-h-11 min-w-11 w-full rounded-md border border-border bg-muted/40 font-mono text-sm font-semibold hover:bg-accent active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {digit}
                </button>
              ))}
              <button
                type="button"
                aria-label="Backspace"
                title="Backspace"
                disabled={!canEditReps || draft.length === 0}
                aria-disabled={!canEditReps || draft.length === 0}
                onClick={() => writeClockDraft(draft.slice(0, -1))}
                {...focus('board-keypad-back')}
                className="flex min-h-11 min-w-11 w-full items-center justify-center rounded-md border border-border px-2 text-xs font-medium hover:bg-accent disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Delete className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="Set reps"
                title="Set reps"
                disabled={!canEditReps || draft.length === 0}
                aria-disabled={!canEditReps || draft.length === 0}
                onClick={() => {
                  const value = Number.parseInt(draft, 10);
                  if (!Number.isSafeInteger(value) || value < 0) return;
                  if (dispatch({ kind: 'reps-set', occurrenceId: selectedOccurrenceId, value })) {
                    writeClockDraft('');
                  }
                }}
                {...focus('board-keypad-set')}
                className="min-h-11 min-w-11 w-full rounded-md bg-primary px-2 text-xs font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Set
              </button>
            </div>
          ) : (
            <p className="text-[11px] text-muted-foreground">
              {snapshot.phase === 'ready'
                ? 'Start the workout to enter reps.'
                : reps.length > 1
                  ? 'Select a movement above to enter reps.'
                  : 'No rep movements active for keypad entry.'}
            </p>
          )}
        </div>
      )}

      {helpOpen && entry == null && !snapshot.stopRequested && (
        <div
          data-testid={TEST_IDS.CLOCK_LEGEND}
          role="dialog"
          aria-label="Keyboard shortcuts"
          className="fixed inset-0 z-[125] flex items-end justify-center bg-background/40 p-4 sm:items-center"
        >
          <div className="w-full max-w-md rounded-lg border border-border bg-background p-4 shadow-lg">
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm font-semibold">Keyboard shortcuts</p>
              <button
                type="button"
                aria-label="Close shortcuts"
                data-testid={TEST_IDS.CLOCK_LEGEND_CLOSE}
                onClick={() => setHelpOpen(false)}
                className="min-h-11 min-w-11 rounded-md border border-border px-3 py-2 text-xs font-medium hover:bg-accent"
              >
                Close
              </button>
            </div>
            <p className="mt-2 font-mono text-[11px] leading-4 text-muted-foreground">
              {clockHelpTipSummary(mode)}
            </p>
          </div>
        </div>
      )}

      {entry != null && (
        <div
          data-testid={TEST_IDS.CLOCK_ENTRY_OVERLAY}
          className="fixed inset-0 z-[120] flex items-center justify-center bg-background/80 p-4"
        >
          {/* data-clock-entry scopes the entry card's own key handling: the
              shared keyboard listener ignores events from inside this card so
              the card's Enter/Save never double-dispatches. */}
          <div data-clock-entry role="dialog" aria-modal="true" aria-label={`Enter ${entry.label}`} className="w-full max-w-md rounded-lg border border-border bg-background p-4 shadow-lg">
            <p className="mb-1 text-sm font-semibold">{entry.label}</p>
            <p className="mb-3 text-xs text-muted-foreground">
              {entry.intent === 'actual' ? 'Actual' : 'Target'} {entry.metricType}{entry.unit ? ` · ${entry.unit}` : ''} · {snapshot.status}
            </p>
            <ClockValueEntry
              key={entry.fieldId}
              entry={entry}
              saving={snapshot.saving}
              error={entryError}
              draft={draft}
              onSave={(value) => { dispatch({ kind: 'entry-save', fieldId: entry.fieldId, value }); }}
              onCancel={() => dispatch({ kind: 'entry-cancel' })}
              onSkip={
                entry.required
                  ? undefined
                  : () => dispatch({ kind: 'entry-skip', fieldId: entry.fieldId })
              }
              onChoice={(index) => dispatch({ kind: 'choice-select', fieldId: entry.fieldId, index })}
              onDraftChange={writeClockDraft}
              getFocusProps={getFocusProps}
            />
          </div>
        </div>
      )}

      {snapshot.stopRequested && (
        <div className="fixed inset-0 z-[130] flex items-center justify-center bg-background/80 p-6">
          <div
            data-testid={TEST_IDS.CLOCK_STOP_CONFIRM}
            role="alertdialog"
            aria-label="Stop workout?"
            aria-modal="true"
            className="w-full max-w-md rounded-2xl border border-border bg-card p-6 text-center text-card-foreground shadow-2xl"
            onKeyDown={(e) => {
              if (e.key === 'Tab') {
                e.preventDefault();
                e.stopPropagation();
                const controls = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('button'));
                if (controls.length === 0) return;
                const idx = controls.indexOf(document.activeElement as HTMLButtonElement);
                const step = e.shiftKey ? -1 : 1;
                const nextIdx = idx === -1 ? 0 : (idx + step + controls.length) % controls.length;
                controls[nextIdx]?.focus();
              }
            }}
          >
            <p className="text-lg font-bold text-foreground">Stop workout?</p>
            <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
              Save partial results to history, discard this run, or keep going.
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-3">
              <button
                type="button"
                autoFocus
                data-testid={TEST_IDS.CLOCK_STOP_CONFIRM_CANCEL}
                className="tv-focusable min-h-12 cursor-pointer rounded-xl border border-border bg-muted px-4 py-2.5 text-sm font-semibold text-foreground transition-colors hover:border-primary/60"
                {...focus('board-stop-cancel')}
                onClick={() => dispatch({ kind: 'stop-cancel' })}
              >
                Keep going
              </button>
              <button
                type="button"
                data-testid={TEST_IDS.CLOCK_STOP_CONFIRM_DISCARD}
                className="tv-focusable min-h-12 cursor-pointer rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-semibold text-muted-foreground transition-colors hover:border-primary/60 hover:text-foreground"
                {...focus('board-stop-discard')}
                onClick={() => dispatch({ kind: 'stop-discard' })}
              >
                Discard
              </button>
              <button
                type="button"
                data-testid={TEST_IDS.CLOCK_STOP_CONFIRM_ACCEPT}
                className="tv-focusable min-h-12 cursor-pointer rounded-xl border border-destructive bg-destructive px-4 py-2.5 text-sm font-semibold text-destructive-foreground transition-opacity hover:opacity-90"
                {...focus('board-stop-confirm')}
                onClick={() => dispatch({ kind: 'stop-confirm' })}
              >
                Stop — keep partial results
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
