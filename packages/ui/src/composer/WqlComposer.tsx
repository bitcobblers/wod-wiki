import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Code2, Plus, X } from 'lucide-react';
import { isPipelineQuery, type AnyParsedQuery } from '@bitcobblers/wod-wiki-wql';
import { cn } from '../utils/cn';
import { ClauseIcon } from './ClauseIcon';
import { resolveQueryDraft } from './queryAst';
import { getClauseMeta, type ClauseType } from './queryClauses';
import type { EnrichedQueryClause } from './queryZones';
import {
  useWqlComposerController,
  type WqlSegmentEditRequest,
  type WqlValidationState,
} from './useWqlComposerController';
import { WqlDiagnosticsStrip } from './WqlDiagnosticsStrip';
import { WqlScopeMap } from './WqlScopeMap';
import { WqlTextEditor } from './WqlTextEditor';
import type { WqlExecutor, WqlStageCounts } from './useWqlStageCounts';

export type { WqlValidationState, WqlSegmentEditRequest };

export interface WqlComposerProps {
  initialQuery?: string;
  query?: string;
  /** Synchronous resolved draft, including invalid exact text. Execution debounce belongs to the host. */
  onQueryChange?: (wql: string) => void;
  onValidationChange?: (state: WqlValidationState) => void;
  onAstChange?: (ast: AnyParsedQuery) => void;
  /** Explicit actions receive the current valid draft on the first activation. */
  onSubmit?: (wql: string) => void;
  actionLabel?: string;
  compact?: boolean;
  defaultExpanded?: boolean;
  surface?: 'popover' | 'inline' | 'sheet';
  showDiagnostics?: boolean;
  diagnosticsPosition?: 'top' | 'bottom';
  execute?: WqlExecutor;
  /** Reuse host execution counts instead of running another query. */
  stages?: WqlStageCounts;
  debounceMs?: number;
  customSlots?: ReactNode;
  diagnosticsActions?: ReactNode;
  hiddenClauseTypes?: ClauseType[];
  /** Priority only; valid choices are never excluded by favorites. */
  preferredChoices?: readonly string[];
  autoFocus?: boolean;
  placeholder?: string;
  className?: string;
  /** External commands activate the same writer as pointer and keyboard entry. */
  segmentEditRequest?: WqlSegmentEditRequest;
  /** Hide the zone Scope Map below `lg` while keeping the single text editor interactive (e.g. mobile palette Results view). */
  hideScopeMap?: boolean;
  /** Hide the `Composer | WQL` mode toggle for compact filter bars (e.g. Dashboard Canvas Toolbar). */
  hideModeToggle?: boolean;
  /** Render a visible `+ Filter` chip button inside the pill strip so beginners can discover the filter catalog in 1 tap. */
  showAddFilterButton?: boolean;
  /** Keep the compact pill strip in normal document flow instead of `absolute` floating header positioning (popover still floats below). */
  disableFloatingBar?: boolean;
  /** Optional display formatter for pill values (e.g. notebook slug -> display title) without mutating raw WQL. */
  formatClauseValue?: (type: string, value: string) => string;
  onScopeOpenChange?: (open: boolean) => void;
}

/**
 * WqlComposer — unified Split-Pill header rail + in-place single WqlTextEditor
 * and WHAT/WHERE/WHEN/GROUP Scope Map.
 */
export function WqlComposer({
  initialQuery,
  query,
  onQueryChange,
  onValidationChange,
  onAstChange,
  onSubmit,
  actionLabel,
  compact = false,
  defaultExpanded,
  surface,
  showDiagnostics = true,
  diagnosticsPosition = 'bottom',
  execute,
  stages: suppliedStages,
  debounceMs,
  customSlots,
  diagnosticsActions,
  hiddenClauseTypes,
  preferredChoices,
  autoFocus = false,
  placeholder = 'Search text or enter WQL',
  className,
  segmentEditRequest,
  hideScopeMap = false,
  hideModeToggle = false,
  showAddFilterButton = false,
  disableFloatingBar = false,
  formatClauseValue,
  onScopeOpenChange,
}: WqlComposerProps) {
  const ctrl = useWqlComposerController({
    initialQuery,
    query,
    onQueryChange,
    onValidationChange,
    onAstChange,
    onSubmit,
    compact,
    defaultExpanded,
    surface,
    execute,
    stages: suppliedStages,
    debounceMs,
    hiddenClauseTypes,
    preferredChoices,
    segmentEditRequest,
    onScopeOpenChange,
  });

  const [quickText, setQuickText] = useState('');
  const barRef = useRef<HTMLDivElement>(null);
  const quickInputRef = useRef<HTMLInputElement>(null);
  const quickTextTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const suppressNextBlurCommitRef = useRef(false);

  const clearQuickTextTimer = () => {
    if (quickTextTimerRef.current !== null) {
      clearTimeout(quickTextTimerRef.current);
      quickTextTimerRef.current = null;
    }
  };

  const textFilterHidden = Boolean(hiddenClauseTypes?.includes('text'));

  const commitQuickText = (raw: string) => {
    clearQuickTextTimer();
    const trimmed = raw.trim();
    if (!trimmed) return;
    if (textFilterHidden) {
      setQuickText('');
      ctrl.openAddFilter(true);
      ctrl.setSearch(trimmed);
      return;
    }
    const existing = ctrl.visiblePills.find((pill) => pill.type === 'text');
    const ok = ctrl.updateClause(
      existing ?? { id: 'inline-text', type: 'text', label: 'text', value: '' },
      trimmed,
    );
    if (ok) {
      setQuickText('');
    }
  };
  const commitQuickTextRef = useRef(commitQuickText);
  commitQuickTextRef.current = commitQuickText;

  // Group multiple clauses of the same filter type (and polarity) into a single pill
  // and split `|`-delimited multi-values so each pill reports clean individual tokens.
  const restPills = ctrl.visiblePills.filter(
    (pill) => !['time', 'groupby'].includes(pill.type) || Boolean(pill.value),
  );
  const groupedPills = (() => {
    const groups: {
      key: string;
      primary: EnrichedQueryClause;
      clauses: EnrichedQueryClause[];
      values: string[];
    }[] = [];
    const byKey = new Map<string, (typeof groups)[number]>();
    for (const pill of restPills) {
      const k = `${pill.type}:${pill.negate ? 'neg' : 'pos'}`;
      const tokens = pill.value
        ? pill.value.split('|').map((v) => v.trim()).filter(Boolean)
        : [];
      const existing = byKey.get(k);
      if (existing) {
        existing.clauses.push(pill);
        for (const t of tokens) {
          if (!existing.values.includes(t)) existing.values.push(t);
        }
      } else {
        const entry = {
          key: k,
          primary: pill,
          clauses: [pill],
          values: tokens,
        };
        byKey.set(k, entry);
        groups.push(entry);
      }
    }
    return groups;
  })();

  const removePillGroup = (clauses: EnrichedQueryClause[]) => {
    // Remove from end to start so filter indices don't shift mid-removal
    for (let i = clauses.length - 1; i >= 0; i--) {
      ctrl.removeClause(clauses[i]!);
    }
  };

  const isInlineDrivenPicker =
    compact &&
    ctrl.guided &&
    (ctrl.active.kind === 'add-filter' || ctrl.active.kind === 'value');
  const showPillBar = !ctrl.isScopeOpen || isInlineDrivenPicker;

  useEffect(() => {
    clearQuickTextTimer();
    if (textFilterHidden || isInlineDrivenPicker || !quickText.trim()) return;
    quickTextTimerRef.current = setTimeout(() => {
      quickTextTimerRef.current = null;
      commitQuickTextRef.current(quickText);
    }, 350);
    return clearQuickTextTimer;
  }, [quickText, isInlineDrivenPicker, textFilterHidden]);

  const findCatalogMatch = (rawKey: string) => {
    const key = rawKey.trim().toLowerCase();
    if (!key) return undefined;
    for (const group of ctrl.addableGroups) {
      for (const item of group.items) {
        const prefixClean = item.prefix.replace(/:$/, '').toLowerCase();
        if (
          item.type.toLowerCase() === key ||
          prefixClean === key ||
          item.label.toLowerCase() === key
        ) {
          return item;
        }
      }
    }
    return undefined;
  };

  const getBarPillButtons = (): HTMLButtonElement[] => {
    const scope = showEditPopover ? ctrl.rootRef.current : barRef.current;
    if (!scope) return [];
    const selector = showEditPopover
      ? '[data-testid="wql-scope-map"] [data-testid^="token-slot-"]:not([data-testid^="token-slot-remove-"]):not([data-testid^="token-slot-value-"]), [data-testid="wql-scope-map"] [data-testid="wql-add-filter-btn"], [data-testid="wql-scope-map"] [data-testid^="wql-implicit-"]'
      : '[data-wql-bar-pill="true"]';
    return Array.from(scope.querySelectorAll<HTMLButtonElement>(selector));
  };

  const focusInlineInput = () => {
    const input = isInlineDrivenPicker ? ctrl.pickerRef.current : quickInputRef.current;
    input?.focus();
  };

  const focusPillAt = (index: number) => {
    const buttons = getBarPillButtons();
    if (index >= buttons.length) {
      focusInlineInput();
      return;
    }
    const clamped = Math.max(0, Math.min(index, buttons.length - 1));
    buttons[clamped]?.focus();
  };

  const handlePillKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    idx: number,
    group: (typeof groupedPills)[number],
    isHead: boolean,
  ) => {
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      event.stopPropagation();
      event.nativeEvent.stopImmediatePropagation();
      focusPillAt(idx + 1);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      event.stopPropagation();
      event.nativeEvent.stopImmediatePropagation();
      if (idx > 0) focusPillAt(idx - 1);
    } else if (event.key === 'Delete') {
      event.preventDefault();
      event.stopPropagation();
      event.nativeEvent.stopImmediatePropagation();
      if (!isHead) {
        const nextCount = groupedPills.length - 1;
        removePillGroup(group.clauses);
        requestAnimationFrame(() => {
          if (idx < nextCount) {
            focusPillAt(idx);
          } else {
            focusInlineInput();
          }
        });
      }
    } else if (event.key === 'Backspace') {
      event.preventDefault();
      event.stopPropagation();
      event.nativeEvent.stopImmediatePropagation();
      if (!isHead) {
        removePillGroup(group.clauses);
        requestAnimationFrame(() => {
          if (idx > 0) {
            focusPillAt(idx - 1);
          } else {
            focusInlineInput();
          }
        });
      }
    } else if (event.key === '+' || event.key === ':') {
      event.preventDefault();
      event.stopPropagation();
      event.nativeEvent.stopImmediatePropagation();
      ctrl.openAddFilter(true);
    }
  };

  const renderInlineInput = (inputPlaceholder: string) => {
    const activeClauseMeta = ctrl.activeClause ? getClauseMeta(ctrl.activeClause.type) : undefined;
    const isAddFilter = isInlineDrivenPicker && ctrl.active.kind === 'add-filter';
    const isValuePicker = isInlineDrivenPicker && ctrl.active.kind === 'value' && Boolean(activeClauseMeta);
    const inputValue = isInlineDrivenPicker ? ctrl.search : quickText;

    const cueLabel = isAddFilter
      ? '+ filter:'
      : isValuePicker && activeClauseMeta
        ? `${activeClauseMeta.label}:`
        : !textFilterHidden && quickText.length > 0
          ? 'text:'
          : null;

    const effectivePlaceholder = isAddFilter
      ? 'Type filter name (tag, equipment, date…)'
      : isValuePicker && activeClauseMeta
        ? ctrl.activeClause?.value
          ? `Filter ${activeClauseMeta.label} (current: ${ctrl.activeClause.value}) · + for new filter`
          : `Type ${activeClauseMeta.label} value · + for new filter`
        : inputPlaceholder;

    return (
      <div
        data-testid="wql-inline-text-wrap"
        onClick={() => (isInlineDrivenPicker ? ctrl.pickerRef.current : quickInputRef.current)?.focus()}
        className="flex min-w-[6.5rem] flex-1 items-center gap-1.5 px-1 py-0.5"
      >
        {cueLabel && (
          <span
            data-testid="wql-text-cue"
            className="shrink-0 rounded bg-primary/12 px-1.5 py-0.5 font-mono text-xs font-semibold text-primary"
          >
            {cueLabel}
          </span>
        )}
        <input
          ref={isInlineDrivenPicker ? ctrl.pickerRef : quickInputRef}
          type="text"
          role={isInlineDrivenPicker ? 'combobox' : undefined}
          aria-controls={isInlineDrivenPicker ? ctrl.listId : undefined}
          aria-expanded={isInlineDrivenPicker ? true : undefined}
          aria-activedescendant={
            isInlineDrivenPicker && ctrl.highlight >= 0 ? `${ctrl.listId}-option-${ctrl.highlight}` : undefined
          }
          value={inputValue}
          aria-label={
            isAddFilter
              ? 'Search filter catalog'
              : isValuePicker && activeClauseMeta
                ? `Search ${activeClauseMeta.label}`
                : 'Filter text or type + or : to add a filter'
          }
          data-testid={isInlineDrivenPicker ? 'wql-picker-search' : 'wql-inline-text-input'}
          placeholder={effectivePlaceholder}
          onChange={(event) => {
            suppressNextBlurCommitRef.current = false;
            const next = event.target.value;

            // In active value-picker mode: typing `+` commits any typed value and starts a new filter
            if (isValuePicker) {
              const plusIdx = next.indexOf('+');
              if (plusIdx >= 0) {
                const beforePlus = next.slice(0, plusIdx).trim();
                const afterPlus = next.slice(plusIdx + 1);
                if (beforePlus) {
                  ctrl.chooseValue(beforePlus);
                }
                ctrl.openAddFilter(true);
                ctrl.setSearch(afterPlus);
                ctrl.setHighlight(-1);
                return;
              }
              ctrl.setSearch(next);
              ctrl.setHighlight(-1);
              ctrl.setError(undefined);
              return;
            }

            // In active add-filter catalog mode: typing `:` jumps straight into the matched filter's value picker
            if (isAddFilter) {
              const colonIdx = next.indexOf(':');
              if (colonIdx >= 0) {
                const keyPart = next.slice(0, colonIdx).trim();
                const afterColon = next.slice(colonIdx + 1);
                const matched = findCatalogMatch(keyPart) ?? (keyPart ? ctrl.addableGroups[0]?.items[0] : undefined);
                if (matched) {
                  ctrl.openField(matched.type);
                  if (afterColon) ctrl.setSearch(afterColon);
                  return;
                }
              }
              ctrl.setSearch(next);
              ctrl.setHighlight(-1);
              return;
            }

            // In rest pill-bar mode:
            // `+` commits any preceding text as a text: filter and opens the filter catalog
            const plusIdx = next.indexOf('+');
            if (plusIdx >= 0) {
              const beforePlus = next.slice(0, plusIdx).trim();
              const afterPlus = next.slice(plusIdx + 1);
              if (beforePlus) commitQuickText(beforePlus);
              setQuickText('');
              ctrl.openAddFilter(true);
              if (afterPlus) ctrl.setSearch(afterPlus);
              return;
            }

            // `:` marks the start of a filter (either opens the named filter directly, or opens catalog if bare `:`)
            const colonIdx = next.indexOf(':');
            if (colonIdx >= 0) {
              const beforeColon = next.slice(0, colonIdx).trim();
              const afterColon = next.slice(colonIdx + 1);
              setQuickText('');
              const matched = findCatalogMatch(beforeColon);
              if (matched) {
                ctrl.openField(matched.type);
                if (afterColon) ctrl.setSearch(afterColon);
              } else {
                ctrl.openAddFilter(true);
                const seed = [beforeColon, afterColon].filter(Boolean).join(' ');
                if (seed) ctrl.setSearch(seed);
              }
              return;
            }

            setQuickText(next);
            ctrl.setError(undefined);
          }}
          onBlur={() => {
            if (suppressNextBlurCommitRef.current) {
              suppressNextBlurCommitRef.current = false;
              return;
            }
            if (!textFilterHidden && !isInlineDrivenPicker && quickText.trim()) {
              commitQuickText(quickText);
            }
          }}
          onKeyDown={(event) => {
            suppressNextBlurCommitRef.current = false;
            const atStart = event.currentTarget.selectionStart === 0 && event.currentTarget.selectionEnd === 0;
            if (!isInlineDrivenPicker && event.key === 'ArrowLeft' && atStart) {
              const buttons = getBarPillButtons();
              if (buttons.length > 0) {
                event.preventDefault();
                event.stopPropagation();
                event.nativeEvent.stopImmediatePropagation();
                buttons[buttons.length - 1]?.focus();
                return;
              }
            }
            if (!isInlineDrivenPicker && event.key === 'ArrowDown') {
              const firstResult = document.querySelector<HTMLElement>(
                '[data-testid^="library-row-"] a[href], [data-testid="stream-feed"] a[href]',
              );
              if (firstResult) {
                event.preventDefault();
                firstResult.focus();
                return;
              }
            }
            if (isInlineDrivenPicker) {
              if (event.key === 'Backspace' && ctrl.search === '') {
                event.preventDefault();
                event.stopPropagation();
                if (isValuePicker && ctrl.values.isMulti && ctrl.values.selectedValues.length > 0) {
                  const lastSelected = ctrl.values.selectedValues[ctrl.values.selectedValues.length - 1]!;
                  ctrl.chooseValue(lastSelected);
                  return;
                }
                if (isValuePicker && ctrl.activeClause && !ctrl.activeClause.value.trim()) {
                  const removable = !['kind', 'target', 'agg', 'metric'].includes(ctrl.activeClause.type);
                  if (removable) ctrl.removeClause(ctrl.activeClause);
                }
                ctrl.closeScope(false);
                requestAnimationFrame(() => {
                  if (groupedPills.length > 0) {
                    focusPillAt(groupedPills.length - 1);
                  } else {
                    quickInputRef.current?.focus();
                  }
                });
                return;
              }
              ctrl.handleKeys(event);
              return;
            }
            if (event.key === 'Backspace' && quickText === '' && groupedPills.length > 0) {
              event.preventDefault();
              event.stopPropagation();
              focusPillAt(groupedPills.length - 1);
              return;
            }
            if (event.key === 'Enter') {
              event.preventDefault();
              event.stopPropagation();
              commitQuickText(quickText);
            } else if (event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
              clearQuickTextTimer();
              suppressNextBlurCommitRef.current = true;
              setQuickText('');
              event.currentTarget.blur();
            } else if (event.key === 'Backspace' || event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
              event.stopPropagation();
            }
          }}
          className="min-h-11 sm:min-h-7 min-w-0 flex-1 bg-transparent text-base lg:text-xs text-foreground placeholder:text-[hsl(var(--field-placeholder))] focus:outline-none"
        />
      </div>
    );
  };

  const renderModeToggle = (mode: 'composer' | 'wql') => (
    <div
      role="group"
      aria-label="Query mode"
      data-testid="wql-mode-toggle"
      className="ml-auto inline-flex shrink-0 items-center rounded-lg border border-border bg-muted/50 p-0.5"
    >
      <button
        type="button"
        data-testid={mode === 'wql' ? 'wql-scope-close' : 'wql-mode-composer'}
        aria-pressed={mode === 'composer'}
        aria-expanded={mode === 'wql' ? true : undefined}
        title="Guided Composer mode (Alt+/)"
        onClick={() => {
          if (mode === 'wql') {
            ctrl.closeScope(true);
          } else {
            focusInlineInput();
          }
        }}
        className={cn(
          'inline-flex min-h-11 sm:min-h-7 items-center justify-center rounded-md px-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          mode === 'composer'
            ? 'bg-card text-foreground shadow-2xs'
            : 'text-muted-foreground hover:text-foreground',
        )}
      >
        Composer
      </button>
      <button
        type="button"
        ref={mode === 'composer' ? ctrl.scopeToggleRef : undefined}
        data-testid="wql-scope-toggle"
        aria-pressed={mode === 'wql'}
        aria-expanded={mode === 'wql'}
        aria-label="Raw WQL mode"
        title="Switch to raw WQL mode (Alt+/)"
        onClick={() => {
          if (mode === 'composer') {
            ctrl.openScope(true);
          }
        }}
        className={cn(
          'inline-flex min-h-11 sm:min-h-7 items-center justify-center gap-1 rounded-md px-2 font-mono text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          mode === 'wql'
            ? 'bg-primary text-primary-foreground shadow-2xs'
            : 'text-muted-foreground hover:text-foreground',
        )}
      >
        <Code2 aria-hidden="true" className="size-3.5" />
        <span>WQL</span>
      </button>
    </div>
  );

  const action = (
    <>
      {actionLabel && (
        <button
          type="button"
          onClick={ctrl.submit}
          disabled={!ctrl.resolved.valid || Boolean(ctrl.error) || Boolean(ctrl.pivot)}
          className="min-h-11 sm:min-h-9 rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground disabled:opacity-50"
        >
          {actionLabel}
        </button>
      )}
      {diagnosticsActions}
    </>
  );

  const diagnostics = {
    ...ctrl.resolved,
    valid: ctrl.resolved.valid && !ctrl.error,
    error: ctrl.error ?? ctrl.resolved.error,
  };

  const showInlineAlert =
    !showDiagnostics &&
    Boolean(
      ctrl.error ??
        (ctrl.resolved.wql.trim() && /[:{}|@]/.test(ctrl.resolved.wql) ? ctrl.resolved.error : undefined),
    );

  const scopeMapNode = ctrl.guided && (
    <div data-testid={showPillBar ? undefined : 'wql-composer'}>
      <WqlScopeMap
        surface={ctrl.effectiveSurface}
        zones={ctrl.zones}
        visiblePills={ctrl.visiblePills}
        ignoredClauses={ctrl.ignoredClauses}
        active={ctrl.active}
        activeZone={ctrl.activeZone}
        caretClauseId={ctrl.caretClauseId}
        caretZone={ctrl.caretZone}
        listId={ctrl.listId}
        search={ctrl.search}
        onSearchChange={ctrl.setSearch}
        highlight={ctrl.highlight}
        onHighlight={ctrl.setHighlight}
        pickerRef={ctrl.pickerRef}
        values={ctrl.values}
        preferredItems={ctrl.preferredItems}
        customEditor={ctrl.customEditor}
        addableGroups={ctrl.addableGroups}
        astWindow={ctrl.astWindow}
        draftWindow={ctrl.draftWindow}
        onOpenClause={(clause) => ctrl.openEditor(clause)}
        onRemoveClause={ctrl.removeClause}
        onRemoveAllIgnored={ctrl.removeAllIgnored}
        onOpenAddFilter={() => ctrl.openAddFilter()}
        onOpenField={(type) => ctrl.openField(type)}
        onUpdateClause={ctrl.updateClause}
        onChooseValue={ctrl.chooseValue}
        onMoveEditor={ctrl.moveEditor}
        onCloseInspector={() => ctrl.closeInspector(true)}
        onKeyDown={ctrl.handleKeys}
        onPillRailKeyDown={ctrl.handlePillRailKeyDown}
        onError={ctrl.setError}
        hidePickerSearch={isInlineDrivenPicker}
        formatClauseValue={formatClauseValue}
      />
    </div>
  );

  const showEditPopover = ctrl.isScopeOpen && ctrl.guided;
  const activeBarExpanded = isInlineDrivenPicker;
  const isAttachedPopover = showEditPopover && ctrl.effectiveSurface === 'popover' && !hideScopeMap;
  const isFloatingHeaderBar =
    compact && ctrl.effectiveSurface === 'popover' && !showDiagnostics && !disableFloatingBar;

  const renderPillStrip = () => (
    <div
      ref={barRef}
      data-testid="wql-composer"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          focusInlineInput();
        }
      }}
      className={cn(
        'group/bar flex min-w-0 items-center gap-1.5 border bg-card px-1.5 shadow-xs cursor-text transition-colors',
        disableFloatingBar ? 'py-0.5 rounded-lg' : 'py-1',
        !disableFloatingBar && (isAttachedPopover ? 'rounded-t-xl rounded-b-none' : 'rounded-xl'),
        disableFloatingBar && isAttachedPopover && 'rounded-b-none',
        activeBarExpanded
          ? cn(
              'h-auto flex-wrap overflow-visible border-primary/75 ring-2 ring-ring/20',
              isFloatingHeaderBar && 'shadow-md',
            )
          : cn(
              disableFloatingBar
                ? 'min-h-8 max-lg:min-h-11 flex-wrap border-border focus-within:border-primary/75 focus-within:ring-2 focus-within:ring-ring/20'
                : 'min-h-11 sm:min-h-[2.375rem] flex-nowrap overflow-hidden border-border focus-within:h-auto focus-within:flex-wrap focus-within:overflow-visible focus-within:border-primary/75 focus-within:ring-2 focus-within:ring-ring/20',
              isFloatingHeaderBar && 'focus-within:shadow-md',
            ),
        !compact && 'p-2',
      )}
    >
      {showAddFilterButton && !showEditPopover && (
        <button
          type="button"
          data-testid="wql-add-filter-pill"
          aria-label="Add filter"
          onClick={() => ctrl.openAddFilter(true)}
          className="inline-flex shrink-0 min-h-7 max-lg:min-h-11 items-center gap-1 rounded-md border border-border bg-muted/60 px-2 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
        >
          <Plus className="size-3" aria-hidden="true" />
          <span>Filter</span>
        </button>
      )}
      {!showEditPopover && groupedPills.map((group, idx) => {
        const meta = getClauseMeta(group.primary.type);
        const isHead = ['kind', 'target', 'agg', 'metric'].includes(group.primary.type);
        const multi = group.values.length > 1;
        const displayValues = formatClauseValue
          ? group.values.map((v) => formatClauseValue(group.primary.type, v))
          : group.values;
        const hiddenAtRest = idx >= 3;
        return (
          <span
            key={group.key}
            title={`${meta.label}: ${displayValues.join(', ')}`}
            className={cn(
              'shrink-0 items-stretch overflow-hidden rounded-full border transition-colors has-[button:focus]:border-primary has-[button:focus]:bg-primary/15 has-[button:focus]:text-primary has-[button:focus]:ring-2 has-[button:focus]:ring-ring/35',
              hiddenAtRest && !activeBarExpanded ? 'hidden group-focus-within/bar:inline-flex' : 'inline-flex',
              group.primary.negate
                ? 'border-destructive/40 bg-destructive/10 text-destructive'
                : 'border-border bg-muted/70 text-foreground hover:border-foreground/35',
            )}
          >
            <button
              type="button"
              data-wql-bar-pill="true"
              data-testid={`token-slot-${group.primary.type}`}
              onKeyDown={(event) => handlePillKeyDown(event, idx, group, isHead)}
              onClick={() => ctrl.openEditor(group.primary, undefined, true)}
              className="inline-flex min-h-11 sm:min-h-7 items-center gap-1.5 px-2.5 py-0.5 font-mono text-xs cursor-pointer focus:outline-none"
            >
              <ClauseIcon type={group.primary.type} className="size-3 shrink-0 opacity-75" />
              <span
                className={cn(
                  'font-sans text-xs font-medium whitespace-nowrap text-muted-foreground',
                  activeBarExpanded ? 'inline' : 'hidden group-focus-within/bar:inline',
                )}
              >
                {group.primary.negate ? `Not ${meta.label}:` : `${meta.label}:`}
              </span>
              <span
                data-testid={`token-slot-value-${group.primary.type}`}
                className="max-w-28 truncate font-semibold"
              >
                {multi ? `${displayValues[0]} +${displayValues.length - 1}` : (displayValues[0] || 'all')}
              </span>
            </button>
            {!isHead && (
              <button
                type="button"
                tabIndex={-1}
                data-testid={`token-slot-remove-${group.primary.type}`}
                aria-label={`Remove ${meta.label}`}
                title={`Remove ${meta.label}`}
                onClick={() => removePillGroup(group.clauses)}
                className="inline-flex min-h-11 min-w-11 sm:min-h-7 sm:min-w-7 items-center justify-center border-l border-border px-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X aria-hidden="true" className="size-3" />
              </button>
            )}
          </span>
        );
      })}
      {!showEditPopover && groupedPills.length > 3 && !activeBarExpanded && (
        <button
          type="button"
          data-testid="wql-overflow-pills-btn"
          aria-label={`Show ${groupedPills.length - 3} more filters`}
          onClick={() => quickInputRef.current?.focus()}
          className="inline-flex group-focus-within/bar:hidden shrink-0 min-h-11 sm:min-h-7 items-center rounded-full border border-border bg-secondary px-2 text-xs font-mono font-semibold text-secondary-foreground hover:bg-secondary/80 tabular-nums"
        >
          +{groupedPills.length - 3}
        </button>
      )}
      {renderInlineInput(
        placeholder === 'Search text or enter WQL'
          ? 'Search text, or type + / : for filters…'
          : placeholder,
      )}
      {customSlots}
      {ctrl.undo && (
        <button
          type="button"
          onClick={() => {
            ctrl.commit(resolveQueryDraft(ctrl.undo!));
            ctrl.setUndo(undefined);
          }}
          className="min-h-11 sm:min-h-7 shrink-0 rounded-md px-2 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          Undo removal
        </button>
      )}
      {!hideModeToggle && renderModeToggle('composer')}
    </div>
  );

  const unifiedHintFooter = (
    <div
      data-testid="wql-keyboard-hints"
      className="hidden sm:flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-border/60 bg-muted/30 px-3 py-1.5 font-mono text-xs text-muted-foreground"
    >
      <span>
        ←→ pills · ↑↓ choose · Enter {ctrl.values.isMulti ? 'toggle' : 'set'} · Alt+←→ clauses
      </span>
      <span>+ / : add filter · Tab controls · Alt+/ WQL · Esc close</span>
    </div>
  );

  const floatingBarSection = (
    <>
      {showPillBar ? renderPillStrip() : (
        <div
          className={cn(
            'flex min-w-0 items-center gap-1.5 border bg-card transition-shadow',
            isAttachedPopover ? 'rounded-t-xl rounded-b-none' : 'rounded-xl',
            compact ? 'border-primary/60 px-1.5 py-0.5 shadow-xs ring-2 ring-ring/20' : 'border-border px-1.5 py-1 shadow-xs focus-within:ring-2 focus-within:ring-ring',
          )}
        >
          <div className="min-w-0 flex-1">
            <WqlTextEditor
              value={ctrl.resolved.wql}
              placeholder={placeholder}
              dense={compact}
              className="min-w-0 w-full bg-transparent"
              activeRange={
                ctrl.active.kind === 'value'
                  ? ctrl.active.range
                  : isPipelineQuery(ctrl.resolved.ast) && ctrl.cursorStage
                    ? { from: ctrl.cursorStage.from, to: ctrl.cursorStage.to }
                    : undefined
              }
              activeClause={ctrl.activeClause}
              onSlotActivate={ctrl.activateWqlSlot}
              onCursorClauseChange={ctrl.handleCursorClauseChange}
              onCursorStageChange={ctrl.setCursorStage}
              onChange={(text) => ctrl.commit(resolveQueryDraft(text))}
              onSubmit={ctrl.submit}
              onEscape={() => {
                if (ctrl.active.kind === 'value' || ctrl.active.kind === 'add-filter') {
                  ctrl.closeInspector(true);
                  return true;
                }
                if (!ctrl.expandedByDefault) {
                  ctrl.closeScope(true);
                  return true;
                }
                return false;
              }}
              autoFocus={autoFocus}
            />
          </div>
          {ctrl.undo && (
            <button
              type="button"
              onClick={() => {
                ctrl.commit(resolveQueryDraft(ctrl.undo!));
                ctrl.setUndo(undefined);
              }}
              className="min-h-11 sm:min-h-7 shrink-0 rounded-md px-2 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              Undo removal
            </button>
          )}
          {customSlots}
          {!hideModeToggle && !ctrl.expandedByDefault && ctrl.guided && renderModeToggle('wql')}
        </div>
      )}

      {/* Attached Edit Dialog / Scope Map */}
      {showEditPopover && (
        ctrl.effectiveSurface === 'popover' ? (
          <div
            role="region"
            aria-label="WQL Scope Map"
            className={cn(
              'absolute left-0 right-0 top-full -mt-px z-50 overflow-hidden rounded-b-xl rounded-t-none border border-primary/50 bg-card shadow-lg',
              hideScopeMap && 'hidden',
            )}
          >
            {scopeMapNode}
            {unifiedHintFooter}
          </div>
        ) : (
          <div className={cn('overflow-hidden rounded-xl border border-border bg-card', hideScopeMap && 'hidden')}>
            {scopeMapNode}
            {unifiedHintFooter}
          </div>
        )
      )}

      {ctrl.pivot && (
        <div role="alertdialog" aria-label="Confirm query pivot" className="rounded-xl border border-border bg-card p-3 space-y-2">
          <p className="text-xs font-medium text-foreground">Changing the query removes incompatible clauses:</p>
          <ul className="list-disc pl-4 text-xs text-muted-foreground">
            {ctrl.pivot.removed.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          <div className="flex items-center gap-2">
            <button type="button" className="min-h-11 sm:min-h-8 rounded-md border border-border px-3 text-xs font-medium" onClick={() => ctrl.setPivot(undefined)}>
              Cancel
            </button>
            <button
              type="button"
              className="min-h-11 sm:min-h-8 rounded-md bg-primary px-3 text-xs font-semibold text-primary-foreground"
              onClick={() => {
                ctrl.commit(ctrl.pivot!.draft);
                ctrl.setPivot(undefined);
                ctrl.closeInspector(true);
              }}
            >
              Change query
            </button>
          </div>
        </div>
      )}

      {showInlineAlert && (
        <p role="alert" className="text-sm text-destructive">
          {ctrl.error ?? ctrl.resolved.error}
        </p>
      )}
    </>
  );

  return (
    <div
      ref={ctrl.rootRef}
      className={cn(
        'relative min-w-0',
        isFloatingHeaderBar ? 'h-[3.5rem] sm:h-11' : !compact && 'space-y-2',
        className,
      )}
      data-testid="wql-composer-root"
      onKeyDown={(event) => {
        if (
          !ctrl.expandedByDefault &&
          ctrl.guided &&
          ((event.altKey && event.key === '/') || ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'e'))
        ) {
          event.preventDefault();
          event.stopPropagation();
          if (showPillBar) {
            ctrl.openScope(true);
          } else {
            ctrl.closeScope(true);
          }
          return;
        }
        if (event.key === 'Escape' && !event.defaultPrevented && ctrl.isScopeOpen && !ctrl.expandedByDefault) {
          event.preventDefault();
          event.stopPropagation();
          ctrl.closeScope(true);
        }
      }}
    >
      {diagnosticsPosition === 'top' && showDiagnostics && (
        <WqlDiagnosticsStrip
          diagnostics={diagnostics}
          stages={ctrl.stages}
          activeStage={ctrl.cursorStage}
          actions={action}
          variant="header"
          hideSummary={ctrl.guided}
        />
      )}

      {isFloatingHeaderBar ? (
        <div
          data-testid="wql-floating-header-bar"
          className="absolute inset-x-0 top-0 z-40"
        >
          {floatingBarSection}
        </div>
      ) : floatingBarSection}

      {showDiagnostics && diagnosticsPosition === 'bottom' ? (
        <WqlDiagnosticsStrip
          diagnostics={diagnostics}
          stages={ctrl.stages}
          activeStage={ctrl.cursorStage}
          actions={action}
          hideSummary={ctrl.guided}
        />
      ) : (
        (diagnosticsPosition !== 'top' || !showDiagnostics) &&
        Boolean(actionLabel || diagnosticsActions) && (
          <div className="flex flex-wrap items-center justify-end gap-2">{action}</div>
        )
      )}
    </div>
  );
}
