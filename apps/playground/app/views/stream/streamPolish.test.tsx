import { useEffect, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { WodOverlayHost, resetToastDedupeForTests, toast as primitiveToast } from '@bitcobblers/wod-wiki-ui/primitives';
import { TEST_IDS } from '@/lib/testIds';
import { renderWithPlaygroundHost } from '@/testing/host';
import * as feedReadinessModule from '@/services/feed/feedReadiness';
import * as feedSyncModule from '@/services/feed/feedSync';
import * as exportImportModule from '@/services/ExportImportService';
import * as toastModule from '@/hooks/use-toast';
import { resetFeedSubscriptionsForTest, setFeedSubscribed } from '@/services/feed/feedSubscriptions';
import type { Entry } from '../../lib/entryMapper';
import type { ViewSettings } from '../../lib/viewSettingsStorage';
import { LibraryRow } from '../library/LibraryRow';
import { CalendarAgendaView } from './CalendarAgendaView';
import { CalendarPlannerView } from './CalendarPlannerView';
import { QueriableStreamView } from './QueriableStreamView';
import { StreamViewPopover } from './StreamViewPopover';
import { FEEDS_STREAM_PROFILE } from './streamProfile';
import { StreamQueryEngine } from '../../lib/entrySearch';

afterEach(() => {
  vi.restoreAllMocks();
  resetFeedSubscriptionsForTest();
  primitiveToast.dismiss();
  resetToastDedupeForTests();
  cleanup();
});

function makeDatedEntry(id: string, date: string, title: string): Entry {
  return {
    id,
    kind: 'note',
    sourceNotebook: 'journal',
    sourceNote: id,
    title,
    date,
    editable: true,
  };
}

describe('WW-131: StreamViewPopover human layout label & URL sync', () => {
  it('renders human-readable URL-resolved layout instead of cryptic AGD badge', () => {
    const settings: ViewSettings = {
      level: 'note',
      layout: 'agenda',
      visibleFields: ['title', 'date'],
    };
    render(
      <StreamViewPopover
        level="note"
        settings={settings}
        layout="rows"
        availableLayouts={['cards', 'rows', 'agenda', 'planner']}
        onLayoutChange={vi.fn()}
        onToggleField={vi.fn()}
      />,
    );

    const trigger = screen.getByTestId(TEST_IDS.STREAM_VIEW_POPOVER_TRIGGER);
    expect(trigger.textContent).toContain('Table');
    expect(trigger.textContent).not.toContain('AGD');
    expect(trigger.textContent).not.toContain('ROW');

    fireEvent.click(trigger);
    const tableBtn = screen.getByRole('button', { name: 'Table' });
    const agendaBtn = screen.getByRole('button', { name: 'Agenda' });
    expect(tableBtn.getAttribute('aria-pressed')).toBe('true');
    expect(agendaBtn.getAttribute('aria-pressed')).toBe('false');
  });
});

describe('WW-132: LibraryRow Publish / Export pending guard', () => {
  it('disables the button with aria-busy and Exporting… label while publishing', () => {
    const localFeed: Entry = {
      id: 'feed-local',
      kind: 'feed',
      sourceNotebook: 'feeds',
      sourceNote: 'local',
      feedId: 'local',
      title: 'My Published Feed',
      date: '',
    };
    const onPublish = vi.fn();
    const { rerender } = render(
      <MemoryRouter>
        <LibraryRow entry={localFeed} onPublishFeed={onPublish} publishing={false} />
      </MemoryRouter>,
    );

    const btn = screen.getByTestId(TEST_IDS.LIBRARY_PUBLISH_LOCAL_FEED) as HTMLButtonElement;
    expect(btn.disabled).toBe(false);
    expect(btn.getAttribute('aria-busy')).toBe('false');
    expect(btn.textContent).toContain('Publish / Export');

    rerender(
      <MemoryRouter>
        <LibraryRow entry={localFeed} onPublishFeed={onPublish} publishing={true} />
      </MemoryRouter>,
    );
    const busyBtn = screen.getByTestId(TEST_IDS.LIBRARY_PUBLISH_LOCAL_FEED) as HTMLButtonElement;
    expect(busyBtn.disabled).toBe(true);
    expect(busyBtn.getAttribute('aria-busy')).toBe('true');
    expect(busyBtn.textContent).toContain('Exporting…');
  });

  it('guards rapid same-tick double clicks directly in LibraryRow when onPublishFeed returns a promise', async () => {
    const localFeed: Entry = {
      id: 'feed-local',
      kind: 'feed',
      sourceNotebook: 'feeds',
      sourceNote: 'local',
      feedId: 'local',
      title: 'My Published Feed',
      date: '',
    };
    const deferred = Promise.withResolvers<void>();
    const onPublish = vi.fn(() => deferred.promise);
    render(
      <MemoryRouter>
        <LibraryRow entry={localFeed} onPublishFeed={onPublish} />
      </MemoryRouter>,
    );

    const btn = screen.getByTestId(TEST_IDS.LIBRARY_PUBLISH_LOCAL_FEED) as HTMLButtonElement;
    await act(async () => {
      fireEvent.click(btn);
      fireEvent.click(btn);
    });

    expect(onPublish).toHaveBeenCalledTimes(1);
    expect(btn.disabled).toBe(true);
    expect(btn.getAttribute('aria-busy')).toBe('true');
    expect(btn.textContent).toContain('Exporting…');

    await act(async () => {
      deferred.resolve();
      await Promise.resolve();
    });

    expect(btn.disabled).toBe(false);
    expect(btn.getAttribute('aria-busy')).toBe('false');
    expect(btn.textContent).toContain('Publish / Export');
  });

  it('prevents double downloads and stacked toasts on /feeds rapid double-click and recovers on failure', async () => {
    vi.spyOn(feedReadinessModule, 'useFeedLibraryMissing').mockReturnValue(false);
    const localFeed: Entry = {
      id: 'feed-local',
      kind: 'feed',
      sourceNotebook: 'feeds',
      sourceNote: 'local',
      feedId: 'local',
      title: 'My Published Feed',
      date: '2026-12-01',
    };
    const mockEngine = new StreamQueryEngine({} as never);
    mockEngine.query = vi.fn(async () => [localFeed]);

    const firstExport = Promise.withResolvers<Awaited<ReturnType<typeof exportImportModule.exportFeedRepositoryZip>>>();
    const secondExport = Promise.withResolvers<Awaited<ReturnType<typeof exportImportModule.exportFeedRepositoryZip>>>();
    const exportSpy = vi
      .spyOn(exportImportModule, 'exportFeedRepositoryZip')
      .mockReturnValueOnce(firstExport.promise)
      .mockReturnValueOnce(secondExport.promise);
    const toastSpy = vi.spyOn(toastModule, 'toast');

    const host = await renderWithPlaygroundHost(
      <QueriableStreamView profile={FEEDS_STREAM_PROFILE} queryEngine={mockEngine} />,
      { route: '/feeds' },
    );
    try {
      const btn = await waitFor(() => screen.getByTestId(TEST_IDS.LIBRARY_PUBLISH_LOCAL_FEED) as HTMLButtonElement);
      expect(btn.disabled).toBe(false);
      expect(btn.getAttribute('aria-busy')).toBe('false');

      await act(async () => {
        fireEvent.click(btn);
        fireEvent.click(btn);
      });

      expect(exportSpy).toHaveBeenCalledTimes(1);
      expect(btn.disabled).toBe(true);
      expect(btn.getAttribute('aria-busy')).toBe('true');
      expect(btn.textContent).toContain('Exporting…');
      expect(
        screen.queryAllByRole('status').some((el) => el.textContent?.includes('Exporting feed repository')),
      ).toBe(false);

      await act(async () => {
        firstExport.reject(new Error('Zip stream interrupted'));
        await Promise.resolve();
      });

      await waitFor(() => {
        expect(btn.disabled).toBe(false);
      });
      expect(btn.getAttribute('aria-busy')).toBe('false');
      expect(btn.textContent).toContain('Publish / Export');
      expect(toastSpy).toHaveBeenCalledTimes(1);
      expect(toastSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Publish / Export failed',
          description: 'Zip stream interrupted',
          variant: 'destructive',
          dedupeKey: 'publish-feed-error',
        }),
      );
      expect(
        screen.queryAllByRole('status').some(
          (el) => el.className.includes('sr-only') && (el.textContent?.trim().length ?? 0) > 0,
        ),
      ).toBe(false);
      expect(screen.queryByText('Action failed')).toBeNull();

      // Ref guard must be cleared after error so retry works, still blocking double clicks
      toastSpy.mockClear();
      await act(async () => {
        fireEvent.click(btn);
        fireEvent.click(btn);
      });

      expect(exportSpy).toHaveBeenCalledTimes(2);
      expect(btn.disabled).toBe(true);
      expect(btn.getAttribute('aria-busy')).toBe('true');

      await act(async () => {
        secondExport.resolve({
          manifest: { schema: 10, version: 1, builtAt: '2026-12-01T00:00:00Z', chunks: [], notebooks: [] },
          totalNotes: 3,
          totalPublicSessions: 1,
          notebooks: [],
          zipBytes: 1024,
        } as unknown as Awaited<ReturnType<typeof exportImportModule.exportFeedRepositoryZip>>);
        await Promise.resolve();
      });

      await waitFor(() => {
        expect(btn.disabled).toBe(false);
      });
      expect(btn.getAttribute('aria-busy')).toBe('false');
      expect(btn.textContent).toContain('Publish / Export');
      expect(toastSpy).toHaveBeenCalledTimes(1);
      expect(toastSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Exported wod-wiki-feed-repository.zip',
          dedupeKey: 'publish-feed-success-zip',
        }),
      );
      expect(
        screen.queryAllByRole('status').some((el) => el.textContent?.includes('Feed export complete')),
      ).toBe(false);
    } finally {
      await host.cleanup();
    }
  });

  it('WW-132: locks fast-failing Publish / Export across synchronous double-clicks and renders one cleanly separated failure toast', async () => {
    vi.spyOn(feedReadinessModule, 'useFeedLibraryMissing').mockReturnValue(false);
    const localFeed: Entry = {
      id: 'feed-local',
      kind: 'feed',
      sourceNotebook: 'feeds',
      sourceNote: 'local',
      feedId: 'local',
      title: 'My Published Feed',
      date: '2026-12-01',
    };
    const mockEngine = new StreamQueryEngine({} as never);
    mockEngine.query = vi.fn(async () => [localFeed]);

    const exportSpy = vi
      .spyOn(exportImportModule, 'exportFeedRepositoryZip')
      .mockRejectedValue(new Error('No public notebooks found to publish'));

    const host = await renderWithPlaygroundHost(
      <>
        <QueriableStreamView profile={FEEDS_STREAM_PROFILE} queryEngine={mockEngine} />
        <WodOverlayHost />
      </>,
      { route: '/feeds' },
    );
    try {
      const btn = await waitFor(() => screen.getByTestId(TEST_IDS.LIBRARY_PUBLISH_LOCAL_FEED) as HTMLButtonElement);
      expect(btn.disabled).toBe(false);
      expect(btn.getAttribute('aria-busy')).toBe('false');

      await act(async () => {
        btn.click();
        btn.click();
        await Promise.resolve();
      });

      // Fast-failing validation error still holds disabled + aria-busy="true" briefly and invokes export once
      expect(exportSpy).toHaveBeenCalledTimes(1);
      expect(btn.disabled).toBe(true);
      expect(btn.getAttribute('aria-busy')).toBe('true');

      // Only one failure toast renders with clean title/description separator and no duplicate sr-only failure status
      const toastTitles = screen.getAllByText('Publish / Export failed');
      expect(toastTitles).toHaveLength(1);
      const toastItem = toastTitles[0]!.closest('li');
      expect(toastItem).not.toBeNull();
      expect(toastItem!.textContent).toContain('Publish / Export failed: No public notebooks found to publish');
      expect(toastItem!.textContent).not.toContain('failedNo');
      const duplicateSrStatus = screen
        .queryAllByRole('status')
        .filter((el) => !toastItem!.contains(el) && el.textContent?.includes('No public notebooks found to publish'));
      expect(duplicateSrStatus).toHaveLength(0);

      // Recovers to idle once minPendingMs settles
      await waitFor(() => {
        expect(btn.disabled).toBe(false);
      });
      expect(btn.getAttribute('aria-busy')).toBe('false');
    } finally {
      await host.cleanup();
    }
  });
});

describe('WW-150: Calendar month picker & Jump to nearest populated month CTA', () => {
  it('offers one-click Jump to August 2099 in CalendarAgendaView and reveals far-future note', () => {
    const entries = [makeDatedEntry('future-1', '2099-08-02', 'Far Future PR Session')];
    const onMonthChange = vi.fn();

    render(
      <MemoryRouter>
        <CalendarAgendaView
          entries={entries}
          stickyOffset={0}
          monthParam="2026-11"
          onMonthChange={onMonthChange}
        />
      </MemoryRouter>,
    );

    const jumpBtn = screen.getByTestId(TEST_IDS.CALENDAR_JUMP_POPULATED_MONTH);
    expect(jumpBtn.textContent).toContain('Jump to August 2099');

    fireEvent.click(jumpBtn);
    expect(onMonthChange).toHaveBeenCalledWith('2099-08');

    const picker = screen.getByTestId(TEST_IDS.CALENDAR_MONTH_PICKER) as HTMLInputElement;
    expect(picker.value).toBe('2026-11');
    fireEvent.change(picker, { target: { value: '2099-08' } });
    expect(onMonthChange).toHaveBeenLastCalledWith('2099-08');
  });

  it('offers Jump to August 2099 banner in CalendarPlannerView when active month is empty', () => {
    const entries = [makeDatedEntry('future-1', '2099-08-02', 'Far Future PR Session')];
    const onMonthChange = vi.fn();

    render(
      <MemoryRouter>
        <CalendarPlannerView
          entries={entries}
          monthParam="2026-11"
          onMonthChange={onMonthChange}
        />
      </MemoryRouter>,
    );

    const jumpBtn = screen.getByTestId(TEST_IDS.CALENDAR_JUMP_POPULATED_MONTH);
    expect(jumpBtn.textContent).toContain('Jump to August 2099');
    fireEvent.click(jumpBtn);
    expect(onMonthChange).toHaveBeenCalledWith('2099-08');
  });
});

describe('WW-145: /feeds Sync now holds pending progress across multi-source sync without premature unmount', () => {
  it('keeps Syncing…, disabled, aria-busy, and progress bar visible until all sources settle and blocks double-click re-entry', async () => {
    localStorage.clear();
    resetFeedSubscriptionsForTest();
    setFeedSubscribed('sport-hyrox', true);
    setFeedSubscribed('sport-yoga', true);

    let libraryMissingState: boolean | null = true;
    const missingListeners = new Set<() => void>();
    vi.spyOn(feedReadinessModule, 'useFeedLibraryMissing').mockImplementation(() => {
      const [, setTick] = useState(0);
      useEffect(() => {
        const listener = () => setTick((t) => t + 1);
        missingListeners.add(listener);
        return () => {
          missingListeners.delete(listener);
        };
      }, []);
      return libraryMissingState;
    });

    const sourceA = {
      id: 'sport-hyrox',
      label: 'HYROX',
      url: 'https://feed.test/hyrox/',
      embeddedVersion: 0,
      autoImport: false,
      source: { fetchManifest: vi.fn(), fetchChunk: vi.fn() },
    };
    const sourceB = {
      id: 'sport-yoga',
      label: 'Yoga Examples',
      url: 'https://feed.test/yoga/',
      embeddedVersion: 0,
      autoImport: false,
      source: { fetchManifest: vi.fn(), fetchChunk: vi.fn() },
    };
    vi.spyOn(feedSyncModule, 'defaultFeedSources').mockReturnValue([sourceA, sourceB]);

    const deferredA = Promise.withResolvers<feedSyncModule.FeedSyncOutcome>();
    const deferredB = Promise.withResolvers<feedSyncModule.FeedSyncOutcome>();
    const syncSpy = vi.spyOn(feedSyncModule, 'syncFeedSource').mockImplementation(async (id, deps) => {
      deps?.onProgress?.({
        phase: 'checking',
        sourceId: id,
        sourceLabel: id === 'sport-hyrox' ? 'HYROX' : 'Yoga Examples',
        sourceIndex: 1,
        totalSources: 1,
      });
      if (id === 'sport-hyrox') {
        const outcome = await deferredA.promise;
        deps?.onProgress?.({
          phase: 'fetching',
          chunkId: 'notebook.hyrox',
          completedChunks: 0,
          totalChunks: 1,
          totalNotes: 0,
          totalEfforts: 0,
          totalEquipment: 0,
          totalBlocks: 0,
          skippedUserOwned: 0,
          deleted: 0,
          preservedPinned: 0,
          addedNotes: 0,
          updatedNotes: 0,
          sourceId: id,
          sourceLabel: 'HYROX',
          sourceIndex: 1,
          totalSources: 1,
        });
        return outcome;
      }
      return deferredB.promise;
    });

    const mockEngine = new StreamQueryEngine({} as never);
    mockEngine.query = vi.fn(async () => []);

    const host = await renderWithPlaygroundHost(
      <QueriableStreamView profile={FEEDS_STREAM_PROFILE} queryEngine={mockEngine} />,
      { route: '/feeds' },
    );

    try {
      const notice = await waitFor(() => screen.getByTestId('feed-library-notice'));
      // WW-247: Subscribed feeds exist, so heading must NOT say "No community feeds subscribed yet"
      expect(notice.textContent).toContain('Subscribed feeds need syncing');
      expect(notice.textContent).not.toContain('No community feeds subscribed yet');

      const syncBtn = await waitFor(() => screen.getByTestId('feed-library-notice-sync') as HTMLButtonElement);
      expect(syncBtn.disabled).toBe(false);
      expect(syncBtn.textContent).toContain('Sync now');

      // Rapid double-click must only trigger one sync run
      await act(async () => {
        fireEvent.click(syncBtn);
        fireEvent.click(syncBtn);
      });

      expect(syncSpy).toHaveBeenCalledTimes(1);
      expect(syncSpy).toHaveBeenCalledWith('sport-hyrox', expect.anything());
      expect(syncBtn.disabled).toBe(true);
      expect(syncBtn.getAttribute('aria-busy')).toBe('true');
      expect(syncBtn.textContent).toContain('Syncing…');
      expect(screen.getByTestId('feed-library-notice-progress')).toBeDefined();

      // Finish Source 1 AND flip libraryMissing -> false mid-sync (simulating WW-145 race)
      await act(async () => {
        deferredA.resolve('imported');
        libraryMissingState = false;
        for (const listener of missingListeners) listener();
        await Promise.resolve();
      });

      await waitFor(() => {
        expect(syncSpy).toHaveBeenCalledWith('sport-yoga', expect.anything());
      });

      // Banner, disabled Syncing… button, aria-busy, and progress MUST stay mounted for Source 2
      expect(screen.getByTestId('feed-library-notice')).toBeDefined();
      const midBtn = screen.getByTestId('feed-library-notice-sync') as HTMLButtonElement;
      expect(midBtn.disabled).toBe(true);
      expect(midBtn.getAttribute('aria-busy')).toBe('true');
      expect(midBtn.textContent).toContain('Syncing…');
      expect(screen.getByTestId('feed-library-notice-progress')).toBeDefined();

      // Finish Source 2 -> notice cleanly unmounts
      await act(async () => {
        deferredB.resolve('imported');
        await Promise.resolve();
      });

      await waitFor(() => {
        expect(screen.queryByTestId('feed-library-notice')).toBeNull();
      });
    } finally {
      await host.cleanup();
    }
  });

  it('WW-246: reports partial-failure toast via feedSyncSummary when one subscribed feed succeeds and one fails', async () => {
    localStorage.clear();
    resetFeedSubscriptionsForTest();
    setFeedSubscribed('sport-hyrox', true);
    setFeedSubscribed('sport-yoga', true);

    vi.spyOn(feedReadinessModule, 'useFeedLibraryMissing').mockReturnValue(true);
    const toastSpy = vi.spyOn(await import('@/hooks/use-toast'), 'toast');

    const sourceA = {
      id: 'sport-hyrox',
      label: 'HYROX',
      url: 'https://feed.test/hyrox/',
      embeddedVersion: 0,
      autoImport: false,
      tier: 'community' as const,
      source: { fetchManifest: vi.fn(), fetchChunk: vi.fn() },
    };
    const sourceB = {
      id: 'sport-yoga',
      label: 'Yoga Examples',
      url: 'https://feed.test/yoga/',
      embeddedVersion: 0,
      autoImport: false,
      tier: 'community' as const,
      source: { fetchManifest: vi.fn(), fetchChunk: vi.fn() },
    };
    vi.spyOn(feedSyncModule, 'defaultFeedSources').mockReturnValue([sourceA, sourceB]);
    vi.spyOn(feedSyncModule, 'syncFeedSource').mockImplementation(async (id) =>
      id === 'sport-hyrox' ? 'imported' : 'error',
    );

    const mockEngine = new StreamQueryEngine({} as never);
    mockEngine.query = vi.fn(async () => []);

    const host = await renderWithPlaygroundHost(
      <QueriableStreamView profile={FEEDS_STREAM_PROFILE} queryEngine={mockEngine} />,
      { route: '/feeds' },
    );

    try {
      const syncBtn = await waitFor(() => screen.getByTestId('feed-library-notice-sync') as HTMLButtonElement);
      await act(async () => {
        fireEvent.click(syncBtn);
      });

      await waitFor(() => {
        expect(toastSpy).toHaveBeenCalledWith(
          expect.objectContaining({
            title: 'Synced 1 of 2 sources (1 failed)',
            description: expect.stringContaining('Yoga Examples'),
            variant: 'destructive',
          }),
        );
      });
      expect(toastSpy).not.toHaveBeenCalledWith(
        expect.objectContaining({ title: 'All sources sync failed' }),
      );
    } finally {
      await host.cleanup();
    }
  });

  it('WW-145: marks Sync now icon aria-hidden and settles safely when unmounted mid-sync', async () => {
    localStorage.clear();
    resetFeedSubscriptionsForTest();
    setFeedSubscribed('sport-hyrox', true);

    vi.spyOn(feedReadinessModule, 'useFeedLibraryMissing').mockReturnValue(true);
    const deferred = Promise.withResolvers<'imported'>();
    const syncSpy = vi.spyOn(feedSyncModule, 'syncFeedSource').mockImplementation(() => deferred.promise);
    vi.spyOn(feedSyncModule, 'defaultFeedSources').mockReturnValue([
      {
        id: 'sport-hyrox',
        label: 'HYROX',
        url: 'https://feed.test/hyrox/',
        embeddedVersion: 0,
        autoImport: false,
        tier: 'community' as const,
        source: { fetchManifest: vi.fn(), fetchChunk: vi.fn() },
      },
    ]);

    const mockEngine = new StreamQueryEngine({} as never);
    mockEngine.query = vi.fn(async () => []);

    const host = await renderWithPlaygroundHost(
      <QueriableStreamView profile={FEEDS_STREAM_PROFILE} queryEngine={mockEngine} />,
      { route: '/feeds' },
    );

    const syncBtn = await waitFor(() => screen.getByTestId('feed-library-notice-sync') as HTMLButtonElement);
    const icon = syncBtn.querySelector('svg');
    expect(icon?.getAttribute('aria-hidden')).toBe('true');

    await act(async () => {
      fireEvent.click(syncBtn);
      fireEvent.click(syncBtn);
    });
    expect(syncSpy).toHaveBeenCalledTimes(1);
    expect(syncBtn.disabled).toBe(true);
    expect(syncBtn.getAttribute('aria-busy')).toBe('true');

    // Unmount mid-flight, then resolve — must not throw or warn
    await host.cleanup();
    await act(async () => {
      deferred.resolve('imported');
      await Promise.resolve();
    });
  });

  it('WW-132: Publish / Export on /feeds settles cleanly when unmounted mid-export', async () => {
    const deferred = Promise.withResolvers<{ totalNotes: number; totalPublicSessions: number }>();
    const exportSpy = vi
      .spyOn(exportImportModule, 'exportFeedRepositoryZip')
      .mockImplementation(() => deferred.promise as ReturnType<typeof exportImportModule.exportFeedRepositoryZip>);

    const localFeedEntry: Entry = {
      id: 'feed-local',
      kind: 'feed',
      sourceNotebook: 'feeds',
      sourceNote: 'local',
      feedId: 'local',
      title: 'My Published Feed',
      date: '',
    };
    const mockEngine = new StreamQueryEngine({} as never);
    mockEngine.query = vi.fn(async () => [localFeedEntry]);

    const host = await renderWithPlaygroundHost(
      <QueriableStreamView profile={FEEDS_STREAM_PROFILE} queryEngine={mockEngine} />,
      { route: '/feeds' },
    );

    const publishBtn = await waitFor(
      () => screen.getByTestId(TEST_IDS.LIBRARY_PUBLISH_LOCAL_FEED) as HTMLButtonElement,
    );
    await act(async () => {
      fireEvent.click(publishBtn);
      fireEvent.click(publishBtn);
    });
    expect(exportSpy).toHaveBeenCalledTimes(1);
    expect(publishBtn.disabled).toBe(true);
    expect(publishBtn.getAttribute('aria-busy')).toBe('true');

    await host.cleanup();
    await act(async () => {
      deferred.resolve({ totalNotes: 2, totalPublicSessions: 1 });
      await Promise.resolve();
    });
  });
});



