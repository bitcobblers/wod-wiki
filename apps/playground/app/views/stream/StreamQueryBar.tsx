/**
 * StreamQueryBar — the compact WQL query bar that lives IN the header.
 *
 * Desktop: `<WqlComposer compact surface="popover" />` hiding structural
 * boilerplate pills (`kind`, `target`, route-implied `source`) consistently,
 * with an inline clickable text-filter input (type `+` or `:` to open the
 * filter catalog) and a unified `Composer | WQL` mode switch (`Alt+/`).
 *
 * Mobile (`compact`): renders a human-readable thumb-footer trigger that opens
 * `PaletteShell` as a dedicated Filter Sheet where guided `FacetProperties`
 * and `WqlComposer` share the same staged draft (`Apply` commits both,
 * `Cancel` discards both).
 */

import { useCallback, useMemo } from 'react'
import { ChevronUp, SlidersHorizontal } from 'lucide-react'
import { isFindQuery, parseQuery } from '@bitcobblers/wod-wiki-wql'
import { formatHumanQuerySummary, WqlComposer, type ClauseType, type WqlExecutor } from '@bitcobblers/wod-wiki-ui'
import { TEST_IDS } from '@/lib/testIds'
import { cn } from '@/lib/utils'
import { usePaletteStore } from '@/components/organisms/command-palette/palette-store'
import { wqlSearchSource } from '../../services/wqlSearchSource'
import { FacetProperties } from '../../nav/panels/FacetProperties'

const BASE_HIDDEN_CLAUSES: ClauseType[] = ['agg', 'metric', 'rollup', 'pipes']

function singlePositiveFilterValue(wql: string, key: string): string | null {
  const parsed = parseQuery(wql)
  if (parsed.error || !isFindQuery(parsed)) return null
  const matches = parsed.filters.filter((f) => f.key === key && !f.negate)
  if (matches.length === 1 && matches[0]!.values.length === 1) {
    return matches[0]!.values[0]!.value
  }
  return null
}

function singlePositiveSource(wql: string): string | null {
  const direct = singlePositiveFilterValue(wql, 'source')
  if (direct) return direct
  const parsed = parseQuery(wql)
  if (parsed.error || !isFindQuery(parsed)) return null
  if (parsed.sourceScope?.length === 1 && !parsed.filters.some((f) => f.key === 'source' && !f.negate)) {
    return parsed.sourceScope[0]!
  }
  return null
}

function stripImpliedClause(wql: string, key: string): string {
  const re = new RegExp(`\\b${key}:[^\\s,}]+(?:\\s*,\\s*)?`, 'gi')
  return wql
    .replace(re, '')
    .replace(/,\s*\}/g, '}')
    .replace(/\{\s*\}/g, '')
    .trim()
}

function MobileFacetFilterSheet({
  query,
  onQueryChange,
}: {
  query: string
  onQueryChange: (wql: string) => void
}) {
  return (
    <div
      data-testid={TEST_IDS.STREAM_MOBILE_FACETS}
      className="max-h-[42vh] overflow-y-auto border-t border-border/60 bg-background/60 px-3 py-2"
    >
      <FacetProperties query={query} onQueryChange={onQueryChange} heading="Guided filters" />
    </div>
  )
}

export interface StreamQueryBarProps {
  /** The controlled WQL string (the composer query state). */
  query: string
  onQueryChange: (wql: string) => void
  /** Where-stored scope favorites for this route (streamProfile.scopeOptions)
   *  — picker sort priority only, never a validity filter. */
  scopeOptions: readonly string[]
  /** Stage-count executor handed to the palette composer. */
  execute: WqlExecutor
  /** The route's default WQL — composer guidance and the compact dock's
   *  summary when the draft is empty (actual profile default, not a slogan). */
  defaultQuery?: string
  /** Canonical route id — optional route label context. */
  route?: string
  /** Compact (mobile) variant — human-readable thumb-footer trigger. */
  compact?: boolean
  /** True when at least one user-authored filter is active beyond route defaults. */
  hasAppliedFilters?: boolean
  /** Number of user-authored filters (drives the active badge on `+ Filter`). */
  activeFilterCount?: number
  className?: string
}

/** Open the shared query dialog in dedicated Filter Sheet mode on `query`
 *  with guided `FacetProperties`; Apply writes the composed WQL back through `onApply`. */
export function openStreamQueryEditor(
  query: string,
  execute: WqlExecutor,
  onApply: (wql: string) => void,
  scopeOptions?: readonly string[],
): void {
  void usePaletteStore.getState().open({
    placeholder: 'Craft the query…',
    header: ({ query: stagedQuery, onQueryChange: setStagedQuery }) => (
      <MobileFacetFilterSheet query={stagedQuery} onQueryChange={setStagedQuery} />
    ),
    wql: {
      initialQuery: query,
      execute,
      onApply,
      preferredChoices: scopeOptions,
      hideResults: true,
    },
    sources: [wqlSearchSource()],
  })
}

export function StreamQueryBar({
  query,
  onQueryChange,
  scopeOptions,
  execute,
  defaultQuery,
  compact = false,
  hasAppliedFilters = false,
  activeFilterCount = 0,
  className,
}: StreamQueryBarProps) {
  const effectiveWql = query || defaultQuery || ''
  const defaultResult = defaultQuery ? singlePositiveFilterValue(defaultQuery, 'result') : null
  const currentResult = singlePositiveFilterValue(effectiveWql, 'result')
  const hidesRouteResult = Boolean(defaultResult && currentResult === defaultResult)
  const defaultOwner = defaultQuery ? singlePositiveFilterValue(defaultQuery, 'owner') : null
  const currentOwner = singlePositiveFilterValue(effectiveWql, 'owner')
  const hidesRouteOwner = Boolean(defaultOwner && currentOwner === defaultOwner)

  const summaryWql = useMemo(() => {
    let next = effectiveWql
    if (hidesRouteResult) next = stripImpliedClause(next, 'result')
    if (hidesRouteOwner) next = stripImpliedClause(next, 'owner')
    return next
  }, [effectiveWql, hidesRouteResult, hidesRouteOwner])

  const humanSummary = useMemo(
    () => formatHumanQuerySummary(summaryWql, 'Filter or search…'),
    [summaryWql],
  )

  const hiddenClauseTypes = useMemo<ClauseType[]>(() => {
    const hidden: ClauseType[] = ['kind', 'target', ...BASE_HIDDEN_CLAUSES]
    if (defaultQuery) {
      const defaultSource = singlePositiveSource(defaultQuery)
      const currentSource = singlePositiveSource(effectiveWql)
      if (defaultSource && currentSource === defaultSource) {
        hidden.push('source')
      }
      if (hidesRouteResult) {
        hidden.push('result')
      }
      if (hidesRouteOwner) {
        hidden.push('owner')
      }
    }
    return hidden
  }, [defaultQuery, effectiveWql, hidesRouteResult, hidesRouteOwner])

  const openEditor = useCallback(
    () => openStreamQueryEditor(effectiveWql, execute, onQueryChange, scopeOptions),
    [effectiveWql, execute, onQueryChange, scopeOptions],
  )

  if (compact) {
    return (
      <div
        data-testid={TEST_IDS.STREAM_QUERY_BAR_DOCK}
        className={cn(
          'flex min-h-12 w-full items-stretch overflow-hidden rounded-xl border border-border bg-card shadow-xs',
          className,
        )}
      >
        <button
          type="button"
          data-testid={TEST_IDS.STREAM_QUERY_BAR}
          onClick={openEditor}
          title={effectiveWql || undefined}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 px-3 text-left transition-colors hover:bg-muted/60"
        >
          <SlidersHorizontal className="size-4 shrink-0 text-primary" aria-hidden="true" />
          <span
            data-testid={TEST_IDS.STREAM_QUERY_SUMMARY}
            data-wql={effectiveWql}
            className="min-w-0 flex-1 truncate text-xs font-medium text-foreground"
          >
            {humanSummary}
          </span>
          {hasAppliedFilters && activeFilterCount > 0 && (
            <span
              data-testid={TEST_IDS.STREAM_FACET_FILTER_BADGE}
              className="inline-flex min-w-5 items-center justify-center rounded-full bg-primary px-1.5 py-0.5 text-xs font-bold tabular-nums text-primary-foreground"
            >
              {activeFilterCount}
            </span>
          )}
          <ChevronUp className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        </button>
      </div>
    )
  }

  return (
    <div
      data-testid={TEST_IDS.STREAM_QUERY_BAR}
      className={cn('flex min-w-0 flex-1 items-center text-xs', className)}
    >
      <WqlComposer
        query={query}
        onQueryChange={onQueryChange}
        compact
        surface="popover"
        showDiagnostics={false}
        hiddenClauseTypes={hiddenClauseTypes}
        preferredChoices={scopeOptions}
        placeholder="Search text… (type + or : to add filter)"
        className="min-w-0 flex-1"
      />
    </div>
  )
}
