/**
 * NotebookLandingHeader — Unified Notebook Landing Page & Workspace Header (ADR 0010).
 *
 * Renders on `/notebook/:slug` above the notebook's stream, turning the Notebook's
 * landing note (`notebook/<slug>`) into an actionable workspace header with:
 * - Icon, title, slug, visibility badge, and member/override summary
 * - Editable description / README (saved directly to `notebook/<slug>`)
 * - Streamlined Wiki vs. Calendar mode switcher mapped to existing `LayoutMode`
 * - Direct `+ Add Note` and `+ Add Page` actions linked to the Notebook
 * - `Publish` entry point hook (`onOpenPublish`) plus visibility / edit / delete controls
 */
import { useState, type ReactNode } from 'react'
import {
  BookOpen,
  Calendar,
  FilePlus2,
  FileText,
  Globe,
  Loader2,
  Lock,
  Pencil,
  Plus,
  Send,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react'
import { Badge, Button } from '@bitcobblers/wod-wiki-ui/primitives'
import type { NotebookCapabilities } from '@bitcobblers/wod-wiki-core'
import type { LayoutMode } from '../../lib/viewSettingsStorage'
import { TEST_IDS } from '@/lib/testIds'
import { cn } from '@/lib/utils'

export type NotebookExperienceMode = 'wiki' | 'calendar'

export const WIKI_LAYOUTS: readonly LayoutMode[] = ['cards', 'rows', 'feed']
const CALENDAR_LAYOUTS: readonly LayoutMode[] = ['agenda', 'planner']

/** Maps a stream `LayoutMode` to its ADR 0010 `NotebookExperienceMode`. */
export function layoutToExperienceMode(layout: LayoutMode): NotebookExperienceMode {
  return CALENDAR_LAYOUTS.includes(layout) ? 'calendar' : 'wiki'
}

/** Returns the default `LayoutMode` when switching into a `NotebookExperienceMode`. */
export function experienceModeDefaultLayout(mode: NotebookExperienceMode): LayoutMode {
  return mode === 'calendar' ? 'agenda' : 'cards'
}

interface NotebookLandingHeaderProps {
  slug: string
  title: string
  icon?: string
  description?: string
  readmeBody?: string | null
  isPublic: boolean
  origin?: 'user' | 'default' | 'feed'
  caps: NotebookCapabilities
  memberCount: number
  datedCount: number
  undatedCount: number
  overrideCount: number
  layout: LayoutMode
  onModeChange: (mode: NotebookExperienceMode) => void
  onAddNote: () => void
  onAddPage: () => void
  onTogglePublic?: () => void
  togglingPublic?: boolean
  onEditNotebook?: () => void
  onDeleteNotebook?: () => void
  onSaveReadme?: (nextReadme: string) => Promise<void>
  onOpenPublish?: (notebookSlug: string) => void
  publishing?: boolean
  /** Optional rendered README markdown/WQL content (seed or user landing body). */
  renderedReadme?: ReactNode
  /** Optional supplemental controls (e.g. offline toggle, rules drawer). */
  extraActions?: ReactNode
}

export function NotebookLandingHeader({
  slug,
  title,
  icon,
  description,
  readmeBody,
  isPublic,
  origin,
  caps,
  memberCount,
  datedCount,
  undatedCount,
  overrideCount,
  layout,
  onModeChange,
  onAddNote,
  onAddPage,
  onTogglePublic,
  togglingPublic = false,
  onEditNotebook,
  onDeleteNotebook,
  onSaveReadme,
  onOpenPublish,
  publishing = false,
  renderedReadme,
  extraActions,
}: NotebookLandingHeaderProps) {
  const mode = layoutToExperienceMode(layout)
  const [editingReadme, setEditingReadme] = useState(false)
  const [readmeDraft, setReadmeDraft] = useState(readmeBody ?? '')
  const [savingReadme, setSavingReadme] = useState(false)

  const canAddContent = !caps.isSystem && origin !== 'feed'

  const handleStartEditReadme = () => {
    setReadmeDraft(readmeBody ?? '')
    setEditingReadme(true)
  }

  const handleSaveReadme = async () => {
    if (!onSaveReadme || savingReadme) return
    setSavingReadme(true)
    try {
      await onSaveReadme(readmeDraft)
      setEditingReadme(false)
    } catch {
      // Caller surfaces the error banner; keep the editor open so the user's draft is preserved.
    } finally {
      setSavingReadme(false)
    }
  }

  const visibilityLabel = caps.isBuiltIn
    ? 'Built-in'
    : origin === 'feed'
      ? 'Feed'
      : isPublic
        ? 'Public'
        : 'Private'

  const visibilityVariant = isPublic ? 'default' : 'secondary'

  return (
    <section
      aria-label={`${title} notebook workspace`}
      data-testid={TEST_IDS.NOTEBOOK_LANDING_HEADER}
      className="border-b border-border/70 bg-card px-4 py-4 sm:px-6 lg:px-8 space-y-4"
    >
      {/* Top row: Identity, visibility badge, metadata counts, and management actions */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            {icon && (
              <span
                aria-hidden="true"
                className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg border border-border bg-muted/50 text-base"
              >
                {icon}
              </span>
            )}
            <h1
              className="text-lg font-bold tracking-tight text-foreground truncate"
              data-testid={TEST_IDS.STREAM_PAGE_HEADING}
            >
              {title}
            </h1>
            <Badge
              variant={visibilityVariant}
              title={
                caps.isBuiltIn
                  ? caps.canEdit
                    ? 'Built-in notebook — slug is fixed and cannot be deleted, but title, description, icon, and README can be edited.'
                    : 'Built-in notebook — name and slug are fixed and cannot be renamed or deleted.'
                  : undefined
              }
              className="gap-1 font-mono text-[11px] uppercase tracking-wider"
            >
              {isPublic ? (
                <Globe className="size-3" aria-hidden="true" />
              ) : (
                <Lock className="size-3" aria-hidden="true" />
              )}
              <span>{visibilityLabel}</span>
            </Badge>
            <span className="font-mono text-xs text-muted-foreground">
              notebook/{slug}
            </span>
            {caps.isBuiltIn && !caps.canEdit && (
              <span
                className="text-xs text-muted-foreground/80"
                title="Built-in notebooks keep a fixed name and cannot be renamed or deleted."
              >
                · Fixed name
              </span>
            )}
          </div>

          {description && (
            <p className="text-sm text-muted-foreground max-w-2xl leading-relaxed">
              {description}
            </p>
          )}

          {/* Member & scoped override summary */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground tabular-nums">
            <span className="inline-flex items-center gap-1">
              <FileText className="size-3.5" aria-hidden="true" />
              <span>
                {memberCount} {memberCount === 1 ? 'note' : 'notes'}
              </span>
            </span>
            {memberCount > 0 && (
              <span className="text-muted-foreground/80">
                {undatedCount} wiki · {datedCount} dated
              </span>
            )}
            {overrideCount > 0 && (
              <span className="inline-flex items-center gap-1">
                <SlidersHorizontal className="size-3.5" aria-hidden="true" />
                <span>
                  {overrideCount} {overrideCount === 1 ? 'override' : 'overrides'}
                </span>
              </span>
            )}
          </div>
        </div>

        {/* Management & Publish actions */}
        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {extraActions}
          {caps.canTogglePublic && onOpenPublish && (
            <Button
              type="button"
              variant={isPublic ? 'default' : 'outline'}
              size="sm"
              disabled={publishing}
              aria-busy={publishing}
              data-testid={TEST_IDS.NOTEBOOK_DETAIL_PUBLISH}
              onClick={() => onOpenPublish(slug)}
              className="h-9 max-lg:min-h-11 gap-1.5 px-3 text-xs font-medium whitespace-nowrap"
            >
              {publishing ? (
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Send className="size-3.5" aria-hidden="true" />
              )}
              <span>Publish</span>
            </Button>
          )}
          {caps.canTogglePublic && onTogglePublic && (
            <Button
              type="button"
              variant={isPublic ? 'secondary' : 'outline'}
              size="sm"
              disabled={togglingPublic}
              aria-busy={togglingPublic}
              data-testid={TEST_IDS.NOTEBOOK_DETAIL_TOGGLE_PUBLIC}
              onClick={onTogglePublic}
              className="h-9 max-lg:min-h-11 gap-1.5 px-2.5 text-xs font-medium whitespace-nowrap"
            >
              {togglingPublic ? (
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
              ) : isPublic ? (
                <Lock className="size-3.5" aria-hidden="true" />
              ) : (
                <Globe className="size-3.5" aria-hidden="true" />
              )}
              <span>{isPublic ? 'Make Private' : 'Make Public'}</span>
            </Button>
          )}
          {caps.canEdit && onEditNotebook && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid={TEST_IDS.NOTEBOOK_DETAIL_EDIT}
              onClick={onEditNotebook}
              className="h-9 max-lg:min-h-11 gap-1.5 px-2.5 text-xs font-medium whitespace-nowrap"
            >
              <Pencil className="size-3.5" aria-hidden="true" />
              <span>Edit notebook</span>
            </Button>
          )}
          {caps.canDelete && onDeleteNotebook && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid={TEST_IDS.NOTEBOOK_DETAIL_DELETE}
              onClick={onDeleteNotebook}
              className="h-9 max-lg:min-h-11 gap-1.5 px-2.5 text-xs font-medium text-destructive hover:text-destructive whitespace-nowrap"
            >
              <Trash2 className="size-3.5" aria-hidden="true" />
              <span>Delete notebook</span>
            </Button>
          )}
        </div>
      </div>

      {/* Inline editable README section */}
      {editingReadme ? (
        <div className="rounded-lg border border-border bg-background p-3 space-y-2.5">
          <label
            htmlFor={`notebook-readme-input-${slug}`}
            className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground"
          >
            Notebook README (Markdown)
          </label>
          <textarea
            id={`notebook-readme-input-${slug}`}
            data-testid={TEST_IDS.NOTEBOOK_README_EDITOR}
            value={readmeDraft}
            onChange={(e) => setReadmeDraft(e.target.value)}
            rows={4}
            placeholder="Write an overview, coaching guide, or WQL embed links for this notebook…"
            className="w-full rounded-md border border-input bg-card px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring resize-y"
          />
          <div className="flex items-center justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={savingReadme}
              data-testid={TEST_IDS.NOTEBOOK_README_CANCEL_BTN}
              onClick={() => setEditingReadme(false)}
              className="h-9 text-xs"
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={savingReadme}
              aria-busy={savingReadme}
              data-testid={TEST_IDS.NOTEBOOK_README_SAVE_BTN}
              onClick={() => void handleSaveReadme()}
              className="h-9 text-xs"
            >
              {savingReadme ? 'Saving…' : 'Save README'}
            </Button>
          </div>
        </div>
      ) : renderedReadme ? (
        <div className="rounded-lg border border-border/60 bg-background/60 px-4 py-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              README
            </span>
            {caps.canEdit && onSaveReadme && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                data-testid={TEST_IDS.NOTEBOOK_README_EDIT_BTN}
                onClick={handleStartEditReadme}
                className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground gap-1"
              >
                <Pencil className="size-3" aria-hidden="true" />
                <span>Edit README</span>
              </Button>
            )}
          </div>
          {renderedReadme}
        </div>
      ) : null}

      {/* Workspace bar: Wiki vs Calendar switcher + direct Add Note / Add Page actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <div
          role="group"
          aria-label="Notebook workspace mode"
          className="inline-flex items-center rounded-lg border border-border bg-muted/40 p-0.5"
        >
          <button
            type="button"
            aria-pressed={mode === 'wiki'}
            data-testid={TEST_IDS.NOTEBOOK_MODE_WIKI}
            onClick={() => onModeChange('wiki')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors min-h-8 max-lg:min-h-10',
              mode === 'wiki'
                ? 'bg-card text-foreground border border-border/80'
                : 'text-muted-foreground hover:text-foreground border border-transparent',
            )}
          >
            <BookOpen className="size-3.5" aria-hidden="true" />
            <span>Wiki</span>
          </button>
          <button
            type="button"
            aria-pressed={mode === 'calendar'}
            data-testid={TEST_IDS.NOTEBOOK_MODE_CALENDAR}
            onClick={() => onModeChange('calendar')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors min-h-8 max-lg:min-h-10',
              mode === 'calendar'
                ? 'bg-card text-foreground border border-border/80'
                : 'text-muted-foreground hover:text-foreground border border-transparent',
            )}
          >
            <Calendar className="size-3.5" aria-hidden="true" />
            <span>Calendar</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {caps.canEdit && onSaveReadme && !renderedReadme && !editingReadme && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              data-testid={TEST_IDS.NOTEBOOK_README_EDIT_BTN}
              onClick={handleStartEditReadme}
              className="h-9 max-lg:min-h-11 gap-1.5 px-2.5 text-xs text-muted-foreground hover:text-foreground"
            >
              <Pencil className="size-3.5" aria-hidden="true" />
              <span>Add README</span>
            </Button>
          )}
          {canAddContent && (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid={TEST_IDS.NOTEBOOK_ADD_PAGE_BTN}
                onClick={onAddPage}
                className="h-9 max-lg:min-h-11 gap-1.5 px-3 text-xs font-medium whitespace-nowrap"
              >
                <FilePlus2 className="size-3.5" aria-hidden="true" />
                <span>+ Add Page</span>
              </Button>
              <Button
                type="button"
                variant="default"
                size="sm"
                data-testid={TEST_IDS.NOTEBOOK_ADD_NOTE_BTN}
                onClick={onAddNote}
                className="h-9 max-lg:min-h-11 gap-1.5 px-3 text-xs font-medium whitespace-nowrap"
              >
                <Plus className="size-3.5" aria-hidden="true" />
                <span>+ Add Note</span>
              </Button>
            </>
          )}
        </div>
      </div>
    </section>
  )
}
