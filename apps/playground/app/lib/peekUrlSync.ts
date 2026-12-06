/**
 * peekUrlSync — Back-safe `?peek=` URL history synchronization for mobile
 * detent bottom sheets (<1024px).
 *
 * When a peek bottom sheet opens on mobile, pushes a `?peek=<token>` history
 * entry onto the current route so browser Back or OS mobile edge-swipe closes
 * the bottom sheet cleanly without navigating away from the underlying list or
 * losing scroll position.
 */
import { useCallback, useEffect, useRef } from 'react'
import { useInRouterContext, useLocation, useNavigate } from 'react-router-dom'
import type { EntityPeekTarget } from '../nav/navTypes'

export function encodeEntityPeekParam(target: EntityPeekTarget | null): string | null {
  if (!target) return null
  switch (target.kind) {
    case 'effort':
      return `effort:${target.slug}`
    case 'equipment':
      return `equipment:${target.slug}`
    case 'tag':
      return `tag:${target.tagType ?? 'general'}:${target.label}`
    case 'note':
      return `note:${target.noteId}`
    case 'notebook':
      return `notebook:${target.slug}`
    case 'day':
      return `day:${target.date}`
    case 'unrecognized':
      return `unrecognized:${target.term}`
    case 'schedule':
      return 'schedule'
  }
}

export function useMobilePeekHistorySync(options: {
  enabled: boolean
  peekValue: string | null
  onDismissFromHistory: () => void
}): {
  /** Dismiss the peek sheet cleanly and pop/strip `?peek=` from history. */
  dismissWithHistory: () => void
  /** Clear local history tracking before navigating away via a link inside the sheet. */
  prepareNavigateAway: () => void
  /** True when the current URL carries `?peek=` from this sheet (use `replace` on outbound links). */
  hasPeekInUrl: boolean
} {
  const inRouter = useInRouterContext()
  if (!inRouter) {
    return {
      dismissWithHistory: options.onDismissFromHistory,
      prepareNavigateAway: options.onDismissFromHistory,
      hasPeekInUrl: false,
    }
  }
  // Safe: `inRouter` is invariant across the component's lifetime.
  // eslint-disable-next-line react-hooks/rules-of-hooks
  return useMobilePeekHistorySyncInner(options)
}

function useMobilePeekHistorySyncInner({
  enabled,
  peekValue,
  onDismissFromHistory,
}: {
  enabled: boolean
  peekValue: string | null
  onDismissFromHistory: () => void
}) {
  const location = useLocation()
  const navigate = useNavigate()
  const pushedBySelfRef = useRef(false)
  const dismissingRef = useRef(false)
  const activePathnameRef = useRef(location.pathname)
  const onDismissRef = useRef(onDismissFromHistory)
  onDismissRef.current = onDismissFromHistory

  const currentUrlPeek = new URLSearchParams(location.search).get('peek')

  // Reset tracking on pathname change
  useEffect(() => {
    if (activePathnameRef.current !== location.pathname) {
      activePathnameRef.current = location.pathname
      pushedBySelfRef.current = false
      dismissingRef.current = false
    }
  }, [location.pathname])

  // Push `?peek=` when sheet opens on mobile, or close sheet when Back pops `?peek=`
  useEffect(() => {
    if (!enabled) {
      pushedBySelfRef.current = false
      dismissingRef.current = false
      return
    }

    if (peekValue) {
      // If we previously pushed `?peek=` and the URL no longer has it, the user
      // pressed Browser Back / OS edge-swipe! Close the sheet cleanly.
      if (pushedBySelfRef.current && currentUrlPeek === null) {
        pushedBySelfRef.current = false
        dismissingRef.current = false
        onDismissRef.current()
        return
      }

      if (currentUrlPeek !== peekValue && !dismissingRef.current) {
        const params = new URLSearchParams(location.search)
        params.set('peek', peekValue)
        const replace = pushedBySelfRef.current
        pushedBySelfRef.current = true
        void navigate(
          { pathname: location.pathname, search: `?${params.toString()}` },
          { replace },
        )
      }
    } else {
      pushedBySelfRef.current = false
      dismissingRef.current = false
    }
  }, [enabled, peekValue, currentUrlPeek, location.pathname, location.search, navigate])

  const dismissWithHistory = useCallback(() => {
    const hadPushed = pushedBySelfRef.current
    const urlHasPeek = new URLSearchParams(location.search).has('peek')
    pushedBySelfRef.current = false
    dismissingRef.current = true
    onDismissRef.current()

    if (enabled && urlHasPeek) {
      if (hadPushed) {
        void navigate(-1)
      } else {
        const params = new URLSearchParams(location.search)
        params.delete('peek')
        const nextSearch = params.toString()
        void navigate(
          { pathname: location.pathname, search: nextSearch ? `?${nextSearch}` : '' },
          { replace: true },
        )
      }
    }
  }, [enabled, location.pathname, location.search, navigate])

  const prepareNavigateAway = useCallback(() => {
    pushedBySelfRef.current = false
    dismissingRef.current = true
    onDismissRef.current()
  }, [])

  return {
    dismissWithHistory,
    prepareNavigateAway,
    hasPeekInUrl: Boolean(enabled && currentUrlPeek),
  }
}
