import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { EditorView } from '@codemirror/view';
import { resetToastDedupeForTests } from '@bitcobblers/wod-wiki-ui/primitives';
import * as toastModule from '@/hooks/use-toast';
import { renderWithPlaygroundHost, type PlaygroundRenderResult } from '@/testing/host';
import { EffortDetailPage } from '../../app/pages/EffortDetailPage';

describe('WW-323: /effort/new single-attempt title-only draft creation', () => {
  let host: PlaygroundRenderResult | null = null;

  afterEach(async () => {
    vi.restoreAllMocks();
    toastModule.dismissToast();
    resetToastDedupeForTests();
    cleanup();
    if (host) {
      await host.cleanup();
      host = null;
    }
  });

  it('creates a custom effort from a title-only draft without requiring manual YAML frontmatter delimiters', async () => {
    host = await renderWithPlaygroundHost(<EffortDetailPage />, {
      route: '/effort/new',
      routePath: '/effort/:slug',
    });

    const createBtn = await screen.findByTestId('effort-create-btn');
    const cmContent = host.rendered.container.querySelector('.cm-content') as HTMLElement | null;
    expect(cmContent).not.toBeNull();

    const view = EditorView.findFromDOM(cmContent!);
    expect(view).not.toBeNull();
    view!.dispatch({
      changes: { from: 0, to: view!.state.doc.length, insert: 'QADogfood Effort 2099-08-01' },
    });

    fireEvent.click(createBtn);

    await waitFor(() => {
      expect(host!.getLocation().pathname).not.toBe('/effort/new');
    });
  });
});
