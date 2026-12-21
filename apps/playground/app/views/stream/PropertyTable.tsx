/**
 * PropertyTable — tabular projection component adapted to field projections (Ticket 002).
 *
 * Dynamically adapts column headers and row cells to the active entity level
 * and visible fields. Supports interactive row navigation and custom row click handlers.
 */
import { useMemo, useState } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { ChevronRight, Eye, FileText } from 'lucide-react'
import { TEST_IDS } from '@/lib/testIds'
import { useIsMobile } from '../../hooks/useIsMobile'
import type { Entry } from '../../lib/entryMapper'
import type { StreamGroup } from '../../lib/entryGrouping'
import { entryOpenHref, entryNotebookHref, entrySourceNoteHref } from '../../lib/entryActions'
import { entryToPeekTarget } from '../../nav/peekUrl'
import { effortPath } from '../../lib/routes'
import {
  type EntityLevel,
  type FieldDefinition,
  getEntityLevel,
  getFieldsForLevel,
  getDefaultVisibleFieldIds,
} from '../../lib/fieldProjection'

export interface PropertyTableProps {
  entries: readonly Entry[]
  /** Optional pre-grouped stream sections (e.g. from `groupEntriesByDimension`).
   *  When provided and non-empty, renders group header rows and sorts within each group. */
  groups?: readonly StreamGroup[]
  level?: EntityLevel
  visibleFieldIds?: readonly string[]
  onRowClick?: (entry: Entry) => void
  /** Secondary Quick Peek handler for browse/reference rows (Eye button, Space, or Shift+Enter). */
  onPeekRow?: (entry: Entry) => void
  emptyMessage?: string
  className?: string
  /** Viewport `top` for the sticky column-header row — the page sticky
   *  boundary's live bottom (useStickyBoundaryOffset). Omitted → the
   *  header scrolls with the table. */
  stickyHeaderTop?: number
}

function sortEntries(
  list: readonly Entry[],
  sortFieldId: string | null,
  sortDir: 'asc' | 'desc',
  allFields: readonly FieldDefinition[],
): readonly Entry[] {
  if (!sortFieldId) return list
  const field = allFields.find(f => f.id === sortFieldId)
  if (!field) return list

  return [...list].sort((a, b) => {
    const valA = field.getValue(a)
    const valB = field.getValue(b)

    if (valA == null && valB == null) return 0
    if (valA == null) return sortDir === 'asc' ? 1 : -1
    if (valB == null) return sortDir === 'asc' ? -1 : 1

    if (typeof valA === 'number' && typeof valB === 'number') {
      return sortDir === 'asc' ? valA - valB : valB - valA
    }

    if (Array.isArray(valA) && Array.isArray(valB)) {
      const strA = valA.join(', ')
      const strB = valB.join(', ')
      return sortDir === 'asc' ? strA.localeCompare(strB) : strB.localeCompare(strA)
    }

    const strA = String(valA)
    const strB = String(valB)
    return sortDir === 'asc' ? strA.localeCompare(strB) : strB.localeCompare(strA)
  })
}

export function PropertyTable({
  entries,
  groups,
  level,
  visibleFieldIds,
  onRowClick,
  onPeekRow,
  emptyMessage = 'No entries to display',
  className = '',
  stickyHeaderTop,
}: PropertyTableProps) {
  const navigate = useNavigate()
  const isMobile = useIsMobile()

  const activeGroups = useMemo(
    () => groups?.filter(g => g.entries.length > 0) ?? [],
    [groups],
  )
  const hasGroupedRows = activeGroups.length > 0

  const effectiveEntries = useMemo(
    () => (entries.length > 0 ? entries : activeGroups.flatMap(g => g.entries)),
    [entries, activeGroups],
  )

  // Determine effective level
  const effectiveLevel: EntityLevel = useMemo(() => {
    if (level) return level
    if (effectiveEntries.length > 0) return getEntityLevel(effectiveEntries[0])
    return 'note'
  }, [level, effectiveEntries])

  // Get all field definitions for this level
  const allFields = useMemo(() => getFieldsForLevel(effectiveLevel), [effectiveLevel])

  // Filter to active visible fields
  const activeFields: readonly FieldDefinition[] = useMemo(() => {
    const visibleSet = new Set(visibleFieldIds ?? getDefaultVisibleFieldIds(effectiveLevel))
    return allFields.filter(f => visibleSet.has(f.id))
  }, [allFields, visibleFieldIds, effectiveLevel])

  const handleRowClick = (entry: Entry) => {
    if (onRowClick) {
      onRowClick(entry)
    } else {
      void navigate(entryOpenHref(entry))
    }
  }
  const [sortFieldId, setSortFieldId] = useState<string | null>(null)
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc')

  const handleHeaderClick = (fieldId: string) => {
    if (sortFieldId === fieldId) {
      setSortDir(prev => prev === 'asc' ? 'desc' : 'asc')
    } else {
      setSortFieldId(fieldId)
      setSortDir('asc')
    }
  }

  const sortedEntries = useMemo(
    () => sortEntries(effectiveEntries, sortFieldId, sortDir, allFields),
    [effectiveEntries, sortFieldId, sortDir, allFields],
  )


  if (effectiveEntries.length === 0) {
    return (
      <div
        className={`w-full py-16 text-center text-sm text-muted-foreground ${className}`}
        data-testid="property-table-empty"
      >
        {emptyMessage}
      </div>
    )
  }

  const renderEntryRow = (entry: Entry) => {
    const notebookHref = entryNotebookHref(entry)
    const openHref = entryOpenHref(entry)
    const sourceNoteHref = entry.kind === 'result' ? entrySourceNoteHref(entry) : null
    const canPeekRow = Boolean(onPeekRow && entryToPeekTarget(entry, { browseOnly: true }))
    return (
      <tr
        key={entry.id}
        tabIndex={0}
        onClick={e => {
          if ((e.target as HTMLElement).closest('a, button')) return
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return
          handleRowClick(entry)
        }}
        onKeyDown={e => {
          const target = e.target as HTMLElement
          if (target.closest('button, input, select, textarea')) return
          if (target.closest('a') && !target.closest('[data-primary-row-link="true"]')) return
          if (e.key === ' ' || (e.key === 'Enter' && e.shiftKey)) {
            e.preventDefault()
            if (canPeekRow) {
              onPeekRow?.(entry)
            } else if (e.key === ' ') {
              handleRowClick(entry)
            }
          } else if (e.key === 'Enter') {
            if (target.closest('a')) return
            e.preventDefault()
            handleRowClick(entry)
          }
        }}
        className="hover:bg-muted/40 focus-visible:bg-muted/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring transition-colors motion-reduce:transition-none cursor-pointer group"
        data-testid={`property-table-row-${entry.id}`}
      >
        {activeFields.map((field, fieldIndex) => {
          const val = field.getValue(entry)
          const formatted = field.formatValue(val, entry)
          const alignClass =
            field.align === 'right'
              ? 'text-right tabular-nums'
              : field.align === 'center'
                ? 'text-center'
                : 'text-left'
          const isPrimaryCell =
            field.id === 'title' ||
            field.id === 'label' ||
            (fieldIndex === 0 && !activeFields.some(f => f.id === 'title' || f.id === 'label'))
          const isTruncatedTextCell = !isPrimaryCell && field.id !== 'pacingTier' && field.align !== 'right'
          return (
            <td
              key={field.id}
              title={isTruncatedTextCell && formatted ? formatted : undefined}
              className={`px-4 py-3 whitespace-nowrap text-foreground/90 ${isTruncatedTextCell ? 'max-w-[20rem] truncate' : ''} ${alignClass}`}
              data-testid={`property-table-cell-${field.id}`}
            >
              {field.id === 'pacingTier' && entry.execution?.effortSlug ? (
                <Link
                  to={effortPath(entry.execution.effortSlug)}
                  onClick={e => e.stopPropagation()}
                  onKeyDown={e => e.stopPropagation()}
                  data-testid="property-table-effort-link"
                  className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium bg-primary/10 text-primary hover:bg-primary/20 border border-primary/20 transition-colors"
                  title={`View movement history for ${entry.detail ?? entry.execution.effortSlug}`}
                >
                  {formatted}
                </Link>
              ) : field.id === 'title' || field.id === 'label' || (fieldIndex === 0 && !activeFields.some(f => f.id === 'title' || f.id === 'label')) ? (
                <div className="flex items-center gap-2">
                  {openHref ? (
                    <Link
                      to={openHref}
                      data-primary-row-link="true"
                      onClick={e => e.stopPropagation()}
                      className="flex-1 text-left font-medium text-foreground group-hover:text-primary transition-colors motion-reduce:transition-none hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
                    >
                      {formatted}
                    </Link>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleRowClick(entry)}
                      className="flex-1 text-left font-medium text-foreground group-hover:text-primary transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
                    >
                      {formatted}
                    </button>
                  )}
                  {canPeekRow && (
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation()
                        onPeekRow?.(entry)
                      }}
                      onKeyDown={e => e.stopPropagation()}
                      aria-label={`Peek ${formatted}`}
                      title={`Peek ${formatted}`}
                      data-testid={`property-table-peek-${entry.id}`}
                      className="inline-flex min-h-8 min-w-8 max-lg:min-h-11 max-lg:min-w-11 [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:min-w-11 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-colors motion-reduce:transition-none cursor-pointer"
                    >
                      <Eye className="size-3.5" aria-hidden="true" />
                    </button>
                  )}
                  {sourceNoteHref && (
                    <Link
                      to={sourceNoteHref}
                      onClick={e => e.stopPropagation()}
                      onKeyDown={e => e.stopPropagation()}
                      data-testid={TEST_IDS.LIBRARY_ROW_SOURCE_NOTE_LINK}
                      className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold bg-primary/10 text-primary hover:bg-primary/20 border border-primary/20 transition-colors shrink-0"
                      title="Open source note"
                    >
                      <FileText className="size-3 shrink-0" aria-hidden="true" />
                      <span>Source Note</span>
                    </Link>
                  )}
                  {notebookHref && (
                    <div className="flex items-center gap-1.5 ml-auto" onClick={e => e.stopPropagation()}>
                      <Link
                        to={openHref}
                        data-testid="property-table-details-link"
                        className="rounded px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground hover:text-foreground bg-muted/60 hover:bg-muted border border-border transition-colors"
                        title="View catalog details"
                      >
                        Details
                      </Link>
                      <Link
                        to={notebookHref}
                        data-testid="property-table-feed-link"
                        className="rounded px-1.5 py-0.5 text-[10px] font-semibold bg-primary/10 text-primary hover:bg-primary/20 border border-primary/20 transition-colors"
                        title="View feed"
                      >
                        Feed
                      </Link>
                    </div>
                  )}
                </div>
              ) : (
                formatted
              )}
            </td>
          )
        })}
      </tr>
    )
  }

  if (isMobile) {
    const primaryField =
      activeFields.find(f => f.id === 'title' || f.id === 'label') ?? activeFields[0]
    const secondaryFields = activeFields.filter(f => f.id !== primaryField?.id)

    const renderMobileCard = (entry: Entry) => {
      const primaryRaw = primaryField ? primaryField.getValue(entry) : entry.title
      const primaryText = primaryField ? primaryField.formatValue(primaryRaw, entry) : entry.title
      const openHref = entryOpenHref(entry)
      const sourceNoteHref = entry.kind === 'result' ? entrySourceNoteHref(entry) : null
      const canPeekRow = Boolean(onPeekRow && entryToPeekTarget(entry, { browseOnly: true }))
      const hasTrailingActions = Boolean(sourceNoteHref || canPeekRow)
      const metaParts = secondaryFields
        .map(field => {
          const val = field.getValue(entry)
          const formatted = field.formatValue(val, entry)
          if (!formatted || formatted === '—' || formatted === '-') return null
          return { field, formatted }
        })
        .filter((item): item is { field: FieldDefinition; formatted: string } => item !== null)

      const rowLink = (
        <Link
          key={hasTrailingActions ? undefined : entry.id}
          to={openHref}
          onClick={
            onRowClick
              ? (e) => {
                  if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                    e.preventDefault()
                    onRowClick(entry)
                  }
                }
              : undefined
          }
          data-testid={hasTrailingActions ? undefined : `property-table-row-${entry.id}`}
          className="flex min-h-[60px] min-w-0 flex-1 items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/40 active:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring cursor-pointer"
        >
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="text-sm font-semibold text-foreground break-words">
                {primaryText}
              </span>
              {entry.effort?.discipline && (
                <span className="rounded-full border border-border bg-muted/60 px-2 py-0.5 text-[11px] font-semibold capitalize text-muted-foreground">
                  {entry.effort.discipline}
                </span>
              )}
            </div>
            {metaParts.length > 0 && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                {metaParts
                  .filter(({ field }) => field.id !== 'discipline')
                  .slice(0, 4)
                  .map(({ field, formatted }) => (
                    <span
                      key={field.id}
                      data-testid={`property-table-cell-${field.id}`}
                      className={
                        field.align === 'right' || field.id === 'met' || field.id === 'canonicalSlug'
                          ? 'font-mono text-[11px] tabular-nums'
                          : 'truncate max-w-full'
                      }
                    >
                      {field.id === 'met' ? `MET ${formatted}` : formatted}
                    </span>
                  ))}
              </div>
            )}
          </div>
          <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        </Link>
      )

      if (!hasTrailingActions) return rowLink

      return (
        <div
          key={entry.id}
          data-testid={`property-table-row-${entry.id}`}
          className="flex items-center gap-1 pr-3"
        >
          {rowLink}
          {canPeekRow && (
            <button
              type="button"
              onClick={() => onPeekRow?.(entry)}
              aria-label={`Peek ${primaryText}`}
              title={`Peek ${primaryText}`}
              data-testid={`property-table-peek-${entry.id}`}
              className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-colors cursor-pointer"
            >
              <Eye className="size-4" aria-hidden="true" />
            </button>
          )}
          {sourceNoteHref && (
            <Link
              to={sourceNoteHref}
              data-testid={TEST_IDS.LIBRARY_ROW_SOURCE_NOTE_LINK}
              className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-full border border-primary/25 bg-primary/10 px-2.5 text-[11px] font-semibold text-primary hover:bg-primary/20 transition-colors"
              title="Open source note"
            >
              <FileText className="size-3.5 shrink-0" aria-hidden="true" />
              <span>Note</span>
            </Link>
          )}
        </div>
      )
    }

    return (
      <div
        className={`w-full overflow-x-hidden border-y border-border bg-card ${className}`}
        data-testid="property-table"
      >
        {hasGroupedRows ? (
          activeGroups.map(group => (
            <section key={group.id} id={group.id} className="divide-y divide-border/50">
              <div
                data-testid={TEST_IDS.PROPERTY_TABLE_GROUP_HEADER}
                data-group-id={group.id}
                data-group-key={group.key}
                className="flex items-center gap-2 border-y border-border/80 bg-muted/40 px-4 py-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"
              >
                <span className={group.isToday ? 'text-primary font-bold' : 'text-foreground/90'}>
                  {group.label}
                </span>
                <span className="font-mono text-[10px] font-normal tabular-nums text-muted-foreground">
                  {group.entries.length}
                </span>
              </div>
              {sortEntries(group.entries, sortFieldId, sortDir, allFields).map(renderMobileCard)}
            </section>
          ))
        ) : (
          <div className="divide-y divide-border/50">
            {sortedEntries.map(renderMobileCard)}
          </div>
        )}
      </div>
    )
  }

  return (
    <div
      className={`w-full overflow-x-auto border-y border-border bg-card/50 ${className}`}
      data-testid="property-table"
    >
      <table className="w-full text-left border-collapse text-xs">
        <thead
          className={stickyHeaderTop !== undefined ? 'sticky top-0 z-10' : undefined}
        >
          <tr className="border-b border-border">
            {activeFields.map(field => {
              const alignClass =
                field.align === 'right'
                  ? 'text-right'
                  : field.align === 'center'
                    ? 'text-center'
                    : 'text-left'
              const isSorted = sortFieldId === field.id
              const ariaSort: 'ascending' | 'descending' | 'none' = isSorted
                ? sortDir === 'asc'
                  ? 'ascending'
                  : 'descending'
                : 'none'
              return (
                <th
                  key={field.id}
                  scope="col"
                  aria-sort={ariaSort}
                  className={`border-b border-border font-semibold uppercase tracking-wider text-[11px] text-muted-foreground whitespace-nowrap ${stickyHeaderTop !== undefined ? 'bg-muted/95 backdrop-blur-sm' : 'bg-muted/30'} ${alignClass}`}
                >
                  <button
                    type="button"
                    onClick={() => handleHeaderClick(field.id)}
                    data-testid={`property-table-header-${field.id}`}
                    className={`inline-flex w-full items-center gap-1.5 px-4 py-3 font-semibold uppercase tracking-wider text-[11px] text-muted-foreground select-none hover:text-foreground transition-colors group/th focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${alignClass === 'text-right' ? 'justify-end' : alignClass === 'text-center' ? 'justify-center' : 'justify-start'}`}
                  >
                    <span>{field.label}</span>
                    {isSorted ? (
                      <span className="text-primary font-bold text-xs" aria-label={sortDir === 'asc' ? 'sorted ascending' : 'sorted descending'}>
                        {sortDir === 'asc' ? '↑' : '↓'}
                      </span>
                    ) : (
                      <span className="opacity-0 group-hover/th:opacity-40 text-muted-foreground text-[10px]" aria-hidden="true">
                        ↕
                      </span>
                    )}
                  </button>
                </th>
              )
            })}
          </tr>
        </thead>
        {hasGroupedRows ? (
          activeGroups.map(group => (
            <tbody key={group.id} id={group.id} className="divide-y divide-border/60">
              <tr
                data-testid={TEST_IDS.PROPERTY_TABLE_GROUP_HEADER}
                data-group-id={group.id}
                data-group-key={group.key}
                className="bg-muted/40 border-y border-border/80"
              >
                <th
                  scope="colgroup"
                  colSpan={activeFields.length}
                  className="px-4 py-2 text-left text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"
                >
                  <div className="flex items-center gap-2">
                    <span className={group.isToday ? 'text-primary font-bold' : 'text-foreground/90'}>
                      {group.label}
                    </span>
                    <span className="font-mono text-[10px] font-normal tabular-nums text-muted-foreground">
                      {group.entries.length}
                    </span>
                  </div>
                </th>
              </tr>
              {sortEntries(group.entries, sortFieldId, sortDir, allFields).map(renderEntryRow)}
            </tbody>
          ))
        ) : (
          <tbody className="divide-y divide-border/60">
            {sortedEntries.map(renderEntryRow)}
          </tbody>
        )}
      </table>
    </div>
  )
}
