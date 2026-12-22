/**
 * notebookGalleryModel — pure model behind the notebook cards (home section
 * and, later, a dedicated gallery surface).
 *
 * Joins two planes of truth:
 *  - the notebook registry (`listNotebooks` — the chunks the registered seeds
 *    publish, each with a curated description), and
 *  - the locally synced seed corpus (`buildGroupings` over the seed file map
 *    — real item counts, date ranges, README-derived descriptions/covers).
 *
 * The registry always wins for identity and description (it is the review
 * surface — it renders even when nothing is imported yet); the local corpus
 * enriches stats and can override the cover image when the README declares
 * one. Pure functions only — React and storage live in the section.
 */

import { isHiddenSystemNotebook } from '@bitcobblers/wod-wiki-core';
import { buildGroupings, type Grouping } from '@/repositories/groupings';
import { feedSourceById, type NotebookDef, type FeedSource } from '@/services/feed/feedSources';
import type { IndexedNotebookStats } from '@/services/storage/StorageService';

export type { IndexedNotebookStats } from '@/services/storage/StorageService';

// ── Types ──────────────────────────────────────────────────────────────────

export interface NotebookSummary {
  /** Registry notebook id (e.g. `community-crossfit-programming`). */
  packageId: string;
  /** Owning feed id — the import/subscription unit; absent for local-only content. */
  feedId?: string;
  /** Corpus directory slug (e.g. `crossfit-programming`). */
  slug: string;
  label: string;
  /** Review description — registry copy wins, README-derived fallback. */
  description?: string;
  /** Cover image URL (README `image:` front matter), when provided. */
  image?: string;
  /** Category chips (README `category` front matter). */
  categories: string[];
  /** Package source label (e.g. `Common`, or the custom source name). */
  sourceLabel: string;
  repositoryUrl?: string;
  /** Route to the notebook's detail surface. */
  href: string;
  /** Item count from the local corpus (0 when not imported). */
  itemCount: number;
  /** Newest item date key (feeds only). */
  latestDate?: string;
  /** Oldest item date key (feeds only). */
  firstDate?: string;
  /** README prose, for a future detail-page About section. */
  readme?: string;
  /** True when the package's chunk is present in the local corpus. */
  installed: boolean;
  chunkId?: string;
  subscribed?: boolean;
  /** True when the notebook body chunk is cached offline. */
  offlineReady?: boolean;
  /** Availability badge for subscribed notebooks (`WQL Ready · Lazy Body` vs `Offline Ready`). */
  availabilityLabel?: 'WQL Ready · Lazy Body' | 'Offline Ready';
}

function resolveNotebookAvailabilityLabel(opts: {
  subscribed?: boolean;
  offlineReady?: boolean;
}): 'WQL Ready · Lazy Body' | 'Offline Ready' | undefined {
  if (opts.subscribed === false) return undefined;
  return opts.offlineReady ? 'Offline Ready' : 'WQL Ready · Lazy Body';
}

export type NotebookSort = 'updated' | 'name' | 'size';

interface NotebookFilter {
  /** Case-insensitive substring over label + description. */
  text?: string;
  /** Filter by specific feed id; undefined = all feeds. */
  feedId?: string;
  /** Filter by subscribed state: true = subscribed only; false = all. */
  subscribedOnly?: boolean;
}

// ── chunkId ↔ grouping mapping ─────────────────────────────────────────────

/**
 * A notebook package's chunk id encodes its corpus root:
 * `notebook.<slug>` → markdown/notebooks/<slug>. Anything else is not a
 * notebook corpus chunk.
 */
export function parseNotebookChunkId(chunkId: string): { slug: string } | null {
  const match = chunkId.match(/^notebook\.(.+)$/);
  return match ? { slug: match[1] } : null;
}

// ── Catalog builder ────────────────────────────────────────────────────────

function summarizeGrouping(grouping: Grouping): NotebookSummary {
  const dates = grouping.items
    .map(item => item.date)
    .filter((date): date is string => !!date)
    .sort();
  return {
    packageId: `local-notebooks-${grouping.id}`,
    slug: grouping.id,
    label: grouping.name,
    description: grouping.description,
    image: grouping.image,
    categories: grouping.categories,
    sourceLabel: 'Local',
    href: `/notebook/${encodeURIComponent(grouping.id)}`,
    itemCount: grouping.items.length,
    ...(dates.length > 0
      ? { latestDate: dates[dates.length - 1], firstDate: dates[0] }
      : {}),
    ...(grouping.readme !== undefined ? { readme: grouping.readme } : {}),
    installed: true,
    offlineReady: true,
    availabilityLabel: 'Offline Ready',
  };
}

function summarizeIndexedStats(stats: IndexedNotebookStats): NotebookSummary {
  return {
    packageId: `local-notebooks-${stats.slug}`,
    slug: stats.slug,
    label: stats.name,
    description: stats.description,
    image: stats.image,
    categories: stats.categories,
    sourceLabel: 'Local',
    href: `/notebook/${encodeURIComponent(stats.slug)}`,
    itemCount: stats.itemCount,
    ...(stats.latestDate ? { latestDate: stats.latestDate } : {}),
    ...(stats.firstDate ? { firstDate: stats.firstDate } : {}),
    ...(stats.readme !== undefined ? { readme: stats.readme } : {}),
    installed: stats.installed,
    offlineReady: stats.installed,
    availabilityLabel: stats.installed ? 'Offline Ready' : 'WQL Ready · Lazy Body',
  };
}

/**
 * Merge the registry with the local corpus. Registry notebooks are present
 * even when their chunk has not been imported (installed=false → the card
 * renders a review state; the feed header carries the import action). Local
 * groupings with no registry entry (custom feeds synced whole) appear as
 * Local notebooks. Hidden system notebooks (`defaults`, `custom`, `guides`,
 * `efforts`, `equipment`, `dashboards`) are excluded from `/notebooks`.
 */
export function buildNotebookCatalog(
  notebooks: readonly NotebookDef[],
  files: Record<string, string> | null,
  isSubscribed?: (feedId: string, chunkId: string) => boolean,
  isOfflineReady?: (feedId: string, chunkId: string) => boolean,
  notebookStats?: ReadonlyMap<string, IndexedNotebookStats> | null,
): NotebookSummary[] {
  const local: NotebookSummary[] = [];
  const bySlug = new Map<string, Grouping>();
  const statsBySlug = new Map<string, IndexedNotebookStats>();

  if (files) {
    for (const grouping of buildGroupings('notebooks', files)) {
      if (isHiddenSystemNotebook(grouping.id)) continue;
      bySlug.set(grouping.id, grouping);
      local.push(summarizeGrouping(grouping));
    }
  } else if (notebookStats) {
    for (const stats of notebookStats.values()) {
      if (!stats.installed || isHiddenSystemNotebook(stats.slug)) continue;
      statsBySlug.set(stats.slug, stats);
      local.push(summarizeIndexedStats(stats));
    }
  }

  const registry = notebooks
    .map((notebook): NotebookSummary | null => {
      const parsed = parseNotebookChunkId(notebook.chunkId);
      if (!parsed || isHiddenSystemNotebook(parsed.slug)) return null;
      const grouping = bySlug.get(parsed.slug);
      const indexed = grouping ? undefined : statsBySlug.get(parsed.slug);
      const feed = feedSourceById(notebook.feedId);
      const dates = (grouping?.items ?? [])
        .map(item => item.date)
        .filter((date): date is string => !!date)
        .sort();
      const firstDate = dates.length > 0 ? dates[0] : indexed?.firstDate;
      const latestDate = dates.length > 0 ? dates[dates.length - 1] : indexed?.latestDate;
      const installed = Boolean(grouping || indexed?.installed);
      const subscribed = isSubscribed ? isSubscribed(notebook.feedId, notebook.chunkId) : true;
      const offlineReady = isOfflineReady ? isOfflineReady(notebook.feedId, notebook.chunkId) : installed;
      const availabilityLabel = resolveNotebookAvailabilityLabel({ subscribed, offlineReady });
      const readme = grouping?.readme ?? indexed?.readme;
      return {
        packageId: notebook.id,
        feedId: notebook.feedId,
        chunkId: notebook.chunkId,
        slug: parsed.slug,
        label: notebook.label,
        // Registry copy wins for the review blurb; README paragraph as fallback.
        description: notebook.description || grouping?.description || indexed?.description,
        image: grouping?.image ?? indexed?.image,
        categories: grouping?.categories ?? indexed?.categories ?? [],
        sourceLabel: feed?.label ?? notebook.feedId,
        ...(feed?.repositoryUrl ? { repositoryUrl: feed.repositoryUrl } : {}),
        href: `/notebook/${encodeURIComponent(parsed.slug)}`,
        itemCount: grouping ? grouping.items.length : (indexed?.itemCount ?? 0),
        ...(latestDate ? { latestDate } : {}),
        ...(firstDate ? { firstDate } : {}),
        ...(readme !== undefined ? { readme } : {}),
        installed,
        subscribed,
        offlineReady,
        ...(availabilityLabel ? { availabilityLabel } : {}),
      };
    })
    .filter((summary): summary is NotebookSummary => summary !== null);

  const registryKeys = new Set(registry.map(summary => summary.slug));
  return [...registry, ...local.filter(summary => !registryKeys.has(summary.slug))];
}
// ── Feed grouping ──────────────────────────────────────────────────────────

/** One feed with the notebooks it publishes — the library section's unit:
 *  the feed imports and subscribes as a whole, its notebooks are what a
 *  Subscribe brings. */
interface NotebookGroup {
  /** Absent for locally discovered content no registered feed claims. */
  feed?: FeedSource;
  label: string;
  description?: string;
  url?: string;
  repositoryUrl?: string;
  notebooks: NotebookSummary[];
}

/** Group a catalog by the feed that publishes each notebook, registry order
 *  first; locally discovered notebooks (no registry entry) come last. Feeds
 *  with nothing left after filtering drop out. */
export function groupNotebooksByFeed(
  catalog: readonly NotebookSummary[],
  feeds: readonly FeedSource[],
): NotebookGroup[] {
  const byFeed: Record<string, NotebookSummary[]> = {};
  const local: NotebookSummary[] = [];
  const listed = new Set(feeds.map((feed) => feed.id));
  for (const notebook of catalog) {
    if (notebook.feedId && listed.has(notebook.feedId)) (byFeed[notebook.feedId] ??= []).push(notebook);
    else local.push(notebook);
  }
  const groups: NotebookGroup[] = [];
  for (const feed of feeds) {
    const notebooks = byFeed[feed.id];
    if (!notebooks?.length) continue;
    groups.push({
      feed,
      label: feed.label,
      ...(feed.description ? { description: feed.description } : {}),
      url: feed.url,
      ...(feed.repositoryUrl ? { repositoryUrl: feed.repositoryUrl } : {}),
      notebooks,
    });
  }
  if (local.length > 0) groups.push({ label: 'Local', notebooks: local });
  return groups;
}

// ── Feed cards ─────────────────────────────────────────────────────────────

/** One card in the library section: a FEED — the thing you subscribe to and
 *  the thing one Subscribe imports. Its notebooks are what it brings, listed
 *  on the card. */
export interface FeedSummary {
  /** Absent for locally discovered content no registered feed claims. */
  feedId?: string;
  /** Stable cover identity (the feed id). */
  slug: string;
  label: string;
  description?: string;
  /** Published feed directory. */
  url?: string;
  repositoryUrl?: string;
  /** The notebooks this feed publishes, in registry order. */
  notebooks: NotebookSummary[];
  /** Rows present locally across its notebooks (0 before an import). */
  itemCount: number;
  /** Every published notebook is present locally. */
  installed: boolean;
  subscribed?: boolean;
  /** Every published notebook is cached offline. */
  offlineReady?: boolean;
  /** Newest item date across its notebooks (feeds only). */
  latestDate?: string;
  /** Where an installed feed leads — the library listing. */
  href: string;
}

interface FeedFilter {
  /** Case-insensitive substring over the feed AND its notebooks. */
  text?: string;
  /** Filter by specific feed id; undefined = all feeds. */
  feedId?: string;
  /** Filter by subscribed state: true = subscribed only; false = all. */
  subscribedOnly?: boolean;
}

/** Cards for the library section: one per feed, built from the notebook
 *  catalog (a feed with nothing to show drops out). */
export function buildFeedCatalog(
  notebooks: readonly NotebookDef[],
  files: Record<string, string> | null,
  feeds: readonly FeedSource[],
  isSubscribed?: (feedId: string, chunkId: string) => boolean,
  isOfflineReady?: (feedId: string, chunkId: string) => boolean,
  notebookStats?: ReadonlyMap<string, IndexedNotebookStats> | null,
): FeedSummary[] {
  return groupNotebooksByFeed(buildNotebookCatalog(notebooks, files, isSubscribed, isOfflineReady, notebookStats), feeds).map((group): FeedSummary => {
    const dates = group.notebooks
      .map((notebook) => notebook.latestDate)
      .filter((date): date is string => !!date)
      .sort();
    return {
      feedId: group.feed?.id,
      slug: group.feed?.id ?? 'local',
      label: group.label,
      ...(group.description ? { description: group.description } : {}),
      ...(group.url ? { url: group.url } : {}),
      ...(group.repositoryUrl ? { repositoryUrl: group.repositoryUrl } : {}),
      notebooks: group.notebooks,
      itemCount: group.notebooks.reduce((sum, notebook) => sum + notebook.itemCount, 0),
      installed: group.notebooks.every((notebook) => notebook.installed),
      subscribed: group.notebooks.some((notebook) => notebook.subscribed),
      offlineReady: group.notebooks.every((notebook) => Boolean(notebook.offlineReady)),
      ...(dates.length > 0 ? { latestDate: dates[dates.length - 1] } : {}),
      href: '/notebooks',
    };
  });
}

/** Ordered-character subsequence match (e.g. "cfit" -> "CrossFit", "hyx" -> "HYROX"). */
function isSubsequenceMatch(token: string, target: string): boolean {
  let ti = 0;
  for (let i = 0; i < target.length && ti < token.length; i++) {
    if (target[i] === token[ti]) ti++;
  }
  return ti === token.length;
}

/** Multi-token fuzzy match: substring on any field, or subsequence on labels. */
function matchesFeedQuery(feed: FeedSummary, query: string): boolean {
  const tokens = query.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return true;

  const labels = [
    feed.label.toLowerCase(),
    ...feed.notebooks.map((nb) => nb.label.toLowerCase()),
  ];
  const descriptions = [
    feed.description?.toLowerCase() ?? '',
    ...feed.notebooks.map((nb) => nb.description?.toLowerCase() ?? ''),
    ...feed.notebooks.flatMap((nb) => nb.categories.map((c) => c.toLowerCase())),
  ];

  return tokens.every(
    (token) =>
      labels.some((label) => label.includes(token) || isSubsequenceMatch(token, label)) ||
      descriptions.some((desc) => desc.includes(token)),
  );
}

/** Text fuzzy-matches the feed or any of its notebooks. */
export function filterFeeds(catalog: readonly FeedSummary[], filter: FeedFilter): FeedSummary[] {
  const text = filter.text?.trim().toLowerCase();
  return catalog.filter((feed) => {
    if (filter.feedId && feed.feedId !== filter.feedId) return false;
    if (filter.subscribedOnly && !feed.notebooks.some((notebook) => notebook.subscribed)) return false;
    if (!text) return true;
    return matchesFeedQuery(feed, text);
  });
}

export function sortFeeds(catalog: readonly FeedSummary[], sort: NotebookSort): FeedSummary[] {
  const copy = [...catalog];
  switch (sort) {
    case 'name':
      return copy.sort((a, b) => a.label.localeCompare(b.label));
    case 'size':
      return copy.sort((a, b) => b.itemCount - a.itemCount || a.label.localeCompare(b.label));
    case 'updated':
    default:
      // Imported seeds first (by newest item), then by name.
      return copy.sort((a, b) => {
        if (a.latestDate && b.latestDate) return b.latestDate.localeCompare(a.latestDate);
        if (a.latestDate) return -1;
        if (b.latestDate) return 1;
        return a.label.localeCompare(b.label);
      });
  }
}

// ── Filter + sort ──────────────────────────────────────────────────────────

export function filterNotebooks(catalog: readonly NotebookSummary[], filter: NotebookFilter): NotebookSummary[] {
  const text = filter.text?.trim().toLowerCase();
  return catalog.filter((summary) => {
    if (filter.feedId && summary.feedId !== filter.feedId) return false;
    if (filter.subscribedOnly && !summary.subscribed) return false;
    if (!text) return true;
    return (
      summary.label.toLowerCase().includes(text) ||
      (summary.description?.toLowerCase().includes(text) ?? false)
    );
  });
}

export function sortNotebooks(catalog: readonly NotebookSummary[], sort: NotebookSort): NotebookSummary[] {
  const copy = [...catalog];
  switch (sort) {
    case 'name':
      return copy.sort((a, b) => a.label.localeCompare(b.label));
    case 'size':
      return copy.sort((a, b) => b.itemCount - a.itemCount || a.label.localeCompare(b.label));
    case 'updated':
    default:
      // Imported notebooks first (by newest item), then the registry
      // (alphabetical) — an uninstalled package has nothing to date yet.
      return copy.sort((a, b) => {
        if (a.latestDate && b.latestDate) return b.latestDate.localeCompare(a.latestDate);
        if (a.latestDate) return -1;
        if (b.latestDate) return 1;
        return a.label.localeCompare(b.label);
      });
  }
}

// ── Monogram covers ────────────────────────────────────────────────────────

/**
 * Deterministic cover tint for notebooks without an `image:`. The slug hash
 * picks one muted solid tile (no gradients — flat color + giant initial),
 * so a given notebook keeps its identity across sessions and themes.
 */
export const MONOGRAM_TINTS = [
  'bg-rose-500/12 text-rose-600 dark:text-rose-400',
  'bg-amber-500/12 text-amber-600 dark:text-amber-400',
  'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400',
  'bg-sky-500/12 text-sky-600 dark:text-sky-400',
  'bg-violet-500/12 text-violet-600 dark:text-violet-400',
  'bg-cyan-500/12 text-cyan-600 dark:text-cyan-400',
] as const;

export function monogramTint(slug: string): string {
  let hash = 0;
  for (let i = 0; i < slug.length; i++) {
    hash = (hash * 31 + slug.charCodeAt(i)) | 0;
  }
  return MONOGRAM_TINTS[Math.abs(hash) % MONOGRAM_TINTS.length];
}

/** Display monogram for a notebook label — first alphanumeric, uppercased. */
export function monogramLetter(label: string): string {
  const match = label.match(/[a-z0-9]/i);
  return (match?.[0] ?? '•').toUpperCase();
}

// ── Display formatting ─────────────────────────────────────────────────────

/** Format a YYYY-MM-DD key for display; null when missing/invalid. */
export function formatNotebookDate(key: string | undefined): string | null {
  if (!key) return null;
  const date = new Date(`${key}T00:00:00`);
  if (isNaN(date.getTime())) return null;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}
