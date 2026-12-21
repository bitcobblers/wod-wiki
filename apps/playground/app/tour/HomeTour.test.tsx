/**
 * HomeTour.test.tsx — route-level component test for the home page.
 *
 * Verifies the streamlined home page: heading hero with the 3-phase showcase
 * (Plan It · Time It · Drill Down), desktop peeking carousel and mobile
 * thumb-zone runtime bar below the 3 swipe slides, and 3 sequential sections
 * (01 Start & Community Feeds, 02 Own Your Data, 03 Guides & Reference) —
 * with the legacy editor preview and Session Insights sections removed.
 */

import { beforeEach, afterEach, describe, expect, it } from 'bun:test'
import type { ReactElement } from 'react'
import { render, screen, cleanup, fireEvent, act, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { NuqsAdapter } from 'nuqs/adapters/react-router/v7'
import type { Quest } from '../canvas/parseCanvasMarkdown'
import type { NoteEditorProps } from '@/components/organisms/editor/NoteEditor'
import { HomeTour } from './HomeTour'
import { HomeView } from '../views/HomeView'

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

const jumpFeedDeps = {
  readFeedCoverage: async () => ({ coreImported: true, libraryImported: true }),
}

const globalWithResizeObserver = globalThis as unknown as { ResizeObserver?: unknown }
globalWithResizeObserver.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}

const homeQuests: Quest[] = [
  { id: 'qs-arrive', label: 'Welcome to WOD Wiki' },
]

function installMatchMedia(desktop: boolean, reducedMotion = false) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query: string) => ({
      matches: query.includes('prefers-reduced-motion')
        ? reducedMotion
        : query.includes('min-width: 1024px')
          ? desktop
          : false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
      onchange: null,
    }),
  })
}

async function renderHomeTour(desktop = false, reducedMotion = false) {
  installMatchMedia(desktop, reducedMotion)
  const result = render(
    <MemoryRouter>
      <NuqsAdapter>
        <HomeTour
          wodFiles={{}}
          theme="light"
          quests={homeQuests}
          editorSlot={MockNoteEditor}
          jumpFeedDeps={jumpFeedDeps}
        />
      </NuqsAdapter>
    </MemoryRouter>,
  )
  await act(async () => {
    await Promise.resolve()
  })
  return result
}

async function renderHomeViewWithoutCorpus(desktop = false) {
  installMatchMedia(desktop)
  const result = render(
    <MemoryRouter>
      <NuqsAdapter>
        <HomeView wodFiles={{}} theme="light" />
      </NuqsAdapter>
    </MemoryRouter>,
  )
  await act(async () => {
    await Promise.resolve()
  })
  return result
}

describe('HomeTour', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  afterEach(() => {
    cleanup()
    localStorage.clear()
  })

  it('renders cleanly without seeded files and omits the removed legacy sections', async () => {
    await renderHomeViewWithoutCorpus(true)
    expect(screen.queryByText(/Home canvas content not found/)).toBeNull()
    expect(screen.getByTestId('tour-hero')).toBeTruthy()
    expect(screen.getByTestId('tour-landing-showcase')).toBeTruthy()
    expect(screen.queryByTestId('tour-section-editor')).toBeNull()
    expect(screen.queryByTestId('tour-section-insights')).toBeNull()
    expect(screen.queryByTestId('tour-why-video')).toBeNull()
  })

  it('renders 3 sequential sections (01, 02, 03) below the hero without dangling bridges or YouTube placeholders', async () => {
    await renderHomeTour(true)
    const hero = screen.getByTestId('tour-hero')
    const section01 = screen.getByTestId('tour-jump-section')
    const section02 = screen.getByTestId('tour-section-offerings')
    const section03 = screen.getByTestId('tour-section-university')

    expect(hero.compareDocumentPosition(section01) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(section01.compareDocumentPosition(section02) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(section02.compareDocumentPosition(section03) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    expect(section01.textContent).toContain('01')
    expect(section02.textContent).toContain('02')
    expect(section03.textContent).toContain('03')
    expect(screen.queryByText(/on the syntax page/i)).toBeNull()
    expect(screen.queryByText(/or keep scrolling/i)).toBeNull()
    expect(screen.queryByTestId('guide-watch')).toBeNull()
    expect(screen.queryByRole('button', { name: /Clear my data/i })).toBeNull()
  })

  it('renders identical section structure when prefers-reduced-motion is enabled', async () => {
    await renderHomeTour(true, true)
    const hero = screen.getByTestId('tour-hero')
    const section01 = screen.getByTestId('tour-jump-section')
    const section02 = screen.getByTestId('tour-section-offerings')
    const section03 = screen.getByTestId('tour-section-university')

    expect(hero.compareDocumentPosition(section01) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(section01.compareDocumentPosition(section02) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(section02.compareDocumentPosition(section03) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('renders the jump section with library and journal exits, no playground exit', async () => {
    await renderHomeTour(false)
    const jump = await screen.findByTestId('tour-jump-section')
    expect(jump).toBeTruthy()

    const libraryLink = within(jump).getByTestId('jump-library')
    expect(libraryLink.getAttribute('href')).toBe('/notebooks')

    expect(within(jump).getByTestId('jump-new-note')).toBeTruthy()
    expect(within(jump).queryByTestId('jump-playgrounds')).toBeNull()
  })

  it('renders the mobile 3-phase swipe showcase with universal slide footer controls and no secondary floating bar', async () => {
    await renderHomeTour(false)
    expect(screen.queryByTestId('tour-why-video')).toBeNull()
    expect(screen.queryByTestId('tour-why-watch-again')).toBeNull()
    expect(screen.queryByTestId('landing-walkthrough-bar')).toBeNull()
    expect(screen.queryByTestId('tour-section-editor')).toBeNull()
    expect(screen.queryByTestId('tour-section-insights')).toBeNull()

    const showcase = screen.getByTestId('tour-landing-showcase')
    const carousel = await within(showcase).findByTestId('landing-mobile-carousel')
    expect(carousel).toBeTruthy()
    expect(within(showcase).getByTestId('landing-mobile-stage')).toBeTruthy()
    expect(within(showcase).queryByTestId('landing-mobile-runtime-bar')).toBeNull()
    expect(within(showcase).getByTestId('landing-mobile-runtime-primary')).toBeTruthy()
  })

  it('renders the desktop 3-slice showcase and opens the peeking carousel on pill click', async () => {
    await renderHomeTour(true)
    const showcase = screen.getByTestId('tour-landing-showcase')
    expect(await within(showcase).findByTestId('landing-desktop-stage')).toBeTruthy()

    fireEvent.click(within(showcase).getByTestId('landing-pill-markdown'))
    expect(within(showcase).getByTestId('landing-desktop-carousel')).toBeTruthy()
    expect(within(showcase).getByTestId('landing-phase-markdown-expanded')).toBeTruthy()

    fireEvent.click(within(showcase).getByTestId('landing-desktop-carousel-next'))
    expect(within(showcase).getByTestId('landing-phase-timer-expanded')).toBeTruthy()

    fireEvent.click(within(showcase).getByTestId('landing-collapse-stage'))
    expect(within(showcase).queryByTestId('landing-desktop-carousel')).toBeNull()
  })
})
