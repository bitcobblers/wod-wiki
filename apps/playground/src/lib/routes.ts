/**
 * Playground Route Definitions — canonical paths and builders.
 *
 * Single source of truth for all browser-level routes in the playground app.
 */

import { canonicalNotebookSlug } from '@/services/feed/feedSources';

export { ROUTE_PATTERNS, LEGACY_REDIRECT_PATTERNS } from './routePatterns';

// ---------------------------------------------------------------------------
// Canonical path builders — one builder per concept
// ---------------------------------------------------------------------------

/** /playground/:id */
export function playgroundPath(id: string): string {
  return `/playground/${encodeURIComponent(id)}`;
}

/** /day/:date */
export function dayPath(date: string): string {
  return `/day/${encodeURIComponent(date)}`;
}

/** /day/:date?autoStart=<runtimeId> */
export function dayAutoStartPath(date: string, runtimeId: string): string {
  return `/day/${encodeURIComponent(date)}?autoStart=${encodeURIComponent(runtimeId)}`;
}

/** /note/:noteId — the canonical single-note route (any note kind). */
export function notePath(noteId: string): string {
  return `/note/${encodeURIComponent(noteId)}`;
}

/** Build a fully-qualified path for a plan view */
export function planPath(noteId: string): string {
  return `/note/${encodeURIComponent(noteId)}/plan`;
}

/** Build a fully-qualified path for the track view */
export function trackPath(noteId: string, sectionId?: string): string {
  if (sectionId) {
    return `/note/${encodeURIComponent(noteId)}/track/${encodeURIComponent(sectionId)}`;
  }
  return `/note/${encodeURIComponent(noteId)}/track`;
}

/** /notebook/:slug — the canonical notebook landing. */
export function notebookPath(slug: string): string {
  const clean = canonicalNotebookSlug(slug);
  return `/notebook/${encodeURIComponent(clean)}`;
}

/** /notebook/:slug/:date — a date-scoped view of a notebook, journal-style. */
export function notebookDatePath(slug: string, date: string): string {
  return `/notebook/${encodeURIComponent(slug)}/${encodeURIComponent(date)}`;
}

/** /notebook/:slug/:item — one notebook member. */
export function notebookItemPath(slug: string, item: string): string {
  return `/notebook/${encodeURIComponent(slug)}/${item.split('/').map(encodeURIComponent).join('/')}`;
}

/** /feed/:slug */
export function feedPath(feedSlug: string): string {
  return `/feed/${encodeURIComponent(feedSlug)}`;
}

/** /run/:runtimeId (canonical runtime seam for WOD-505) */
export function runPath(runtimeId: string): string {
  return `/run/${encodeURIComponent(runtimeId)}`;
}

export interface PlaygroundLoadUrlOptions {
  zip: string;
}

/** /load?zip=<encoded> */
export function buildPlaygroundLoadUrl({ zip }: PlaygroundLoadUrlOptions): string {
  return `/load?zip=${encodeURIComponent(zip)}`;
}

/** /sessions — the sessions listing. */
export function sessionsPath(): string {
  return '/sessions';
}

/** /results/:sessionId — one session's execution detail (canonical). */
export function sessionDetailPath(sessionId: string): string {
  return `/results/${encodeURIComponent(sessionId)}`;
}

/** /session/:date — the sessions from a given date. */
export function sessionDatePath(date: string): string {
  return `/session/${encodeURIComponent(date)}`;
}

/** /page/:slug — one note-built page. */
export function pagePath(slug: string): string {
  return `/page/${encodeURIComponent(slug)}`;
}

/** /journal?q=%3Aplayground%7B%7D — playground entries folded into Journal (ADR 0010). */
export function playgroundsPath(): string {
  return `/journal?q=${encodeURIComponent(':playground{}')}`;
}

export function effortsPath(): string {
  return '/efforts';
}

/** /equipment/:slug */
export function equipmentPath(slug: string): string {
  return `/equipment/${encodeURIComponent(slug)}`;
}

/** /t/:type — one Tag Category Property Note. */
export function tagCategoryPath(type: string): string {
  return `/t/${encodeURIComponent(type)}`;
}

/** /t/:type/:tag — one Tag Property Note. */
export function tagPath(type: string, tag: string): string {
  return `/t/${encodeURIComponent(type)}/${encodeURIComponent(tag)}`;
}

/** /dashboards?q=… — the dashboard list / WQL explorer with an optional pre-filled query and range. */
export function analyticsExplorerPath(options?: { q?: string; weeks?: number }): string {
  const params = new URLSearchParams();
  if (options?.q) params.set('q', options.q);
  if (options?.weeks) params.set('weeks', String(options.weeks));
  const qs = params.toString();
  return `/dashboards${qs ? `?${qs}` : ''}`;
}

/** /dashboards — the dashboard list (the WQL explorer landing). */
export function dashboardsPath(): string {
  return '/dashboards';
}

/** /dashboard/:slug — a saved or prebuilt dashboard, addressed by slug or id. */
export function dashboardViewPath(slug: string): string {
  return `/dashboard/${encodeURIComponent(slug)}`;
}

/** /effort/:slug with optional modifiers and page controls */
export function effortPath(
  slug: string,
  modifiers?: Record<string, string>,
  options?: { mode?: string; tab?: string },
): string {
  const params = new URLSearchParams();
  if (modifiers) {
    for (const [k, v] of Object.entries(modifiers)) {
      params.set(k, v);
    }
  }
  if (options?.mode) params.set('mode', options.mode);
  if (options?.tab) params.set('tab', options.tab);
  const query = params.toString();
  return query ? `/effort/${encodeURIComponent(slug)}?${query}` : `/effort/${encodeURIComponent(slug)}`;
}

// ---------------------------------------------------------------------------
// Effort route utilities
// ---------------------------------------------------------------------------

export const EFFORT_DETAIL_TABS = ['definition', 'resolved'] as const;
export type EffortDetailTab = (typeof EFFORT_DETAIL_TABS)[number];

export function resolveEffortDetailTab(rawTab: string | undefined): {
  activeTab: EffortDetailTab;
  unsupportedTab: string | null;
} {
  const trimmed = rawTab?.trim();
  if (!trimmed) {
    return { activeTab: 'definition', unsupportedTab: null };
  }
  const normalized = trimmed.toLowerCase();
  if (normalized === 'definition' || normalized === 'resolved') {
    return { activeTab: normalized, unsupportedTab: null };
  }
  return { activeTab: 'definition', unsupportedTab: trimmed };
}

export function parseEffortRouteModifiers(searchParams: URLSearchParams): Record<string, string> {
  const reserved = new Set(['mode', 'tab', 'q', 'origin', 'notebook']);
  const modifiers: Record<string, string> = {};
  for (const [key, value] of searchParams.entries()) {
    if (!reserved.has(key)) {
      modifiers[key] = value;
    }
  }
  return modifiers;
}

export function parseEffortRouteOptions(searchParams: URLSearchParams): {
  mode?: string;
  tab?: string;
  q?: string;
  origin?: string;
} {
  return {
    mode: searchParams.get('mode') ?? undefined,
    tab: searchParams.get('tab') ?? undefined,
    q: searchParams.get('q') ?? undefined,
    origin: searchParams.get('origin') ?? undefined,
  };
}

/** /settings or /settings/:section */
export function settingsPath(section?: 'appearance' | 'profile' | 'data' | 'system'): string {
  return section ? `/settings/${section}` : '/settings/appearance';
}

// ---------------------------------------------------------------------------
// Route-category helpers (used by navigation UI)
// ---------------------------------------------------------------------------

export function isPlaygroundNotePath(pathname: string): boolean {
  return pathname.startsWith('/playground/');
}

export function isDayPath(pathname: string): boolean {
  return pathname.startsWith('/day/');
}

export function isTrackerPath(pathname: string): boolean {
  return pathname.startsWith('/tracker/') || pathname.startsWith('/run/');
}

export function isNotebookItemPath(pathname: string): boolean {
  return pathname.startsWith('/notebook/') && pathname.split('/').length >= 4 && pathname.split('/')[3] !== '';
}

export function isEffortsPath(pathname: string): boolean {
  return pathname === '/efforts' || pathname.startsWith('/effort/') || pathname === '/t/effort' || pathname.startsWith('/t/effort/');
}

export function isEquipmentPath(pathname: string): boolean {
  return pathname === '/equipment' || pathname.startsWith('/equipment/') || pathname === '/t/equipment' || pathname.startsWith('/t/equipment/');
}

export function isEffortPath(pathname: string): boolean {
  return pathname.startsWith('/effort/') || pathname === '/efforts' || pathname === '/t/effort' || pathname.startsWith('/t/effort/');
}

export function isAiFirstPath(pathname: string): boolean {
  return pathname === '/ai-first' || pathname.startsWith('/ai-first/');
}

export function matchNotebookItem(pathname: string): [string, string, string] | null {
  const m = pathname.match(/^\/notebook\/([^/]+)\/([^/]+)\/([^/]+)$/);
  return m ? [m[1]!, m[2]!, m[3]!] : null;
}

export function matchFeedDetail(pathname: string): string | null {
  const m = pathname.match(/^\/feed\/([^/]+)$/);
  return m ? m[1]! : null;
}

export function isFeedInspectPath(pathname: string): boolean {
  return pathname === '/feed' || pathname === '/feed/';
}
