import { useCallback, useSyncExternalStore } from 'react'

function readMediaQuery(query: string): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false
  }
  try {
    return Boolean(window.matchMedia(query).matches)
  } catch {
    return false
  }
}

/**
 * Synchronously subscribes to a CSS media query via `useSyncExternalStore`.
 *
 * Reads `window.matchMedia(query).matches` on every mount, remount, and query
 * change (zero stale initial frame), and re-syncs across `change`, `resize`,
 * `orientationchange`, `pageshow`, and `popstate` events so route transitions
 * (such as exiting `/run/:runtimeId`) never leave stale breakpoint state.
 */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
        return () => {}
      }

      const mq = window.matchMedia(query)
      const handleChange = () => onStoreChange()

      if (typeof mq.addEventListener === 'function') {
        mq.addEventListener('change', handleChange)
      } else if (typeof mq.addListener === 'function') {
        mq.addListener(handleChange)
      }

      window.addEventListener('resize', handleChange)
      window.addEventListener('orientationchange', handleChange)
      window.addEventListener('pageshow', handleChange)
      window.addEventListener('popstate', handleChange)

      return () => {
        if (typeof mq.removeEventListener === 'function') {
          mq.removeEventListener('change', handleChange)
        } else if (typeof mq.removeListener === 'function') {
          mq.removeListener(handleChange)
        }
        window.removeEventListener('resize', handleChange)
        window.removeEventListener('orientationchange', handleChange)
        window.removeEventListener('pageshow', handleChange)
        window.removeEventListener('popstate', handleChange)
      }
    },
    [query],
  )

  const getSnapshot = useCallback(() => readMediaQuery(query), [query])

  return useSyncExternalStore(subscribe, getSnapshot, () => false)
}
