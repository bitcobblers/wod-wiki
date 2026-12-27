import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { EditorView } from '@codemirror/view';
import { resetToastDedupeForTests } from '@bitcobblers/wod-wiki-ui/primitives';
import * as toastModule from '@/hooks/use-toast';
import { TEST_IDS } from '@/lib/testIds';
import { renderWithPlaygroundHost, type PlaygroundRenderResult } from '@/testing/host';
import { EquipmentDetailPage } from '../../app/pages/EquipmentDetailPage';

describe('WW-336: /equipment/new partial YAML frontmatter single-attempt creation', () => {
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

  it('creates custom equipment from partial YAML frontmatter (title only) without sequential slug/label/id errors', async () => {
    host = await renderWithPlaygroundHost(<EquipmentDetailPage />, {
      route: '/equipment/new',
      routePath: '/equipment/:slug',
    });

    const createBtn = await screen.findByTestId(TEST_IDS.EQUIPMENT_CREATE_BTN);
    const cmContent = host.rendered.container.querySelector('.cm-content') as HTMLElement | null;
    expect(cmContent).not.toBeNull();

    const view = EditorView.findFromDOM(cmContent!);
    expect(view).not.toBeNull();
    view!.dispatch({
      changes: {
        from: 0,
        to: view!.state.doc.length,
        insert: [
          '---',
          'title: QA Sandbag 2099',
          'type: sandbag',
          'tags:',
          '  - conditioning',
          '---',
          'Heavy sandbag for carries.',
        ].join('\n'),
      },
    });

    fireEvent.click(createBtn);

    await waitFor(() => {
      expect(host!.getLocation().pathname).toBe('/equipment/qa-sandbag-2099');
    });
  });
});
