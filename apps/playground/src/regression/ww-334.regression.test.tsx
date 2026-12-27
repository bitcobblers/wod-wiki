import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { TEST_IDS } from '@/lib/testIds';
import { renderWithPlaygroundHost, type PlaygroundRenderResult } from '@/testing/host';
import {
  LiveRunDashboardBuilder,
  type LiveRunSnapshot,
} from '../../app/tour/LiveRunDashboardBuilder';

const LIVE_RUN_SNAPSHOT: LiveRunSnapshot = {
  id: 'live-run-ww-334',
  label: 'Live Run 1',
  workout: 'WW-334 Helen Sprint',
  completedAt: new Date(1_735_689_600_000).toISOString(),
  totalSec: 195,
  totalReps: 42,
  totalVolume: 893,
  volumeUnit: 'kg',
  rounds: [
    { round: 1, durationSec: 95 },
    { round: 2, durationSec: 100 },
  ],
  movements: [
    { name: 'Thrusters', reps: 21, volume: 893, durationSec: 110 },
    { name: 'Pull-ups', reps: 21, volume: 0, durationSec: 85 },
  ],
  isSample: false,
};

describe('WW-334: LiveRunDashboardBuilder persists live runs when saving a dashboard', () => {
  let host: PlaygroundRenderResult | null = null;

  afterEach(async () => {
    vi.restoreAllMocks();
    cleanup();
    if (host) {
      await host.cleanup();
      host = null;
    }
  });

  it('persists completed live runs and summary telemetry to storage so the saved /dashboard/:slug has non-empty session data', async () => {
    host = await renderWithPlaygroundHost(
      <LiveRunDashboardBuilder liveRuns={[LIVE_RUN_SNAPSHOT]} />,
      {
        route: '/',
        routePath: '/',
      },
    );

    const saveBtn = await screen.findByTestId(TEST_IDS.TOUR_SAVE_TO_DASHBOARDS);
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(host!.getLocation().pathname).toMatch(/^\/dashboard\//);
    });

    const sessions = await host!.storage.readonly('sessions').getAll();
    expect(sessions.length).toBeGreaterThan(0);
    expect(sessions.some((s) => s.id === 'tour-live-live-run-ww-334')).toBe(true);

    const events = await host!.storage.readonly('events').getAll();
    expect(events.some((e) => e.resultId === 'tour-live-live-run-ww-334' && e.grain === 'summary')).toBe(true);
  });
});
