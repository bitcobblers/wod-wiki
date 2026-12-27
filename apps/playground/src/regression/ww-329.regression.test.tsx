import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import {
  GLOBAL_OVERRIDE_SCOPE,
  createUserNotebookLanding,
  listScopedPropertyOverrides,
  saveScopedPropertyOverride,
} from '@bitcobblers/wod-wiki-engine';
import { renderWithPlaygroundHost, type PlaygroundRenderResult } from '@/testing/host';
import { EffortDetailPage } from '../../app/pages/EffortDetailPage';

describe('WW-329: Revert this layer on Global Override at /effort/kettlebell-swing', () => {
  let host: PlaygroundRenderResult | null = null;

  afterEach(async () => {
    if (host) {
      await host.cleanup();
      cleanup();
      host = null;
    }
  });

  it('opens Revert Global Override confirmation dialog and removes the override when confirmed', async () => {
    host = await renderWithPlaygroundHost(<EffortDetailPage />, {
      route: '/effort/kettlebell-swing',
      routePath: '/effort/:slug',
      world: {
        propertyNotes: [
          {
            kind: 'effort',
            slug: 'kettlebell-swing',
            label: 'Kettlebell Swing',
            baseAttributes: { met: 8 },
            seedOrigin: 'seed',
          },
        ],
      },
    });

    await saveScopedPropertyOverride(host.storage, {
      targetNotebookId: GLOBAL_OVERRIDE_SCOPE,
      kind: 'effort',
      slug: 'kettlebell-swing',
      title: 'Kettlebell Swing',
      rawContent: [
        '---',
        'slug: kettlebell-swing',
        'label: Kettlebell Swing',
        'baseAttributes:',
        '  met: 9',
        '---',
        'Global override notes.',
      ].join('\n'),
    });

    const sharedStorage = host.storage;
    await host.cleanup();
    cleanup();

    host = await renderWithPlaygroundHost(<EffortDetailPage />, {
      storage: sharedStorage,
      route: '/effort/kettlebell-swing',
      routePath: '/effort/:slug',
    });

    const revertButton = await screen.findByRole('button', { name: 'Revert this layer' });
    fireEvent.click(revertButton);

    const dialog = await screen.findByTestId('effort-delete-dialog');
    expect(dialog.textContent).toContain('Revert Global Override?');

    const confirmButton = screen.getByTestId('effort-delete-confirm');
    fireEvent.click(confirmButton);

    await waitFor(async () => {
      const remaining = await listScopedPropertyOverrides(host!.storage, {
        kind: 'effort',
        slug: 'kettlebell-swing',
      });
      expect(remaining).toHaveLength(0);
    });
  });

  it('distinguishes Global vs Notebook save buttons in PropertyOverrideSheet and reverts after saving via sheet', async () => {
    host = await renderWithPlaygroundHost(<EffortDetailPage />, {
      route: '/effort/kettlebell-swing',
      routePath: '/effort/:slug',
      world: {
        propertyNotes: [
          {
            kind: 'effort',
            slug: 'kettlebell-swing',
            label: 'Kettlebell Swing',
            baseAttributes: { met: 8 },
            seedOrigin: 'seed',
          },
        ],
      },
    });
    await createUserNotebookLanding(host.storage, 'QA Overrides 2099');

    const openSheetBtn = await screen.findByRole('button', { name: /Override in notebook/i });
    fireEvent.click(openSheetBtn);

    const globalSaveBtn = await screen.findByRole('button', { name: 'Save global override' });
    const notebookSaveBtn = await screen.findByRole('button', { name: 'Save override in QA Overrides 2099' });
    expect(globalSaveBtn).toBeDefined();
    expect(notebookSaveBtn).toBeDefined();

    fireEvent.click(globalSaveBtn);

    const revertButton = await screen.findByRole('button', { name: 'Revert this layer' });
    fireEvent.click(revertButton);

    const dialog = await screen.findByTestId('effort-delete-dialog');
    expect(dialog.textContent).toContain('Revert Global Override?');

    fireEvent.click(screen.getByTestId('effort-delete-confirm'));

    await waitFor(async () => {
      const remaining = await listScopedPropertyOverrides(host!.storage, {
        kind: 'effort',
        slug: 'kettlebell-swing',
      });
      expect(remaining).toHaveLength(0);
    });
  });
});
