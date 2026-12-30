"use client";

import { isSystemBindingToken, type DashboardToken } from '@bitcobblers/wod-wiki-wql';
import { RotateCcw } from 'lucide-react';
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from '@ui-sdk/react/segmented-control';
import { useRef } from 'react';
import { Input } from '../primitives/input';
import { cn } from '../utils/cn';

export interface DashboardTokenControlsProps {
  tokens: DashboardToken[];
  values: Record<string, string>;
  onChange?: (name: string, value: string) => void;
  /** True when local transient edits diverge from a read-only prebuilt board's defaults. */
  isModified?: boolean;
  /** Reset local transient edits back to defaults. */
  onReset?: () => void;
  /** Clone the prebuilt board into the vault preserving transient edits. */
  onCloneToSave?: () => void;
}

function ScalarTokenInput({
  name,
  value,
  disabled,
  onCommit,
}: {
  name: string;
  value: string;
  disabled?: boolean;
  onCommit: (value: string) => void;
}) {
  // Uncontrolled editing commits directly from the DOM input value on blur/Enter.
  // A controlled draft raced on blur when ui-sdk's input bridge or a transition had
  // not committed React state yet, silently dropping commits under load.
  // `committedRef` suppresses the duplicate commit from Enter followed by blur.
  const committedRef = useRef(value);

  const commit = (next: string) => {
    if (next === committedRef.current) return;
    committedRef.current = next;
    onCommit(next);
  };

  return (
    <Input
      key={value}
      type="text"
      defaultValue={value}
      disabled={disabled}
      onBlur={(e) => commit(e.currentTarget.value)}
      onKeyDown={(e) => {
        // eslint-disable-next-line @typescript-eslint/no-deprecated -- Safari/WebKit IME composition still emits keyCode 229 after compositionend
        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
        if (e.key === 'Enter') {
          commit(e.currentTarget.value);
          e.currentTarget.blur();
        }
      }}
      aria-label={`Token ${name}`}
      className="w-24 min-h-8 max-lg:min-h-11 rounded-lg border border-field-border bg-card px-2.5 py-1 text-xs max-lg:text-base font-mono tabular-nums text-foreground focus:outline-none focus:border-primary disabled:opacity-60"
    />
  );
}

export function DashboardTokenControls({
  tokens,
  values,
  onChange,
  isModified = false,
  onReset,
  onCloneToSave,
}: DashboardTokenControlsProps) {
  const visibleTokens = tokens.filter((t) => !isSystemBindingToken(t.name));
  if (visibleTokens.length === 0 && !isModified) return null;
  const readOnly = !onChange;

  return (
    <div
      data-testid="dashboard-token-controls"
      className="flex flex-wrap items-center gap-x-4 gap-y-2 mb-4"
    >
      {visibleTokens.map((token) => {
        const current = values[token.name] ?? token.values[0];
        return (
          <div key={token.name} className="flex items-center gap-2">
            <span className="font-mono text-xs text-muted-foreground">${token.name}</span>
            {token.isList ? (
              <SegmentedControl
                aria-label={`Token ${token.name}`}
                value={current}
                disabled={readOnly}
                onValueChange={(next) => {
                  if (next && next !== current) onChange?.(token.name, next);
                }}
                className="inline-flex items-center gap-0.5 rounded-lg border border-border bg-card p-0.5"
              >
                <SegmentedControlIndicator className="border-0 bg-transparent shadow-none" />
                {token.values.map((option) => (
                  <SegmentedControlItem
                    key={option}
                    value={option}
                    className={cn(
                      'min-h-8 max-lg:min-h-11 text-xs px-2.5 py-1 rounded-md transition-colors tabular-nums text-muted-foreground hover:text-foreground data-checked:bg-primary data-checked:text-primary-foreground data-checked:font-medium',
                      readOnly && 'cursor-default',
                    )}
                  >
                    {option}
                  </SegmentedControlItem>
                ))}
              </SegmentedControl>
            ) : readOnly ? (
              <span className="text-xs text-foreground font-mono tabular-nums">{current}</span>
            ) : (
              <ScalarTokenInput
                name={token.name}
                value={current}
                onCommit={(next) => onChange?.(token.name, next)}
              />
            )}
          </div>
        );
      })}

      {isModified && (
        <div
          data-testid="prebuilt-tokens-modified"
          className="flex flex-wrap items-center gap-2 rounded-full border border-warning/40 bg-warning/10 px-3 py-1 text-xs text-warning"
        >
          <span className="font-medium">Modified — Clone to save</span>
          {onReset && (
            <button
              type="button"
              data-testid="reset-transient-tokens"
              onClick={onReset}
              className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 max-lg:min-h-11 text-xs font-medium text-foreground hover:bg-muted/70 transition-colors"
            >
              <RotateCcw className="size-3" aria-hidden="true" />
              <span>Reset</span>
            </button>
          )}
          {onCloneToSave && (
            <button
              type="button"
              data-testid="clone-to-save-tokens"
              onClick={onCloneToSave}
              className="inline-flex items-center rounded-md bg-primary px-2 py-0.5 max-lg:min-h-11 text-xs font-medium text-primary-foreground hover:bg-primary/90 transition-colors"
            >
              Clone to save
            </button>
          )}
        </div>
      )}
    </div>
  );
}
