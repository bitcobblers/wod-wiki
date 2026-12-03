import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { TEST_IDS } from '@/lib/testIds';
import { renderWithPlaygroundHost, type PlaygroundRenderResult } from '@/testing/host';
import { SecondaryNav } from '../../nav/SecondaryNav';
import { EffortDetailPage } from '../EffortDetailPage';

const BUNDLED_WORLD = {
  propertyNotes: [
    {
      kind: 'effort' as const,
      slug: 'burpee',
      label: 'Burpee',
      baseAttributes: { met: 8 },
      seedOrigin: 'seed' as const,
    },
  ],
};

describe('EffortDetailPage — URL query params & unsupported tab notice (WW-205)', () => {
  let host: PlaygroundRenderResult | null = null;

  afterEach(async () => {
    cleanup();
    if (host) {
      await host.cleanup();
      host = null;
    }
  });

  it('opens the Effective Resolution panel on ?tab=resolved and clears ?tab= when toggled off', async () => {
    host = await renderWithPlaygroundHost(
      <>
        <EffortDetailPage />
        <SecondaryNav />
      </>,
      {
        route: '/effort/burpee?tab=resolved',
        routePath: '/effort/:slug',
        world: BUNDLED_WORLD,
      },
    );

    const panel = await screen.findByTestId(TEST_IDS.EFFORT_DETAIL_RESOLVED_PANEL);
    expect(panel.textContent).toContain('Effective Resolution');
    expect(screen.queryByTestId(TEST_IDS.EFFORT_DETAIL_UNSUPPORTED_TAB_NOTICE)).toBeNull();

    const toggleBtn = screen.getByTestId(TEST_IDS.L3_EFFORT_SHOW_RESOLVED);
    fireEvent.click(toggleBtn);

    await waitFor(() => {
      expect(screen.queryByTestId(TEST_IDS.EFFORT_DETAIL_RESOLVED_PANEL)).toBeNull();
    });
    expect(host.getLocation().search).toBe('');
  });

  it('starts in definition view on ?tab=definition and syncs ?tab=resolved when toggled on', async () => {
    host = await renderWithPlaygroundHost(
      <>
        <EffortDetailPage />
        <SecondaryNav />
      </>,
      {
        route: '/effort/burpee?tab=definition',
        routePath: '/effort/:slug',
        world: BUNDLED_WORLD,
      },
    );

    await waitFor(() => {
      expect(screen.getByTestId(TEST_IDS.EFFORT_DETAIL_LABEL).textContent).toBe('Burpee');
    });
    expect(screen.queryByTestId(TEST_IDS.EFFORT_DETAIL_RESOLVED_PANEL)).toBeNull();
    expect(screen.queryByTestId(TEST_IDS.EFFORT_DETAIL_UNSUPPORTED_TAB_NOTICE)).toBeNull();

    fireEvent.click(screen.getByTestId(TEST_IDS.L3_EFFORT_SHOW_RESOLVED));

    await waitFor(() => {
      expect(screen.getByTestId(TEST_IDS.EFFORT_DETAIL_RESOLVED_PANEL)).toBeTruthy();
    });
    expect(host.getLocation().search).toBe('?tab=resolved');
  });

  it('renders an unsupported-tab alert on ?tab=history and lets the user switch to resolved', async () => {
    host = await renderWithPlaygroundHost(
      <>
        <EffortDetailPage />
        <SecondaryNav />
      </>,
      {
        route: '/effort/burpee?tab=history',
        routePath: '/effort/:slug',
        world: BUNDLED_WORLD,
      },
    );

    const notice = await screen.findByTestId(TEST_IDS.EFFORT_DETAIL_UNSUPPORTED_TAB_NOTICE);
    expect(notice.getAttribute('role')).toBe('alert');
    expect(notice.textContent).toContain('history');
    expect(notice.textContent).toContain('definition');
    expect(notice.textContent).toContain('resolved');
    expect(screen.getByTestId(TEST_IDS.EFFORT_DETAIL_LABEL).textContent).toBe('Burpee');
    expect(screen.queryByTestId(TEST_IDS.EFFORT_DETAIL_RESOLVED_PANEL)).toBeNull();

    fireEvent.click(within(notice).getByRole('button', { name: 'Show Resolved' }));

    await waitFor(() => {
      expect(screen.queryByTestId(TEST_IDS.EFFORT_DETAIL_UNSUPPORTED_TAB_NOTICE)).toBeNull();
      expect(screen.getByTestId(TEST_IDS.EFFORT_DETAIL_RESOLVED_PANEL)).toBeTruthy();
    });
    expect(host.getLocation().search).toBe('?tab=resolved');
  });

  it('dismisses the unsupported-tab notice and clears ?tab= from the URL', async () => {
    host = await renderWithPlaygroundHost(
      <>
        <EffortDetailPage />
        <SecondaryNav />
      </>,
      {
        route: '/effort/burpee?tab=history',
        routePath: '/effort/:slug',
        world: BUNDLED_WORLD,
      },
    );

    const notice = await screen.findByTestId(TEST_IDS.EFFORT_DETAIL_UNSUPPORTED_TAB_NOTICE);
    fireEvent.click(within(notice).getByRole('button', { name: 'Dismiss' }));

    await waitFor(() => {
      expect(screen.queryByTestId(TEST_IDS.EFFORT_DETAIL_UNSUPPORTED_TAB_NOTICE)).toBeNull();
    });
    expect(host.getLocation().search).toBe('');
  });

  it('forwards route modifier query params to EffortResolver in resolved view', async () => {
    host = await renderWithPlaygroundHost(
      <>
        <EffortDetailPage />
        <SecondaryNav />
      </>,
      {
        route: '/effort/burpee?tab=resolved&speed=6mph',
        routePath: '/effort/:slug',
        world: BUNDLED_WORLD,
      },
    );

    const panel = await screen.findByTestId(TEST_IDS.EFFORT_DETAIL_RESOLVED_PANEL);
    expect(panel.textContent).toContain('speed: 6mph');
  });
});
