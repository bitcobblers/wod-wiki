// WW-033: lightweight LRU of deep-link visits (`/notebook/:slug`,
// `/note/:id`, `/effort/:slug`, `/equipment/:slug`, `/dashboard/:slug`,
// `/feed/:slug`) — Recent promotes the entries the athlete actually opened,
// falling back to the run's order for the rest.
const RECENT_VISITS_KEY = 'wodwiki.recentVisitedHrefs:v1'
const RECENT_VISITS_CAP = 20
const VISITED_HREF_PATTERNS = [
  /^\/notebook\//,
  /^\/note\//,
  /^\/effort\//,
  /^\/equipment\//,
  /^\/dashboard\//,
  /^\/feed\//,
]

export function recordRecentVisit(pathname: string): void {
  if (!VISITED_HREF_PATTERNS.some((pattern) => pattern.test(pathname))) return
  try {
    const previous = readRecentVisits()
    const next = [pathname, ...previous.filter((href) => href !== pathname)].slice(0, RECENT_VISITS_CAP)
    localStorage.setItem(RECENT_VISITS_KEY, JSON.stringify(next))
  } catch {
    // Storage unavailable/corrupt — visit tracking stays best-effort.
  }
}

export function removeRecentVisit(pathname: string): void {
  try {
    const previous = readRecentVisits()
    const next = previous.filter((href) => href !== pathname)
    if (next.length !== previous.length) {
      localStorage.setItem(RECENT_VISITS_KEY, JSON.stringify(next))
    }
  } catch {
    // Storage unavailable/corrupt — visit tracking stays best-effort.
  }
}

export function readRecentVisits(): string[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(RECENT_VISITS_KEY) ?? '[]')
    return Array.isArray(raw) ? raw.filter((href): href is string => typeof href === 'string') : []
  } catch {
    return []
  }
}
