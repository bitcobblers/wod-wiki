import { describe, it, expect } from 'bun:test'
import { parseQuery, isFindQuery } from '@bitcobblers/wod-wiki-engine'
import {
  JOURNAL_STREAM_PROFILE,
  NOTEBOOKS_STREAM_PROFILE,
  NOTES_STREAM_PROFILE,
  FEEDS_STREAM_PROFILE,
  PAGES_STREAM_PROFILE,
  EFFORTS_STREAM_PROFILE,
  EQUIPMENT_STREAM_PROFILE,
  TAGS_STREAM_PROFILE,
  SESSIONS_STREAM_PROFILE,
  PLAYGROUNDS_STREAM_PROFILE,
  createNotebookProfile,
  createResultDetailProfile,
  createSessionDateProfile,
  getStreamProfile,
  resolveStreamProfile,
  isStreamRoute,
  streamRouteTitle,
  registerNotebookTitle,
  clearResolvedNotebookTitles,
} from './streamProfile'

describe('streamProfile', () => {
  it('every stream default WQL parses with zero advisories — requested defaults are executable (WW-003)', () => {
    for (const profile of [
      JOURNAL_STREAM_PROFILE,
      NOTEBOOKS_STREAM_PROFILE,
      NOTES_STREAM_PROFILE,
      FEEDS_STREAM_PROFILE,
      PAGES_STREAM_PROFILE,
      EFFORTS_STREAM_PROFILE,
      EQUIPMENT_STREAM_PROFILE,
      TAGS_STREAM_PROFILE,
      SESSIONS_STREAM_PROFILE,
      PLAYGROUNDS_STREAM_PROFILE,
      createNotebookProfile('crossfit-girls'),
      createSessionDateProfile('2026-09-17'),
      createResultDetailProfile('res-42'),
    ]) {
      const parsed = parseQuery(profile.defaultWql)
      expect(parsed.error, profile.route).toBeUndefined()
      expect(parsed.advisories, profile.route).toBeUndefined()
    }
  })

  it('carries a display title per stream surface — deriveWorkout reads these', () => {
    expect(JOURNAL_STREAM_PROFILE.title).toBe('Journal')
    expect(NOTES_STREAM_PROFILE.title).toBe('Notes')
    expect(NOTEBOOKS_STREAM_PROFILE.title).toBe('Notebooks')
    expect(FEEDS_STREAM_PROFILE.title).toBe('Feeds')
    expect(PAGES_STREAM_PROFILE.title).toBe('Pages')
    expect(EFFORTS_STREAM_PROFILE.title).toBe('Efforts')
    expect(EQUIPMENT_STREAM_PROFILE.title).toBe('Equipment')
    expect(TAGS_STREAM_PROFILE.title).toBe('Tags')
    expect(SESSIONS_STREAM_PROFILE.title).toBe('Sessions')
    expect(PLAYGROUNDS_STREAM_PROFILE.title).toBe('Playgrounds')
  })

  it('the journal default targets user notes with calendar + cards/rows layouts', () => {
    const parsed = parseQuery(JOURNAL_STREAM_PROFILE.defaultWql)
    if (!isFindQuery(parsed)) throw new Error('journal default must be a find query')
    expect(parsed.target).toBe('note')
    expect(JOURNAL_STREAM_PROFILE.defaultWql).toBe(':note{owner:user}')
    expect(JOURNAL_STREAM_PROFILE.defaultLayout).toBe('agenda')
    expect(JOURNAL_STREAM_PROFILE.calendarCapable).toBe(true)
    expect(JOURNAL_STREAM_PROFILE.availableLayouts).toEqual(['agenda', 'planner', 'cards', 'rows'])
    expect(JOURNAL_STREAM_PROFILE.scopeOptions).toEqual(['journal', 'playground'])
  })

  it('pages, efforts, equipment, and tags defaults match canonical WQL', () => {
    expect(PAGES_STREAM_PROFILE.defaultWql).toBe(':page{owner:user}')
    expect(EFFORTS_STREAM_PROFILE.defaultWql).toBe(':effort{}')
    expect(EQUIPMENT_STREAM_PROFILE.defaultWql).toBe(':equipment{}')
    expect(TAGS_STREAM_PROFILE.defaultWql).toBe(':tag{}')
  })

  it('the tags surface binds the tag plane — one row per tag, no storage scope', () => {
    expect(TAGS_STREAM_PROFILE.route).toBe('/tags')
    expect(TAGS_STREAM_PROFILE.target).toBe('tag')
    expect(TAGS_STREAM_PROFILE.defaultWql).toBe(':tag{}')
    expect(TAGS_STREAM_PROFILE.scopeOptions).toEqual([])
    expect(isStreamRoute('/tags')).toBe(true)
    expect(getStreamProfile('/tags')).toBe(TAGS_STREAM_PROFILE)
    expect(streamRouteTitle('/tags')).toBe('Tags')
  })

  it('owns stream-surface membership — isStreamRoute is the single registry', () => {
    // every profile route is a stream surface
    expect(isStreamRoute('/journal')).toBe(true)
    expect(isStreamRoute('/notes')).toBe(true)
    expect(isStreamRoute('/notebooks')).toBe(true)
    expect(isStreamRoute('/feeds')).toBe(true)
    expect(isStreamRoute('/pages')).toBe(true)
    expect(isStreamRoute('/efforts')).toBe(true)
    expect(isStreamRoute('/sessions')).toBe(true)
    // /playgrounds is retired and redirects to /journal?q=:playground{} (ADR 0010)
    expect(isStreamRoute('/playgrounds')).toBe(false)
    // trailing slashes normalize
    expect(isStreamRoute('/journal/')).toBe(true)
    // dynamic stream routes
    expect(isStreamRoute('/results/res-42')).toBe(true)
    expect(isStreamRoute('/session/2026-09-17')).toBe(true)
    expect(isStreamRoute('/notebook/crossfit-girls')).toBe(true)
    expect(isStreamRoute('/notebook/crossfit-girls/fran')).toBe(false)
    // retired bare results paths are not streams — the router 404s them
    expect(isStreamRoute('/results')).toBe(false)
    // /sessions/:id is retired — only the bare list remains
    expect(isStreamRoute('/sessions/res-42')).toBe(false)
    // non-stream routes stay out
    expect(isStreamRoute('/settings/appearance')).toBe(false)
    expect(isStreamRoute('/playground/abc')).toBe(false)
    expect(isStreamRoute('/note/some-id')).toBe(false)
    expect(isStreamRoute('/dashboard')).toBe(false)
  })

  it('resolves stream profile by route using getStreamProfile and resolveStreamProfile', () => {
    expect(getStreamProfile('/journal')?.route).toBe('/journal')
    expect(getStreamProfile('/journal/')?.route).toBe('/journal')
    expect(getStreamProfile('/notebooks')?.route).toBe('/notebooks')
    expect(getStreamProfile('/notes')?.route).toBe('/notes')
    expect(getStreamProfile('/feeds')?.route).toBe('/feeds')
    expect(getStreamProfile('/pages')?.route).toBe('/pages')
    expect(getStreamProfile('/efforts')?.route).toBe('/efforts')
    expect(getStreamProfile('/sessions')?.route).toBe('/sessions')
    expect(getStreamProfile('/playgrounds')).toBeUndefined()

    // getStreamProfile returns undefined for unknown routes
    expect(getStreamProfile('/unknown')).toBeUndefined()

    // the generic fallback is the conservative journal surface
    expect(resolveStreamProfile('/unknown')).toBe(JOURNAL_STREAM_PROFILE)
  })
  it('dynamically resolves the notebook stream profile for /notebook/:slug', () => {
    const profile = getStreamProfile('/notebook/crossfit-girls')
    expect(profile).toBeDefined()
    expect(profile?.route).toBe('/notebook/crossfit-girls')
    expect(profile?.title).toBe('CrossFit Girls')
    expect(profile?.defaultWql).toBe(':note{notebook:crossfit-girls}')
    expect(profile?.notebookSlug).toBe('crossfit-girls')
    expect(profile?.defaultLayout).toBe('cards')
    expect(profile?.availableLayouts).toEqual(['cards', 'rows', 'feed', 'agenda', 'planner'])
    expect(profile?.level).toBe('note')
  })

  it('normalizes community- prefixed notebook slug in profile query and slug', () => {
    const profile = getStreamProfile('/notebook/community-crossfit-girls')
    expect(profile).toBeDefined()
    expect(profile?.title).toBe('CrossFit Girls')
    expect(profile?.defaultWql).toBe(':note{notebook:crossfit-girls}')
    expect(profile?.notebookSlug).toBe('crossfit-girls')
  })

  it('WW-101: preserves catalog acronyms and registered renamed titles in profile and breadcrumb title', () => {
    clearResolvedNotebookTitles()
    try {
      // Built-in feed catalog acronym survives without slug mangling ("HYROX", not "Hyrox")
      expect(createNotebookProfile('hyrox').title).toBe('HYROX')
      expect(streamRouteTitle('/notebook/hyrox')).toBe('HYROX')

      // Registered renamed / acronym user notebook titles override humanized slug
      registerNotebookTitle('hiit-conditioning', 'HIIT & Conditioning — Phase 2')
      expect(createNotebookProfile('hiit-conditioning').title).toBe('HIIT & Conditioning — Phase 2')
      expect(streamRouteTitle('/notebook/hiit-conditioning')).toBe('HIIT & Conditioning — Phase 2')

      // Unknown slug falls back to humanized display name
      expect(createNotebookProfile('unregistered-custom-plan').title).toBe('Unregistered Custom Plan')
      expect(streamRouteTitle('/notebook/unregistered-custom-plan')).toBe('Unregistered Custom Plan')
    } finally {
      clearResolvedNotebookTitles()
    }
  })

  it('WW-251: resolves /notebook/:slug/wiki and /notebook/:slug/calendar as notebook stream routes with canonical profile route', () => {
    clearResolvedNotebookTitles()
    try {
      registerNotebookTitle('week-4-heavy-day', 'Week 4 Heavy Day (Renamed)')

      expect(isStreamRoute('/notebook/week-4-heavy-day/wiki')).toBe(true)
      expect(isStreamRoute('/notebook/week-4-heavy-day/wiki/')).toBe(true)
      expect(isStreamRoute('/notebook/week-4-heavy-day/calendar')).toBe(true)
      expect(isStreamRoute('/notebook/week-4-heavy-day/my-workout')).toBe(false)

      const wikiProfile = getStreamProfile('/notebook/week-4-heavy-day/wiki')
      expect(wikiProfile).toBeDefined()
      expect(wikiProfile?.route).toBe('/notebook/week-4-heavy-day')
      expect(wikiProfile?.notebookSlug).toBe('week-4-heavy-day')
      expect(wikiProfile?.defaultWql).toBe(':note{notebook:week-4-heavy-day}')
      expect(wikiProfile?.defaultLayout).toBe('cards')
      expect(wikiProfile?.title).toBe('Week 4 Heavy Day (Renamed)')

      const calProfile = getStreamProfile('/notebook/week-4-heavy-day/calendar')
      expect(calProfile).toBeDefined()
      expect(calProfile?.route).toBe('/notebook/week-4-heavy-day')
      expect(calProfile?.notebookSlug).toBe('week-4-heavy-day')
      expect(calProfile?.defaultWql).toBe(':note{notebook:week-4-heavy-day}')
      expect(calProfile?.defaultLayout).toBe('agenda')
      expect(calProfile?.title).toBe('Week 4 Heavy Day (Renamed)')

      expect(streamRouteTitle('/notebook/week-4-heavy-day/wiki')).toBe('Week 4 Heavy Day (Renamed)')
      expect(streamRouteTitle('/notebook/week-4-heavy-day/calendar')).toBe('Week 4 Heavy Day (Renamed)')
    } finally {
      clearResolvedNotebookTitles()
    }
  })



  it('dynamically resolves the result detail stream profile for /results/:sessionId', () => {
    const detail = getStreamProfile('/results/res-42')
    expect(detail).toBeDefined()
    expect(detail?.route).toBe('/results/res-42')
    expect(detail?.defaultWql).toBe(':session{result:res-42, plane:segment}')
    expect(detail?.level).toBe('segment')
    expect(detail?.target).toBe('session')
    expect(detail?.defaultLayout).toBe('rows')

    // Trailing slash normalizes
    const trailing = getStreamProfile('/results/res-42/')
    expect(trailing?.route).toBe('/results/res-42')

    // resolveStreamProfile returns the dynamic profile
    expect(resolveStreamProfile('/results/res-99').defaultWql).toBe(':session{result:res-99, plane:segment}')
  })

  it('dynamically resolves a date-scoped sessions profile for /session/:date', () => {
    const byDate = getStreamProfile('/session/2026-09-17')
    expect(byDate).toBeDefined()
    expect(byDate?.route).toBe('/session/2026-09-17')
    expect(byDate?.defaultWql).toBe(':session{} from 2026-09-17 to 2026-09-17')
    expect(byDate?.level).toBe('result')
    expect(byDate?.target).toBe('session')
  })

  it('migrates legacy content parameters with default source', () => {
    const journalLegacy = JOURNAL_STREAM_PROFILE.legacy!
    expect(journalLegacy).toBeDefined()
    expect(journalLegacy.toQuery(new URLSearchParams('text=snatch'))).toBe(':journal{text:snatch} last 2w')
    expect(journalLegacy.toQuery(new URLSearchParams('text=snatch+clean&timePreset=4w'))).toBe(':journal{text:"snatch clean"} last 4w')
    expect(journalLegacy.toQuery(new URLSearchParams('timePreset=all'))).toBe(':journal')
  })

  it('migrates legacy tri-state parameters', () => {
    const feedsLegacy = FEEDS_STREAM_PROFILE.legacy!
    expect(feedsLegacy).toBeDefined()
    expect(feedsLegacy.toQuery(new URLSearchParams('note=on&session=hide&post=hide'))).toBe(':journal last 2w')
    expect(feedsLegacy.toQuery(new URLSearchParams('note=hide&session=on&post=hide'))).toBe(':notebooks last 2w')
    // `post` mapped to the feeds WQL scope — excised, so it no longer narrows.
    const postOnly = parseQuery(feedsLegacy.toQuery(new URLSearchParams('note=hide&session=hide&post=on')) ?? '')
    expect(isFindQuery(postOnly)).toBe(true)
    if (isFindQuery(postOnly)) {
      expect(postOnly.filters.filter((f) => f.key === 'source')).toHaveLength(0)
      expect(postOnly.window).toEqual({ kind: 'relative', size: 2, unit: 'w' })
    }
  })

  it('migrates legacy efforts parameters and salvages plain text query', () => {
    const effortsLegacy = EFFORTS_STREAM_PROFILE.legacy!
    expect(effortsLegacy).toBeDefined()
    expect(effortsLegacy.toQuery(new URLSearchParams('origin=bundled&discipline=strength'))).toBe(':effort{origin:bundled,discipline:strength}')
    expect(effortsLegacy.salvageQ?.('pull-up', new URLSearchParams())).toBe(':effort{text:pull-up}')
    expect(effortsLegacy.salvageQ?.('handstand push-up', new URLSearchParams('origin=user'))).toBe(':effort{text:"handstand push-up",origin:user}')
    expect(effortsLegacy.salvageQ?.(':effort', new URLSearchParams())).toBeNull()
  })
})

describe('NOTEBOOKS_STREAM_PROFILE default query (ticket 08)', () => {
  it('defaults to the notebook container plane with cards and rows layouts', () => {
    expect(NOTEBOOKS_STREAM_PROFILE.defaultWql).toBe(':notebook{}')
    expect(NOTEBOOKS_STREAM_PROFILE.target).toBe('notebook')
    expect(NOTEBOOKS_STREAM_PROFILE.defaultLayout).toBe('cards')
    expect(NOTEBOOKS_STREAM_PROFILE.availableLayouts).toEqual(['cards', 'rows'])
    const parsed = parseQuery(NOTEBOOKS_STREAM_PROFILE.defaultWql)
    expect(parsed.error).toBeUndefined()
    expect(parsed.advisories).toBeUndefined()
  })

  it('the default query runs against the notebook container plane when feedCatalogStore is wired', async () => {
    const { QueryService } = await import('@bitcobblers/wod-wiki-engine')
    const service = new QueryService({
      eventStore: { getEventsByTimeRange: async () => [], getEventsByResult: async () => [] },
      noteStore: { getAllNotes: async () => [], getNoteIdsForTag: async () => new Set() },
      blockStore: { getAllBlocks: async () => [] },
      feedCatalogStore: {
        getAllFeeds: async () => [],
        getAllNotebooks: async () => [
          {
            id: 'notebook/open-prep',
            slug: 'open-prep',
            label: 'Open Prep',
            feedId: 'local',
            feedLabel: 'Local',
            origin: 'user',
            subscribed: true,
            count: 3,
            chunkId: 'notebook.open-prep',
          },
        ],
      },
    } as never)
    const result = await service.runFind(parseQuery(NOTEBOOKS_STREAM_PROFILE.defaultWql) as never)
    expect(result.notes.map((n) => n.id)).toEqual(['notebook/open-prep'])
  })
})

describe('NOTES_STREAM_PROFILE default query (WW-003)', () => {
  it('defaults to :note{} with zero advisories and matches all notes including unfiled ones', async () => {
    const { QueryService } = await import('@bitcobblers/wod-wiki-engine')
    const parsed = parseQuery(NOTES_STREAM_PROFILE.defaultWql)
    expect(parsed.error).toBeUndefined()
    expect(parsed.advisories).toBeUndefined()

    const notes = [
      { id: '01950000-0000-7000-8000-000000000001', title: 'Morning', seedOrigin: 'user', sourceId: 'journal', createdAt: 1, rawContent: '', sourceRevision: 1, blocks: {} },
      { id: 'crossfit-girls/fran', title: 'Fran', seedOrigin: 'seed', sourceId: 'notebook:crossfit-girls/fran', createdAt: 2, rawContent: '', sourceRevision: 1, blocks: {} },
      { id: 'user-nb-1', title: 'Custom WOD', seedOrigin: 'user', notebookId: 'notebook/open-prep', createdAt: 3, rawContent: '', sourceRevision: 1, blocks: {} },
      { id: 'unfiled-1', title: 'Orphaned WOD', seedOrigin: 'user', notebookIds: [], createdAt: 3.5, rawContent: '', sourceRevision: 1, blocks: {} },
      { id: 'root-readme', title: 'Root', seedOrigin: 'seed', sourceId: 'notebook:_root', sourcePath: 'markdown/notebooks/README.md', createdAt: 4, rawContent: '', sourceRevision: 1, blocks: {} },
    ]
    const service = new QueryService({
      eventStore: { getEventsByTimeRange: async () => [], getEventsByResult: async () => [] },
      noteStore: { getAllNotes: async () => notes, getNoteIdsForTag: async () => new Set() },
      blockStore: { getAllBlocks: async () => [] },
    } as never)
    const result = await service.runFind(parsed as never)
    expect(result.parsed.advisories).toBeUndefined()
    expect(result.notes.map((n) => n.id).sort()).toEqual([
      '01950000-0000-7000-8000-000000000001',
      'crossfit-girls/fran',
      'root-readme',
      'unfiled-1',
      'user-nb-1',
    ])
  })
})
