/**
 * FeedCard — one FEED in the home Library & Community Feeds section.
 *
 * The feed is the unit a reader subscribes to, so the card is the feed:
 * compact monogram emblem (or cover thumbnail), repository label and
 * description, a structured list of published notebooks with per-notebook
 * subscription toggles, and an aligned footer action bar.
 */
import { Link } from 'react-router-dom';
import { ArrowRight, CloudDownload, Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { feedPath } from '../../lib/routes';
import { formatNotebookDate as formatDate, monogramLetter } from './notebookGalleryModel';
import type { FeedSummary } from './notebookGalleryModel';

/** Notebooks listed on a card before the rest collapse into a count. */
const MAX_NOTEBOOK_CHIPS = 4;

export interface FeedCardProps {
  feed: FeedSummary;
  /** Root test id — callers pass a stable per-feed id. */
  testId?: string;
  /** Extra classes on the root article (e.g. fixed width inside a marquee row). */
  className?: string;
  /** Subscribe action for feeds whose content is not yet subscribed; omit → no button. */
  onImport?: (feedId: string) => void;
  /** True while this feed's subscribe/import is running (spinner). */
  importing?: boolean;
  /** True while another feed's subscribe/import is running (disable, no spinner). */
  busy?: boolean;
  /** Inline status line from the owning section (progress / error text). */
  status?: { text: string; tone: 'muted' | 'error' };
  /** Toggle an individual notebook subscription. Receives the feed's full
   *  notebook chunk-id list so fold decisions cover every published sibling. */
  onToggleNotebookSubscription?: (feedId: string, chunkId: string, subscribed: boolean, allIds?: readonly string[]) => void;
}

export function FeedCard({ feed, testId = 'feed-card', className, onImport, importing, busy, status, onToggleNotebookSubscription }: FeedCardProps) {
  const updated = formatDate(feed.latestDate);
  const shown = feed.notebooks.slice(0, MAX_NOTEBOOK_CHIPS);
  const overflow = feed.notebooks.length - shown.length;
  const previewHref = feed.feedId ? feedPath(feed.feedId) : feed.href;
  const open = feed.installed && feed.feedId ? feed.href : previewHref;
  const coverImage = feed.notebooks.find((notebook) => notebook.image)?.image;

  return (
    <article
      data-testid={testId}
      data-installed={feed.installed}
      className={cn(
        'group relative flex h-full flex-col overflow-hidden rounded-2xl border border-border bg-card',
        'transition-colors hover:border-primary/55 focus-within:border-primary/55',
        className,
      )}
    >
      <div className="flex flex-1 flex-col gap-3 p-4">
        <div className="flex items-start gap-3">
          <Link
            to={open}
            data-testid={`${testId}-open`}
            aria-label={`Open ${feed.label}`}
            className="no-underline flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border bg-muted/55 font-mono text-base font-bold text-foreground transition-colors group-hover:border-primary/40 group-hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            {coverImage ? (
              <img src={coverImage} alt="" loading="lazy" className="size-full object-cover" />
            ) : (
              <span aria-hidden="true">{monogramLetter(feed.label)}</span>
            )}
          </Link>

          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <h3 className="truncate text-base font-semibold tracking-tight text-foreground">
                <Link to={open} className="no-underline text-foreground transition-colors hover:text-primary">
                  {feed.label}
                </Link>
              </h3>
              <span
                className={cn(
                  'shrink-0 rounded-full border px-2 py-0.5 font-mono text-xs tabular-nums',
                  feed.installed || feed.subscribed
                    ? 'border-metric-effort/40 bg-metric-effort/12 text-metric-effort'
                    : 'border-border bg-muted/40 text-muted-foreground',
                )}
              >
                {feed.installed ? 'Synced' : feed.subscribed ? 'Indexed' : `${feed.notebooks.length} nb`}
              </span>
            </div>
            {feed.description && (
              <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground text-pretty">
                {feed.description}
              </p>
            )}
          </div>
        </div>

        {feed.notebooks.length > 0 && (
          <div
            className="flex flex-col divide-y divide-border/55 overflow-hidden rounded-lg border border-border/70 bg-background/55"
            data-testid={`${testId}-notebooks`}
          >
            {shown.map((notebook) => {
              const notebookHref = notebook.installed
                ? notebook.href
                : `${notebook.href}${feed.feedId ? `?feed=${encodeURIComponent(feed.feedId)}` : ''}`;
              const hasToggle = Boolean(onToggleNotebookSubscription && feed.feedId && notebook.chunkId);
              return (
                <span
                  key={notebook.packageId}
                  data-testid={`${testId}-notebook-${notebook.packageId}`}
                  className={cn(
                    'flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs',
                    notebook.subscribed ? 'font-medium text-metric-effort' : 'text-foreground',
                  )}
                >
                  <Link
                    to={notebookHref}
                    className="min-w-0 truncate no-underline text-current transition-colors hover:text-primary"
                  >
                    {notebook.label}
                  </Link>
                  {hasToggle && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        onToggleNotebookSubscription!(feed.feedId!, notebook.chunkId!, !notebook.subscribed, feed.notebooks.map((nb) => nb.chunkId));
                      }}
                      title={notebook.subscribed ? `Unsubscribe ${notebook.label}` : `Subscribe ${notebook.label}`}
                      aria-label={notebook.subscribed ? `Unsubscribe ${notebook.label}` : `Subscribe ${notebook.label}`}
                      data-testid={`${testId}-notebook-toggle-${notebook.packageId}`}
                      className={cn(
                        'inline-flex size-7 shrink-0 items-center justify-center rounded-md border font-mono text-xs font-semibold transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                        notebook.subscribed
                          ? 'border-metric-effort/40 bg-metric-effort/12 text-metric-effort hover:bg-metric-effort/20'
                          : 'border-border bg-card text-muted-foreground hover:border-primary/40 hover:text-primary',
                      )}
                    >
                      {notebook.subscribed ? '✓' : '+'}
                    </button>
                  )}
                </span>
              );
            })}
            {overflow > 0 && (
              <span className="flex items-center justify-between gap-2 px-2.5 py-1.5 font-mono text-xs text-muted-foreground">
                +{overflow} more {overflow === 1 ? 'notebook' : 'notebooks'}
              </span>
            )}
          </div>
        )}

        {status && (
          <p
            role={status.tone === 'error' ? 'alert' : 'status'}
            data-testid={`${testId}-status`}
            className={cn(
              'mt-auto text-xs',
              status.tone === 'error' ? 'font-medium text-destructive' : 'text-muted-foreground',
            )}
          >
            {status.text}
          </p>
        )}
      </div>

      <div className="flex items-center justify-between gap-3 border-t border-border/75 bg-muted/32 px-4 py-2.5">
        <div className="min-w-0 truncate font-mono text-xs text-muted-foreground tabular-nums">
          {feed.notebooks.length} {feed.notebooks.length === 1 ? 'notebook' : 'notebooks'}
          {feed.installed && feed.itemCount > 0 ? ` · ${feed.itemCount} items` : ''}
          {feed.installed && updated ? ` · ${updated}` : ''}
        </div>

        {feed.installed || (feed.notebooks.length > 0 && feed.notebooks.every((nb) => nb.subscribed)) || !onImport || !feed.feedId ? (
          <Link
            to={open}
            data-testid={`${testId}-cta`}
            aria-label={`Open ${feed.label}`}
            className="no-underline inline-flex min-h-11 lg:min-h-8 shrink-0 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-semibold text-foreground transition-colors hover:border-primary/50 hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <span>Open</span>
            <ArrowRight className="size-3.5" aria-hidden="true" />
          </Link>
        ) : (
          <button
            type="button"
            data-testid={`${testId}-import`}
            disabled={importing || busy}
            onClick={() => onImport(feed.feedId!)}
            className="inline-flex min-h-11 lg:min-h-8 shrink-0 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-wait disabled:opacity-55 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            {importing ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <CloudDownload className="size-3.5" aria-hidden="true" />}
            <span>{importing ? 'Importing' : feed.subscribed ? 'Sync' : 'Subscribe'}</span>
          </button>
        )}
      </div>
    </article>
  );
}
