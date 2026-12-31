import React from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { createParser } from '@bitcobblers/wod-wiki-engine'
import type { ScriptBlock } from '@/components/Editor/types'
import {
  clearHaltedRun,
  clearLiveRunCheckpoint,
  getLiveRunCheckpoint,
  parkedRuns,
  pendingRuntimes,
  useActiveRunStore,
} from '@/stores/activeRunStore'
import { TEST_IDS } from '@/lib/testIds'
import { AudioProvider } from '@/contexts/AudioContext'
import { DebugModeProvider } from '@/contexts/DebugModeContext'
import { GlobalHaltedRunBar } from '../components/organisms/GlobalHaltedRunBar'
import { WallClockPage } from './WallClockPage'

function TestProviders({
  initialEntries,
  children,
}: {
  initialEntries: string[]
  children: React.ReactNode
}) {
  return (
    <DebugModeProvider>
      <AudioProvider>
        <MemoryRouter initialEntries={initialEntries}>{children}</MemoryRouter>
      </AudioProvider>
    </DebugModeProvider>
  )
}

function makeBlock(content: string): ScriptBlock {
  return {
    id: 'block-guard-1',
    dialect: 'time',
    startLine: 0,
    endLine: content.split('\n').length - 1,
    content,
    statements: createParser().read(content).statements,
    state: 'idle',
    version: 1,
    createdAt: Date.now(),
    widgetIds: {},
  }
}

function stagePendingRun(runtimeId: string, returnTo = '/note/note-guard-1') {
  const script = '10:00 AMRAP\n  5 Pullups\n  10 Pushups'
  const block = makeBlock(script)
  pendingRuntimes.set(runtimeId, {
    block,
    noteId: 'note-guard-1',
    returnTo,
    captured: {
      session: { id: runtimeId, noteId: 'note-guard-1', blockId: block.id },
      note: {
        id: 'note-guard-1',
        title: 'Upper Body Conditioning',
        rawContent: `# Upper Body Conditioning\n\nKeep elbows tucked on pushups.\n\n\`\`\`time\n${script}\n\`\`\``,
      },
      block,
      revision: { version: 1 },
    } as never,
  })
}

async function startLiveTimerFromReadyGate(): Promise<void> {
  await waitFor(() => {
    expect(useActiveRunStore.getState().runtime?.stack.current?.blockType).toBe('WaitingToStart')
  })
  fireEvent.click(screen.getByTestId(TEST_IDS.TIMER_PLAY_PAUSE))
  await waitFor(() => {
    expect(useActiveRunStore.getState().execution.status).toBe('running')
  })
}

describe('WallClockPage — active-run navigation guard and non-stopping Cue sheet', () => {
  beforeEach(() => {
    pendingRuntimes.clear()
    parkedRuns.clear()
    clearHaltedRun()
    clearLiveRunCheckpoint()
    useActiveRunStore.getState().setRuntime(null)
    useActiveRunStore.getState().setActiveSessionMeta(null, null)
    delete document.body.dataset.clockModal
  })

  afterEach(() => {
    cleanup()
    pendingRuntimes.clear()
    parkedRuns.clear()
    clearHaltedRun()
    clearLiveRunCheckpoint()
    useActiveRunStore.getState().setRuntime(null)
    useActiveRunStore.getState().setActiveSessionMeta(null, null)
    delete document.body.dataset.clockModal
  })

  it('does NOT open the leave-guard dialog on popstate while idle at the WaitingToStart gate', async () => {
    stagePendingRun('run-idle-1')

    render(
      <TestProviders initialEntries={['/run/run-idle-1']}>
        <Routes>
          <Route path="/run/:runtimeId" element={<WallClockPage />} />
          <Route path="/note/:noteId" element={<div data-testid="note-destination" />} />
        </Routes>
      </TestProviders>,
    )

    await waitFor(() => {
      expect(useActiveRunStore.getState().runtime?.stack.current?.blockType).toBe('WaitingToStart')
    })

    act(() => {
      window.dispatchEvent(new window.PopStateEvent('popstate'))
    })

    expect(screen.queryByTestId('run-leave-guard-dialog')).toBeNull()
  })

  it('intercepts Back/popstate when running, keeps timing on "Keep timing", and pauses + shows GlobalHaltedRunBar on "Pause & leave"', async () => {
    stagePendingRun('run-active-1', '/note/note-guard-1')

    render(
      <TestProviders initialEntries={['/run/run-active-1']}>
        <Routes>
          <Route path="/run/:runtimeId" element={<WallClockPage />} />
          <Route
            path="/note/:noteId"
            element={
              <div data-testid="returned-note-page">
                <GlobalHaltedRunBar />
                <h1>Returned Note</h1>
              </div>
            }
          />
        </Routes>
      </TestProviders>,
    )

    await startLiveTimerFromReadyGate()

    // Trigger accidental Browser Back / mobile back-swipe
    act(() => {
      window.dispatchEvent(new window.PopStateEvent('popstate'))
    })

    const dialog = await screen.findByTestId('run-leave-guard-dialog')
    expect(dialog.textContent).toContain('Workout timer is running')
    expect(document.body.dataset.clockModal).toBe('leave-guard')

    const keepBtn = screen.getByTestId('run-leave-guard-keep')
    const pauseLeaveBtn = screen.getByTestId('run-leave-guard-pause')
    expect(keepBtn.className).toContain('min-h-11')
    expect(pauseLeaveBtn.className).toContain('min-h-11')

    // 1. Choosing "Keep timing" dismisses the dialog and keeps the timer running
    fireEvent.click(keepBtn)
    await waitFor(() => {
      expect(screen.queryByTestId('run-leave-guard-dialog')).toBeNull()
    })
    expect(useActiveRunStore.getState().execution.status).toBe('running')
    expect(document.body.dataset.clockModal).toBeUndefined()

    // 2. Triggering Back again and choosing "Pause & leave" pauses, persists checkpoint,
    // clears live runtime, navigates to returnTo, and surfaces GlobalHaltedRunBar
    act(() => {
      window.dispatchEvent(new window.PopStateEvent('popstate'))
    })
    const pauseLeaveBtn2 = await screen.findByTestId('run-leave-guard-pause')
    fireEvent.click(pauseLeaveBtn2)

    await waitFor(() => {
      expect(screen.getByTestId('returned-note-page')).toBeDefined()
    })

    expect(useActiveRunStore.getState().runtime).toBeNull()
    const checkpoint = getLiveRunCheckpoint()
    expect(checkpoint).not.toBeNull()
    expect(checkpoint?.status).toBe('paused')
    expect(checkpoint?.returnTo).toBe('/note/note-guard-1')

    const globalNotice = screen.getByTestId(TEST_IDS.HALTED_RUN_NOTICE)
    expect(globalNotice.textContent).toContain('Paused workout')
    expect(globalNotice.textContent).toContain('Upper Body Conditioning')
    expect(screen.getByTestId(TEST_IDS.LIVE_RUN_RESUME)).toBeDefined()
    expect(screen.getByTestId(TEST_IDS.LIVE_RUN_DISCARD)).toBeDefined()
  })

  it('prevents accidental tab close via beforeunload while timer is actively running', async () => {
    stagePendingRun('run-beforeunload-1')

    render(
      <TestProviders initialEntries={['/run/run-beforeunload-1']}>
        <Routes>
          <Route path="/run/:runtimeId" element={<WallClockPage />} />
        </Routes>
      </TestProviders>,
    )

    await startLiveTimerFromReadyGate()

    const beforeUnload = new window.Event('beforeunload', { cancelable: true })
    act(() => {
      window.dispatchEvent(beforeUnload)
    })

    expect(beforeUnload.defaultPrevented).toBe(true)
  })

  it('does NOT abort the run or stage a partial when beforeunload is prevented (leave prompt cancelled)', async () => {
    const pendingKey = 'wodwiki:pending-halted-sessions:v1'
    localStorage.removeItem(pendingKey)
    stagePendingRun('run-beforeunload-cancel')

    render(
      <TestProviders initialEntries={['/run/run-beforeunload-cancel']}>
        <Routes>
          <Route path="/run/:runtimeId" element={<WallClockPage />} />
        </Routes>
      </TestProviders>,
    )

    await startLiveTimerFromReadyGate()

    // Simulate a leave guard running first and preventing beforeunload.
    const preventFirst = (event: Event) => event.preventDefault()
    window.addEventListener('beforeunload', preventFirst, true)
    try {
      const beforeUnload = new window.Event('beforeunload', { cancelable: true })
      act(() => {
        window.dispatchEvent(beforeUnload)
      })

      expect(beforeUnload.defaultPrevented).toBe(true)
      expect(useActiveRunStore.getState().execution.status).toBe('running')
      expect(useActiveRunStore.getState().runtime).not.toBeNull()
      expect(getLiveRunCheckpoint()?.sessionId).toBe('run-beforeunload-cancel')
      expect(localStorage.getItem(pendingKey)).toBeNull()
    } finally {
      window.removeEventListener('beforeunload', preventFirst, true)
      clearHaltedRun()
    }
  })

  it('opens the in-run Workout Notes / Cue sheet without pausing or leaving the active timer', async () => {
    stagePendingRun('run-cue-1')

    render(
      <TestProviders initialEntries={['/run/run-cue-1']}>
        <Routes>
          <Route path="/run/:runtimeId" element={<WallClockPage />} />
        </Routes>
      </TestProviders>,
    )

    await startLiveTimerFromReadyGate()

    const trigger = screen.getByTestId('run-cue-sheet-trigger')
    expect(trigger.className).toContain('h-11')
    fireEvent.click(trigger)

    const sheet = await screen.findByTestId('run-cue-sheet')
    expect(sheet.textContent).toContain('Timer keeps running')
    expect(sheet.textContent).toContain('10:00 AMRAP')
    expect(sheet.textContent).toContain('Keep elbows tucked on pushups.')
    // Timer continues running uninterrupted
    expect(useActiveRunStore.getState().execution.status).toBe('running')
    expect(document.body.dataset.clockModal).toBe('cue-sheet')

    fireEvent.click(screen.getByTestId('run-cue-sheet-close'))
    await waitFor(() => {
      expect(screen.queryByTestId('run-cue-sheet')).toBeNull()
    })
    expect(useActiveRunStore.getState().execution.status).toBe('running')
    expect(document.body.dataset.clockModal).toBeUndefined()
  })
})
