import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import {
  NotebookLandingHeader,
  experienceModeDefaultLayout,
  layoutToExperienceMode,
} from './NotebookLandingHeader'
import { TEST_IDS } from '@/lib/testIds'

const USER_CAPS = {
  slug: 'strength-block',
  isBuiltIn: false,
  isSystem: false,
  canEdit: true,
  canDelete: true,
  canTogglePublic: true,
}

const READONLY_CAPS = {
  slug: 'defaults',
  isBuiltIn: true,
  isSystem: true,
  canEdit: false,
  canDelete: false,
  canTogglePublic: false,
}

describe('NotebookLandingHeader', () => {
  it('maps LayoutMode <-> NotebookExperienceMode cleanly', () => {
    expect(layoutToExperienceMode('cards')).toBe('wiki')
    expect(layoutToExperienceMode('rows')).toBe('wiki')
    expect(layoutToExperienceMode('feed')).toBe('wiki')
    expect(layoutToExperienceMode('agenda')).toBe('calendar')
    expect(layoutToExperienceMode('planner')).toBe('calendar')
    expect(experienceModeDefaultLayout('wiki')).toBe('cards')
    expect(experienceModeDefaultLayout('calendar')).toBe('agenda')
  })

  it('renders notebook metadata, Wiki/Calendar switcher, Add Note/Page, and Publish hook', () => {
    const onModeChange = vi.fn()
    const onAddNote = vi.fn()
    const onAddPage = vi.fn()
    const onOpenPublish = vi.fn()

    render(
      <NotebookLandingHeader
        slug="strength-block"
        title="Strength Block"
        icon="🏋️"
        description="12-week linear progression"
        isPublic={false}
        caps={USER_CAPS}
        memberCount={5}
        datedCount={3}
        undatedCount={2}
        overrideCount={2}
        layout="cards"
        onModeChange={onModeChange}
        onAddNote={onAddNote}
        onAddPage={onAddPage}
        onOpenPublish={onOpenPublish}
      />,
    )

    expect(screen.getByTestId(TEST_IDS.NOTEBOOK_LANDING_HEADER)).toBeDefined()
    expect(screen.getByTestId(TEST_IDS.STREAM_PAGE_HEADING).textContent).toBe('Strength Block')
    expect(screen.getByText('notebook/strength-block')).toBeDefined()
    expect(screen.getByText('5 notes')).toBeDefined()
    expect(screen.getByText('2 wiki · 3 dated')).toBeDefined()
    expect(screen.getByText('2 overrides')).toBeDefined()

    const wikiBtn = screen.getByTestId(TEST_IDS.NOTEBOOK_MODE_WIKI)
    const calBtn = screen.getByTestId(TEST_IDS.NOTEBOOK_MODE_CALENDAR)
    expect(wikiBtn.getAttribute('aria-pressed')).toBe('true')
    expect(calBtn.getAttribute('aria-pressed')).toBe('false')

    fireEvent.click(calBtn)
    expect(onModeChange).toHaveBeenCalledWith('calendar')

    fireEvent.click(screen.getByTestId(TEST_IDS.NOTEBOOK_ADD_NOTE_BTN))
    expect(onAddNote).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByTestId(TEST_IDS.NOTEBOOK_ADD_PAGE_BTN))
    expect(onAddPage).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByTestId(TEST_IDS.NOTEBOOK_DETAIL_PUBLISH))
    expect(onOpenPublish).toHaveBeenCalledWith('strength-block')
  })

  it('supports inline README editing and saving', async () => {
    const onSaveReadme = vi.fn().mockResolvedValue(undefined)

    render(
      <NotebookLandingHeader
        slug="guides-custom"
        title="My Guides"
        isPublic={true}
        caps={USER_CAPS}
        memberCount={1}
        datedCount={0}
        undatedCount={1}
        overrideCount={0}
        layout="cards"
        onModeChange={vi.fn()}
        onAddNote={vi.fn()}
        onAddPage={vi.fn()}
        onSaveReadme={onSaveReadme}
      />,
    )

    fireEvent.click(screen.getByTestId(TEST_IDS.NOTEBOOK_README_EDIT_BTN))
    const editor = screen.getByTestId(TEST_IDS.NOTEBOOK_README_EDITOR) as HTMLTextAreaElement
    fireEvent.change(editor, { target: { value: 'Welcome to my wiki!' } })
    fireEvent.click(screen.getByTestId(TEST_IDS.NOTEBOOK_README_SAVE_BTN))

    await waitFor(() => {
      expect(onSaveReadme).toHaveBeenCalledWith('Welcome to my wiki!')
    })
  })

  it('hides write & publish actions for read-only built-in notebooks', () => {
    render(
      <NotebookLandingHeader
        slug="defaults"
        title="Defaults"
        isPublic={false}
        caps={READONLY_CAPS}
        memberCount={10}
        datedCount={0}
        undatedCount={10}
        overrideCount={0}
        layout="cards"
        onModeChange={vi.fn()}
        onAddNote={vi.fn()}
        onAddPage={vi.fn()}
        onOpenPublish={vi.fn()}
      />,
    )

    expect(screen.getByText('Built-in')).toBeDefined()
    expect(screen.getByText(/Fixed name/i)).toBeDefined()
    expect(screen.queryByTestId(TEST_IDS.NOTEBOOK_ADD_NOTE_BTN)).toBeNull()
    expect(screen.queryByTestId(TEST_IDS.NOTEBOOK_ADD_PAGE_BTN)).toBeNull()
    expect(screen.queryByTestId(TEST_IDS.NOTEBOOK_DETAIL_PUBLISH)).toBeNull()
    expect(screen.queryByTestId(TEST_IDS.NOTEBOOK_DETAIL_EDIT)).toBeNull()
    expect(screen.queryByTestId(TEST_IDS.NOTEBOOK_DETAIL_DELETE)).toBeNull()
  })

  it('WW-176: exposes Edit and README editing for editable built-in journal while hiding Fixed name and Delete', () => {
    const onEdit = vi.fn()
    const onDelete = vi.fn()
    const onSaveReadme = vi.fn().mockResolvedValue(undefined)
    const journalCaps = {
      slug: 'journal',
      isBuiltIn: true,
      isSystem: false,
      canEdit: true,
      canDelete: false,
      canTogglePublic: true,
    }

    render(
      <NotebookLandingHeader
        slug="journal"
        title="Training Log"
        icon="🔥"
        description="Daily sessions"
        isPublic={false}
        caps={journalCaps}
        memberCount={3}
        datedCount={2}
        undatedCount={1}
        overrideCount={0}
        layout="cards"
        onModeChange={vi.fn()}
        onAddNote={vi.fn()}
        onAddPage={vi.fn()}
        onEditNotebook={onEdit}
        onDeleteNotebook={onDelete}
        onSaveReadme={onSaveReadme}
      />,
    )

    const builtInBadge = screen.getByText('Built-in').closest('[title]')
    expect(builtInBadge?.getAttribute('title')).toMatch(/slug is fixed and cannot be deleted/i)
    expect(screen.queryByText(/Fixed name/i)).toBeNull()
    expect(screen.getByTestId(TEST_IDS.NOTEBOOK_DETAIL_EDIT)).toBeDefined()
    expect(screen.getByTestId(TEST_IDS.NOTEBOOK_README_EDIT_BTN)).toBeDefined()
    expect(screen.queryByTestId(TEST_IDS.NOTEBOOK_DETAIL_DELETE)).toBeNull()

    fireEvent.click(screen.getByTestId(TEST_IDS.NOTEBOOK_DETAIL_EDIT))
    expect(onEdit).toHaveBeenCalledTimes(1)
  })

  it('keeps README editor mounted while async onSaveReadme is in flight and closes only after resolution', async () => {
    let resolveSave: (() => void) | undefined
    const onSaveReadme = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveSave = resolve
        }),
    )

    render(
      <NotebookLandingHeader
        slug="journal"
        title="Training Log"
        isPublic={false}
        caps={{
          slug: 'journal',
          isBuiltIn: true,
          isSystem: false,
          canEdit: true,
          canDelete: false,
          canTogglePublic: true,
        }}
        memberCount={1}
        datedCount={1}
        undatedCount={0}
        overrideCount={0}
        layout="cards"
        onModeChange={vi.fn()}
        onAddNote={vi.fn()}
        onAddPage={vi.fn()}
        onSaveReadme={onSaveReadme}
      />,
    )

    fireEvent.click(screen.getByTestId(TEST_IDS.NOTEBOOK_README_EDIT_BTN))
    const editor = screen.getByTestId(TEST_IDS.NOTEBOOK_README_EDITOR) as HTMLTextAreaElement
    fireEvent.change(editor, { target: { value: 'Warm up before every session' } })
    fireEvent.click(screen.getByTestId(TEST_IDS.NOTEBOOK_README_SAVE_BTN))

    expect(onSaveReadme).toHaveBeenCalledWith('Warm up before every session')
    expect(screen.getByTestId(TEST_IDS.NOTEBOOK_README_EDITOR)).toBeDefined()
    expect((screen.getByTestId(TEST_IDS.NOTEBOOK_README_SAVE_BTN) as HTMLButtonElement).disabled).toBe(true)

    resolveSave?.()
    await waitFor(() => {
      expect(screen.queryByTestId(TEST_IDS.NOTEBOOK_README_EDITOR)).toBeNull()
    })
  })

  it('keeps README editor open and preserves draft when onSaveReadme rejects', async () => {
    const onSaveReadme = vi.fn().mockRejectedValue(new Error('Storage unavailable'))

    render(
      <NotebookLandingHeader
        slug="journal"
        title="Training Log"
        isPublic={false}
        caps={{
          slug: 'journal',
          isBuiltIn: true,
          isSystem: false,
          canEdit: true,
          canDelete: false,
          canTogglePublic: true,
        }}
        memberCount={1}
        datedCount={1}
        undatedCount={0}
        overrideCount={0}
        layout="cards"
        onModeChange={vi.fn()}
        onAddNote={vi.fn()}
        onAddPage={vi.fn()}
        onSaveReadme={onSaveReadme}
      />,
    )

    fireEvent.click(screen.getByTestId(TEST_IDS.NOTEBOOK_README_EDIT_BTN))
    const editor = screen.getByTestId(TEST_IDS.NOTEBOOK_README_EDITOR) as HTMLTextAreaElement
    fireEvent.change(editor, { target: { value: 'Unsaved coaching notes' } })
    fireEvent.click(screen.getByTestId(TEST_IDS.NOTEBOOK_README_SAVE_BTN))

    await waitFor(() => {
      expect(onSaveReadme).toHaveBeenCalledWith('Unsaved coaching notes')
      expect((screen.getByTestId(TEST_IDS.NOTEBOOK_README_SAVE_BTN) as HTMLButtonElement).disabled).toBe(false)
    })
    expect((screen.getByTestId(TEST_IDS.NOTEBOOK_README_EDITOR) as HTMLTextAreaElement).value).toBe(
      'Unsaved coaching notes',
    )
  })
})

