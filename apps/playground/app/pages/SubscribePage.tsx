import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type SyntheticEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { CloudDownload, Loader2, Rss } from 'lucide-react';
import { Button, Input } from '@bitcobblers/wod-wiki-ui/primitives';
import { setSurfaceBusy } from '@/agent/surfaceBridges';
import { TEST_IDS } from '@/lib/testIds';
import { useKeyedAsyncAction } from '@/hooks/useAsyncAction';
import { toast } from '@/hooks/use-toast';
import {
  feedSourceById,
  listFeedSources,
  normalizeFeedUrl,
  type FeedSource,
} from '@/services/feed/feedSources';
import {
  isFeedSubscribed,
  subscribeFeedSubscriptions,
} from '@/services/feed/feedSubscriptions';
import { subscribeFeed } from '@/services/feed/feedSync';
import { FeedInspectCard, FeedIntakeBanner } from '../views/notebook-gallery/FeedIntakeBanner';
import { feedPath, ROUTE_PATTERNS } from '../lib/routes';

function resolveRegisteredFeed(rawTarget: string | null): FeedSource | null {
  if (!rawTarget) return null;
  const trimmed = rawTarget.trim();
  if (!trimmed) return null;
  const byId = feedSourceById(trimmed);
  if (byId && byId.id !== 'core') return byId;

  const normalized = normalizeFeedUrl(trimmed);
  if (!normalized) return null;
  return (
    listFeedSources().find((src) => normalizeFeedUrl(src.url) === normalized) ?? null
  );
}

function isProbableTarget(raw: string | null): boolean {
  if (!raw) return false;
  return Boolean(resolveRegisteredFeed(raw) || normalizeFeedUrl(raw));
}

function probedLabel(probingParam: string | null, registeredLabel?: string): string {
  if (!probingParam) return '';
  return `Ready to inspect ${registeredLabel ?? probingParam}.`;
}

export function SubscribePage() {
  const location = useLocation();
  const navigate = useNavigate();

  const params = useMemo(() => new URLSearchParams(location.search), [location.search]);
  const initialTarget = params.get('source') ?? params.get('url') ?? params.get('feed');
  const initialNotebook = params.get('notebook')?.trim().replace(/^notebook\./, '') || null;
  const initialWillProbe = isProbableTarget(initialTarget);
  const [urlInput, setUrlInput] = useState(() => initialTarget ?? '');
  const [probingParam, setProbingParam] = useState<string | null>(() => initialTarget);
  const [probing, setProbing] = useState<boolean>(() => initialWillProbe);
  const [probingFeedId, setProbingFeedId] = useState<string | null>(null);
  const [cardBusy, setCardBusy] = useState(false);
  const [probeRequestId, setProbeRequestId] = useState<number>(() => (initialWillProbe ? 1 : 0));
  const probeRequestIdRef = useRef<number>(initialWillProbe ? 1 : 0);
  const activeProbeIdRef = useRef<number | null>(initialWillProbe ? 1 : null);
  const prevInitialTargetRef = useRef<string | null>(initialTarget);
  const quickSubscribeAction = useKeyedAsyncAction<string>({ exclusive: true });
  const isPageBusy = quickSubscribeAction.anyPending || probing || cardBusy;

  const startProbe = useCallback((willProbe: boolean) => {
    if (!willProbe) {
      activeProbeIdRef.current = null;
      setProbing(false);
      setProbingFeedId(null);
      return;
    }
    const nextId = probeRequestIdRef.current + 1;
    probeRequestIdRef.current = nextId;
    activeProbeIdRef.current = nextId;
    setProbeRequestId(nextId);
    setProbing(true);
  }, []);

  useEffect(() => {
    if (prevInitialTargetRef.current === initialTarget) return;
    prevInitialTargetRef.current = initialTarget;
    setUrlInput(initialTarget ?? '');
    setProbingParam(initialTarget);
    setProbingFeedId(null);
    startProbe(isProbableTarget(initialTarget));
  }, [initialTarget, startProbe]);

  useEffect(() => setSurfaceBusy(isPageBusy), [isPageBusy]);

  const handleProbeSettled = useCallback((requestId: number) => {
    if (activeProbeIdRef.current !== requestId) return;
    activeProbeIdRef.current = null;
    setProbing(false);
    setProbingFeedId(null);
  }, []);

  const registeredMatch = useMemo(
    () => resolveRegisteredFeed(probingParam),
    [probingParam],
  );

  const subscriptionSnapshot = useSyncExternalStore(
    subscribeFeedSubscriptions,
    () =>
      listFeedSources()
        .map((f) => `${f.id}:${isFeedSubscribed(f.id) ? '1' : '0'}`)
        .join(','),
  );

  const catalogFeeds = useMemo(() => {
    void subscriptionSnapshot;
    return listFeedSources().filter((src) => !isFeedSubscribed(src.id));
  }, [subscriptionSnapshot]);

  const handleQuickSubscribe = useCallback(
    async (feed: FeedSource) => {
      if (activeProbeIdRef.current !== null || cardBusy || quickSubscribeAction.isInFlight()) return;
      await quickSubscribeAction.run(feed.id, async () => {
        const outcome = await subscribeFeed(feed.id, { offlinePolicy: 'index-only' });
        if (outcome === 'error') {
          toast({
            title: `${feed.label} sync failed`,
            description: 'Check your connection and try again.',
            variant: 'destructive',
          });
          return;
        }
        void navigate(`${ROUTE_PATTERNS.notebooks}?q=:notebook{feed:${feed.id}}`);
      });
    },
    [cardBusy, navigate, quickSubscribeAction],
  );

  const handleUrlSubmit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (activeProbeIdRef.current !== null || isPageBusy || quickSubscribeAction.isInFlight()) return;
    const next = urlInput.trim();
    if (!next) return;
    const willProbe = isProbableTarget(next);
    setProbingFeedId(null);
    setProbingParam(next);
    startProbe(willProbe);
  };

  return (
    <div className="min-h-svh flex flex-col bg-background text-foreground overflow-x-hidden">
      <nav
        aria-label="Subscribe navigation"
        className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3 sm:px-6"
      >
        <Link
          to={ROUTE_PATTERNS.home}
          className="flex items-center gap-2 text-sm font-semibold text-foreground no-underline hover:text-primary transition-colors"
        >
          <Rss className="size-4 text-primary" aria-hidden="true" />
          <span>WOD Wiki</span>
        </Link>
        <div className="flex flex-wrap items-center gap-4 text-xs">
          <Link
            to={ROUTE_PATTERNS.feeds}
            className="no-underline hover:underline text-muted-foreground hover:text-foreground transition-colors"
          >
            Browse Feeds
          </Link>
          <Link
            to={ROUTE_PATTERNS.notebooks}
            className="no-underline hover:underline text-muted-foreground hover:text-foreground transition-colors"
          >
            Notebooks
          </Link>
          <Link
            to={ROUTE_PATTERNS.settingsSync}
            className="no-underline hover:underline text-muted-foreground hover:text-foreground transition-colors"
          >
            Sync Settings
          </Link>
        </div>
      </nav>

      <main
        data-agent-status={isPageBusy ? 'loading' : 'ready'}
        aria-busy={isPageBusy}
        data-testid={TEST_IDS.FEED_SUBSCRIPTION_INTAKE}
        className="w-full max-w-2xl min-w-0 mx-auto flex-1 px-4 py-8 sm:px-6 space-y-6"
      >
        <div role="status" aria-live="polite" className="sr-only">
          {quickSubscribeAction.anyPending
            ? 'Subscribing to feed…'
            : probing
              ? 'Inspecting feed manifest…'
              : probedLabel(probingParam, registeredMatch?.label)}
        </div>
        <div className="space-y-1.5">
          <h1 className="text-xl font-bold tracking-tight">Subscribe to a Feed</h1>
          <p className="text-sm text-muted-foreground text-pretty max-w-prose">
            Inspect any workout catalog URL before subscribing. Choose which notebooks to include and keep workouts lightweight until you open them.
          </p>
        </div>

        {probingParam && registeredMatch ? (
          <FeedInspectCard
            registeredFeed={registeredMatch}
            initialNotebookSlug={initialNotebook}
            testId={TEST_IDS.REGISTERED_FEED_INTAKE_CARD}
            subscribeButtonTestId={TEST_IDS.REGISTERED_FEED_SUBSCRIBE_BTN}
            previewHref={feedPath(registeredMatch.id)}
            cancelLabel="Decline"
            onCancel={() => navigate(ROUTE_PATTERNS.feeds)}
            onSubscribed={(feedId) =>
              navigate(`${ROUTE_PATTERNS.notebooks}?q=:notebook{feed:${feedId}}`)
            }
            onProbeSettled={handleProbeSettled}
            onBusyChange={setCardBusy}
            probeRequestId={probeRequestId}
          />
        ) : probingParam ? (
          <FeedIntakeBanner
            feedParam={probingParam}
            initialNotebookSlug={initialNotebook}
            showUrlInputWhenInvalid={false}
            onDismiss={() => navigate(ROUTE_PATTERNS.feeds)}
            onSubscribed={(feedId) =>
              navigate(`${ROUTE_PATTERNS.notebooks}?q=:notebook{feed:${feedId}}`)
            }
            onProbeSettled={handleProbeSettled}
            onBusyChange={setCardBusy}
            probeRequestId={probeRequestId}
          />
        ) : null}

        <section className="rounded-xl border border-border bg-card p-4 sm:p-5 space-y-3">
          <h2 className="text-sm font-semibold text-foreground">Inspect a Feed URL</h2>
          <form onSubmit={handleUrlSubmit} className="flex flex-col sm:flex-row gap-2">
            <Input
              type="url"
              value={urlInput}
              onValueChange={setUrlInput}
              placeholder="https://example.com/seed/"
              aria-label="Feed directory URL"
              disabled={isPageBusy}
              className="w-full sm:w-auto sm:flex-1 min-w-0 min-h-11 lg:min-h-10 h-11 lg:h-10 text-base lg:text-sm"
            />
            <Button
              type="submit"
              className="min-h-11 lg:min-h-10 h-11 lg:h-10 shrink-0 gap-2"
              disabled={!urlInput.trim() || isPageBusy}
              aria-busy={probing}
              data-testid={TEST_IDS.SUBSCRIBE_INSPECT_BUTTON}
            >
              {probing ? (
                <>
                  <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                  <span>Inspecting…</span>
                </>
              ) : (
                <span>Inspect Feed</span>
              )}
            </Button>
          </form>
        </section>

        {!probingParam && catalogFeeds.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-sm font-semibold text-foreground">Available Community Feeds</h2>
            <div className="divide-y divide-border rounded-xl border border-border bg-card">
              {catalogFeeds.map((feed) => (
                <div
                  key={feed.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center gap-2">
                      <Link
                        to={feedPath(feed.id)}
                        className="no-underline hover:underline text-sm font-semibold text-foreground"
                      >
                        {feed.label}
                      </Link>
                    </div>
                    {feed.description && (
                      <p className="text-xs text-muted-foreground text-pretty max-w-prose">
                        {feed.description}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-2 shrink-0">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={isPageBusy}
                      aria-busy={probing && probingFeedId === feed.id}
                      className="min-h-11 lg:min-h-9 text-xs"
                      onClick={() => {
                        if (activeProbeIdRef.current !== null || isPageBusy || quickSubscribeAction.isInFlight()) return;
                        setUrlInput(feed.url);
                        setProbingFeedId(feed.id);
                        setProbingParam(feed.id);
                        startProbe(true);
                      }}
                    >
                      {probing && probingFeedId === feed.id ? (
                        <>
                          <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                          <span>Inspecting…</span>
                        </>
                      ) : (
                        <span>Inspect &amp; Save offline</span>
                      )}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      data-testid={`subscribe-catalog-${feed.id}`}
                      disabled={isPageBusy}
                      aria-busy={quickSubscribeAction.isPending(feed.id)}
                      className="min-h-11 lg:min-h-9 text-xs"
                      onClick={() => void handleQuickSubscribe(feed)}
                    >
                      {quickSubscribeAction.isPending(feed.id) ? (
                        <>
                          <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                          <span>Subscribing…</span>
                        </>
                      ) : (
                        <>
                          <CloudDownload className="size-3.5" aria-hidden="true" />
                          <span>Subscribe (Online index)</span>
                        </>
                      )}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
