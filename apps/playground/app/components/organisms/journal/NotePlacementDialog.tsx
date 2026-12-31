/**
 * NotePlacementDialog — one note's placement: the pages it sits on, its
 * source lineage ('relationships'), or an independent clone to a date/page
 * ('clone').
 *
 * Placement is many-to-many: a note may sit on several pages at once, and a
 * page may hold several notes. The dialog therefore lists every placement
 * and offers three membership operations on it — add, remove, move. It
 * never clones or deletes the note to change where it appears, and the
 * note's canonical route (/note/<id>) never changes.
 *
 * Classification (tags, category) is a different axis and is not edited
 * here.
 */

import { useEffect, useRef, useState, type SyntheticEvent } from 'react'
import { EditorDialog } from '@bitcobblers/wod-wiki-ui'
import { Button } from "@bitcobblers/wod-wiki-ui/primitives";
import { TEST_IDS } from '@/lib/testIds'
import { cn } from '@/lib/utils'
import type { HistoryRecord } from '@/types/history';
import type { IContentProvider } from '@/types/content-provider';
import type { NotePlacement, ScheduleItem } from '@bitcobblers/wod-wiki-core';
import { notePath } from '../../../lib/routes'
import { resolveNoteBodyForClone } from '@/services/feed/feedCatalog'
import { journalNotes } from '../../../services/journalNotes'
import { journalSchedule } from '../../../services/journalSchedule'
import { parseJournalDate } from '../../../services/parseJournalDate'
import { getTodayDateKey } from '../../../services/dateUtils'
import { slugifyRoute } from './CreateJournalNoteDialog'
export type NotePlacementMode = 'relationships' | 'clone'

export interface NotePlacementDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  entry: HistoryRecord
  mode: NotePlacementMode
  provider: IContentProvider
  /** Relationships mode: called with the updated entry after a successful save. */
  onSaved?: (entry: HistoryRecord) => void
  /** Clone mode: called with the newly created independent note. */
  onCloned?: (entry: HistoryRecord) => void
}

const fieldClass =
  'h-11 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'

/** A placement as the dialog shows it: a date page or a named page. */
function placementLabel(placement: NotePlacement): string {
  if (placement.date) return placement.date
  return `/page/${placement.slug ?? placement.pageId}`
}

export function NotePlacementDialog({
  open,
  onOpenChange,
  entry,
  mode,
  provider,
  onSaved,
  onCloned,
}: NotePlacementDialogProps) {
  const [date, setDate] = useState('')
  const [slug, setSlug] = useState('')
  const [source, setSource] = useState('')
  const [candidates, setCandidates] = useState<HistoryRecord[]>([])
  const [selectedPlacementPageId, setSelectedPlacementPageId] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inFlight = useRef(false)
  // Re-seed from placement primitives only: a background content autosave
  // produces a new entry object without touching the form.
  const entryId = entry.id
  const entryDate = entry.journalDate
  const entrySource = entry.sourceId
  useEffect(() => {
    if (!open) return
    // The target fields name the page to place on (or move to) — in
    // relationships mode they start empty so an action never re-places the
    // note where it already is. A clone inherits the original's date.
    setDate(mode === 'clone' ? (entryDate ?? getTodayDateKey()) : '')
    setSlug('')
    setSource(entrySource ?? '')
    setError(null)
  }, [open, mode, entryId, entryDate, entrySource])

  useEffect(() => {
    if (!open || mode !== 'relationships') return
    let cancelled = false
    provider
      .getRecords()
      .then((all) => {
        if (!cancelled) setCandidates(all.filter((e) => e.id !== entry.id && e.seedOrigin !== 'seed' && !e.sourceId?.startsWith('notebook:')))
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [open, mode, provider, entry.id])

  const isClone = mode === 'clone'
  const listId = `note-placement-sources-${entry.id}`
  const placements = entry.placements ?? []
  const suggestedSlug = slugifyRoute(entry.title) || `page-${entry.id.slice(0, 8)}`
  const close = () => {
    if (inFlight.current) return
    onOpenChange(false)
  }

  /** Run one membership operation and surface the updated entry. */
  const runPlacementChange = async (change: () => Promise<HistoryRecord>) => {
    if (inFlight.current) return
    inFlight.current = true
    setSaving(true)
    setError(null)
    try {
      onSaved?.(await change())
      onOpenChange(false)
    } catch {
      setError('Could not save — your fields are kept. Try again.')
    } finally {
      inFlight.current = false
      setSaving(false)
    }
  }

  const handleAddPlacement = async () => {
    if (inFlight.current) return
    const nextDate = date.trim()
    const nextSlug = slug.trim()
    if (!nextDate && !nextSlug) {
      setError('Choose a journal date or a named page to place the note on.')
      return
    }
    if (nextDate && nextSlug) {
      setError('Choose a journal date OR a named page — a placement names one page, never both.')
      return
    }
    if (nextDate && !parseJournalDate(nextDate)) {
      setError('Enter a valid date (YYYY-MM-DD).')
      return
    }
    const target = nextDate ? { date: nextDate } : { slug: nextSlug }
    await runPlacementChange(() => provider.addRecordPlacement(entry.id, target))
  }

  const handleRemovePlacement = async (pageId: string) => {
    await runPlacementChange(() => provider.removeRecordPlacement(entry.id, pageId))
  }

  const validateMoveTarget = (sourcePlacement: NotePlacement): { date?: string; slug?: string } | null => {
    const nextDate = date.trim()
    const nextSlug = slug.trim()
    if (!nextDate && !nextSlug) {
      setError('Choose a journal date or named page to move the note to.')
      return null
    }
    if (nextDate && nextSlug) {
      setError('Choose a journal date OR a named page — a move targets one page, never both.')
      return null
    }
    if (nextDate && !parseJournalDate(nextDate)) {
      setError('Enter a valid date (YYYY-MM-DD).')
      return null
    }
    if (sourcePlacement.date === nextDate || (sourcePlacement.slug && sourcePlacement.slug === nextSlug)) {
      setError('The note is already placed on this page. Choose a different destination.')
      return null
    }
    return nextDate ? { date: nextDate } : { slug: nextSlug }
  }

  const handleMovePlacement = async (pagePlacement: NotePlacement) => {
    setSelectedPlacementPageId(pagePlacement.pageId)
    if (!date.trim() && !slug.trim()) {
      setError(`Selected ${placementLabel(pagePlacement)} to move. Choose a new destination date or named page below, then click "Move to this page".`)
      return
    }
    const target = validateMoveTarget(pagePlacement)
    if (!target) return
    await runPlacementChange(() => provider.moveRecordPlacement(entry.id, pagePlacement.pageId, target))
  }

  const handleMoveToPage = async () => {
    if (inFlight.current) return
    const fromPlacement = selectedPlacementPageId
      ? placements.find(p => p.pageId === selectedPlacementPageId)
      : placements[0]
    if (!fromPlacement) {
      setError('No placement available to move from.')
      return
    }
    const target = validateMoveTarget(fromPlacement)
    if (!target) return
    await runPlacementChange(() => provider.moveRecordPlacement(entry.id, fromPlacement.pageId, target))
  }
  const handleSubmit = async (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (inFlight.current) return
    inFlight.current = true
    setSaving(true)
    setError(null)
    try {
      const nextDate = date.trim()
      const nextSlug = slug.trim()
      const nextSource = source.trim()

      const parsedDate = nextDate === '' ? null : parseJournalDate(nextDate)
      if (nextDate && !parsedDate) {
        setError('Enter a valid date (YYYY-MM-DD).')
        return
      }

      if (isClone) {
        if (!nextDate && !nextSlug) {
          setError('Choose a destination date or named page for the clone.')
          return
        }
        // Body-lazy Feed stubs (index-only subscriptions, empty `rawContent`)
        // hydrate their body from the upstream feed before cloning so the
        // copy never lands empty. Empty non-feed notes clone as-is.
        let cloneBody = entry.rawContent
        let cloneTitle = entry.title
        let cloneTags = entry.tags
        if (!cloneBody) {
          try {
            const body = await resolveNoteBodyForClone(entry.id)
            if (body) {
              cloneBody = body.rawContent
              cloneTitle = body.title || entry.title
              cloneTags = body.tags.length > 0 ? body.tags : entry.tags
            }
          } catch (err) {
            setError(err instanceof Error ? err.message : 'The source note has no downloaded content to clone.')
            return
          }
        }
        const created = await journalNotes.create({
          journalDate: nextDate || undefined,
          slug: nextSlug || undefined,
          title: cloneTitle,
          rawContent: cloneBody,
          tags: cloneTags,
          sourceId: entry.id,
          type: 'journal',
        })
        onCloned?.(created)
        onOpenChange(false)
        return
      }

      const patch: { sourceId?: string | null; targetDate?: number } = {}
      if (nextSource !== (entrySource ?? '')) {
        if (nextSource === '') {
          patch.sourceId = null
        } else {
          try {
            const resolved = await journalNotes.resolve(nextSource)
            if (!resolved || resolved.id === entry.id) {
              setError('Source note not found.')
              return
            }
            patch.sourceId = resolved.id
          } catch {
            setError('Source note not found.')
            return
          }
        }
      }

      if (Object.keys(patch).length === 0) {
        onOpenChange(false)
        return
      }

      const updated = await provider.updateRecord(entry.id, patch)
      onSaved?.(updated)
      onOpenChange(false)
    } catch {
      setError('Could not save — your fields are kept. Try again.')
    } finally {
      inFlight.current = false
      setSaving(false)
    }
  }

  return (
    <EditorDialog
      open={open}
      onClose={close}
      title={isClone ? 'Clone note' : 'Note placements'}
      description={isClone ? 'Independent copy. Results and attachments are not copied.' : undefined}
      presentation="sheet"
      footer={
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" size="lg" onClick={close} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="note-placement-form" size="lg" disabled={saving} data-testid={isClone ? TEST_IDS.PLACEMENT_CLONE_SUBMIT_BTN : undefined}>
            {saving ? 'Saving…' : isClone ? 'Clone' : 'Save lineage'}
          </Button>
        </div>
      }
    >
      <form id="note-placement-form" onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
        {!isClone && (
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">Note path</span>
            <code className="rounded bg-muted px-2.5 py-1.5 font-mono text-xs text-muted-foreground select-all">
              {notePath(entry.id)}
            </code>
            <p className="text-xs text-muted-foreground">
              The note keeps this address wherever it is placed.
            </p>
          </div>
        )}

        {!isClone && (
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">Pages</span>
            {placements.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                This note is not placed on any page yet.
              </p>
            ) : (
              <ul className="flex flex-col gap-1.5">
                {placements.map((placement) => {
                  const isSelectedForMove = selectedPlacementPageId === placement.pageId
                  return (
                    <li
                      key={placement.pageId}
                      className={cn(
                        'flex items-center justify-between gap-2 rounded border px-2.5 py-1.5 transition-colors',
                        isSelectedForMove ? 'border-primary bg-primary/5' : 'border-border',
                      )}
                    >
                      <span className="font-mono text-xs flex items-center gap-1.5">
                        {placementLabel(placement)}
                        {isSelectedForMove && (
                          <span className="text-[10px] text-primary font-medium font-sans">(moving)</span>
                        )}
                      </span>
                      <span className="flex items-center gap-1">
                        <Button
                          type="button"
                          variant={isSelectedForMove ? 'default' : 'outline'}
                          size="sm"
                          disabled={saving}
                          onClick={() => void handleMovePlacement(placement)}
                          data-testid={TEST_IDS.PLACEMENT_MOVE_BTN}
                        >
                          Move
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={saving}
                          onClick={() => void handleRemovePlacement(placement.pageId)}
                          data-testid={TEST_IDS.PLACEMENT_REMOVE_BTN}
                        >
                          Remove
                        </Button>
                      </span>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        )}

        {!isClone && (
          <NoteSchedulesSection entryId={entry.id} disabled={saving} />
        )}

        <div className="flex flex-col gap-1.5">
          <label htmlFor="note-placement-date" className="text-sm font-medium">
            Journal date
          </label>
          <input
            id="note-placement-date"
            type="date"
            className={fieldClass}
            value={date}
            onChange={(e) => setDate(e.target.value)}
            disabled={saving}
            data-testid={TEST_IDS.PLACEMENT_DATE_INPUT}
          />
          <p className="text-xs text-muted-foreground">
            {isClone
              ? 'Defaults to the note\u2019s date.'
              : 'The calendar page to place the note on, or to move it to.'}
          </p>
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="note-placement-slug" className="text-sm font-medium">
              Named page
            </label>
            {!slug && suggestedSlug && (
              <button
                type="button"
                onClick={() => setSlug(suggestedSlug)}
                disabled={saving}
                data-testid="note-placement-suggest-slug"
                className="text-xs font-medium text-primary hover:underline"
              >
                Use suggested: /page/{suggestedSlug}
              </button>
            )}
          </div>
          <input
            id="note-placement-slug"
            type="text"
            className={fieldClass}
            value={slug}
            onChange={(e) => setSlug(e.target.value)}
            placeholder={`e.g. ${suggestedSlug}`}
            autoCapitalize="none"
            spellCheck={false}
            disabled={saving}
            data-testid={TEST_IDS.PLACEMENT_SLUG_INPUT}
          />
          <p className="text-xs text-muted-foreground">
            The /page/&lt;slug&gt; page to place the note on, or to move it to. Typing an
            existing page&apos;s slug shares that page with its notes — it does not
            create a unique copy.
          </p>
        </div>

        {!isClone && (
          <div className="flex gap-2">
            <Button type="button" size="lg" className="flex-1" disabled={saving} onClick={() => void handleAddPlacement()} data-testid={TEST_IDS.PLACEMENT_ADD_BTN}>
              {saving ? 'Saving…' : 'Place on this page'}
            </Button>
            {placements.length > 0 && (
              <Button type="button" variant="outline" size="lg" className="flex-1" disabled={saving} onClick={() => void handleMoveToPage()}>
                {saving ? 'Saving…' : 'Move to this page'}
              </Button>
            )}
          </div>
        )}

        {isClone ? null : (
          <div className="flex flex-col gap-1.5">
            <label htmlFor="note-placement-source" className="text-sm font-medium">
              Source note
            </label>
            <input
              id="note-placement-source"
              type="text"
              className={fieldClass}
              value={source}
              onChange={(e) => setSource(e.target.value)}
              list={listId}
              autoCapitalize="none"
              spellCheck={false}
              disabled={saving}
            />
            <datalist id={listId}>
              {candidates.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title || 'Untitled'}
                </option>
              ))}
            </datalist>
            <p className="text-xs text-muted-foreground">Leave empty to clear.</p>
          </div>
        )}

        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </form>
    </EditorDialog>
  )
}

function NoteSchedulesSection({ entryId, disabled }: { entryId: string; disabled: boolean }) {
  const [items, setItems] = useState<ScheduleItem[]>([])
  const [newDate, setNewDate] = useState('')
  const [newSlot, setNewSlot] = useState('')
  const [busy, setBusy] = useState(false)
  const [schedError, setSchedError] = useState<string | null>(null)

  const reload = () => {
    journalSchedule.listForNote(entryId).then(setItems).catch(() => {})
  }
  useEffect(() => {
    reload()
  }, [entryId])

  const handleSchedule = async () => {
    if (!newDate.trim() || !parseJournalDate(newDate.trim())) {
      setSchedError('Enter a valid date (YYYY-MM-DD) to schedule.')
      return
    }
    setBusy(true)
    setSchedError(null)
    try {
      await journalSchedule.scheduleNote({
        noteId: entryId,
        date: newDate.trim(),
        ...(newSlot.trim() ? { slot: newSlot.trim() } : {}),
      })
      setNewDate('')
      setNewSlot('')
      reload()
    } catch (err) {
      setSchedError(err instanceof Error ? err.message : 'Could not add schedule date.')
    } finally {
      setBusy(false)
    }
  }

  const handleRemove = async (scheduleId: string) => {
    setBusy(true)
    setSchedError(null)
    try {
      await journalSchedule.removeItem(scheduleId)
      reload()
    } catch {
      setSchedError('Could not remove scheduled date.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div data-testid={TEST_IDS.NOTE_SCHEDULES_TAB} className="flex flex-col gap-2 rounded-lg border border-border/60 bg-muted/20 p-3">
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium">Schedules ({items.length})</span>
      </div>
      {items.length === 0 ? (
        <p className="text-xs text-muted-foreground">Not scheduled onto any calendar days yet.</p>
      ) : (
        <ul className="space-y-1.5">
          {items.map((item) => (
            <li key={item.id} className="flex items-center justify-between gap-2 rounded border border-border/50 bg-background px-2.5 py-1.5 text-xs">
              <span className="font-mono">
                {item.date}
                {item.slot ? ` · ${item.slot}` : ''}
                {item.status !== 'planned' ? ` (${item.status})` : ''}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={disabled || busy}
                onClick={() => void handleRemove(item.id)}
              >
                Unschedule
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-1.5 pt-1">
        <input
          type="date"
          aria-label="Add scheduled date"
          value={newDate}
          onChange={(e) => setNewDate(e.target.value)}
          disabled={disabled || busy}
          className="h-9 flex-1 min-w-[130px] rounded-md border border-input bg-background px-2.5 text-xs"
        />
        <input
          type="text"
          aria-label="Optional slot"
          placeholder="Slot (e.g. AM)"
          value={newSlot}
          onChange={(e) => setNewSlot(e.target.value)}
          disabled={disabled || busy}
          className="h-9 w-28 rounded-md border border-input bg-background px-2.5 text-xs"
        />
        <Button
          type="button"
          size="sm"
          disabled={disabled || busy || !newDate}
          onClick={() => void handleSchedule()}
        >
          Schedule
        </Button>
      </div>
      {schedError && <p className="text-xs text-destructive">{schedError}</p>}
    </div>
  )
}
