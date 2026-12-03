import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, screen, waitFor } from '@testing-library/react';
import { renderWithPlaygroundHost, type PlaygroundRenderResult } from '@/testing/host';
import { TEST_IDS } from '@/lib/testIds';
import { useRouteView } from '../lib/useRouteView';
import { NotebookDatePage } from './NotebookDatePage';

function RouteViewTitleProbe() {
  const view = useRouteView();
  return <div data-testid="route-view-title-probe">{view.workout.name}</div>;
}

describe('WW-101 reactive notebook breadcrumbs across useRouteView and NotebookDatePage', () => {
  const activeHosts: PlaygroundRenderResult[] = [];

  afterEach(async () => {
    cleanup();
    for (const h of activeHosts.splice(0)) {
      await h.cleanup();
    }
  });

  it('hydrates stored acronym title on cold load and updates reactively on notebook rename', async () => {
    const host = await renderWithPlaygroundHost(
      <RouteViewTitleProbe />,
      {
        route: '/notebook/qa-strength',
        world: {
          notes: [
            {
              id: 'notebook/qa-strength',
              title: 'QA Strength',
              rawContent: '---\ndescription: ""\nicon: "📓"\n---\n\n# QA Strength\n',
              type: 'note',
              notebookId: 'notebook/qa-strength',
              seedOrigin: 'user',
            },
          ],
        },
      },
    );
    activeHosts.push(host);

    await waitFor(() => {
      expect(screen.getByTestId('route-view-title-probe').textContent).toBe('QA Strength');
    });

    await act(async () => {
      await host.notebookService.update('notebook/qa-strength', { name: 'QA Strength — W4 Deload' });
    });

    await waitFor(() => {
      expect(screen.getByTestId('route-view-title-probe').textContent).toBe('QA Strength — W4 Deload');
    });
  });

  it('renders resolved notebook title in NotebookDatePage parent breadcrumb & subtitle and updates on rename', async () => {
    const host = await renderWithPlaygroundHost(
      <NotebookDatePage slug="qa-strength" date="2099-07-01" theme="light" />,
      {
        route: '/notebook/qa-strength/2099-07-01',
        world: {
          notes: [
            {
              id: 'notebook/qa-strength',
              title: 'QA Strength',
              rawContent: '---\ndescription: ""\nicon: "📓"\n---\n\n# QA Strength\n',
              type: 'note',
              notebookId: 'notebook/qa-strength',
              seedOrigin: 'user',
            },
          ],
        },
      },
    );
    activeHosts.push(host);

    await waitFor(() => {
      const parentLink = screen.getByTestId(TEST_IDS.PAGE_HEADER_PARENT_BREADCRUMB);
      expect(parentLink.textContent).toContain('QA Strength');
      expect(parentLink.getAttribute('href')).toBe('/notebook/qa-strength');
    });
    expect(document.body.textContent).toContain('QA Strength');

    await act(async () => {
      await host.notebookService.update('notebook/qa-strength', { name: 'QA Strength — Phase 2' });
    });

    await waitFor(() => {
      expect(screen.getByTestId(TEST_IDS.PAGE_HEADER_PARENT_BREADCRUMB).textContent).toContain(
        'QA Strength — Phase 2',
      );
    });
  });
});
