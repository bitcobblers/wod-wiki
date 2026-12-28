/**
 * FeedDetailPage — /feed/:slug
 *
 * One feed source: its registry identity (label, description, published
 * directory/repository), index-first Subscribe / optional Download offline /
 * Unsubscribe controls, and the notebooks it publishes from cached/probed
 * manifest metadata.
 */
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ChevronDown,
  ChevronUp,
  Cloud,
  CheckCircle2,
  CloudDownload,
  ExternalLink,
  FileText,
  HardDriveDownload,
  Layers,
  Loader2,
} from 'lucide-react';
import { resolveEntityScope } from '@bitcobblers/wod-wiki-wql';
import { Button } from '@bitcobblers/wod-wiki-ui/primitives';
import { EditorDialog } from '@bitcobblers/wod-wiki-ui';
import type { FeedNotebookCatalogRow, NotebookIndex, SeedManifest, SeedRecordRef } from '@bitcobblers/wod-wiki-engine';
import { toast } from '@/hooks/use-toast';
import { StickyPageHeader } from '@/panels/page-shells';
import { TEST_IDS } from '@/lib/testIds';
import { PageActions } from './shared/PageActions';
import type { GroupedL3ActionItem } from './shared/useNotePageNav';
import {
  addCustomFeedSource,
  feedSourceById,
  listFeedSources,
  normalizeFeedUrl,
  notebooksOfFeed,
  subscribeFeedSources,
} from '@/services/feed/feedSources';
import { useColdRouteResolution } from '../hooks/useColdRouteResolution';
import {
  getFeedOfflinePolicy,
  isFeedSubscribed,
  subscribeFeedSubscriptions,
} from '@/services/feed/feedSubscriptions';
import {
  fetchFeedReadme,
  playgroundFeedCatalogStore,
  previewFeedNotebook,
  probeFeedManifest,
  readFeedCatalogManifest,
  resolveFeedDisplayDescription,
  saveFeedCatalogManifest,
  type ProbedFeedManifest,
} from '@/services/feed/feedCatalog';
import {
  downloadFeedOffline,
  downloadNotebookOffline,
  removeNotebookOffline,
  subscribeFeed,
  syncFeedSource,
  unsubscribeFeedSource,
} from '@/services/feed/feedSync';
import { storage, whenStorageReady } from '@/services/storage';
import { seedMetaKey, type SeedMetaRecord } from '@/types/seed';
import { formatFeedBytes, formatFeedProbeError } from '../views/notebook-gallery/FeedIntakeBanner';
import { feedPath, notebookPath, ROUTE_PATTERNS } from '../lib/routes';
import { useNav, type L3ActionItem } from '../nav/NavContext';
import type { NavItemL3 } from '../nav/navTypes';
import type { MenuSpec } from '../nav/menuModel';
import { CanvasProse } from '../canvas/CanvasProse';
import { NoteContextNav, EMPTY_NOTE_CONTEXT } from './shared/noteContextLinks';

const FEEDS_UP = { id: 'feeds', title: 'Feeds', to: ROUTE_PATTERNS.feeds } as const;
const INITIAL_NOTEBOOK_PREVIEW_LIMIT = 8;

export interface FeedDetailPageDeps {
  subscribeFeed?: typeof subscribeFeed;
  syncFeedSource?: typeof syncFeedSource;
  downloadFeedOffline?: typeof downloadFeedOffline;
  downloadNotebookOffline?: typeof downloadNotebookOffline;
  removeNotebookOffline?: typeof removeNotebookOffline;
  unsubscribeFeedSource?: typeof unsubscribeFeedSource;
  probeFeedManifest?: typeof probeFeedManifest;
  fetchFeedReadme?: typeof fetchFeedReadme;
  previewFeedNotebook?: typeof previewFeedNotebook;
}

export interface FeedDetailPageProps {
  feedSlug?: string;
  deps?: FeedDetailPageDeps;
}

interface FeedNotebookEntry {
  id: string;
  slug: string;
  chunkId: string;
  indexPath?: string;
  label: string;
  description?: string;
  count: number;
  version?: number;
  chunkBytes?: number;
  updatedAt?: string;
  overrideCount: number;
  installed: boolean;
  subscribed: boolean;
  downloadedOffline: boolean;
}

interface NotebookPreviewState {
  loading: boolean;
  index?: NotebookIndex;
  error?: string;
  showAll?: boolean;
}

export function prepareFeedReadmeForDisplay(
  markdown: string,
  title: string,
  options?: { stripNotebooksSection?: boolean },
): string {
  let result = markdown.trim();
  const normalizedTitle = title.trim().toLowerCase();
  if (normalizedTitle) {
    const match = /^#\s+([^\n]+)\r?\n+([\s\S]*)$/.exec(result);
    if (match && match[1]!.trim().toLowerCase() === normalizedTitle) {
      result = match[2]!.trim();
    } else if (/^#\s+([^\n]+)$/.test(result) && result.slice(2).trim().toLowerCase() === normalizedTitle) {
      return '';
    }
  }

  // WW-337: Remove redundant `## Notebooks` section when FeedDetailPage renders
  // the dedicated structured `<section id="feed-notebooks"><h2>Notebooks</h2>`.
  if (options?.stripNotebooksSection) {
    result = result
      .replace(/(?:^|\r?\n)##[ \t]+Notebooks[ \t]*(?:\r?\n[\s\S]*?)?(?=\r?\n#{1,2}[ \t]+\S|$)/i, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  return result;
}

function previewRecordTitle(rec: SeedRecordRef): string {
  if (rec.title?.trim()) return rec.title.trim();
  const stem = rec.path.split('/').pop()?.replace(/\.md$/i, '') ?? rec.uuid;
  return stem.replace(/[-_]+/g, ' ');
}

function formatPreviewIsoDate(ms: number | undefined): string | null {
  if (ms === undefined || !Number.isFinite(ms)) return null;
  const d = new Date(ms);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

function FeedRecoveryState({
  title,
  message,
  onRetry,
}: {
  title: string;
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div className="flex flex-1 items-center justify-center p-6 sm:p-12">
      <div className="w-full max-w-md rounded-xl border border-border bg-card p-6 space-y-4 text-center">
        <div className="space-y-1.5">
          <h1 className="text-base font-semibold text-foreground">{title}</h1>
          <p className="text-sm text-muted-foreground text-pretty">{message}</p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2">
          {onRetry && (
            <Button type="button" size="sm" onClick={onRetry} className="min-h-11 lg:min-h-9">
              Try again
            </Button>
          )}
          <Link
            to={ROUTE_PATTERNS.feeds}
            className="inline-flex items-center justify-center rounded-md border border-border bg-card px-3 min-h-11 lg:min-h-9 text-xs font-medium text-foreground no-underline hover:bg-muted transition-colors"
          >
            Browse Feeds
          </Link>
          <Link
            to={ROUTE_PATTERNS.subscribe}
            className="inline-flex items-center justify-center rounded-md px-3 min-h-11 lg:min-h-9 text-xs font-medium text-muted-foreground no-underline hover:bg-muted hover:text-foreground transition-colors"
          >
            Subscribe by URL
          </Link>
        </div>
      </div>
    </div>
  );
}

function announceFeedSyncOutcome(outcome: string, label: string): void {
  if (outcome === 'imported') {
    toast({
      title: `${label} synced`,
      description: 'Content was synced from the published feed. Your own notes and logged workouts were kept.',
    });
  } else if (outcome === 'error') {
    toast({
      title: `${label} sync failed`,
      description: 'Check your connection and try again.',
      variant: 'destructive',
    });
  } else if (outcome === 'busy') {
    toast({
      title: 'Another tab is already syncing',
      description: 'Wait for it to finish, then try again.',
    });
  } else {
    toast({ title: `${label} is up to date` });
  }
}

export function FeedDetailPage({ feedSlug, deps }: FeedDetailPageProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const depsRef = useRef(deps);
  depsRef.current = deps;

  const queryParams = useMemo(() => new URLSearchParams(location.search), [location.search]);
  const rawSource = queryParams.get('source') ?? queryParams.get('url') ?? queryParams.get('feed');
  const requestedNotebookSlug = useMemo(() => {
    const raw = queryParams.get('notebook')?.trim();
    if (!raw) return null;
    return raw.replace(/^notebook\./, '') || null;
  }, [queryParams]);

  const sourcesKey = useSyncExternalStore(
    subscribeFeedSources,
    () => listFeedSources().map((s) => `${s.id}:${s.label}:${s.url}`).join('|'),
  );
  const feed = useMemo(() => {
    void sourcesKey;
    if (feedSlug) return feedSourceById(feedSlug) ?? null;
    if (!rawSource) return null;
    const trimmed = rawSource.trim();
    if (!trimmed) return null;
    const byId = feedSourceById(trimmed);
    if (byId) return byId;
    const normalized = normalizeFeedUrl(trimmed);
    if (!normalized) return null;
    return listFeedSources().find((src) => normalizeFeedUrl(src.url) === normalized) ?? null;
  }, [feedSlug, rawSource, sourcesKey]);

  const externalUrl = useMemo(() => {
    if (feedSlug || feed || !rawSource) return null;
    return normalizeFeedUrl(rawSource);
  }, [feedSlug, feed, rawSource]);

  const { isSettling } = useColdRouteResolution({
    missing: Boolean(feedSlug && !feed),
  });
  const isCoreFeed = feed?.id === 'core';
  const feedScope = useMemo(
    () => (feed ? resolveEntityScope({ kind: 'feed', slug: feed.id, label: feed.label }) : null),
    [feed],
  );

  const subscribed = useSyncExternalStore(
    subscribeFeedSubscriptions,
    () => (feed ? isFeedSubscribed(feed.id) : false),
  );
  const offlinePolicy = useSyncExternalStore(
    subscribeFeedSubscriptions,
    () => (feed ? getFeedOfflinePolicy(feed.id) : 'index-only'),
  );

  const [manifest, setManifest] = useState<SeedManifest | null>(null);
  const [catalogRows, setCatalogRows] = useState<FeedNotebookCatalogRow[] | null>(null);
  const [seedMeta, setSeedMeta] = useState<SeedMetaRecord | null>(null);
  const [checkpointChunks, setCheckpointChunks] = useState<Set<string>>(() => new Set());
  const [probingNotebooks, setProbingNotebooks] = useState(false);
  const [probeWarning, setProbeWarning] = useState<string | null>(null);
  const [notebookBusyChunkId, setNotebookBusyChunkId] = useState<string | null>(null);

  const [externalProbed, setExternalProbed] = useState<ProbedFeedManifest | null>(null);
  const [probingExternal, setProbingExternal] = useState(false);
  const [externalProbeError, setExternalProbeError] = useState<string | null>(null);
  const [externalProbeNonce, setExternalProbeNonce] = useState(0);

  const [readmeMarkdown, setReadmeMarkdown] = useState<string | null>(null);
  const [expandedNotebooks, setExpandedNotebooks] = useState<Record<string, boolean>>({});
  const [notebookPreviews, setNotebookPreviews] = useState<Record<string, NotebookPreviewState>>({});
  const autoExpandedKeyRef = useRef<string | null>(null);

  const [copied, setCopied] = useState(false);
  const [pendingAction, setPendingAction] = useState<null | 'subscribing' | 'downloading' | 'unsubscribing'>(null);
  const [confirmUnsubOpen, setConfirmUnsubOpen] = useState(false);

  const loadFeedDetails = useCallback(async (probeIfMissing: boolean) => {
    if (!feed) return;
    await whenStorageReady().catch(() => undefined);

    const [cachedManifest, allCatalogNotebooks, loadedSeedMeta] = await Promise.all([
      readFeedCatalogManifest(feed.id).catch(() => undefined),
      playgroundFeedCatalogStore.getAllNotebooks().catch(() => [] as FeedNotebookCatalogRow[]),
      storage.readonly('meta').get(seedMetaKey(feed.id)).catch(() => undefined) as Promise<SeedMetaRecord | undefined>,
    ]);

    const feedRows = allCatalogNotebooks.filter((nb) => nb.feedId === feed.id);
    setCatalogRows(feedRows);
    setManifest(cachedManifest ?? null);
    setSeedMeta(loadedSeedMeta ?? null);
    setCheckpointChunks(new Set(Object.keys(loadedSeedMeta?.chunks ?? {})));
    setProbeWarning(null);

    if (probeIfMissing && !cachedManifest && !isCoreFeed) {
      setProbingNotebooks(true);
      try {
        const probeFn = depsRef.current?.probeFeedManifest ?? probeFeedManifest;
        const probed = await probeFn(feed.url, { feedId: feed.id });
        setManifest(probed.manifest);
        const refreshed = await playgroundFeedCatalogStore.getAllNotebooks().catch(() => [] as FeedNotebookCatalogRow[]);
        setCatalogRows(refreshed.filter((nb) => nb.feedId === feed.id));
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Feed directory could not be reached';
        setProbeWarning(`Live catalog unavailable (${msg}). Showing cached registry details.`);
      } finally {
        setProbingNotebooks(false);
      }
    }
  }, [feed, isCoreFeed]);

  useEffect(() => {
    void loadFeedDetails(true);
  }, [loadFeedDetails, subscribed, offlinePolicy]);

  useEffect(() => {
    setExpandedNotebooks({});
    setNotebookPreviews({});
    setReadmeMarkdown(null);
    autoExpandedKeyRef.current = null;
  }, [feed?.id, externalUrl]);

  useEffect(() => {
    if (!externalUrl || feed) {
      setExternalProbed(null);
      setExternalProbeError(null);
      setProbingExternal(false);
      return;
    }
    let active = true;
    setExternalProbed(null);
    setExternalProbeError(null);
    setProbingExternal(true);
    setManifest(null);
    setCatalogRows(null);
    setSeedMeta(null);
    setCheckpointChunks(new Set());

    const probeFn = depsRef.current?.probeFeedManifest ?? probeFeedManifest;
    void probeFn(externalUrl)
      .then((probed) => {
        if (!active) return;
        setExternalProbed(probed);
        setManifest(probed.manifest);
        setExternalProbeError(null);
      })
      .catch((err) => {
        if (!active) return;
        setExternalProbeError(formatFeedProbeError(err));
      })
      .finally(() => {
        if (active) setProbingExternal(false);
      });

    return () => {
      active = false;
    };
  }, [externalUrl, externalProbeNonce, feed]);

  const resolvedFeedUrl = feed?.url ?? externalProbed?.url ?? externalUrl ?? null;

  useEffect(() => {
    if (!resolvedFeedUrl || !manifest?.readmePath) {
      setReadmeMarkdown(null);
      return;
    }
    let active = true;
    const fetchFn = depsRef.current?.fetchFeedReadme ?? fetchFeedReadme;
    void fetchFn(resolvedFeedUrl, manifest.readmePath).then((text) => {
      if (active) setReadmeMarkdown(text);
    });
    return () => {
      active = false;
    };
  }, [resolvedFeedUrl, manifest?.readmePath]);

  const notebooks: FeedNotebookEntry[] = useMemo(() => {
    if (!feed && !externalProbed) return [];

    // 1. Prefer manifest notebooks directly when available (accurate counts & labels).
    if (manifest?.notebooks && manifest.notebooks.length > 0) {
      const rowByChunk = new Map((catalogRows ?? []).map((r) => [r.chunkId, r]));
      const scopeId = feed?.id ?? externalUrl ?? 'external';
      return manifest.notebooks.map((nb) => {
        const row = rowByChunk.get(nb.notebookId);
        const slug = row?.slug ?? nb.notebookId.replace(/^notebook\./, '');
        const hasChunk = checkpointChunks.has(nb.notebookId);
        const chunkMeta = seedMeta?.chunks?.[nb.notebookId];
        return {
          id: row?.id ?? `${scopeId}:${nb.notebookId}`,
          slug,
          chunkId: nb.notebookId,
          indexPath: nb.indexPath,
          label: nb.label || row?.label || slug,
          description: nb.description ?? row?.description,
          count: nb.count,
          version: nb.version ?? row?.version ?? chunkMeta?.version,
          chunkBytes: nb.chunkBytes,
          updatedAt: nb.updatedAt ?? row?.updatedAt ?? nb.builtAt,
          overrideCount: row?.overrideCount ?? nb.overrideCount ?? 0,
          installed: Boolean(row?.installed || hasChunk),
          subscribed: feed ? (row?.subscribed ?? subscribed) : false,
          downloadedOffline: hasChunk,
        };
      });
    }

    // 2. Use playgroundFeedCatalogStore rows (filtering out bogus custom placeholder when manifest is empty).
    if (feed && catalogRows && catalogRows.length > 0) {
      const filtered = catalogRows.filter(
        (nb) => !(manifest && feed.tier === 'imported' && nb.id === feed.id && nb.chunkId === feed.id),
      );
      if (filtered.length > 0 || manifest) {
        return filtered.map((nb) => {
          const chunkMeta = seedMeta?.chunks?.[nb.chunkId];
          return {
            id: nb.id,
            slug: nb.slug,
            chunkId: nb.chunkId,
            label: nb.label,
            description: nb.description,
            count: nb.count,
            version: nb.version ?? chunkMeta?.version,
            updatedAt: nb.updatedAt ?? nb.builtAt,
            overrideCount: nb.overrideCount ?? 0,
            installed: nb.installed,
            subscribed: nb.subscribed,
            downloadedOffline: Boolean(nb.offlineReady || checkpointChunks.has(nb.chunkId)),
          };
        });
      }
    }

    // 3. Built-in static fallback before async catalog read resolves (never bogus custom placeholder).
    if (feed && feed.tier !== 'imported') {
      return notebooksOfFeed(feed.id).map((nb) => {
        const chunkMeta = seedMeta?.chunks?.[nb.chunkId];
        return {
          id: nb.id,
          slug: nb.chunkId.replace(/^notebook\./, ''),
          chunkId: nb.chunkId,
          label: nb.label,
          description: nb.description,
          count: chunkMeta?.noteIds?.length ?? 0,
          version: chunkMeta?.version,
          overrideCount: 0,
          installed: checkpointChunks.has(nb.chunkId),
          subscribed,
          downloadedOffline: checkpointChunks.has(nb.chunkId),
        };
      });
    }

    return [];
  }, [catalogRows, checkpointChunks, externalProbed, externalUrl, feed, manifest, seedMeta, subscribed]);

  const feedLabel = feed?.label ?? externalProbed?.name ?? 'Feed';
  const feedRepoUrl = feed?.repositoryUrl ?? externalProbed?.repositoryUrl;

  const description = useMemo(() => {
    if (feed) return resolveFeedDisplayDescription(feed, manifest ?? undefined);
    return externalProbed?.description ?? manifest?.description;
  }, [externalProbed?.description, feed, manifest]);

  const displayReadme = useMemo(() => {
    if (!readmeMarkdown) return null;
    const stripped = prepareFeedReadmeForDisplay(readmeMarkdown, feedLabel, {
      stripNotebooksSection: true,
    });
    return stripped.length > 0 ? stripped : null;
  }, [feedLabel, readmeMarkdown]);

  const loadNotebookPreview = useCallback(async (notebook: FeedNotebookEntry) => {
    if (!resolvedFeedUrl || !notebook.indexPath) return;
    setNotebookPreviews((prev) => {
      const existing = prev[notebook.chunkId];
      if (existing?.loading || existing?.index) return prev;
      return { ...prev, [notebook.chunkId]: { loading: true } };
    });
    try {
      const previewFn = depsRef.current?.previewFeedNotebook ?? previewFeedNotebook;
      const index = await previewFn(resolvedFeedUrl, notebook.indexPath);
      setNotebookPreviews((prev) => ({
        ...prev,
        [notebook.chunkId]: { loading: false, index, showAll: prev[notebook.chunkId]?.showAll },
      }));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not load notebook preview.';
      setNotebookPreviews((prev) => ({
        ...prev,
        [notebook.chunkId]: { loading: false, error: msg },
      }));
    }
  }, [resolvedFeedUrl]);

  const toggleNotebookPreview = useCallback((notebook: FeedNotebookEntry) => {
    const nextOpen = !expandedNotebooks[notebook.chunkId];
    setExpandedNotebooks((prev) => ({ ...prev, [notebook.chunkId]: nextOpen }));
    if (nextOpen) {
      void loadNotebookPreview(notebook);
    }
  }, [expandedNotebooks, loadNotebookPreview]);

  const requestedNotebook = useMemo(() => {
    if (!requestedNotebookSlug) return null;
    return notebooks.find((nb) => nb.slug === requestedNotebookSlug || nb.chunkId === requestedNotebookSlug) ?? null;
  }, [notebooks, requestedNotebookSlug]);

  useEffect(() => {
    if (!requestedNotebook || !requestedNotebook.indexPath || !resolvedFeedUrl) return;
    const key = `${resolvedFeedUrl}:${requestedNotebook.chunkId}`;
    if (autoExpandedKeyRef.current === key) return;
    autoExpandedKeyRef.current = key;
    setExpandedNotebooks((prev) => ({ ...prev, [requestedNotebook.chunkId]: true }));
    void loadNotebookPreview(requestedNotebook);
  }, [loadNotebookPreview, requestedNotebook, resolvedFeedUrl]);

  const chunkBytes = useMemo(() => {
    if (!manifest) return 0;
    return (
      manifest.chunkBytes ??
      (manifest.chunks.length > 0
        ? manifest.chunks.reduce((sum, c) => sum + (c.bytes ?? 0), 0)
        : (manifest.notebooks ?? []).reduce((sum, nb) => sum + (nb.chunkBytes ?? 0), 0))
    );
  }, [manifest]);

  const feedVersion = manifest?.version ?? (seedMeta?.seedVersion && seedMeta.seedVersion > 0 ? seedMeta.seedVersion : undefined);
  const totalFeedItems = useMemo(() => notebooks.reduce((sum, nb) => sum + nb.count, 0), [notebooks]);

  const hasOfflineChunks = (manifest?.chunks?.length ?? 0) > 0 || chunkBytes > 0;
  const subscribedNotebooks = notebooks.filter((nb) => nb.subscribed);
  const isOfflineDownloaded =
    isCoreFeed ||
    (subscribedNotebooks.length > 0
      ? subscribedNotebooks.every((nb) => nb.downloadedOffline)
      : offlinePolicy === 'offline-full' && checkpointChunks.size > 0);

  const handleCopyLink = useCallback(() => {
    void navigator.clipboard?.writeText(window.location.href).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  }, []);

  const handleSettingsSync = useCallback(() => {
    void navigate(ROUTE_PATTERNS.settingsSync);
  }, [navigate]);

  const handleSubscribe = useCallback(async (notebookIds?: string[]) => {
    if (pendingAction !== null) return;
    if (!feed && !externalUrl) return;
    setPendingAction('subscribing');
    try {
      let targetFeedId: string;
      let targetLabel: string;
      let shouldNavigate = false;
      if (feed) {
        targetFeedId = feed.id;
        targetLabel = feed.label;
      } else {
        const existingByUrl = listFeedSources().find(
          (src) => normalizeFeedUrl(src.url) === normalizeFeedUrl(externalUrl!),
        );
        const target =
          existingByUrl ??
          addCustomFeedSource(
            feedLabel,
            externalUrl!,
            feedRepoUrl ? { repositoryUrl: feedRepoUrl } : undefined,
          );
        targetFeedId = target.id;
        targetLabel = target.label;
        if (manifest) {
          await saveFeedCatalogManifest(targetFeedId, manifest);
        }
        shouldNavigate = true;
      }

      const opts = {
        offlinePolicy: 'index-only' as const,
        ...(manifest && !feed ? { manifest } : {}),
        ...(notebookIds && notebookIds.length > 0 ? { notebookIds } : {}),
      };
      let outcome: string;
      if (depsRef.current?.subscribeFeed) {
        outcome = await depsRef.current.subscribeFeed(targetFeedId, opts);
      } else if (depsRef.current?.syncFeedSource) {
        outcome = await depsRef.current.syncFeedSource(targetFeedId, opts);
      } else {
        outcome = await subscribeFeed(targetFeedId, opts);
      }
      announceFeedSyncOutcome(outcome, targetLabel);
      if (shouldNavigate && outcome !== 'error') {
        void navigate(feedPath(targetFeedId));
      } else if (feed) {
        await loadFeedDetails(false);
      }
    } catch (err) {
      toast({
        title: `${feedLabel} sync failed`,
        description: err instanceof Error ? err.message : 'Check your connection and try again.',
        variant: 'destructive',
      });
    } finally {
      setPendingAction(null);
    }
  }, [externalUrl, feed, feedLabel, feedRepoUrl, loadFeedDetails, manifest, navigate, pendingAction]);

  const handleDownloadOffline = useCallback(async () => {
    if (!feed || isCoreFeed || pendingAction !== null) return;
    setPendingAction('downloading');
    try {
      const dlFn = depsRef.current?.downloadFeedOffline ?? downloadFeedOffline;
      const outcome = await dlFn(feed.id);
      announceFeedSyncOutcome(outcome, feed.label);
      await loadFeedDetails(false);
    } finally {
      setPendingAction(null);
    }
  }, [feed, isCoreFeed, loadFeedDetails, pendingAction]);

  const handleToggleNotebookOffline = useCallback(async (nb: FeedNotebookEntry) => {
    if (!feed || isCoreFeed || notebookBusyChunkId !== null || pendingAction !== null) return;
    setNotebookBusyChunkId(nb.chunkId);
    try {
      if (nb.downloadedOffline) {
        const rmFn = depsRef.current?.removeNotebookOffline ?? removeNotebookOffline;
        await rmFn(feed.id, nb.chunkId);
        toast({
          title: 'Removed offline copy',
          description: `"${nb.label}" switched back to Online index mode.`,
        });
      } else {
        const dlNbFn = depsRef.current?.downloadNotebookOffline ?? downloadNotebookOffline;
        const outcome = await dlNbFn(feed.id, nb.chunkId);
        announceFeedSyncOutcome(outcome, nb.label);
      }
      await loadFeedDetails(false);
    } catch (err) {
      toast({
        title: nb.downloadedOffline ? 'Could not remove offline copy' : 'Offline download failed',
        description: err instanceof Error ? err.message : String(err),
        variant: 'destructive',
      });
    } finally {
      setNotebookBusyChunkId(null);
    }
  }, [feed, isCoreFeed, notebookBusyChunkId, pendingAction, loadFeedDetails]);

  const requestUnsubscribe = useCallback(() => {
    if (!feed || isCoreFeed || pendingAction !== null) return;
    setConfirmUnsubOpen(true);
  }, [feed, isCoreFeed, pendingAction]);

  const handleConfirmUnsubscribe = useCallback(async () => {
    if (!feed || isCoreFeed || pendingAction !== null) return;
    setPendingAction('unsubscribing');
    try {
      const unsubFn = depsRef.current?.unsubscribeFeedSource ?? unsubscribeFeedSource;
      const { deleted, preservedPinned } = await unsubFn(feed.id);
      setConfirmUnsubOpen(false);
      const pinnedCount = preservedPinned ?? 0;
      toast({
        title: `${feed.label} unsubscribed`,
        description:
          pinnedCount > 0
            ? `${deleted.toLocaleString()} cached ${deleted === 1 ? 'item' : 'items'} removed. ${pinnedCount.toLocaleString()} logged ${pinnedCount === 1 ? 'workout' : 'workouts'} kept pinned locally.`
            : `${deleted.toLocaleString()} cached ${deleted === 1 ? 'item' : 'items'} removed. Any logged workouts and your own notes remain intact.`,
      });
      await loadFeedDetails(false);
    } catch (err) {
      toast({
        title: `${feed.label} unsubscribe failed`,
        description: err instanceof Error ? err.message : String(err),
        variant: 'destructive',
      });
    } finally {
      setPendingAction(null);
    }
  }, [feed, isCoreFeed, loadFeedDetails, pendingAction]);

  const runSubscribeAction = useCallback(() => {
    void handleSubscribe();
  }, [handleSubscribe]);

  const runSubscribeRequestedNotebookAction = useCallback(() => {
    if (!requestedNotebook) return;
    void handleSubscribe([requestedNotebook.chunkId]);
  }, [handleSubscribe, requestedNotebook]);

  const runUnsubscribeAction = useCallback(() => {
    requestUnsubscribe();
  }, [requestUnsubscribe]);

  const runDownloadOfflineAction = useCallback(() => {
    void handleDownloadOffline();
  }, [handleDownloadOffline]);

  // L3: Slot 2 ("On this page") holds the notebooks anchor; Slot 3 ("Actions")
  // holds grouped Subscribe / Download offline, Settings to Sync, Copy link, and
  // separated red Danger Unsubscribe (zero duplication in StickyPageHeader).
  const { setL3Items, setL3Actions } = useNav();
  useEffect(() => {
    const links: NavItemL3[] = [];
    if (displayReadme) {
      links.push({ id: 'feed-readme', label: 'Overview', level: 3, action: { type: 'scroll', sectionId: 'feed-readme' } });
    }
    if (notebooks.length > 0) {
      links.push({ id: 'feed-notebooks', label: 'Notebooks', level: 3, action: { type: 'scroll', sectionId: 'feed-notebooks' } });
    }
    setL3Items(links);
    return () => setL3Items([]);
  }, [displayReadme, notebooks, setL3Items]);

  useEffect(() => {
    const actions: GroupedL3ActionItem[] = [];
    if ((feed && !isCoreFeed) || (externalUrl && externalProbed)) {
      if (!subscribed) {
        actions.push({
          id: 'helpful-feed-subscribe',
          label: pendingAction === 'subscribing' ? 'Subscribing…' : 'Subscribe',
          icon: CloudDownload,
          disabled: pendingAction !== null,
          group: 'primary',
          onRun: runSubscribeAction,
        });
      } else if (feed) {
        if (!isOfflineDownloaded && (hasOfflineChunks || !manifest)) {
          actions.push({
            id: 'helpful-feed-download-offline',
            label:
              pendingAction === 'downloading'
                ? 'Downloading…'
                : `Save all offline${chunkBytes > 0 ? ` (${formatFeedBytes(chunkBytes)})` : ''}`,
            icon: HardDriveDownload,
            disabled: pendingAction !== null,
            testId: TEST_IDS.L3_FEED_DOWNLOAD_OFFLINE,
            group: 'primary',
            onRun: runDownloadOfflineAction,
          });
        }
        actions.push({
          id: 'helpful-feed-unsubscribe',
          label: pendingAction === 'unsubscribing' ? 'Unsubscribing…' : 'Unsubscribe',
          disabled: pendingAction !== null,
          testId: TEST_IDS.L3_FEED_UNSUBSCRIBE,
          group: 'danger',
          onRun: runUnsubscribeAction,
        });
      }
    }
    actions.push(
      { id: 'helpful-settings-sync', label: 'Sync Settings', group: 'organize', onRun: handleSettingsSync },
      { id: 'helpful-copy-link', label: copied ? 'Copied' : 'Copy link', group: 'share', onRun: handleCopyLink },
    );
    setL3Actions?.(actions as L3ActionItem[]);
  }, [
    chunkBytes,
    copied,
    externalProbed,
    externalUrl,
    feed,
    handleCopyLink,
    handleSettingsSync,
    hasOfflineChunks,
    isCoreFeed,
    isOfflineDownloaded,
    manifest,
    pendingAction,
    runDownloadOfflineAction,
    runSubscribeAction,
    runUnsubscribeAction,
    setL3Actions,
    subscribed,
  ]);

  useEffect(() => {
    return () => setL3Actions?.([]);
  }, [setL3Actions]);

  // L2: Up to Feeds, notebooks supplied by this source, Settings to Sync.
  const l2 = useMemo<MenuSpec>(() => [
    ...(feed
      ? [{
          kind: 'section' as const,
          id: 'feed-notebooks',
          label: 'Notebooks',
          entries: notebooks.map((notebook) => ({
            kind: 'link' as const,
            id: notebook.id,
            label: notebook.label,
            to: isCoreFeed
              ? notebookPath(notebook.slug || notebook.id)
              : `${notebookPath(notebook.slug || notebook.id)}?feed=${encodeURIComponent(feed.id)}`,
          })),
        }]
      : []),
    ...(feedScope
      ? [{
          kind: 'wql' as const,
          id: 'feed-notes',
          label: 'Feed workouts',
          query: feedScope.notesWql,
          limit: 5,
        }]
      : []),
    {
      kind: 'section',
      id: 'feed-settings',
      label: 'Settings',
      entries: [{ kind: 'link' as const, id: 'feed-sync-settings', label: 'Sync Settings', to: ROUTE_PATTERNS.settingsSync }],
    },
  ], [notebooks, feedScope, isCoreFeed, feed]);

  if (feedSlug && !feed && isSettling) {
    return (
      <div role="status" className="flex flex-1 items-center justify-center p-20 text-sm text-muted-foreground">
        Loading feed…
      </div>
    );
  }

  if (feedSlug && !feed) {
    return (
      <FeedRecoveryState
        title={`Feed not found: ${feedSlug}`}
        message="This feed is not in your library yet. Browse available feeds or subscribe using its directory URL."
      />
    );
  }

  if (!feed && !rawSource) {
    return (
      <FeedRecoveryState
        title="Inspect or subscribe to a feed"
        message="Choose a feed from your catalog or paste a published feed URL to review its README and notebooks."
      />
    );
  }

  if (!feed && rawSource && !externalUrl) {
    return (
      <FeedRecoveryState
        title="Invalid feed URL"
        message="Enter an absolute http(s) feed directory URL to review its README and notebooks."
      />
    );
  }

  if (!feed && probingExternal && !externalProbed) {
    return (
      <div role="status" className="flex flex-1 items-center justify-center gap-2 p-20 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin text-primary" aria-hidden="true" />
        <span>Loading feed README and notebooks…</span>
      </div>
    );
  }

  if (!feed && externalProbeError && !externalProbed) {
    return (
      <FeedRecoveryState
        title="Could not load feed"
        message={externalProbeError}
        onRetry={() => setExternalProbeNonce((n) => n + 1)}
      />
    );
  }

  return (
    <div className="flex-1 overflow-y-auto">
      <NoteContextNav data={EMPTY_NOTE_CONTEXT} up={FEEDS_UP} sections={l2} />
      <StickyPageHeader
        parent={{ label: FEEDS_UP.title, to: FEEDS_UP.to }}
        title={feedLabel}
        actions={<PageActions mode="notebook-readonly" index={[]} />}
      />
      <div className="mx-auto max-w-2xl px-4 py-8 sm:px-6 flex flex-col gap-6">
        <header className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span
                data-testid="feed-detail-subscription-status"
                className={`text-xs font-semibold uppercase tracking-wider px-2.5 py-0.5 rounded shrink-0 ${
                  subscribed
                    ? 'bg-success/15 text-success'
                    : 'bg-muted text-muted-foreground'
                }`}
              >
                {subscribed ? 'Subscribed' : 'Not subscribed'}
              </span>
              {subscribed && !isCoreFeed && (
                <span
                  className={`inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-0.5 rounded shrink-0 ${
                    isOfflineDownloaded ? 'bg-success/15 text-success' : 'bg-muted text-foreground'
                  }`}
                >
                  {isOfflineDownloaded ? (
                    <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
                  ) : (
                    <Cloud className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                  )}
                  {isOfflineDownloaded ? 'Offline ready' : 'Online index'}
                </span>
              )}
              {isCoreFeed ? (
                <span className="text-xs font-semibold uppercase tracking-wider px-2.5 py-0.5 rounded bg-muted text-muted-foreground shrink-0">
                  Core
                </span>
              ) : null}
            </div>

            {!isCoreFeed && (
              <div className="flex flex-wrap items-center gap-2">
                {!subscribed ? (
                  <>
                    {requestedNotebook && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={pendingAction !== null}
                        aria-busy={pendingAction === 'subscribing'}
                        data-testid={TEST_IDS.FEED_DETAIL_SUBSCRIBE_NOTEBOOK_BUTTON}
                        onClick={runSubscribeRequestedNotebookAction}
                        className="min-h-11 lg:min-h-9 gap-1.5 text-xs"
                      >
                        <CloudDownload className="size-3.5" aria-hidden="true" />
                        <span>Subscribe to {requestedNotebook.label} only</span>
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      disabled={pendingAction !== null}
                      aria-busy={pendingAction === 'subscribing'}
                      data-testid={TEST_IDS.FEED_DETAIL_SUBSCRIBE_BUTTON}
                      onClick={runSubscribeAction}
                      className="min-h-11 lg:min-h-9 gap-1.5 text-xs"
                    >
                      <CloudDownload className="size-3.5" aria-hidden="true" />
                      <span>{pendingAction === 'subscribing' ? 'Subscribing…' : 'Subscribe'}</span>
                    </Button>
                  </>
                ) : (
                  feed &&
                  !isOfflineDownloaded &&
                  (hasOfflineChunks || !manifest) && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={pendingAction !== null}
                      aria-busy={pendingAction === 'downloading'}
                      onClick={runDownloadOfflineAction}
                      className="min-h-11 lg:min-h-9 gap-1.5 text-xs"
                    >
                      <HardDriveDownload className="size-3.5" aria-hidden="true" />
                      <span className="tabular-nums">
                        {pendingAction === 'downloading'
                          ? 'Saving offline…'
                          : `Save all offline${chunkBytes > 0 ? ` (${formatFeedBytes(chunkBytes)})` : ''}`}
                      </span>
                    </Button>
                  )
                )}
              </div>
            )}
          </div>
          {probeWarning && (
            <p role="status" className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-foreground">
              {probeWarning}
            </p>
          )}
          {!displayReadme && description ? (
            <p className="text-sm text-muted-foreground text-pretty max-w-prose">{description}</p>
          ) : null}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
            {feedVersion !== undefined && (
              <span className="font-mono tabular-nums text-foreground font-medium">
                v{feedVersion}
              </span>
            )}
            {totalFeedItems > 0 && (
              <span className="tabular-nums">
                {totalFeedItems.toLocaleString()} {totalFeedItems === 1 ? 'item' : 'items'} across {notebooks.length} {notebooks.length === 1 ? 'notebook' : 'notebooks'}
              </span>
            )}
            {manifest?.schema !== undefined && (
              <span className="font-mono tabular-nums">
                Schema v{manifest.schema}
              </span>
            )}
            {seedMeta?.importedAt ? (
              <span className="tabular-nums">
                Synced {new Date(seedMeta.importedAt).toLocaleDateString()}
              </span>
            ) : null}
            {resolvedFeedUrl ? (
              <a
                href={resolvedFeedUrl}
                target="_blank"
                rel="noreferrer"
                className="no-underline hover:underline inline-flex items-center gap-1 hover:text-foreground"
              >
                <ExternalLink className="size-3" aria-hidden="true" />
                Published directory
              </a>
            ) : null}
            {feedRepoUrl ? (
              <a
                href={feedRepoUrl}
                target="_blank"
                rel="noreferrer"
                className="no-underline hover:underline inline-flex items-center gap-1 hover:text-foreground"
              >
                <ExternalLink className="size-3" aria-hidden="true" />
                Repository
              </a>
            ) : null}
          </div>
        </header>

        {displayReadme && (
          <section
            id="feed-readme"
            data-testid={TEST_IDS.FEED_DETAIL_README}
            className="rounded-xl border border-border bg-card p-5"
          >
            <CanvasProse prose={displayReadme} />
          </section>
        )}

        <section id="feed-notebooks" className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-bold uppercase tracking-widest text-muted-foreground">
              Notebooks
            </h2>
            {probingNotebooks && (
              <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                Checking catalog…
              </span>
            )}
          </div>
          {notebooks.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {probingNotebooks ? 'Loading notebooks from published manifest…' : 'This feed publishes no notebooks.'}
            </p>
          ) : (
            <ul className="flex flex-col divide-y divide-border rounded-xl border border-border bg-card overflow-hidden">
              {notebooks.map((notebook) => {
                const href = feed
                  ? isCoreFeed
                    ? notebookPath(notebook.slug || notebook.id)
                    : `${notebookPath(notebook.slug || notebook.id)}?feed=${encodeURIComponent(feed.id)}`
                  : null;
                const isNbBusy = notebookBusyChunkId === notebook.chunkId;
                const canPreview = Boolean(notebook.indexPath && resolvedFeedUrl);
                const isExpanded = Boolean(expandedNotebooks[notebook.chunkId]);
                const isHighlighted =
                  requestedNotebookSlug !== null &&
                  (notebook.slug === requestedNotebookSlug || notebook.chunkId === requestedNotebookSlug);
                const previewState = notebookPreviews[notebook.chunkId];
                const previewRecords = previewState?.index?.records ?? [];
                const visibleRecords = previewState?.showAll
                  ? previewRecords
                  : previewRecords.slice(0, INITIAL_NOTEBOOK_PREVIEW_LIMIT);
                return (
                  <li
                    key={notebook.id}
                    className={`flex flex-col px-4 py-3 text-foreground ${isHighlighted ? 'bg-primary/5' : ''}`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      {href ? (
                        <Link
                          to={href}
                          aria-label={notebook.label}
                          className="no-underline flex min-w-0 flex-1 items-center gap-3 hover:opacity-80 transition-opacity"
                        >
                          <Layers className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                          <span className="flex min-w-0 flex-col">
                            <span className="flex items-center gap-2 min-w-0">
                              <span className="truncate text-sm font-semibold text-foreground">{notebook.label}</span>
                              {isHighlighted && (
                                <span className="text-xs font-medium px-2 py-0.5 rounded bg-primary/15 text-primary shrink-0">
                                  Highlighted
                                </span>
                              )}
                            </span>
                            {notebook.description ? (
                              <span className="line-clamp-2 text-xs text-muted-foreground text-pretty">
                                {notebook.description}
                              </span>
                            ) : null}
                          </span>
                        </Link>
                      ) : (
                        <button
                          type="button"
                          aria-label={notebook.label}
                          onClick={() => canPreview && toggleNotebookPreview(notebook)}
                          disabled={!canPreview}
                          className="flex min-w-0 flex-1 items-center gap-3 text-left hover:opacity-80 transition-opacity disabled:cursor-default"
                        >
                          <Layers className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                          <span className="flex min-w-0 flex-col">
                            <span className="flex items-center gap-2 min-w-0">
                              <span className="truncate text-sm font-semibold text-foreground">{notebook.label}</span>
                              {isHighlighted && (
                                <span className="text-xs font-medium px-2 py-0.5 rounded bg-primary/15 text-primary shrink-0">
                                  Highlighted
                                </span>
                              )}
                            </span>
                            {notebook.description ? (
                              <span className="line-clamp-2 text-xs text-muted-foreground text-pretty">
                                {notebook.description}
                              </span>
                            ) : null}
                          </span>
                        </button>
                      )}
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {notebook.version !== undefined && notebook.version > 0 && (
                          <span className="text-xs font-mono tabular-nums text-muted-foreground">
                            v{notebook.version}
                          </span>
                        )}
                        {(notebook.count > 0 || manifest) && (
                          <span className="text-xs tabular-nums text-muted-foreground">
                            {notebook.count.toLocaleString()} {notebook.count === 1 ? 'item' : 'items'}
                          </span>
                        )}
                        {notebook.overrideCount > 0 && (
                          <span className="text-xs font-medium tabular-nums px-2 py-0.5 rounded bg-muted text-foreground">
                            {notebook.overrideCount} custom {notebook.overrideCount === 1 ? 'rule' : 'rules'}
                          </span>
                        )}
                        {notebook.downloadedOffline || isCoreFeed ? (
                          <span
                            data-testid={TEST_IDS.FEED_NOTEBOOK_AVAILABILITY_BADGE}
                            className="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded bg-success/15 text-success"
                          >
                            <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
                            Offline Ready
                          </span>
                        ) : notebook.subscribed ? (
                          <span
                            data-testid={TEST_IDS.FEED_NOTEBOOK_AVAILABILITY_BADGE}
                            className="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded bg-muted text-foreground"
                          >
                            <Cloud className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                            WQL Ready · Lazy Body
                          </span>
                        ) : (
                          <span
                            data-testid={TEST_IDS.FEED_NOTEBOOK_AVAILABILITY_BADGE}
                            className="text-xs font-medium px-2 py-0.5 rounded bg-muted text-muted-foreground"
                          >
                            Preview
                          </span>
                        )}
                        {canPreview && (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            aria-expanded={isExpanded}
                            data-testid={`feed-notebook-preview-${notebook.slug}`}
                            onClick={() => toggleNotebookPreview(notebook)}
                            className="min-h-11 lg:min-h-8 h-11 lg:h-8 px-2.5 text-xs gap-1"
                          >
                            {isExpanded ? (
                              <ChevronUp className="size-3.5" aria-hidden="true" />
                            ) : (
                              <ChevronDown className="size-3.5" aria-hidden="true" />
                            )}
                            <span>{isExpanded ? 'Hide notes' : 'Preview notes'}</span>
                          </Button>
                        )}
                        {feed && !isCoreFeed && subscribed && notebook.subscribed && (hasOfflineChunks || !manifest) && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={isNbBusy || pendingAction !== null}
                            onClick={() => void handleToggleNotebookOffline(notebook)}
                            data-testid={`${TEST_IDS.FEED_NOTEBOOK_OFFLINE_TOGGLE_PREFIX}${notebook.chunkId}`}
                            className="min-h-11 lg:min-h-8 h-11 lg:h-8 px-2.5 text-xs"
                          >
                            {isNbBusy ? (
                              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                            ) : notebook.downloadedOffline ? (
                              'Remove offline copy'
                            ) : notebook.chunkBytes && notebook.chunkBytes > 0 ? (
                              `Save offline (${formatFeedBytes(notebook.chunkBytes)})`
                            ) : (
                              'Save offline'
                            )}
                          </Button>
                        )}
                      </div>
                    </div>

                    {isExpanded && (
                      <div
                        data-testid={`feed-notebook-preview-panel-${notebook.slug}`}
                        className="mt-3 border-t border-border/60 pt-3 pl-7 space-y-2"
                      >
                        {previewState?.loading ? (
                          <div className="flex items-center gap-2 text-xs text-muted-foreground">
                            <Loader2 className="size-3.5 animate-spin text-primary" aria-hidden="true" />
                            <span>Loading notebook notes…</span>
                          </div>
                        ) : previewState?.error ? (
                          <div className="flex items-center justify-between gap-2 text-xs text-destructive">
                            <span className="inline-flex items-center gap-1.5">
                              <AlertCircle className="size-3.5 shrink-0" aria-hidden="true" />
                              <span>{previewState.error}</span>
                            </span>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              onClick={() => void loadNotebookPreview(notebook)}
                              className="h-7 px-2 text-xs"
                            >
                              Retry
                            </Button>
                          </div>
                        ) : previewRecords.length === 0 ? (
                          <p className="text-xs text-muted-foreground">No notes indexed in this notebook yet.</p>
                        ) : (
                          <>
                            <ul className="divide-y divide-border/50">
                              {visibleRecords.map((rec) => {
                                const isoDate = formatPreviewIsoDate(rec.date);
                                const efforts = (rec.efforts ?? []).slice(0, 3);
                                return (
                                  <li
                                    key={rec.uuid}
                                    className="flex flex-wrap items-center justify-between gap-2 py-1.5 text-xs"
                                  >
                                    <span className="inline-flex items-center gap-2 min-w-0 font-medium text-foreground">
                                      <FileText className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                                      <span className="truncate">{previewRecordTitle(rec)}</span>
                                    </span>
                                    <span className="flex flex-wrap items-center gap-1.5 shrink-0 text-muted-foreground">
                                      {efforts.map((eff) => (
                                        <span
                                          key={eff}
                                          className="px-1.5 py-0.5 rounded bg-muted text-foreground font-mono text-[11px]"
                                        >
                                          {eff}
                                        </span>
                                      ))}
                                      {isoDate && <span className="font-mono tabular-nums">{isoDate}</span>}
                                    </span>
                                  </li>
                                );
                              })}
                            </ul>
                            {previewRecords.length > INITIAL_NOTEBOOK_PREVIEW_LIMIT && !previewState?.showAll && (
                              <button
                                type="button"
                                onClick={() =>
                                  setNotebookPreviews((prev) => ({
                                    ...prev,
                                    [notebook.chunkId]: { ...prev[notebook.chunkId]!, showAll: true },
                                  }))
                                }
                                className="text-xs font-medium text-primary hover:underline cursor-pointer"
                              >
                                Show all {previewRecords.length.toLocaleString()} notes
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      {feed && (
        <EditorDialog
          open={confirmUnsubOpen}
          onClose={() => {
            if (pendingAction !== 'unsubscribing') setConfirmUnsubOpen(false);
          }}
          title={`Unsubscribe from ${feed.label}?`}
          description="Remove this feed's cached and indexed workouts from your library."
          footer={
            <div className="flex w-full items-center justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={pendingAction === 'unsubscribing'}
                onClick={() => setConfirmUnsubOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={pendingAction === 'unsubscribing'}
                onClick={() => void handleConfirmUnsubscribe()}
              >
                {pendingAction === 'unsubscribing' ? 'Unsubscribing…' : 'Unsubscribe'}
              </Button>
            </div>
          }
        >
          <div className="space-y-3 text-sm text-foreground">
            <p className="text-pretty">
              Imported content and cached indexes for &ldquo;{feed.label}&rdquo; will be removed from your library, and automatic updates will stop. The feed stays listed so you can subscribe again anytime.
            </p>
            <div className="rounded-lg border border-border bg-muted/40 p-3 text-xs text-foreground text-pretty">
              Workouts you have logged sessions against remain safely pinned locally and will not be deleted. Your own notes and workout history are never touched.
            </div>
          </div>
        </EditorDialog>
      )}
    </div>
  );
}
