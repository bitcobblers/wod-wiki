/**
 * MobileDetentSheet — tactile full-width bottom sheet (<1024px) with two snap
 * detents (`65dvh` compact peek and `92dvh` expanded), swipe-down-to-dismiss,
 * tap-handle toggle, backdrop dimming, focus management, and Escape handling.
 */
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import { TEST_IDS } from '@/lib/testIds'

export type SheetDetent = 'compact' | 'expanded'

export interface MobileDetentSheetProps {
  open: boolean
  onClose: () => void
  ariaLabel: string
  testId?: string
  backdropTestId?: string
  dataPeekMode?: string
  initialDetent?: SheetDetent
  header: React.ReactNode
  footer?: React.ReactNode
  children: React.ReactNode
}

const COMPACT_VH = 65
const EXPANDED_VH = 92

export function MobileDetentSheet({
  open,
  onClose,
  ariaLabel,
  testId,
  backdropTestId,
  dataPeekMode,
  initialDetent = 'compact',
  header,
  footer,
  children,
}: MobileDetentSheetProps) {
  const [detent, setDetent] = useState<SheetDetent>(initialDetent)
  const [dragOffsetPx, setDragOffsetPx] = useState(0)
  const [dragging, setDragging] = useState(false)

  const sheetRef = useRef<HTMLDivElement>(null)
  const dragStartYRef = useRef<number | null>(null)
  const pointerMovedRef = useRef(false)
  const previousFocusRef = useRef<HTMLElement | null>(null)

  // Reset detent when opened
  useEffect(() => {
    if (open) {
      setDetent(initialDetent)
      setDragOffsetPx(0)
      setDragging(false)
    }
  }, [open, initialDetent])

  // Move focus into the dialog when opened and restore on close
  useLayoutEffect(() => {
    if (!open) return
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    sheetRef.current?.focus({ preventScroll: true })
    return () => {
      const prev = previousFocusRef.current
      previousFocusRef.current = null
      if (prev && prev.isConnected) {
        prev.focus({ preventScroll: true })
      }
    }
  }, [open])

  // Escape dismissal
  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onClose()
      }
    }
    document.addEventListener('keydown', onKeyDown, true)
    return () => document.removeEventListener('keydown', onKeyDown, true)
  }, [open, onClose])

  const handlePointerDown = useCallback((e: React.PointerEvent<HTMLButtonElement>) => {
    dragStartYRef.current = e.clientY
    pointerMovedRef.current = false
    setDragging(true)
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId)
    } catch {
      // Ignore synthetic events in JSDOM
    }
  }, [])

  const handlePointerMove = useCallback((e: React.PointerEvent<HTMLButtonElement>) => {
    if (dragStartYRef.current === null) return
    const delta = e.clientY - dragStartYRef.current
    if (Math.abs(delta) > 8) {
      pointerMovedRef.current = true
    }
    setDragOffsetPx(delta)
  }, [])

  const finishDrag = useCallback(() => {
    if (dragStartYRef.current === null) return
    const delta = dragOffsetPx
    const wasDrag = pointerMovedRef.current
    dragStartYRef.current = null
    setDragging(false)
    setDragOffsetPx(0)

    if (!wasDrag) {
      // Plain tap on handle toggles between 65dvh compact and 92dvh expanded
      setDetent((prev) => (prev === 'compact' ? 'expanded' : 'compact'))
      return
    }

    if (delta < -45) {
      setDetent('expanded')
      return
    }

    if (detent === 'expanded') {
      if (delta > 220) {
        onClose()
      } else if (delta > 60) {
        setDetent('compact')
      }
      return
    }

    // Compact detent: drag down > 90px dismisses
    if (delta > 90) {
      onClose()
    }
  }, [detent, dragOffsetPx, onClose])

  if (!open) return null

  const baseVh = detent === 'expanded' ? EXPANDED_VH : COMPACT_VH
  const clampedOffset = Math.max(-220, Math.min(480, dragOffsetPx))
  const heightStyle =
    dragging && clampedOffset !== 0
      ? `clamp(24dvh, calc(${baseVh}dvh - ${clampedOffset}px), 96dvh)`
      : `${baseVh}dvh`

  return (
    <>
      <button
        type="button"
        tabIndex={-1}
        aria-label={`Close ${ariaLabel}`}
        data-testid={backdropTestId}
        onClick={onClose}
        className="fixed inset-0 z-40 bg-foreground/35 dark:bg-black/55 backdrop-blur-[2px] cursor-default"
      />
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
        tabIndex={-1}
        data-testid={testId}
        data-peek-mode={dataPeekMode}
        data-detent={detent}
        style={{ height: heightStyle }}
        className={cn(
          'fixed inset-x-0 bottom-0 z-50 flex w-full flex-col overflow-hidden rounded-t-2xl border-t border-border bg-card text-card-foreground shadow-2xl outline-none',
          !dragging && 'transition-[height] duration-200 ease-out motion-reduce:transition-none',
        )}
      >
        {/* Drag handle pill — tap toggles 65dvh / 92dvh, drag down dismisses */}
        <button
          type="button"
          data-testid={TEST_IDS.MOBILE_PEEK_HANDLE}
          aria-label={detent === 'compact' ? 'Expand sheet' : 'Collapse sheet'}
          aria-expanded={detent === 'expanded'}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishDrag}
          onPointerCancel={finishDrag}
          onClick={(e) => {
            // Keyboard activation (Enter/Space) when no pointer event ran
            if (e.detail === 0) {
              setDetent((prev) => (prev === 'compact' ? 'expanded' : 'compact'))
            }
          }}
          className="flex min-h-11 w-full shrink-0 touch-none items-center justify-center bg-card/95 cursor-grab active:cursor-grabbing focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring"
        >
          <span className="h-1.5 w-11 rounded-full bg-muted-foreground/35" aria-hidden="true" />
        </button>

        {/* Sheet Header */}
        <div className="shrink-0">{header}</div>

        {/* Scrollable Sheet Body */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>

        {/* Sticky Thumb-Zone Footer */}
        {footer && (
          <div className="shrink-0 border-t border-border bg-card/95 backdrop-blur-md pb-[env(safe-area-inset-bottom,0px)]">
            {footer}
          </div>
        )}
      </div>
    </>
  )
}
