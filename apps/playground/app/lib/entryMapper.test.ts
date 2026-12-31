/**
 * toEntry mapper tests (#813 slice 7) — converts the engine's Note[] into
 * the Library's Entry[]. The mapper is the single place that touches
 * `sourceId` discrimination; the rest of the Library never inspects it.
 */
import { describe, it, expect } from 'bun:test'
import type { BlockIndexRow, Note } from '@/types/storage'
import type { IEffort, RowsRun } from '@bitcobblers/wod-wiki-wql'
import type { EventRecord } from '@bitcobblers/wod-wiki-core'
import {
  toEntry,
  blockToEntry,
  blockPreview,
  effortToEntry,
  mapRegistryEffortToEntry,
  rowsRunToEntry,
  unifiedEventToEntry,
  rowsQueryResultToEntries,
  type EntryKind,
} from './entryMapper'
import { entryOpenHref } from './entryActions'
import { groupEntriesByDimension } from './entryGrouping'
import { createNoteFromMarkdown } from '@/services/ExportImportService'

function makeNote(overrides: Partial<Note> & { slug?: string; pageId?: string } = {}): Note {
  return {
    id: 'n',
    title: 't',
    rawContent: '', sourceRevision: 1, blocks: {},
    createdAt: 0,
    type: 'note',
    ...overrides,
  } as Note
}

describe('toEntry — playground entries', () => {
  it('classifies an intake entry (sourceId playground, UUID id) as a playground Note', () => {
    const entry = toEntry(makeNote({
      id: 'uuid-1',
      sourceId: 'playground',
      type: 'playground',
      createdAt: 123,
    }))
    expect(entry.kind).toBe<EntryKind>('note')
    expect(entry.sourceNotebook).toBe('playground')
    // The /playground/:id route segment — the note id itself (V22: no slug).
    expect(entry.sourceNote).toBe('uuid-1')
    expect(entry.date).toBeNull()
    expect(entry.createdAt).toBe(123)
  })

  it('does not map sentinel targetDate: 0 to epoch 1970-01-01', () => {
    const entry = toEntry(makeNote({
      id: 'uuid-2',
      sourceId: 'playground',
      type: 'playground',
      targetDate: 0,
      createdAt: 0,
    } as any))
    expect(entry.date).toBeNull()
  })

  it('classifies a legacy composite-id playground page (type playground, no sourceId) as playground', () => {
    const entry = toEntry(makeNote({
      id: 'playground/2026-09-04-abc',
      type: 'playground',
      sourceId: undefined,
    }))
    expect(entry.sourceNotebook).toBe('playground')
    expect(entry.sourceNote).toBe('2026-09-04-abc')
  })

  it('classifies a legacy playground page by id prefix alone', () => {
    const entry = toEntry(makeNote({
      id: 'playground/legacy-page',
      type: 'note',
      sourceId: undefined,
    }))
    expect(entry.sourceNotebook).toBe('playground')
    expect(entry.sourceNote).toBe('legacy-page')
  })
})

describe('toEntry — tag preservation', () => {
  it('preserves tags from Note onto Entry', () => {
    const entry = toEntry(makeNote({
      id: 'note-with-tags',
      tags: ['pr', 'benchmark'],
    }))
    expect(entry.tags).toEqual(['pr', 'benchmark'])
  })
})

describe('toEntry — guide entries', () => {
  it('classifies a canvas-corpus note (guides: sourceId) as a guide Note carrying the route path', () => {
    const entry = toEntry(makeNote({
      id: 'guide/syntax/basics',
      sourceId: 'guides:guide/syntax/basics',
    }))
    expect(entry.kind).toBe<EntryKind>('note')
    expect(entry.sourceNotebook).toBe('guides')
    expect(entry.sourceNote).toBe('guide/syntax/basics')
    expect(entry.date).toBeNull()
  })

  it('derives the page slug — the /page route — from the declared sourceId route, never the note id', () => {
    const entry = toEntry(makeNote({
      id: 'guide/syntax/basics',
      sourceId: 'guides:page/guide-syntax/basics',
    }))
    expect(entry.sourceNote).toBe('page/guide-syntax/basics')
    expect(entry.pageSlug).toBe('guide-syntax/basics')

    // UUID-keyed guide notes route from sourceId too
    const uuidEntry = toEntry(makeNote({ id: 'uuid-guide', sourceId: 'guides:page/guide-clock' }))
    expect(uuidEntry.sourceNote).toBe('page/guide-clock')
    expect(uuidEntry.pageSlug).toBe('guide-clock')

    // Non-guide notes have no page render target
    expect(toEntry(makeNote({ id: 'uuid-1' })).pageSlug).toBeUndefined()
  })
})

describe('toEntry — journal post dates', () => {
  it('reads a journal post\'s row date as the day it belongs to', () => {
    // The create path stamps the local midnight of the chosen day; the row
    // date IS the journal day. A note written for Oct 22 must not be listed
    // on the day it was typed.
    const entry = toEntry(makeNote({
      id: 'journal-1',
      type: 'journal',
      date: new Date(2026, 9, 22).getTime(),
      createdAt: new Date(2026, 9, 31).getTime(),
    }))
    expect(entry.date).toBe('2026-10-22')
  })

  it('leaves a collection member on its creation day — its row date is the workout\'s own', () => {
    const entry = toEntry(makeNote({
      id: 'collection-1',
      type: 'note',
      date: new Date(2010, 2, 20).getTime(),
      createdAt: new Date(2026, 9, 9).getTime(),
    }))
    expect(entry.date).toBe('2026-10-09')
  })

  it('WW-135: imported dated journal notes stamp type=journal and group under their authored date, not Today', () => {
    const imported = createNoteFromMarkdown(
      '---\ntitle: QA Restore Note 2099\ndate: 2099-08-05\n---\n# QA Restore Note 2099\n\nRestored body\n',
      { nowMs: () => new Date(2026, 10, 25, 12, 0, 0).getTime(), now: () => new Date(2026, 10, 25, 12, 0, 0) },
    )
    expect(imported.type).toBe('journal')
    const entry = toEntry(makeNote({
      id: 'restored-2099',
      title: imported.title,
      type: imported.type,
      date: imported.targetDate,
      createdAt: new Date(2026, 10, 25, 12, 0, 0).getTime(),
    }))
    expect(entry.date).toBe('2099-08-05')
  })
})

describe('toEntry — kind discrimination', () => {
  it('classifies a journal note (no sourceId) as Note', () => {
    const entry = toEntry(makeNote())
    expect(entry.kind).toBe<EntryKind>('note')
  })

  it('classifies a notebook note as note (the notebook member kind)', () => {
    const entry = toEntry(makeNote({ id: 'crossfit-girls/fran', sourceId: 'notebook:crossfit-girls/fran' }))
    expect(entry.kind).toBe('note')
  })

  it('classifies a dated notebook post as note (the notebook member kind)', () => {
    const entry = toEntry(makeNote({ id: 'crossfit-programming/2026-01-12/monday', sourceId: 'notebook:crossfit-programming/2026-01-12/monday' }))
    expect(entry.kind).toBe('note')
  })
})

describe('toEntry — notebook date projection (by {month, year} grouping)', () => {
  // FeedImporter parses frontmatter `date: YYYY-MM-DD` to noon-UTC epoch ms.
  const NOON = Date.parse('2009-12-01T12:00:00Z')

  it('projects a seeded notebook Note.date onto the entry for date grouping', () => {
    const entry = toEntry(makeNote({ id: 'zombiefit/2009-12-01-beginner', sourceId: 'notebook:zombiefit/2009-12-01-beginner', date: NOON }))
    expect(entry.date).toBe('2009-12-01')
  })

  it('keeps a notebook entry undated when the note carries no date', () => {
    const entry = toEntry(makeNote({ id: 'zombiefit/README', sourceId: 'notebook:zombiefit' }))
    expect(entry.date).toBeNull()
  })

  it('groups dated notebook entries under their month', () => {
    const entry = toEntry(makeNote({ id: 'zombiefit/2009-12-01-beginner', sourceId: 'notebook:zombiefit/2009-12-01-beginner', date: NOON }))
    const groups = groupEntriesByDimension([entry], 'month')
    expect(groups.map(g => g.key)).toEqual(['2009-12'])
  })
})

describe('toEntry — seeded kinds stay out of journal (All-view inclusion)', () => {
  it('classifies a typed dashboard note (sourceId dashboards) as Dashboard, opening at /d/<slug>', () => {
    const entry = toEntry(makeNote({ id: 'uuid-dash', type: 'dashboard', sourceId: 'dashboards', sourcePath: 'markdown/dashboards/hero.md' }))
    expect(entry.kind).toBe<EntryKind>('dashboard')
    expect(entry.sourceNotebook).toBe('dashboards')
    expect(entryOpenHref(entry)).toBe('/dashboard/hero')
  })

  it('classifies a legacy sourceless dashboard seed by corpus path', () => {
    const entry = toEntry(makeNote({ id: 'uuid-legacy', sourcePath: 'markdown/dashboards/strength-trends.md' }))
    expect(entry.kind).toBe<EntryKind>('dashboard')
    expect(entryOpenHref(entry)).toBe('/dashboard/strength-trends')
  })

  it('classifies an effort note (sourceId efforts) as Effort, opening at /e/<slug>', () => {
    const entry = toEntry(makeNote({ id: 'uuid-effort', sourceId: 'efforts', sourcePath: 'markdown/efforts/strength/back-squat.md' }))
    expect(entry.kind).toBe<EntryKind>('effort')
    expect(entry.effort?.slug).toBe('back-squat')
    expect(entryOpenHref(entry)).toBe('/effort/back-squat')
  })

  it('classifies an equipment note as Equipment, opening in the canonical note editor', () => {
    const entry = toEntry(makeNote({ id: 'uuid-gear', sourceId: 'equipment' }))
    expect(entry.kind).toBe<EntryKind>('equipment')
    expect(entry.sourceNotebook).toBe('equipment')
    expect(entryOpenHref(entry)).toBe('/note/uuid-gear')
  })

  it('maps a synthetic tag-plane row to a Tag entry exposing its contributions', () => {
    // The tag plane's synthetic row — a Note carrying the tag's type (the
    // executor's row shape, wider than the storage Note).
    const tagRow: Note & { tagType?: string } = {
      ...makeNote({
        id: 'tag/domain/running',
        title: 'running',
        type: 'tag',
        rawContent: 'contributes metric discipline, function tis',
        createdAt: 42,
      }),
      tagType: 'domain',
    }
    const entry = toEntry(tagRow)
    expect(entry.kind).toBe<EntryKind>('tag')
    expect(entry.sourceNotebook).toBe('tags')
    expect(entry.sourceNote).toBe('running')
    expect(entry.subtitle).toBe('domain')
    // The row shows what the tag carries.
    expect(entry.detail).toBe('contributes metric discipline, function tis')
    expect(entryOpenHref(entry)).toBe('/t/domain/running')
  })

  it('a tag row without a type opens under the general type', () => {
    const entry = toEntry(makeNote({
      id: 'tag/general/heavy',
      title: 'heavy',
      type: 'tag',
      rawContent: '',
    }))
    expect(entryOpenHref(entry)).toBe('/t/general/heavy')
  })

  it('none of the seeded kinds masquerade as journal entries', () => {
    for (const note of [
      makeNote({ type: 'dashboard', sourceId: 'dashboards' }),
      makeNote({ sourceId: 'efforts', sourcePath: 'markdown/efforts/strength/back-squat.md' }),
      makeNote({ sourceId: 'equipment' }),
    ]) {
      const entry = toEntry(note)
      expect(entry.sourceNotebook).not.toBe('journal')
      expect(entry.kind).not.toBe<EntryKind>('note')
    }
  })
})

describe('toEntry — source fields', () => {
  it('sets sourceNotebook to "journal" for Note', () => {
    const entry = toEntry(makeNote({ id: 'journal-2026-07-15' }))
    expect(entry.sourceNotebook).toBe('journal')
    expect(entry.sourceNote).toBe('journal-2026-07-15')
  })

  it('sets sourceNotebook to the notebook slug for a notebook item', () => {
    const entry = toEntry(makeNote({ id: 'crossfit-girls/fran', sourceId: 'notebook:crossfit-girls/fran' }))
    expect(entry.sourceNotebook).toBe('crossfit-girls')
    expect(entry.sourceNote).toBe('fran')
  })

  it('keeps the dated identity on sourceNote for a dated notebook post', () => {
    const entry = toEntry(makeNote({ id: 'crossfit-programming/2026-01-12/monday', sourceId: 'notebook:crossfit-programming/2026-01-12/monday' }))
    expect(entry.sourceNotebook).toBe('crossfit-programming')
    expect(entry.sourceNote).toBe('2026-01-12/monday')
  })
})

describe('toEntry — date resolution', () => {
  it('returns null for undated notebook items (no journal date)', () => {
    const entry = toEntry(makeNote({ id: 'crossfit-girls/fran', sourceId: 'notebook:crossfit-girls/fran' }))
    expect(entry.date).toBeNull()
  })

  it('extracts YYYY-MM-DD from the dated item identity', () => {
    const entry = toEntry(makeNote({ id: 'crossfit-programming/2026-01-12/monday', sourceId: 'notebook:crossfit-programming/2026-01-12/monday' }))
    expect(entry.date).toBe('2026-01-12')
  })

  it('returns null for Note (the Library page resolves Note.date from Page.date, not the Note itself)', () => {
    // Per the spec: the Library page reads `Page.date` (V10) for Notes. The
    // mapper's contract is "no date means the page has to look it up" — it
    // does NOT pretend to know the journal-date of a note.
    const entry = toEntry(makeNote())
    expect(entry.date).toBeNull()
  })
})

describe('toEntry — notebook route derivation (sourceId/sourcePath, never UUID)', () => {
  const UUID = '0b9b7e57-0e1a-4b9e-9b1e-3f2a4d5c6b7e'

  it('derives slug/item from a notebook: sourceId on a UUID-keyed note', () => {
    const entry = toEntry(makeNote({ id: UUID, sourceId: 'notebook:crossfit-girls/fran' }))
    expect(entry.kind).toBe<EntryKind>('note')
    expect(entry.sourceNotebook).toBe('crossfit-girls')
    expect(entry.sourceNote).toBe('fran')
    expect(entry.id).toBe(UUID)
  })

  it('maps a notebook: UUID landing to the notebook landing', () => {
    const entry = toEntry(makeNote({ id: UUID, sourceId: 'notebook:crossfit-girls' }))
    expect(entry.sourceNotebook).toBe('crossfit-girls')
    expect(entry.sourceNote).toBe('')
    expect(entry.id).toBe(UUID)
  })

  it('derives the route from sourcePath for imported notes lacking sourceId', () => {
    const entry = toEntry(makeNote({
      id: UUID,
      sourceId: undefined,
      sourcePath: 'markdown/notebooks/girls/fran.md',
    }))
    expect(entry.kind).toBe<EntryKind>('note')
    expect(entry.sourceNotebook).toBe('girls')
    expect(entry.sourceNote).toBe('fran')
    expect(entry.subtitle).toBe('girls')
  })

  it('treats a README corpus path as the notebook landing, not a workout', () => {
    const entry = toEntry(makeNote({
      id: UUID,
      sourceId: undefined,
      sourcePath: 'markdown/notebooks/dan-john/README.md',
    }))
    expect(entry.sourceNotebook).toBe('dan-john')
    expect(entry.sourceNote).toBe('')
  })

  it('derives slug/date/item from a dated notebook: sourceId on a UUID-keyed note', () => {
    const entry = toEntry(makeNote({ id: UUID, sourceId: 'notebook:crossfit-programming/2026-01-12/monday' }))
    expect(entry.kind).toBe<EntryKind>('note')
    expect(entry.sourceNotebook).toBe('crossfit-programming')
    expect(entry.date).toBe('2026-01-12')
    expect(entry.sourceNote).toBe('2026-01-12/monday')
    expect(entry.id).toBe(UUID)
  })

  it('derives the dated route from sourcePath for imported notes lacking sourceId', () => {
    const entry = toEntry(makeNote({
      id: UUID,
      sourceId: undefined,
      sourcePath: 'markdown/notebooks/crossfit-programming/2026-01-12/monday.md',
    }))
    expect(entry.kind).toBe<EntryKind>('note')
    expect(entry.sourceNotebook).toBe('crossfit-programming')
    expect(entry.date).toBe('2026-01-12')
    expect(entry.sourceNote).toBe('2026-01-12/monday')
  })

  it('propagates the projected named slug to pageSlug, ignoring UUID pageIds', () => {
    const PAGE_UUID = '1d2e3f4a-5b6c-4d8e-9f0a-1b2c3d4e5f6b'
    const withSlug = toEntry(makeNote({ id: UUID, slug: 'my-page', pageId: PAGE_UUID }))
    expect(withSlug.pageSlug).toBe('my-page')
    expect(withSlug.pageId).toBe(PAGE_UUID)
    const slugLess = toEntry(makeNote({ id: UUID, pageId: PAGE_UUID }))
    expect(slugLess.pageSlug).toBeUndefined()
    expect(slugLess.pageId).toBe(PAGE_UUID)
  })
})

describe('toEntry — passthrough fields', () => {
  it('passes through title verbatim', () => {
    const entry = toEntry(makeNote({ title: 'Heavy day' }))
    expect(entry.title).toBe('Heavy day')
  })

  it('sets the notebook slug as subtitle for notebook members', () => {
    const entry = toEntry(makeNote({ id: 'crossfit-girls/fran', sourceId: 'notebook:crossfit-girls/fran' }))
    expect(entry.subtitle).toBe('crossfit-girls')
  })
})

// ── blockToEntry (#855) ──────────────────────────────────────────────────────


function makeBlock(overrides: Partial<BlockIndexRow> = {}): BlockIndexRow {
  return {
    id: 'static:note:seg:1',
    noteId: 'crossfit-programming/2026-01-12/wednesday-hero',
    blockId: 'sec-7',
    blockVersion: 1,
    sourceRevision: 1,
    from: 0,
    to: 16,
    position: 2,
    dataType: 'wod',
    rawContent: 'Murph\n\n1 mile run',
    noteTitle: 'Wednesday Hero',
    createdAt: Date.parse('2026-01-12T00:00:00Z'),
    isStatic: true,
    sourceId: 'notebook:crossfit-programming/2026-01-12/wednesday-hero',
    blockContentId: 'bc-murph',
    ...overrides,
  } as BlockIndexRow
}

describe('blockToEntry (#855)', () => {
  it('keeps the parent note identity and carries the block payload', () => {
    const entry = blockToEntry(makeBlock())
    expect(entry.id).toBe('crossfit-programming/2026-01-12/wednesday-hero')
    expect(entry.kind).toBe<EntryKind>('note')
    expect(entry.date).toBe('2026-01-12')
    expect(entry.title).toBe('Wednesday Hero')
    expect(entry.block).toEqual({
      blockId: 'sec-7',
      dataType: 'wod',
      preview: ['Murph', '1 mile run'],
    })
    expect(entry.blockContentId).toBe('bc-murph')
  })

  it('classifies notebook blocks as notebook-member notes', () => {
    const entry = blockToEntry(makeBlock({
      noteId: 'crossfit-girls/fran',
      sourceId: 'notebook:crossfit-girls/fran',
    }))
    expect(entry.kind).toBe<EntryKind>('note')
    expect(entry.date).toBeNull()
  })

  it('classifies journal blocks (no sourceId) as Note', () => {
    const entry = blockToEntry(makeBlock({ noteId: 'n-1', sourceId: undefined }))
    expect(entry.kind).toBe<EntryKind>('note')
  })

  it('routes imported blocks through sourcePath when sourceId is absent', () => {
    const entry = blockToEntry(makeBlock({
      noteId: '0b9b7e57-0e1a-4b9e-9b1e-3f2a4d5c6b7e',
      sourceId: undefined,
      sourcePath: 'markdown/notebooks/girls/fran.md',
    }))
    expect(entry.kind).toBe<EntryKind>('note')
    expect(entry.sourceNotebook).toBe('girls')
    expect(entry.sourceNote).toBe('fran')
  })
})

describe('blockPreview', () => {
  it('caps at 3 non-empty lines', () => {
    expect(blockPreview('a\n\nb\nc\nd\ne')).toEqual(['a', 'b', 'c'])
  })

  it('truncates long lines with an ellipsis', () => {
    const long = 'x'.repeat(200)
    const [line] = blockPreview(long)
    expect(line!.length).toBe(120)
    expect(line!.endsWith('…')).toBe(true)
  })

  it('returns [] for blank content', () => {
    expect(blockPreview('\n  \n')).toEqual([])
  })
})


describe('effortToEntry', () => {
  const effort: IEffort = {
    id: 'eff-1',
    slug: 'back-squat',
    label: 'Back Squat',
    aliases: ['BS', 'Back Squats'],
    baseAttributes: {
      discipline: 'strength',
      met: 6.0,
      intensityTier: 'high',
    },
    registrySource: 'bundled',
  }

  it('maps an IEffort into an Entry with kind "effort" and effort metadata', () => {
    const entry = effortToEntry(effort)
    expect(entry.kind).toBe('effort')
    expect(entry.id).toBe('back-squat')
    expect(entry.title).toBe('Back Squat')
    expect(entry.sourceNotebook).toBe('bundled')
    expect(entry.sourceNote).toBe('back-squat')
    expect(entry.date).toBeNull()
    expect(entry.subtitle).toBe('strength • MET 6.0 • high')
    expect(entry.detail).toBe('Aliases: BS, Back Squats')
    expect(entry.effort).toEqual({
      slug: 'back-squat',
      label: 'Back Squat',
      discipline: 'strength',
      met: 6.0,
      intensityTier: 'high',
      aliases: ['BS', 'Back Squats'],
      registrySource: 'bundled',
    })
  })

  it('WW-378: toEntry falls back to frontmatter discipline for user clone effort notes', () => {
    const cloneNote = makeNote({
      id: 'effort/back-squat-custom',
      title: 'Back Squat Custom',
      sourceId: 'efforts',
      sourcePath: 'effort/back-squat-custom',
      rawContent: '---\nslug: back-squat-custom\ndiscipline: strength\n---\n\n5-5-5',
    })
    const entry = toEntry(cloneNote)
    expect(entry.kind).toBe<EntryKind>('effort')
    expect(entry.effort?.discipline).toBe('strength')
    expect(groupEntriesByDimension([entry], 'discipline').map(g => g.label)).toEqual(['Strength'])
  })

  it('WW-378: mapRegistryEffortToEntry overlays registry discipline/met onto a cloned note entry', () => {
    const cloneNote = makeNote({
      id: 'effort/back-squat-custom',
      title: 'Back Squat Custom',
      sourceId: 'efforts',
      sourcePath: 'effort/back-squat-custom',
      rawContent: 'Back squat clone',
    })
    const registryEffort: IEffort = {
      id: 'effort/back-squat-custom',
      slug: 'back-squat-custom',
      label: 'Back Squat Custom',
      ownerNoteId: 'effort/back-squat-custom',
      aliases: [],
      baseAttributes: { discipline: 'strength', met: 6.0, intensityTier: 'high' },
      registrySource: 'bundled',
    }
    const entry = mapRegistryEffortToEntry(registryEffort, cloneNote)
    expect(entry.id).toBe('effort/back-squat-custom')
    expect(entry.sourcePath).toBe('effort/back-squat-custom')
    expect(entry.effort?.discipline).toBe('strength')
    expect(entry.effort?.met).toBe(6.0)
    expect(entry.effort?.intensityTier).toBe('high')
    expect(entry.subtitle).toBe('strength • MET 6.0 • high')

    const groups = groupEntriesByDimension([entry], 'discipline')
    expect(groups.map(g => g.label)).toEqual(['Strength'])
    expect(groups[0]!.id).toBe('group-discipline-strength')
  })

  it('WW-378: mapRegistryEffortToEntry keeps an existing note discipline when present', () => {
    const corpusNote = makeNote({
      id: 'note-back-squat',
      sourceId: 'efforts',
      sourcePath: 'markdown/efforts/strength/back-squat.md',
    })
    const registryEffort: IEffort = {
      id: 'eff-1',
      slug: 'back-squat',
      label: 'Back Squat',
      ownerNoteId: 'note-back-squat',
      aliases: [],
      baseAttributes: { discipline: 'gymnastics', met: 4 },
      registrySource: 'bundled',
    }
    expect(mapRegistryEffortToEntry(registryEffort, corpusNote).effort?.discipline).toBe('strength')
  })
})

describe('rowsRunToEntry — session level (Mode A)', () => {
  const timestamp = new Date('2026-08-15T10:00:00Z').getTime()
  const run: RowsRun = {
    resultId: 'res-123',
    noteId: 'crossfit-girls/fran',
    timestamp,
    events: [
      {
        id: 'res-123:0',
        resultId: 'res-123',
        noteId: 'crossfit-girls/fran',
        blockContentId: 'bc-fran',
        timestamp,
        outputType: 'segment',
        effortSlug: 'thruster',
        timeSpan: { started: timestamp, ended: timestamp + 120_000 },
        metrics: [
          { type: 'rep', value: 21 },
          { type: 'weight', value: 95, unit: 'lbs' },
        ],
      } as EventRecord,
      {
        id: 'res-123:1',
        resultId: 'res-123',
        noteId: 'crossfit-girls/fran',
        timestamp: timestamp + 120_000,
        grain: 'event',
        outputType: 'segment',
        effortSlug: 'pull-up',
        timeSpan: { started: timestamp + 120_000, ended: timestamp + 200_000 },
        metrics: [
          { type: 'rep', value: 21 },
          { type: 'tis', value: 12.5 },
        ],
      } as EventRecord,
    ],
  }

  it('maps a RowsRun to an Entry with kind "result" and execution metrics', () => {
    const entry = rowsRunToEntry(run)
    expect(entry.kind).toBe('result')
    expect(entry.id).toBe('res-123')
    expect(entry.sourceNotebook).toBe('results')
    expect(entry.sourceNote).toBe('res-123')
    expect(entry.date).toBe('2026-08-15')
    expect(entry.title).toBe('Fran')
    expect(entry.subtitle).toContain('03:20')
    expect(entry.subtitle).toContain('2 splits')
    expect(entry.detail).toContain('Thruster, Pull Up')
    expect(entry.blockContentId).toBe('bc-fran')
    expect(entry.execution).toMatchObject({
      resultId: 'res-123',
      noteId: 'crossfit-girls/fran',
      outputType: 'all',
      segmentCount: 2,
      reps: 42,
    })
  })
})

describe('unifiedEventToEntry — segment level (Mode B)', () => {
  const timestamp = new Date('2026-08-15T10:00:00Z').getTime()
  const event: EventRecord = {
    id: 'res-123:0',
    resultId: 'res-123',
    noteId: 'crossfit-girls/fran',
    timestamp,
    blockContentId: 'bc-thruster',
    outputType: 'segment',
    effortSlug: 'thruster',
    timeSpan: { started: timestamp, ended: timestamp + 105_000 },
    metrics: [
      { type: 'rep', value: 21 },
      { type: 'weight', value: 95, unit: 'lbs' },
    ],
  }

  it('maps a segment EventRecord to kind "segment"', () => {
    const entry = unifiedEventToEntry(event, { index: 0 })
    expect(entry.kind).toBe('segment')
    expect(entry.id).toBe('res-123:0')
    expect(entry.title).toBe('Thruster')
    expect(entry.date).toBe('2026-08-15')
    expect(entry.subtitle).toContain('01:45')
    expect(entry.subtitle).toContain('21 reps')
    expect(entry.subtitle).toContain('95 lbs')
    expect(entry.blockContentId).toBe('bc-thruster')
    expect(entry.execution).toMatchObject({
      resultId: 'res-123',
      noteId: 'crossfit-girls/fran',
      outputType: 'segment',
      effortSlug: 'thruster',
      reps: 21,
      loadLbs: 95,
    })
  })
})

describe('rowsQueryResultToEntries', () => {
  const timestamp = new Date('2026-08-15T10:00:00Z').getTime()
  const run: RowsRun = {
    resultId: 'res-1',
    noteId: 'crossfit-girls/fran',
    timestamp,
    events: [
      {
        id: 'res-1:0',
        resultId: 'res-1',
        noteId: 'crossfit-girls/fran',
        timestamp,
        grain: 'event',
        outputType: 'segment',
        effortSlug: 'thruster',
        metrics: [{ type: 'rep', value: 21 }],
      } as EventRecord,
    ],
  }

  it('dispatches find:session to session-level entries', () => {
    const qr: any = {
      parsed: { family: 'find', raw: 'find:session{result:res-1}', target: 'session', filters: [] },
      runs: [run],
    }
    const entries = rowsQueryResultToEntries(qr)
    expect(entries).toHaveLength(1)
    expect(entries[0]!.kind).toBe('result')
  })

  it('dispatches find:session with plane:segment to segment-level entries', () => {
    const qr: any = {
      parsed: {
        family: 'find',
        raw: 'find:session{result:res-1, plane:segment}',
        target: 'session',
        filters: [{ key: 'plane', negate: false, values: [{ value: 'segment', wildcard: false }] }],
      },
      runs: [run],
    }
    const entries = rowsQueryResultToEntries(qr)
    expect(entries).toHaveLength(1)
    expect(entries[0]!.kind).toBe('segment')
    expect(entries[0]!.id).toBe('res-1:0')
  })
})

describe('toEntry — notebook/{slug} identity and application-level editability', () => {
  it('populates canonical notebookId (notebook/{slug}) and editable (only user-created notes are editable)', () => {
    const journal = toEntry({
      id: '01950000-0000-7000-8000-000000000001',
      title: 'Today Log',
      rawContent: '# Log',
      sourceRevision: 1,
      blocks: {},
      createdAt: 1000,
      seedOrigin: 'user',
    })
    expect(journal.notebookId).toBe('notebook/journal')
    expect(journal.editable).toBe(true)

    const playground = toEntry({
      id: 'pg-1',
      title: 'Scratch',
      rawContent: '# Scratch',
      sourceRevision: 1,
      blocks: {},
      createdAt: 1000,
      sourceId: 'playground',
      type: 'playground',
    })
    expect(playground.notebookId).toBe('notebook/playground')
    expect(playground.editable).toBe(true)

    const guide = toEntry({
      id: 'g-1',
      title: 'Start Guide',
      rawContent: '# Start',
      sourceRevision: 1,
      blocks: {},
      createdAt: 1000,
      sourceId: 'guides:guide/start',
      seedOrigin: 'seed',
    })
    expect(guide.notebookId).toBe('notebook/guides')
    expect(guide.editable).toBe(false)

    const seedWorkout = toEntry({
      id: 'fran-1',
      title: 'Fran',
      rawContent: '# Fran',
      sourceRevision: 1,
      blocks: {},
      createdAt: 1000,
      sourceId: 'notebook:crossfit-girls/fran',
      sourcePath: 'markdown/notebooks/crossfit-girls/fran.md',
      seedOrigin: 'seed',
    })
    expect(seedWorkout.notebookId).toBe('notebook/crossfit-girls')
    expect(seedWorkout.editable).toBe(false)
  })

  it('carries the resolver notebook for every corpus family — stamped and path-only rows alike', () => {
    const CASES: Array<{ note: Partial<Note> & { id: string }; kind: EntryKind; notebookId: string }> = [
      {
        note: { id: 'effort-1', sourceId: 'efforts', sourcePath: 'markdown/efforts/bodyweight/air-squat.md', seedOrigin: 'seed' },
        kind: 'effort',
        notebookId: 'notebook/efforts',
      },
      {
        // Legacy sourceless row addressed by its corpus path only.
        note: { id: 'effort-2', sourcePath: 'markdown/efforts/running/5k.md', seedOrigin: 'seed' },
        kind: 'effort',
        notebookId: 'notebook/efforts',
      },
      {
        note: { id: 'equip-1', sourceId: 'equipment', sourcePath: 'markdown/equipment/air-bike.md', seedOrigin: 'seed' },
        kind: 'equipment',
        notebookId: 'notebook/equipment',
      },
      {
        note: { id: 'dash-1', type: 'dashboard', sourceId: 'dashboards', sourcePath: 'markdown/dashboards/benchmark-pr-board.md', seedOrigin: 'seed' },
        kind: 'dashboard',
        notebookId: 'notebook/dashboards',
      },
      {
        note: { id: 'dash-2', type: 'dashboard', seedOrigin: 'user' },
        kind: 'dashboard',
        notebookId: 'notebook/dashboards',
      },
      {
        note: { id: 'post-1', sourceId: 'notebook:community/2026-01-02/post', sourcePath: 'markdown/notebooks/community/2026-01-02/post.md', seedOrigin: 'seed' },
        kind: 'note',
        notebookId: 'notebook/community',
      },
      {
        note: { id: 'guide-1', sourceId: 'guides:guide/clock', sourcePath: 'markdown/canvas/guide/clock.md', seedOrigin: 'seed' },
        kind: 'note',
        notebookId: 'notebook/guides',
      },
    ]
    for (const c of CASES) {
      const entry = toEntry(makeNote(c.note))
      expect(entry.kind, c.note.id).toBe(c.kind)
      expect(entry.notebookId, c.note.id).toBe(c.notebookId)
    }
  })
})

describe('WW-008: sessionLoad (AU) vs genuine resistance Volume', () => {
  const timestamp = new Date('2026-08-15T10:00:00Z').getTime()

  it('never renders "Volume: N lbs" for bodyweight/timed sessions carrying sessionLoad in AU, and renders "Load: N AU"', () => {
    const bodyweightRun: RowsRun = {
      resultId: 'res-bw-1',
      noteId: 'cindy',
      timestamp,
      events: [
        {
          id: 'res-bw-1:0',
          resultId: 'res-bw-1',
          noteId: 'cindy',
          timestamp,
          outputType: 'segment',
          effortSlug: 'pull-up',
          timeSpan: { started: timestamp, ended: timestamp + 468_000 },
          metrics: [{ type: 'rep', value: 50 }],
        } as EventRecord,
        {
          id: 'res-bw-1:1',
          resultId: 'res-bw-1',
          noteId: 'cindy',
          timestamp: timestamp + 468_000,
          grain: 'event',
          outputType: 'analytics',
          metrics: [
            { type: 'label', value: 'Session Load', image: 'Session Load' },
            { type: 'load', value: 39, unit: 'AU', metadata: { canonicalKey: 'sessionLoad' } },
          ],
        } as EventRecord,
        {
          id: 'res-bw-1:summary:sessionLoad',
          resultId: 'res-bw-1',
          noteId: 'cindy',
          timestamp: timestamp + 468_000,
          grain: 'summary',
          outputType: 'analytics',
          metrics: [
            { type: 'sessionLoad', value: 39, unit: 'AU', metadata: { canonicalKey: 'sessionLoad' } },
          ],
        } as unknown as EventRecord,
      ],
    }

    const entry = rowsRunToEntry(bodyweightRun)
    expect(entry.subtitle).not.toContain('Volume:')
    expect(entry.subtitle).not.toContain('39 lbs')
    expect(entry.subtitle).toContain('Load: 39 AU')
    expect(entry.execution?.loadLbs).toBeUndefined()
    expect(entry.execution?.sessionLoadAu).toBe(39)
  })

  it('formats genuine mass volume in its native unit alongside Load: N AU without mixing units', () => {
    const kbRun: RowsRun = {
      resultId: 'res-kb-1',
      noteId: 'simple-sinister',
      timestamp,
      events: [
        {
          id: 'res-kb-1:0',
          resultId: 'res-kb-1',
          noteId: 'simple-sinister',
          timestamp,
          outputType: 'segment',
          effortSlug: 'kettlebell-swing',
          timeSpan: { started: timestamp, ended: timestamp + 300_000 },
          metrics: [
            { type: 'rep', value: 15 },
            { type: 'resistance', value: { amount: 24, unit: 'kg' }, unit: 'kg' },
          ],
        } as EventRecord,
        {
          id: 'res-kb-1:summary:totalVolume',
          resultId: 'res-kb-1',
          noteId: 'simple-sinister',
          timestamp: timestamp + 300_000,
          grain: 'summary',
          outputType: 'analytics',
          summaryCoverage: { scope: 'workout' },
          metrics: [
            { type: 'totalVolume', value: 360, unit: 'kg', metadata: { canonicalKey: 'totalVolume' } },
          ],
        } as unknown as EventRecord,
        {
          id: 'res-kb-1:summary:sessionLoad',
          resultId: 'res-kb-1',
          noteId: 'simple-sinister',
          timestamp: timestamp + 300_000,
          grain: 'summary',
          outputType: 'analytics',
          summaryCoverage: { scope: 'workout' },
          metrics: [
            { type: 'sessionLoad', value: 25, unit: 'AU', metadata: { canonicalKey: 'sessionLoad' } },
          ],
        } as unknown as EventRecord,
      ],
    }

    const entry = rowsRunToEntry(kbRun)
    expect(entry.subtitle).toContain('Volume: 360 kg')
    expect(entry.subtitle).toContain('Load: 25 AU')
    expect(entry.execution?.loadLbs).toBe(360)
    expect(entry.execution?.volumeUnit).toBe('kg')
    expect(entry.execution?.sessionLoadAu).toBe(25)

    const segEntry = unifiedEventToEntry(kbRun.events[0]!, { index: 0 })
    expect(segEntry.subtitle).toContain('15 reps @ 24 kg')
  })
})

describe('WW-009: structural segment titles vs real round numbers', () => {
  const timestamp = new Date('2026-08-15T10:00:00Z').getTime()

  it('labels structural open/session segments by role instead of array-index "Round N" and uses CurrentRoundMetric when present', () => {
    const amrapRun: RowsRun = {
      resultId: 'res-amrap',
      noteId: 'amrap-20',
      timestamp,
      events: [
        {
          id: 'res-amrap:0',
          resultId: 'res-amrap',
          noteId: 'amrap-20',
          timestamp,
          outputType: 'segment',
          sourceBlockKey: 'waiting-to-start',
          stackLevel: 1,
          timeSpan: { started: timestamp, ended: timestamp },
          metrics: [{ type: 'label', value: 'Ready to Start', image: 'Ready to Start' }],
        } as EventRecord,
        {
          id: 'res-amrap:1',
          resultId: 'res-amrap',
          noteId: 'amrap-20',
          timestamp,
          outputType: 'segment',
          sourceBlockKey: 'waiting-to-start',
          stackLevel: 1,
          timeSpan: { started: timestamp, ended: timestamp },
          metrics: [{ type: 'label', value: 'Ready to Start', image: 'Ready to Start' }],
        } as EventRecord,
        {
          id: 'res-amrap:2',
          resultId: 'res-amrap',
          noteId: 'amrap-20',
          timestamp,
          outputType: 'segment',
          effortSlug: 'amrap',
          sourceBlockKey: 'amrap-block',
          stackLevel: 1,
          timeSpan: { started: timestamp, ended: timestamp + 1_200_000 },
          metrics: [{ type: 'elapsed', value: 1_200_000 }],
        } as EventRecord,
        {
          id: 'res-amrap:3',
          resultId: 'res-amrap',
          noteId: 'amrap-20',
          timestamp: timestamp + 1_200_000,
          outputType: 'segment',
          sourceBlockKey: 'session-root',
          stackLevel: 0,
          timeSpan: { started: timestamp, ended: timestamp + 1_200_000 },
          metrics: [{ type: 'label', value: 'Session', image: 'Session' }],
        } as EventRecord,
      ],
    }

    const entries = rowsQueryResultToEntries({
      parsed: {
        family: 'find',
        raw: 'find:session{result:res-amrap, plane:segment}',
        target: 'session',
        filters: [{ key: 'plane', negate: false, values: [{ value: 'segment', wildcard: false }] }],
      },
      runs: [amrapRun],
    } as any)

    expect(entries.map((e) => e.title)).toEqual(['Start', 'Start', 'Amrap', 'Session'])
    for (const entry of entries) {
      expect(entry.title).not.toMatch(/^Round \d+$/)
    }

    const runSummary = rowsRunToEntry(amrapRun)
    // WW-198: childless AMRAP containers are excluded from split segments
    expect(runSummary.execution?.segmentCount).toBeUndefined()
  })

  it('uses CurrentRoundMetric value rather than filtered array index for unnamed round segments', () => {
    const roundEvent: EventRecord = {
      id: 'res-rounds:5',
      resultId: 'res-rounds',
      noteId: 'rounds-workout',
      timestamp,
      outputType: 'segment',
      sourceBlockKey: 'loop-1',
      stackLevel: 2,
      timeSpan: { started: timestamp, ended: timestamp + 45_000 },
      metrics: [
        { type: 'current-round', value: 2, image: 'Round 2 of 3' },
        { type: 'elapsed', value: 45_000 },
      ],
    } as EventRecord

    // Even when passed index: 4 (e.g. after structural segments), uses CurrentRound = 2
    const entry = unifiedEventToEntry(roundEvent, { index: 4 })
    expect(entry.title).toBe('Round 2')
  })

  it('WW-051: prefers authoritative run.durationMs and excludes structural waiting-to-start spans in card duration', () => {
    const t0 = new Date(2026, 10, 19, 10, 0, 0).getTime()
    const baseEvents: EventRecord[] = [
      {
        id: 'r1:gate',
        resultId: 'r1',
        noteId: 'n-ww051',
        timestamp: t0,
        outputType: 'segment',
        sourceBlockKey: 'waiting-to-start',
        stackLevel: 1,
        timeSpan: { started: t0 - 15_000, ended: t0 },
        metrics: [{ type: 'label', value: 'Ready to Start', image: 'Ready to Start' }],
      } as EventRecord,
      {
        id: 'r1:work',
        resultId: 'r1',
        noteId: 'n-ww051',
        timestamp: t0 + 25_000,
        outputType: 'segment',
        effortSlug: 'burpees',
        sourceBlockKey: 'work-1',
        stackLevel: 1,
        timeSpan: { started: t0, ended: t0 + 25_000 },
        metrics: [{ type: 'elapsed', value: 25_000 }],
      } as EventRecord,
    ]

    const authoritativeRun: RowsRun & { durationMs?: number } = {
      resultId: 'r1',
      noteId: 'n-ww051',
      timestamp: t0 + 25_000,
      durationMs: 25_000,
      events: baseEvents,
    }
    const authoritativeEntry = rowsRunToEntry(authoritativeRun)
    expect(authoritativeEntry.subtitle).toContain('00:25')
    expect(authoritativeEntry.subtitle).not.toContain('00:40')

    const fallbackRun: RowsRun = {
      resultId: 'r1',
      noteId: 'n-ww051',
      timestamp: t0 + 25_000,
      events: baseEvents,
    }
    const fallbackEntry = rowsRunToEntry(fallbackRun)
    expect(fallbackEntry.subtitle).toContain('00:25')
    expect(fallbackEntry.subtitle).not.toContain('00:40')
  })

  it('WW-126: derives exact 360 kg volume for 15x24 kg swings without 2x double-counting across analytics or segment load+volume metrics', () => {
    const t0 = new Date('2026-08-15T10:00:00Z').getTime()
    const runWithBothAnalytics: RowsRun = {
      resultId: 'res-ww126-1',
      noteId: 'kb-swings',
      timestamp: t0,
      events: [
        {
          id: 'res-ww126-1:0',
          resultId: 'res-ww126-1',
          noteId: 'kb-swings',
          timestamp: t0,
          grain: 'event',
          outputType: 'segment',
          effortSlug: 'kettlebell-swing',
          stackLevel: 1,
          timeSpan: { started: t0, ended: t0 + 30_000 },
          metrics: [
            { type: 'rep', value: 15 },
            { type: 'resistance', value: { amount: 24, unit: 'kg' }, unit: 'kg' },
            { type: 'volume', value: 360, unit: 'kg', metadata: { canonicalKey: 'totalVolume' } },
          ],
        } as unknown as EventRecord,
        {
          id: 'res-ww126-1:summary:totalVolume',
          resultId: 'res-ww126-1',
          noteId: 'kb-swings',
          timestamp: t0 + 30_000,
          grain: 'summary',
          outputType: 'analytics',
          summaryCoverage: { scope: 'workout' },
          metrics: [
            { type: 'totalVolume', value: 360, unit: 'kg', metadata: { canonicalKey: 'totalVolume' } },
          ],
        } as unknown as EventRecord,
        {
          id: 'res-ww126-1:summary:totalVolume:effort=kettlebell-swing',
          resultId: 'res-ww126-1',
          noteId: 'kb-swings',
          timestamp: t0 + 30_000,
          grain: 'summary',
          outputType: 'analytics',
          effortSlug: 'kettlebell-swing',
          summaryCoverage: { scope: 'effort', effortSlug: 'kettlebell-swing' },
          metrics: [
            {
              type: 'totalVolume',
              value: 360,
              unit: 'kg',
              metadata: { canonicalKey: 'totalVolume', effortSlug: 'kettlebell-swing' },
            },
          ],
        } as unknown as EventRecord,
      ],
    }

    const entry = rowsRunToEntry(runWithBothAnalytics)
    expect(entry.execution?.loadLbs).toBe(360)
    expect(entry.execution?.volumeUnit).toBe('kg')
    expect(entry.subtitle).toContain('Volume: 360 kg')
    expect(entry.subtitle).not.toContain('720')

    // Segment-only fallback (no analytics rows): prefers explicit volume over load+volume sum
    const segmentOnlyWithExplicitVol: RowsRun = {
      resultId: 'res-ww126-2',
      noteId: 'kb-swings',
      timestamp: t0,
      events: [runWithBothAnalytics.events[0]!],
    }
    const segExplicitEntry = rowsRunToEntry(segmentOnlyWithExplicitVol)
    expect(segExplicitEntry.execution?.loadLbs).toBe(360)
    expect(segExplicitEntry.execution?.volumeUnit).toBe('kg')

    // Segment-only fallback without explicit volume: computes reps * load = 15 * 24 = 360 kg
    const segmentOnlyLoadAndReps: RowsRun = {
      resultId: 'res-ww126-3',
      noteId: 'kb-swings',
      timestamp: t0,
      events: [
        {
          id: 'res-ww126-3:0',
          resultId: 'res-ww126-3',
          noteId: 'kb-swings',
          timestamp: t0,
          grain: 'event',
          outputType: 'segment',
          effortSlug: 'kettlebell-swing',
          stackLevel: 1,
          timeSpan: { started: t0, ended: t0 + 30_000 },
          metrics: [
            { type: 'rep', value: 15 },
            { type: 'resistance', value: { amount: 24, unit: 'kg' }, unit: 'kg' },
          ],
        } as unknown as EventRecord,
      ],
    }
    const segComputedEntry = rowsRunToEntry(segmentOnlyLoadAndReps)
    expect(segComputedEntry.execution?.loadLbs).toBe(360)
    expect(segComputedEntry.execution?.volumeUnit).toBe('kg')
  })

  it('WW-051: rowsRunToEntry segmentCount excludes structural and container segments to match splitCount (4 splits)', () => {
    const t0 = new Date('2026-11-23T10:00:00Z').getTime()
    const run: RowsRun = {
      resultId: 'res-ww051-count',
      noteId: 'ww051-note',
      timestamp: t0 + 30_000,
      durationMs: 18_000,
      events: [
        {
          id: 'res-ww051-count:0',
          resultId: 'res-ww051-count',
          noteId: 'ww051-note',
          timestamp: t0,
          grain: 'event',
          outputType: 'segment',
          sourceBlockKey: 'waiting-to-start',
          stackLevel: 1,
          timeSpan: { started: t0, ended: t0 + 12_000 },
          metrics: [{ type: 'label', value: 'Ready to Start' }],
        } as unknown as EventRecord,
        {
          id: 'res-ww051-count:1',
          resultId: 'res-ww051-count',
          noteId: 'ww051-note',
          timestamp: t0 + 12_000,
          grain: 'event',
          outputType: 'segment',
          effortSlug: 'burpees',
          sourceBlockKey: 'stmt-1',
          stackLevel: 2,
          timeSpan: { started: t0 + 12_000, ended: t0 + 16_000 },
          metrics: [{ type: 'effort', value: 'burpees' }, { type: 'rep', value: 5 }],
        } as unknown as EventRecord,
        {
          id: 'res-ww051-count:2',
          resultId: 'res-ww051-count',
          noteId: 'ww051-note',
          timestamp: t0 + 16_000,
          grain: 'event',
          outputType: 'segment',
          effortSlug: 'squats',
          sourceBlockKey: 'stmt-2',
          stackLevel: 2,
          timeSpan: { started: t0 + 16_000, ended: t0 + 21_000 },
          metrics: [{ type: 'effort', value: 'squats' }, { type: 'rep', value: 10 }],
        } as unknown as EventRecord,
        {
          id: 'res-ww051-count:3',
          resultId: 'res-ww051-count',
          noteId: 'ww051-note',
          timestamp: t0 + 21_000,
          grain: 'event',
          outputType: 'segment',
          effortSlug: 'burpees',
          sourceBlockKey: 'stmt-1',
          stackLevel: 2,
          timeSpan: { started: t0 + 21_000, ended: t0 + 25_000 },
          metrics: [{ type: 'effort', value: 'burpees' }, { type: 'rep', value: 5 }],
        } as unknown as EventRecord,
        {
          id: 'res-ww051-count:4',
          resultId: 'res-ww051-count',
          noteId: 'ww051-note',
          timestamp: t0 + 25_000,
          grain: 'event',
          outputType: 'segment',
          effortSlug: 'squats',
          sourceBlockKey: 'stmt-2',
          stackLevel: 2,
          timeSpan: { started: t0 + 25_000, ended: t0 + 30_000 },
          metrics: [{ type: 'effort', value: 'squats' }, { type: 'rep', value: 10 }],
        } as unknown as EventRecord,
        {
          id: 'res-ww051-count:5',
          resultId: 'res-ww051-count',
          noteId: 'ww051-note',
          timestamp: t0 + 12_000,
          grain: 'event',
          outputType: 'segment',
          sourceBlockKey: 'rounds-container',
          stackLevel: 1,
          timeSpan: { started: t0 + 12_000, ended: t0 + 30_000 },
          metrics: [{ type: 'rounds', value: 2 }],
        } as unknown as EventRecord,
        {
          id: 'res-ww051-count:6',
          resultId: 'res-ww051-count',
          noteId: 'ww051-note',
          timestamp: t0 + 12_000,
          grain: 'event',
          outputType: 'segment',
          sourceBlockKey: 'session-root',
          stackLevel: 0,
          timeSpan: { started: t0 + 12_000, ended: t0 + 30_000 },
          metrics: [],
        } as unknown as EventRecord,
      ],
    }

    const entry = rowsRunToEntry(run)
    expect(entry.execution?.segmentCount).toBe(4)
    expect(entry.subtitle).toContain('4 splits')
    expect(entry.subtitle).not.toContain('7 splits')
    expect(entry.subtitle).not.toContain('5 splits')
  })

  it('uses singular "1 split" and "1 rep" for single-split sessions', () => {
    const t0 = 1_735_689_600_000
    const run: RowsRun = {
      resultId: 'res-single-split',
      noteId: 'note-1',
      timestamp: t0 + 10_000,
      durationMs: 10_000,
      events: [
        {
          id: 'ev-1',
          resultId: 'res-single-split',
          noteId: 'note-1',
          timestamp: t0,
          grain: 'event',
          outputType: 'segment',
          effortSlug: 'burpees',
          sourceBlockKey: 'stmt-1',
          stackLevel: 1,
          timeSpan: { started: t0, ended: t0 + 10_000 },
          metrics: [
            { type: 'effort', value: 'burpees', image: 'Burpees', origin: 'parser' },
            { type: 'rep', value: 1, origin: 'parser' },
          ],
        } as unknown as EventRecord,
      ],
    }

    const entry = rowsRunToEntry(run)
    expect(entry.subtitle).toContain('1 split')
    expect(entry.subtitle).not.toContain('1 splits')
    expect(entry.subtitle).toContain('1 rep')
    expect(entry.subtitle).not.toContain('1 reps')
  })
})

describe('toEntry — WW-181 custom override effort & equipment slugs', () => {
  it('routes override effort notes through kind "effort" with bare canonical slug', () => {
    const entry = toEntry({
      id: 'override/custom/effort/turkish-get-up-qa',
      title: 'Turkish Get-Up QA',
      rawContent: '---\nslug: turkish-get-up-qa\n---\n# Turkish Get-Up QA',
      sourceRevision: 1,
      blocks: {},
      createdAt: 1_700_000_000_000,
      type: 'effort',
      notebookId: 'notebook/custom',
      notebookIds: ['notebook/custom'],
    })
    expect(entry.kind).toBe<EntryKind>('effort')
    expect(entry.sourceNote).toBe('turkish-get-up-qa')
    expect(entry.effort).toEqual({ slug: 'turkish-get-up-qa', label: 'Turkish Get-Up QA' })
  })

  it('routes override equipment notes through kind "equipment" with bare canonical slug', () => {
    const entry = toEntry({
      id: 'override/custom/equipment/sandbag-qa',
      title: 'Sandbag QA',
      rawContent: '---\nslug: sandbag-qa\n---\n# Sandbag QA',
      sourceRevision: 1,
      blocks: {},
      createdAt: 1_700_000_000_000,
      type: 'equipment',
      notebookId: 'notebook/custom',
      notebookIds: ['notebook/custom'],
    })
    expect(entry.kind).toBe<EntryKind>('equipment')
    expect(entry.sourceNote).toBe('sandbag-qa')
  })

  it('WW-203: resolves depth-1 bundled effort note (snatch.md) with UUID id to canonical slug "snatch"', () => {
    const entry = toEntry({
      id: 'bf69cbe9-9404-5aa7-974f-fac61a9dd598',
      title: 'Snatch',
      rawContent: '---\ntype: effort\nid: effort-bundled-snatch\nslug: snatch\nlabel: Snatch\n---\n',
      sourceRevision: 1,
      blocks: {},
      createdAt: 1_700_000_000_000,
      type: 'effort',
      sourceId: 'efforts',
      sourcePath: 'markdown/efforts/snatch.md',
    })
    expect(entry.kind).toBe<EntryKind>('effort')
    expect(entry.sourceNote).toBe('snatch')
    expect(entry.effort).toEqual({ slug: 'snatch', label: 'Snatch' })
  })
})

describe('rowsRunToEntry — WW-212 volume, reps, and ownership ledger', () => {
  const t0 = new Date('2026-12-01T10:00:00Z').getTime()

  it('renders Volume: 1,912.5 kg, 90 reps, and 6 splits for 21-15-9 Thrusters 42.5 kg + Pull-ups', () => {
    const events: EventRecord[] = []
    let cursor = t0
    for (const reps of [21, 15, 9]) {
      events.push({
        id: `ww212:t:${reps}`,
        resultId: 'res-ww212-1',
        noteId: 'note-fran',
        timestamp: cursor,
        grain: 'event',
        outputType: 'segment',
        effortSlug: 'thruster',
        timeSpan: { started: cursor, ended: cursor + 20_000 },
        metrics: [
          { type: 'effort', value: 'Thrusters', origin: 'parser' },
          { type: 'rep', value: reps, origin: 'compiler' },
          { type: 'resistance', value: { amount: 42.5, unit: 'kg' }, unit: 'kg', origin: 'parser' },
        ],
      } as unknown as EventRecord)
      cursor += 20_000
      events.push({
        id: `ww212:p:${reps}`,
        resultId: 'res-ww212-1',
        noteId: 'note-fran',
        timestamp: cursor,
        grain: 'event',
        outputType: 'segment',
        effortSlug: 'pull-up',
        timeSpan: { started: cursor, ended: cursor + 15_000 },
        metrics: [
          { type: 'effort', value: 'Pull-ups', origin: 'parser' },
          { type: 'rep', value: reps, origin: 'compiler' },
        ],
      } as unknown as EventRecord)
      cursor += 15_000
    }

    const entry = rowsRunToEntry({
      resultId: 'res-ww212-1',
      noteId: 'note-fran',
      timestamp: t0,
      durationMs: cursor - t0,
      events,
    })

    expect(entry.subtitle).toContain('Volume: 1,912.5 kg')
    expect(entry.subtitle).toContain('90 reps')
    expect(entry.subtitle).toContain('6 splits')
    expect(entry.execution?.loadLbs).toBeCloseTo(1912.5, 1)
    expect(entry.execution?.volumeUnit).toBe('kg')
    expect(entry.execution?.reps).toBe(90)
  })

  it('never renders raw per-rep load (42.5 kg) as Volume when a segment has 0 reps', () => {
    const entry = rowsRunToEntry({
      resultId: 'res-ww212-zero-reps',
      noteId: 'note-fran',
      timestamp: t0,
      events: [
        {
          id: 'ww212-zr:0',
          resultId: 'res-ww212-zero-reps',
          noteId: 'note-fran',
          timestamp: t0,
          grain: 'event',
          outputType: 'segment',
          effortSlug: 'thruster',
          timeSpan: { started: t0, ended: t0 + 10_000 },
          metrics: [
            { type: 'effort', value: 'Thrusters', origin: 'parser' },
            { type: 'resistance', value: { amount: 42.5, unit: 'kg' }, unit: 'kg', origin: 'parser' },
          ],
        } as unknown as EventRecord,
      ],
    })

    expect(entry.subtitle).not.toContain('Volume:')
    expect(entry.subtitle).not.toContain('42.5 kg')
    expect(entry.execution?.loadLbs).toBeUndefined()
  })

  it('uses ownership-visible metrics so user rep overrides are not double-counted with planned reps', () => {
    const entry = rowsRunToEntry({
      resultId: 'res-ww212-override',
      noteId: 'note-fran',
      timestamp: t0,
      events: [
        {
          id: 'ww212-ov:0',
          resultId: 'res-ww212-override',
          noteId: 'note-fran',
          timestamp: t0,
          grain: 'event',
          outputType: 'segment',
          effortSlug: 'thruster',
          timeSpan: { started: t0, ended: t0 + 20_000 },
          metrics: [
            { type: 'effort', value: 'Thrusters', origin: 'parser' },
            { type: 'rep', value: 21, origin: 'compiler' },
            { type: 'rep', value: 18, origin: 'user' },
            { type: 'resistance', value: { amount: 42.5, unit: 'kg' }, unit: 'kg', origin: 'parser' },
          ],
        } as unknown as EventRecord,
      ],
    })

    expect(entry.execution?.reps).toBe(18)
    expect(entry.execution?.loadLbs).toBeCloseTo(18 * 42.5, 1)
    expect(entry.subtitle).toContain('18 reps')
    expect(entry.subtitle).toContain('Volume: 765 kg')
  })

  it('WW-267: rowsRunToEntry matches computeRowsRunSummary for TIS (171.0), Load (165.8 AU), and Volume (1,939.1 kg) when workout + per-effort summary rows coexist', () => {
    const franRun: RowsRun = {
      resultId: 'res-fran-w16',
      noteId: 'sample-fran-w16',
      timestamp: t0,
      durationMs: 330_000,
      events: [
        {
          id: 'res-fran-w16:0',
          resultId: 'res-fran-w16',
          noteId: 'sample-fran-w16',
          timestamp: t0,
          grain: 'event',
          outputType: 'segment',
          effortSlug: 'thruster',
          timeSpan: { started: t0, ended: t0 + 180_000 },
          metrics: [
            { type: 'effort', value: 'Thrusters', origin: 'parser' },
            { type: 'rep', value: 45, origin: 'runtime' },
            { type: 'resistance', value: { amount: 43.09, unit: 'kg' }, unit: 'kg', origin: 'parser' },
          ],
        } as unknown as EventRecord,
        {
          id: 'res-fran-w16:1',
          resultId: 'res-fran-w16',
          noteId: 'sample-fran-w16',
          timestamp: t0 + 180_000,
          grain: 'event',
          outputType: 'segment',
          effortSlug: 'pull-up',
          timeSpan: { started: t0 + 180_000, ended: t0 + 330_000 },
          metrics: [
            { type: 'effort', value: 'Pull-ups', origin: 'parser' },
            { type: 'rep', value: 45, origin: 'runtime' },
          ],
        } as unknown as EventRecord,
        {
          id: 'res-fran-w16:summary:workout',
          resultId: 'res-fran-w16',
          noteId: 'sample-fran-w16',
          timestamp: t0 + 330_000,
          grain: 'summary',
          outputType: 'analytics',
          summaryCoverage: { scope: 'workout' },
          metrics: [
            { type: 'totalVolume', value: 1939.1, unit: 'kg', origin: 'analyzed', metadata: { canonicalKey: 'totalVolume' } },
            { type: 'tis', value: 171.0, origin: 'analyzed', metadata: { canonicalKey: 'tis' } },
            { type: 'sessionLoad', value: 165.8, unit: 'AU', origin: 'analyzed', metadata: { canonicalKey: 'sessionLoad' } },
          ],
        } as unknown as EventRecord,
        {
          id: 'res-fran-w16:summary:effort:thruster',
          resultId: 'res-fran-w16',
          noteId: 'sample-fran-w16',
          timestamp: t0 + 330_000,
          grain: 'summary',
          outputType: 'analytics',
          effortSlug: 'thruster',
          summaryCoverage: { scope: 'effort', effortSlug: 'thruster' },
          metrics: [
            { type: 'totalVolume', value: 1939.1, unit: 'kg', origin: 'analyzed', metadata: { canonicalKey: 'totalVolume', effortSlug: 'thruster' } },
            { type: 'tis', value: 99.0, origin: 'analyzed', metadata: { canonicalKey: 'tis', effortSlug: 'thruster' } },
            { type: 'sessionLoad', value: 97.7, unit: 'AU', origin: 'analyzed', metadata: { canonicalKey: 'sessionLoad', effortSlug: 'thruster' } },
          ],
        } as unknown as EventRecord,
        {
          id: 'res-fran-w16:summary:effort:pull-up',
          resultId: 'res-fran-w16',
          noteId: 'sample-fran-w16',
          timestamp: t0 + 330_000,
          grain: 'summary',
          outputType: 'analytics',
          effortSlug: 'pull-up',
          summaryCoverage: { scope: 'effort', effortSlug: 'pull-up' },
          metrics: [
            { type: 'tis', value: 72.0, origin: 'analyzed', metadata: { canonicalKey: 'tis', effortSlug: 'pull-up' } },
            { type: 'sessionLoad', value: 52.2, unit: 'AU', origin: 'analyzed', metadata: { canonicalKey: 'sessionLoad', effortSlug: 'pull-up' } },
          ],
        } as unknown as EventRecord,
      ],
    }

    const entry = rowsRunToEntry(franRun)
    expect(entry.execution?.tis).toBeCloseTo(171.0, 1)
    expect(entry.execution?.sessionLoadAu).toBeCloseTo(165.8, 1)
    expect(entry.execution?.loadLbs).toBeCloseTo(1939.1, 1)
    expect(entry.subtitle).toContain('TIS Score: 171.0')
    expect(entry.subtitle).toContain('Volume: 1,939.1 kg')
    expect(entry.subtitle).toContain('Load: 165.8 AU')
  })
})
