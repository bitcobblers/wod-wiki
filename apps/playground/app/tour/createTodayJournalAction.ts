/**
 * createTodayJournalAction.ts — single canonical action helper for creating
 * today's dated journal Note and resolving its `/note/:id` route.
 */

import { notePath } from '../lib/routes'
import { formatDateKey } from '../services/dateUtils'

export interface CreateTodayJournalDeps {
  readonly createNote: (input: {
    journalDate: string
    title: string
    rawContent: string
  }) => Promise<{ id: string }>
  readonly now?: () => Date
  readonly onCreated?: (noteId: string) => void
}

export interface CreateTodayJournalResult {
  readonly noteId: string
  readonly journalDate: string
  readonly to: string
}

export async function createTodayJournalEntry(
  deps: CreateTodayJournalDeps,
): Promise<CreateTodayJournalResult> {
  const journalDate = formatDateKey(deps.now ? deps.now() : new Date())
  const note = await deps.createNote({
    journalDate,
    title: journalDate,
    rawContent: '',
  })
  deps.onCreated?.(note.id)
  return {
    noteId: note.id,
    journalDate,
    to: notePath(note.id),
  }
}
