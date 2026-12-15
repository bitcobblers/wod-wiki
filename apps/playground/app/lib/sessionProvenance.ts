/**
 * Canonical session provenance resolver (WW-273).
 *
 * Single seam classifying a workout session into three provenance states:
 *   - `planned`: linked to a ScheduleItem (still preserves source-note backlink when available)
 *   - `note`:    launched from an originating Note (shows "From Note" + /note/<id> link)
 *   - `ad-hoc`:  no valid originating Note (missing/blank noteId or deleted note)
 */
import { notePath } from './routes'

export type SessionProvenanceKind = 'planned' | 'note' | 'ad-hoc'

export interface SessionProvenanceInput {
  noteId?: string | null
  parentNoteTitle?: string | null
  /** Explicit existence check when the caller resolved storage; undefined assumes present. */
  noteExists?: boolean
  scheduleItemId?: string | null
}

export interface SessionProvenance {
  kind: SessionProvenanceKind
  badgeLabel: 'Linked plan' | 'From Note' | 'Ad-hoc Session'
  sourceNoteId: string | null
  sourceNoteHref: string | null
  sourceNoteLabel: string | null
}

export function resolveSessionProvenance(input: SessionProvenanceInput): SessionProvenance {
  const trimmedNoteId = typeof input.noteId === 'string' ? input.noteId.trim() : ''
  const hasValidNote = trimmedNoteId.length > 0 && input.noteExists !== false
  const hasSchedule = typeof input.scheduleItemId === 'string' && input.scheduleItemId.trim().length > 0

  const sourceNoteId = hasValidNote ? trimmedNoteId : null
  const sourceNoteHref = sourceNoteId ? notePath(sourceNoteId) : null
  const trimmedTitle = typeof input.parentNoteTitle === 'string' ? input.parentNoteTitle.trim() : ''
  const sourceNoteLabel = sourceNoteId ? (trimmedTitle || 'Open Source Note') : null

  if (hasSchedule) {
    return {
      kind: 'planned',
      badgeLabel: 'Linked plan',
      sourceNoteId,
      sourceNoteHref,
      sourceNoteLabel,
    }
  }

  if (sourceNoteId) {
    return {
      kind: 'note',
      badgeLabel: 'From Note',
      sourceNoteId,
      sourceNoteHref,
      sourceNoteLabel,
    }
  }

  return {
    kind: 'ad-hoc',
    badgeLabel: 'Ad-hoc Session',
    sourceNoteId: null,
    sourceNoteHref: null,
    sourceNoteLabel: null,
  }
}
