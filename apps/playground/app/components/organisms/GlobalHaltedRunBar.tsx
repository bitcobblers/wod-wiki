/**
 * GlobalHaltedRunBar — Persistent shell-level banner for paused or interrupted
 * workout runs across EVERY non-`/run` route.
 *
 * Mount once inside `AppContent.tsx` (or `SidebarLayout.tsx`) without any
 * route-allowlist guard:
 *   `<GlobalHaltedRunBar />`
 *
 * Behavior:
 * - Automatically hides itself on `/run/*` routes (where `WallClockPage` owns
 *   the live timer or route-scoped recovery notice).
 * - Registers with `activeRunStore` so inline `<HaltedRunNotice noteId={…} />`
 *   instances inside `NoteEditor` suppress duplicates while this global bar is
 *   active.
 * - Uses semantic `DESIGN.md` tokens (`--warning`, `--destructive`, `--primary`,
 *   `--card`, `--border`) and `≥44px` (`min-h-11 min-w-11`) touch targets for
 *   `Resume`, `Save partial`, `Retry save`, and `Discard`/`Dismiss`.
 */

import React, { useEffect } from 'react'
import { useInRouterContext, useLocation } from 'react-router-dom'
import { HaltedRunNotice } from '@/components/organisms/editor/RuntimeTimerPanel'
import { useActiveRunStore } from '@/stores/activeRunStore'

const RUN_ROUTE_RE = /^\/run(?:\/|$)/

export interface GlobalHaltedRunBarProps {
  /** Optional className forwarded to the outer region wrapper. */
  className?: string
}

function GlobalHaltedRunBarInner({
  pathname,
  className,
}: {
  pathname: string
  className?: string
}) {
  const isRunRoute = RUN_ROUTE_RE.test(pathname)

  useEffect(() => {
    if (isRunRoute) return
    return useActiveRunStore.getState().registerGlobalHaltedBar()
  }, [isRunRoute])

  if (isRunRoute) return null

  return (
    <div
      data-global-halted-run-bar="true"
      className={`w-full max-w-full shrink-0 ${className ?? ''}`}
    >
      <HaltedRunNotice variant="global" />
    </div>
  )
}

function RoutedGlobalHaltedRunBar({ className }: GlobalHaltedRunBarProps) {
  const { pathname } = useLocation()
  return <GlobalHaltedRunBarInner pathname={pathname} className={className} />
}

export const GlobalHaltedRunBar: React.FC<GlobalHaltedRunBarProps> = ({ className }) => {
  const inRouter = useInRouterContext()
  if (inRouter) {
    return <RoutedGlobalHaltedRunBar className={className} />
  }
  const fallbackPathname = typeof window !== 'undefined' ? window.location.pathname : '/'
  return <GlobalHaltedRunBarInner pathname={fallbackPathname} className={className} />
}
