import { describe, expect, it } from 'vitest'
import { parseQuery } from '@bitcobblers/wod-wiki-engine'
import { JOURNAL_STREAM_PROFILE, NOTES_STREAM_PROFILE, SESSIONS_STREAM_PROFILE } from './streamProfile'
import {
  CATALOG_EXCLUDED_HREF,
  PLAYGROUND_EXCLUDED_HREF,
  deriveStreamStatusModel,
  type StreamStatusInput,
} from './streamStatusModel'

function buildInput(overrides: Partial<StreamStatusInput> = {}): StreamStatusInput {
  const profile = overrides.profile ?? NOTES_STREAM_PROFILE
  const draftQuery = overrides.draftQuery ?? profile.defaultWql
  const effectiveQuery = overrides.effectiveQuery ?? draftQuery
  const parsed = overrides.parsed ?? parseQuery(effectiveQuery)
  return {
    profile,
    draftQuery,
    effectiveQuery,
    committedQuery: overrides.committedQuery ?? profile.defaultWql,
    parsed,
    urlQueryError: null,
    runtimeQueryError: null,
    matched: 2,
    selected: 2,
    excludedCatalog: 0,
    excludedPlayground: 0,
    countsPending: false,
    groupDims: ['date'],
    groupingSource: 'level',
    ...overrides,
  }
}

describe('deriveStreamStatusModel', () => {
  describe('WW-248: invalid WQL error preservation and alert formatting', () => {
    it('preserves last valid committedQuery in bridgeState while exposing draftQuery and queryError', () => {
      const model = deriveStreamStatusModel(
        buildInput({
          profile: NOTES_STREAM_PROFILE,
          committedQuery: ':note{tags:strength}',
          draftQuery: ':note{bad',
          effectiveQuery: ':note{bad',
          matched: 3,
          selected: 5,
        }),
      )

      expect(model.queryError).toBeTruthy()
      expect(model.bridgeState).toEqual({
        query: ':note{tags:strength}',
        draftQuery: ':note{bad',
        queryError: model.queryError,
      })
      expect(model.errorDisplay?.summary).toBe('Invalid query — showing previous results')
      expect(model.errorDisplay?.fullText).toContain('results (')
      expect(model.errorDisplay?.fullText).not.toMatch(/results\(/)
      expect(model.showDiagnostics).toBe(true)
    })

    it('omits draftQuery and queryError from bridgeState when query is valid', () => {
      const model = deriveStreamStatusModel(
        buildInput({
          profile: NOTES_STREAM_PROFILE,
          committedQuery: ':note{}',
          draftQuery: ':note{tags:strength}',
          effectiveQuery: ':note{tags:strength}',
        }),
      )

      expect(model.queryError).toBeNull()
      expect(model.errorDisplay).toBeNull()
      expect(model.bridgeState).toEqual({ query: ':note{tags:strength}' })
      expect('draftQuery' in model.bridgeState).toBe(false)
      expect('queryError' in model.bridgeState).toBe(false)
    })

    it('falls back to profile.defaultWql when committedQuery is empty on invalid initial URL query', () => {
      const model = deriveStreamStatusModel(
        buildInput({
          profile: NOTES_STREAM_PROFILE,
          committedQuery: '',
          draftQuery: ':note{bad',
          effectiveQuery: ':note{bad',
          urlQueryError: 'Cannot parse query',
        }),
      )

      expect(model.bridgeState.query).toBe(NOTES_STREAM_PROFILE.defaultWql)
      expect(model.bridgeState.draftQuery).toBe(':note{bad')
      expect(model.bridgeState.queryError).toBe('Cannot parse query')
      expect(model.errorDisplay?.summary).toBe('Invalid URL query — showing default results')
      expect(model.errorDisplay?.fullText).toBe(
        'Invalid URL query — showing default results (Cannot parse query)',
      )
    })
  })

  describe('WW-218: Plan/Journal Agenda status strip clarity and unified filter baseline', () => {
    it('stays calm on resting /journal (:note{owner:user}) with zero phantom filters', () => {
      const model = deriveStreamStatusModel(
        buildInput({
          profile: JOURNAL_STREAM_PROFILE,
          draftQuery: ':note{owner:user}',
          committedQuery: ':note{owner:user}',
          matched: 2,
          selected: 2,
        }),
      )

      expect(model.applied).toBe(0)
      expect(model.appliedKeys).toEqual([])
      expect(model.ignored).toBe(0)
      expect(model.showDiagnostics).toBe(false)
      expect(model.isCustomQuery).toBe(false)
    })

    it('stays calm on route-managed /journal calendar month and relative plan windows without phantom :note or 1 filter applied', () => {
      for (const query of [
        ':note{owner:user} from 2026-12-01 to 2026-12-31',
        ':note{owner:user} last 4w',
      ]) {
        const model = deriveStreamStatusModel(
          buildInput({
            profile: JOURNAL_STREAM_PROFILE,
            draftQuery: query,
            committedQuery: query,
            matched: 1,
            selected: 2,
          }),
        )

        expect(model.applied).toBe(0)
        expect(model.appliedKeys).toEqual([])
        expect(model.ignored).toBe(0)
        expect(model.isCustomQuery).toBe(false)
        expect(model.showDiagnostics).toBe(false)
        expect(model.filterSummaryText).toBe('')
      }
    })

    it('counts only user-authored filters on /journal when tags are added alongside route-implied owner:user', () => {
      const query = ':note{owner:user,tags:strength} by {date}'
      const model = deriveStreamStatusModel(
        buildInput({
          profile: JOURNAL_STREAM_PROFILE,
          draftQuery: query,
          committedQuery: query,
          matched: 2,
          selected: 7,
        }),
      )

      expect(model.applied).toBe(1)
      expect(model.appliedKeys).toEqual(['tags'])
      expect(model.filterSummaryText).toBe('1 filter applied')
      expect(model.filterTitle).toContain('tags')
      expect(model.filterTitle).not.toContain('owner')
      expect(model.showDiagnostics).toBe(true)
    })

    it('preserves explicit :journal and :playground head diagnostics without phantom filters', () => {
      const pgModel = deriveStreamStatusModel(
        buildInput({
          profile: JOURNAL_STREAM_PROFILE,
          draftQuery: ':playground{}',
          committedQuery: ':playground{}',
          matched: 0,
          selected: 0,
        }),
      )
      expect(pgModel.showDiagnostics).toBe(true)
      expect(pgModel.statusTarget).toBe('playground')
      expect(pgModel.applied).toBe(0)

      const jrnModel = deriveStreamStatusModel(
        buildInput({
          profile: JOURNAL_STREAM_PROFILE,
          draftQuery: ':journal last 2w',
          committedQuery: ':journal last 2w',
          matched: 1,
          selected: 1,
        }),
      )
      expect(jrnModel.showDiagnostics).toBe(true)
      expect(jrnModel.statusTarget).toBe('journal')
      expect(jrnModel.applied).toBe(0)
    })

    it('reports authored text filter on /sessions plain-text fallback', () => {
      const model = deriveStreamStatusModel(
        buildInput({
          profile: SESSIONS_STREAM_PROFILE,
          draftQuery: 'kettlebell',
          effectiveQuery: ':session{text:kettlebell}',
          committedQuery: 'kettlebell',
          matched: 1,
          selected: 161,
        }),
      )
      expect(model.showDiagnostics).toBe(true)
      expect(model.applied).toBe(1)
      expect(model.appliedKeys).toEqual(['text'])
      expect(model.filterSummaryText).toBe('1 filter applied')
    })
  })

  describe('WW-229: /notes exclusion disclosure binding and drill-in target', () => {
    it('emits transparent Notes catalog drill-in href and playground disclosure for settled :note{}', () => {
      const model = deriveStreamStatusModel(
        buildInput({
          profile: NOTES_STREAM_PROFILE,
          draftQuery: ':note{}',
          committedQuery: ':note{}',
          excludedCatalog: 279,
          excludedPlayground: 1,
        }),
      )

      expect(CATALOG_EXCLUDED_HREF).toBe('/notes?q=%3Anote%7Bsource%3Aefforts%2Cequipment%2Cdashboards%2Cguides%7D')
      expect(PLAYGROUND_EXCLUDED_HREF).toBe('/journal?q=%3Aplayground%7B%7D')
      expect(model.exclusions).toHaveLength(2)
      expect(model.exclusions[0]).toMatchObject({
        kind: 'catalog',
        count: 279,
        label: '279 catalog items excluded',
        href: CATALOG_EXCLUDED_HREF,
      })
      expect(model.exclusions[1]).toMatchObject({
        kind: 'playground',
        count: 1,
        label: '1 playground/sample note excluded',
        href: PLAYGROUND_EXCLUDED_HREF,
      })
    })

    it('suppresses stale exclusions while countsPending or queryError is active', () => {
      const pending = deriveStreamStatusModel(
        buildInput({
          profile: NOTES_STREAM_PROFILE,
          excludedCatalog: 10,
          excludedPlayground: 4,
          countsPending: true,
        }),
      )
      expect(pending.exclusions).toEqual([])

      const errored = deriveStreamStatusModel(
        buildInput({
          profile: NOTES_STREAM_PROFILE,
          draftQuery: ':note{bad',
          effectiveQuery: ':note{bad',
          committedQuery: ':note{}',
          excludedCatalog: 10,
          excludedPlayground: 4,
        }),
      )
      expect(errored.exclusions).toEqual([])
    })

    it('suppresses catalog exclusion when query explicitly opts into catalog sources', () => {
      const catalogQuery = ':note{source:efforts,equipment,dashboards,guides}'
      const model = deriveStreamStatusModel(
        buildInput({
          profile: NOTES_STREAM_PROFILE,
          draftQuery: catalogQuery,
          effectiveQuery: catalogQuery,
          committedQuery: catalogQuery,
          excludedCatalog: 12,
          excludedPlayground: 0,
        }),
      )
      expect(model.exclusions).toEqual([])
    })
  })
})
