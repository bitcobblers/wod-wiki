import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import {
  listScopedPropertyOverrides,
  saveScopedPropertyOverride,
} from '@bitcobblers/wod-wiki-engine';
import { commitReferenceNote } from '@/repositories/referenceNotes';
import { TEST_IDS } from '@/lib/testIds';
import { renderWithPlaygroundHost, type PlaygroundRenderResult } from '@/testing/host';
import { SecondaryNav } from '../../nav/SecondaryNav';
import { EffortDetailPage } from '../EffortDetailPage';

describe('EffortDetailPage — header cleanup, parent breadcrumb & L3 deletion (#719)', () => {
  let host: PlaygroundRenderResult | null = null;

  afterEach(async () => {
    if (host) {
      await host.cleanup();
      cleanup();
      host = null;
    }
  });

  it('renders < Efforts parent breadcrumb, strips S3 buttons from sticky header, and hides Delete on bundled efforts', async () => {
    host = await renderWithPlaygroundHost(
      <>
        <EffortDetailPage />
        <SecondaryNav />
      </>,
      {
        route: '/effort/burpee',
        routePath: '/effort/:slug',
        world: {
          propertyNotes: [
            {
              kind: 'effort',
              slug: 'burpee',
              label: 'Burpee',
              baseAttributes: { met: 8 },
              seedOrigin: 'seed',
            },
          ],
        },
      },
    );

    await waitFor(() => {
      expect(screen.getByTestId(TEST_IDS.EFFORT_DETAIL_SOURCE).textContent).toBe('Bundled');
    });

    // Guaranteed < Efforts parent breadcrumb inside sticky header
    const header = document.querySelector('[data-page-sticky-boundary="true"]') as HTMLElement;
    expect(header).toBeTruthy();
    const breadcrumb = within(header).getByTestId(TEST_IDS.PAGE_HEADER_PARENT_BREADCRUMB);
    expect(breadcrumb.getAttribute('href')).toBe('/efforts');
    expect(breadcrumb.textContent).toContain('Efforts');

    // No standalone S3 Override/Clone/Delete buttons in sticky header
    expect(within(header).queryByRole('button', { name: /Override/i })).toBeNull();
    expect(within(header).queryByRole('button', { name: /Clone/i })).toBeNull();
    expect(within(header).queryByRole('button', { name: /Delete/i })).toBeNull();

    // Bundled actions live in L3; Delete is hidden on bundled efforts
    expect(screen.getByTestId(TEST_IDS.L3_EFFORT_OVERRIDE)).toBeTruthy();
    expect(screen.getByTestId(TEST_IDS.EFFORT_DETAIL_CLONE_BTN)).toBeTruthy();
    expect(screen.queryByTestId(TEST_IDS.EFFORT_DETAIL_DELETE_BTN)).toBeNull();
  });

  it('deletes a user custom effort from L3 danger action after confirmation and navigates back to /efforts', async () => {
    host = await renderWithPlaygroundHost(
      <>
        <EffortDetailPage />
        <SecondaryNav />
      </>,
      {
        route: '/effort/burpee',
        routePath: '/effort/:slug',
      },
    );

    await commitReferenceNote({
      kind: 'effort',
      slug: 'atlas-carry',
      title: 'Atlas Carry',
      expectedSourceRevision: 0,
      rawContent: [
        '---',
        'id: effort-user-atlas-carry',
        'slug: atlas-carry',
        'label: Atlas Carry',
        'baseAttributes:',
        '  met: 8.5',
        'registrySource: user',
        '---',
        '# Atlas Carry',
      ].join('\n'),
    });
    await host.cleanup();
    cleanup();

    host = await renderWithPlaygroundHost(
      <>
        <EffortDetailPage />
        <SecondaryNav />
      </>,
      {
        storage: host.storage,
        route: '/effort/atlas-carry',
        routePath: '/effort/:slug',
      },
    );

    const deleteBtn = await screen.findByTestId(TEST_IDS.EFFORT_DETAIL_DELETE_BTN);
    expect(deleteBtn).toBeTruthy();

    // Delete lives in L3, not the sticky header
    const header = document.querySelector('[data-page-sticky-boundary="true"]') as HTMLElement;
    expect(within(header).queryByTestId(TEST_IDS.EFFORT_DETAIL_DELETE_BTN)).toBeNull();

    fireEvent.click(deleteBtn);
    const dialog = await screen.findByTestId('effort-delete-dialog');
    expect(dialog).toBeTruthy();

    fireEvent.click(screen.getByTestId('effort-delete-confirm'));

    await waitFor(() => {
      expect(host!.getLocation().pathname).toBe('/efforts');
    });
    expect(await host.storageService.getEffort('atlas-carry')).toBeUndefined();
    expect(await host.storageService.getNote('effort/atlas-carry')).toBeUndefined();
  });

  it('WW-226: deleting a custom effort with an active Personal Runtime override removes both effort and override across reload', async () => {
    host = await renderWithPlaygroundHost(
      <>
        <EffortDetailPage />
        <SecondaryNav />
      </>,
      {
        route: '/effort/burpee',
        routePath: '/effort/:slug',
      },
    );

    await commitReferenceNote({
      kind: 'effort',
      slug: 'zercher-carry',
      title: 'Zercher Carry',
      expectedSourceRevision: 0,
      rawContent: [
        '---',
        'id: effort-user-zercher-carry',
        'slug: zercher-carry',
        'label: Zercher Carry',
        'baseAttributes:',
        '  met: 8.5',
        'registrySource: user',
        '---',
        '# Zercher Carry',
      ].join('\n'),
    });

    await saveScopedPropertyOverride(host.storage, {
      targetNotebookId: 'notebook/custom',
      kind: 'effort',
      slug: 'zercher-carry',
      title: 'Zercher Carry',
      rawContent: [
        '---',
        'id: effort-user-zercher-carry',
        'slug: zercher-carry',
        'label: Zercher Carry',
        'baseAttributes:',
        '  met: 10.5',
        '---',
        '# Zercher Carry Override',
      ].join('\n'),
    });

    const sharedStorage = host.storage;
    await host.cleanup();
    cleanup();

    host = await renderWithPlaygroundHost(
      <>
        <EffortDetailPage />
        <SecondaryNav />
      </>,
      {
        storage: sharedStorage,
        route: '/effort/zercher-carry',
        routePath: '/effort/:slug',
      },
    );

    const deleteBtn = await screen.findByTestId(TEST_IDS.EFFORT_DETAIL_DELETE_BTN);
    fireEvent.click(deleteBtn);
    await screen.findByTestId('effort-delete-dialog');
    fireEvent.click(screen.getByTestId('effort-delete-confirm'));

    await waitFor(() => {
      expect(host!.getLocation().pathname).toBe('/efforts');
    });

    expect(await host.storageService.getEffort('zercher-carry')).toBeUndefined();
    expect(await host.storageService.getNote('effort/zercher-carry')).toBeUndefined();
    expect(await host.storageService.getNote('override/custom/effort/zercher-carry')).toBeUndefined();
    expect(
      await listScopedPropertyOverrides(host.storage, { kind: 'effort', slug: 'zercher-carry' }),
    ).toHaveLength(0);

    // Simulate reload on /effort/zercher-carry -> must render not-found, not resurrect
    await host.cleanup();
    cleanup();
    host = await renderWithPlaygroundHost(
      <>
        <EffortDetailPage />
        <SecondaryNav />
      </>,
      {
        storage: sharedStorage,
        route: '/effort/zercher-carry',
        routePath: '/effort/:slug',
      },
    );
    expect(await screen.findByTestId(TEST_IDS.EFFORT_NOT_FOUND)).toBeTruthy();
  });

  it('WW-175: EffortDetailPage PropertyOverrideSheet activates Personal Runtime override, shows Active + Remove on reopen, and reverts to Bundled on remove', async () => {
    host = await renderWithPlaygroundHost(
      <>
        <EffortDetailPage />
        <SecondaryNav />
      </>,
      {
        route: '/effort/burpee',
        routePath: '/effort/:slug',
        world: {
          propertyNotes: [
            {
              kind: 'effort',
              slug: 'burpee',
              label: 'Burpee',
              baseAttributes: { met: 8 },
              seedOrigin: 'seed',
            },
          ],
        },
      },
    );

    await waitFor(() => {
      expect(screen.getByTestId(TEST_IDS.EFFORT_DETAIL_SOURCE).textContent).toBe('Bundled');
    });

    fireEvent.click(screen.getByTestId(TEST_IDS.L3_EFFORT_OVERRIDE));
    const customRow = await screen.findByTestId('override-target-notebook/custom');
    fireEvent.click(customRow);

    await waitFor(async () => {
      expect(
        await listScopedPropertyOverrides(host!.storage, {
          notebookId: 'notebook/custom',
          kind: 'effort',
          slug: 'burpee',
        }),
      ).toHaveLength(1);
    });

    await waitFor(() => {
      expect(screen.getByTestId(TEST_IDS.EFFORT_DETAIL_SOURCE).textContent).toBe('Custom');
    });

    // Reopen sheet -> Update override badge and Remove button must be visible for Global Override
    fireEvent.click(screen.getByTestId(TEST_IDS.L3_EFFORT_OVERRIDE));
    await waitFor(() => {
      expect(screen.getByTestId('override-target-notebook/custom').textContent).toContain('Update override');
      expect(screen.getByTestId('override-remove-notebook/custom')).toBeTruthy();
    });

    fireEvent.click(screen.getByTestId('override-remove-notebook/custom'));

    await waitFor(() => {
      expect(screen.getByTestId(TEST_IDS.EFFORT_DETAIL_SOURCE).textContent).toBe('Bundled');
    });
    expect(
      await listScopedPropertyOverrides(host.storage, { kind: 'effort', slug: 'burpee' }),
    ).toHaveLength(0);
    expect((await host.storageService.getEffort('burpee'))?.registrySource).toBe('bundled');
  });

  it('WW-226: deleting a bundled effort with an active Personal Runtime override only removes the override and keeps the bundled effort', async () => {
    host = await renderWithPlaygroundHost(
      <>
        <EffortDetailPage />
        <SecondaryNav />
      </>,
      {
        route: '/effort/burpee',
        routePath: '/effort/:slug',
        world: {
          propertyNotes: [
            {
              kind: 'effort',
              slug: 'burpee',
              label: 'Burpee',
              baseAttributes: { met: 8 },
              seedOrigin: 'seed',
            },
          ],
        },
      },
    );

    await waitFor(() => {
      expect(screen.getByTestId(TEST_IDS.EFFORT_DETAIL_SOURCE).textContent).toBe('Bundled');
    });

    fireEvent.click(screen.getByTestId(TEST_IDS.L3_EFFORT_OVERRIDE));
    fireEvent.click(await screen.findByTestId('override-target-notebook/custom'));

    const deleteBtn = await screen.findByTestId(TEST_IDS.EFFORT_DETAIL_DELETE_BTN);
    fireEvent.click(deleteBtn);
    await screen.findByTestId('effort-delete-dialog');
    fireEvent.click(screen.getByTestId('effort-delete-confirm'));

    await waitFor(() => {
      expect(screen.getByTestId(TEST_IDS.EFFORT_DETAIL_SOURCE).textContent).toBe('Bundled');
      expect(host!.getLocation().pathname).toBe('/effort/burpee');
    });

    expect((await host.storageService.getEffort('burpee'))?.registrySource).toBe('bundled');
    expect(await host.storageService.getNote(host.world.notes[0]!.id)).toBeDefined();
    expect(await host.storageService.getNote('override/custom/effort/burpee')).toBeUndefined();
    expect(
      await listScopedPropertyOverrides(host.storage, { kind: 'effort', slug: 'burpee' }),
    ).toHaveLength(0);
  });

  it('WW-235: removing personal override on a WebMCP-upserted custom effort preserves the effort definition and hides Revert on single-layer custom effort', async () => {
    const customDoc = [
      '---',
      'slug: qa-probe-ww175b',
      'label: QA Probe WW175b',
      'baseAttributes:',
      '  met: 9.0',
      '---',
      '# QA Probe WW175b',
    ].join('\n');

    host = await renderWithPlaygroundHost(
      <>
        <EffortDetailPage />
        <SecondaryNav />
      </>,
      {
        route: '/effort/qa-probe-ww175b',
        routePath: '/effort/:slug',
      },
    );

    const { saveScopedPropertyOverride } = await import('@bitcobblers/wod-wiki-engine');
    await saveScopedPropertyOverride(host.storage, {
      targetNotebookId: 'notebook/custom',
      kind: 'effort',
      slug: 'qa-probe-ww175b',
      rawContent: customDoc,
    });

    const sharedStorage = host.storage;
    await host.cleanup();
    cleanup();

    host = await renderWithPlaygroundHost(
      <>
        <EffortDetailPage />
        <SecondaryNav />
      </>,
      {
        storage: sharedStorage,
        route: '/effort/qa-probe-ww175b',
        routePath: '/effort/:slug',
      },
    );

    await waitFor(() => {
      expect(screen.getByTestId(TEST_IDS.EFFORT_DETAIL_LABEL).textContent).toBe('QA Probe WW175b');
    });
    // Single-layer custom effort must NOT show "Revert this layer"
    expect(screen.queryByRole('button', { name: 'Revert this layer' })).toBeNull();

    fireEvent.click(screen.getByTestId(TEST_IDS.L3_EFFORT_OVERRIDE));
    const removeBtn = await screen.findByTestId('override-remove-notebook/custom');
    fireEvent.click(removeBtn);

    await waitFor(async () => {
      expect(
        await listScopedPropertyOverrides(sharedStorage, { kind: 'effort', slug: 'qa-probe-ww175b' }),
      ).toHaveLength(0);
    });

    // Reload /effort/qa-probe-ww175b -> effort definition must still exist and render!
    await host.cleanup();
    cleanup();

    host = await renderWithPlaygroundHost(
      <>
        <EffortDetailPage />
        <SecondaryNav />
      </>,
      {
        storage: sharedStorage,
        route: '/effort/qa-probe-ww175b',
        routePath: '/effort/:slug',
      },
    );

    await waitFor(() => {
      expect(screen.getByTestId(TEST_IDS.EFFORT_DETAIL_LABEL).textContent).toBe('QA Probe WW175b');
    });
    expect(screen.queryByTestId(TEST_IDS.EFFORT_NOT_FOUND)).toBeNull();
    expect(await host.storageService.getEffort('qa-probe-ww175b')).toBeDefined();
    expect(await host.storageService.getNote('effort/qa-probe-ww175b')).toBeDefined();
  });
});
