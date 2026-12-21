import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { trackPageView } from './telemetry-gtag'
import { useWodHost } from '../host/WodHostContext'

/**
 * Route → document title. The title names the concept the path addresses —
 * the path and the title always agree (ticket 09). Leaf routes that set their
 * own dynamic title (/effort/:slug, /equipment/:slug, /playground/:id) are
 * left alone so their own effects can win. Section titles use prefix
 * matching on purpose: deep routes (/day/:date, /feed/:slug, /notebook/:slug)
 * belong to their concept.
 */
export function DocumentTitleSync() {
  const location = useLocation()
  const host = useWodHost()
  const brand = host.brandLabel?.trim() || 'Wod.Wiki'

  useEffect(() => {
    const pathname = location.pathname

    if (
      !pathname.startsWith('/effort/')
      && !pathname.startsWith('/playground/')
      // /equipment/:slug sets its own dynamic title (EquipmentDetailPage),
      // like the effort leaf routes; the bare list keeps the section title.
      && !pathname.startsWith('/equipment/')
    ) {
      let title = brand
      if (pathname.startsWith('/day/')) title = `${brand} - Day`
      else if (pathname.startsWith('/journal')) title = `${brand} - Journal`
      else if (pathname.startsWith('/notebooks') || pathname.startsWith('/notebook/')) title = `${brand} - Notebooks`
      else if (pathname === '/notes') title = `${brand} - Notes`
      else if (pathname.startsWith('/note/')) title = `${brand} - Note`
      else if (pathname.startsWith('/pages') || pathname.startsWith('/page/')) title = `${brand} - Pages`
      else if (pathname.startsWith('/t/')) {
        const parts = pathname.slice('/t/'.length).split('/').filter(Boolean)
        const rawTag = parts[1]
        const rawType = parts[0]
        const safeDecode = (s: string) => {
          try {
            return decodeURIComponent(s)
          } catch {
            return s
          }
        }
        title = rawTag
          ? `${brand} - #${safeDecode(rawTag)}`
          : rawType
            ? `${brand} - ${safeDecode(rawType)}`
            : `${brand} - Tags`
      }
      else if (pathname.startsWith('/tags')) title = `${brand} - Tags`
      else if (pathname === '/feeds') title = `${brand} - Feeds`
      else if (pathname === '/feed' || pathname.startsWith('/feed/')) title = `${brand} - Feed`
      else if (pathname.startsWith('/efforts')) title = `${brand} - Efforts`
      else if (pathname.startsWith('/equipment')) title = `${brand} - Equipment`
      else if (pathname.startsWith('/sessions') || pathname.startsWith('/session/')) title = `${brand} - Sessions`
      else if (pathname.startsWith('/dashboards') || pathname.startsWith('/dashboard/')) title = `${brand} - Dashboards`
      else if (pathname.startsWith('/playgrounds')) title = `${brand} - Playgrounds`
      document.title = title
    }

    // Next-tick dispatch lets leaf routes (e.g. /effort/) update document.title first
    const timer = setTimeout(() => {
      trackPageView(document.title, location.pathname + location.search)
    }, 0)

    // Depend on pathname only: search-param changes (?tab=, ?q=) must not
    // emit extra pageviews for the same page.
    return () => clearTimeout(timer)
  }, [location.pathname, brand])

  return null
}
