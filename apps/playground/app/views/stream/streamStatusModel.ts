import {
  isFindQuery,
  isPipelineQuery,
  parseQuery,
  type ParsedFindQuery,
} from '@bitcobblers/wod-wiki-engine'
import { suggestWqlSyntaxHint, wqlFilterKeys } from '@bitcobblers/wod-wiki-wql'
import { ROUTE_PATTERNS } from '../../lib/routes'
import type { StreamProfile } from './streamProfile'

type ParsedQuery = ReturnType<typeof parseQuery>

export const CATALOG_EXCLUDED_HREF = `${ROUTE_PATTERNS.notes}?q=${encodeURIComponent(':note{source:efforts,equipment,dashboards,guides}')}`
export const PLAYGROUND_EXCLUDED_HREF = `${ROUTE_PATTERNS.journal}?q=${encodeURIComponent(':playground{}')}`

const CATALOG_SOURCE_VALUES = new Set(['efforts', 'equipment', 'dashboards', 'guides', 'tags'])

export const TARGET_NOUNS: Record<string, { singular: string; plural: string }> = {
  note: { singular: 'note', plural: 'notes' },
  journal: { singular: 'note', plural: 'notes' },
  playground: { singular: 'playground', plural: 'playgrounds' },
  block: { singular: 'block', plural: 'blocks' },
  effort: { singular: 'effort', plural: 'efforts' },
  session: { singular: 'session', plural: 'sessions' },
  segment: { singular: 'segment', plural: 'segments' },
  event: { singular: 'event', plural: 'events' },
  notebook: { singular: 'notebook', plural: 'notebooks' },
  page: { singular: 'page', plural: 'pages' },
  tag: { singular: 'tag', plural: 'tags' },
  equipment: { singular: 'equipment item', plural: 'equipment items' },
  feed: { singular: 'feed', plural: 'feeds' },
}

/** Stable identity of one parsed filter — key, polarity, and value set. */
export function filterSignature(f: ParsedFindQuery['filters'][number]): string {
  return `${f.negate ? '!' : ''}${f.key}=${f.values.map((v) => `${v.wildcard ? '*' : ''}${v.value}`).sort().join('|')}`
}

/** The filters a query's AUTHOR wrote. The parser injects the head's scope
 *  and plane type into the same filter list as authored clauses (wql.ts head
 *  injection) and keeps no provenance marker, so the route default is parsed
 *  and its implied filters subtracted as a multiset — a head-injected
 *  `type:feed`/`source:` or route-implied `owner:user` can then never surface
 *  as a phantom applied filter or removable remedy. */
export function userAuthoredFilters(
  filters: ParsedFindQuery['filters'],
  implied: ParsedFindQuery['filters'],
): ParsedFindQuery['filters'] {
  const budget: Record<string, number> = {}
  for (const f of implied) {
    const sig = filterSignature(f)
    budget[sig] = (budget[sig] ?? 0) + 1
  }
  return filters.filter((f) => {
    const sig = filterSignature(f)
    const left = budget[sig] ?? 0
    budget[sig] = left - 1
    return left <= 0
  })
}

export function deriveDefaultImpliedFilters(
  profile: Pick<StreamProfile, 'defaultWql' | 'scopeOptions'>,
  query: string,
): ParsedFindQuery['filters'] {
  const baseline = parseQuery(profile.defaultWql)
  const out = !baseline.error && isFindQuery(baseline) ? [...baseline.filters] : []
  const headMatch = /^:([a-z0-9_-]+)/i.exec(query.trim())
  if (headMatch?.[1]) {
    const bareHead = parseQuery(`:${headMatch[1]}{}`)
    if (!bareHead.error && isFindQuery(bareHead)) {
      out.push(...bareHead.filters)
    }
  }
  if (profile.scopeOptions.length === 1) {
    out.push({
      key: 'source',
      negate: false,
      values: [{ value: profile.scopeOptions[0]!, wildcard: false }],
    })
  }
  return out
}

export interface StreamStatusInput {
  profile: Pick<StreamProfile, 'route' | 'target' | 'defaultWql' | 'scopeOptions' | 'calendarCapable'>
  draftQuery: string
  effectiveQuery: string
  committedQuery: string
  parsed: ParsedQuery
  urlQueryError: string | null
  runtimeQueryError: string | null
  matched: number
  selected: number | undefined
  excludedCatalog: number
  excludedPlayground: number
  countsPending: boolean
  groupDims: readonly string[]
  groupingSource: string
}

export interface StreamErrorDisplay {
  summary: string
  detail: string
  fullText: string
  syntaxHint: string | null
}

export interface StreamExclusionDisclosure {
  kind: 'catalog' | 'playground'
  count: number
  label: string
  href: string
  title: string
}

export interface StreamBridgeQueryState {
  query: string
  draftQuery?: string
  queryError?: string
}

export interface StreamStatusModel {
  queryError: string | null
  errorDisplay: StreamErrorDisplay | null
  bridgeState: StreamBridgeQueryState
  showDiagnostics: boolean
  statusTarget: string | null
  itemNoun: { singular: string; plural: string }
  matched: number
  total: number
  countsPending: boolean
  defaultImpliedFilters: ParsedFindQuery['filters']
  authoredFilters: ParsedFindQuery['filters']
  appliedKeys: string[]
  ignoredKeys: string[]
  applied: number
  ignored: number
  hasAppliedFilters: boolean
  isCustomQuery: boolean
  filterSummaryText: string
  filterTitle: string | undefined
  advisories: readonly string[]
  groupDims: readonly string[]
  groupingSource: string
  exclusions: StreamExclusionDisclosure[]
}

function extractHead(raw: string): string | null {
  const match = /^:([a-z0-9_-]+)/i.exec(raw.trim())
  return match?.[1]?.toLowerCase() ?? null
}

function queryOptsIntoCatalog(parsed: ParsedFindQuery): boolean {
  if (parsed.target !== 'note') return true
  return parsed.filters.some(
    (f) =>
      !f.negate &&
      ((f.key === 'source' && f.values.some((v) => CATALOG_SOURCE_VALUES.has(v.value))) ||
        (f.key === 'type' && f.values.some((v) => ['effort', 'equipment', 'dashboard', 'guide', 'page'].includes(v.value)))),
  )
}

function queryOptsIntoPlayground(parsed: ParsedFindQuery, authoredHead: string | null): boolean {
  if (parsed.target !== 'note') return true
  if (authoredHead === 'playground') return true
  return parsed.filters.some(
    (f) =>
      !f.negate &&
      ((f.key === 'source' && f.values.some((v) => v.value === 'playground' || v.value === 'all')) ||
        (f.key === 'type' && f.values.some((v) => v.value === 'playground'))),
  )
}

function pipesEqual(a: ParsedFindQuery['pipes'], b: ParsedFindQuery['pipes']): boolean {
  const aKeys = a ? Object.keys(a).filter((k) => a[k as keyof typeof a] !== undefined) : []
  const bKeys = b ? Object.keys(b).filter((k) => b[k as keyof typeof b] !== undefined) : []
  if (aKeys.length !== bKeys.length) return false
  return aKeys.every((k) => a?.[k as keyof typeof a] === b?.[k as keyof typeof b])
}

export function resolveStreamQueryError(input: {
  defaultWql: string
  draftQuery: string
  parsedError: string | null | undefined
  urlQueryError: string | null
  runtimeQueryError: string | null
}): string | null {
  const composedError = input.parsedError && input.draftQuery !== input.defaultWql ? input.parsedError : null
  return input.urlQueryError ?? composedError ?? input.runtimeQueryError
}

export function deriveStreamBridgeQueryState(input: {
  defaultWql: string
  draftQuery: string
  committedQuery: string
  queryError: string | null
}): StreamBridgeQueryState {
  if (input.queryError) {
    const lastValidQuery = input.committedQuery.trim() !== '' ? input.committedQuery : input.defaultWql
    return {
      query: lastValidQuery,
      draftQuery: input.draftQuery,
      queryError: input.queryError,
    }
  }
  return { query: input.draftQuery }
}

/** Pure, React-free derivation of stream status strip presentation, error
 *  formatting, filter-authorship counts, bridge query state, and exclusion
 *  disclosures (WW-248, WW-218, WW-229). */
export function deriveStreamStatusModel(input: StreamStatusInput): StreamStatusModel {
  const {
    profile,
    draftQuery,
    effectiveQuery,
    committedQuery,
    parsed,
    urlQueryError,
    runtimeQueryError,
    matched,
    selected,
    excludedCatalog,
    excludedPlayground,
    countsPending,
    groupDims,
    groupingSource,
  } = input

  const queryError = resolveStreamQueryError({
    defaultWql: profile.defaultWql,
    draftQuery,
    parsedError: parsed.error,
    urlQueryError,
    runtimeQueryError,
  })

  const isColdUrlError = Boolean(urlQueryError) && queryError === urlQueryError
  const errorSummary = isColdUrlError
    ? 'Invalid URL query — showing default results'
    : 'Invalid query — showing previous results'

  const errorDisplay: StreamErrorDisplay | null = queryError
    ? {
        summary: errorSummary,
        detail: queryError,
        fullText: `${errorSummary} (${queryError})`,
        syntaxHint: suggestWqlSyntaxHint(draftQuery, profile.target),
      }
    : null

  const bridgeState = deriveStreamBridgeQueryState({
    defaultWql: profile.defaultWql,
    draftQuery,
    committedQuery,
    queryError,
  })

  const authoredHead = extractHead(effectiveQuery)
  const defaultHead = extractHead(profile.defaultWql)
  const defaultImpliedFilters = deriveDefaultImpliedFilters(profile, draftQuery)

  const supportedFilterKeys = new Set(
    parsed.error || !isFindQuery(parsed) ? [] : wqlFilterKeys(parsed.target, 'find'),
  )
  const authoredFilters =
    parsed.error || !isFindQuery(parsed)
      ? []
      : userAuthoredFilters(parsed.filters, defaultImpliedFilters)

  const appliedKeys =
    parsed.error || isPipelineQuery(parsed)
      ? []
      : authoredFilters.filter((f) => supportedFilterKeys.has(f.key)).map((f) => f.key)
  const ignoredKeys =
    parsed.error || isPipelineQuery(parsed)
      ? []
      : authoredFilters.filter((f) => !supportedFilterKeys.has(f.key)).map((f) => f.key)

  const applied = appliedKeys.length
  const ignored = ignoredKeys.length
  const hasAppliedFilters = authoredFilters.length > 0

  const defaultParsed = parseQuery(profile.defaultWql)
  const isRouteManagedWindowOnly =
    Boolean(profile.calendarCapable) &&
    !parsed.error &&
    isFindQuery(parsed) &&
    !defaultParsed.error &&
    isFindQuery(defaultParsed) &&
    authoredHead === defaultHead &&
    parsed.target === defaultParsed.target &&
    authoredFilters.length === 0 &&
    Boolean(parsed.window) &&
    JSON.stringify(parsed.groupBy ?? []) === JSON.stringify(defaultParsed.groupBy ?? []) &&
    pipesEqual(parsed.pipes, defaultParsed.pipes)

  const isCustomQuery =
    hasAppliedFilters ||
    (effectiveQuery.trim() !== profile.defaultWql.trim() && !isRouteManagedWindowOnly)

  const statusTarget = parsed.error
    ? null
    : isFindQuery(parsed)
      ? authoredHead === 'playground' || authoredHead === 'journal'
        ? authoredHead
        : parsed.target
      : parsed.family

  const itemNoun = TARGET_NOUNS[statusTarget ?? profile.target] ?? { singular: 'item', plural: 'items' }
  const advisories = parsed.error ? [] : (parsed.advisories ?? [])
  const total = Math.max(selected ?? 0, matched)

  const showDiagnostics =
    Boolean(queryError) ||
    hasAppliedFilters ||
    isCustomQuery ||
    ignored > 0 ||
    advisories.length > 0

  const filterSummaryText =
    applied > 0
      ? `${applied} ${applied === 1 ? 'filter' : 'filters'} applied${ignored > 0 ? `, ${ignored} ignored` : ''}`
      : ignored > 0
        ? `${ignored} ${ignored === 1 ? 'filter' : 'filters'} ignored`
        : ''

  const filterTitleParts: string[] = []
  if (applied > 0) {
    filterTitleParts.push(
      appliedKeys.length > 0
        ? `Active query filters: ${appliedKeys.join(', ')}`
        : `${applied} active query ${applied === 1 ? 'filter' : 'filters'}`,
    )
  }
  if (ignored > 0) {
    filterTitleParts.push(
      ignoredKeys.length > 0
        ? `Ignored for :${statusTarget ?? 'note'}: ${ignoredKeys.join(', ')}`
        : `${ignored} ignored query ${ignored === 1 ? 'filter' : 'filters'}`,
    )
  }
  const filterTitle = filterTitleParts.join('; ') || undefined

  const exclusions: StreamExclusionDisclosure[] = []
  if (!countsPending && !queryError && !parsed.error && isFindQuery(parsed)) {
    if (excludedCatalog > 0 && !queryOptsIntoCatalog(parsed)) {
      exclusions.push({
        kind: 'catalog',
        count: excludedCatalog,
        label: `${excludedCatalog.toLocaleString()} catalog ${excludedCatalog === 1 ? 'item' : 'items'} excluded`,
        href: CATALOG_EXCLUDED_HREF,
        title:
          'Reference catalog records (efforts, equipment, guides, dashboards) are excluded from :note{} by default. View excluded catalog records in Notes.',
      })
    }
    if (excludedPlayground > 0 && !queryOptsIntoPlayground(parsed, authoredHead)) {
      exclusions.push({
        kind: 'playground',
        count: excludedPlayground,
        label: `${excludedPlayground.toLocaleString()} playground/sample ${excludedPlayground === 1 ? 'note' : 'notes'} excluded`,
        href: PLAYGROUND_EXCLUDED_HREF,
        title:
          'Playground and sample notes are excluded from :note{} by default. Use :playground{} or source:playground to view them.',
      })
    }
  }

  return {
    queryError,
    errorDisplay,
    bridgeState,
    showDiagnostics,
    statusTarget,
    itemNoun,
    matched,
    total,
    countsPending,
    defaultImpliedFilters,
    authoredFilters,
    appliedKeys,
    ignoredKeys,
    applied,
    ignored,
    hasAppliedFilters,
    isCustomQuery,
    filterSummaryText,
    filterTitle,
    advisories,
    groupDims,
    groupingSource,
    exclusions,
  }
}
