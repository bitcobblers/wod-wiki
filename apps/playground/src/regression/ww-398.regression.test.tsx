import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { OutboundFeedStatus } from '@/services/ExportImportService';
import {
  exportFeedRepositoryZip,
  getOutboundFeedStatus,
} from '@/services/ExportImportService';
import { playgroundFeedCatalogStore } from '@/services/feed/feedCatalog';
import { PortabilityAndFeedPublishSection } from '../../app/pages/DataSection';

vi.mock('@/services/ExportImportService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/ExportImportService')>();
  return {
    ...actual,
    getOutboundFeedStatus: vi.fn(),
    exportFeedRepositoryZip: vi.fn(),
    exportFeedRepositoryToDirectory: vi.fn(),
  };
});

vi.mock('@/components/organisms/feed/PublishFeedDialog', () => ({
  PublishFeedDialog: () => null,
}));

const mockGetStatus = vi.mocked(getOutboundFeedStatus);
const mockZipExport = vi.mocked(exportFeedRepositoryZip);

function outboundStatus(publicNotebooks: number): OutboundFeedStatus {
  return {
    hasPublicContent: publicNotebooks > 0,
    publishedVersion: null,
    builtAt: null,
    dirty: false,
    publicNotebooks,
    publicNotes: publicNotebooks * 2,
    publicSessions: 0,
    changes: [],
    mode: 'browser-repo',
    activeTarget: 'github-zip',
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockZipExport.mockResolvedValue({
    notebooks: [],
    totalNotes: 2,
    totalPublicSessions: 0,
  } as never);
});

afterEach(() => {
  cleanup();
});

describe('WW-398 — local Published Feed card and Export Feed Repository empty state', () => {
  it('feedCatalog getAllFeeds keeps the local card with empty-state description when publicNotebooks === 0', async () => {
    mockGetStatus.mockResolvedValue(outboundStatus(0));
    const feeds = await playgroundFeedCatalogStore.getAllFeeds();
    const local = feeds.find(f => f.id === 'local');
    expect(local).toBeDefined();
    expect(local!.label).toBe('My Published Feed');
    expect(local!.description).toBe('Nothing published yet — mark a notebook Public to publish it.');
    expect(local!.notebookCount).toBe(0);
  });

  it('feedCatalog getAllFeeds keeps the populated summary when publicNotebooks >= 1', async () => {
    mockGetStatus.mockResolvedValue(outboundStatus(2));
    const feeds = await playgroundFeedCatalogStore.getAllFeeds();
    const local = feeds.find(f => f.id === 'local');
    expect(local!.description).toBe('Publishes 2 public notebook(s), 4 note(s), and 0 opted-in session(s).');
  });

  it('disables Export Feed Repository (.zip) and shows empty-state copy when publicNotebooks === 0', async () => {
    mockGetStatus.mockResolvedValue(outboundStatus(0));
    render(<PortabilityAndFeedPublishSection isApiBuild={false} />);

    const emptyNote = await screen.findByTestId('local-feed-export-empty-note');
    expect(emptyNote.textContent).toContain('Nothing published yet — mark a notebook Public to publish it.');

    const zipBtn = screen.getByTestId('data-export-feed-repo-zip') as HTMLButtonElement;
    await waitFor(() => expect(zipBtn.disabled).toBe(true));
    expect(zipBtn.getAttribute('title')).toContain('mark a notebook Public');
    expect(zipBtn.getAttribute('aria-describedby')).toBe('local-feed-export-empty-note');

    fireEvent.click(zipBtn);
    expect(mockZipExport).not.toHaveBeenCalled();
  });

  it('enables Export Feed Repository (.zip) and omits empty-state copy when publicNotebooks >= 1', async () => {
    mockGetStatus.mockResolvedValue(outboundStatus(2));
    render(<PortabilityAndFeedPublishSection isApiBuild={false} />);

    const zipBtn = screen.getByTestId('data-export-feed-repo-zip') as HTMLButtonElement;
    await waitFor(() => expect(zipBtn.disabled).toBe(false));
    expect(zipBtn.getAttribute('title')).toBeNull();
    expect(screen.queryByTestId('local-feed-export-empty-note')).toBeNull();

    fireEvent.click(zipBtn);
    await waitFor(() => expect(mockZipExport).toHaveBeenCalledTimes(1));
  });
});
