import { describe, expect, it } from 'bun:test'
import { resolveSessionProvenance } from './sessionProvenance'
import { entrySourceNoteHref } from './entryActions'
import type { Entry } from './entryMapper'

describe('resolveSessionProvenance (WW-273)', () => {
  it('classifies a scheduled session with a valid note as planned and preserves the source-note backlink', () => {
    const prov = resolveSessionProvenance({
      noteId: 'note-fran',
      parentNoteTitle: 'KB Fran Benchmark',
      noteExists: true,
      scheduleItemId: 'sched-1',
    })
    expect(prov).toEqual({
      kind: 'planned',
      badgeLabel: 'Linked plan',
      sourceNoteId: 'note-fran',
      sourceNoteHref: '/note/note-fran',
      sourceNoteLabel: 'KB Fran Benchmark',
    })
  })

  it('classifies an unscheduled session with a valid noteId as From Note (not Ad-hoc Session)', () => {
    const prov = resolveSessionProvenance({
      noteId: 'note-fran',
      parentNoteTitle: 'KB Fran Benchmark',
      noteExists: true,
    })
    expect(prov.kind).toBe('note')
    expect(prov.badgeLabel).toBe('From Note')
    expect(prov.badgeLabel).not.toBe('Ad-hoc Session')
    expect(prov.sourceNoteId).toBe('note-fran')
    expect(prov.sourceNoteHref).toBe('/note/note-fran')
    expect(prov.sourceNoteLabel).toBe('KB Fran Benchmark')
  })

  it('falls back to "Open Source Note" when parentNoteTitle is absent or blank', () => {
    const prov = resolveSessionProvenance({
      noteId: 'note-123',
      parentNoteTitle: '   ',
    })
    expect(prov.kind).toBe('note')
    expect(prov.sourceNoteHref).toBe('/note/note-123')
    expect(prov.sourceNoteLabel).toBe('Open Source Note')
  })

  it('URL-encodes special characters in noteId via notePath', () => {
    const prov = resolveSessionProvenance({
      noteId: 'folder/note #1',
    })
    expect(prov.sourceNoteHref).toBe('/note/folder%2Fnote%20%231')
  })

  it('classifies a session with missing or blank noteId as ad-hoc with no backlink', () => {
    expect(resolveSessionProvenance({ noteId: null })).toEqual({
      kind: 'ad-hoc',
      badgeLabel: 'Ad-hoc Session',
      sourceNoteId: null,
      sourceNoteHref: null,
      sourceNoteLabel: null,
    })
    expect(resolveSessionProvenance({ noteId: '   ' })).toEqual({
      kind: 'ad-hoc',
      badgeLabel: 'Ad-hoc Session',
      sourceNoteId: null,
      sourceNoteHref: null,
      sourceNoteLabel: null,
    })
  })

  it('degrades to ad-hoc with no backlink when noteExists is explicitly false (deleted note)', () => {
    const prov = resolveSessionProvenance({
      noteId: 'deleted-note-id',
      noteExists: false,
    })
    expect(prov).toEqual({
      kind: 'ad-hoc',
      badgeLabel: 'Ad-hoc Session',
      sourceNoteId: null,
      sourceNoteHref: null,
      sourceNoteLabel: null,
    })
  })

  it('keeps planned classification when scheduleItemId is present even if parent note was deleted', () => {
    const prov = resolveSessionProvenance({
      noteId: 'deleted-note-id',
      noteExists: false,
      scheduleItemId: 'sched-9',
    })
    expect(prov.kind).toBe('planned')
    expect(prov.badgeLabel).toBe('Linked plan')
    expect(prov.sourceNoteHref).toBeNull()
  })
})

describe('entrySourceNoteHref (WW-273)', () => {
  const baseResult: Entry = {
    id: 'res-1',
    kind: 'result',
    sourceNotebook: 'results',
    sourceNote: 'res-1',
    title: 'Fran',
    date: '2026-10-24',
    execution: {
      resultId: 'res-1',
      noteId: 'note-fran',
      timestamp: 1700000000000,
      outputType: 'result',
    },
  }

  it('returns /note/<noteId> for result entries with execution.noteId', () => {
    expect(entrySourceNoteHref(baseResult)).toBe('/note/note-fran')
  })

  it('returns /note/<noteId> for segment entries with execution.noteId', () => {
    const segment: Entry = { ...baseResult, id: 'res-1:0', kind: 'segment' }
    expect(entrySourceNoteHref(segment)).toBe('/note/note-fran')
  })

  it('returns null for result entries without a non-empty noteId', () => {
    expect(entrySourceNoteHref({ ...baseResult, execution: { resultId: 'res-1', noteId: '', timestamp: 1, outputType: 'result' } })).toBeNull()
    expect(entrySourceNoteHref({ ...baseResult, execution: undefined })).toBeNull()
  })

  it('returns null for non-execution entries (note, effort)', () => {
    expect(entrySourceNoteHref({ ...baseResult, kind: 'note', execution: undefined })).toBeNull()
    expect(entrySourceNoteHref({ ...baseResult, kind: 'effort', execution: undefined })).toBeNull()
  })
})
