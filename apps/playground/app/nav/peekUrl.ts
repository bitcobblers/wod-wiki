/**
 * peekUrl — pure URL `?peek=<kind>:<id>` codec & entry-to-peek mapping.
 *
 * Canonical URL contract for the unified Peek-First system:
 *   - `?peek=note:<noteId>`
 *   - `?peek=schedule:<scheduleItemId>` (or `schedule:adhoc:<sessionId>`)
 *   - `?peek=day:<YYYY-MM-DD>`
 *   - `?peek=session:<sessionId>`
 *   - `?peek=effort:<slug>`
 *   - `?peek=equipment:<slug>`
 *   - `?peek=tag:<label>` or `?peek=tag:<category>/<label>`
 *   - `?peek=notebook:<slug>`
 *   - `?peek=guide:<slug>`
 *   - `?peek=unrecognized:<term>` (editor quick-define)
 */
import type { Entry } from '../lib/entryMapper';
import { tagRowSegments } from '../lib/entryMapper';
import { entryOpenHref } from '../lib/entryActions';
import type { EntityPeekTarget } from './navTypes';

export const PEEK_QUERY_PARAM = 'peek';

export const SUPPORTED_PEEK_KINDS = [
  'note',
  'schedule',
  'day',
  'session',
  'effort',
  'equipment',
  'tag',
  'notebook',
  'guide',
] as const;

export type SupportedPeekKind = (typeof SUPPORTED_PEEK_KINDS)[number];

const DAY_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function readStringField(obj: Record<string, unknown>, key: string): string | undefined {
  const val = obj[key];
  return typeof val === 'string' && val.trim() ? val.trim() : undefined;
}

/**
 * Extract a stable schedule identifier from a schedule peek target or entry.
 */
export function resolveSchedulePeekId(target: Extract<EntityPeekTarget, { kind: 'schedule' }>): string | null {
  if (target.scheduleId?.trim()) return target.scheduleId.trim();
  if (target.entry && typeof target.entry === 'object') {
    const record = target.entry as Record<string, unknown>;
    const scheduleItemId = readStringField(record, 'scheduleItemId');
    if (scheduleItemId) return scheduleItemId;
    const adHocSessionId = readStringField(record, 'adHocSessionId');
    if (adHocSessionId) return `adhoc:${adHocSessionId}`;
    const noteId = readStringField(record, 'noteId') ?? readStringField(record, 'id');
    const date = readStringField(record, 'date');
    if (noteId && date) return `entry:${date}:${noteId}`;
    if (noteId) return `note:${noteId}`;
  }
  return null;
}

/**
 * Serialize an EntityPeekTarget into its canonical `<kind>:<id>` query value.
 */
export function serializePeekTarget(target: EntityPeekTarget | null | undefined): string | null {
  if (!target) return null;
  switch (target.kind) {
    case 'note': {
      const id = target.noteId.trim();
      return id ? `note:${id}` : null;
    }
    case 'schedule': {
      const id = resolveSchedulePeekId(target);
      return id ? `schedule:${id}` : null;
    }
    case 'day': {
      const date = target.date.trim();
      return DAY_DATE_RE.test(date) ? `day:${date}` : null;
    }
    case 'session': {
      const id = target.sessionId.trim();
      return id ? `session:${id}` : null;
    }
    case 'effort': {
      const slug = target.slug.trim();
      return slug ? `effort:${slug}` : null;
    }
    case 'equipment': {
      const slug = target.slug.trim();
      return slug ? `equipment:${slug}` : null;
    }
    case 'tag': {
      const cleanLabel = target.label.trim().replace(/^#+/, '');
      if (!cleanLabel) return null;
      const cat = target.tagType?.trim();
      if (cat && cat !== 'general') {
        return `tag:${cat}/${cleanLabel}`;
      }
      return `tag:${cleanLabel}`;
    }
    case 'notebook': {
      const slug = target.slug.trim();
      return slug ? `notebook:${slug}` : null;
    }
    case 'guide': {
      const slug = target.slug.trim().replace(/^\/+/, '');
      return slug ? `guide:${slug}` : null;
    }
    case 'unrecognized': {
      const term = target.term.trim();
      return term ? `unrecognized:${term}` : null;
    }
  }
}

/**
 * Parse a raw `?peek=` parameter value (`<kind>:<id>`) into an EntityPeekTarget.
 */
export function parsePeekParam(raw: string | null | undefined): EntityPeekTarget | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const colonIdx = trimmed.indexOf(':');
  if (colonIdx <= 0) return null;
  const kind = trimmed.slice(0, colonIdx).toLowerCase();
  const id = trimmed.slice(colonIdx + 1).trim();
  if (!id) return null;

  switch (kind) {
    case 'note':
      return { kind: 'note', noteId: id };
    case 'schedule':
      return { kind: 'schedule', scheduleId: id };
    case 'day':
      return DAY_DATE_RE.test(id) ? { kind: 'day', date: id } : null;
    case 'session':
      return { kind: 'session', sessionId: id };
    case 'effort':
      return { kind: 'effort', slug: id };
    case 'equipment':
      return { kind: 'equipment', slug: id };
    case 'tag': {
      const slashIdx = id.indexOf('/');
      if (slashIdx > 0 && slashIdx < id.length - 1) {
        const tagType = id.slice(0, slashIdx).trim();
        const label = id.slice(slashIdx + 1).trim().replace(/^#+/, '');
        if (!label) return null;
        return { kind: 'tag', tagType, label };
      }
      const clean = id.replace(/^#+/, '');
      return clean ? { kind: 'tag', label: clean } : null;
    }
    case 'notebook':
      return { kind: 'notebook', slug: id };
    case 'guide':
      return { kind: 'guide', slug: id };
    case 'unrecognized':
      return { kind: 'unrecognized', term: id };
    default:
      return null;
  }
}

/**
 * Extract an EntityPeekTarget from a URL search string (e.g. `?q=...&peek=day:2026-12-06`).
 */
export function parsePeekFromSearch(search: string): EntityPeekTarget | null {
  if (!search) return null;
  const params = new URLSearchParams(search);
  return parsePeekParam(params.get(PEEK_QUERY_PARAM));
}

/**
 * Percent-encode only characters that would break query-string framing while
 * keeping `:`, `/`, `-`, `_`, `.` human-readable in `?peek=day:2026-12-06`.
 */
function encodeReadablePeekValue(value: string): string {
  return encodeURIComponent(value)
    .replace(/%3A/gi, ':')
    .replace(/%2F/gi, '/');
}

/**
 * Return a new search string (`""` or `"?..."`) with `?peek=` updated or removed,
 * preserving all other existing query parameters (`?q=`, `?layout=`, `?month=`, etc.) verbatim.
 */
export function withPeekSearch(currentSearch: string, target: EntityPeekTarget | null): string {
  const raw = currentSearch.startsWith('?') ? currentSearch.slice(1) : currentSearch;
  const preserved: string[] = [];

  if (raw) {
    for (const part of raw.split('&')) {
      if (!part) continue;
      const eqIdx = part.indexOf('=');
      const rawKey = eqIdx === -1 ? part : part.slice(0, eqIdx);
      let decodedKey = rawKey;
      try {
        decodedKey = decodeURIComponent(rawKey);
      } catch {
        // Keep raw key if malformed
      }
      if (decodedKey === PEEK_QUERY_PARAM) continue;
      preserved.push(part);
    }
  }

  const serialized = serializePeekTarget(target);
  if (serialized) {
    preserved.push(`${PEEK_QUERY_PARAM}=${encodeReadablePeekValue(serialized)}`);
  }

  return preserved.length > 0 ? `?${preserved.join('&')}` : '';
}

/**
 * Structural identity comparison for EntityPeekTarget values.
 */
export function peekTargetsEqual(
  a: EntityPeekTarget | null | undefined,
  b: EntityPeekTarget | null | undefined,
): boolean {
  if (a === b) return true;
  if (!a && !b) return true;
  if (!a || !b) return false;
  if (a.kind !== b.kind) return false;
  const keyA = serializePeekTarget(a);
  const keyB = serializePeekTarget(b);
  if (keyA !== null || keyB !== null) {
    if (keyA !== keyB) return false;
    if (a.kind === 'schedule' && b.kind === 'schedule') {
      return (a.entry ?? null) === (b.entry ?? null);
    }
    if (a.kind === 'note' && b.kind === 'note') {
      return (a.href ?? null) === (b.href ?? null);
    }
    return true;
  }
  return false;
}

/**
 * Map a stream/catalog/palette `Entry` to an `EntityPeekTarget`.
 *
 * When `options.browseOnly` is true (default for browse lists & tables),
 * container workspaces (`notebook`, `feed`, `dashboard`) return `null` so
 * clicking them still navigates into their workspace while `effort`,
 * `equipment`, `tag`, `session` (`result`/`segment`/`event`), `note`, and
 * `guide` rows open peek-first.
 */
export function entryToPeekTarget(
  entry: Entry,
  options?: { browseOnly?: boolean },
): EntityPeekTarget | null {
  if (entry.scheduleItemId) {
    return { kind: 'schedule', scheduleId: entry.scheduleItemId, entry };
  }
  if (entry.adHocSessionId) {
    return { kind: 'schedule', scheduleId: `adhoc:${entry.adHocSessionId}`, entry };
  }

  switch (entry.kind) {
    case 'effort': {
      const slug = entry.effort?.slug ?? entry.sourceNote ?? entry.id;
      return slug ? { kind: 'effort', slug, label: entry.title } : null;
    }
    case 'equipment': {
      const raw = entry.sourceNote ?? entry.id;
      const slug = raw.startsWith('equipment/') ? raw.slice('equipment/'.length) : raw;
      return slug ? { kind: 'equipment', slug, label: entry.title } : null;
    }
    case 'tag': {
      const segments = tagRowSegments(entry);
      const label = (segments?.label ?? entry.sourceNote ?? entry.id).replace(/^#+/, '');
      const tagType = segments?.type ?? 'general';
      return label ? { kind: 'tag', tagType, label } : null;
    }
    case 'result': {
      const sessionId = entry.execution?.resultId ?? entry.id;
      return sessionId ? { kind: 'session', sessionId, title: entry.title } : null;
    }
    case 'segment':
    case 'event': {
      const sessionId =
        entry.execution?.resultId ??
        (entry.sourceNotebook === 'results' ? entry.sourceNote : entry.id);
      return sessionId ? { kind: 'session', sessionId, title: entry.title } : null;
    }
    case 'note': {
      if (entry.sourceNotebook === 'guides') {
        const slug = (entry.pageSlug || entry.sourceNote || entry.id).replace(/^\/?(?:page\/)?/, '');
        return slug ? { kind: 'guide', slug, title: entry.title } : null;
      }
      // Corpus dashboards / efforts surfaced in :note{} queries
      if (/^markdown\/dashboards\/.+\.md$/.test(entry.sourcePath ?? '')) {
        return options?.browseOnly
          ? null
          : { kind: 'note', noteId: entry.id, title: entry.title, href: entryOpenHref(entry) };
      }
      const effortMatch = /^markdown\/efforts\/[^/]+\/(.+)\.md$/.exec(entry.sourcePath ?? '');
      if (effortMatch?.[1]) {
        return { kind: 'effort', slug: effortMatch[1], label: entry.title };
      }
      return entry.id
        ? { kind: 'note', noteId: entry.id, title: entry.title, href: entryOpenHref(entry) }
        : null;
    }
    case 'notebook': {
      if (options?.browseOnly) return null;
      const slug = entry.sourceNotebook || entry.sourceNote || entry.id;
      return slug ? { kind: 'notebook', slug, title: entry.title } : null;
    }
    case 'feed':
    case 'dashboard':
    default:
      return null;
  }
}

/**
 * Map a Command Palette result item to a non-destructive `EntityPeekTarget`
 * (used by `Shift+Enter` and the inline Peek (Eye) icon button).
 */
export function paletteItemToPeekTarget(item: {
  type?: string;
  label?: string;
  payload?: unknown;
}): EntityPeekTarget | null {
  if (item.type === 'entry' && item.payload && typeof item.payload === 'object') {
    return entryToPeekTarget(item.payload as Entry);
  }
  if (item.type === 'route' && item.payload && typeof item.payload === 'object') {
    const route = (item.payload as { route?: unknown }).route;
    if (typeof route === 'string') {
      const guideMatch = route.match(/^\/page\/(guide-[^/?#]+)/);
      if (guideMatch?.[1]) {
        return { kind: 'guide', slug: guideMatch[1], title: item.label };
      }
    }
  }
  return null;
}
