import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { Pencil, Trash2 } from 'lucide-react'
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Button,
  Dialog,
  DialogBackdrop,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
} from '@bitcobblers/wod-wiki-ui/primitives'
import { applyNoteRenameToContent, normalizeNoteTitle } from '@/lib/noteTitle'
import { IndexedDBContentProvider } from '@/services/content/IndexedDBContentProvider'
import { TEST_IDS } from '@/lib/testIds'
import { exportNote } from '@/services/ExportImportService'
import type { HistoryRecord } from '@/types/history'
import { NotePlacementDialog, type NotePlacementMode } from '../../components/organisms/journal/NotePlacementDialog'
import { waitForPendingNoteSave } from '../../hooks/useNoteDraft'
import { clearStagedNoteSave, markNoteDeleting, unmarkNoteDeleting } from '@/services/persistence/pendingNoteSaves'
import { notePath, ROUTE_PATTERNS } from '../../lib/routes'
import { journalNotes } from '../../services/journalNotes'
import { journalSchedule } from '../../services/journalSchedule'
import { storageService } from '@/services/storage'
import { applyTimerBlockWithEditor } from './pageUtils'
import type { NoteHelpfulAction } from './useNotePageNav'

const defaultProvider = new IndexedDBContentProvider()

interface UseNoteActionsOptions {
  /** Active note targeted by actions/dialogs. */
  entry: HistoryRecord | null
  /** Live content override (defaults to `entry.rawContent`). */
  liveContent?: string
  /** Whether the active note is read-only (hides mutating/delete actions). */
  isReadOnly?: boolean
  /** Destination after deleting a note (defaults to `/journal`). */
  deleteRedirectTo?: string
  /** Optional content provider override. */
  provider?: IndexedDBContentProvider
  /** Optional explicit rename handler (e.g. `draft.renameTitle` on NoteByIdPage). */
  onRename?: (note: HistoryRecord, nextTitle: string) => Promise<HistoryRecord | void>
  /** Called when "Add timer" mutates the note's Markdown content. */
  onMutateContent?: (note: HistoryRecord, nextContent: string) => void
  /** Optional "Upgrade to Page" / "Edit page route" handler (NoteByIdPage). */
  onEditPageSlug?: (note: HistoryRecord) => void
  /** Optional "Add widget" handler (NoteByIdPage). */
  onAddWidget?: (note: HistoryRecord) => void
  /** Called when placement/metadata updates save. */
  onUpdated?: (updated: HistoryRecord) => void
  /** Called after cloning (defaults to navigating to `/note/:id?edit=1`). */
  onCloned?: (created: HistoryRecord) => void
  /** Called after deleting (defaults to navigating to `deleteRedirectTo`). */
  onDeleted?: (deletedId: string) => void
  /** Called immediately before deletion starts (cancels uncommitted editor drafts). */
  onBeforeDelete?: (noteId: string) => void
}

export function buildNoteHelpfulActionsForEntry(params: {
  entry: HistoryRecord
  liveContent: string
  isReadOnly: boolean
  copied: boolean
  deletingNote: boolean
  onEditPageSlug?: (note: HistoryRecord) => void
  onAddWidget?: (note: HistoryRecord) => void
  onMutateContent?: (note: HistoryRecord, nextContent: string) => void
  onRequestRename?: (note: HistoryRecord) => void
  onOpenPromotion: (note: HistoryRecord) => void
  onOpenPlacement: (note: HistoryRecord, mode: NotePlacementMode) => void
  onCopyLink: (note: HistoryRecord) => void
  onRequestDelete: (note: HistoryRecord) => void
  provider: IndexedDBContentProvider
}): NoteHelpfulAction[] {
  const {
    entry,
    liveContent,
    isReadOnly,
    copied,
    deletingNote,
    onEditPageSlug,
    onAddWidget,
    onMutateContent,
    onRequestRename,
    onOpenPromotion,
    onOpenPlacement,
    onCopyLink,
    onRequestDelete,
    provider,
  } = params

  return [
    ...(!isReadOnly && onRequestRename
      ? [
          {
            id: 'rename-note',
            label: 'Rename note',
            icon: Pencil,
            group: 'author' as const,
            testId: TEST_IDS.L3_RENAME_NOTE,
            onRun: () => onRequestRename(entry),
          },
        ]
      : []),
    ...(!isReadOnly && onMutateContent
      ? [
          {
            id: 'add-timer',
            label: 'Add timer',
            group: 'author' as const,
            onRun: () => applyTimerBlockWithEditor(liveContent, (next) => onMutateContent(entry, next), entry.id),
          },
        ]
      : []),
    ...(!isReadOnly && onAddWidget
      ? [
          {
            id: 'add-widget',
            label: 'Add widget',
            group: 'author' as const,
            onRun: () => onAddWidget(entry),
          },
        ]
      : []),
    ...(!isReadOnly && onEditPageSlug
      ? [
          {
            id: 'upgrade-to-page',
            label: entry.slug ? 'Edit page route' : 'Upgrade to Page',
            group: 'organize' as const,
            onRun: () => onEditPageSlug(entry),
          },
        ]
      : []),
    {
      id: 'promote-notebooks',
      label: 'Notebooks & Promotion',
      group: 'organize' as const,
      onRun: () => onOpenPromotion(entry),
    },
    {
      id: 'placements',
      label: 'Note placements',
      group: 'organize' as const,
      onRun: () => onOpenPlacement(entry, 'relationships'),
    },
    {
      id: 'clone',
      label: 'Clone',
      group: 'organize' as const,
      onRun: () => onOpenPlacement(entry, 'clone'),
    },
    {
      id: 'copy-link',
      label: copied ? 'Copied' : 'Copy link',
      group: 'share' as const,
      onRun: () => onCopyLink(entry),
    },
    {
      id: 'export-md',
      label: 'Export Note (.md)',
      group: 'share' as const,
      onRun: () => {
        void exportNote(entry, provider, { format: 'md' })
      },
    },
    {
      id: 'export-jsonl',
      label: 'Export Session Data (.jsonl)',
      group: 'share' as const,
      onRun: () => {
        void exportNote(entry, provider, { format: 'jsonl' })
      },
    },
    {
      id: 'export-csv',
      label: 'Export Session Data (.csv)',
      group: 'share' as const,
      onRun: () => {
        void exportNote(entry, provider, { format: 'csv' })
      },
    },
    ...(!isReadOnly
      ? [
          {
            id: 'delete-note',
            label: 'Delete note',
            icon: Trash2,
            group: 'danger' as const,
            disabled: deletingNote,
            testId: 'l3-delete-note',
            onRun: () => onRequestDelete(entry),
          },
        ]
      : []),
  ]
}

/**
 * Shared note-level action state, L3 `helpfulActions` builder, and
 * placement/delete confirmation dialogs used across `/note/:id` and `/day/:date`.
 */
export function useNoteActions(options: UseNoteActionsOptions) {
  const {
    entry,
    liveContent,
    isReadOnly = false,
    deleteRedirectTo = ROUTE_PATTERNS.journal,
    provider = defaultProvider,
    onRename,
    onMutateContent,
    onEditPageSlug,
    onAddWidget,
    onUpdated,
    onCloned,
    onDeleted,
    onBeforeDelete,
  } = options

  const navigate = useNavigate()
  const [placement, setPlacement] = useState<NotePlacementMode | null>(null)
  const [promotionOpen, setPromotionOpen] = useState(false)
  const [renameTarget, setRenameTarget] = useState<HistoryRecord | null>(null)
  const [renameOpen, setRenameOpen] = useState(false)
  const [renameValue, setRenameValue] = useState('')
  const [renaming, setRenaming] = useState(false)
  const [renameError, setRenameError] = useState<string | null>(null)
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false)
  const [deletingNote, setDeletingNote] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [blastRadius, setBlastRadius] = useState<{ schedules: number; sessions: number; notebooks: number } | null>(null)

  useEffect(() => {
    if (!confirmDeleteOpen || !entry) {
      setBlastRadius(null)
      return
    }
    let cancelled = false
    void Promise.all([
      journalSchedule.listForNote(entry.id).catch(() => []),
      storageService.getSessionsForNote(entry.id).catch(() => []),
    ]).then(([schedules, sessions]) => {
      if (!cancelled) {
        setBlastRadius({
          schedules: schedules.length,
          sessions: sessions.length,
          notebooks: entry.notebookIds?.length ?? (entry.notebookId ? 1 : 0),
        })
      }
    })
    return () => {
      cancelled = true
    }
  }, [confirmDeleteOpen, entry])
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    setConfirmDeleteOpen(false)
    setDeleteError(null)
    setPlacement(null)
    setPromotionOpen(false)
    setRenameOpen(false)
    setRenameTarget(null)
    setRenameError(null)
  }, [entry?.id])

  const openRename = useCallback(
    (target?: HistoryRecord) => {
      const resolved = target ?? entry
      if (!resolved || isReadOnly) return
      setRenameTarget(resolved)
      setRenameValue(normalizeNoteTitle(resolved.title))
      setRenameError(null)
      setRenameOpen(true)
    },
    [entry, isReadOnly],
  )

  const handleConfirmRename = useCallback(
    async (e?: FormEvent) => {
      e?.preventDefault()
      const target = renameTarget ?? entry
      if (!target || isReadOnly || renaming) return
      const clean = normalizeNoteTitle(renameValue)
      if (!clean) {
        setRenameError('Title cannot be empty.')
        return
      }
      setRenaming(true)
      setRenameError(null)
      try {
        if (onRename) {
          await onRename(target, clean)
        } else {
          await waitForPendingNoteSave(target.id)
          const nextContent = applyNoteRenameToContent(target.rawContent, clean, target.title)
          const updated = await provider.updateRecord(target.id, {
            title: clean,
            ...(nextContent !== target.rawContent
              ? { rawContent: nextContent, expectedSourceRevision: target.sourceRevision }
              : {}),
          })
          onUpdated?.(updated)
        }
        setRenameOpen(false)
        setRenameTarget(null)
      } catch (err) {
        setRenameError(err instanceof Error ? err.message : 'Failed to rename note.')
      } finally {
        setRenaming(false)
      }
    },
    [entry, isReadOnly, onRename, onUpdated, provider, renameTarget, renameValue, renaming],
  )

  const handleCopyLink = useCallback((target: HistoryRecord) => {
    const url = `${window.location.origin}${notePath(target.id)}`
    navigator.clipboard?.writeText(url).then(() => {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    }).catch(() => {})
  }, [])

  const handleConfirmDelete = useCallback(async () => {
    if (!entry || isReadOnly || deletingNote) return
    setDeletingNote(true)
    setDeleteError(null)
    markNoteDeleting(entry.id)
    onBeforeDelete?.(entry.id)
    clearStagedNoteSave(entry.id)
    try {
      await waitForPendingNoteSave(entry.id)
      await journalNotes.delete(entry.id)
      clearStagedNoteSave(entry.id)
      setConfirmDeleteOpen(false)
      if (onDeleted) {
        onDeleted(entry.id)
      } else {
        void navigate(deleteRedirectTo, { replace: true })
      }
    } catch (err) {
      unmarkNoteDeleting(entry.id)
      setDeleteError(err instanceof Error ? err.message : 'Failed to delete note.')
    } finally {
      setDeletingNote(false)
    }
  }, [deleteRedirectTo, deletingNote, entry, isReadOnly, navigate, onBeforeDelete, onDeleted])

  const helpfulActions = useMemo<NoteHelpfulAction[]>(() => {
    if (!entry) return []
    return buildNoteHelpfulActionsForEntry({
      entry,
      liveContent: liveContent ?? entry.rawContent,
      isReadOnly,
      copied,
      deletingNote,
      onEditPageSlug,
      onAddWidget,
      onMutateContent,
      onRequestRename: !isReadOnly ? openRename : undefined,
      onOpenPromotion: () => setPromotionOpen(true),
      onOpenPlacement: (_note, mode) => setPlacement(mode),
      onCopyLink: handleCopyLink,
      onRequestDelete: () => {
        setDeleteError(null)
        setConfirmDeleteOpen(true)
      },
      provider,
    })
  }, [
    copied,
    deletingNote,
    entry,
    handleCopyLink,
    isReadOnly,
    liveContent,
    onAddWidget,
    onEditPageSlug,
    onMutateContent,
    openRename,
    provider,
  ])

  const renameTargetEntry = renameTarget ?? entry

  const dialogs = entry ? (
    <>
      {!isReadOnly && (
        <Dialog
          open={renameOpen}
          onOpenChange={(open) => {
            if (!renaming) {
              setRenameOpen(open)
              if (!open) {
                setRenameError(null)
                setRenameTarget(null)
              }
            }
          }}
        >
          <DialogBackdrop />
          <DialogContent
            data-testid={TEST_IDS.NOTE_RENAME_DIALOG}
            className="max-w-md bg-popover text-popover-foreground border border-border"
          >
            <form onSubmit={(e) => void handleConfirmRename(e)} className="space-y-4">
              <DialogHeader>
                <DialogTitle>Rename note</DialogTitle>
                <DialogDescription>
                  Update the display title for &ldquo;{normalizeNoteTitle(renameTargetEntry?.title) || 'Untitled note'}&rdquo;.
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-1.5">
                <label htmlFor="note-rename-title-input" className="block text-xs font-medium text-foreground">
                  Title
                </label>
                <Input
                  id="note-rename-title-input"
                  type="text"
                  value={renameValue}
                  onValueChange={setRenameValue}
                  disabled={renaming}
                  autoFocus
                  placeholder="Enter note title…"
                  aria-label="Note title"
                  data-testid={TEST_IDS.NOTE_RENAME_INPUT}
                />
              </div>
              {renameError && (
                <p role="alert" className="text-sm text-destructive">
                  {renameError}
                </p>
              )}
              <DialogFooter className="gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={renaming}
                  onClick={() => {
                    setRenameOpen(false)
                    setRenameError(null)
                    setRenameTarget(null)
                  }}
                  data-testid={TEST_IDS.NOTE_RENAME_CANCEL}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={renaming || !normalizeNoteTitle(renameValue)}
                  data-testid={TEST_IDS.NOTE_RENAME_SUBMIT}
                >
                  {renaming ? 'Saving…' : 'Save title'}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}
      {placement !== null && (
        <NotePlacementDialog
          open
          onOpenChange={(open) => {
            if (!open) setPlacement(null)
          }}
          entry={entry}
          mode={placement}
          provider={provider}
          onSaved={(updated) => onUpdated?.(updated)}
          onCloned={(created) => {
            if (onCloned) onCloned(created)
            else void navigate(`${notePath(created.id)}?edit=1`)
          }}
        />
      )}
      <AlertDialog
        open={confirmDeleteOpen}
        onOpenChange={(open) => {
          if (!deletingNote) {
            setConfirmDeleteOpen(open)
            if (!open) setDeleteError(null)
          }
        }}
      >
        <AlertDialogBackdrop />
        <AlertDialogContent data-testid={TEST_IDS.NOTE_DELETE_DIALOG}>
          <DialogHeader>
            <AlertDialogTitle>Delete note?</AlertDialogTitle>
            <AlertDialogDescription>
              Permanently delete &ldquo;{entry.title || 'Untitled note'}&rdquo;? This cannot be undone.
              {blastRadius && (blastRadius.schedules > 0 || blastRadius.sessions > 0 || blastRadius.notebooks > 0) && (
                <span className="mt-2 block text-xs text-muted-foreground">
                  Removes {blastRadius.schedules} scheduled date{blastRadius.schedules === 1 ? '' : 's'} and detaches from{' '}
                  {blastRadius.notebooks} notebook{blastRadius.notebooks === 1 ? '' : 's'}. Existing{' '}
                  {blastRadius.sessions} logged session{blastRadius.sessions === 1 ? '' : 's'} and archived snapshots remain preserved.
                </span>
              )}
            </AlertDialogDescription>
          </DialogHeader>
          {deleteError && (
            <p role="alert" className="text-sm text-destructive">
              {deleteError}
            </p>
          )}
          <DialogFooter>
            <AlertDialogClose
              disabled={deletingNote}
              onClick={() => setDeleteError(null)}
              data-testid={TEST_IDS.NOTE_DELETE_CANCEL}
            >
              Cancel
            </AlertDialogClose>
            <AlertDialogClose
              value="confirm"
              data-variant="destructive"
              disabled={deletingNote}
              data-agent-confirm={`Deletes note "${entry.title || 'Untitled note'}" permanently`}
              action={() => handleConfirmDelete()}
              data-testid={TEST_IDS.NOTE_DELETE_CONFIRM}
            >
              {deletingNote ? 'Deleting…' : 'Delete forever'}
            </AlertDialogClose>
          </DialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  ) : null

  return {
    helpfulActions,
    placement,
    setPlacement,
    promotionOpen,
    setPromotionOpen,
    renameOpen,
    openRename,
    confirmDeleteOpen,
    setConfirmDeleteOpen,
    deletingNote,
    deleteError,
    copied,
    handleCopyLink,
    handleConfirmDelete,
    dialogs,
  }
}
