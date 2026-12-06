import { useState } from 'react'
import {
  Check,
  Plus,
  Save,
  SlidersHorizontal,
} from 'lucide-react'
import {
  Button,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@bitcobblers/wod-wiki-ui/primitives'
import { TEST_IDS } from '@/lib/testIds'
import {
  getFieldsForLevel,
  type EntityLevel,
} from '../../lib/fieldProjection'
import type { LayoutMode, ViewSettings } from '../../lib/viewSettingsStorage'
import { LAYOUT_LABEL, LayoutIcon } from './layoutMeta'

export interface StreamViewPopoverProps {
  level: EntityLevel
  settings: ViewSettings
  /** Effective URL/route-resolved layout; falls back to persisted `settings.layout`. */
  layout?: LayoutMode
  availableLayouts: readonly LayoutMode[]
  onLayoutChange: (layout: LayoutMode) => void
  onToggleField: (fieldId: string) => void
  onOpenQuerySettings?: () => void
  /** Optional creation action inside the View menu (avoids duplicating standalone header chrome). */
  addActionLabel?: string
  onAddAction?: () => void
  /** Optional dashboard promotion action inside the View menu. */
  onAddToDashboard?: () => void
  addToDashboardDisabled?: boolean
}

export function StreamViewPopover({
  level,
  settings,
  layout,
  availableLayouts,
  onLayoutChange,
  onToggleField,
  onOpenQuerySettings,
  addActionLabel,
  onAddAction,
  onAddToDashboard,
  addToDashboardDisabled = false,
}: StreamViewPopoverProps) {
  const [open, setOpen] = useState(false)
  const activeLayout = layout ?? settings.layout
  const fields = getFieldsForLevel(level)
  const visibleSet = new Set(settings.visibleFields)
  const visibleCount = fields.filter((f) => visibleSet.has(f.id)).length
  const hasFooterActions = Boolean(onAddAction || onAddToDashboard || onOpenQuerySettings)
  const isFiveLayouts = availableLayouts.length === 5
  const layoutGridClass =
    availableLayouts.length === 2
      ? 'grid-cols-2'
      : availableLayouts.length === 3
        ? 'grid-cols-3'
        : availableLayouts.length === 4
          ? 'grid-cols-2 sm:grid-cols-4'
          : isFiveLayouts
            ? 'grid-cols-5'
            : 'grid-cols-2 sm:grid-cols-3'

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label={`View: ${LAYOUT_LABEL[activeLayout]}`}
            data-testid={TEST_IDS.STREAM_VIEW_POPOVER_TRIGGER}
            className="h-8 gap-1.5 px-2 text-xs font-semibold"
          />
        }
      >
        <SlidersHorizontal className="size-3.5 text-muted-foreground" aria-hidden="true" />
        <span>{LAYOUT_LABEL[activeLayout]}</span>
      </PopoverTrigger>

      <PopoverContent
        align="end"
        sideOffset={6}
        data-testid={TEST_IDS.STREAM_VIEW_POPOVER_CONTENT}
        className="w-80 space-y-3 p-3"
      >
        <div>
          <p className="mb-1.5 text-xs font-semibold uppercase tracking-[0.065em] text-muted-foreground">
            Layout
          </p>
          <div
            className={`grid ${layoutGridClass} gap-px overflow-hidden rounded-md border border-border bg-border`}
            role="group"
            aria-label="Stream layout"
          >
            {availableLayouts.map((mode) => {
              const active = activeLayout === mode
              return (
                <button
                  key={mode}
                  type="button"
                  onClick={() => {
                    onLayoutChange(mode)
                    setOpen(false)
                  }}
                  aria-pressed={active}
                  className={`inline-flex items-center justify-center text-xs transition-colors motion-reduce:transition-none max-lg:min-h-11 ${
                    isFiveLayouts ? 'flex-col gap-1 px-1 py-2' : 'gap-1.5 px-2 py-1.5'
                  } ${
                    active
                      ? 'bg-primary/12 font-semibold text-primary'
                      : 'bg-card text-muted-foreground hover:bg-muted/50 hover:text-foreground'
                  }`}
                >
                  <LayoutIcon mode={mode} className="size-3.5 shrink-0" />
                  <span className="truncate">{LAYOUT_LABEL[mode]}</span>
                </button>
              )
            })}
          </div>
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
              Visible fields
            </p>
            <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
              {visibleCount}/{fields.length}
            </span>
          </div>
          <div className="max-h-48 overflow-y-auto rounded-md border border-border/80 bg-muted/15 p-1">
            <div className="grid grid-cols-2 gap-0.5">
              {fields.map((field) => {
                const active = visibleSet.has(field.id)
                return (
                  <button
                    key={field.id}
                    type="button"
                    onClick={() => onToggleField(field.id)}
                    aria-pressed={active}
                    className={`flex items-center justify-between gap-1.5 rounded-sm px-2 py-1.5 text-left text-xs transition-colors max-lg:min-h-11 ${
                      active
                        ? 'bg-card font-medium text-foreground'
                        : 'text-muted-foreground hover:bg-card/60 hover:text-foreground'
                    }`}
                  >
                    <span className="truncate">{field.label}</span>
                    <span
                      className={`inline-flex size-3.5 shrink-0 items-center justify-center rounded-[3px] border ${
                        active
                          ? 'border-primary bg-primary text-primary-foreground'
                          : 'border-border bg-background'
                      }`}
                    >
                      {active && <Check className="size-2.5" aria-hidden="true" />}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        </div>

        {hasFooterActions && (
          <div className="space-y-0.5 border-t border-border/60 pt-2">
            {onAddAction && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setOpen(false)
                  onAddAction()
                }}
                data-testid={TEST_IDS.STREAM_VIEW_ADD_ACTION}
                className="h-8 max-lg:min-h-11 w-full justify-start gap-2 rounded-sm text-xs font-medium"
              >
                <Plus className="size-3.5" aria-hidden="true" />
                <span>{(addActionLabel ?? 'Add').replace(/^\+\s*/, '')}</span>
              </Button>
            )}
            {onAddToDashboard && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={addToDashboardDisabled}
                onClick={() => {
                  setOpen(false)
                  onAddToDashboard()
                }}
                data-testid={TEST_IDS.SAVE_STREAM_QUERY}
                className="h-8 max-lg:min-h-11 w-full justify-start gap-2 rounded-sm text-xs font-medium"
              >
                <Save className="size-3.5" aria-hidden="true" />
                <span>Add to dashboard</span>
              </Button>
            )}
            {onOpenQuerySettings && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setOpen(false)
                  onOpenQuerySettings()
                }}
                className="h-8 max-lg:min-h-11 w-full justify-start rounded-sm text-xs"
              >
                Configure view defaults…
              </Button>
            )}
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}
