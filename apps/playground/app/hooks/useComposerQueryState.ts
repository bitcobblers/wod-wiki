/**
 * useComposerQueryState — URL ↔ WqlComposer query state, shared core
 * (issue #833, decision #828; string-state rework for wayfinder ticket 013).
 *
 * The composer state IS the WQL string (the C6 AST's canonical form): the
 * `q` query parameter holds it verbatim. Each editing spell pushes one
 * scratch entry and replaces subsequent edits; browser Back/Forward
 * restores the composer directly. No salvage parser is needed. The string
 * round-trips losslessly by construction, and the composer itself decides
 * pill-expressibility (unexpressible-but-valid queries ride its free-text
 * escape hatch).
 *
 * Consumed by QueriableStreamView stream profiles (Library/Feeds/Journal
 * legacy tri-state migration #813) and the Efforts catalog (`useEffortsComposerState`)
 * — so the seam is real.
 *
 * Implementation note: this hook deliberately uses react-router's
 * `useSearchParams` rather than nuqs (the app-wide pattern elsewhere). The
 * nuqs react-router adapter reads and writes the *global* `location` /
 * `history` directly — invisible to the router in tests (jsdom +
 * MemoryRouter) and bypassing router listeners on shallow pushes — which
 * makes the required back/forward contract unimplementable through it.
 */
import { useLocation, useSearchParams } from 'react-router-dom'
import { useCallback, useEffect, useRef, useState } from 'react'
import { parseQuery } from '@bitcobblers/wod-wiki-engine'

export interface ComposerQueryState {
  /** The composed WQL — the composer state (canonical text at rest). */
  query: string
  /** Edit `?q=` in one scratch history entry per editing spell. */
  setQuery: (wql: string) => void
  /** Set when the URL's `q` fails to parse — the query was rejected and the
   *  default took its place (#854). Cleared on the next edit or parseable
   *  `q`. */
  urlQueryError: string | null
}

export interface ComposerLegacyConfig {
  /** URL keys consumed by the migration (stripped afterwards). */
  keys: readonly string[]
  /** Map legacy URL params to a WQL query; null when nothing to migrate. */
  toQuery: (search: URLSearchParams) => string | null
  /**
   * Interpret an unparseable `q` as legacy state (e.g. the efforts page's
   * old plain-text `?q=fran`). Return the migrated query, or null to
   * surface the rejection banner instead.
   */
  salvageQ?: (q: string, search: URLSearchParams) => string | null
}

export interface ComposerQueryStateConfig {
  /**
   * Landing state when no usable URL state exists — the surface's default
   * query. A VALUE, not a thunk, so a changed default is a dependency: the
   * composer re-seeds when the surface's own settings change it.
   */
  defaultQuery: string
  legacy?: ComposerLegacyConfig
}

/** Debounce window before syncing a valid draft to `?q=` (matches STREAM_EXECUTE_DEBOUNCE_MS). */
export const URL_SYNC_DEBOUNCE_MS = 150

/** Format a parser error for an unparseable URL `?q=` without duplicating "Cannot parse ...". */
export function formatUrlQueryError(raw: string, parsedError: string): string {
  const trimmed = parsedError.trim()
  if (/^(?:Cannot parse|Couldn't parse)\b/i.test(trimmed)) {
    return trimmed
  }
  return `Couldn't parse "${raw}" — ${trimmed}`
}

/** Rejection message for an unparseable `q`, with the parser's own detail. */
export function urlQueryErrorFor(q: string): string | null {
  if (!q) return null
  const parsed = parseQuery(q)
  if (!parsed.error) return null
  return formatUrlQueryError(q, parsed.error)
}

export type ComposerUrlAction =
  | { kind: 'schedule-commit'; targetQ: string }
  | { kind: 'rollback-scratch' }
  | { kind: 'noop-cancel' }

export interface ComposerUrlDecisionInput {
  next: string
  defaultQuery: string
  currentUrlQ: string
  hasParseError: boolean
  isActiveSpell: boolean
  scratchCommittedQ: string | null
}

/**
 * Pure URL-sync planner for composer edits (WW-264):
 * - Invalid drafts cancel any pending sync; if an active editing burst already
 *   wrote a transient prefix (`scratchCommittedQ`) that `next` extends, roll the
 *   scratch URL entry back to the spell's origin search.
 * - On a bare landing (no `?q=`), a no-op edit equal to `defaultQuery` stays bare.
 * - Other valid drafts schedule a debounced `?q=` write unless already equal to URL `q`.
 */
export function decideComposerUrlAction(input: ComposerUrlDecisionInput): ComposerUrlAction {
  if (input.hasParseError) {
    if (
      input.isActiveSpell &&
      input.scratchCommittedQ !== null &&
      input.next.startsWith(input.scratchCommittedQ)
    ) {
      return { kind: 'rollback-scratch' }
    }
    return { kind: 'noop-cancel' }
  }
  if (!input.currentUrlQ && input.next === input.defaultQuery) {
    return { kind: 'noop-cancel' }
  }
  if (input.next === input.currentUrlQ) {
    return { kind: 'noop-cancel' }
  }
  return { kind: 'schedule-commit', targetQ: input.next }
}

/**
 * Convert a plain-text search term (containing no WQL delimiters `:`, `{`, `}`, `|`)
 * into a canonical `:${target}{text:...}` query so legacy `?q=foo` links salvage cleanly.
 */
export function salvagePlainTextQuery(
  rawInput: string,
  target: string,
  extraFilters: readonly string[] = [],
): string | null {
  const trimmed = rawInput.trim()
  if (!trimmed || /[:{}|]/.test(trimmed)) return null
  if (!parseQuery(trimmed).error) return null
  const escaped = /\s/.test(trimmed)
    ? `"${trimmed.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
    : trimmed
  const body = [`text:${escaped}`, ...extraFilters.filter(Boolean)].join(',')
  const candidate = `:${target}{${body}}`
  return parseQuery(candidate).error ? null : candidate
}

function resolveUrlQueryState(
  rawQ: string,
  search: URLSearchParams,
  defaultQuery: string,
  legacy?: ComposerLegacyConfig,
): { query: string; error: string | null } {
  if (!rawQ) return { query: defaultQuery, error: null }
  if (!parseQuery(rawQ).error) return { query: rawQ, error: null }
  const salvaged = legacy?.salvageQ?.(rawQ, search) ?? null
  if (salvaged && !parseQuery(salvaged).error) {
    return { query: salvaged, error: null }
  }
  return { query: defaultQuery, error: urlQueryErrorFor(rawQ) }
}

/** Idle period after which the current history entry settles into the
 *  checkpoint and the next edit starts a fresh spell. */
const URL_SPELL_SETTLE_MS = 1000

export function useComposerQueryState(config: ComposerQueryStateConfig): ComposerQueryState {
  // Config via ref: adapters pass inline literals; effects must not re-fire
  // on identity churn. The default/salvage functions themselves are pure.
  const configRef = useRef(config)
  configRef.current = config
  const location = useLocation()
  const locationStateRef = useRef(location.state)
  locationStateRef.current = location.state
  const [searchParams, setSearchParams] = useSearchParams()
  const q = searchParams.get('q') ?? ''

  const [query, setQueryState] = useState<string>(() => {
    const { defaultQuery: makeDefault, legacy } = configRef.current
    if (q) return resolveUrlQueryState(q, searchParams, makeDefault, legacy).query
    return legacy?.toQuery(searchParams) ?? makeDefault
  })
  const [urlQueryError, setUrlQueryError] = useState<string | null>(() => {
    if (!q) return null
    return resolveUrlQueryState(q, searchParams, configRef.current.defaultQuery, configRef.current.legacy).error
  })
  const queryRef = useRef(query)
  queryRef.current = query
  const searchParamsRef = useRef(searchParams)
  searchParamsRef.current = searchParams

  // One-time legacy migration: rewrite legacy params (or a salvaged legacy
  // `q`) as a WQL `q` (replace, so the migrated URL does not add a history
  // entry).
  const migratedRef = useRef(false)
  useEffect(() => {
    if (migratedRef.current) return
    migratedRef.current = true
    const { legacy } = configRef.current
    const search = searchParamsRef.current
    const current = search.get('q') ?? ''
    let migrated: string | null = null
    if (current) {
      if (parseQuery(current).error) migrated = legacy?.salvageQ?.(current, search) ?? null
    } else {
      migrated = legacy?.toQuery(search) ?? null
    }
    if (!migrated) return
    const next = new URLSearchParams(search)
    for (const key of legacy?.keys ?? []) next.delete(key)
    next.set('q', migrated)
    searchParamsRef.current = next
    setSearchParams(next, { replace: true, state: locationStateRef.current })
  }, [setSearchParams])

  // Editing spells: valid drafts debounce before committing to `?q=`; the
  // first commit in a burst pushes one scratch history entry and subsequent
  // commits replace it in place. Active-spell prefix rollback ensures an
  // incomplete prefix (`:note`) is reverted if the burst turns invalid (`:note{bad`).
  const urlIsCheckpoint = useRef(true)
  const editingRef = useRef(false)
  const spellOriginSearchRef = useRef<URLSearchParams | null>(null)
  const scratchCommittedQRef = useRef<string | null>(null)
  const urlSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const settleRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const clearTimersAndSpell = useCallback(() => {
    if (urlSyncTimerRef.current !== null) {
      clearTimeout(urlSyncTimerRef.current)
      urlSyncTimerRef.current = null
    }
    if (settleRef.current !== null) {
      clearTimeout(settleRef.current)
      settleRef.current = null
    }
    urlIsCheckpoint.current = true
    editingRef.current = false
    spellOriginSearchRef.current = null
    scratchCommittedQRef.current = null
  }, [])

  // URL → query. Skip our own URL echoes without clobbering transient edits.
  const prevQRef = useRef(q)
  useEffect(() => {
    if (q === prevQRef.current) return
    prevQRef.current = q
    clearTimersAndSpell()
    const resolved = q
      ? resolveUrlQueryState(q, searchParamsRef.current, configRef.current.defaultQuery, configRef.current.legacy)
      : { query: configRef.current.legacy?.toQuery(searchParamsRef.current) ?? configRef.current.defaultQuery, error: null }
    setUrlQueryError(resolved.error)
    setQueryState(current => (current === resolved.query ? current : resolved.query))
  }, [q, clearTimersAndSpell])

  // A changed landing default (the surface's own settings dialog saved one)
  // re-seeds a BARE landing — one with no `?q=` of its own. An explicit
  // `?q=` always wins: the new default applies on the next bare landing, and
  // the URL is never rewritten behind the user's back.
  const prevDefaultRef = useRef(configRef.current.defaultQuery)
  useEffect(() => {
    const next = configRef.current.defaultQuery
    if (next === prevDefaultRef.current) return
    prevDefaultRef.current = next
    if (q) return
    setQueryState(current => (current === next ? current : next))
  }, [q, configRef.current.defaultQuery])

  useEffect(() => {
    const restore = () => {
      const hadPendingSync = urlSyncTimerRef.current !== null
      if (hadPendingSync) {
        clearTimeout(urlSyncTimerRef.current!)
        urlSyncTimerRef.current = null
      }
      const restoredQ = new URLSearchParams(window.location.search).get('q') ?? ''
      // Sentinel pops (palette open/close push+pop the SAME location) are
      // back navigations with no URL change — they must not reset the
      // composer: the local draft (invalid included) is newer than the URL.
      if (restoredQ === prevQRef.current && !hadPendingSync) return
      prevQRef.current = restoredQ
      clearTimersAndSpell()
      const search = new URLSearchParams(window.location.search)
      searchParamsRef.current = search
      const resolved = restoredQ
        ? resolveUrlQueryState(restoredQ, search, configRef.current.defaultQuery, configRef.current.legacy)
        : { query: configRef.current.legacy?.toQuery(search) ?? configRef.current.defaultQuery, error: null }
      setUrlQueryError(resolved.error)
      setQueryState(resolved.query)
    }
    window.addEventListener('popstate', restore)
    return () => {
      window.removeEventListener('popstate', restore)
      clearTimersAndSpell()
    }
  }, [clearTimersAndSpell])

  // Invalid drafts stay in the composer; only debounced parseable queries
  // reach the URL, and transient scratch prefixes roll back if an active
  // editing spell turns invalid.
  const setQuery = useCallback(
    (next: string) => {
      setQueryState(next)
      setUrlQueryError(null)
      if (!editingRef.current) {
        editingRef.current = true
        spellOriginSearchRef.current = new URLSearchParams(searchParamsRef.current)
      }
      if (urlSyncTimerRef.current !== null) {
        clearTimeout(urlSyncTimerRef.current)
        urlSyncTimerRef.current = null
      }

      const action = decideComposerUrlAction({
        next,
        defaultQuery: configRef.current.defaultQuery,
        currentUrlQ: searchParamsRef.current.get('q') ?? '',
        hasParseError: Boolean(parseQuery(next).error),
        isActiveSpell: editingRef.current,
        scratchCommittedQ: scratchCommittedQRef.current,
      })

      if (action.kind === 'rollback-scratch') {
        if (settleRef.current !== null) {
          clearTimeout(settleRef.current)
          settleRef.current = null
        }
        const originParams = new URLSearchParams(spellOriginSearchRef.current ?? '')
        const originQ = originParams.get('q') ?? ''
        prevQRef.current = originQ
        searchParamsRef.current = originParams
        scratchCommittedQRef.current = null
        setSearchParams(originParams, { replace: true, state: locationStateRef.current })
        return
      }

      if (action.kind === 'noop-cancel') {
        return
      }

      if (settleRef.current !== null) {
        clearTimeout(settleRef.current)
        settleRef.current = null
      }

      urlSyncTimerRef.current = setTimeout(() => {
        urlSyncTimerRef.current = null
        const params = new URLSearchParams(searchParamsRef.current)
        params.set('q', action.targetQ)
        queryRef.current = next
        prevQRef.current = action.targetQ
        searchParamsRef.current = params
        const shouldReplace = !urlIsCheckpoint.current
        setSearchParams(
          params,
          shouldReplace ? { replace: true, state: locationStateRef.current } : { replace: false },
        )
        urlIsCheckpoint.current = false
        scratchCommittedQRef.current = action.targetQ
        settleRef.current = setTimeout(() => {
          urlIsCheckpoint.current = true
          editingRef.current = false
          spellOriginSearchRef.current = null
          scratchCommittedQRef.current = null
          settleRef.current = null
        }, URL_SPELL_SETTLE_MS)
      }, URL_SYNC_DEBOUNCE_MS)
    },
    [setSearchParams],
  )

  return { query, setQuery, urlQueryError }
}
