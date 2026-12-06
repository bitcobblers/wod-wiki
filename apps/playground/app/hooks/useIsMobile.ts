import { MOBILE_BREAKPOINT_PX } from '../canvas/canvasUtils'
import { useMediaQuery } from './useMediaQuery'

export const MOBILE_MEDIA_QUERY = `(max-width: ${MOBILE_BREAKPOINT_PX}px)`

/**
 * Returns true when the viewport is narrower than Tailwind's `lg` breakpoint
 * (i.e. the "phone" layout where the side-by-side canvas collapses to stacked).
 *
 * Backed by `useMediaQuery` (`useSyncExternalStore`) so hydration, remounts,
 * and route transitions (e.g. closing `/run/:runtimeId` back to desktop routes)
 * always read the live `window.matchMedia` state synchronously.
 */
export function useIsMobile(): boolean {
  return useMediaQuery(MOBILE_MEDIA_QUERY)
}
