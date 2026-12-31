/**
 * launchWorkoutRun — Canonical workout execution launcher for `/run/:runtimeId`.
 *
 * Unifies workout launch across catalog notes, user notes, notebooks, journal
 * schedules, and resumed halted-run checkpoints so EVERY workout navigates
 * cleanly to `/run/:runtimeId` with a sanitized `returnTo` restoration path
 * (never looping back to a stale `/run/*` URL).
 */

import { v7 as uuidv7 } from 'uuid'
import type { NavigateOptions } from 'react-router-dom'
import { createParser } from '@bitcobblers/wod-wiki-engine'
import { noteRefToPath, parseNoteId } from '@/lib/noteIdentity'
import type { ScriptBlock } from '@/components/Editor/types'
import type { CapturedRun } from '@/services/runCapture'
import type { SaveNoteInput } from '@/services/persistence'
import type { ResultOrigin } from '@/types/storage'
import {
  clearHaltedRun,
  clearLiveRunCheckpoint,
  pendingRuntimes,
  type LiveRunCheckpoint,
  type PendingRuntime,
} from '@/stores/activeRunStore'
import { clearPendingUnloadResult } from '@/services/resultRecorder'
import { runPath } from './routes'

type RunNavigateFn = (to: string, options?: NavigateOptions) => void | Promise<void>

const RUN_ROUTE_RE = /^\/run(?:\/|$|\?)/

/**
 * Resolve a safe non-`/run` restoration path so closing or leaving `/run/:id`
 * always returns the athlete to a real destination route.
 */
export function resolveRunReturnTo(
  explicitReturnTo?: string | null,
  noteId?: string | null,
): string {
  const candidate = explicitReturnTo?.trim()
  if (candidate && candidate.startsWith('/') && !RUN_ROUTE_RE.test(candidate)) {
    return candidate
  }
  if (typeof window !== 'undefined' && window.location?.pathname) {
    const current = `${window.location.pathname}${window.location.search ?? ''}`
    if (current.startsWith('/') && !RUN_ROUTE_RE.test(current)) {
      return current
    }
  }
  if (noteId && noteId.trim()) {
    return noteRefToPath(parseNoteId(noteId))
  }
  return '/'
}

interface LaunchWorkoutRunOptions {
  block: ScriptBlock
  noteId: string
  navigate: RunNavigateFn
  runtimeId?: string
  captured?: CapturedRun
  snapshot?: SaveNoteInput
  origin?: ResultOrigin
  returnTo?: string | null
  scheduleItemId?: string
  sessionDate?: string
  resumeElapsedMs?: number
  resumeStartedAt?: number
  resumeStatus?: 'running' | 'paused'
  resumeAdvanceCount?: number
  resumeStepDurationsMs?: number[]
  resumeStepActualReps?: Record<string, number>
  supersedesSessionId?: string
  resumeSessionId?: string
  replace?: boolean
}

interface LaunchWorkoutRunResult {
  runtimeId: string
  path: string
  returnTo: string
  pending: PendingRuntime
}

/**
 * Stage a workout runtime in `pendingRuntimes` and navigate to `/run/:runtimeId`.
 */
export function launchWorkoutRun(options: LaunchWorkoutRunOptions): LaunchWorkoutRunResult {
  const runtimeId = options.runtimeId ?? options.captured?.session.id ?? uuidv7()
  const returnTo = resolveRunReturnTo(options.returnTo, options.noteId)

  const pending: PendingRuntime = {
    block: options.block,
    noteId: options.noteId,
    returnTo,
    ...(options.captured ? { captured: options.captured } : {}),
    ...(options.snapshot ? { snapshot: options.snapshot } : {}),
    ...(options.origin ? { origin: options.origin } : {}),
    ...(options.scheduleItemId ? { scheduleItemId: options.scheduleItemId } : {}),
    ...(options.sessionDate ? { sessionDate: options.sessionDate } : {}),
    ...(typeof options.resumeElapsedMs === 'number' && options.resumeElapsedMs > 0
      ? { resumeElapsedMs: options.resumeElapsedMs }
      : {}),
    ...(typeof options.resumeStartedAt === 'number' && options.resumeStartedAt > 0
      ? { resumeStartedAt: options.resumeStartedAt }
      : {}),
    ...(options.resumeStatus ? { resumeStatus: options.resumeStatus } : {}),
    ...(typeof options.resumeAdvanceCount === 'number' && options.resumeAdvanceCount > 0
      ? { resumeAdvanceCount: options.resumeAdvanceCount }
      : {}),
    ...(options.resumeStepDurationsMs && options.resumeStepDurationsMs.length > 0
      ? { resumeStepDurationsMs: options.resumeStepDurationsMs }
      : {}),
    ...(options.resumeStepActualReps && Object.keys(options.resumeStepActualReps).length > 0
      ? { resumeStepActualReps: options.resumeStepActualReps }
      : {}),
    ...(options.supersedesSessionId ? { supersedesSessionId: options.supersedesSessionId } : {}),
    ...(options.resumeSessionId ? { resumeSessionId: options.resumeSessionId } : {}),
  }

  pendingRuntimes.set(runtimeId, pending)
  const path = runPath(runtimeId)
  void options.navigate(path, options.replace ? { replace: true } : undefined)

  return { runtimeId, path, returnTo, pending }
}

interface LaunchCapturedRunOptions {
  returnTo?: string | null
  origin?: ResultOrigin
  scheduleItemId?: string
  sessionDate?: string
  replace?: boolean
}

/**
 * Convenience launcher for callers that already produced a `CapturedRun`
 * (via `draft.captureForRun`, `captureStoredRun`, or `captureRun`).
 */
export function launchCapturedWorkoutRun(
  captured: CapturedRun,
  navigate: RunNavigateFn,
  options: LaunchCapturedRunOptions = {},
): LaunchWorkoutRunResult {
  return launchWorkoutRun({
    runtimeId: captured.session.id,
    block: captured.block,
    noteId: captured.note.id,
    captured,
    navigate,
    returnTo: options.returnTo,
    origin: options.origin ?? captured.session.origin,
    scheduleItemId: options.scheduleItemId ?? captured.session.scheduleItemId,
    sessionDate: options.sessionDate ?? captured.session.sessionDate,
    replace: options.replace,
  })
}

/**
 * Resume an interrupted or paused `LiveRunCheckpoint` on a fresh route
 * runtime ID while continuing under the checkpoint's SAME session/result ID
 * (`resumeSessionId`), preserving elapsed time, step cursor, and committed rep
 * overrides (WW-348 / WW-349: one logical run keeps one session row).
 */
export function launchResumedCheckpointRun(
  cp: LiveRunCheckpoint,
  navigate: RunNavigateFn,
  options: {
    returnTo?: string | null
    replace?: boolean
    tags?: NonNullable<Parameters<typeof createParser>[0]>['tags']
    references?: NonNullable<Parameters<typeof createParser>[0]>['references']
  } = {},
): LaunchWorkoutRunResult {
  const content = cp.blockContent ?? ''
  const parserOpts =
    options.tags || options.references
      ? {
          ...(options.tags ? { tags: options.tags } : {}),
          ...(options.references ? { references: options.references } : {}),
        }
      : undefined
  const block: ScriptBlock = {
    id: cp.blockId,
    dialect: (cp.blockDialect as ScriptBlock['dialect']) ?? 'time',
    startLine: 0,
    endLine: Math.max(0, content.split('\n').length - 1),
    content,
    statements: content ? createParser(parserOpts).read(content).statements : [],
    state: 'idle',
    version: cp.blockVersion ?? 1,
    createdAt: cp.startedAt,
    widgetIds: {},
    ...(cp.blockContentId ? { contentId: cp.blockContentId } : {}),
    ...(cp.blockSport ? { sport: cp.blockSport } : {}),
  }

  // Route gets its own runtime ID, but result persistence reuses cp.sessionId
  // (re-opened in place) so resuming never orphans the flushed partial row.
  const nextRuntimeId = uuidv7()
  clearLiveRunCheckpoint(cp.sessionId)
  clearHaltedRun(cp.sessionId)
  clearPendingUnloadResult(cp.sessionId)

  return launchWorkoutRun({
    runtimeId: nextRuntimeId,
    block,
    noteId: cp.noteId ?? '',
    navigate,
    returnTo: resolveRunReturnTo(options.returnTo ?? cp.returnTo, cp.noteId),
    resumeElapsedMs: cp.elapsedMs,
    resumeStartedAt: cp.startedAt,
    resumeStatus: cp.status,
    resumeAdvanceCount: cp.advanceCount,
    resumeStepDurationsMs: cp.stepDurationsMs,
    resumeStepActualReps: cp.stepActualReps,
    resumeSessionId: cp.sessionId,
    replace: options.replace,
  })
}
