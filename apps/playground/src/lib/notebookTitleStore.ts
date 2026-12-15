import { useSyncExternalStore } from 'react';
import {
  BUILTIN_NOTEBOOKS,
  isNotebookLanding,
  notebookSlugFromId,
  resolveNotebookName,
  type Note,
} from '@bitcobblers/wod-wiki-core';
import { toDisplayName } from '@/repositories/groupings';
import { canonicalNotebookSlug, listNotebooks } from '@/services/feed/feedSources';

const resolvedNotebookTitles = new Map<string, string>();
const listeners = new Set<() => void>();
let version = 0;

function emit(): void {
  version += 1;
  for (const listener of [...listeners]) {
    try {
      listener();
    } catch {
      // Listeners must not break store notifications
    }
  }
}

function applyNotebookTitle(slug: string, title: string | null | undefined): boolean {
  const clean = canonicalNotebookSlug(slug);
  if (!clean) return false;
  const trimmed = title?.trim();
  if (trimmed) {
    const normalized = resolveNotebookName(clean, trimmed);
    if (resolvedNotebookTitles.get(clean) === normalized) return false;
    resolvedNotebookTitles.set(clean, normalized);
    return true;
  }
  if (!resolvedNotebookTitles.has(clean)) return false;
  resolvedNotebookTitles.delete(clean);
  return true;
}

/** Subscribe to reactive updates when stored/catalog notebook titles change. */
export function subscribeNotebookTitles(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Monotonic version snapshot for `useSyncExternalStore`. */
export function getNotebookTitlesVersion(): number {
  return version;
}

/**
 * Cache a resolved stored/catalog notebook title so breadcrumbs & stream
 * profiles preserve acronyms and renamed titles verbatim (WW-101).
 */
export function registerNotebookTitle(slug: string, title: string | null | undefined): void {
  if (applyNotebookTitle(slug, title)) {
    emit();
  }
}

/** Batch-register notebook titles with a single change notification. */
export function registerNotebookTitlesBatch(
  entries: ReadonlyArray<readonly [string, string | null | undefined]>,
): void {
  let changed = false;
  for (const [slug, title] of entries) {
    if (applyNotebookTitle(slug, title)) {
      changed = true;
    }
  }
  if (changed) emit();
}

/** Hydrate reactive notebook titles from a collection of stored notes. */
export function hydrateNotebookTitlesFromNotes(notes: readonly Note[]): void {
  const entries: Array<[string, string]> = [];
  for (const note of notes) {
    if (!isNotebookLanding(note)) continue;
    const slug = notebookSlugFromId(note.id);
    if (slug && note.title?.trim()) {
      entries.push([slug, note.title.trim()]);
    }
  }
  if (entries.length > 0) {
    registerNotebookTitlesBatch(entries);
  }
}

/**
 * Reconcile cached notebook titles against the authoritative list of stored
 * notes: adds/updates current notebook landing notes and removes deleted slugs
 * with at most one change notification (WW-250).
 */
export function reconcileNotebookTitlesFromNotes(notes: readonly Note[]): void {
  const next = new Map<string, string>();
  for (const note of notes) {
    if (!isNotebookLanding(note)) continue;
    const slug = canonicalNotebookSlug(notebookSlugFromId(note.id) ?? '');
    const title = note.title?.trim();
    if (slug && title) {
      next.set(slug, title);
    }
  }
  let changed = false;
  for (const slug of [...resolvedNotebookTitles.keys()]) {
    if (!next.has(slug)) {
      resolvedNotebookTitles.delete(slug);
      changed = true;
    }
  }
  for (const [slug, title] of next) {
    if (applyNotebookTitle(slug, title)) {
      changed = true;
    }
  }
  if (changed) emit();
}

export function clearResolvedNotebookTitles(): void {
  if (resolvedNotebookTitles.size === 0) return;
  resolvedNotebookTitles.clear();
  emit();
}

export function hasRegisteredNotebookTitle(slug: string): boolean {
  const clean = canonicalNotebookSlug(slug);
  return Boolean(clean && resolvedNotebookTitles.has(clean));
}

/**
 * Resolve the display title for a notebook slug: registered stored title ->
 * built-in notebook name -> feed catalog label -> humanized slug fallback.
 */
export function resolveNotebookDisplayTitle(slug: string): string {
  const clean = canonicalNotebookSlug(slug);
  const registered = resolvedNotebookTitles.get(clean);
  if (registered) return registered;
  const builtin = BUILTIN_NOTEBOOKS.find((b) => b.slug === clean);
  if (builtin?.name) return builtin.name;
  const feedDef = listNotebooks().find((def) => canonicalNotebookSlug(def.chunkId || def.id) === clean);
  if (feedDef?.label) return feedDef.label;
  return toDisplayName(clean);
}

/** React hook that re-renders whenever any registered notebook title changes. */
export function useNotebookTitlesVersion(): number {
  return useSyncExternalStore(
    subscribeNotebookTitles,
    getNotebookTitlesVersion,
    getNotebookTitlesVersion,
  );
}

/** Reactive display title for a single notebook slug. */
export function useNotebookDisplayTitle(slug: string | undefined): string {
  useNotebookTitlesVersion();
  return slug ? resolveNotebookDisplayTitle(slug) : '';
}
