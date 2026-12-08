/**
 * HomeTour.arrival.test.tsx — verifies HomeTour arrival mounts the hero and
 * 3-phase showcase cleanly without the removed legacy editor or insights blocks.
 */

import type { ReactElement } from 'react'
import { beforeEach, afterEach, describe, expect, it } from 'bun:test'
import { render, screen, cleanup, act } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { NuqsAdapter } from 'nuqs/adapters/react-router/v7'
import type { Quest } from '../canvas/parseCanvasMarkdown'
import type { NoteEditorProps } from '@/components/organisms/editor/NoteEditor'
import { HomeTour } from './HomeTour'

function MockNoteEditor(props: NoteEditorProps): ReactElement {
  return (
    <textarea
      data-testid="mock-note-editor"
      aria-label={props.ariaLabel ?? 'Markdown editor'}
      value={props.value ?? ''}
      onChange={(e) => props.onChange(e.target.value)}
    />
  )
}

const homeQuests: Quest[] = []

describe('HomeTour arrival contract', () => {
  beforeEach(() => {
    window.localStorage.clear()
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: () => ({
        matches: false,
        media: '',
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
        dispatchEvent: () => false,
        onchange: null,
      }),
    })
  })

  afterEach(() => {
    cleanup()
    window.localStorage.clear()
  })

  async function renderHomeTour(initialEntry = '/') {
    const result = render(
      <MemoryRouter initialEntries={[initialEntry]}>
        <NuqsAdapter>
          <HomeTour
            wodFiles={{}}
            theme="light"
            quests={homeQuests}
            editorSlot={MockNoteEditor}
          />
        </NuqsAdapter>
      </MemoryRouter>,
    )
    await act(async () => {
      await Promise.resolve()
    })
    return result
  }

  it('mounts the hero and 3-phase showcase on arrival without legacy editor or insights sections', async () => {
    await renderHomeTour()
    expect(screen.getByTestId('tour-hero')).toBeTruthy()
    expect(screen.getByTestId('tour-landing-showcase')).toBeTruthy()
    expect(screen.queryByTestId('tour-section-editor')).toBeNull()
    expect(screen.queryByTestId('tour-section-insights')).toBeNull()
  })
})
