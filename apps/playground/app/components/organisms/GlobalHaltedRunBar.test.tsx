import React from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import {
  clearHaltedRun,
  clearLiveRunCheckpoint,
  getLiveRunCheckpoint,
  pendingRuntimes,
  saveLiveRunCheckpoint,
  useActiveRunStore,
} from '@/stores/activeRunStore'
import { HaltedRunNotice } from '@/components/organisms/editor/RuntimeTimerPanel'
import { TEST_IDS } from '@/lib/testIds'
import { GlobalHaltedRunBar } from './GlobalHaltedRunBar'

function seedPausedCheckpoint() {
  saveLiveRunCheckpoint({
    sessionId: 'sess-global-paused-1',
    noteId: 'note-fran-1',
    blockId: 'block-fran',
    blockContent: '21-15-9\n  Thrusters\n  Pullups',
    blockDialect: 'time',
    workoutTitle: 'Fran',
    startedAt: Date.now() - 125_000,
    lastCheckpointAt: Date.now(),
    elapsedMs: 125_000,
    status: 'paused',
    stepCount: 2,
    advanceCount: 1,
    returnTo: '/note/note-fran-1',
  })
}

describe('GlobalHaltedRunBar — global paused/halted workout visibility across every route', () => {
  beforeEach(() => {
    pendingRuntimes.clear()
    clearHaltedRun()
    clearLiveRunCheckpoint()
    useActiveRunStore.getState().setRuntime(null)
    useActiveRunStore.getState().setActiveSessionMeta(null, null)
  })

  afterEach(() => {
    cleanup()
    pendingRuntimes.clear()
    clearHaltedRun()
    clearLiveRunCheckpoint()
    useActiveRunStore.getState().setRuntime(null)
  })

  for (const route of ['/', '/journal', '/efforts', '/notes', '/notebooks', '/sessions', '/settings/appearance']) {
    it(`renders paused workout bar on arbitrary route ${route} with >=44px semantic controls`, () => {
      seedPausedCheckpoint()

      render(
        <MemoryRouter initialEntries={[route]}>
          <GlobalHaltedRunBar />
        </MemoryRouter>,
      )

      const notice = screen.getByTestId(TEST_IDS.HALTED_RUN_NOTICE)
      expect(notice.textContent).toContain('Paused workout')
      expect(notice.textContent).toContain('Fran')
      expect(notice.textContent).toContain('02:05')
      // Semantic DESIGN.md tokens only — no hardcoded amber-* Tailwind utilities
      expect(notice.className).toContain('border-warning/40')
      expect(notice.className).not.toContain('amber-')

      const resumeBtn = screen.getByTestId(TEST_IDS.LIVE_RUN_RESUME)
      const discardBtn = screen.getByTestId(TEST_IDS.LIVE_RUN_DISCARD)
      expect(resumeBtn.className).toContain('min-h-11')
      expect(discardBtn.className).toContain('min-h-11')
    })
  }

  it('hides itself automatically on /run/:runtimeId routes', () => {
    seedPausedCheckpoint()

    render(
      <MemoryRouter initialEntries={['/run/sess-global-paused-1']}>
        <GlobalHaltedRunBar />
      </MemoryRouter>,
    )

    expect(screen.queryByTestId(TEST_IDS.HALTED_RUN_NOTICE)).toBeNull()
  })

  it('resumes paused workout onto a fresh /run/:runtimeId and clears the banner on Discard', async () => {
    seedPausedCheckpoint()

    render(
      <MemoryRouter initialEntries={['/efforts']}>
        <Routes>
          <Route
            path="/efforts"
            element={
              <div>
                <GlobalHaltedRunBar />
                <div>Efforts Page</div>
              </div>
            }
          />
          <Route path="/run/:runtimeId" element={<div data-testid="resumed-run-screen" />} />
        </Routes>
      </MemoryRouter>,
    )

    fireEvent.click(screen.getByTestId(TEST_IDS.LIVE_RUN_RESUME))

    await waitFor(() => {
      expect(screen.getByTestId('resumed-run-screen')).toBeDefined()
    })
    expect(pendingRuntimes.size).toBe(1)
    const [[newRuntimeId, staged]] = Array.from(pendingRuntimes.entries())
    expect(newRuntimeId).not.toBe('sess-global-paused-1')
    expect(staged.resumeElapsedMs).toBe(125_000)
    expect(staged.resumeStatus).toBe('paused')
    expect(staged.returnTo).toBe('/note/note-fran-1')
    expect(getLiveRunCheckpoint()).toBeNull()

    cleanup()
    seedPausedCheckpoint()
    render(
      <MemoryRouter initialEntries={['/settings/appearance']}>
        <GlobalHaltedRunBar />
      </MemoryRouter>,
    )
    fireEvent.click(screen.getByTestId(TEST_IDS.LIVE_RUN_DISCARD))
    expect(screen.queryByTestId(TEST_IDS.HALTED_RUN_NOTICE)).toBeNull()
    expect(getLiveRunCheckpoint()).toBeNull()
  })

  it('suppresses duplicate inline HaltedRunNotice inside note editors while mounted globally', () => {
    seedPausedCheckpoint()

    render(
      <MemoryRouter initialEntries={['/note/note-fran-1']}>
        <GlobalHaltedRunBar />
        <HaltedRunNotice noteId="note-fran-1" />
      </MemoryRouter>,
    )

    expect(screen.getAllByTestId(TEST_IDS.HALTED_RUN_NOTICE)).toHaveLength(1)
  })
})
