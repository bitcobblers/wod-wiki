import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test'
import type { ScriptBlock } from '@/components/Editor/types'
import type { CapturedRun } from '@/services/runCapture'
import {
  clearHaltedRun,
  clearLiveRunCheckpoint,
  getHaltedRun,
  getLiveRunCheckpoint,
  pendingRuntimes,
  recordHaltedRun,
  saveLiveRunCheckpoint,
  type LiveRunCheckpoint,
} from '@/stores/activeRunStore'
import {
  launchCapturedWorkoutRun,
  launchResumedCheckpointRun,
  launchWorkoutRun,
  resolveRunReturnTo,
} from './launchWorkoutRun'

function makeBlock(content = '10:00 AMRAP\n  5 Pullups\n  10 Pushups'): ScriptBlock {
  return {
    id: 'block-1',
    dialect: 'time',
    startLine: 0,
    endLine: content.split('\n').length - 1,
    content,
    state: 'idle',
    version: 1,
    createdAt: 1_700_000_000_000,
    widgetIds: {},
  }
}

describe('launchWorkoutRun — canonical /run/:runtimeId routing contract', () => {
  beforeEach(() => {
    pendingRuntimes.clear()
    clearHaltedRun()
    clearLiveRunCheckpoint()
    window.history.replaceState({}, '', '/journal')
  })

  afterEach(() => {
    pendingRuntimes.clear()
    clearHaltedRun()
    clearLiveRunCheckpoint()
    window.history.replaceState({}, '', '/')
  })

  it('resolveRunReturnTo preserves valid routes and rejects /run/* loop targets', () => {
    expect(resolveRunReturnTo('/note/abc-123', 'abc-123')).toBe('/note/abc-123')
    expect(resolveRunReturnTo('/journal?layout=planner', 'abc-123')).toBe('/journal?layout=planner')

    // When explicit returnTo is a stale /run/* URL, fall back to current non-/run path
    window.history.replaceState({}, '', '/efforts?peek=effort:pull-up')
    expect(resolveRunReturnTo('/run/old-runtime-id', 'abc-123')).toBe('/efforts?peek=effort:pull-up')

    // When both explicit returnTo and current location are /run/*, derive from noteId
    window.history.replaceState({}, '', '/run/old-runtime-id')
    expect(resolveRunReturnTo('/run/other-id', 'abc-123')).toBe('/note/abc-123')
    expect(resolveRunReturnTo(undefined, undefined)).toBe('/')
  })

  it('launchWorkoutRun stages pendingRuntime and navigates to /run/:runtimeId with reliable returnTo', () => {
    const navigate = mock(() => {})
    const block = makeBlock()

    const result = launchWorkoutRun({
      block,
      noteId: 'note-user-42',
      navigate,
      origin: 'journal',
      returnTo: '/note/note-user-42',
      scheduleItemId: 'sched-7',
      sessionDate: '2026-12-06',
    })

    expect(result.path).toBe(`/run/${result.runtimeId}`)
    expect(result.returnTo).toBe('/note/note-user-42')
    expect(navigate).toHaveBeenCalledTimes(1)
    expect(navigate).toHaveBeenCalledWith(`/run/${result.runtimeId}`, undefined)

    const staged = pendingRuntimes.get(result.runtimeId)
    expect(staged).toBeDefined()
    expect(staged?.noteId).toBe('note-user-42')
    expect(staged?.block.id).toBe('block-1')
    expect(staged?.origin).toBe('journal')
    expect(staged?.returnTo).toBe('/note/note-user-42')
    expect(staged?.scheduleItemId).toBe('sched-7')
    expect(staged?.sessionDate).toBe('2026-12-06')
  })

  it('launchCapturedWorkoutRun routes both catalog notes and user notes onto /run/:runtimeId', () => {
    const navigate = mock(() => {})
    const block = makeBlock()

    const userCaptured = {
      session: { id: 'sess-user-1', noteId: 'user-note-1', origin: 'journal' },
      note: { id: 'user-note-1', title: 'My Squat Day', rawContent: '```time\n5:00\n```' },
      block,
      revision: { version: 1 },
    } as unknown as CapturedRun

    const userRes = launchCapturedWorkoutRun(userCaptured, navigate, {
      returnTo: '/note/user-note-1',
    })
    expect(userRes.runtimeId).toBe('sess-user-1')
    expect(userRes.path).toBe('/run/sess-user-1')
    expect(pendingRuntimes.get('sess-user-1')?.returnTo).toBe('/note/user-note-1')

    const catalogCaptured = {
      session: { id: 'sess-catalog-1', noteId: 'catalog-note-9', origin: 'journal' },
      note: { id: 'catalog-note-9', title: 'Cindy', rawContent: '```time\n20:00 AMRAP\n```' },
      block,
      revision: { version: 1 },
    } as unknown as CapturedRun

    const catalogRes = launchCapturedWorkoutRun(catalogCaptured, navigate, {
      returnTo: '/notebook/benchmarks/cindy',
    })
    expect(catalogRes.runtimeId).toBe('sess-catalog-1')
    expect(catalogRes.path).toBe('/run/sess-catalog-1')
    expect(pendingRuntimes.get('sess-catalog-1')?.returnTo).toBe('/notebook/benchmarks/cindy')
    expect(navigate).toHaveBeenCalledTimes(2)
  })

  it('launchResumedCheckpointRun keeps a fresh route ID but reuses the checkpoint session ID for results', () => {
    const navigate = mock(() => {})
    const checkpoint: LiveRunCheckpoint = {
      sessionId: 'sess-paused-old',
      noteId: 'note-paused-1',
      blockId: 'block-amrap',
      blockContent: '15:00 AMRAP\n  5 Pullups\n  10 Pushups',
      blockDialect: 'time',
      workoutTitle: 'Cindy',
      startedAt: 1_700_000_000_000,
      lastCheckpointAt: 1_700_000_090_000,
      elapsedMs: 90_000,
      status: 'paused',
      stepCount: 3,
      advanceCount: 2,
      stepDurationsMs: [30_000, 60_000],
      stepActualReps: { '0:0': 5, '1:0': 10 },
      returnTo: '/run/sess-paused-old',
    }
    saveLiveRunCheckpoint(checkpoint)
    recordHaltedRun({
      sessionId: 'sess-paused-old',
      noteId: 'note-paused-1',
      timestamp: Date.now(),
      elapsedMs: 90_000,
    })

    window.history.replaceState({}, '', '/run/sess-paused-old')
    const resumed = launchResumedCheckpointRun(checkpoint, navigate)

    expect(resumed.runtimeId).not.toBe('sess-paused-old')
    expect(resumed.path).toBe(`/run/${resumed.runtimeId}`)
    expect(resumed.returnTo).toBe('/note/note-paused-1')
    expect(navigate).toHaveBeenCalledWith(`/run/${resumed.runtimeId}`, undefined)
    expect(getLiveRunCheckpoint()).toBeNull()
    expect(getHaltedRun()).toBeNull()

    const staged = pendingRuntimes.get(resumed.runtimeId)
    expect(staged?.resumeSessionId).toBe('sess-paused-old')
    expect(staged?.supersedesSessionId).toBeUndefined()
    expect(staged?.resumeElapsedMs).toBe(90_000)
    expect(staged?.resumeStatus).toBe('paused')
    expect(staged?.resumeAdvanceCount).toBe(2)
    expect(staged?.resumeStepDurationsMs).toEqual([30_000, 60_000])
    expect(staged?.resumeStepActualReps).toEqual({ '0:0': 5, '1:0': 10 })
    expect(staged?.returnTo).toBe('/note/note-paused-1')
  })
})
