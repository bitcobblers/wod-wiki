/**
 * WorkoutEditorPage — /notebook/:slug/:item
 *
 * Wrapper that loads workout content via IndexedDB (or falls back to the
 * bundled MD file). Keeps ScriptBlock IDs stable across page loads so results
 * stay linked.
 */

import { useState, useMemo, useCallback, useEffect } from 'react'
import { formatDateHeader } from '@/lib/dateFormat'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { toast } from '@/hooks/use-toast'
import { EditorView } from '@codemirror/view'
import { v7 as uuidv7 } from 'uuid'
import { NoteEditor } from '@/components/organisms/editor/NoteEditor'
import { captureRun, captureStoredRun } from '@/services/runCapture';
import { JournalPageShell } from '@/panels/page-shells'
import type { ScriptBlock } from '@/components/Editor/types'
import type { Note, Session } from '@/types/storage'
import { CalendarCard } from '@/components/atoms/CalendarCard'
import { EditorDialog } from '@bitcobblers/wod-wiki-ui'
import { Button } from '@bitcobblers/wod-wiki-ui/primitives'
import { toNotebookId } from '@bitcobblers/wod-wiki-core'
import { parseRemoteNoteId } from '@bitcobblers/wod-wiki-engine'
import { notebookOriginOfItem } from '@bitcobblers/wod-wiki-wql'
import {
  ForkToMyNotesDialog,
  PublicationPill,
  WorkoutSessionsList,
  resolveOwnershipPresentation,
} from '@/components/molecules/PublicationPill'
import { TEST_IDS } from '@/lib/testIds'
import { feedSourceById } from '@/services/feed/feedSources'
import {
  lookupRemoteRecord,
  playgroundFeedCatalogStore,
  resolveRemoteWorkout,
  type ResolvedRemoteWorkout,
} from '@/services/feed/feedCatalog'
import { storageService } from '@/services/storage'
import { onResultSaved } from '@/services/resultRecorder'
import { Play, RefreshCw } from 'lucide-react'
import { usePlaygroundContent } from '../hooks/usePlaygroundContent'
import { pageId } from '../services/playgroundContent'
import { dayPath, notePath, notebookItemPath, notebookPath } from '../lib/routes'
import { launchCapturedWorkoutRun } from '../lib/launchWorkoutRun'
import { createJournalNoteFromWorkout } from '../services/journalWorkout'
import { PageActions } from './shared/PageActions'
import { useNotePageNav, type NoteHelpfulAction } from './shared/useNotePageNav'
import { NoteSourceSplitButton, buildProvenanceSection } from './shared/NoteSourceChrome'
import { feedPath } from '@/lib/routes'
import {
  NoteContextNav,
  isLazyBodyStale,
  needsLazyBodyHydration,
  noteOwnership,
  useNoteContextLinks,
} from './shared/noteContextLinks'
import { useScriptBlockCommands } from '../hooks/useScriptBlockCommands'
import { shareBlock, openBlockInPlayground } from '../services/openInPlayground'
import { useNav } from '../nav/NavContext'
import { ResponsiveActions } from '../nav/ResponsiveActions'
import { useNotebookDisplayTitle, useNotebookTitlesVersion } from '@/lib/notebookTitleStore'
import { useEnsureNotebookTitle } from '../hooks/useEnsureNotebookTitle'
import {
  INLINE_RUNTIME_CATEGORIES,
  NOTEBOOK_EXCLUDED_CATEGORIES,
  applyTimerBlockWithEditor,
} from './shared/pageUtils'

export interface WorkoutEditorPageProps {
  category: string
  name: string
  mdContent: string
  theme: string
  /**
   * Optional override for the run-button behavior.
   * - 'inline' opens the wall-clock popup in-place (useful for Storybook scenarios).
   * - 'journal' appends to the journal and navigates there (production default for collections).
   * When omitted, behavior is derived from the category.
   */
  runMode?: 'inline' | 'journal'
  /**
   * Strip non-runtime commands (Today, Schedule) from the WOD block action bar.
   * Useful in Storybook scenarios where journal persistence is out of scope.
   * Does not affect the production Playground pages.
   */
  hidePlanningCommands?: boolean
  onViewCreated?: (view: EditorView) => void
  onScrollToSection?: (id: string) => void
}

function slugifyNoteTitle(raw: string): string {
  return raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}

export function WorkoutEditorPage({
  category,
  name,
  mdContent,
  theme,
  runMode,
  hidePlanningCommands,
  onViewCreated,
}: WorkoutEditorPageProps) {
  const usePopup = runMode ? runMode === 'inline' : INLINE_RUNTIME_CATEGORIES.has(category)
  const isNotebookItem = !NOTEBOOK_EXCLUDED_CATEGORIES[category]
  const hasBundledContent = mdContent.trim().length > 0
  // Deep links to `/notebook/:slug/:target` (including `journal` / `playground`)
  // must resolve existing member notes instead of fabricating empty placeholder
  // notes in IndexedDB when no bundled markdown exists.
  const shouldResolveLocalNotebook = isNotebookItem || (!hasBundledContent && category !== 'canvas' && category !== 'syntax')
  const noteId = pageId(category, name)
  const navigate = useNavigate()
  const location = useLocation()
  const { openPeek, closePeek } = useNav()
  const [searchParams] = useSearchParams()
  const feedParam = searchParams.get('feed') ?? undefined
  const remoteParam = searchParams.get('remote') ?? undefined
  const [storedNote, setStoredNote] = useState<Note | null>(null)
  const [resolvedRemote, setResolvedRemote] = useState<ResolvedRemoteWorkout | null>(null)
  const [resolvingNote, setResolvingNote] = useState(shouldResolveLocalNotebook)
  const [remoteLoading, setRemoteLoading] = useState(false)
  const [remoteError, setRemoteError] = useState<string | null>(null)
  const [remoteRetryTick, setRemoteRetryTick] = useState(0)
  const [sessions, setSessions] = useState<Session[]>([])
  const [forkOpen, setForkOpen] = useState(false)
  // seedOnMount: never fabricate an empty ghost note in IndexedDB when a
  // deep link has no bundled markdown content (e.g. `/notebook/journal/my-workout`).
  const { content, loading, entryId, noteBlocks, sourceRevision, onIdentityChange, onSaved, error, onChange, onLineChange, onBlur, flush, committedSourceRevision } = usePlaygroundContent({ category, name, mdContent, seedOnMount: !isNotebookItem && hasBundledContent })

  useEffect(() => {
    if (!shouldResolveLocalNotebook) {
      setStoredNote(null)
      setResolvedRemote(null)
      setRemoteError(null)
      setRemoteLoading(false)
      setResolvingNote(false)
      return
    }
    let cancelled = false
    setResolvingNote(true)
    setStoredNote(null)
    setResolvedRemote(null)
    setRemoteError(null)
    const resolveLocalOrRemote = async () => {
      try {
        const decodedName = (() => {
          try { return decodeURIComponent(name) } catch { return name }
        })()
        const targetId = remoteParam ?? noteId
        const direct =
          (await storageService.getNote(targetId).catch(() => undefined)) ??
          (decodedName !== targetId ? await storageService.getNote(decodedName).catch(() => undefined) : undefined)
        if (cancelled) return
        let localMatch = direct
        if (!localMatch) {
          const allNotes = await storageService.getAllNotes().catch(() => [] as Note[])
          if (cancelled) return
          const nbId = toNotebookId(category)
          const nameLower = decodedName.toLowerCase()
          const nameSlug = slugifyNoteTitle(decodedName)
          const inNotebook = (n: Note): boolean =>
            n.notebookId === nbId ||
            Boolean(n.notebookIds?.includes(nbId)) ||
            (category === 'journal' && (n.type === 'journal' || !n.notebookId))
          localMatch = allNotes.find((n) =>
            (remoteParam && n.id === remoteParam) ||
            n.id === decodedName ||
            (n.sourceId === `notebook:${category}/${decodedName}`) ||
            (inNotebook(n) && (
              n.title?.toLowerCase() === nameLower ||
              (nameSlug.length > 0 && slugifyNoteTitle(n.title ?? '') === nameSlug)
            )),
          )
        }
        if (localMatch) {
          if (needsLazyBodyHydration(localMatch)) {
            setRemoteLoading(true)
            const feedIdForStub = feedParam ?? localMatch.feedSourceId
            const locator = feedIdForStub
              ? `remote:${feedIdForStub}:${localMatch.id}`
              : localMatch.id
            try {
              const res = await resolveRemoteWorkout(locator, {
                storage: storageService.storage,
                forceRefresh: isLazyBodyStale(localMatch),
                ...(feedIdForStub ? { feedId: feedIdForStub } : {}),
              })
              if (cancelled) return
              if (!res) {
                setRemoteError('This workout could not be fetched from its feed.')
              } else {
                setResolvedRemote(res)
                setStoredNote(res.note)
              }
            } catch (err) {
              if (!cancelled) {
                setRemoteError(err instanceof Error ? err.message : 'Unable to fetch workout from feed.')
              }
            } finally {
              if (!cancelled) setRemoteLoading(false)
            }
            return
          }
          setStoredNote(localMatch)
          setResolvedRemote(null)
          return
        }
        if (mdContent && mdContent.trim().length > 0) {
          return
        }
        if (!isNotebookItem) {
          return
        }
        const remoteCandidates = await playgroundFeedCatalogStore
          .getRemoteNotebookNotes(category, feedParam)
          .catch(() => [] as Note[])
        if (cancelled) return
        const matchedRemote = remoteCandidates.find((r) => {
          const parsed = parseRemoteNoteId(r.id)
          const uuid = parsed.isRemote ? parsed.uuid : r.id
          return (
            (remoteParam && (uuid === remoteParam || r.id === remoteParam)) ||
            r.title.toLowerCase() === name.toLowerCase() ||
            r.sourceId?.toLowerCase().endsWith(`/${name.toLowerCase()}`) ||
            r.sourcePath?.toLowerCase().includes(`/${name.toLowerCase()}.`)
          )
        })
        const locator = remoteParam && feedParam
          ? `remote:${feedParam}:${remoteParam}`
          : matchedRemote
            ? matchedRemote.id
            : remoteParam
        if (!locator) return
        setRemoteLoading(true)
        try {
          const res = await resolveRemoteWorkout(locator, {
            storage: storageService.storage,
            ...(feedParam ? { feedId: feedParam } : {}),
          })
          if (cancelled) return
          if (!res) {
            setRemoteError('This workout could not be fetched from its feed.')
          } else {
            setResolvedRemote(res)
            setStoredNote(res.note)
          }
        } catch (err) {
          if (!cancelled) {
            setRemoteError(err instanceof Error ? err.message : 'Unable to fetch workout from feed.')
          }
        } finally {
          if (!cancelled) setRemoteLoading(false)
        }
      } finally {
        if (!cancelled) setResolvingNote(false)
      }
    }
    void resolveLocalOrRemote()
    return () => {
      cancelled = true
    }
  }, [shouldResolveLocalNotebook, isNotebookItem, remoteParam, feedParam, noteId, category, name, mdContent, remoteRetryTick])

  const effectiveContent = resolvedRemote?.note.rawContent ?? storedNote?.rawContent ?? content
  const effectiveBlocks = resolvedRemote?.note.blocks ?? storedNote?.blocks ?? noteBlocks
  const effectiveRevision = resolvedRemote?.note.sourceRevision ?? storedNote?.sourceRevision ?? sourceRevision
  const effectiveTitle = resolvedRemote?.note.title || storedNote?.title || name
  const canonicalNoteId = resolvedRemote?.canonicalNoteId ?? storedNote?.id ?? entryId ?? noteId
  const runTargetId = resolvedRemote?.remoteNoteId ?? canonicalNoteId

  useEffect(() => {
    setSessions([])
    const refresh = () => {
      void storageService.getSessionsForNote(canonicalNoteId).then(setSessions).catch(() => {})
    }
    refresh()
    const unsub = onResultSaved((saved) => {
      if (saved.noteId === canonicalNoteId) refresh()
    })
    return () => {
      unsub()
    }
  }, [canonicalNoteId])

  const ownershipMeta = useMemo(() => {
    const stub = resolvedRemote?.note ?? storedNote
    return resolveOwnershipPresentation(stub, {
      noteId: runTargetId,
      notebookOrigin: stub ? notebookOriginOfItem(stub) : feedParam ? 'feed' : undefined,
      resolvedNotebookId: isNotebookItem ? toNotebookId(category) : undefined,
      fallbackReadOnly: isNotebookItem,
    })
  }, [resolvedRemote?.note, storedNote, runTargetId, feedParam, isNotebookItem, category])

  const buildRemoteResolver = useCallback(
    () => async (id: string) => {
      const res = await resolveRemoteWorkout(id, {
        storage: storageService.storage,
        ...(feedParam ? { feedId: feedParam } : {}),
      }).catch(() => undefined)
      if (!res) return undefined
      const meta = lookupRemoteRecord(id)
      return {
        ...(res.note ? { note: res.note } : {}),
        row: res.row,
        canonicalNoteId: res.canonicalNoteId,
        remoteNoteId: res.remoteNoteId,
        feedId: res.feedId,
        notebookSlug: meta?.notebookSlug ?? category,
        record: meta?.record,
      }
    },
    [feedParam, category],
  )

  const sourceNote = useMemo(() => {
    if (!isNotebookItem) return null

    return {
      label: `${category}-${name}`,
      path: notebookItemPath(category, name),
    }
  }, [category, isNotebookItem, name])

  const [pendingScheduleBlock, setPendingScheduleBlock] = useState<ScriptBlock | null>(null)

  const handleStartWorkout = useCallback(
    async (block: ScriptBlock) => {
      const runtimeId = uuidv7()
      // For syntax/inline categories or non-notebook playground pages keep direct captureRun.
      if (usePopup || !isNotebookItem) {
        try {
          await flush();
          const captured = await captureRun({ noteId: canonicalNoteId, rawContent: effectiveContent, blocks: effectiveBlocks, expectedSourceRevision: committedSourceRevision(), metadata: { title: effectiveTitle }, noteType: 'playground' }, block, runtimeId, undefined, undefined, { deferPersist: true });
          onSaved({ rawContent: captured.note.rawContent, blocks: captured.note.blocks, sourceRevision: captured.note.sourceRevision });
          launchCapturedWorkoutRun(captured, navigate, {
            returnTo: isNotebookItem ? `${location.pathname}${location.search}` : undefined,
          });
        } catch (error) {
          toast({ title: 'Workout not started', description: error instanceof Error ? error.message : 'Save failed. Your draft is kept.', variant: 'destructive' });
        }
        return
      }
      // Unified external/feed/system session logger: pin single canonical local copy, never spawn duplicate user note.
      try {
        const resolveRemote = buildRemoteResolver()
        const noteExists = Boolean(storedNote || resolvedRemote)
        if (noteExists) {
          const captured = await captureStoredRun(runTargetId, block, runtimeId, 'journal', {
            resolveRemoteWorkout: resolveRemote,
          })
          const refreshed = await storageService.getNote(captured.note.id).catch(() => undefined)
          if (refreshed) setStoredNote(refreshed)
          launchCapturedWorkoutRun(captured, navigate, {
            origin: 'journal',
            returnTo: `${location.pathname}${location.search}`,
          })
          return
        }
        const captured = await captureRun({
          noteId: canonicalNoteId,
          rawContent: effectiveContent,
          blocks: effectiveBlocks,
          expectedSourceRevision: effectiveRevision,
          metadata: { title: effectiveTitle },
        }, block, runtimeId, 'journal', undefined, { deferPersist: true })
        launchCapturedWorkoutRun(captured, navigate, {
          origin: 'journal',
          returnTo: `${location.pathname}${location.search}`,
        })
      } catch (error) {
        toast({ title: 'Workout not started', description: error instanceof Error ? error.message : 'Save failed. Your draft is kept.', variant: 'destructive' });
      }
    },
    [usePopup, isNotebookItem, canonicalNoteId, runTargetId, effectiveContent, effectiveBlocks, effectiveRevision, effectiveTitle, storedNote, resolvedRemote, buildRemoteResolver, location.pathname, location.search, navigate, flush, committedSourceRevision, onSaved],
  )

  const handleScheduleBlock = useCallback(
    async (block: ScriptBlock, date: Date) => {
      const dateLabel = formatDateHeader(date);
      let journalDate: string
      try {
        const journalNote = await createJournalNoteFromWorkout({
          workoutName: effectiveTitle,
          category,
          sourceNoteId: runTargetId,
          sourceNoteLabel: ownershipMeta.feedLabel ?? sourceNote?.label,
          sourceNotePath: sourceNote?.path,
          wodContent: block.content,
          date,
          wrapInWod: true,
          resolveRemoteWorkout: buildRemoteResolver(),
        })
        journalDate = journalNote.journalDate ?? ''
      } catch {
        toast({
          variant: 'destructive',
          title: 'Could not save workout',
          description: `Failed to add "${name}" to ${dateLabel}. Please try again.`,
        })
        return
      }
      void navigate(dayPath(journalDate))
      const journalRoute = dayPath(journalDate)
      toast({
        title: `Added to ${dateLabel}`,
        description: `"${effectiveTitle}" was added to your journal.`,
        action: {
          label: 'View Note',
          onAction: () => navigate(journalRoute),
        },
        duration: 7000,
      })
    },
    [effectiveTitle, category, runTargetId, ownershipMeta.feedLabel, buildRemoteResolver, sourceNote, navigate],
  )

  const commands = useScriptBlockCommands('notebook-readonly', {
    onPlay: (block) => {
      void handleStartWorkout(block)
    },
    onShare: shareBlock,
    onAddToToday: hidePlanningCommands ? undefined : (block) => { void handleScheduleBlock(block, new Date()) },
    onSchedule: hidePlanningCommands ? undefined : setPendingScheduleBlock,
    onOpenInPlayground: (block) => { void openBlockInPlayground(block, navigate) },
  })

  const [scriptBlocks, setScriptBlocks] = useState<ScriptBlock[]>([])
  const handleEditNote = useCallback(() => {
    void navigate(notePath(noteId))
  }, [navigate, noteId])
  // Whiteboard notebook-member L3: Add to today, Plan, Open in playground
  // after the outline — page-level shortcuts over the first runnable block
  // (every block keeps its own command bar). Index deps on scriptBlocks keep
  // the published closures fresh.
  const firstWodBlock = useMemo(
    () => scriptBlocks.find(b => b.dialect === 'time' || b.dialect === 'log') ?? null,
    [scriptBlocks],
  )
  const helpfulActions = useMemo<NoteHelpfulAction[]>(() => {
    const actions: NoteHelpfulAction[] = []
    if (firstWodBlock) {
      actions.push({
        id: 'run-workout',
        label: ownershipMeta.isNonOwned ? 'Start / Log Workout' : 'Run Workout',
        icon: Play,
        group: 'primary',
        testId: TEST_IDS.L3_RUN_WORKOUT,
        onRun: () => { void handleStartWorkout(firstWodBlock) },
      })
    }
    if (!isNotebookItem) {
      actions.push({ id: 'add-timer', label: 'Add timer', onRun: () => applyTimerBlockWithEditor(effectiveContent, onChange, canonicalNoteId) })
    }
    if (firstWodBlock) {
      if (!hidePlanningCommands) {
        actions.push(
          { id: 'add-to-today', label: 'Add to today', onRun: () => void handleScheduleBlock(firstWodBlock, new Date()) },
          { id: 'plan', label: 'Plan for a date', onRun: () => setPendingScheduleBlock(firstWodBlock) },
        )
      }
      actions.push({ id: 'open-in-playground', label: 'Open in playground', onRun: () => void openBlockInPlayground(firstWodBlock, navigate) })
    }
    return actions
  }, [isNotebookItem, firstWodBlock, ownershipMeta.isNonOwned, handleStartWorkout, effectiveContent, canonicalNoteId, hidePlanningCommands, handleScheduleBlock, navigate, onChange])
  useNotePageNav({
    content: effectiveContent,
    scriptBlocks,
    onStartWorkout: (block) => {
      void handleStartWorkout(block)
    },
    onEditNote: isNotebookItem ? handleEditNote : undefined,
    noteId: canonicalNoteId,
    helpfulActions,
  })
  // Contextual links (efforts in script, sibling workouts sharing blocks,
  // journal copies) — only for real notebook items, not journal/syntax ids.
  const notebookTitlesVersion = useNotebookTitlesVersion()
  useEnsureNotebookTitle(isNotebookItem ? category : undefined)
  const ownership = useMemo(
    () => (isNotebookItem ? noteOwnership({ id: noteId, type: 'note' }) : null),
    [isNotebookItem, noteId, notebookTitlesVersion],
  )
  const contextData = useNoteContextLinks({
    noteId,
    stamps: ownership?.stamps ?? [],
    liveContent: isNotebookItem ? effectiveContent : undefined,
    revision: effectiveRevision,
  })
  const notebookTitle = useNotebookDisplayTitle(isNotebookItem ? category : undefined)
  const provenanceL3Sections = buildProvenanceSection([
    {
      id: 'notebook',
      label: notebookTitle,
      to: `${notebookPath(category)}${feedParam ? `?feed=${encodeURIComponent(feedParam)}` : ''}`,
    },
    ...(feedParam ? [{ id: 'feed', label: ownershipMeta.feedLabel || feedParam, to: feedPath(feedParam) }] : []),
  ])
  const sourceSplitButton = (
    <NoteSourceSplitButton
      sourcePill={
        <PublicationPill
          iconOnly
          noteId={canonicalNoteId}
          notebookId={storedNote?.notebookId ?? resolvedRemote?.note.notebookId}
          sessions={sessions}
          isReadOnlyFeedNote={ownershipMeta.isNonOwned}
          note={storedNote ?? resolvedRemote?.note}
          ownershipOverride={ownershipMeta.ownership}
          resolveFeedLabel={(id) => feedSourceById(id)?.label}
          resolveRemoteWorkoutFn={buildRemoteResolver()}
          onCloneRequest={() => setForkOpen(true)}
          onForked={(forked) => { void navigate(`${notePath(forked.id)}?edit=1`) }}
        />
      }
      onFork={() => setForkOpen(true)}
    />
  )
  const headerActions = (
    <div className="flex items-center gap-2">
      <ResponsiveActions />
      <PageActions mode="notebook-readonly" currentWorkout={{ name: effectiveTitle, content: effectiveContent }} index={[]} />
    </div>
  )

  const headerParent = ownership?.up?.to
    ? { label: ownership.up.title, to: ownership.up.to }
    : isNotebookItem
      ? { label: notebookTitle, to: notebookPath(category) }
      : null

  if (loading || resolvingNote || remoteLoading) {
    return (
      <div className="flex-1 flex items-center justify-center text-sm text-muted-foreground" role="status">
        {remoteLoading ? 'Loading workout from feed…' : 'Loading…'}
      </div>
    )
  }

  if (remoteError || (isNotebookItem && !effectiveContent.trim())) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 px-4 text-center" role="alert">
        <p className="text-sm font-semibold text-foreground">Workout unavailable</p>
        <p className="max-w-md text-xs text-muted-foreground">
          {remoteError ?? `Could not find "${name}" in notebook "${category}".`}
        </p>
        <div className="flex items-center gap-2">
          <Button variant="default" size="sm" onClick={() => setRemoteRetryTick(t => t + 1)} className="gap-1.5">
            <RefreshCw className="size-3.5" aria-hidden="true" />
            Retry
          </Button>
          <Button variant="outline" size="sm" onClick={() => navigate('/feeds')}>
            Browse feeds
          </Button>
        </div>
      </div>
    )
  }

  return (
    <>
      <JournalPageShell
        parent={headerParent}
        title={effectiveTitle}
        actions={headerActions}
        actionsPrefix={<ResponsiveActions label="Source actions">{sourceSplitButton}</ResponsiveActions>}
        editor={
          /* Reconfigure read-only state without discarding cursor or undo history. */
          <div className="flex flex-col gap-4 px-4 py-6 sm:px-6 min-w-0 max-w-full">
            <NoteContextNav data={contextData} up={ownership?.up} peekMode onPeekEntity={openPeek} trailingSections={provenanceL3Sections} />
            <NoteEditor
              key={canonicalNoteId}
              value={effectiveContent}
              onChange={isNotebookItem ? () => {} : onChange}
              {...(!isNotebookItem && usePopup
                ? {
                    onCursorPositionChange: onLineChange,
                    onBlur,
                    onIdentityChange: (snapshot) =>
                      onIdentityChange({
                        rawContent: snapshot.rawContent,
                        noteBlocks: snapshot.blocks,
                        sourceRevision: snapshot.sourceRevision,
                      }),
                    onSaved,
                    beforeRun: async () => {
                      await flush()
                      return committedSourceRevision()
                    },
                    onSaveRequest: flush,
                    onCommitChange: flush,
                  }
                : {})}
              noteId={canonicalNoteId}
              noteBlocks={effectiveBlocks}
              sourceRevision={effectiveRevision}
              readonly={true}
              enableInlineRuntime={usePopup}
              commands={commands}
              onViewCreated={onViewCreated}
              theme={theme}
              showLineNumbers={false}
              onBlocksChange={setScriptBlocks}
              onPeekEntity={openPeek}
              onClosePeek={closePeek}
            />
            {error ? <p role="alert">Save failed. {error instanceof Error ? error.message : String(error)} Your draft is kept.</p> : null}
            <WorkoutSessionsList
              sessions={sessions}
              onPeekSession={
                openPeek
                  ? (sess) =>
                      openPeek({
                        kind: 'session',
                        sessionId: sess.id,
                        title: effectiveTitle,
                      })
                  : undefined
              }
            />
          </div>
        }
      />

      <ForkToMyNotesDialog
        open={forkOpen}
        onOpenChange={setForkOpen}
        sourceNoteId={runTargetId}
        sourceTitle={effectiveTitle}
        storageInstance={storageService.storage}
        resolveRemoteWorkoutFn={buildRemoteResolver()}
        fallbackRemote={!storedNote && effectiveContent ? {
          title: effectiveTitle,
          content: effectiveContent,
          feedId: feedParam,
          notebookSlug: category,
        } : undefined}
        onForked={(forked) => { void navigate(`${notePath(forked.id)}?edit=1`) }}
      />

      {/* Date picker modal for "Plan" command on collection WOD blocks */}
      {pendingScheduleBlock && (
        <EditorDialog
          open
          onClose={() => setPendingScheduleBlock(null)}
          title={`Schedule ${name}`}
        >
            <CalendarCard
              selectedDate={null}
              onDateSelect={(date) => {
                if (date) void handleScheduleBlock(pendingScheduleBlock, date)
                setPendingScheduleBlock(null)
              }}
            />
        </EditorDialog>
      )}
    </>
  )
}
