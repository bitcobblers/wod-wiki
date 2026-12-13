import { describe, expect, it } from 'bun:test'
import { createTodayJournalEntry } from './createTodayJournalAction'

describe('createTodayJournalEntry', () => {
  it('creates today’s dated journal note once and returns the /note/:id target route', async () => {
    const calls: Array<{ journalDate: string; title: string; rawContent: string }> = []
    const createdIds: string[] = []

    const result = await createTodayJournalEntry({
      now: () => new Date(2026, 4, 7, 9, 30),
      createNote: async (input) => {
        calls.push(input)
        return { id: 'note-2026-05-07' }
      },
      onCreated: (noteId) => {
        createdIds.push(noteId)
      },
    })

    expect(calls).toEqual([
      {
        journalDate: '2026-05-07',
        title: '2026-05-07',
        rawContent: '',
      },
    ])
    expect(createdIds).toEqual(['note-2026-05-07'])
    expect(result).toEqual({
      noteId: 'note-2026-05-07',
      journalDate: '2026-05-07',
      to: '/note/note-2026-05-07',
    })
  })
})
