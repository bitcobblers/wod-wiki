import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from 'bun:test'
// React 19 only flushes updates inside act() when the test environment opts
// in; the historical full-suite run got this from a sibling file's global.
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { Notebook } from '@/types/notebook'
import type { HistoryRecord } from '@/types/history'
import type { CreateJournalNoteInput } from '../../../services/journalNotes'
import * as journalNotesModule from '../../../services/journalNotes'
import * as NotebookServiceModule from '@/services/NotebookService'
import * as createPlaygroundPageModule from '../../../services/createPlaygroundPage'
import * as storageServiceModule from '@/services/storage'
import * as scriptNotebooksModule from '@/repositories/script-notebooks'
import type { CommitReferenceNoteInput } from '@/repositories/referenceNotes'
import * as referenceNotesModule from '@/repositories/referenceNotes'
import { TEST_IDS } from '@/lib/testIds'
import { getTodayDateKey } from '../../../services/dateUtils'

import { CreateJournalNoteDialog, curatePickerWorkouts, curateTemplateOptions } from './CreateJournalNoteDialog'

// The wizard writes through four service seams. Real modules load; the
// methods under assertion are spied and restored per test.
const createNoteMock = mock(async (input: CreateJournalNoteInput): Promise<HistoryRecord> => ({
  id: 'note-123',
  title: input.title,
  rawContent: input.rawContent,
  tags: [],
  createdAt: Date.now(),
  updatedAt: Date.now(),
  schemaVersion: 1,
  journalDate: input.journalDate,
  slug: input.slug,
  type: input.type ?? 'journal',
  // Test fixture — only the fields the wizard reads back are populated.
} as unknown as HistoryRecord))

const moveNoteMock = mock(async (_noteId: string, _notebookId: string | null): Promise<void> => {})
const createNotebookMock = mock(async (name: string, description: string, icon: string): Promise<Notebook> => ({
  notebookId: `notebook/${name.toLowerCase().replace(/\s+/g, '-')}`,
  slug: name.toLowerCase().replace(/\s+/g, '-'),
  name,
  description,
  icon,
  createdAt: Date.now(),
  updatedAt: Date.now(),
  // Test fixture — Notebook landing-note projection is covered elsewhere.
} as unknown as Notebook))

const createPlaygroundMock = mock(async (): Promise<string> => 'pg-1')
const commitReferenceNoteMock = mock(async (_input: CommitReferenceNoteInput) => ({ id: 't/tag/heavy', sourceRevision: 1 }))

beforeEach(() => {
  cleanup()
  createNoteMock.mockClear()
  moveNoteMock.mockClear()
  createNotebookMock.mockClear()
  createPlaygroundMock.mockClear()
  commitReferenceNoteMock.mockClear()

  spyOn(journalNotesModule.journalNotes, 'create').mockImplementation(createNoteMock)
  spyOn(NotebookServiceModule.notebookService, 'getAll').mockImplementation(async () => [
    { notebookId: 'notebook/strength', slug: 'strength', name: 'Strength', icon: '🏋️', createdAt: 1, updatedAt: 1 },
    // Test fixture — full Notebook shape asserted in NotebookService tests.
  ] as unknown as Notebook[])
  spyOn(NotebookServiceModule.notebookService, 'moveNote').mockImplementation(moveNoteMock)
  spyOn(NotebookServiceModule.notebookService, 'create').mockImplementation(createNotebookMock)
  spyOn(createPlaygroundPageModule, 'createPlaygroundPage').mockImplementation(createPlaygroundMock)
  spyOn(referenceNotesModule, 'commitReferenceNote').mockImplementation(commitReferenceNoteMock)
})

afterEach(() => {
  cleanup()
  mock.restore()
})

describe('CreateJournalNoteDialog unified wizard', () => {
  it('tracks the preselected calendar date into the created note and target notebook', async () => {
    const onCreated = mock(() => {})
    render(
      <MemoryRouter>
        <CreateJournalNoteDialog
          open={true}
          onOpenChange={() => {}}
          defaultKind="journal"
          defaultDate="2026-11-15"
          defaultNotebookSlug="strength"
          onCreated={onCreated}
        />
      </MemoryRouter>,
    )

    const dateInput = screen.getByLabelText('Date') as HTMLInputElement
    expect(dateInput.value).toBe('2026-11-15')

    const titleInput = screen.getByLabelText(/Title/) as HTMLInputElement
    fireEvent.change(titleInput, { target: { value: 'Heavy Squat Day' } })

    const createBtn = screen.getByRole('button', { name: 'Create' })
    fireEvent.click(createBtn)

    await waitFor(() => {
      expect(createNoteMock).toHaveBeenCalledTimes(1)
    })
    expect(createNoteMock.mock.calls[0]?.[0]).toMatchObject({
      journalDate: '2026-11-15',
      title: 'Heavy Squat Day',
      type: 'note',
      notebookIds: ['notebook/strength'],
    })
    expect(onCreated).toHaveBeenCalledTimes(1)
  })

  it('auto-suggests a Page slug from the title and allows editing it when publishing as a Page route', async () => {
    render(
      <MemoryRouter>
        <CreateJournalNoteDialog
          open={true}
          onOpenChange={() => {}}
          defaultKind="journal"
          defaultDate="2026-11-01"
        />
      </MemoryRouter>,
    )

    const titleInput = screen.getByLabelText(/Title/) as HTMLInputElement
    fireEvent.change(titleInput, { target: { value: 'Winter Strength Block' } })

    const pageToggle = screen.getByTestId('journal-create-page-toggle') as HTMLInputElement
    expect(pageToggle.checked).toBe(false)
    fireEvent.click(pageToggle)
    expect(pageToggle.checked).toBe(true)

    const slugInput = screen.getByTestId('journal-create-page-slug') as HTMLInputElement
    expect(slugInput.value).toBe('winter-strength-block')

    fireEvent.change(slugInput, { target: { value: 'custom-winter-block' } })
    expect(slugInput.value).toBe('custom-winter-block')

    fireEvent.click(screen.getByRole('button', { name: 'Create' }))

    await waitFor(() => {
      expect(createNoteMock).toHaveBeenCalledTimes(1)
    })
    expect(createNoteMock.mock.calls[0]?.[0]).toMatchObject({
      title: 'Winter Strength Block',
      slug: 'custom-winter-block',
      type: 'note',
    })
  })
  it('switches resource kinds inside the wizard and creates a notebook', async () => {
    render(
      <MemoryRouter>
        <CreateJournalNoteDialog open={true} onOpenChange={() => {}} defaultKind="journal" />
      </MemoryRouter>,
    )

    fireEvent.click(screen.getByTestId('new-entry-notebook'))

    const createBtn = screen.getByRole('button', { name: 'Create' }) as HTMLButtonElement
    expect(createBtn.disabled).toBe(true)

    const nameInput = screen.getByPlaceholderText('e.g., Morning Routines')
    fireEvent.change(nameInput, { target: { value: ' Oly Cycle ' } })
    expect(createBtn.disabled).toBe(false)

    fireEvent.click(createBtn)

    await waitFor(() => {
      expect(createNotebookMock).toHaveBeenCalledWith('Oly Cycle', '', '📓')
    })
  })

  it('orders creation options, omits dashboard, and creates a tag', async () => {
    render(
      <MemoryRouter>
        <CreateJournalNoteDialog open={true} onOpenChange={() => {}} defaultKind="journal" />
      </MemoryRouter>,
    )

    const options = screen.getByRole('group', { name: 'Resource type' })
    expect(Array.from(options.querySelectorAll('button')).map(button => button.getAttribute('data-testid'))).toEqual([
      'new-entry-note',
      'new-entry-playground',
      'new-entry-notebook',
      'new-entry-effort',
      'new-entry-equipment',
      'new-entry-tag',
    ])

    fireEvent.click(screen.getByTestId('new-entry-tag'))
    const createBtn = screen.getByRole('button', { name: 'Create' }) as HTMLButtonElement
    expect(createBtn.disabled).toBe(true)
    fireEvent.change(screen.getByPlaceholderText('e.g., heavy'), { target: { value: 'Heavy Breathing' } })
    fireEvent.click(createBtn)

    await waitFor(() => {
      expect(commitReferenceNoteMock).toHaveBeenCalledTimes(1)
    })
    expect(commitReferenceNoteMock.mock.calls[0]?.[0]).toMatchObject({
      kind: 'tag',
      slug: 'heavy-breathing',
      title: 'heavy-breathing',
      expectedSourceRevision: 0,
    })
  })

  it('WW-020: includes optional note body typed in Create a note dialog (blank and template modes)', async () => {
    spyOn(scriptNotebooksModule, 'getScriptNotebooks').mockImplementation(async () => [])
    spyOn(storageServiceModule.storageService, 'getAllNotes').mockImplementation(async () => [
      {
        id: 'tpl-fran-1',
        title: 'Fran Template',
        rawContent: '# Fran\n\n```wod\n21-15-9\n  Thrusters\n  Pullups\n```',
        notebookId: 'notebook/strength',
        tags: ['template'],
        createdAt: 1,
        updatedAt: 1,
        sourceRevision: 1,
        blocks: {},
      } as never,
    ])

    const { unmount } = render(
      <MemoryRouter>
        <CreateJournalNoteDialog
          open={true}
          onOpenChange={() => {}}
          defaultKind="journal"
          defaultDate="2099-08-04"
        />
      </MemoryRouter>,
    )

    const titleInput = screen.getByTestId(TEST_IDS.ENTRY_CREATE_TITLE_INPUT) as HTMLInputElement
    const bodyInput = screen.getByTestId(TEST_IDS.ENTRY_CREATE_BODY_INPUT) as HTMLTextAreaElement
    expect(screen.getByLabelText(/Content/i).getAttribute('data-testid')).toBe(TEST_IDS.ENTRY_CREATE_BODY_INPUT)

    fireEvent.change(titleInput, { target: { value: 'WW020 Dialog Body Test' } })
    fireEvent.change(bodyInput, { target: { value: 'For Time:\n10 Burpees\n10 Air Squats' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create' }))

    await waitFor(() => {
      expect(createNoteMock).toHaveBeenCalledTimes(1)
    })
    const blankPayload = createNoteMock.mock.calls[0]?.[0]
    expect(blankPayload?.title).toBe('WW020 Dialog Body Test')
    expect(blankPayload?.rawContent).toBe('```time\nFor Time:\n10 Burpees\n10 Air Squats\n```')
    unmount()

    // Re-open with a notebook template selected and verify typed body is preserved alongside template text
    render(
      <MemoryRouter>
        <CreateJournalNoteDialog
          open={true}
          onOpenChange={() => {}}
          defaultKind="journal"
          defaultDate="2099-08-04"
        />
      </MemoryRouter>,
    )

    const templateInput = screen.getByTestId('journal-create-template')
    fireEvent.focus(templateInput)
    fireEvent.change(templateInput, { target: { value: 'Fran Template' } })
    const templateOption = await screen.findByText('Fran Template')
    fireEvent.click(templateOption)

    fireEvent.change(screen.getByTestId(TEST_IDS.ENTRY_CREATE_BODY_INPUT), {
      target: { value: 'Scaled to 65lb' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Create' }))

    await waitFor(() => {
      expect(createNoteMock).toHaveBeenCalledTimes(2)
    })
    const templatePayload = createNoteMock.mock.calls[1]?.[0]
    expect(templatePayload?.rawContent).toContain('21-15-9')
    expect(templatePayload?.rawContent).toContain('Scaled to 65lb')
  })

  it('splits Write a Note vs Pick / Log a Workout and tucks Advanced options behind disclosure', async () => {
    render(
      <MemoryRouter>
        <CreateJournalNoteDialog open onOpenChange={() => {}} defaultKind="journal" />
      </MemoryRouter>,
    )

    const advancedBtn = screen.getByRole('button', { name: /Advanced options/i })
    expect(advancedBtn.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(advancedBtn)
    expect(advancedBtn.getAttribute('aria-expanded')).toBe('true')

    const pickTab = screen.getByRole('tab', { name: /Pick \/ Log a Workout/i })
    fireEvent.click(pickTab)
    await waitFor(() => {
      expect(screen.getByLabelText('Search workouts')).toBeDefined()
    })
  })

  it('WW-109: curates template and Pick workouts by excluding results, requiring fences, capping unsearched groups, and preserving search', () => {
    const templates = curateTemplateOptions(
      [
        { key: '', label: 'Blank note', group: 'Default' },
        { key: 'src:athletics-results::a', label: '2026 Result', group: 'Results', groupKey: 'athletics-results', categories: ['results'] },
        ...Array.from({ length: 6 }, (_, i) => ({
          key: `src:girls::g-${i}`,
          label: `Girl ${i}`,
          group: 'CrossFit Girls',
          groupKey: 'girls',
          categories: ['benchmarks'],
        })),
        { key: 'src:kb::kb-1', label: 'KB Ladder', group: 'Kettlebell', groupKey: 'kb', categories: ['kettlebell'] },
      ],
      '',
    )
    expect(templates.visibleTemplateOptions.some((o) => o.groupKey === 'athletics-results')).toBe(false)
    expect(templates.visibleTemplateOptions.filter((o) => o.groupKey === 'girls')).toHaveLength(3)
    expect(templates.visibleTemplateOptions.some((o) => o.key === 'src:kb::kb-1')).toBe(true)

    const searched = curateTemplateOptions(
      [
        { key: '', label: 'Blank note', group: 'Default' },
        { key: 'src:athletics-results::a', label: '2026 Result', group: 'Results', groupKey: 'athletics-results', categories: ['results'] },
        ...Array.from({ length: 6 }, (_, i) => ({
          key: `src:girls::g-${i}`,
          label: `Girl ${i}`,
          group: 'CrossFit Girls',
          groupKey: 'girls',
          categories: ['benchmarks'],
        })),
      ],
      'Girl',
    )
    expect(searched.visibleTemplateOptions).toHaveLength(6)

    const curatedPick = curatePickerWorkouts(
      [
        { id: 'prose-only', isMine: false, notebookSlug: 'guides', rawContent: '# Guide without fence', searchText: 'guide' },
        { id: 'res-1', isMine: false, notebookSlug: 'results', categories: ['results'], rawContent: '```time\n10 Burpees\n```', searchText: 'result' },
        ...Array.from({ length: 6 }, (_, i) => ({
          id: `hero-${i}`,
          isMine: false,
          notebookSlug: 'heroes',
          rawContent: '```wod\n10 Pullups\n```',
          searchText: `hero ${i}`,
        })),
        { id: 'mine-1', isMine: true, notebookSlug: 'journal', rawContent: '```time\n5k Run\n```', searchText: 'mine 5k' },
      ],
      '',
    )
    expect(curatedPick.some((i) => i.id === 'prose-only')).toBe(false)
    expect(curatedPick.some((i) => i.id === 'res-1')).toBe(false)
    expect(curatedPick.filter((i) => i.notebookSlug === 'heroes')).toHaveLength(4)
    expect(curatedPick.some((i) => i.id === 'mine-1')).toBe(true)
  })

  it('WW-108: prioritizes user/template notes, excludes dated race-result logs from default shortlist, and keeps them searchable when filtering', () => {
    const options = [
      { key: '', label: 'Blank note', group: 'Default' },
      { key: 'src:athletics-results::2025/boston.md', label: 'Boston Marathon — 2025-04-21', group: 'Athletics Results', groupKey: 'athletics-results', categories: ['results'], date: '2025-04-21' },
      { key: 'src:race-logs::2025/10k.md', label: 'Spring 10K Race — 2025-05-10', group: 'Race Logs', groupKey: 'race-logs', date: '2025-05-10' },
      { key: 'nb:user-1', label: 'My Pull Day', group: 'Your Notebook Notes', groupKey: 'user', isTemplateTagged: true },
      { key: 'src:girls::fran.md', label: 'Fran', group: 'CrossFit Girls', groupKey: 'girls', categories: ['benchmarks'] },
      { key: 'src:girls::grace.md', label: 'Grace', group: 'CrossFit Girls', groupKey: 'girls', categories: ['benchmarks'] },
    ]

    // Default unsearched shortlist: Blank first, then user/template notes, then curated workouts;
    // dated historical race-result log notes are excluded.
    const defaultShortlist = curateTemplateOptions(options, '')
    expect(defaultShortlist.visibleTemplateOptions.map((o) => o.key)).toEqual([
      '',
      'nb:user-1',
      'src:girls::fran.md',
      'src:girls::grace.md',
    ])
    expect(defaultShortlist.visibleTemplateOptions.some((o) => o.key.includes('boston'))).toBe(false)
    expect(defaultShortlist.visibleTemplateOptions.some((o) => o.key.includes('10k'))).toBe(false)

    // Typing a filter surfaces historical race-result logs cleanly.
    const searchedMarathon = curateTemplateOptions(options, 'Boston Marathon')
    expect(searchedMarathon.visibleTemplateOptions.map((o) => o.key)).toEqual([
      'src:athletics-results::2025/boston.md',
    ])

    const searchedDated = curateTemplateOptions(options, 'Spring 10K')
    expect(searchedDated.visibleTemplateOptions.map((o) => o.key)).toEqual([
      'src:race-logs::2025/10k.md',
    ])
  })

  it('WW-173: defaults new journal notes to notebook/journal so they appear in /journal and /plan, while still allowing explicit Unfiled selection', async () => {
    const { unmount } = render(
      <MemoryRouter>
        <CreateJournalNoteDialog
          open={true}
          onOpenChange={() => {}}
          defaultKind="journal"
          defaultDate="2099-08-01"
        />
      </MemoryRouter>,
    )

    const targetSelect = screen.getByTestId('journal-create-target-notebook') as HTMLSelectElement
    expect(targetSelect.value).toBe('notebook/journal')

    fireEvent.change(screen.getByTestId(TEST_IDS.ENTRY_CREATE_TITLE_INPUT), {
      target: { value: 'Morning Session' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Create' }))

    await waitFor(() => {
      expect(createNoteMock).toHaveBeenCalledTimes(1)
    })
    expect(createNoteMock.mock.calls[0]?.[0]).toMatchObject({
      journalDate: '2099-08-01',
      title: 'Morning Session',
      type: 'journal',
      notebookIds: ['notebook/journal'],
    })
    unmount()

    // Explicitly switching Place in to Unfiled (no notebook) creates notebookIds: []
    render(
      <MemoryRouter>
        <CreateJournalNoteDialog
          open={true}
          onOpenChange={() => {}}
          defaultKind="journal"
          defaultDate="2099-08-01"
        />
      </MemoryRouter>,
    )
    fireEvent.change(screen.getByTestId('journal-create-target-notebook'), { target: { value: '' } })
    fireEvent.change(screen.getByTestId(TEST_IDS.ENTRY_CREATE_TITLE_INPUT), {
      target: { value: 'Unfiled Scratch Note' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Create' }))

    await waitFor(() => {
      expect(createNoteMock).toHaveBeenCalledTimes(2)
    })
    expect(createNoteMock.mock.calls[1]?.[0]).toMatchObject({
      journalDate: '2099-08-01',
      title: 'Unfiled Scratch Note',
      type: 'journal',
      notebookIds: [],
    })
  })

  it('WW-239: preserves multiline fenced content across prop updates while open and DOM-only textarea values', async () => {
    const fencedBody = [
      '## AMRAP 20 Clock Test',
      '',
      '```time',
      '20:00 AMRAP',
      '10 Burpees',
      '15 Kettlebell Swings (24kg)',
      '200m Run',
      '```',
      '',
      '```wod',
      '5 Rounds of:',
      '10 Thrusters (42.5kg)',
      '15 Pull-ups',
      '```',
    ].join('\n')

    const { rerender, unmount } = render(
      <MemoryRouter>
        <CreateJournalNoteDialog
          open={true}
          onOpenChange={() => {}}
          defaultKind="journal"
          defaultDate="2099-08-03"
        />
      </MemoryRouter>,
    )

    const titleInput = screen.getByTestId(TEST_IDS.ENTRY_CREATE_TITLE_INPUT) as HTMLInputElement
    const bodyInput = screen.getByTestId(TEST_IDS.ENTRY_CREATE_BODY_INPUT) as HTMLTextAreaElement

    // Simulate a parent prop update while open — must not wipe typed title/body.
    fireEvent.change(titleInput, { target: { value: 'AMRAP 20 Clock Test' } })
    fireEvent.change(bodyInput, { target: { value: fencedBody } })
    rerender(
      <MemoryRouter>
        <CreateJournalNoteDialog
          open={true}
          onOpenChange={() => {}}
          defaultKind="journal"
          defaultDate="2099-08-04"
        />
      </MemoryRouter>,
    )
    expect(bodyInput.value).toBe(fencedBody)
    fireEvent.click(screen.getByRole('button', { name: 'Create' }))
    await waitFor(() => {
      expect(createNoteMock).toHaveBeenCalledTimes(1)
    })
    expect(createNoteMock.mock.calls[0]?.[0]).toMatchObject({
      title: 'AMRAP 20 Clock Test',
      rawContent: fencedBody,
    })
    unmount()

    // Also verify DOM-only .value assignment (without React state commit) falls back cleanly.
    render(
      <MemoryRouter>
        <CreateJournalNoteDialog
          open={true}
          onOpenChange={() => {}}
          defaultKind="journal"
          defaultDate="2099-08-03"
        />
      </MemoryRouter>,
    )
    const domTitle = screen.getByTestId(TEST_IDS.ENTRY_CREATE_TITLE_INPUT) as HTMLInputElement
    const domBody = screen.getByTestId(TEST_IDS.ENTRY_CREATE_BODY_INPUT) as HTMLTextAreaElement
    domTitle.value = 'Direct DOM Title'
    domBody.value = fencedBody
    fireEvent.click(screen.getByRole('button', { name: 'Create' }))

    await waitFor(() => {
      expect(createNoteMock).toHaveBeenCalledTimes(2)
    })
    expect(createNoteMock.mock.calls[1]?.[0]).toMatchObject({
      title: 'Direct DOM Title',
      rawContent: fencedBody,
    })
  })

  it('WW-223: auto-checks runnable workout fence toggle for workout lines, honors manual uncheck, and leaves plain prose unfenced', async () => {
    const { unmount } = render(
      <MemoryRouter>
        <CreateJournalNoteDialog
          open={true}
          onOpenChange={() => {}}
          defaultKind="journal"
          defaultDate="2099-08-05"
        />
      </MemoryRouter>,
    )

    const bodyInput = screen.getByTestId(TEST_IDS.ENTRY_CREATE_BODY_INPUT) as HTMLTextAreaElement
    const wrapToggle = screen.getByTestId(TEST_IDS.ENTRY_CREATE_WRAP_WORKOUT_TOGGLE) as HTMLInputElement

    // Initially empty -> unchecked
    expect(wrapToggle.checked).toBe(false)

    // Plain prose -> remains unchecked and submits unfenced
    fireEvent.change(bodyInput, { target: { value: 'Felt strong today, easy mobility warm-up.' } })
    expect(wrapToggle.checked).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Create' }))
    await waitFor(() => expect(createNoteMock).toHaveBeenCalledTimes(1))
    expect(createNoteMock.mock.calls[0]?.[0]?.rawContent).toBe('Felt strong today, easy mobility warm-up.')
    unmount()

    // Workout syntax -> auto-checked and submits ```time fenced content
    const second = render(
      <MemoryRouter>
        <CreateJournalNoteDialog
          open={true}
          onOpenChange={() => {}}
          defaultKind="journal"
          defaultDate="2099-08-05"
        />
      </MemoryRouter>,
    )
    const workoutBody = screen.getByTestId(TEST_IDS.ENTRY_CREATE_BODY_INPUT) as HTMLTextAreaElement
    const workoutToggle = screen.getByTestId(TEST_IDS.ENTRY_CREATE_WRAP_WORKOUT_TOGGLE) as HTMLInputElement
    fireEvent.change(workoutBody, { target: { value: '10:00 AMRAP\n10 Burpees\n15 Air Squats' } })
    expect(workoutToggle.checked).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Create' }))
    await waitFor(() => expect(createNoteMock).toHaveBeenCalledTimes(2))
    expect(createNoteMock.mock.calls[1]?.[0]?.rawContent).toBe(
      '```time\n10:00 AMRAP\n10 Burpees\n15 Air Squats\n```',
    )
    second.unmount()

    // Manual uncheck override -> submits unfenced verbatim
    const third = render(
      <MemoryRouter>
        <CreateJournalNoteDialog
          open={true}
          onOpenChange={() => {}}
          defaultKind="journal"
          defaultDate="2099-08-05"
        />
      </MemoryRouter>,
    )
    const overrideBody = screen.getByTestId(TEST_IDS.ENTRY_CREATE_BODY_INPUT) as HTMLTextAreaElement
    const overrideToggle = screen.getByTestId(TEST_IDS.ENTRY_CREATE_WRAP_WORKOUT_TOGGLE) as HTMLInputElement
    fireEvent.change(overrideBody, { target: { value: '21-15-9\nThrusters\nPull-ups' } })
    expect(overrideToggle.checked).toBe(true)
    fireEvent.click(overrideToggle)
    expect(overrideToggle.checked).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Create' }))
    await waitFor(() => expect(createNoteMock).toHaveBeenCalledTimes(3))
    expect(createNoteMock.mock.calls[2]?.[0]?.rawContent).toBe('21-15-9\nThrusters\nPull-ups')
    third.unmount()

    // Already-fenced body -> toggle disabled and never double-wrapped
    render(
      <MemoryRouter>
        <CreateJournalNoteDialog
          open={true}
          onOpenChange={() => {}}
          defaultKind="journal"
          defaultDate="2099-08-05"
        />
      </MemoryRouter>,
    )
    const fencedInput = screen.getByTestId(TEST_IDS.ENTRY_CREATE_BODY_INPUT) as HTMLTextAreaElement
    const fencedToggle = screen.getByTestId(TEST_IDS.ENTRY_CREATE_WRAP_WORKOUT_TOGGLE) as HTMLInputElement
    fireEvent.change(fencedInput, { target: { value: '```time\n10 Burpees\n```' } })
    expect(fencedToggle.checked).toBe(false)
    expect(fencedToggle.disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Create' }))
    await waitFor(() => expect(createNoteMock).toHaveBeenCalledTimes(4))
    expect(createNoteMock.mock.calls[3]?.[0]?.rawContent).toBe('```time\n10 Burpees\n```')
  })

  it('NBK-02: preserves freshly filled Content and Title across checkbox toggles (Make runnable workout block & Schedule on day)', async () => {
    render(
      <MemoryRouter>
        <CreateJournalNoteDialog
          open={true}
          onOpenChange={() => {}}
          defaultKind="note"
          defaultNotebookSlug="strength"
        />
      </MemoryRouter>,
    )

    // Wait for notebook target resolution so "Schedule on day" checkbox renders
    const scheduleCheckbox = (await screen.findByLabelText(/Schedule on day/i)) as HTMLInputElement
    expect(scheduleCheckbox.checked).toBe(false)

    const titleInput = screen.getByTestId(TEST_IDS.ENTRY_CREATE_TITLE_INPUT) as HTMLInputElement
    const bodyInput = screen.getByTestId(TEST_IDS.ENTRY_CREATE_BODY_INPUT) as HTMLTextAreaElement
    const wrapToggle = screen.getByTestId(TEST_IDS.ENTRY_CREATE_WRAP_WORKOUT_TOGGLE) as HTMLInputElement
    expect(wrapToggle.checked).toBe(false)

    // Simulate live DOM fill where textarea/input DOM value diverges from stale React state
    const expectedTitle = 'NBK-02 Strength Session'
    const expectedBody = 'Back Squat 5x5 @ 100kg\n15 Kettlebell Swings (24kg)\n400m Run'
    titleInput.value = expectedTitle
    bodyInput.value = expectedBody

    // Toggle "Make runnable workout block" unchecked -> checked: must NOT wipe Content or Title
    fireEvent.click(wrapToggle)
    expect(wrapToggle.checked).toBe(true)
    expect(bodyInput.value).toBe(expectedBody)
    expect(titleInput.value).toBe(expectedTitle)

    // Toggle "Schedule on day" unchecked -> checked: must NOT wipe Content or Title
    fireEvent.click(scheduleCheckbox)
    expect(scheduleCheckbox.checked).toBe(true)
    expect(bodyInput.value).toBe(expectedBody)
    expect(titleInput.value).toBe(expectedTitle)

    // Also verify native input event updates live content cleanly
    const updatedBody = `${expectedBody}\nCooldown: easy spin 5min`
    fireEvent.input(bodyInput, { target: { value: updatedBody } })
    expect(bodyInput.value).toBe(updatedBody)

    fireEvent.click(screen.getByRole('button', { name: 'Create' }))
    await waitFor(() => expect(createNoteMock).toHaveBeenCalledTimes(1))
    expect(createNoteMock.mock.calls[0]?.[0]?.title).toBe(expectedTitle)
    expect(createNoteMock.mock.calls[0]?.[0]?.rawContent).toBe(
      `# ${expectedTitle}\n\n\`\`\`time\n${updatedBody}\n\`\`\``,
    )
  })

  it('WW-281: excludes hidden/read-only system notebooks (Custom, Defaults, Guides) and feed notebooks from Place in', async () => {
    spyOn(NotebookServiceModule.notebookService, 'getAll').mockImplementation(async () => [
      { id: 'notebook/custom', notebookId: 'notebook/custom', slug: 'custom', name: 'Custom', icon: 'C', origin: 'user', createdAt: 1, updatedAt: 1 },
      { id: 'notebook/defaults', notebookId: 'notebook/defaults', slug: 'defaults', name: 'Defaults', icon: 'D', origin: 'default', createdAt: 1, updatedAt: 1 },
      { id: 'notebook/guides', notebookId: 'notebook/guides', slug: 'guides', name: 'Guides', icon: 'G', origin: 'default', createdAt: 1, updatedAt: 1 },
      { id: 'notebook/journal', notebookId: 'notebook/journal', slug: 'journal', name: 'Journal', icon: 'J', origin: 'default', createdAt: 1, updatedAt: 1 },
      { id: 'notebook/crossfit-girls', notebookId: 'notebook/crossfit-girls', slug: 'crossfit-girls', name: 'CrossFit Girls', icon: '🏋️', origin: 'feed', createdAt: 1, updatedAt: 1 },
      { id: 'notebook/strength', notebookId: 'notebook/strength', slug: 'strength', name: 'Strength', icon: '🏋️', origin: 'user', createdAt: 1, updatedAt: 1 },
    ] as unknown as Notebook[])

    render(
      <MemoryRouter>
        <CreateJournalNoteDialog
          open={true}
          onOpenChange={() => {}}
          defaultKind="note"
          defaultDate="2026-12-15"
        />
      </MemoryRouter>,
    )

    const select = screen.getByTestId('journal-create-target-notebook') as HTMLSelectElement
    await waitFor(() => {
      const values = Array.from(select.options).map(o => o.value)
      expect(values).toContain('notebook/strength')
    })

    const optionValues = Array.from(select.options).map(o => o.value)
    const optionLabels = Array.from(select.options).map(o => o.textContent?.trim())
    expect(optionValues).toEqual(['notebook/journal', '', 'notebook/strength'])
    expect(optionLabels).toEqual(['Journal (default)', 'Unfiled (no notebook)', '🏋️ Strength'])
  })

  it('WW-290: submits the DOM date input value even when React date state is stale (Write mode)', async () => {
    render(
      <MemoryRouter>
        <CreateJournalNoteDialog open={true} onOpenChange={() => {}} defaultKind="journal" />
      </MemoryRouter>,
    )

    const domDate = document.getElementById('journal-create-date') as HTMLInputElement
    expect(domDate).toBeDefined()
    // Mutate the DOM node directly WITHOUT firing a change event so React's
    // internal `date` state stays at today while domDate.value is far future.
    domDate.value = '2099-08-02'

    const titleInput = screen.getByTestId(TEST_IDS.ENTRY_CREATE_TITLE_INPUT) as HTMLInputElement
    fireEvent.change(titleInput, { target: { value: 'Far Future Tester' } })

    fireEvent.click(screen.getByRole('button', { name: 'Create' }))

    await waitFor(() => {
      expect(createNoteMock).toHaveBeenCalledTimes(1)
    })
    expect(createNoteMock.mock.calls[0]?.[0]).toMatchObject({
      journalDate: '2099-08-02',
      title: 'Far Future Tester',
    })
  })

  it('WW-290: onInput updates the date state and closing/reopening resets #journal-create-date to the default date', async () => {
    const { rerender, unmount } = render(
      <MemoryRouter>
        <CreateJournalNoteDialog open={true} onOpenChange={() => {}} defaultKind="journal" defaultDate="2099-08-01" />
      </MemoryRouter>,
    )

    const dateInput = document.getElementById('journal-create-date') as HTMLInputElement
    expect(dateInput.value).toBe('2099-08-01')

    // Standard onInput path keeps DOM and React state in sync.
    fireEvent.input(dateInput, { target: { value: '2099-08-02' } })
    expect(dateInput.value).toBe('2099-08-02')
    expect((screen.getByLabelText('Date') as HTMLInputElement).value).toBe('2099-08-02')

    // Close (open=false) then reopen: the open-transition reset effect must
    // restore the default date rather than leaking the previous DOM value.
    rerender(
      <MemoryRouter>
        <CreateJournalNoteDialog open={false} onOpenChange={() => {}} defaultKind="journal" defaultDate="2099-08-01" />
      </MemoryRouter>,
    )
    rerender(
      <MemoryRouter>
        <CreateJournalNoteDialog open={true} onOpenChange={() => {}} defaultKind="journal" defaultDate="2099-08-01" />
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect((document.getElementById('journal-create-date') as HTMLInputElement).value).toBe('2099-08-01')
    })

    unmount()

    // Without defaultDate the reopen reset must fall back to today.
    const second = render(
      <MemoryRouter>
        <CreateJournalNoteDialog open={true} onOpenChange={() => {}} defaultKind="journal" />
      </MemoryRouter>,
    )
    const todayInput = document.getElementById('journal-create-date') as HTMLInputElement
    todayInput.value = '2099-08-02'
    second.rerender(
      <MemoryRouter>
        <CreateJournalNoteDialog open={false} onOpenChange={() => {}} defaultKind="journal" />
      </MemoryRouter>,
    )
    second.rerender(
      <MemoryRouter>
        <CreateJournalNoteDialog open={true} onOpenChange={() => {}} defaultKind="journal" />
      </MemoryRouter>,
    )
    await waitFor(() => {
      expect((document.getElementById('journal-create-date') as HTMLInputElement).value).toBe(getTodayDateKey())
    })
    second.unmount()
  })
})

