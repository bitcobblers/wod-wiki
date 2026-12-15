/**
 * useRouteView — the React adapter over the pure {@link resolveRouteView}.
 *
 * Injects the URL params + data deps (workoutItems, canvasPage,
 * recentResults, selectWorkout) and memoises the result. `AppContent`
 * consumes the flags + workout + nav and dispatches pages through its
 * `renderInner` record.
 */
import { useMemo } from 'react'
import { useLocation, useParams } from 'react-router-dom'
import { useWorkoutItems } from './workoutIndex'
import { useFindCanvasPage } from '../canvas/canvasRoutes'
import { resolveRouteView, type RouteView } from './routeView'
import { parseNotebookSubroute } from './routes'
import { useRecentResults } from './useRecentResults'
import { useSelectWorkout } from './useSelectWorkout'
import { useNotebookTitlesVersion } from '@/lib/notebookTitleStore'
import { useEnsureNotebookTitle } from '../hooks/useEnsureNotebookTitle'

function extractNotebookSlug(pathname: string): string | undefined {
  const match = pathname.match(/^\/notebook\/([^/]+)/)
  if (!match?.[1]) return undefined
  try {
    return decodeURIComponent(match[1])
  } catch {
    return match[1]
  }
}

export function useRouteView(): RouteView {
  const params = useParams()
  const { pathname } = useLocation()
  const canvasPage = useFindCanvasPage(pathname)
  const needsWorkoutItems = Boolean(
    (canvasPage && /^\/notebook\//.test(pathname)) || parseNotebookSubroute(pathname)?.kind === 'item',
  )
  const workoutItems = useWorkoutItems(needsWorkoutItems)
  const recentResults = useRecentResults()
  const selectWorkout = useSelectWorkout()
  const notebookTitlesVersion = useNotebookTitlesVersion()
  useEnsureNotebookTitle(extractNotebookSlug(pathname))

  return useMemo(
    () => {
      void notebookTitlesVersion;
      return resolveRouteView(pathname, params, {
        workoutItems,
        canvasPage,
        recentResults,
        selectWorkout,
      })
    },
    // `params` is referentially stable across renders for a given route match.
    // `notebookTitlesVersion` triggers re-evaluation when stored/renamed notebook titles hydrate.
    [pathname, params, workoutItems, canvasPage, recentResults, selectWorkout, notebookTitlesVersion],
  )
}
