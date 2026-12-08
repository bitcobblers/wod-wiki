/**
 * HomeTourCounter.test.tsx — focused integration test for the header stage
 * counter derivation on the home page.
 *
 * At fresh load only the arrival quest (`qs-arrive`) is counted.
 */

import type { ReactElement } from 'react'
import { beforeEach, afterEach, describe, expect, it } from 'bun:test'
import { render, cleanup } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { NuqsAdapter } from 'nuqs/adapters/react-router/v7'
import type { Quest } from '../canvas/parseCanvasMarkdown'
import type { NoteEditorProps } from '@/components/organisms/editor/NoteEditor'
import { HomeTour } from './HomeTour'

const STORAGE_KEY = 'wodwiki.quests.v1'

function MockNoteEditor(props: NoteEditorProps): ReactElement {
  return (
    <textarea
      data-testid="note-editor"
      aria-label={props.ariaLabel ?? 'Markdown editor'}
      value={props.value ?? ''}
      onChange={(e) => props.onChange(e.target.value)}
    />
  )
}

const homeQuests: Quest[] = [
  { id: 'qs-arrive', label: 'Welcome to WOD Wiki', desc: 'Arrived' },
  { id: 'qs-edit', label: 'Change the workout', desc: 'Edit' },
  { id: 'qs-run', label: 'Run it to the finish', desc: 'Run' },
  { id: 'qs-tour-timer', label: 'See the timer run it', desc: 'Timer', validation: { type: 'run-started' } },
  { id: 'qs-tour-analytics', label: 'Review the session', desc: 'Analytics' },
]

function readHomeProgress(): Record<string, boolean> {
  const ledger = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '{}')
  return ledger['/'] ?? {}
}

function renderHomeTour() {
  return render(
    <MemoryRouter>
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
}

beforeEach(() => {
  window.localStorage.clear()

  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: () => ({
      matches: false,
      media: '',
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  })
})

afterEach(() => {
  cleanup()
  window.localStorage.clear()
})

describe('HomeTour stage counter derivation', () => {
  it('counts only the arrival quest on mount', () => {
    renderHomeTour()

    const progress = readHomeProgress()
    expect(progress['qs-arrive']).toBe(true)
    expect(progress['qs-tour-timer']).toBeUndefined()
    expect(progress['qs-tour-analytics']).toBeUndefined()
  })
})
