import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Loader2, X } from 'lucide-react';
import { WqlEmptyState } from '@bitcobblers/wod-wiki-ui';
import { toast } from '@/hooks/use-toast';
import { ROUTE_PATTERNS } from '@/lib/routes';
import { TEST_IDS } from '@/lib/testIds';
import {
  getSampleCorpusCount,
  hasSampleData,
  loadSampleData,
  purgeSampleData,
  type LoadSampleDataResult,
} from '@/services/analytics/sample';
import type { QueryResult } from '@bitcobblers/wod-wiki-engine';

interface SampleDataPromptDeps {
  hasSampleData?: typeof hasSampleData;
  loadSampleData?: () => Promise<Pick<LoadSampleDataResult, 'facts'> & Partial<LoadSampleDataResult>>;
  purgeSampleData?: typeof purgeSampleData;
  toast?: typeof toast;
}

interface SampleDataPromptProps {
  result?: QueryResult;
  onChanged?: () => void | Promise<void>;
  /** 'inline' keeps the prompt inside a chart-sized area; 'card' renders a full-width empty-state card; 'banner' renders only the sample-data banner (or nothing if no sample data). */
  layout?: 'inline' | 'card' | 'banner';
  refreshKey?: number | string;
  /** Suppress the loaded banner inside an empty result pane when a top-level banner is already mounted. */
  hideBannerWhenLoaded?: boolean;
  /** Notifies parent surface when a sample load or purge starts/settles. */
  onPendingChange?: (action: 'load' | 'purge' | null) => void;
  deps?: SampleDataPromptDeps;
}

export function SampleDataPrompt({
  result,
  onChanged,
  layout = 'inline',
  refreshKey,
  hideBannerWhenLoaded = false,
  onPendingChange,
  deps,
}: SampleDataPromptProps) {
  const checkSampleData = deps?.hasSampleData ?? hasSampleData;
  const runLoadSampleData = deps?.loadSampleData ?? loadSampleData;
  const runPurgeSampleData = deps?.purgeSampleData ?? purgeSampleData;
  const notifyToast = deps?.toast ?? toast;
  const sampleCount = getSampleCorpusCount();
  const [loaded, setLoaded] = useState<boolean | undefined>(undefined);
  const [dismissed, setDismissed] = useState(false);
  const [pendingAction, setPendingAction] = useState<'load' | 'purge' | null>(null);
  const pending = pendingAction !== null;

  const refresh = useCallback(async () => {
    setLoaded(await checkSampleData());
    setDismissed(false);
  }, [checkSampleData]);

  useEffect(() => {
    void refresh();
  }, [refresh, refreshKey]);

  const handleLoad = async () => {
    if (pendingAction !== null) return;
    setPendingAction('load');
    onPendingChange?.('load');
    try {
      const res = await runLoadSampleData();
      await onChanged?.();
      await refresh();
      const notesCreated = res.notesCreated ?? 0;
      const sessionsCreated = res.sessionsCreated ?? 0;
      if (notesCreated > 0 || sessionsCreated > 0) {
        notifyToast({
          title: 'Sample data loaded',
          description: `Added ${notesCreated} sample ${notesCreated === 1 ? 'note' : 'notes'} and ${sessionsCreated} ${sessionsCreated === 1 ? 'session' : 'sessions'} (${res.facts} facts). Use Purge sample data to remove.`,
        });
      } else {
        notifyToast({
          title: 'Sample data loaded',
          description: `Sample dataset ready (${res.facts} facts). Use Purge sample data to remove.`,
        });
      }
    } finally {
      setPendingAction(null);
      onPendingChange?.(null);
    }
  };

  const handlePurge = async () => {
    if (pendingAction !== null) return;
    setPendingAction('purge');
    onPendingChange?.('purge');
    try {
      await runPurgeSampleData();
      await onChanged?.();
      await refresh();
      notifyToast({
        title: 'Sample data purged',
        description: 'Removed sample notes and sessions from your local vault.',
      });
    } finally {
      setPendingAction(null);
      onPendingChange?.(null);
    }
  };

  const banner = (
    <div className="flex items-center justify-center gap-3 rounded-md border border-border bg-muted/50 px-3 py-2 text-xs text-foreground">
      <span>Sample data loaded</span>
      <button
        type="button"
        onClick={() => { void handlePurge(); }}
        disabled={pending}
        aria-busy={pendingAction === 'purge'}
        className="inline-flex min-h-8 max-lg:min-h-11 items-center rounded-md px-2 font-medium text-destructive hover:text-destructive/80 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
      >
        {pendingAction === 'purge' ? 'Purging sample data…' : 'Purge sample data'}
      </button>
      {pendingAction === 'purge' && (
        <span role="status" aria-live="polite" className="sr-only">
          Purging sample data…
        </span>
      )}
      <button
        type="button"
        onClick={() => setDismissed(true)}
        disabled={pending}
        className="inline-flex min-h-8 min-w-8 max-lg:min-h-11 max-lg:min-w-11 items-center justify-center rounded-md text-muted-foreground hover:text-foreground transition-colors disabled:opacity-50"
        aria-label="Dismiss"
      >
        <X size={14} />
      </button>
    </div>
  );

  if (layout === 'banner') {
    return (loaded && pendingAction !== 'load' && !dismissed) || pendingAction === 'purge' ? banner : null;
  }

  const loadPrompt = (
    <div className="text-center">
      <p className="text-xs text-muted-foreground mb-1">
        Facts appear when you log or run workouts.
      </p>
      <p className="text-xs text-muted-foreground/90 dark:text-foreground mb-2">
        Loading sample data adds {sampleCount} sample notes and {sampleCount} sessions to your local vault (removable anytime via Purge sample data).
      </p>
      <div className="flex items-center justify-center gap-3">
        <button
          type="button"
          onClick={() => { void handleLoad(); }}
          disabled={pending}
          aria-busy={pendingAction === 'load'}
          data-testid={TEST_IDS.SAMPLE_DATA_LOAD_BUTTON}
          className="inline-flex min-h-9 max-lg:min-h-11 items-center gap-1.5 text-xs font-medium rounded-md bg-primary text-primary-foreground px-3 py-1.5 hover:opacity-90 transition-opacity disabled:opacity-60 disabled:cursor-not-allowed"
        >
          {pendingAction === 'load' && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
          <span>{pendingAction === 'load' ? 'Loading sample data…' : 'Load sample data'}</span>
        </button>
        <Link
          to={ROUTE_PATTERNS.journal}
          className="text-xs text-primary underline-offset-2 hover:underline"
        >
          Log your first workout
        </Link>
      </div>
      {pendingAction === 'load' && (
        <p role="status" aria-live="polite" className="mt-2 text-xs text-muted-foreground">
          Loading sample data…
        </p>
      )}
    </div>
  );

  const loadedFallback = hideBannerWhenLoaded ? (
    <p className="text-xs text-muted-foreground text-center">
      Sample data is loaded, but no facts matched this query.
    </p>
  ) : dismissed ? null : (
    banner
  );

  const inner = pendingAction === 'load' ? loadPrompt : loaded ? loadedFallback : loadPrompt;

  if (layout === 'card') {
    return (
      <div className="bg-card border border-border rounded-lg p-6 flex flex-col items-center justify-center text-sm text-muted-foreground">
        {result !== undefined && <WqlEmptyState result={result} />}
        {loaded !== undefined && inner && <div className="mt-3">{inner}</div>}
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col items-center justify-center">
      {result !== undefined && <WqlEmptyState result={result} />}
      {loaded !== undefined && inner && <div className="mt-3">{inner}</div>}
    </div>
  );
}
