export * from '@/lib/routes';

import { isNoteUuid } from './dayRoute';
import { parseJournalDate } from '../services/parseJournalDate';

export type NotebookMode = 'wiki' | 'calendar';

export type NotebookSubroute =
  | { kind: 'notebook'; slug: string; mode?: NotebookMode }
  | { kind: 'note'; slug: string; noteId: string }
  | { kind: 'date'; slug: string; date: string }
  | { kind: 'item'; slug: string; item: string };

function safeDecodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/**
 * Single parser for `/notebook/:slug` and `/notebook/:slug/:target` routes (ADR 0010, WW-251).
 * Recognizes reserved notebook mode sub-routes (`wiki`, `calendar`), UUID note targets,
 * YYYY-MM-DD date views, and workout item names. Returns null for 3+ segment paths
 * (handled by `matchNotebookItem`) or non-notebook routes.
 */
export function parseNotebookSubroute(pathname: string): NotebookSubroute | null {
  const clean = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  const bare = clean.match(/^\/notebook\/([^/]+)$/);
  if (bare?.[1]) {
    return { kind: 'notebook', slug: safeDecodeSegment(bare[1]) };
  }

  const nested = clean.match(/^\/notebook\/([^/]+)\/([^/]+)$/);
  if (!nested?.[1] || !nested[2]) return null;

  const slug = safeDecodeSegment(nested[1]);
  const target = safeDecodeSegment(nested[2]);

  if (target === 'wiki' || target === 'calendar') {
    return { kind: 'notebook', slug, mode: target };
  }
  if (isNoteUuid(target)) {
    return { kind: 'note', slug, noteId: target };
  }
  const parsedDate = parseJournalDate(target);
  if (parsedDate) {
    return { kind: 'date', slug, date: parsedDate.dateKey };
  }
  return { kind: 'item', slug, item: target };
}

