/**
 * useExplorerQueryState — URL ↔ WqlComposer query state for the Analytics
 * Explorer route (`/dashboards`, issue #839), with a run-on-submit
 * split on top of the #833 library pattern. String-state rework for
 * wayfinder ticket 013: the draft IS the `?q=` text — no salvage parser,
 * no lossiness; the composer handles pill-expressibility itself.
 *
 * Two tracked values:
 *   - `?q=` mirrors the LIVE composer draft. Editing replaces the URL in
 *     place within an editing spell (no history entry per keystroke); the
 *     first edit after a committed state pushes one scratch entry, so a
 *     deliberate Run/Apply can convert that entry into the checkpoint
 *     without destroying the previous checkpoint.
 *   - `submitted` is the last-run query snapshot. It alone gates the page's
 *     run effect (runQuery/runFind dispatch) and the post-run telemetry
 *     (PipelineAnatomy); editing the draft never re-runs. A popstate restore
 *     re-submits the restored query — the legacy behavior where back/forward
 *     re-ran what it restored.
 *
 * `?weeks=` (the analytics range) is managed here too — router-native, like
 * `q` — so a single history mechanism owns the explorer URL. The nuqs
 * react-router adapter writes through the *global* `history.pushState` and
 * recomposes the query string from its own tracked params; mixing it with
 * router writes on the same route lets either side silently drop the other's
 * params (the global-location coupling called out in #833). The dashboard
 * keeps its nuqs hooks untouched; the unit preference is localStorage-based
 * and unaffected.
 *
 * Deep links carrying WQL the pill model cannot express (e.g. negated
 * `!tags:x` filters) still RUN: `submitted` hydrates from the raw `q`
 * string, and the composer renders them through its free-text escape hatch.
 */
import { useSearchParams } from 'react-router-dom'
import { useCallback, useEffect, useRef, useState } from 'react'
import { parseQuery } from '@bitcobblers/wod-wiki-engine'

/** Range options offered by the explorer UI (single source for the domain). */
export const EXPLORER_RANGE_OPTIONS = [4, 8, 16, 'all'] as const
export type ExplorerRangeWeeks = (typeof EXPLORER_RANGE_OPTIONS)[number]
const DEFAULT_EXPLORER_WEEKS: ExplorerRangeWeeks = 'all'

export interface ExplorerQueryState {
  /** Live composer draft WQL (the composer's controlled `query` prop). */
  draft: string
  /** Edit the draft; replaces `?q=` in place (one scratch entry per
   *  editing spell — never one history entry per keystroke). */
  setDraft: (wql: string) => void
  /** The last submitted query (gates the run effect and post-run telemetry). */
  submitted: string
  /** Raw `?q=` value when the URL carried an unparseable query on load/navigation. */
  invalidUrlQuery: string | null
  /** Restore `draft` and `?q=` back to the last valid submitted query (or landing default). */
  revertDraft: () => void
  /** Mark a query as run (defaults to the current draft) and convert the
   *  current history entry into the deliberate checkpoint. Invalid queries
   *  are refused. */
  submit: (wql?: string) => void
  /** Analytics range in weeks (from `?weeks=`, default 16). */
  weeks: ExplorerRangeWeeks
  /** Set the analytics range (history replace — a view preference, not navigation). */
  setWeeks: (weeks: ExplorerRangeWeeks) => void
}

/** Explorer landing state: a valid, parseable aggregate draft (issue #897:
 * the old empty-metric default compiled to `sum:`, which surfaced a parser
 * error on first visit). Submitted state still starts empty, so nothing
 * runs until the user submits — unless the surface opts into
 * `runOnLanding` (the /dashboards landing executes its default query). */
export const DEFAULT_EXPLORER_QUERY = 'sum:totalVolume{}'

interface ExplorerQueryStateOptions {
  /** Landing draft when the URL carries no valid `?q=` (defaults to the
   *  generic aggregate seed). */
  defaultQuery?: string
  /** Run the landing default immediately (no `?q=` deep link present). */
  runOnLanding?: boolean
}

function parseWeeks(raw: string | null): ExplorerRangeWeeks {
  if (raw === 'all') return 'all'
  const n = Number.parseInt(raw ?? '', 10)
  return (EXPLORER_RANGE_OPTIONS as readonly (number | 'all')[]).includes(n) ? (n as ExplorerRangeWeeks) : DEFAULT_EXPLORER_WEEKS
}

export function useExplorerQueryState(options: ExplorerQueryStateOptions = {}): ExplorerQueryState {
  const { defaultQuery = DEFAULT_EXPLORER_QUERY, runOnLanding = false } = options
  const [searchParams, setSearchParams] = useSearchParams()
  const q = searchParams.get('q') ?? ''
  const weeks = parseWeeks(searchParams.get('weeks'))

  const initialError = q ? Boolean(parseQuery(q).error) : false
  const [draft, setDraftState] = useState<string>(() => (q ? q : defaultQuery))
  const [invalidUrlQuery, setInvalidUrlQuery] = useState<string | null>(() => (initialError ? q : null))
  const [submitted, setSubmitted] = useState<string>(() =>
    q && !initialError ? q : runOnLanding ? defaultQuery : '',
  )

  const draftRef = useRef(draft)
  draftRef.current = draft
  const submittedRef = useRef(submitted)
  submittedRef.current = submitted
  const searchParamsRef = useRef(searchParams)
  searchParamsRef.current = searchParams
  // True while the current history entry holds a committed (run) state.
  // Editing a committed entry would destroy the checkpoint, so the first
  // edit pushes a scratch entry instead; further edits of the spell replace
  // it in place. A deliberate submit converts the scratch entry into the
  // next checkpoint.
  const urlIsCheckpoint = useRef(true)
  const qRef = useRef(q)
  qRef.current = q

  // URL → draft + submitted (back/forward, external navigation). Content-
  // compared: echoes of our own writes carry the draft text and are skipped
  // — they are edits, not submissions, and must neither clobber a transient
  // edit nor re-run the query. Any other q change is an external restore:
  // it re-runs what it restored (legacy behavior) and the restored entry
  // counts as committed. Unparseable URL queries stay in `draft` +
  // `invalidUrlQuery` without corrupting `submitted`.
  const prevQRef = useRef(q)
  // Last `q` this hook wrote to the URL. Router echoes of that write must not
  // be mistaken for external restores: the live draft may already have moved
  // on to an unparseable string that `setDraft` deliberately did not write.
  const lastWrittenQRef = useRef<string | null>(null)
  useEffect(() => {
    if (q === prevQRef.current) return
    prevQRef.current = q
    const isOwnEcho = q === lastWrittenQRef.current
    lastWrittenQRef.current = null
    if (isOwnEcho || draftRef.current === q) return
    urlIsCheckpoint.current = true
    const nextError = q ? Boolean(parseQuery(q).error) : false
    setDraftState(q || defaultQuery)
    if (nextError) {
      setInvalidUrlQuery(q)
      setSubmitted((prev) => prev || (runOnLanding ? defaultQuery : ''))
    } else {
      setInvalidUrlQuery(null)
      setSubmitted(q || (runOnLanding ? defaultQuery : ''))
    }
  }, [q, defaultQuery, runOnLanding])

  // A changed landing default (the surface's own query settings saved one)
  // re-seeds a BARE landing — one with no `?q=` of its own. An explicit
  // `?q=` always wins: the new default applies on the next bare landing, and
  // the URL is never rewritten behind the user's back.
  const prevDefaultRef = useRef(defaultQuery)
  useEffect(() => {
    if (defaultQuery === prevDefaultRef.current) return
    prevDefaultRef.current = defaultQuery
    if (q) return
    setInvalidUrlQuery(null)
    setDraftState(defaultQuery)
    setSubmitted(runOnLanding ? defaultQuery : '')
  }, [defaultQuery, q, runOnLanding])

  // Draft → URL. Replace within an editing spell; one scratch entry per
  // spell so checkpoints survive (never a history entry per keystroke).
  // Unparseable drafts stay in local editor state without overwriting `?q=`.
  const setDraft = useCallback(
    (next: string) => {
      if (next === draftRef.current) return
      draftRef.current = next
      if (next.trim().length > 0 && !parseQuery(next).error) {
        setInvalidUrlQuery(null)
        const params = new URLSearchParams(searchParamsRef.current)
        params.set('q', next)
        searchParamsRef.current = params
        qRef.current = next
        lastWrittenQRef.current = next
        setSearchParams(params, { replace: !urlIsCheckpoint.current })
        urlIsCheckpoint.current = false
      }
      setDraftState(next)
    },
    [setSearchParams],
  )

  const revertDraft = useCallback(() => {
    const fallback = submittedRef.current || defaultQuery
    setInvalidUrlQuery(null)
    draftRef.current = fallback
    setDraftState(fallback)
    const params = new URLSearchParams(searchParamsRef.current)
    if (submittedRef.current) {
      params.set('q', submittedRef.current)
      qRef.current = submittedRef.current
    } else {
      params.delete('q')
      qRef.current = ''
    }
    searchParamsRef.current = params
    lastWrittenQRef.current = qRef.current
    setSearchParams(params, { replace: true })
    urlIsCheckpoint.current = true
  }, [defaultQuery, setSearchParams])

  // Run/Apply checkpoint: commit the snapshot and mark the current entry as
  // the new checkpoint (replace — the scratch spell collapses into it).
  // Invalid queries never execute.
  const submit = useCallback(
    (wql?: string) => {
      const next = wql ?? draftRef.current
      if (next.trim().length === 0 || parseQuery(next).error) return
      setInvalidUrlQuery(null)
      submittedRef.current = next
      if (urlIsCheckpoint.current && qRef.current === next) {
        setSubmitted(next)
        return
      }
      const params = new URLSearchParams(searchParamsRef.current)
      params.set('q', next)
      searchParamsRef.current = params
      qRef.current = next
      lastWrittenQRef.current = next
      setSearchParams(params, { replace: true })
      urlIsCheckpoint.current = true
      setSubmitted(next)
    },
    [setSearchParams],
  )

  const setWeeks = useCallback(
    (next: ExplorerRangeWeeks) => {
      const params = new URLSearchParams(searchParamsRef.current)
      params.set('weeks', String(next))
      searchParamsRef.current = params
      setSearchParams(params, { replace: true })
    },
    [setSearchParams],
  )

  return { draft, setDraft, submitted, invalidUrlQuery, revertDraft, submit, weeks, setWeeks }
}
