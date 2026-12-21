/**
 * CalendarChrome — the pieces the CAL layouts share.
 *
 * The two calendar layouts (Agenda / Planner) are the same idea seen two
 * ways: the query's result set laid out on a time axis. They share a month
 * navigator, an undated shelf (the calendar's honesty about entries it
 * cannot place) and a compact entry chip for the planner's cells.
 *
 * Everything here is pure presentation over the geometry in
 * `app/lib/calendarModel.ts` — no fetching, no query mutation.
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { CalendarIcon, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, CircleDot, SkipForward } from 'lucide-react'
import { Button } from "@bitcobblers/wod-wiki-ui/primitives";
import { formatDurationMMSS } from '@bitcobblers/wod-wiki-core'
import { TEST_IDS } from '@/lib/testIds'
import type { Entry } from '../../lib/entryMapper'
import { entryOpenHref } from '../../lib/entryActions'
import {
  calendarNotebookKey,
  monthLabel,
  notebookAccent,
  parseDayKey,
  shiftMonth,
  WEEKDAY_SHORT,
  type CalendarDay,
} from '../../lib/calendarModel'

export interface CalendarEmptyRemedy {
  id: string
  label: string
  apply: () => void
}

/**
 * Floating empty-state card rendered over the calendar surface when a search
 * yields zero entries, so the calendar grid/chrome remains visible underneath.
 */
export function CalendarEmptyOverlay({
  message = 'No entries match your search.',
  remedies,
  testId = 'calendar-empty-overlay',
}: {
  message?: string
  remedies?: readonly CalendarEmptyRemedy[]
  testId?: string
}) {
  return (
    <div
      className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center p-4"
      data-testid={testId}
    >
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-auto flex max-w-sm flex-col items-center gap-3 rounded-xl border border-border bg-card/95 px-6 py-5 text-center shadow-lg backdrop-blur-sm"
      >
        <p className="text-sm font-medium text-foreground">{message}</p>
        {remedies && remedies.length > 0 && (
          <div className="flex flex-wrap items-center justify-center gap-2">
            {remedies.map((remedy) => (
              <Button
                key={remedy.id}
                type="button"
                variant="outline"
                size="sm"
                onClick={remedy.apply}
                className="text-xs"
              >
                {remedy.label}
              </Button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

// ── Month navigator ────────────────────────────────────────────────────────

export interface CalendarMonthNav {
  /** The month the views are showing. */
  anchor: Date
  /** Canonical YYYY-MM key for the active month. */
  monthKey: string
  /** Human label, e.g. `October 2026`. */
  label: string
  /** Step one month back. */
  previous: () => void
  /** Step one month forward. */
  next: () => void
  /** Jump back to the current month. */
  today: () => void
  /** Jump directly to an arbitrary YYYY-MM month (WW-150). */
  goToMonth: (monthKey: string) => void
}

function monthAnchorKey(anchor: Date): string {
  return `${anchor.getFullYear()}-${String(anchor.getMonth() + 1).padStart(2, '0')}`
}

function parseMonthAnchorKey(value?: string): Date | null {
  if (!value || !/^\d{4}-\d{2}$/.test(value)) return null
  return parseDayKey(`${value}-01`)
}

function monthIndexFromKey(monthKey: string): number | null {
  const m = /^(\d{4})-(\d{2})$/.exec(monthKey)
  if (!m) return null
  const year = Number(m[1])
  const month = Number(m[2])
  if (month < 1 || month > 12) return null
  return year * 12 + (month - 1)
}

/** Find the populated YYYY-MM month nearest to `currentMonthKey` (excluding it). */
export function findNearestPopulatedMonth(
  currentMonthKey: string,
  dayKeys: Iterable<string>,
): { monthKey: string; label: string } | null {
  const currentIdx = monthIndexFromKey(currentMonthKey)
  const seen = new Set<string>()
  for (const dayKey of dayKeys) {
    const mk = dayKey.slice(0, 7)
    if (mk === currentMonthKey || !/^\d{4}-\d{2}$/.test(mk)) continue
    seen.add(mk)
  }
  if (seen.size === 0) return null
  const sorted = Array.from(seen).sort()
  let bestKey = sorted[0]!
  if (currentIdx !== null) {
    let bestDist = Infinity
    for (const candidate of sorted) {
      const idx = monthIndexFromKey(candidate)
      if (idx === null) continue
      const dist = Math.abs(idx - currentIdx)
      if (dist < bestDist || (dist === bestDist && idx > currentIdx)) {
        bestDist = dist
        bestKey = candidate
      }
    }
  }
  const date = parseMonthAnchorKey(bestKey)
  return date ? { monthKey: bestKey, label: monthLabel(date) } : null
}

/** The month anchor the calendar layouts navigate with, optionally controlled via ?month=YYYY-MM. */
export function useCalendarMonth(
  initial?: Date | string,
  onMonthChange?: (monthKey: string) => void,
): CalendarMonthNav {
  const initialKey = typeof initial === 'string' ? initial : ''
  const controlledDate = initialKey ? parseMonthAnchorKey(initialKey) : undefined
  const [internalAnchor, setInternalAnchor] = useState(() =>
    controlledDate ?? (initial instanceof Date ? initial : new Date()),
  )
  useEffect(() => {
    const parsed = initialKey ? parseMonthAnchorKey(initialKey) : null
    if (parsed) setInternalAnchor(parsed)
  }, [initialKey])
  const anchor = controlledDate ?? internalAnchor
  const setAnchorAndNotify = useCallback(
    (compute: (current: Date) => Date) => {
      const next = compute(anchor)
      setInternalAnchor(next)
      onMonthChange?.(monthAnchorKey(next))
    },
    [anchor, onMonthChange],
  )
  return {
    anchor,
    monthKey: monthAnchorKey(anchor),
    label: monthLabel(anchor),
    previous: useCallback(() => setAnchorAndNotify((a) => shiftMonth(a, -1)), [setAnchorAndNotify]),
    next: useCallback(() => setAnchorAndNotify((a) => shiftMonth(a, 1)), [setAnchorAndNotify]),
    today: useCallback(() => setAnchorAndNotify(() => new Date()), [setAnchorAndNotify]),
    goToMonth: useCallback(
      (key: string) => {
        const parsed = parseMonthAnchorKey(key)
        if (!parsed) return
        setAnchorAndNotify(() => parsed)
      },
      [setAnchorAndNotify],
    ),
  }
}

// ── Month bar ──────────────────────────────────────────────────────────────

/**
 * The calendar's own toolbar. The stream surfaces have no page header below
 * `lg` (the app navbar is the only header there), so the calendar owns its
 * navigation on every viewport.
 */
export function CalendarMonthBar({
  nav,
  meta: _meta,
  right,
}: {
  nav: CalendarMonthNav
  /** Context line — e.g. "12 of 45 notes in October". */
  meta?: ReactNode
  right?: ReactNode
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-2.5 border-b border-border/60 bg-background px-3 sm:px-5 py-[7px]">
      <div className="inline-flex min-w-0 flex-1 sm:flex-initial items-center gap-1.5 sm:gap-2">
        <input
          type="month"
          aria-label="Jump to month"
          data-testid={TEST_IDS.CALENDAR_MONTH_PICKER}
          value={nav.monthKey}
          onChange={(e) => {
            if (e.target.value) nav.goToMonth(e.target.value)
          }}
          className="h-[34px] max-lg:min-h-11 [@media(pointer:coarse)]:min-h-11 min-w-0 max-w-full flex-1 sm:flex-initial cursor-pointer rounded-lg border border-border/85 bg-card px-2 sm:px-2.5 text-[13px] font-bold tracking-[-0.01em] tabular-nums text-foreground outline-none transition-colors hover:border-primary/45 focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-ring/20"
        />
        <div
          className="inline-flex shrink-0 items-center overflow-hidden rounded-lg border border-border/85 bg-card"
          role="group"
          aria-label="Step month"
        >
          <button
            type="button"
            onClick={nav.previous}
            aria-label="Previous month"
            className="inline-flex size-8 max-lg:size-11 [@media(pointer:coarse)]:size-11 cursor-pointer items-center justify-center bg-transparent text-muted-foreground transition-colors hover:bg-muted/80 hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
          >
            <ChevronLeft className="size-3.5" aria-hidden />
          </button>
          <button
            type="button"
            onClick={nav.next}
            aria-label="Next month"
            className="inline-flex size-8 max-lg:size-11 [@media(pointer:coarse)]:size-11 cursor-pointer items-center justify-center border-l border-border/65 bg-transparent text-muted-foreground transition-colors hover:bg-muted/80 hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
          >
            <ChevronRight className="size-3.5" aria-hidden />
          </button>
        </div>
      </div>
      <div className="inline-flex shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={nav.today}
          className="inline-flex h-[34px] max-lg:min-h-11 [@media(pointer:coarse)]:min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border border-primary/25 bg-secondary/75 px-2.5 sm:px-3 text-xs font-semibold text-secondary-foreground transition-colors hover:border-primary/40 hover:bg-primary/15 hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <svg
            width="13"
            height="13"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
            <path d="M3 3v5h5" />
          </svg>
          <span>Today</span>
        </button>
        {right}
      </div>
    </div>
  )
}

// ── Day label ──────────────────────────────────────────────────────────────

/** `Thu 1` — the day a cell or group belongs to. */
export function calendarDayLabel(day: CalendarDay): string {
  return `${WEEKDAY_SHORT[(day.date.getDay() + 6) % 7]} ${day.dayOfMonth}`
}

// ── Compact entry chip (planner cells) ─────────────────────────────────────

function todayDayKey(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

/**
 * A planner cell holds a handful of entries in a seventh of the width, so
 * the entry is a chip: a notebook-colored bar and a truncated title. The
 * whole chip is the link to the entry.
 *
 * Visual state semantics:
 * - Logged / completed (including today with a session): green background.
 * - Planned in the past with no session (missed): slight red tint.
 * - Planned for today or the future with no session: light blue tint.
 * - Skipped: muted with line-through.
 */
export function CalendarEntryChip({
  entry,
  dayKey,
  onInspect,
}: {
  entry: Entry
  /** Canonical YYYY-MM-DD key of the calendar cell holding this chip. */
  dayKey?: string
  onInspect?: (entry: Entry) => void
}) {
  const accent = notebookAccent(calendarNotebookKey(entry))
  const pairedDuration = entry.pairedSessions?.[0]?.duration
  const hasSession =
    entry.scheduleStatus === 'completed' ||
    (entry.pairedSessions?.length ?? 0) > 0 ||
    entry.overlayKind === 'logged' ||
    (entry.sessionCount ?? 0) > 0
  const isSkipped = entry.scheduleStatus === 'skipped'
  const isLogged = !isSkipped && hasSession
  const effectiveDayKey = dayKey ?? (entry.date ? entry.date.slice(0, 10) : undefined)
  const isPast = Boolean(effectiveDayKey && effectiveDayKey < todayDayKey())
  const isMissed = !isSkipped && !isLogged && isPast
  const isPlanned = !isSkipped && !isLogged && !isPast

  const chipTone = isSkipped
    ? 'border-border/50 bg-muted/40 text-muted-foreground line-through'
    : isLogged
      ? 'border-emerald-500/40 bg-emerald-500/10 text-foreground hover:bg-emerald-500/15'
      : isMissed
        ? 'border-destructive/35 bg-destructive/10 text-foreground hover:bg-destructive/15'
        : isPlanned
          ? 'border-sky-500/35 bg-sky-500/10 text-foreground hover:bg-sky-500/15'
          : 'border-border/60 bg-card text-foreground hover:bg-muted/60'

  const overlayState = isSkipped
    ? 'skipped'
    : isLogged
      ? entry.overlayKind === 'logged' && !entry.scheduleItemId
        ? 'logged'
        : 'completed'
      : isMissed
        ? 'missed'
        : 'planned'

  const chipBody = (
    <>
      <span className={`h-3 w-0.5 shrink-0 rounded-full ${accent.bar}`} aria-hidden />
      {isLogged && <CheckCircle2 className="size-3 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />}
      {isSkipped && <SkipForward className="size-3 shrink-0 text-muted-foreground" aria-hidden />}
      {isPlanned && <CircleDot className="size-3 shrink-0 text-sky-600 dark:text-sky-400" aria-hidden />}
      <span className="min-w-0 flex-1 truncate">{entry.title || 'Untitled'}</span>
      {entry.scheduleSlot && (
        <span className="shrink-0 rounded bg-muted px-1 text-[11px] font-bold uppercase text-muted-foreground">
          {entry.scheduleSlot}
        </span>
      )}
      {typeof pairedDuration === 'number' && pairedDuration > 0 && (
        <span className="shrink-0 font-mono text-[11px] text-emerald-800 dark:text-emerald-300">
          {formatDurationMMSS(pairedDuration)}
        </span>
      )}
    </>
  )

  return (
    <Link
      to={entryOpenHref(entry)}
      onClick={(e) => {
        e.stopPropagation()
        if (
          onInspect &&
          !e.metaKey &&
          !e.ctrlKey &&
          !e.shiftKey &&
          !e.altKey &&
          e.button === 0
        ) {
          e.preventDefault()
          onInspect(entry)
        }
      }}
      className={`flex min-h-6 max-lg:min-h-11 [@media(pointer:coarse)]:min-h-11 w-full items-center gap-1 rounded border px-1.5 py-0.5 text-left text-[11px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${chipTone}`}
      title={`${entry.title} — ${calendarNotebookKey(entry)}`}
      data-testid="calendar-entry-chip"
      data-overlay-state={overlayState}
    >
      {chipBody}
    </Link>
  )
}

// ── Undated shelf ──────────────────────────────────────────────────────────

/**
 * The collapsible shelf for entries the calendar cannot place.
 * Defaults collapsed so unfiled/undated library notes never visually bloat
 * the planner board, while staying honest and one tap away.
 */
export function CalendarUndatedShelf({ entries }: { entries: readonly Entry[] }) {
  const [expanded, setExpanded] = useState(false)
  if (entries.length === 0) return null
  return (
    <div className="mx-4 mb-6 rounded-lg border border-dashed border-border bg-muted/30 p-2.5">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
        data-testid={TEST_IDS.CALENDAR_UNDATED_TOGGLE}
        className="flex w-full max-lg:min-h-11 [@media(pointer:coarse)]:min-h-11 items-center gap-1.5 text-left rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
      >
        {expanded ? (
          <ChevronDown className="size-3.5 text-muted-foreground" aria-hidden />
        ) : (
          <ChevronRight className="size-3.5 text-muted-foreground" aria-hidden />
        )}
        <CalendarIcon className="size-3.5 text-muted-foreground" aria-hidden />
        <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
          Undated · {entries.length}
        </span>
        <span className="ml-auto text-xs text-muted-foreground">
          {expanded ? 'Hide undated notes' : 'Show undated notes'}
        </span>
      </button>
      {expanded && (
        <>
          <p className="mt-1.5 text-xs text-muted-foreground">
            The calendar has no day for these. Open or schedule one onto a day to place it.
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {entries.map((entry) => (
              <Link
                key={entry.id}
                to={entryOpenHref(entry)}
                className="inline-flex min-h-7 max-lg:min-h-11 [@media(pointer:coarse)]:min-h-11 items-center gap-1.5 rounded border border-border/60 bg-card px-2 py-0.5 text-xs text-foreground hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span
                  className={`h-3 w-0.5 shrink-0 rounded-full ${notebookAccent(calendarNotebookKey(entry)).bar}`}
                  aria-hidden
                />
                <span className="max-w-[16rem] truncate">{entry.title || 'Untitled'}</span>
              </Link>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
