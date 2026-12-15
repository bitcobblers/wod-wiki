// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SEED_SCHEMA, resolvePublishTargets, type PublishFeedReport } from '@bitcobblers/wod-wiki-engine';
import { TEST_IDS } from '@/lib/testIds';
import * as toastModule from '@/hooks/use-toast';
import type { OutboundFeedStatus } from '@/services/ExportImportService';
import { PublishFeedDialog } from './PublishFeedDialog';

function sampleReport(version = 1): PublishFeedReport {
  return {
    manifest: {
      name: 'Coach Feed',
      schema: SEED_SCHEMA,
      version,
      versionLabel: `v${version}`,
      commit: '',
      builtAt: '2026-12-04T15:30:00.000Z',
      chunks: [],
      notebooks: [],
    },
    head: {
      schema: SEED_SCHEMA,
      feedVersion: version,
      manifestSha256: 'abcdef1234567890',
      builtAt: '2026-12-04T15:30:00.000Z',
      notebooks: {
        benchmarks: {
          slug: 'benchmarks',
          notebookId: 'notebook.benchmarks',
          version,
          indexSha256: 'b'.repeat(64),
          count: 3,
          pages: 2,
          latestDelta: `deltas/benchmarks/v${version}.json`,
        },
      },
    },
    notebooks: ['benchmarks'],
    totalNotes: 3,
    totalPublicSessions: 1,
    manifestSha256: 'abcdef1234567890',
  };
}

describe('PublishFeedDialog (Three-Plane Feed Publishing)', () => {
  it('shows GitHub Pages (.zip) first in browser-local mode, tracks dirty state, and exports zip & folder', async () => {
    let exported = false;
    const getStatus = vi.fn(async (): Promise<OutboundFeedStatus> => ({
      mode: 'browser-repo',
      activeTarget: 'github-zip',
      targets: resolvePublishTargets({
        activeKind: 'github-zip',
        origin: 'https://wod.wiki',
        hasApiBackend: false,
      }),
      hasPublicContent: true,
      publishedVersion: exported ? 1 : null,
      builtAt: exported ? '2026-12-04T15:30:00.000Z' : null,
      lastExportedAt: exported ? '2026-12-04T15:30:00.000Z' : null,
      manifestSha256: exported ? 'abcdef1234567890' : null,
      dirty: !exported,
      publicNotebooks: 1,
      publicNotes: 3,
      publicSessions: 1,
      changes: exported ? [] : [{ notebookId: 'notebook.benchmarks', status: 'added' }],
    }));

    const exportZip = vi.fn(async () => {
      exported = true;
      return sampleReport(1);
    });
    const exportFolder = vi.fn(async () => sampleReport(1));
    const onPublished = vi.fn();

    render(
      <PublishFeedDialog
        open={true}
        onOpenChange={() => {}}
        onPublished={onPublished}
        deps={{
          getOutboundFeedStatus: getStatus,
          exportFeedRepositoryZip: exportZip,
          exportFeedRepositoryToDirectory: exportFolder,
          supportsDirectoryPicker: () => true,
        }}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId(TEST_IDS.PUBLISH_FEED_STATUS_BADGE).textContent).toContain('Not yet exported');
    });
    expect(screen.getByTestId(TEST_IDS.PUBLISH_FEED_CHANGES_LIST).textContent).toContain('benchmarks');

    const tabs = screen.getAllByRole('tab');
    expect(tabs[0]?.getAttribute('data-testid')).toBe(TEST_IDS.PUBLISH_FEED_TAB_GITHUB_ZIP);
    expect(tabs[0]?.getAttribute('aria-selected')).toBe('true');

    // SEED_SCHEMA = 10 incremental artifacts summary in static .zip/folder panel
    const zipArtifacts = screen.getByTestId(TEST_IDS.PUBLISH_FEED_ARTIFACTS_SUMMARY);
    expect(zipArtifacts.textContent).toContain(`SEED_SCHEMA = ${SEED_SCHEMA}`);
    expect(zipArtifacts.textContent).toContain('head.json');
    expect(zipArtifacts.textContent).toContain('indexes/');
    expect(zipArtifacts.textContent).toContain('deltas/');
    expect(zipArtifacts.textContent).toContain('records/@vN.json');

    // Fill repo URL and export .zip
    fireEvent.change(screen.getByTestId(TEST_IDS.PUBLISH_FEED_REPO_INPUT), {
      target: { value: 'https://github.com/coachalex/wod-feed' },
    });
    fireEvent.click(screen.getByTestId(TEST_IDS.PUBLISH_FEED_ZIP_EXPORT_BTN));

    await waitFor(() => {
      expect(exportZip).toHaveBeenCalledWith(
        expect.objectContaining({
          repositoryUrl: 'https://github.com/coachalex/wod-feed',
        }),
      );
      expect(screen.getByTestId(TEST_IDS.PUBLISH_FEED_STATUS_BADGE).textContent).toContain('Up to date (v1)');
      expect(screen.getByTestId(TEST_IDS.PUBLISH_FEED_LAST_EXPORTED).textContent).toContain('abcdef12');
      expect(screen.getByTestId(TEST_IDS.PUBLISH_FEED_ARTIFACTS_SUMMARY).textContent).toContain('2 sharded page(s)');
      expect(screen.getByTestId(TEST_IDS.PUBLISH_FEED_ARTIFACTS_SUMMARY).textContent).toContain('1 delta(s)');
    });
    expect(onPublished).toHaveBeenCalledTimes(1);

    // Folder export button works when File System Access API is supported
    fireEvent.click(screen.getByTestId(TEST_IDS.PUBLISH_FEED_FOLDER_EXPORT_BTN));
    await waitFor(() => {
      expect(exportFolder).toHaveBeenCalledTimes(1);
    });
  });

  it('shows Self-Hosted Server first in API mode, copies feed & subscribe URLs, and publishes snapshot', async () => {
    const copied: string[] = [];
    const getStatus = vi.fn(async (): Promise<OutboundFeedStatus> => ({
      mode: 'self-hosted',
      activeTarget: 'self-hosted',
      targets: resolvePublishTargets({
        activeKind: 'self-hosted',
        origin: 'http://localhost:3000',
        hasApiBackend: true,
      }),
      feedUrl: 'http://localhost:3000/feed/',
      subscribeUrl: 'http://localhost:3000/subscribe?url=http%3A%2F%2Flocalhost%3A3000%2Ffeed%2F',
      hasPublicContent: true,
      publishedVersion: 2,
      builtAt: '2026-12-04T15:00:00.000Z',
      dirty: true,
      publicNotebooks: 2,
      publicNotes: 5,
      publicSessions: 2,
      changes: [{ notebookId: 'notebook.strength', status: 'modified' }],
    }));
    const publishServer = vi.fn(async () => ({
      report: sampleReport(3),
      feedUrl: 'http://localhost:3000/feed/',
      subscribeUrl: 'http://localhost:3000/subscribe?url=http%3A%2F%2Flocalhost%3A3000%2Ffeed%2F',
      publishTarget: 'self-hosted' as const,
    }));

    render(
      <PublishFeedDialog
        open={true}
        onOpenChange={() => {}}
        deps={{
          getOutboundFeedStatus: getStatus,
          publishSelfHostedFeed: publishServer,
          copyText: async (text) => {
            copied.push(text);
          },
        }}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId(TEST_IDS.PUBLISH_FEED_STATUS_BADGE).textContent).toContain('Unpublished changes');
    });

    const tabs = screen.getAllByRole('tab');
    expect(tabs[0]?.getAttribute('data-testid')).toBe(TEST_IDS.PUBLISH_FEED_TAB_SELF_HOSTED);

    const serverArtifacts = screen.getByTestId(TEST_IDS.PUBLISH_FEED_ARTIFACTS_SUMMARY);
    expect(serverArtifacts.textContent).toContain(`SEED_SCHEMA = ${SEED_SCHEMA}`);
    expect(serverArtifacts.textContent).toContain('head.json');
    expect(serverArtifacts.textContent).toContain('dynamic-delta');
    expect(serverArtifacts.textContent).toContain('indexes/');
    expect(serverArtifacts.textContent).toContain('deltas/');
    expect(serverArtifacts.textContent).toContain('records/@vN.json');

    fireEvent.click(screen.getByTestId(TEST_IDS.PUBLISH_FEED_COPY_URL_BTN));
    fireEvent.click(screen.getByTestId(TEST_IDS.PUBLISH_FEED_COPY_SUBSCRIBE_BTN));
    await waitFor(() => {
      expect(copied).toEqual([
        'http://localhost:3000/feed/',
        'http://localhost:3000/subscribe?url=http%3A%2F%2Flocalhost%3A3000%2Ffeed%2F',
      ]);
    });

    fireEvent.click(screen.getByTestId(TEST_IDS.PUBLISH_FEED_SERVER_SUBMIT_BTN));
    await waitFor(() => {
      expect(publishServer).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId(TEST_IDS.PUBLISH_FEED_ARTIFACTS_SUMMARY).textContent).toContain('Built v3 (Schema v10)');
    });
  });

  it('shows Cloud (@username) first in cloud mode, previews namespace-safe URLs, and publishes to cloud', async () => {
    const getStatus = vi.fn(async (): Promise<OutboundFeedStatus> => ({
      mode: 'cloud',
      activeTarget: 'cloud',
      username: 'coach-alex',
      targets: resolvePublishTargets({
        activeKind: 'cloud',
        origin: 'https://wod.wiki',
        cloudUsername: 'coach-alex',
        hasApiBackend: true,
      }),
      feedUrl: 'https://wod.wiki/@coach-alex/feed/',
      subscribeUrl: 'https://wod.wiki/subscribe?url=https%3A%2F%2Fwod.wiki%2F%40coach-alex%2Ffeed%2F',
      hasPublicContent: true,
      publishedVersion: 1,
      builtAt: '2026-12-04T15:00:00.000Z',
      dirty: false,
      publicNotebooks: 1,
      publicNotes: 3,
      publicSessions: 1,
      changes: [],
    }));
    const publishCloud = vi.fn(async () => ({
      report: sampleReport(2),
      feedUrl: 'https://wod.wiki/@coach-alex/feed/',
      publishTarget: 'cloud' as const,
      username: 'coach-alex',
    }));

    render(
      <PublishFeedDialog
        open={true}
        onOpenChange={() => {}}
        notebookSlug="benchmarks"
        deps={{
          getOutboundFeedStatus: getStatus,
          publishSelfHostedFeed: publishCloud,
        }}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId(TEST_IDS.PUBLISH_FEED_CLOUD_URL_PREVIEW).textContent).toBe(
        'https://wod.wiki/@coach-alex/feed/',
      );
      expect(screen.getByTestId(TEST_IDS.PUBLISH_FEED_CLOUD_NOTEBOOK_URL_PREVIEW).textContent).toBe(
        'https://wod.wiki/@coach-alex/benchmarks',
      );
    });

    const tabs = screen.getAllByRole('tab');
    expect(tabs[0]?.getAttribute('data-testid')).toBe(TEST_IDS.PUBLISH_FEED_TAB_CLOUD);

    fireEvent.click(screen.getByTestId(TEST_IDS.PUBLISH_FEED_CLOUD_SUBMIT_BTN));
    await waitFor(() => {
      expect(publishCloud).toHaveBeenCalledWith(
        expect.objectContaining({
          notebookSlug: 'benchmarks',
        }),
      );
    });
  });

  it('WW-265: renders visible inline error without role="alert" and emits one canonical destructive toast on zip/folder/server failure', async () => {
    const toastSpy = vi.spyOn(toastModule, 'toast');
    const getStatus = vi.fn(async (): Promise<OutboundFeedStatus> => ({
      mode: 'browser-repo',
      activeTarget: 'github-zip',
      targets: resolvePublishTargets({
        activeKind: 'github-zip',
        origin: 'https://wod.wiki',
        hasApiBackend: false,
      }),
      hasPublicContent: true,
      publishedVersion: null,
      builtAt: null,
      dirty: true,
      publicNotebooks: 1,
      publicNotes: 2,
      publicSessions: 0,
      changes: [{ notebookId: 'notebook.benchmarks', status: 'added' }],
    }));

    const exportZip = vi.fn(async () => {
      throw new Error('Zip write failed');
    });
    const exportFolder = vi.fn(async () => {
      throw new Error('Directory permission denied');
    });

    try {
      render(
        <PublishFeedDialog
          open={true}
          onOpenChange={() => {}}
          deps={{
            getOutboundFeedStatus: getStatus,
            exportFeedRepositoryZip: exportZip,
            exportFeedRepositoryToDirectory: exportFolder,
            supportsDirectoryPicker: () => true,
          }}
        />,
      );

      await waitFor(() => {
        expect(screen.getByTestId(TEST_IDS.PUBLISH_FEED_ZIP_EXPORT_BTN)).toBeTruthy();
      });

      fireEvent.click(screen.getByTestId(TEST_IDS.PUBLISH_FEED_ZIP_EXPORT_BTN));
      const inlineError = await screen.findByTestId('publish-dialog-error');
      expect(inlineError.textContent).toContain('Zip write failed');
      expect(inlineError.getAttribute('role')).toBeNull();
      expect(screen.queryAllByRole('alert')).toHaveLength(0);
      expect(toastSpy).toHaveBeenCalledTimes(1);
      expect(toastSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Publish / Export failed',
          description: 'Zip write failed',
          variant: 'destructive',
          dedupeKey: 'publish-feed-error',
        }),
      );

      toastSpy.mockClear();
      fireEvent.click(screen.getByTestId(TEST_IDS.PUBLISH_FEED_FOLDER_EXPORT_BTN));
      await waitFor(() => {
        expect(screen.getByTestId('publish-dialog-error').textContent).toContain('Directory permission denied');
      });
      expect(screen.queryAllByRole('alert')).toHaveLength(0);
      expect(toastSpy).toHaveBeenCalledTimes(1);
      expect(toastSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Publish / Export failed',
          description: 'Directory permission denied',
          variant: 'destructive',
          dedupeKey: 'publish-feed-error',
        }),
      );
    } finally {
      toastSpy.mockRestore();
    }
  });
});
