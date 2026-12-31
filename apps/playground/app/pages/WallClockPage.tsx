/**
 * WallClockPage — /run/:runtimeId
 *
 * Runs a workout from a pending runtime stored in the in-memory pendingRuntimes
 * map. On completion the result is persisted to IndexedDB and the user is
 * redirected to the review page.
 *
 * Includes:
 * - Active-run navigation guard (intercepts Browser Back / mobile back-swipe
 *   via `popstate` + tab close/refresh via `beforeunload` when actively running,
 *   offering "Keep timing" vs "Pause & leave" so the global resume bar picks up
 *   the paused session cleanly).
 * - Non-stopping in-run Workout Notes / Cue sheet so athletes can inspect
 *   movement cues, the workout script, and recent sessions without pausing.
 */

import { useRef, useEffect, useCallback, useMemo, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Clock, FileQuestion, FileText, Home, PauseCircle, X } from 'lucide-react'
import { v7 as uuidv7 } from 'uuid'
import { formatDurationMMSS, KNOWN_SECTION_WIDGETS, parseDocumentSections } from '@bitcobblers/wod-wiki-core'
import { createParser, type IScriptRuntime } from '@bitcobblers/wod-wiki-engine'
import { deleteSessionFromStorage } from '@bitcobblers/wod-wiki-engine/agent'
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  DialogFooter,
  DialogHeader,
  Drawer,
  DrawerBackdrop,
  DrawerClose,
  DrawerContent,
  DrawerTitle,
} from '@bitcobblers/wod-wiki-ui/primitives'
import { sessionDetailPath } from '../lib/routes'
import { resolveRunReturnTo } from '../lib/launchWorkoutRun'
import { FullscreenTimer } from '@/components/organisms/review/FullscreenTimer'
import {
  HaltedRunNotice,
  hasMatchingHaltedRunOrCheckpoint,
} from '@/components/organisms/editor/RuntimeTimerPanel'
import { getScopedTagIndex, getSharedReferenceIndex } from '@/app/editor/noteEditorServices'
import { playgroundRecorder } from '@/services/resultRecorder'
import { toast } from '@/hooks/use-toast'
import {
  clearHaltedRun,
  clearLiveRunCheckpoint,
  getHaltedRun,
  getLiveRunCheckpoint,
  saveLiveRunCheckpoint,
  useActiveRunStore,
  type LiveRunCheckpoint,
} from '@/stores/activeRunStore'
import { clearParkedRun, parkRun, peekParkedRun, pendingRuntimes, takeParkedRun, type PendingRuntime } from '../runtimeStore'
import type { ScriptBlock, Sessions } from '@/components/Editor/types'
import type { Session } from '@/types/storage'
import { captureRun, captureStoredRun, type CapturedRun } from '@/services/runCapture'
import { storageService } from '@/services/storage'
import { getHostActor } from '@/services/hostRuntime'
import { IndexedDBContentProvider } from '@/services/content/IndexedDBContentProvider'
import { notifyScheduleChanged } from '../services/journalSchedule'
import { TEST_IDS } from '@/lib/testIds'
import { sessionQueryFence, sessionQueryWql } from '@bitcobblers/wod-wiki-ui/extensions'

async function injectSessionQueryIntoNote(noteId: string, blockId: string, resultId: string): Promise<void> {
  const note = await storageService.getNote(noteId)
  if (!note) return
  // Never mutate a shared note owned by another principal.
  const hostActor = getHostActor()
  if (hostActor && note.ownerId && note.ownerId !== hostActor.actorId) return
  // ADR 0009: Never inject query fences into feed/pinned/Notebook workout recipes —
  // only standalone unfiled Journal or Playground scratchpads receive inline queries.
  const isNotebookRecipe =
    note.feedOrigin === 'feed' ||
    note.retention === 'schedule-pinned' ||
    note.retention === 'session-pinned' ||
    (Array.isArray(note.notebookIds) && note.notebookIds.length > 0 && note.type !== 'journal' && note.type !== 'playground')
  if (isNotebookRecipe) return
  const wql = sessionQueryWql(resultId)
  if (note.rawContent.includes(wql)) return
  const block = Object.values(note.blocks ?? {}).find(b => b.id === blockId)
  if (!block || block.to == null) return
  const newContent = `${note.rawContent.slice(0, block.to)}\n\n${sessionQueryFence(resultId)}${note.rawContent.slice(block.to)}`
  const provider = new IndexedDBContentProvider()
  await provider.updateRecord(note.id, { rawContent: newContent, expectedSourceRevision: note.sourceRevision })
}

/**
 * Strip YAML frontmatter and fenced code blocks from raw Markdown so the
 * in-run Cue / Notes sheet surfaces clean prose cues & scaling notes.
 */
function extractNoteProseCues(rawMarkdown?: string, noteTitle?: string): string {
  if (!rawMarkdown) return ''
  let text = rawMarkdown.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '')
  text = text.replace(/```[\s\S]*?```/g, '')
  text = text.replace(/\n{3,}/g, '\n\n').trim()
  if (noteTitle) {
    const escaped = noteTitle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    text = text.replace(new RegExp(`^#\\s+${escaped}\\s*(?:\\r?\\n|$)`, 'i'), '').trim()
  }
  return text
}

function formatSessionDateShort(session: Session): string {
  if (session.sessionDate) return session.sessionDate
  const ts = session.endTime || session.createdAt
  if (typeof ts === 'number' && Number.isFinite(ts) && ts > 0) {
    return new Date(ts).toISOString().slice(0, 10)
  }
  return ''
}

interface InitialWallClockRun {
  pending: PendingRuntime | undefined
  adoptedRuntime: IScriptRuntime | null
  restoredCheckpoint?: LiveRunCheckpoint
}

function resolveInitialWallClockRun(runtimeId: string | undefined): InitialWallClockRun {
  if (!runtimeId) return { pending: undefined, adoptedRuntime: null }
  const direct = pendingRuntimes.get(runtimeId)
  if (direct) return { pending: direct, adoptedRuntime: null }
  const parked = peekParkedRun(runtimeId)
  if (parked) {
    return {
      pending: {
        block: parked.block,
        noteId: parked.noteId,
        captured: parked.captured,
        origin: parked.origin,
        returnTo: parked.returnTo,
        scheduleItemId: parked.scheduleItemId,
        sessionDate: parked.sessionDate,
      },
      adoptedRuntime: parked.runtime,
    }
  }

  // Cold reload of /run/:runtimeId with a matching LiveRunCheckpoint (WW-348):
  // Hydrate the paused timer directly in-place with the exact elapsed time and
  // movement cursor instead of stranding the user on the !pending interstitial.
  // Reuse checkpoint.sessionId (it already equals runtimeId) and drop any halted
  // marker so no partial-reload banner shows while the run is live (WW-349).
  const checkpoint = getLiveRunCheckpoint()
  if (checkpoint && checkpoint.blockContent && checkpoint.sessionId === runtimeId) {
    clearHaltedRun(checkpoint.sessionId)
    const references = getSharedReferenceIndex()
    const statements =
      createParser({
        ...(references ? { references } : {}),
      }).read(checkpoint.blockContent, checkpoint.blockSport).statements ?? []
    const scriptBlock: ScriptBlock = {
      id: checkpoint.blockId,
      contentId: checkpoint.blockContentId,
      dialect: (checkpoint.blockDialect as ScriptBlock['dialect']) ?? 'time',
      sport: checkpoint.blockSport,
      startLine: 0,
      endLine: Math.max(0, checkpoint.blockContent.split(/\r?\n/).length - 1),
      content: checkpoint.blockContent,
      statements,
      state: 'idle',
      version: checkpoint.blockVersion,
      createdAt: checkpoint.startedAt || checkpoint.lastCheckpointAt,
      widgetIds: {},
    }
    return {
      pending: {
        block: scriptBlock,
        noteId: checkpoint.noteId ?? '',
        returnTo: checkpoint.returnTo,
        resumeElapsedMs: checkpoint.elapsedMs,
        resumeStartedAt: checkpoint.startedAt,
        resumeAdvanceCount: checkpoint.advanceCount,
        resumeStepActualReps: checkpoint.stepActualReps,
        resumeStepDurationsMs: checkpoint.stepDurationsMs,
        resumeStatus: 'paused',
      },
      adoptedRuntime: null,
      restoredCheckpoint: checkpoint,
    }
  }

  return { pending: undefined, adoptedRuntime: null }
}

export function WallClockPage() {
  const { runtimeId } = useParams<{ runtimeId: string }>()
  return <WallClockRouteView key={runtimeId ?? 'missing'} runtimeId={runtimeId} />
}

function WallClockRouteView({ runtimeId }: { runtimeId: string | undefined }) {
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const [initial] = useState<InitialWallClockRun>(() => resolveInitialWallClockRun(runtimeId))
  const pendingRef = useRef<PendingRuntime | undefined>(initial.pending)
  const coldNoteParam = searchParams.get('note')
  const coldBlockParam = searchParams.get('block')
  const [coldLoading, setColdLoading] = useState<boolean>(() => !initial.pending && Boolean(coldNoteParam))
  const [coldBootPending, setColdBootPending] = useState<PendingRuntime | undefined>(undefined)
  const captureRef = useRef<CapturedRun | null>(initial.pending?.captured ?? null)
  // Effective result ID for this run — starts as `pending.resumeSessionId ?? runtimeId`.
  // An unfinished partial/in-progress row under that ID is re-opened in place
  // (WW-348/349); only an already-completed session branches to a new UUID (Retry).
  const initialResultId = initial.pending?.resumeSessionId ?? runtimeId
  const [effectiveResultId, setEffectiveResultId] = useState<string | undefined>(initialResultId)
  const effectiveResultIdRef = useRef<string | undefined>(initialResultId)
  const supersededSessionIdRef = useRef<string | undefined>(initial.pending?.supersedesSessionId)
  const [hydratedNoteMeta, setHydratedNoteMeta] = useState<{
    title?: string
    sessionDate?: string
    rawContent?: string
  } | null>(null)
  const [recentSessions, setRecentSessions] = useState<Session[]>([])
  // Flips true once the run completes or is explicitly closed so unmount
  // disposes finished runtimes instead of parking them for Back/Forward resume.
  const discardRunRef = useRef(false)
  // Active-run navigation guard state
  const allowLeaveRef = useRef(false)
  const guardPushedRef = useRef(false)
  const [leaveGuardOpen, setLeaveGuardOpen] = useState(false)
  // Non-stopping in-run Cue / Notes slide-over state
  const [cueSheetOpen, setCueSheetOpen] = useState(false)

  const executionStatus = useActiveRunStore((state) => state.execution.status)
  const haltedRun = useActiveRunStore((state) => state.haltedRun)
  const liveCheckpoint = useActiveRunStore((state) => state.liveCheckpoint)
  const activeStoreRuntime = useActiveRunStore((state) => state.runtime)

  useEffect(() => {
    if (pendingRef.current || !coldNoteParam || !runtimeId) {
      setColdLoading(false)
      return
    }
    let cancelled = false
    setColdLoading(true)
    storageService
      .getNote(coldNoteParam)
      .then((note) => {
        if (cancelled) return
        if (!note) {
          setColdLoading(false)
          return
        }
        const blocks = Object.values(note.blocks ?? {}).filter((b) => b.kind === 'wod')
        const target = coldBlockParam ? blocks.find((b) => b.id === coldBlockParam) : blocks[0]
        if (!target) {
          setColdLoading(false)
          return
        }
        const slice = note.rawContent.slice(target.from, target.to)
        const sec = parseDocumentSections(slice, { registeredWidgets: KNOWN_SECTION_WIDGETS })[0]
        const body = sec?.scriptBlock?.content ?? slice
        const references = getSharedReferenceIndex();
        const tags = getScopedTagIndex(note.notebookId);
        const statements = createParser({
          tags,
          ...(references ? { references } : {}),
        }).read(body, target.sport).statements ?? []
        const scriptBlock: ScriptBlock = {
          id: target.id,
          contentId: sec?.scriptBlock?.contentId,
          dialect: target.dialect ?? 'time',
          sport: target.sport,
          startLine: 0,
          endLine: Math.max(0, slice.split(/\r?\n/).length - 1),
          content: body,
          statements,
          state: 'idle',
          version: target.version,
          createdAt: note.createdAt,
          widgetIds: {},
        }
        const recovered: PendingRuntime = {
          block: scriptBlock,
          noteId: note.id,
        }
        pendingRef.current = recovered
        setColdBootPending(recovered)
        setColdLoading(false)
      })
      .catch(() => {
        if (!cancelled) setColdLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [coldNoteParam, coldBlockParam, runtimeId])

  const prepareRun = useCallback(async () => {
    const pending = pendingRef.current
    if (!pending || !runtimeId) throw new Error('The pending workout is unavailable.')
    if (pending.captured) {
      captureRef.current = pending.captured
      return pending.captured.block
    }
    let targetResultId = effectiveResultIdRef.current ?? pending.resumeSessionId ?? runtimeId
    if (!captureRef.current) {
      // Re-open an unfinished partial/in-progress session under the SAME id so
      // reload recovery never forks one logical run into multiple rows; only a
      // completed session (Retry) branches to a fresh continuation UUID.
      const existing = await storageService.getSessionById(targetResultId).catch(() => undefined)
      if (existing && (existing.completed || existing.status === 'completed')) {
        if (!supersededSessionIdRef.current) {
          supersededSessionIdRef.current = targetResultId
        }
        targetResultId = uuidv7()
        effectiveResultIdRef.current = targetResultId
        setEffectiveResultId(targetResultId)
      } else if (existing) {
        clearHaltedRun(targetResultId)
        await storageService
          .saveSession({ ...existing, status: 'in-progress', completed: false })
          .catch(() => undefined)
      }
      captureRef.current = pending.snapshot
        ? await captureRun(pending.snapshot, pending.block, targetResultId, pending.origin, undefined, {
            deferPersist: true,
            ...(pending.scheduleItemId ? { scheduleItemId: pending.scheduleItemId } : {}),
            ...(pending.sessionDate ? { sessionDate: pending.sessionDate } : {}),
          })
        : await captureStoredRun(pending.noteId, pending.block, targetResultId, pending.origin, {
            deferPersist: true,
            ...(pending.scheduleItemId ? { scheduleItemId: pending.scheduleItemId } : {}),
            ...(pending.sessionDate ? { sessionDate: pending.sessionDate } : {}),
          })
    }
    return captureRef.current.block
  }, [runtimeId])

  // Consume from the pending store on mount so it doesn't leak
  useEffect(() => {
    if (runtimeId) pendingRuntimes.delete(runtimeId)
  }, [runtimeId])

  const pending = initial.pending ?? coldBootPending
  const safeReturnTo = useMemo(
    () => resolveRunReturnTo(pending?.returnTo, pending?.noteId),
    [pending?.returnTo, pending?.noteId],
  )

  useEffect(() => {
    const targetNoteId = pending?.noteId
    if (!targetNoteId) {
      setHydratedNoteMeta(null)
      setRecentSessions([])
      return
    }
    let cancelled = false
    storageService
      .getNote(targetNoteId)
      .then((note) => {
        if (cancelled || !note) return
        const ts = note.date
        const sessionDate =
          typeof ts === 'number' && Number.isFinite(ts)
            ? new Date(ts).toISOString().slice(0, 10)
            : undefined
        setHydratedNoteMeta({
          ...(note.title ? { title: note.title } : {}),
          ...(sessionDate ? { sessionDate } : {}),
          ...(note.rawContent ? { rawContent: note.rawContent } : {}),
        })
      })
      .catch(() => {})

    storageService
      .getSessionsForNote(targetNoteId)
      .then((sessions) => {
        if (cancelled) return
        const completed = sessions
          .filter((s) => s.completed && s.id !== runtimeId && s.id !== effectiveResultIdRef.current)
          .sort((a, b) => (b.endTime || b.createdAt || 0) - (a.endTime || a.createdAt || 0))
          .slice(0, 3)
        setRecentSessions(completed)
      })
      .catch(() => {})

    return () => {
      cancelled = true
    }
  }, [pending?.noteId, runtimeId])

  // The run reached natural completion — its review/queue dismissal routes to
  // the session detail (navigation is deferred until the overlay closes so
  // the post-run queue can run).
  const completedRef = useRef(false)

  // Non-blocking acknowledgement for in-place checkpoint hydration (WW-349).
  const restoreAckRef = useRef(false)
  useEffect(() => {
    const checkpoint = initial.restoredCheckpoint
    if (!checkpoint || restoreAckRef.current) return
    restoreAckRef.current = true
    clearHaltedRun(checkpoint.sessionId)
    toast({ title: `Restored from reload · paused at ${formatDurationMMSS(checkpoint.elapsedMs)}` })
  }, [initial])

  // Pause clock keyboard shortcuts while either the leave-guard dialog or the
  // non-stopping Cue/Notes drawer is open so Enter/Space/Escape act on the overlay.
  useEffect(() => {
    if (typeof document === 'undefined') return
    if (leaveGuardOpen) {
      document.body.dataset.clockModal = 'leave-guard'
      return () => {
        if (document.body.dataset.clockModal === 'leave-guard') {
          delete document.body.dataset.clockModal
        }
      }
    }
    if (cueSheetOpen) {
      document.body.dataset.clockModal = 'cue-sheet'
      return () => {
        if (document.body.dataset.clockModal === 'cue-sheet') {
          delete document.body.dataset.clockModal
        }
      }
    }
    return undefined
  }, [leaveGuardOpen, cueSheetOpen])

  // ── Active-Run Navigation Guard (Browser Back / back-swipe + tab close) ──
  // Guard both running AND paused in-progress runs (WW-349) so leaving or
  // reloading mid-workout always prompts before abandoning the live clock.
  const isRunningGuardActive =
    Boolean(pending) &&
    (executionStatus === 'running' || executionStatus === 'paused') &&
    !completedRef.current &&
    !discardRunRef.current

  useEffect(() => {
    if (!isRunningGuardActive || typeof window === 'undefined') return

    // Push a lightweight sentinel history entry on `/run/*` so Browser Back or
    // mobile edge back-swipe pops the sentinel instead of leaving the route.
    const isRunUrl = /^\/run(?:\/|$)/.test(window.location.pathname)
    if (isRunUrl && !guardPushedRef.current && typeof window.history?.pushState === 'function') {
      const prevState =
        window.history.state && typeof window.history.state === 'object'
          ? (window.history.state as Record<string, unknown>)
          : {}
      window.history.pushState(
        { ...prevState, __wodRunGuard: runtimeId ?? 'active' },
        '',
        window.location.href,
      )
      guardPushedRef.current = true
    }

    const onPopState = (event: PopStateEvent) => {
      if (allowLeaveRef.current || completedRef.current || discardRunRef.current) return
      event.stopImmediatePropagation()
      if (isRunUrl && typeof window.history?.pushState === 'function') {
        const prevState =
          window.history.state && typeof window.history.state === 'object'
            ? (window.history.state as Record<string, unknown>)
            : {}
        window.history.pushState(
          { ...prevState, __wodRunGuard: runtimeId ?? 'active' },
          '',
          window.location.href,
        )
        guardPushedRef.current = true
      }
      setCueSheetOpen(false)
      setLeaveGuardOpen(true)
    }

    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (allowLeaveRef.current || completedRef.current || discardRunRef.current) return
      event.preventDefault()
      event.returnValue = ''
    }

    // Capture phase ensures our guard intercepts before React Router's bubble listener.
    window.addEventListener('popstate', onPopState, true)
    window.addEventListener('beforeunload', onBeforeUnload)

    return () => {
      window.removeEventListener('popstate', onPopState, true)
      window.removeEventListener('beforeunload', onBeforeUnload)
    }
  }, [isRunningGuardActive, runtimeId])

  const handleComplete = useCallback(
    (_blockId: string, results: Sessions | undefined): Promise<unknown> => {
      // Surfaced, not silent — the overlay awaits this and offers Retry.
      if (!results || !runtimeId || !pending) {
        return Promise.reject(new Error('Run cannot be saved — its session data or runtime id is missing.'))
      }
      const saveResultId = effectiveResultIdRef.current ?? runtimeId
      completedRef.current = results.completed
      return playgroundRecorder.record({
        runBlock: pending.block,
        blockId: pending.block.id,
        noteId: pending.noteId,
        resultId: saveResultId,
        ...(pending.block.content ? { blockContent: pending.block.content } : {}),
        ...(pending.block.dialect ? { blockDialect: pending.block.dialect } : {}),
        ...(pending.block.sport ? { blockSport: pending.block.sport } : {}),
        data: results,
        createdAt: results.endTime || Date.now(),
        ...(pending.origin ? { origin: pending.origin } : {}),
        ...(pending.scheduleItemId ? { scheduleItemId: pending.scheduleItemId } : {}),
        ...(pending.sessionDate ? { sessionDate: pending.sessionDate } : {}),
      }).then(async () => {
        notifyScheduleChanged()
        discardRunRef.current = true
        allowLeaveRef.current = true
        clearParkedRun(runtimeId)
        clearHaltedRun(saveResultId)
        const supersededId = supersededSessionIdRef.current
        if (supersededId && supersededId !== saveResultId) {
          supersededSessionIdRef.current = undefined
          clearHaltedRun(supersededId)
          clearLiveRunCheckpoint(supersededId)
          await deleteSessionFromStorage(storageService.storage, supersededId).catch(() => {})
        }
        if (results.completed) {
          try {
            await injectSessionQueryIntoNote(pending.noteId, pending.block.id, saveResultId)
          } catch {
            // Best-effort post-run query injection
          }
          // No eager navigation here: the overlay keeps control through the
          // post-run actuals queue + review; handleClose routes on dismissal.
        }
      })
    },
    [runtimeId, pending],
  )

  const handleClose = useCallback(() => {
    discardRunRef.current = true
    allowLeaveRef.current = true
    guardPushedRef.current = false
    setLeaveGuardOpen(false)
    setCueSheetOpen(false)
    if (runtimeId) clearParkedRun(runtimeId)
    if (!pending) {
      void navigate('/', { replace: true })
      return
    }
    // A completed run's review/queue has been dismissed — the deferred
    // destination is the session detail page.
    if (completedRef.current && (effectiveResultIdRef.current ?? runtimeId)) {
      void navigate(sessionDetailPath((effectiveResultIdRef.current ?? runtimeId)!), { replace: true })
      return
    }
    void navigate(safeReturnTo, { replace: true })
  }, [runtimeId, pending, safeReturnTo, navigate])

  const handlePauseAndLeave = useCallback(() => {
    allowLeaveRef.current = true
    discardRunRef.current = true
    guardPushedRef.current = false
    setLeaveGuardOpen(false)
    setCueSheetOpen(false)

    const store = useActiveRunStore.getState()
    const saved = store.pauseAndCheckpointActiveRun?.(safeReturnTo) ?? null
    if (!saved && pending) {
      const now = Date.now()
      const exec = store.execution
      saveLiveRunCheckpoint({
        sessionId: effectiveResultIdRef.current ?? runtimeId ?? pending.block.id,
        ...(pending.noteId ? { noteId: pending.noteId } : {}),
        blockId: pending.block.id,
        ...(typeof pending.block.version === 'number' ? { blockVersion: pending.block.version } : {}),
        ...(pending.block.contentId ? { blockContentId: pending.block.contentId } : {}),
        ...(pending.block.content ? { blockContent: pending.block.content } : {}),
        ...(pending.block.dialect ? { blockDialect: pending.block.dialect } : {}),
        ...(pending.block.sport ? { blockSport: pending.block.sport } : {}),
        workoutTitle: pending.captured?.note.title ?? hydratedNoteMeta?.title ?? pending.block.label ?? 'Workout',
        startedAt: exec.startTime ?? now - Math.max(0, exec.elapsedTime),
        lastCheckpointAt: now,
        elapsedMs: Math.max(0, exec.elapsedTime),
        status: 'paused',
        stepCount: exec.stepCount,
        returnTo: safeReturnTo,
      })
      store.setActiveSessionMeta(null, null)
      store.setRuntime(null)
    }

    if (runtimeId) clearParkedRun(runtimeId)
    void navigate(safeReturnTo, { replace: true })
  }, [pending, hydratedNoteMeta?.title, runtimeId, safeReturnTo, navigate])

  const handlePark = useCallback((runtime: IScriptRuntime) => {
    const activePending = pendingRef.current
    if (!runtimeId || !activePending || discardRunRef.current) {
      if (useActiveRunStore.getState().runtime === runtime) {
        useActiveRunStore.getState().setRuntime(null)
      }
      runtime.dispose()
      return
    }
    parkRun({
      runtimeId,
      block: activePending.block,
      noteId: activePending.noteId,
      captured: captureRef.current ?? activePending.captured,
      origin: activePending.origin,
      returnTo: resolveRunReturnTo(activePending.returnTo, activePending.noteId),
      scheduleItemId: activePending.scheduleItemId,
      sessionDate: activePending.sessionDate,
      runtime,
    })
  }, [runtimeId])

  const handleRuntimeReady = useCallback((runtime: IScriptRuntime) => {
    if (!runtimeId) return
    const stale = takeParkedRun(runtimeId)
    if (stale && stale.runtime !== runtime) stale.runtime.dispose()
  }, [runtimeId])

  const resolvedNoteTitle = pending?.captured?.note.title ?? hydratedNoteMeta?.title
  const noteContent = pending?.captured?.note.rawContent ?? pending?.snapshot?.rawContent ?? hydratedNoteMeta?.rawContent
  const noteProseCues = useMemo(
    () => extractNoteProseCues(noteContent, resolvedNoteTitle),
    [noteContent, resolvedNoteTitle],
  )

  if (coldLoading) {
    return (
      <main
        data-agent-status="loading"
        aria-busy={true}
        role="status"
        className="flex-1 flex items-center justify-center text-muted-foreground"
      >
        Preparing workout timer…
      </main>
    )
  }

  if (!pending) {
    const hasRecoveryNotice = hasMatchingHaltedRunOrCheckpoint({
      runtimeId,
      haltedRun: haltedRun ?? getHaltedRun(),
      liveCheckpoint: liveCheckpoint ?? getLiveRunCheckpoint(),
      activeRuntime: activeStoreRuntime,
    })
    return (
      <div className="h-full flex flex-col">
        <nav
          aria-label="Workout runner navigation"
          className="flex items-center gap-5 px-6 py-3 border-b bg-background"
        >
          <span className="text-sm font-semibold tracking-tight">WOD Wiki</span>
          <button
            type="button"
            data-testid="run-notfound-nav-home"
            onClick={() => navigate('/')}
            className="min-h-11 inline-flex items-center text-sm text-muted-foreground hover:text-foreground transition-colors"
          >
            Home
          </button>
          <button
            type="button"
            data-testid="run-notfound-nav-journal"
            onClick={() => navigate('/journal')}
            className="min-h-11 inline-flex items-center text-sm text-muted-foreground hover:text-foreground transition-colors"
          >
            Journal
          </button>
          <button
            type="button"
            data-testid="run-notfound-nav-notebooks"
            onClick={() => navigate('/notebooks')}
            className="min-h-11 inline-flex items-center text-sm text-muted-foreground hover:text-foreground transition-colors"
          >
            Notebooks
          </button>
        </nav>
        <main
          data-agent-status="ready"
          aria-busy={false}
          className="flex-1 flex flex-col items-center justify-center gap-6 p-8 text-center"
        >
          <HaltedRunNotice runtimeId={runtimeId} />
          {hasRecoveryNotice ? (
            <>
              <div className="flex items-center justify-center w-16 h-16 rounded-full bg-muted">
                <PauseCircle className="w-8 h-8 text-muted-foreground" />
              </div>
              <div className="space-y-2">
                <h1 className="text-2xl font-bold tracking-tight">Workout paused on reload</h1>
                <p className="text-muted-foreground max-w-sm">
                  Your progress was saved before reload. Use the actions above to view partial results or resume.
                </p>
              </div>
            </>
          ) : (
            <>
              <div className="flex items-center justify-center w-16 h-16 rounded-full bg-muted">
                <FileQuestion className="w-8 h-8 text-muted-foreground" />
              </div>
              <div className="space-y-2">
                <h1 className="text-2xl font-bold tracking-tight">Workout session not found</h1>
                <p className="text-muted-foreground max-w-sm">
                  Runtime not found. Please start the workout from the editor.
                </p>
              </div>
            </>
          )}
          <button
            type="button"
            data-testid="run-notfound-go-home"
            onClick={() => navigate('/')}
            className="min-h-11 inline-flex items-center gap-2 px-4 py-2 rounded-md bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 transition-colors"
          >
            <Home className="w-4 h-4" />
            Go home
          </button>
        </main>
      </div>
    )
  }

  const resolvedSessionDate = pending.sessionDate ?? hydratedNoteMeta?.sessionDate
  const attributionLabel = pending.scheduleItemId
    ? `Scheduled${resolvedSessionDate ? ` · ${resolvedSessionDate}` : ''}`
    : resolvedNoteTitle && resolvedSessionDate
      ? `${resolvedNoteTitle} · ${resolvedSessionDate}`
      : resolvedSessionDate
        ? `Logged for ${resolvedSessionDate}`
        : resolvedNoteTitle
          ? `${resolvedNoteTitle} · Today`
          : 'Ad-hoc · Today'

  const cueSheetTrigger = (
    <button
      type="button"
      data-testid={TEST_IDS.RUN_CUE_SHEET_TRIGGER}
      onClick={() => setCueSheetOpen(true)}
      aria-label="Workout notes and script"
      aria-expanded={cueSheetOpen}
      title="Workout notes and script (timer keeps running)"
      className="flex h-11 min-w-[44px] shrink-0 items-center justify-center gap-1.5 rounded-pill bg-muted/50 px-3 text-sm font-medium text-muted-foreground shadow-2xs transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
    >
      <FileText className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="hidden sm:inline">Notes</span>
    </button>
  )

  return (
    <main data-agent-status="ready" aria-busy={false} className="contents">
      <div
        data-testid={TEST_IDS.RUNNER_CONTEXT_PILL}
        className="pointer-events-none fixed left-1/2 top-2.5 z-50 max-w-[calc(100vw-1rem)] -translate-x-1/2 truncate rounded-full border border-border/70 bg-background/90 px-3 py-1 text-xs font-semibold text-foreground shadow-sm backdrop-blur-sm"
      >
        {attributionLabel}
      </div>
      <FullscreenTimer
        block={pending.block}
        noteContent={noteContent}
        prepareRun={prepareRun}
        onClose={handleClose}
        onCompleteWorkout={handleComplete}
        resultId={effectiveResultId ?? runtimeId}
        noteId={pending.noteId}
        returnTo={safeReturnTo}
        headerActions={cueSheetTrigger}
        autoStart
        initialElapsedMs={pending.resumeElapsedMs}
        initialStartedAt={pending.resumeStartedAt}
        initialResumeStatus={pending.resumeStatus}
        initialAdvanceCount={pending.resumeAdvanceCount}
        initialStepDurationsMs={pending.resumeStepDurationsMs}
        initialStepActualReps={pending.resumeStepActualReps}
        adoptRuntime={initial.adoptedRuntime}
        parkOnUnmount
        onPark={handlePark}
        onRuntimeReady={handleRuntimeReady}
      />

      {/* Mid-workout Browser Back / back-swipe confirmation guard */}
      {leaveGuardOpen && (
        <AlertDialog
          open
          onOpenChange={(nextOpen) => {
            if (!nextOpen) setLeaveGuardOpen(false)
          }}
        >
          <AlertDialogBackdrop />
          <AlertDialogContent
            data-testid={TEST_IDS.RUN_LEAVE_GUARD_DIALOG}
            className="max-w-md"
          >
            <DialogHeader>
              <AlertDialogTitle className="flex items-center gap-2 text-base font-semibold text-foreground">
                <PauseCircle className="h-5 w-5 shrink-0 text-warning" aria-hidden="true" />
                Workout timer is running
              </AlertDialogTitle>
              <AlertDialogDescription className="text-sm text-muted-foreground leading-relaxed">
                Leaving now will pause your workout clock. You can resume anytime from the paused workout banner.
              </AlertDialogDescription>
            </DialogHeader>
            <DialogFooter className="mt-2 gap-2">
              <AlertDialogClose
                autoFocus
                data-size="lg"
                data-testid={TEST_IDS.RUN_LEAVE_GUARD_KEEP}
                onClick={() => setLeaveGuardOpen(false)}
                className="min-h-11 min-w-11 bg-primary text-primary-foreground font-semibold hover:opacity-90"
              >
                Keep timing
              </AlertDialogClose>
              <AlertDialogClose
                value="confirm"
                data-variant="secondary"
                data-size="lg"
                data-testid={TEST_IDS.RUN_LEAVE_GUARD_PAUSE}
                onClick={handlePauseAndLeave}
                className="min-h-11 min-w-11"
              >
                Pause &amp; leave
              </AlertDialogClose>
            </DialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}

      {/* Non-stopping in-run Workout Notes / Cue Sheet */}
      {cueSheetOpen && (
        <Drawer
          side="end"
          open
          onOpenChange={(nextOpen) => {
            if (!nextOpen) setCueSheetOpen(false)
          }}
        >
          <DrawerBackdrop className="bg-background/60 backdrop-blur-xs" />
          <DrawerContent
            data-testid={TEST_IDS.RUN_CUE_SHEET}
            aria-label="Workout notes and script"
            className="flex h-dvh max-h-dvh w-full max-w-md flex-col gap-0 rounded-none border-l border-border bg-card p-0 text-card-foreground shadow-xl"
          >
            <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
              <div className="min-w-0">
                <DrawerTitle className="truncate text-base font-semibold text-foreground">
                  {resolvedNoteTitle || pending.block.label || 'Workout script'}
                </DrawerTitle>
                <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Clock className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
                  <span>{attributionLabel} · Timer keeps running</span>
                </p>
              </div>
              <DrawerClose
                aria-label="Close workout notes"
                data-testid={TEST_IDS.RUN_CUE_SHEET_CLOSE}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-border bg-background text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </DrawerClose>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4">
              <section aria-labelledby="run-cue-script-heading" className="space-y-2">
                <h2
                  id="run-cue-script-heading"
                  className="text-xs font-semibold uppercase tracking-[0.065em] text-muted-foreground"
                >
                  Workout script
                </h2>
                <pre className="overflow-x-auto whitespace-pre-wrap rounded-lg border border-border bg-background p-3 font-mono text-sm leading-relaxed text-foreground">
                  {pending.block.content || 'No workout statements.'}
                </pre>
              </section>

              {noteProseCues && (
                <section aria-labelledby="run-cue-notes-heading" className="space-y-2">
                  <h2
                    id="run-cue-notes-heading"
                    className="text-xs font-semibold uppercase tracking-[0.065em] text-muted-foreground"
                  >
                    Movement cues &amp; notes
                  </h2>
                  <div className="whitespace-pre-wrap rounded-lg border border-border bg-background p-3 text-sm leading-relaxed text-foreground">
                    {noteProseCues}
                  </div>
                </section>
              )}

              {recentSessions.length > 0 && (
                <section aria-labelledby="run-cue-history-heading" className="space-y-2">
                  <h2
                    id="run-cue-history-heading"
                    className="text-xs font-semibold uppercase tracking-[0.065em] text-muted-foreground"
                  >
                    Previous sessions
                  </h2>
                  <ul className="divide-y divide-border rounded-lg border border-border bg-background">
                    {recentSessions.map((sess) => {
                      const durationMs = sess.duration
                      const dateLabel = formatSessionDateShort(sess)
                      return (
                        <li
                          key={sess.id}
                          className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm"
                        >
                          <span className="truncate text-muted-foreground">
                            {dateLabel || 'Completed run'}
                          </span>
                          <span className="shrink-0 font-mono font-medium text-foreground tabular-nums">
                            {typeof durationMs === 'number' && durationMs > 0
                              ? formatDurationMMSS(durationMs)
                              : 'Logged'}
                          </span>
                        </li>
                      )
                    })}
                  </ul>
                </section>
              )}
            </div>

            <div className="shrink-0 border-t border-border bg-card p-3">
              <DrawerClose
                className="min-h-11 w-full rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90"
              >
                Back to timer
              </DrawerClose>
            </div>
          </DrawerContent>
        </Drawer>
      )}
    </main>
  )
}
