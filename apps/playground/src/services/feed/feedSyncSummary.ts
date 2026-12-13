/**
 * feedSyncSummary — pure, headless multi-source sync aggregation, toast copy,
 * and subscription selection shared by feedSync, SyncSection, and
 * QueriableStreamView.
 */
import type { FeedId } from '@bitcobblers/wod-wiki-core';
import type { FeedSource } from './feedSources';
import type { FeedSyncOutcome } from './feedSyncCore';

export interface FeedSourceSyncEntry {
  id: FeedId;
  label: string;
  outcome: FeedSyncOutcome;
  error?: string | null;
  tier?: FeedSource['tier'];
}

export type FeedSyncRunStatus =
  | 'all-imported'
  | 'up-to-date'
  | 'partial'
  | 'all-failed'
  | 'busy'
  | 'disabled';

export interface FeedSyncRunSummary {
  status: FeedSyncRunStatus;
  legacyOutcome: FeedSyncOutcome;
  total: number;
  imported: number;
  current: number;
  failed: number;
  busy: number;
  succeeded: number;
  entries: FeedSourceSyncEntry[];
  failedEntries: FeedSourceSyncEntry[];
}

export interface FeedSyncToastDescriptor {
  title: string;
  description?: string;
  variant: 'default' | 'destructive';
}

/** Worst-first single-outcome verdict for legacy callers of runFeedSync(). */
export function aggregateFeedSyncOutcomes(outcomes: readonly FeedSyncOutcome[]): FeedSyncOutcome {
  if (outcomes.includes('error')) return 'error';
  if (outcomes.includes('imported')) return 'imported';
  if (outcomes.includes('update-pending')) return 'update-pending';
  if (outcomes.includes('server-stale')) return 'server-stale';
  if (outcomes.includes('busy')) return 'busy';
  if (outcomes.length > 0 && outcomes.every((o) => o === 'disabled')) return 'disabled';
  return 'current';
}

function isSucceededOutcome(outcome: FeedSyncOutcome): boolean {
  return outcome === 'imported' || outcome === 'current' || outcome === 'server-stale';
}

export function summarizeFeedSyncRun(
  entries: readonly FeedSourceSyncEntry[],
  options?: { disabled?: boolean },
): FeedSyncRunSummary {
  const list = [...entries];
  if (options?.disabled || (list.length > 0 && list.every((e) => e.outcome === 'disabled'))) {
    return {
      status: 'disabled',
      legacyOutcome: 'disabled',
      total: list.length,
      imported: 0,
      current: 0,
      failed: 0,
      busy: 0,
      succeeded: 0,
      entries: list,
      failedEntries: [],
    };
  }

  let imported = 0;
  let current = 0;
  let busy = 0;
  const failedEntries: FeedSourceSyncEntry[] = [];

  for (const entry of list) {
    if (entry.outcome === 'imported') {
      imported += 1;
    } else if (entry.outcome === 'current' || entry.outcome === 'server-stale') {
      current += 1;
    } else if (entry.outcome === 'error') {
      failedEntries.push(entry);
    } else if (entry.outcome === 'busy') {
      busy += 1;
    }
  }

  const failed = failedEntries.length;
  const succeeded = imported + current;
  const legacyOutcome = aggregateFeedSyncOutcomes(list.map((e) => e.outcome));

  let status: FeedSyncRunStatus;
  if (failed > 0 && succeeded > 0) {
    status = 'partial';
  } else if (failed > 0 && succeeded === 0) {
    status = 'all-failed';
  } else if (imported > 0) {
    status = 'all-imported';
  } else if (busy > 0 && succeeded === 0) {
    status = 'busy';
  } else {
    status = 'up-to-date';
  }

  return {
    status,
    legacyOutcome,
    total: list.length,
    imported,
    current,
    failed,
    busy,
    succeeded,
    entries: list,
    failedEntries,
  };
}

export function formatFeedSyncToast(
  summary: FeedSyncRunSummary,
  scopeLabel?: string,
): FeedSyncToastDescriptor | null {
  switch (summary.status) {
    case 'disabled':
      return null;
    case 'busy':
      return {
        title: 'Another tab is already syncing',
        description: 'Wait for it to finish, then try again.',
        variant: 'default',
      };
    case 'all-failed':
      return {
        title: scopeLabel ? `${scopeLabel} sync failed` : 'All sources sync failed',
        description: 'Check your connection and try again.',
        variant: 'destructive',
      };
    case 'partial': {
      const failedNames = summary.failedEntries.map((e) => e.label).join(', ');
      return {
        title: `Synced ${summary.succeeded} of ${summary.total} sources (${summary.failed} failed)`,
        description: failedNames
          ? `Failed: ${failedNames}. Your own notes and edits were kept.`
          : 'Some sources could not be reached. Your own notes and edits were kept.',
        variant: 'destructive',
      };
    }
    case 'all-imported':
      return {
        title: scopeLabel ? `${scopeLabel} synced` : 'All sources synced',
        description:
          'Content was synced from the published feed. Your own edits and logged workouts were kept.',
        variant: 'default',
      };
    case 'up-to-date':
      return {
        title: scopeLabel ? `${scopeLabel} is up to date` : 'Everything is up to date',
        variant: 'default',
      };
  }
}

/** Non-core feed IDs whose sync run succeeded (imported, current, or server-stale). */
export function collectSubscribableFeedIds(entries: readonly FeedSourceSyncEntry[]): FeedId[] {
  const seen = new Set<FeedId>();
  const result: FeedId[] = [];
  for (const entry of entries) {
    if (entry.id === 'core' || entry.tier === 'core') continue;
    if (!isSucceededOutcome(entry.outcome)) continue;
    if (seen.has(entry.id)) continue;
    seen.add(entry.id);
    result.push(entry.id);
  }
  return result;
}
