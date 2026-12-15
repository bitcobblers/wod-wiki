/**
 * publishFeedback — canonical toast descriptors for outbound Feed Publish & Export actions.
 *
 * Single-owner live-region contract (WW-265):
 * `WodOverlayHost` owns accessible toast announcements (`role="alert"` for destructive,
 * `role="status"` for default). All publish/export entry points (`/feeds`, `/notebooks`
 * `PublishFeedDialog`, and `NotePromotionSheet`) route success and failure toasts through
 * this module so wording and `dedupeKey`s stay consistent without competing `sr-only` mirrors.
 */

export type PublishActionKind = 'server' | 'cloud' | 'zip' | 'folder';

export interface PublishToastDescriptor {
  title: string;
  description: string;
  variant?: 'default' | 'destructive';
  dedupeKey: string;
}

export interface PublishSuccessSummary {
  version?: number;
  totalNotes: number;
  totalPublicSessions: number;
  notebookCount?: number;
  feedUrl?: string;
}

export const PUBLISH_FEED_ERROR_DEDUPE_KEY = 'publish-feed-error';

export function formatPublishFailureToast(
  _action: PublishActionKind,
  err: unknown,
): PublishToastDescriptor {
  const description = err instanceof Error ? err.message : String(err);
  return {
    title: 'Publish / Export failed',
    description,
    variant: 'destructive',
    dedupeKey: PUBLISH_FEED_ERROR_DEDUPE_KEY,
  };
}

export function formatPublishSuccessToast(
  action: PublishActionKind,
  summary: PublishSuccessSummary,
): PublishToastDescriptor {
  if (action === 'server' || action === 'cloud') {
    const versionSuffix = summary.version !== undefined ? ` v${summary.version}` : '';
    const description = summary.feedUrl
      ? `${summary.totalNotes} note(s) live at ${summary.feedUrl}`
      : `${summary.totalNotes} note(s) and ${summary.totalPublicSessions} public session(s) published.`;
    return {
      title: `Published Feed${versionSuffix}`,
      description,
      dedupeKey: `publish-feed-success-${action}`,
    };
  }

  if (action === 'zip') {
    const description =
      summary.notebookCount !== undefined
        ? `${summary.notebookCount} notebook(s), ${summary.totalNotes} note(s), ${summary.totalPublicSessions} public session(s) exported.`
        : `${summary.totalNotes} note(s) and ${summary.totalPublicSessions} public session(s) exported.`;
    return {
      title: 'Exported wod-wiki-feed-repository.zip',
      description,
      dedupeKey: 'publish-feed-success-zip',
    };
  }

  const description =
    summary.notebookCount !== undefined
      ? `${summary.notebookCount} notebook(s), ${summary.totalNotes} note(s), ${summary.totalPublicSessions} public session(s) written.`
      : `${summary.totalNotes} note(s) and ${summary.totalPublicSessions} public session(s) written.`;
  return {
    title: 'Wrote Feed Repository to Folder',
    description,
    dedupeKey: 'publish-feed-success-folder',
  };
}
