/**
 * dashboardNotes — creation flow for dashboard notes (#907, format locked in
 * #899). A new dashboard is a typed vault note (`type: 'dashboard'`,
 * `sourceId: 'dashboards'`, no journal date) carrying the scaffold from
 * packages/wql/src/dashboard/scaffold (canonical, ticket 19); creation marks
 * it active and clears `dashboard.active` from every other dashboard note so
 * the route's discovery (active wins, else first) always lands on the new
 * one.
 */

import { useEffect, useState, useSyncExternalStore } from 'react';
import type { INotePersistence } from '@/services/persistence';
import { notePersistence } from '@/services/persistence';
import { subscribeSeedInvalidations, type SeedContentFiles } from '@/services/content/seedContent';
import { storageService } from '@/services/storage';
import type { HistoryRecord } from '@/types/history';
import { parseFrontmatter } from '@/lib/frontmatter';
import {
  appendWidget,
  buildDashboardFromScope,
  buildDashboardScaffold,
  buildWorkoutDashboardScaffold,
  collectQueryBlockParams,
  dashboardSlug,
  DEFAULT_DASHBOARD_TITLE,
  normalizeDashboardTitle,
  referencedTokens,
  renameDashboardContent,
  renderWidgetGroup,
  RESERVED_DASHBOARD_TOKEN_KEYS,
  resolveDashboardTitle,
  updateDashboardFrontmatter,
  type BuildScopedDashboardOptions,
  type DashboardFrontmatterPatch,
  type DashboardScaffoldOptions,
  type WidgetSpec,
  type WorkoutDashboardScaffoldOptions,
} from '@bitcobblers/wod-wiki-wql';

import { buildDashboardSeeds, type DashboardSeed } from '../lib/dashboardSeeds';
import { notifyDashboardsChanged, subscribeDashboardsChanged } from './dashboardEvents';
import { journalNotes, type JournalNotes } from './journalNotes';

export interface DashboardNotesDependencies {
  persistence: Pick<INotePersistence, 'listNotes'>;
  journal: JournalNotes;
  /** Optional extra slugs reserved by prebuilt seeds outside IndexedDB. */
  reservedSlugs?: () => Iterable<string> | Promise<Iterable<string>>;
}

export interface LoadPrebuiltDashboardSlugsDeps {
  getSeedFiles?: () => Promise<SeedContentFiles>;
  getDashboardNotes?: () => Promise<Array<{ seedOrigin?: string; sourcePath?: string; rawContent: string }>>;
}

// ── Reactive dashboard display-title cache (mobile breadcrumbs) ───────────

const resolvedDashboardTitles = new Map<string, string>();
const dashboardTitleListeners = new Set<() => void>();
let dashboardTitleVersion = 0;

function emitDashboardTitleChange(): void {
  dashboardTitleVersion += 1;
  for (const listener of [...dashboardTitleListeners]) {
    try {
      listener();
    } catch {
      // Listeners must not break notifications
    }
  }
}

/** Register the resolved human title for a dashboard slug so mobile breadcrumbs never show raw slugs. */
export function registerDashboardTitle(slug: string, title: string | null | undefined): void {
  const cleanSlug = slug.trim();
  const cleanTitle = title?.trim();
  if (!cleanSlug || !cleanTitle) return;
  if (resolvedDashboardTitles.get(cleanSlug) === cleanTitle) return;
  resolvedDashboardTitles.set(cleanSlug, cleanTitle);
  emitDashboardTitleChange();
}

/** Resolve a dashboard slug to its registered human title, falling back to a humanized slug. */
export function resolveDashboardDisplayTitle(slug: string): string {
  const cleanSlug = slug.trim();
  if (!cleanSlug) return 'Dashboard';
  const registered = resolvedDashboardTitles.get(cleanSlug);
  if (registered) return registered;
  return (
    cleanSlug
      .split(/[-_]+/)
      .filter(Boolean)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(' ') || 'Dashboard'
  );
}

/** React hook that re-renders whenever a dashboard display title is registered. */
export function useDashboardTitlesVersion(): number {
  return useSyncExternalStore(
    (listener) => {
      dashboardTitleListeners.add(listener);
      return () => {
        dashboardTitleListeners.delete(listener);
      };
    },
    () => dashboardTitleVersion,
    () => dashboardTitleVersion,
  );
}

// ── Auto-declaration of referenced widget $tokens ─────────────────────────

function inferDefaultTokenValue(name: string, combinedWidgetText: string): string | number {
  const lower = name.toLowerCase();
  if (lower === 'range') return '16w';
  if (lower === 'weeks') return 16;
  if (lower === 'metric') return 'totalVolume';
  if (lower === 'unit') return 'kg';
  if (lower === 'notebook') return 'journal';
  if (/goal|target|threshold|limit|cap|max|min|reps|weight|load/i.test(name)) {
    return 100;
  }
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (new RegExp(`(?:goal|targets)\\s*[:=][^\\n]*\\$${escaped}\\b`, 'i').test(combinedWidgetText)) {
    return 100;
  }
  if (new RegExp(`\\{[^}]*:\\s*\\$${escaped}\\b`).test(combinedWidgetText)) {
    return '*';
  }
  return 100;
}

/**
 * Scan an appended widget's WQL/YAML/attributes for `$token` references and
 * auto-declare any missing non-reserved tokens in the destination dashboard's
 * frontmatter with sensible defaults so appending never produces `unknown token`.
 */
export function ensureWidgetTokensDeclared(rawContent: string, spec: WidgetSpec): string {
  const renderedBlock = renderWidgetGroup(spec).join('\n');
  const attrValues = Object.values(spec.attributes ?? {}).join(' ');
  const combinedText = `${spec.wql}\n${renderedBlock}\n${attrValues}`;

  const tokenNames = new Set<string>([
    ...referencedTokens(spec.wql),
    ...referencedTokens(renderedBlock),
    ...referencedTokens(attrValues),
    ...(spec.queryObject ? collectQueryBlockParams(spec.queryObject) : []),
  ]);

  if (tokenNames.size === 0) return rawContent;

  const { meta } = parseFrontmatter(rawContent);
  const patch: DashboardFrontmatterPatch = {};
  let hasMissing = false;

  for (const name of tokenNames) {
    if (RESERVED_DASHBOARD_TOKEN_KEYS.has(name)) continue;
    const key = `dashboard.${name}`;
    if (meta[key] === undefined) {
      patch[key] = inferDefaultTokenValue(name, combinedText);
      hasMissing = true;
    }
  }

  return hasMissing ? updateDashboardFrontmatter(rawContent, patch) : rawContent;
}

/**
 * Load prebuilt dashboard seeds (`markdown/dashboards/*.md`) via the indexed
 * `notes.by-type` lookup (`storageService.getNotesByType('dashboard')`) without
 * triggering a full-corpus `notes.getAll()` scan.
 *
 * Only invokes `deps.getSeedFiles` when explicitly supplied by callers/tests.
 */
export async function loadPrebuiltDashboardSeeds(
  deps?: LoadPrebuiltDashboardSlugsDeps,
): Promise<DashboardSeed[]> {
  const getDashboardNotes =
    deps?.getDashboardNotes ?? (() => storageService.getNotesByType('dashboard'));
  try {
    const rawDashboardNotes = await getDashboardNotes();
    const files: Record<string, string> = {};
    for (const note of rawDashboardNotes) {
      if (note.seedOrigin === 'seed' && note.sourcePath?.startsWith('markdown/dashboards/')) {
        files[note.sourcePath] = note.rawContent;
      }
    }
    const seeds = buildDashboardSeeds(files);
    if (seeds.length > 0) return seeds;
  } catch {
    // Dashboard store may be unavailable in custom test harnesses; fall through to injected override.
  }
  if (deps?.getSeedFiles) {
    try {
      const files = await deps.getSeedFiles();
      return buildDashboardSeeds(files);
    } catch {
      return [];
    }
  }
  return [];
}

/**
 * Derive canonical slugs of prebuilt dashboards (`markdown/dashboards/*.md`).
 * Prebuilt seeds omit `slug:` from frontmatter and derive their slug from the
 * filename via `buildDashboardSeeds`; `IndexedDBNotePersistence.listNotes` does
 * not expose `sourcePath`, so the production singleton passes this loader as
 * `reservedSlugs` to prevent vault dashboards from colliding with prebuilts.
 */
export async function loadPrebuiltDashboardSlugs(
  deps?: LoadPrebuiltDashboardSlugsDeps,
): Promise<string[]> {
  return (await loadPrebuiltDashboardSeeds(deps)).map((s) => s.slug);
}

/**
 * React hook loading prebuilt dashboard seeds via `storageService.getNotesByType('dashboard')`.
 * Subscribes to seed invalidations and dashboard changes without waking the full-corpus
 * `seedContent` slot (`notes.getAll()`).
 */
export function usePrebuiltDashboardSeeds(): DashboardSeed[] {
  const [seeds, setSeeds] = useState<DashboardSeed[]>([]);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const bump = () => setVersion((v) => v + 1);
    const unsubSeed = subscribeSeedInvalidations(bump);
    const unsubDash = subscribeDashboardsChanged(bump);
    return () => {
      unsubSeed();
      unsubDash();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    loadPrebuiltDashboardSeeds()
      .then((next) => {
        if (!cancelled) setSeeds(next);
      })
      .catch(() => {
        if (!cancelled) setSeeds([]);
      });
    return () => {
      cancelled = true;
    };
  }, [version]);

  return seeds;
}

export type CreateDashboardOptions = Pick<DashboardScaffoldOptions, 'widgets' | 'tokens'>;

export interface CreateWorkoutDashboardOptions extends WorkoutDashboardScaffoldOptions {
  /** Additional widgets appended atomically alongside the 4 workout panels. */
  extraWidgets?: readonly WidgetSpec[];
}

export interface CloneDashboardOptions {
  title?: string;
  /** Additional widgets appended atomically onto the cloned seed. */
  extraWidgets?: readonly WidgetSpec[];
  /**
   * When true, allocate a fresh unique slug derived from `title` instead of
   * reusing the seed's slug (used by "+ New dashboard → From Template" so
   * templates aren't shadowed or overwritten).
   */
  allocateNewSlug?: boolean;
}

export interface RenameDashboardResult {
  record: HistoryRecord;
  title: string;
  slug: string;
}

export interface DashboardNotes {
  createDashboard(title?: string, options?: CreateDashboardOptions): Promise<HistoryRecord>;
  /** Create a workout-scoped dashboard note with its 4 panels plus any optional extra widgets. */
  createWorkoutDashboard(options: CreateWorkoutDashboardOptions): Promise<HistoryRecord>;
  /** Promote any WQL query or EntityScopeDescriptor into an active Dashboard Note. */
  createDashboardFromScope(options: BuildScopedDashboardOptions): Promise<HistoryRecord>;
  /** Clone a prebuilt seed into the vault as an editable dashboard note,
   *  stamping its slug so it stays route-addressable at /dashboard/:slug. */
  cloneDashboard(
    slug: string,
    seedRawContent: string,
    titleOrOptions?: string | CloneDashboardOptions,
  ): Promise<HistoryRecord>;
  /** Append a widget to an existing editable vault dashboard note. */
  appendWidgetToDashboard(noteIdOrSlug: string, spec: WidgetSpec): Promise<HistoryRecord>;
  /** Rename a user-owned (vault) dashboard note, persisting frontmatter + record title. */
  renameDashboard(noteId: string, nextTitle: string): Promise<RenameDashboardResult>;
  /** Delete a user-owned (vault) dashboard note by id and notify dashboard
   *  listeners; prebuilt seeds are code-owned and never routable through this. */
  deleteDashboard(noteId: string): Promise<void>;
}

function slugForDashboardNote(note: Pick<HistoryRecord, 'rawContent' | 'slug'>): string | null {
  const { meta } = parseFrontmatter(note.rawContent);
  if (typeof meta.slug === 'string' && meta.slug.trim()) {
    return meta.slug.trim();
  }
  if (typeof note.slug === 'string' && note.slug.trim()) {
    return note.slug.trim();
  }
  return null;
}

function allocateUniqueSlug(
  baseSlug: string,
  takenSlugs: ReadonlySet<string>,
): { slug: string; suffix: number } {
  const normalizedBase = dashboardSlug(baseSlug) || 'dashboard';
  let suffix = 1;
  let candidate = normalizedBase;
  while (takenSlugs.has(candidate)) {
    suffix += 1;
    candidate = `${normalizedBase}-${suffix}`;
  }
  return { slug: candidate, suffix };
}

export function createDashboardNotes({
  persistence,
  journal,
  reservedSlugs,
}: DashboardNotesDependencies): DashboardNotes {
  async function collectTakenSlugs(excludeNoteId?: string): Promise<Set<string>> {
    const notes = await persistence.listNotes({ kind: 'dashboard' });
    const slugs = new Set<string>();
    if (reservedSlugs) {
      for (const slug of await reservedSlugs()) {
        if (slug.trim()) slugs.add(slug.trim());
      }
    }
    for (const note of notes) {
      if (excludeNoteId && note.id === excludeNoteId) continue;
      const slug = slugForDashboardNote(note);
      if (slug) slugs.add(slug);
    }
    return slugs;
  }

  // Deactivate every other active vault dashboard so the just-created/cloned
  // note is the one the namespace lands on. Never mutates prebuilt seeds.
  async function deactivateOtherDashboards(excludeNoteId?: string): Promise<void> {
    const notes = await persistence.listNotes({ kind: 'dashboard' });
    for (const note of notes) {
      if (note.seedOrigin === 'seed') continue;
      if (excludeNoteId && note.id === excludeNoteId) continue;
      const { meta } = parseFrontmatter(note.rawContent);
      if (meta['dashboard'] !== 'true' || meta['dashboard.active'] !== 'true') continue;
      await journal.update(
        note,
        updateDashboardFrontmatter(note.rawContent, { 'dashboard.active': undefined }),
      );
    }
  }

  return {
    async createDashboard(title = DEFAULT_DASHBOARD_TITLE, options) {
      const normalizedTitle = resolveDashboardTitle(title);
      const takenSlugs = await collectTakenSlugs();
      await deactivateOtherDashboards();
      const { slug, suffix } = allocateUniqueSlug(dashboardSlug(normalizedTitle), takenSlugs);
      const effectiveTitle =
        suffix > 1 && normalizedTitle === DEFAULT_DASHBOARD_TITLE
          ? `${DEFAULT_DASHBOARD_TITLE} ${suffix}`
          : normalizedTitle;
      const rawContent = buildDashboardScaffold(effectiveTitle, {
        slug,
        widgets: options?.widgets,
        tokens: options?.tokens,
        active: true,
      });
      const created = await journal.create({
        title: effectiveTitle,
        rawContent,
        type: 'dashboard',
        sourceId: 'dashboards',
      });
      notifyDashboardsChanged();
      return created;
    },

    async createWorkoutDashboard(options) {
      const normalizedTitle = resolveDashboardTitle(options.title);
      const takenSlugs = await collectTakenSlugs();
      await deactivateOtherDashboards();
      const baseSlug = options.slug?.trim() ? dashboardSlug(options.slug) : dashboardSlug(normalizedTitle);
      const { slug } = allocateUniqueSlug(baseSlug, takenSlugs);
      let rawContent = buildWorkoutDashboardScaffold({
        ...options,
        title: normalizedTitle,
        slug,
      });
      for (const spec of options.extraWidgets ?? []) {
        rawContent = ensureWidgetTokensDeclared(appendWidget(rawContent, spec), spec);
      }
      const created = await journal.create({
        title: normalizedTitle,
        rawContent,
        type: 'dashboard',
        sourceId: 'dashboards',
      });
      notifyDashboardsChanged();
      return created;
    },

    async createDashboardFromScope(options) {
      const takenSlugs = await collectTakenSlugs();
      await deactivateOtherDashboards();
      const baseRaw = buildDashboardFromScope(options);
      const { meta } = parseFrontmatter(baseRaw);
      const rawTitle = typeof meta.title === 'string' && meta.title.trim() ? meta.title.trim() : DEFAULT_DASHBOARD_TITLE;
      const baseSlug =
        typeof meta.slug === 'string' && meta.slug.trim() ? meta.slug.trim() : dashboardSlug(rawTitle);
      const { slug, suffix } = allocateUniqueSlug(baseSlug, takenSlugs);
      const effectiveTitle =
        suffix > 1 && rawTitle === DEFAULT_DASHBOARD_TITLE
          ? `${DEFAULT_DASHBOARD_TITLE} ${suffix}`
          : rawTitle;
      const rawContent = updateDashboardFrontmatter(baseRaw, {
        title: effectiveTitle,
        slug,
      });
      const created = await journal.create({
        title: effectiveTitle,
        rawContent,
        type: 'dashboard',
        sourceId: 'dashboards',
      });
      notifyDashboardsChanged();
      return created;
    },

    async cloneDashboard(slug, seedRawContent, titleOrOptions) {
      const opts: CloneDashboardOptions =
        typeof titleOrOptions === 'string' ? { title: titleOrOptions } : (titleOrOptions ?? {});
      const { meta } = parseFrontmatter(seedRawContent);
      const resolvedTitle =
        opts.title !== undefined
          ? normalizeDashboardTitle(opts.title) || slug
          : typeof meta.title === 'string' && meta.title.trim()
            ? meta.title.trim()
            : slug;
      let targetSlug = slug;
      if (opts.allocateNewSlug) {
        const takenSlugs = await collectTakenSlugs();
        const baseSlug = dashboardSlug(resolvedTitle) || slug;
        targetSlug = allocateUniqueSlug(baseSlug, takenSlugs).slug;
      }
      await deactivateOtherDashboards();
      let rawContent = updateDashboardFrontmatter(seedRawContent, {
        dashboard: true,
        'dashboard.active': true,
        slug: targetSlug,
        title: resolvedTitle,
      });
      for (const spec of opts.extraWidgets ?? []) {
        rawContent = ensureWidgetTokensDeclared(appendWidget(rawContent, spec), spec);
      }
      const created = await journal.create({
        title: resolvedTitle,
        rawContent,
        type: 'dashboard',
        sourceId: 'dashboards',
      });
      notifyDashboardsChanged();
      return created;
    },

    async appendWidgetToDashboard(noteIdOrSlug, spec) {
      const notes = await persistence.listNotes({ kind: 'dashboard' });
      const matches = notes.filter(
        (n) => n.id === noteIdOrSlug || slugForDashboardNote(n) === noteIdOrSlug,
      );
      const match = matches.find((n) => n.seedOrigin !== 'seed') ?? matches[0];
      if (!match) {
        throw new Error(`Dashboard not found: ${noteIdOrSlug}`);
      }
      if (match.seedOrigin === 'seed') {
        throw new Error('Prebuilt read-only dashboards must be cloned before adding widgets.');
      }
      const note = await journal.getById(match.id);
      if (note.type !== 'dashboard') {
        throw new Error('Widgets can only be appended to dashboard notes.');
      }
      if (note.seedOrigin === 'seed') {
        throw new Error('Prebuilt read-only dashboards must be cloned before adding widgets.');
      }
      const nextContent = ensureWidgetTokensDeclared(appendWidget(note.rawContent, spec), spec);
      const updated = await journal.update(note, nextContent);
      notifyDashboardsChanged();
      return updated;
    },

    async renameDashboard(noteId, nextTitle) {
      const normalized = normalizeDashboardTitle(nextTitle);
      if (!normalized) {
        throw new Error('Dashboard title cannot be empty.');
      }
      const note = await journal.getById(noteId);
      if (note.type !== 'dashboard') {
        throw new Error('Only dashboard notes can be renamed here.');
      }
      if (note.seedOrigin === 'seed') {
        throw new Error('Prebuilt read-only dashboards cannot be renamed.');
      }
      const takenSlugs = await collectTakenSlugs(note.id);
      const { slug } = allocateUniqueSlug(dashboardSlug(normalized), takenSlugs);
      const renamed = renameDashboardContent(note.rawContent, normalized, slug);
      const record = await journal.update(note, renamed.rawContent, undefined, {
        title: renamed.title,
      });
      notifyDashboardsChanged();
      return {
        record,
        title: renamed.title,
        slug: renamed.slug,
      };
    },

    async deleteDashboard(noteId) {
      await journal.delete(noteId);
      notifyDashboardsChanged();
    },
  };
}

export const dashboardNotes = createDashboardNotes({
  persistence: notePersistence,
  journal: journalNotes,
  reservedSlugs: loadPrebuiltDashboardSlugs,
});
