/** feedSyncSummary — pure multi-source sync summary, toast copy, and subscription selection. */
import { describe, expect, it } from 'bun:test';
import {
  collectSubscribableFeedIds,
  formatFeedSyncToast,
  summarizeFeedSyncRun,
  type FeedSourceSyncEntry,
} from './feedSyncSummary';

describe('summarizeFeedSyncRun (WW-246)', () => {
  it('reports partial status when 8 of 9 sources succeed and 1 fails (never all-failed)', () => {
    const entries: FeedSourceSyncEntry[] = [
      { id: 'core', label: 'Core', outcome: 'current', tier: 'core' },
      { id: 'sport-crossfit', label: 'CrossFit', outcome: 'imported', tier: 'community' },
      { id: 'sport-hyrox', label: 'HYROX', outcome: 'imported', tier: 'community' },
      { id: 'sport-swimming', label: 'Swimming', outcome: 'imported', tier: 'community' },
      { id: 'sport-track', label: 'Track & Field', outcome: 'imported', tier: 'community' },
      { id: 'wayback-zombie-fit', label: 'ZombieFit', outcome: 'imported', tier: 'community' },
      { id: 'sport-yoga', label: 'Yoga Examples', outcome: 'current', tier: 'community' },
      { id: 'r-workoutroutines', label: 'r/WorkoutRoutines', outcome: 'server-stale', tier: 'community' },
      { id: 'sport-golos-method', label: 'Golos Method', outcome: 'error', error: 'HTTP 404', tier: 'community' },
    ];

    const summary = summarizeFeedSyncRun(entries);
    expect(summary.status).toBe('partial');
    expect(summary.legacyOutcome).toBe('error');
    expect(summary.total).toBe(9);
    expect(summary.imported).toBe(5);
    expect(summary.current).toBe(3);
    expect(summary.succeeded).toBe(8);
    expect(summary.failed).toBe(1);
    expect(summary.failedEntries.map((e) => e.id)).toEqual(['sport-golos-method']);

    const toast = formatFeedSyncToast(summary);
    expect(toast).not.toBeNull();
    expect(toast!.title).toBe('Synced 8 of 9 sources (1 failed)');
    expect(toast!.title).not.toContain('All sources sync failed');
    expect(toast!.description).toContain('Golos Method');
    expect(toast!.variant).toBe('destructive');
  });

  it('reports all-failed only when every attempted source fails (0 succeeded)', () => {
    const entries: FeedSourceSyncEntry[] = [
      { id: 'core', label: 'Core', outcome: 'error', error: 'offline', tier: 'core' },
      { id: 'sport-crossfit', label: 'CrossFit', outcome: 'error', error: 'offline', tier: 'community' },
    ];

    const summary = summarizeFeedSyncRun(entries);
    expect(summary.status).toBe('all-failed');
    expect(summary.succeeded).toBe(0);
    expect(summary.failed).toBe(2);

    const toast = formatFeedSyncToast(summary);
    expect(toast).toEqual({
      title: 'All sources sync failed',
      description: 'Check your connection and try again.',
      variant: 'destructive',
    });
  });

  it('distinguishes all-imported from up-to-date', () => {
    const importedSummary = summarizeFeedSyncRun([
      { id: 'core', label: 'Core', outcome: 'current', tier: 'core' },
      { id: 'sport-crossfit', label: 'CrossFit', outcome: 'imported', tier: 'community' },
    ]);
    expect(importedSummary.status).toBe('all-imported');
    expect(importedSummary.legacyOutcome).toBe('imported');
    expect(formatFeedSyncToast(importedSummary)).toMatchObject({
      title: 'All sources synced',
      variant: 'default',
    });
    expect(formatFeedSyncToast(importedSummary, 'Feeds')).toMatchObject({
      title: 'Feeds synced',
      variant: 'default',
    });

    const upToDateSummary = summarizeFeedSyncRun([
      { id: 'core', label: 'Core', outcome: 'current', tier: 'core' },
      { id: 'sport-crossfit', label: 'CrossFit', outcome: 'server-stale', tier: 'community' },
    ]);
    expect(upToDateSummary.status).toBe('up-to-date');
    expect(formatFeedSyncToast(upToDateSummary)).toMatchObject({
      title: 'Everything is up to date',
      variant: 'default',
    });
  });

  it('handles busy and disabled runs cleanly', () => {
    const busySummary = summarizeFeedSyncRun([
      { id: 'core', label: 'Core', outcome: 'busy', tier: 'core' },
    ]);
    expect(busySummary.status).toBe('busy');
    expect(formatFeedSyncToast(busySummary)).toMatchObject({
      title: 'Another tab is already syncing',
      variant: 'default',
    });

    const disabledSummary = summarizeFeedSyncRun([], { disabled: true });
    expect(disabledSummary.status).toBe('disabled');
    expect(disabledSummary.legacyOutcome).toBe('disabled');
    expect(formatFeedSyncToast(disabledSummary)).toBeNull();
  });
});

describe('collectSubscribableFeedIds (WW-247)', () => {
  it('selects non-core sources whose outcome is imported, current, or server-stale and skips failed/busy/core', () => {
    const entries: FeedSourceSyncEntry[] = [
      { id: 'core', label: 'Core', outcome: 'imported', tier: 'core' },
      { id: 'sport-crossfit', label: 'CrossFit', outcome: 'imported', tier: 'community' },
      { id: 'sport-hyrox', label: 'HYROX', outcome: 'current', tier: 'community' },
      { id: 'sport-yoga', label: 'Yoga', outcome: 'server-stale', tier: 'community' },
      { id: 'sport-track', label: 'Track', outcome: 'error', error: 'HTTP 404', tier: 'community' },
      { id: 'sport-swimming', label: 'Swimming', outcome: 'busy', tier: 'community' },
      { id: 'custom-coach', label: 'Coach', outcome: 'imported', tier: 'imported' },
    ];

    expect(collectSubscribableFeedIds(entries)).toEqual([
      'sport-crossfit',
      'sport-hyrox',
      'sport-yoga',
      'custom-coach',
    ]);
  });
});
