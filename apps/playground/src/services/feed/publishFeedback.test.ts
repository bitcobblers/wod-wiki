import { describe, expect, it } from 'vitest';
import {
  PUBLISH_FEED_ERROR_DEDUPE_KEY,
  formatPublishFailureToast,
  formatPublishSuccessToast,
} from './publishFeedback';

describe('WW-265: publishFeedback canonical toast descriptors', () => {
  it('formats consistent destructive failure toast across all publish/export actions with shared dedupeKey', () => {
    const actions = ['server', 'cloud', 'zip', 'folder'] as const;
    for (const action of actions) {
      const descriptor = formatPublishFailureToast(action, new Error('Storage quota exceeded'));
      expect(descriptor).toEqual({
        title: 'Publish / Export failed',
        description: 'Storage quota exceeded',
        variant: 'destructive',
        dedupeKey: PUBLISH_FEED_ERROR_DEDUPE_KEY,
      });
    }
    expect(formatPublishFailureToast('zip', 'plain string error').description).toBe('plain string error');
  });

  it('formats consistent success toasts with stable per-action dedupeKeys', () => {
    expect(
      formatPublishSuccessToast('server', {
        version: 4,
        totalNotes: 12,
        totalPublicSessions: 3,
        feedUrl: 'https://gym.example/feed/',
      }),
    ).toEqual({
      title: 'Published Feed v4',
      description: '12 note(s) live at https://gym.example/feed/',
      dedupeKey: 'publish-feed-success-server',
    });

    expect(
      formatPublishSuccessToast('cloud', {
        version: 2,
        totalNotes: 5,
        totalPublicSessions: 1,
        feedUrl: 'https://wod.wiki/@coach/feed/',
      }),
    ).toEqual({
      title: 'Published Feed v2',
      description: '5 note(s) live at https://wod.wiki/@coach/feed/',
      dedupeKey: 'publish-feed-success-cloud',
    });

    expect(
      formatPublishSuccessToast('zip', {
        totalNotes: 3,
        totalPublicSessions: 1,
        notebookCount: 2,
      }),
    ).toEqual({
      title: 'Exported wod-wiki-feed-repository.zip',
      description: '2 notebook(s), 3 note(s), 1 public session(s) exported.',
      dedupeKey: 'publish-feed-success-zip',
    });

    expect(
      formatPublishSuccessToast('zip', {
        totalNotes: 3,
        totalPublicSessions: 1,
      }),
    ).toEqual({
      title: 'Exported wod-wiki-feed-repository.zip',
      description: '3 note(s) and 1 public session(s) exported.',
      dedupeKey: 'publish-feed-success-zip',
    });

    expect(
      formatPublishSuccessToast('folder', {
        totalNotes: 7,
        totalPublicSessions: 2,
        notebookCount: 1,
      }),
    ).toEqual({
      title: 'Wrote Feed Repository to Folder',
      description: '1 notebook(s), 7 note(s), 2 public session(s) written.',
      dedupeKey: 'publish-feed-success-folder',
    });
  });
});
