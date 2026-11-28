/**
 * InlineClauseEditor — the composer's value editor inside the Scope Map.
 * Rendered under the active zone grid for the selected pill or catalog choice:
 * the composer owns this surface and routes ↑/↓/Enter from the focused search
 * input, while Tab/Shift+Tab step cleanly across query clauses.
 *
 * ARIA relation: with `listId` the list is a labelled listbox whose rows
 * carry stable ids (`clauseOptionId`), so the combobox input can point at it
 * via aria-controls/aria-activedescendant. `highlightIdx === -1` means no
 * active row; `filteredItems.length` addresses the typed-exact row, which is
 * a real indexed option row after the filtered items.
 *
 * Presentational: the composer resolves options (useClauseItems) and owns
 * the highlight index + commits.
 */
import { ArrowDown, ArrowUp, Check, X } from 'lucide-react';
import { cn } from '../utils/cn';
import type { QueryClause } from './queryClauses';
import { getClauseMeta } from './queryClauses';

/** Stable option row id shared with the combobox input's
 *  aria-activedescendant. The typed-exact row renders at index
 *  `filteredItems.length`. */
export function clauseOptionId(listId: string | undefined, idx: number): string | undefined {
  return listId ? `${listId}-option-${idx}` : undefined;
}

export interface InlineClauseEditorProps {
  clause: QueryClause;
  filteredItems: { value: string; label: string }[];
  selectedValues: string[];
  isMulti: boolean;
  typedValue: string;
  canCommitTyped: boolean;
  emptyText: string | null;
  /** -1 = no active row; otherwise the rendered index (typed row = filteredItems.length). */
  highlightIdx: number;
  onHighlight: (idx: number) => void;
  onCommitValue: (value: string) => void;
  onCommitTyped: (value: string) => void;
  /** Listbox id for the composer input's aria-controls/aria-activedescendant. */
  listId?: string;
  /** Explicit multi-select finish (Done). Single-select closes on commit. */
  onDone?: () => void;
  /** Ordered multi-select (groupby dims): receive the reordered dimension list. */
  onReorder?: (values: string[]) => void;
}

export function InlineClauseEditor({
  clause,
  filteredItems,
  selectedValues,
  isMulti,
  typedValue,
  canCommitTyped,
  emptyText,
  highlightIdx,
  onHighlight,
  onCommitValue,
  onCommitTyped,
  listId,
  onDone,
  onReorder,
}: InlineClauseEditorProps) {
  const meta = getClauseMeta(clause.type);
  const current = clause.value.trim();
  const typedIdx = filteredItems.length;
  // Chip strip is multi-select only: single-select clauses already show the
  // current value in the bar highlight, input placeholder, and option check.
  const shownValues = selectedValues;

  const reorder = (i: number, dir: -1 | 1) => {
    if (!onReorder) return;
    const to = i + dir;
    if (to < 0 || to >= selectedValues.length) return;
    const next = [...selectedValues];
    [next[i], next[to]] = [next[to]!, next[i]!];
    onReorder(next);
  };

  const needle = typedValue.trim().toLowerCase();
  const renderHighlighted = (text: string) => {
    if (!needle) return text;
    const idx = text.toLowerCase().indexOf(needle);
    if (idx < 0) return text;
    return (
      <>
        {text.slice(0, idx)}
        <mark className="rounded-xs bg-primary/20 px-0.5 text-foreground font-semibold">{text.slice(idx, idx + needle.length)}</mark>
        {text.slice(idx + needle.length)}
      </>
    );
  };
  const clausePrefix = meta.prefix || `${clause.type}:`;

  return (
    <div
      className="min-w-0 pt-0.5"
      data-testid="wql-clause-editor"
      data-clause-type={clause.type}
    >

      {isMulti && shownValues.length > 0 && (
        <div className="border-b border-border/50 px-2 pb-1.5">
          <div className="flex flex-wrap gap-1.5 sm:gap-1 max-h-24 overflow-y-auto overscroll-contain touch-pan-y sm:max-h-none sm:overflow-visible">
            {shownValues.map((v, i) => (
            <span
              key={v}
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-primary/15 text-primary text-xs sm:text-[10px] font-mono min-h-8 sm:min-h-0"
            >
              <span className="max-w-40 truncate">{v}</span>
              {onReorder && shownValues.length > 1 && (
                <>
                  <button
                    type="button"
                    aria-label={`Move ${v} up`}
                    disabled={i === 0}
                    onClick={() => reorder(i, -1)}
                    className="px-0.5 hover:text-foreground disabled:opacity-30 min-h-11 min-w-11 sm:min-h-5 sm:min-w-5"
                  >
                    <ArrowUp className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Move ${v} down`}
                    disabled={i === shownValues.length - 1}
                    onClick={() => reorder(i, 1)}
                    className="px-0.5 hover:text-foreground disabled:opacity-30 min-h-11 min-w-11 sm:min-h-5 sm:min-w-5"
                  >
                    <ArrowDown className="w-3 h-3" />
                  </button>
                </>
              )}
              {isMulti && (
                <button
                  type="button"
                  onClick={() => onCommitValue(v)}
                  aria-label={`Remove ${v}`}
                  className="hover:text-destructive min-h-11 min-w-11 sm:min-h-5 sm:min-w-5 -mr-1.5 sm:-mr-1"
                >
                  <X className="w-2.5 h-2.5" />
                </button>
              )}
            </span>
            ))}
          </div>
          {isMulti && (
            <p className="pt-1 text-xs sm:text-[10px] text-muted-foreground" data-testid="wql-clause-editor-multi-hint">
              {clause.type === 'groupby' ? 'Group in this order.' : 'Match any selected value (OR).'}
            </p>
          )}
        </div>
      )}

      <div
        id={listId}
        role="listbox"
        aria-label={`${meta.label} options`}
        aria-multiselectable={isMulti || undefined}
        className="mt-1.5 flex flex-col gap-1.5 rounded-lg border border-border/80 bg-muted/20 p-1.5"
      >
        <div className="flex items-center justify-between gap-2 border-b border-border/50 px-1.5 pb-1.5 pt-0.5 text-xs text-muted-foreground">
          <span className="truncate">
            {needle ? (
              <>
                Filtering <span className="font-mono text-foreground">{meta.label}</span> by{' '}
                <span className="font-mono font-semibold text-primary">&ldquo;{typedValue}&rdquo;</span>
              </>
            ) : (
              <>
                Type in the bar above to filter <span className="font-medium text-foreground">{meta.label}</span>
              </>
            )}
          </span>
          <span className="shrink-0 font-mono text-[11px] tabular-nums">
            {filteredItems.length} match{filteredItems.length === 1 ? '' : 'es'}
          </span>
        </div>

        <div className="grid max-h-[min(38svh,15rem)] grid-cols-1 gap-1 overflow-y-auto overscroll-contain touch-pan-y sm:grid-cols-2 lg:grid-cols-3">
          {canCommitTyped && (
            <button
              type="button"
              role="option"
              aria-selected={false}
              id={clauseOptionId(listId, typedIdx)}
              data-active={highlightIdx === typedIdx || undefined}
              onMouseEnter={() => onHighlight(typedIdx)}
              onClick={() => onCommitTyped(typedValue)}
              data-testid={`clause-commit-typed-${clause.type}`}
              className={cn(
                'col-span-full flex min-h-11 sm:min-h-8 items-center justify-between gap-2 rounded-md border border-dashed border-primary/60 bg-card px-2.5 py-2 sm:py-1.5 text-left font-mono text-sm sm:text-xs transition-colors hover:border-primary hover:bg-background',
                highlightIdx === typedIdx && 'border-primary bg-primary/10',
              )}
            >
              <span className="truncate">
                <span className="text-primary">{clausePrefix}</span>
                <span className="font-semibold text-foreground">{typedValue}</span>
              </span>
              <span className="shrink-0 font-sans text-xs text-muted-foreground">Enter ↵</span>
            </button>
          )}
          {filteredItems.map((item, idx) => {
            const selected = selectedValues.includes(item.value) || (!isMulti && current === item.value);
            const active = idx === highlightIdx;
            return (
              <button
                key={item.value}
                type="button"
                role="option"
                aria-selected={selected}
                id={clauseOptionId(listId, idx)}
                data-active={active || undefined}
                data-testid={`wql-clause-editor-${clause.type}-opt-${idx}`}
                onMouseEnter={() => onHighlight(idx)}
                onClick={() => onCommitValue(item.value)}
                className={cn(
                  'flex min-h-11 sm:min-h-8 items-center justify-between gap-2 rounded-md border px-2.5 py-2 sm:px-2 sm:py-1.5 text-left text-sm sm:text-xs transition-colors',
                  selected
                    ? 'border-primary bg-primary/15 font-semibold text-primary'
                    : active
                      ? 'border-primary/70 bg-primary/10 text-foreground font-medium'
                      : 'border-transparent bg-card text-foreground hover:border-border hover:bg-background',
                )}
              >
                <div className="flex min-w-0 flex-1 items-baseline justify-between gap-2">
                  <span className="truncate">
                    <span className="mr-0.5 font-mono text-[11px] text-muted-foreground">
                      {clausePrefix}
                    </span>
                    <span>{renderHighlighted(item.label)}</span>
                  </span>
                  {item.label !== item.value && (
                    <span aria-hidden="true" className="shrink-0 font-mono text-[11px] text-muted-foreground">
                      {item.value}
                    </span>
                  )}
                </div>
                {selected ? (
                  <Check className="h-3.5 w-3.5 shrink-0 text-primary" />
                ) : active ? (
                  <span aria-hidden="true" className="shrink-0 font-mono text-[11px] text-muted-foreground">
                    ↵
                  </span>
                ) : null}
              </button>
            );
          })}
          {emptyText && (
            <div className="col-span-full px-2.5 py-2 text-sm sm:text-xs italic text-muted-foreground">
              {emptyText}
            </div>
          )}
        </div>
      </div>

      {(filteredItems.length > 0 || canCommitTyped) && (
        <div className="hidden sm:flex items-center justify-between px-2 pt-2 text-[11px] text-muted-foreground font-mono border-t border-border/40 mt-1">
          <span>↑↓ choose · Enter {isMulti ? 'toggle' : 'set'}</span>
          <span>Tab next segment · Esc close</span>
        </div>
      )}

      {isMulti && onDone && (
        <div className="pt-2 flex justify-end">
          <button
            type="button"
            onClick={onDone}
            data-testid="wql-clause-editor-done"
            className="inline-flex w-full sm:w-auto items-center justify-center min-h-11 sm:min-h-8 px-3 rounded-md bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Done{shownValues.length > 0 ? ` · ${shownValues.length} selected` : ''}
          </button>
        </div>
      )}
    </div>
  );
}
