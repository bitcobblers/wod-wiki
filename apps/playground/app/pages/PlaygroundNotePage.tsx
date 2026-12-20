/**
 * PlaygroundNotePage — /playground/:id
 *
 * Loads a personal note page by ID from IndexedDB, renders it in the editor,
 * and places the cursor at the $CURSOR token position on first mount.
 */

import { useState, useMemo, useEffect, useCallback, useRef } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { EditorView } from '@codemirror/view'
import { EditorSelection } from '@codemirror/state'
import { v7 as uuidv7 } from 'uuid'
import { NoteEditor } from '@/components/organisms/editor/NoteEditor'
import { BlockHistory, revertBlock } from '@/components/organisms/editor/BlockHistory'
import { sectionField } from '@bitcobblers/wod-wiki-ui/extensions';
import { captureRun, captureStoredRun } from '@/services/runCapture';
import { JournalPageShell } from '@/panels/page-shells'
import type { WidgetRegistry } from '@/components/Editor/widgets/types'
import { PlaygroundRunTipWidget } from '../components/molecules/PlaygroundRunTipWidget'
import {
  createAttentionWidgetWrapper,
  createCodeExampleWidgetWrapper,
  createSyntaxGroupWidgetWrapper,
} from '../components/widgets/widgetWrappers'
import type { ScriptBlock } from '@/components/Editor/types'
import type { Session } from '@/types/storage'
import { usePlaygroundContent } from '../hooks/usePlaygroundContent'
import { pageId } from '../services/playgroundContent'
import { storageService } from '@/services/storage'
import { pendingRuntimes } from '../runtimeStore'
import { dayPath, notePath, playgroundPath, playgroundsPath, runPath } from '../lib/routes'
import { useNav } from '../nav/NavContext'
import { PageActions } from './shared/PageActions'
import { useNotePageNav } from './shared/useNotePageNav'
import { applyTimerBlockWithEditor } from './shared/pageUtils'
import {
  NoteContextNav,
  noteOwnership,
  useNoteContextLinks,
} from './shared/noteContextLinks'
import { useScriptBlockCommands } from '../hooks/useScriptBlockCommands'
import { shareBlock } from '../services/openInPlayground'
import { movePlaygroundToJournal, createPlaygroundPage } from '../services/createPlaygroundPage'
import { createJournalNoteFromWorkout } from '../services/journalWorkout'
import { CalendarCard } from '@/components/atoms/CalendarCard'
import { EditorDialog } from '@bitcobblers/wod-wiki-ui'
import { toast } from '@/hooks/use-toast'
import { DEFAULT_PLAYGROUND_CONTENT } from '../templates/defaultPlaygroundContent'
import { formatPlaygroundPageTitle } from '@/lib/playgroundDisplay'
import { localDateKey } from '@/lib/dateFormat'
import { useOnboardingEvents } from '../hooks/useOnboardingEvents'
import { CalendarPlus, Play } from 'lucide-react'
import { TEST_IDS } from '@/lib/testIds'
import { provenanceLink, type ContextNoteLink } from './shared/noteContextLinks'

export interface PlaygroundNotePageProps {
  theme: string
  onViewCreated?: (view: EditorView) => void
  onScrollToSection?: (id: string) => void
  onSearch?: () => void
}

export function PlaygroundNotePage({
  theme,
  onViewCreated,
  onScrollToSection,
  onSearch,
}: PlaygroundNotePageProps) {
  const { id } = useParams<{ id: string }>()
  const pageName = id ?? 'playground'
  // Route composite — the /playground/:id lookup key. Results and runtimes
  // join on the canonical Note UUID instead: entryId from the loaded page
  // (V8 notes), with the composite as the legacy fallback.
  const noteId = pageId('playground', pageName)
  const navigate = useNavigate()
  const { openPeek, closePeek } = useNav()
  // ponytail: only seed template on bare /playground route; detail routes stay read-only on load.
  const isDefaultPlayground = !id || id === 'playground'
  const { content, loading, entryId, entryTitle, noteBlocks, sourceRevision, onIdentityChange, onSaved, error, onChange: persistOnChange, onLineChange, onBlur, flush, committedSourceRevision, resetToOriginal } = usePlaygroundContent({
    category: 'playground',
    name: pageName,
    mdContent: DEFAULT_PLAYGROUND_CONTENT.content,
    seedOnMount: isDefaultPlayground,
  })
  const pageTitle = useMemo(
    () => (entryTitle ? formatPlaygroundPageTitle(entryTitle) : id ? formatPlaygroundPageTitle(id) : 'Playground'),
    [entryTitle, id],
  )
  const runtimeNoteId = entryId ?? noteId

  // Onboarding (ADR-0010, Goal Gradient) — see useOnboardingEvents for the
  // typed event API. The hook owns the step-string mapping; the page
  // calls semantic handlers (onEditNote / onRunWorkout / onLogEffort)
  // that wrap the corresponding mark(step) calls.
  const { onEditNote, onRunWorkout, onLogEffort } = useOnboardingEvents()
  const onChange = useCallback(
    (value: string) => {
      onEditNote()
      persistOnChange(value)
    },
    [onEditNote, persistOnChange],
  )

  const [results, setResults] = useState<Session[]>([])

  const refreshResults = useCallback(() => {
    // ponytail: TOC badges only count completed runs; in-progress sessions ignored.
    storageService.getSessionsForNote(runtimeNoteId)
      .then(results => setResults(results.filter(r => r.completed)))
      .catch(() => {})
  }, [runtimeNoteId])

  useEffect(() => {
    refreshResults()
  }, [refreshResults])

  // Place cursor at the $CURSOR token position on first mount.
  const cursorPlaced = useRef(false)
  const editorRef = useRef<EditorView | null>(null);
  const handleInternalViewCreated = useCallback((view: EditorView) => {
    editorRef.current = view;
    onViewCreated?.(view)
    if (cursorPlaced.current) return
    cursorPlaced.current = true
    const offset = Math.min(DEFAULT_PLAYGROUND_CONTENT.cursorOffset, view.state.doc.length)
    view.dispatch({ selection: EditorSelection.cursor(offset) })
  }, [onViewCreated])

  const handleStartWorkout = useCallback(
    async (block: ScriptBlock) => {
      try {
        await flush();
        const runtimeId = uuidv7();
        const existing = await storageService.getNote(runtimeNoteId).catch(() => undefined);
        const captured = existing
          ? await captureStoredRun(runtimeNoteId, block, runtimeId, 'playground', { deferPersist: true })
          : await captureRun(
              {
                noteId: runtimeNoteId,
                rawContent: content,
                blocks: noteBlocks,
                expectedSourceRevision: committedSourceRevision(),
                metadata: { title: pageTitle },
                noteType: 'playground',
              },
              block,
              runtimeId,
              'playground',
              undefined,
              { deferPersist: true },
            );
        onSaved({ rawContent: captured.note.rawContent, blocks: captured.note.blocks, sourceRevision: captured.note.sourceRevision });
        pendingRuntimes.set(runtimeId, { block: captured.block, noteId: captured.session.noteId, captured, origin: 'playground', returnTo: `/playground/${encodeURIComponent(pageName)}` });
        onRunWorkout();
        void navigate(runPath(runtimeId));
      } catch (error) {
        toast({ title: 'Workout not started', description: error instanceof Error ? error.message : 'Save failed. Your draft is kept.', variant: 'destructive' });
      }
    },
    [runtimeNoteId, content, noteBlocks, committedSourceRevision, pageTitle, pageName, navigate, onRunWorkout, flush, onSaved],
  )

  const handleAddToToday = useCallback(
    async (block: ScriptBlock) => {
      try {
        onLogEffort()
        const journalNote = await createJournalNoteFromWorkout({
          workoutName: pageTitle,
          category: 'playground',
          sourceNoteLabel: pageTitle,
          sourceNotePath: `/playground/${pageName}`,
          wodContent: block.content,
        })
        const today = localDateKey(new Date())
        toast({
          title: 'Added to journal',
          description: journalNote.journalDate === today ? "Added to today's journal" : `Added to ${journalNote.journalDate}`,
          action: {
            label: 'Open',
            onAction: () => navigate(dayPath(journalNote.journalDate ?? today)),
          },
        })
      } catch {
        toast({ title: 'Error', description: 'Could not add to journal', variant: 'destructive' })
      }
    },
    [pageTitle, pageName, navigate, onLogEffort],
  )

  const [pendingScheduleBlock, setPendingScheduleBlock] = useState<ScriptBlock | null>(null)

  // Move the whole playground entry onto a journal date — the SAME Note
  // (UUID, blocks, results, attachments) joins the journal page; nothing is
  // copied, so no duplicate playground entry remains.
  const [moveToJournalOpen, setMoveToJournalOpen] = useState(false)

  const handleMoveToJournal = useCallback(
    async (date: Date) => {
      const y = date.getFullYear()
      const m = String(date.getMonth() + 1).padStart(2, '0')
      const d = String(date.getDate()).padStart(2, '0')
      const dateKey = `${y}-${m}-${d}`
      try {
        await movePlaygroundToJournal(runtimeNoteId, dateKey)
        toast({
          title: 'Moved to journal',
          description: `This playground now lives on ${dateKey}.`,
          action: {
            label: 'Open',
            onAction: () => navigate(dayPath(dateKey)),
          },
        })
        void navigate(notePath(runtimeNoteId))
      } catch {
        toast({ title: 'Error', description: 'Could not move to journal', variant: 'destructive' })
      }
    },
    [runtimeNoteId, navigate],
  )

  const handleScheduleBlock = useCallback(
    async (block: ScriptBlock, date: Date) => {
      const y = date.getFullYear()
      const m = String(date.getMonth() + 1).padStart(2, '0')
      const d = String(date.getDate()).padStart(2, '0')
      const dateKey = `${y}-${m}-${d}`
      try {
        await createJournalNoteFromWorkout({
          workoutName: pageTitle,
          category: 'playground',
          sourceNoteLabel: pageTitle,
          sourceNotePath: `/playground/${pageName}`,
          wodContent: block.content,
          date: date,
        })
        void navigate(dayPath(dateKey))
        toast({
          title: 'Scheduled',
          description: `Added to journal for ${dateKey}`,
          action: {
            label: 'Open',
            onAction: () => navigate(dayPath(dateKey)),
          },
        })
      } catch {
        toast({ title: 'Error', description: 'Could not schedule workout', variant: 'destructive' })
      }
    },
    [pageTitle, pageName, navigate],
  )

  const [scriptBlocks, setScriptBlocks] = useState<ScriptBlock[]>([])
  // Clone this playground into a NEW entry (same service the library New
  // playground uses) — whiteboard playground L3: Move, Reset, Clone.
  const handleClone = useCallback(async () => {
    try {
      const pageId = await createPlaygroundPage(content)
      toast({ title: 'Cloned', description: 'A playground copy was created.' })
      void navigate(playgroundPath(pageId))
    } catch {
      toast({ title: 'Error', description: 'Could not clone playground', variant: 'destructive' })
    }
  }, [content, navigate])

  const firstBlock = scriptBlocks[0] ?? null
  const index = useNotePageNav({
    content,
    scriptBlocks,
    onStartWorkout: (block) => {
      void handleStartWorkout(block)
    },
    results,
    noteId: runtimeNoteId,
    // Grouped L3 Actions: Primary Run/Move, Author Add timer, Organize Move/Clone, Danger Reset.
    helpfulActions: [
      ...(firstBlock
        ? [
            {
              id: 'run-workout',
              label: 'Run Workout',
              icon: Play,
              group: 'primary' as const,
              onRun: () => void handleStartWorkout(firstBlock),
            },
          ]
        : []),
      {
        id: 'move-to-journal',
        label: 'Move to journal',
        icon: CalendarPlus,
        testId: TEST_IDS.L3_PLAYGROUND_MOVE_JOURNAL,
        group: firstBlock ? ('organize' as const) : ('primary' as const),
        onRun: () => setMoveToJournalOpen(true),
      },
      {
        id: 'add-timer',
        label: 'Add timer',
        group: 'author' as const,
        onRun: () => applyTimerBlockWithEditor(content, onChange, runtimeNoteId),
      },
      {
        id: 'clone',
        label: 'Clone',
        group: 'organize' as const,
        onRun: () => void handleClone(),
      },
      {
        id: 'reset',
        label: 'Reset to default',
        group: 'danger' as const,
        onRun: () => void resetToOriginal(),
      },
    ],
  })

  // Contextual links: back to the Playgrounds list + efforts/related. The
  // runtime note is UUID-keyed; ownership derives the /playground/<name>
  // stamp journal copies carry.
  const ownership = useMemo(() => noteOwnership({ id: runtimeNoteId, type: 'playground' }), [runtimeNoteId])
  const parentLink: ContextNoteLink = ownership.up ?? {
    id: 'playgrounds',
    title: 'Playgrounds',
    to: playgroundsPath(),
  }
  const contextData = useNoteContextLinks({
    noteId: runtimeNoteId,
    stamps: ownership.stamps,
    liveContent: content,
    revision: sourceRevision,
  })

  // Spawn provenance — "Open in Playground" stamps the source page path into
  // sourceId (path-like); the bare 'playground' intake marker renders nothing.
  const [spawnLink, setSpawnLink] = useState<{ noteId: string; link: ContextNoteLink } | null>(null)
  useEffect(() => {
    let cancelled = false
    storageService.getNote(runtimeNoteId).then((note) => {
      if (cancelled || !note?.sourceId) return
      const stamped = provenanceLink(note.sourceId)
      if (stamped) setSpawnLink({ noteId: runtimeNoteId, link: stamped })
    }).catch(() => {})
    return () => { cancelled = true }
  }, [runtimeNoteId])

  // Sticky header keeps Cast + passive Sync (+ <2xl L3DrawerTrigger) only;
  // Move to journal, Add timer, Clone, and Reset live in grouped L3 Actions.
  const headerActions = (
    <PageActions
      mode="playground"
      currentWorkout={{ name: pageTitle, content }}
      index={[]}
    />
  )

  const commands = useScriptBlockCommands('playground', {
    onPlay: (block) => {
      void handleStartWorkout(block)
    },
    onShare: shareBlock,
    onAddToToday: (block) => {
      void handleAddToToday(block)
    },
    onSchedule: setPendingScheduleBlock,
  })

  const handleAttentionAction = useCallback(
    (action: 'scroll-to-workout' | 'open-search') => {
      if (action === 'scroll-to-workout') {
        const firstWorkout = index.find(item => item.type === 'time' || item.type === 'log')
        if (firstWorkout) {
          onScrollToSection?.(firstWorkout.id)
        }
      } else if (action === 'open-search') {
        onSearch?.()
      }
    },
    [index, onScrollToSection, onSearch],
  )

  const handleCodeExampleRun = useCallback(
    (script: string) => {
      // Parse the script as a time block and start workout
      const exampleBlock: ScriptBlock = {
        id: 'code-example-block',
        line: 0,
        endLine: script.split('\n').length,
        content: script,
      }
      void handleStartWorkout(exampleBlock)
    },
    [handleStartWorkout],
  )

  const handleOpenDocs = useCallback(
    (docsPath: string) => {
      // Navigate to docs page
      if (docsPath.startsWith('/')) {
        window.open(docsPath, '_blank')
      } else {
        void navigate(docsPath)
      }
    },
    [navigate],
  )

  const handleButtonAction = useCallback(
    (action: string, params: Record<string, string>) => {
      if (action === 'route' && params['route']) {
        void navigate(params['route'])
      } else if (action === 'start-workout') {
        // Start the first available workout block
        const firstBlock = scriptBlocks[0]
        if (firstBlock) void handleStartWorkout(firstBlock)
      } else if (action === 'new-note') {
        void navigate('/playground')
      }
    },
    [navigate, scriptBlocks, handleStartWorkout],
  )

  const widgetComponents: WidgetRegistry = useMemo(
    () => new Map([
      ['playground-run-tip', PlaygroundRunTipWidget],
      ['attention', createAttentionWidgetWrapper(handleAttentionAction)],
      ['code-example', createCodeExampleWidgetWrapper(theme === 'dark', handleCodeExampleRun)],
      ['syntax-group', createSyntaxGroupWidgetWrapper(handleOpenDocs)],
    ]),
    [handleAttentionAction, handleCodeExampleRun, handleOpenDocs, theme],
  )

  useEffect(() => {
    document.title = `Wod.Wiki - ${pageTitle}`
  }, [pageTitle])

  if (loading) {
    return (
      <div className="flex-1 flex items-center justify-center text-muted-foreground">
        Loading…
      </div>
    )
  }

  return (
    <>
      <JournalPageShell
        parent={parentLink.to ? { label: parentLink.title, to: parentLink.to } : null}
        title={pageTitle}
        actions={headerActions}
        editor={
          <div className="flex flex-col gap-3 px-4 py-6 sm:px-6">
            <NoteContextNav
              data={contextData}
              up={parentLink}
              source={spawnLink?.noteId === runtimeNoteId ? spawnLink.link : null}
              peekMode
              onPeekEntity={openPeek}
            />
            <NoteEditor
              value={content}
              onChange={onChange}
              onCursorPositionChange={onLineChange}
              onBlur={onBlur}
              noteId={runtimeNoteId}
              noteBlocks={noteBlocks}
              sourceRevision={sourceRevision}
              onIdentityChange={snapshot => onIdentityChange({ rawContent: snapshot.rawContent, noteBlocks: snapshot.blocks, sourceRevision: snapshot.sourceRevision })}
              onSaved={onSaved}
              beforeRun={async () => { await flush(); return committedSourceRevision(); }}
              onSaveRequest={flush}
              onCommitChange={flush}
              commands={commands}
              enableInlineRuntime={false}
              onViewCreated={handleInternalViewCreated}
              theme={theme}
              showLineNumbers={false}
              onBlocksChange={setScriptBlocks}
              onButtonAction={handleButtonAction}
              onPeekEntity={openPeek}
              onClosePeek={closePeek}
              widgetComponents={widgetComponents}
            />
            {error ? <p role="alert">Save failed. {error instanceof Error ? error.message : String(error)} Your draft is kept.</p> : null}
            <BlockHistory noteId={runtimeNoteId} blocks={noteBlocks} sourceRevision={sourceRevision} onRevert={async revision => {
              await flush();
              const identity = editorRef.current?.state.field(sectionField);
              if (!identity) throw new Error('The current note editor is unavailable.');
              const restored = revertBlock({ rawContent: identity.rawContent, blocks: identity.noteBlocks, sourceRevision: committedSourceRevision() }, revision);
              onIdentityChange({ rawContent: restored.rawContent, noteBlocks: restored.blocks, sourceRevision: restored.sourceRevision });
              await flush();
            }} />
          </div>
        }
      />
      {pendingScheduleBlock && (
        <EditorDialog
          open
          onClose={() => setPendingScheduleBlock(null)}
          title="Schedule workout"
        >
            <CalendarCard
              selectedDate={null}
              onDateSelect={(date) => {
                void handleScheduleBlock(pendingScheduleBlock, date)
                setPendingScheduleBlock(null)
              }}
            />
        </EditorDialog>
      )}
      {moveToJournalOpen && (
        <EditorDialog
          open
          onClose={() => setMoveToJournalOpen(false)}
          title="Move playground to Journal"
          description="Choose a date. This keeps the workout's existing results and attachments."
        >
            <CalendarCard
              selectedDate={null}
              onDateSelect={(date) => {
                setMoveToJournalOpen(false)
                void handleMoveToJournal(date)
              }}
            />
        </EditorDialog>
      )}
    </>
  )
}
