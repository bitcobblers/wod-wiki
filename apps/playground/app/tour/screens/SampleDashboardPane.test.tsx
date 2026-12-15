import { afterEach, describe, expect, it, mock, spyOn } from 'bun:test';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import * as storageModule from '@/services/storage';
import * as seedContentModule from '@/services/content/seedContent';
import { SampleDashboardPane } from './SampleDashboardPane';

if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
}

const SAMPLE_SEED = [
  '---',
  'dashboard: true',
  'title: Strength Overview',
  '---',
  '# Strength Overview',
  '',
  '```query',
  'title: Weekly Volume',
  'view: value',
  'query: sum:totalVolume{}',
  '```',
].join('\n');

describe('SampleDashboardPane — WW-036 Slice 2 prebuilt dashboard loader', () => {
  afterEach(() => {
    cleanup();
    mock.restore();
  });

  it('loads prebuilt dashboard via getNotesByType without calling useSeedContent or getAllNotes', async () => {
    const useSeedContentSpy = spyOn(seedContentModule, 'useSeedContent');
    const getAllNotesSpy = spyOn(storageModule.storageService, 'getAllNotes').mockResolvedValue([]);
    const getNotesByTypeSpy = spyOn(storageModule.storageService, 'getNotesByType').mockResolvedValue([
      {
        id: 'seed-strength-overview',
        title: 'Strength Overview',
        rawContent: SAMPLE_SEED,
        sourceRevision: 1,
        blocks: {},
        createdAt: 1,
        type: 'dashboard',
        sourceId: 'dashboards',
        sourcePath: 'markdown/dashboards/strength-overview.md',
        seedOrigin: 'seed',
      },
    ]);

    render(
      <NuqsTestingAdapter hasMemory>
        <SampleDashboardPane boardSlug="strength-overview" />
      </NuqsTestingAdapter>,
    );

    await waitFor(() => {
      expect(screen.getByText('Strength Overview')).toBeDefined();
    });

    expect(getNotesByTypeSpy).toHaveBeenCalledWith('dashboard');
    expect(useSeedContentSpy).toHaveBeenCalledTimes(0);
    expect(getAllNotesSpy).toHaveBeenCalledTimes(0);
  });
});
