import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { commitReferenceNote } from '@/repositories/referenceNotes';
import { TEST_IDS } from '@/lib/testIds';
import { renderWithPlaygroundHost, type PlaygroundRenderResult } from '@/testing/host';
import { writeCreateDraft, clearCreateDraft, readCreateDraft } from '../../hooks/usePropertyNote';
import { SecondaryNav } from '../../nav/SecondaryNav';
import { EquipmentDetailPage } from '../EquipmentDetailPage';

describe('EquipmentDetailPage — custom deletion & create-mode draft lifecycle (WW-183, WW-180)', () => {
  let host: PlaygroundRenderResult | null = null;

  afterEach(async () => {
    clearCreateDraft('equipment', 'qa-draft-eq');
    if (host) {
      await host.cleanup();
      cleanup();
      host = null;
    }
  });

  it('WW-183: hides Delete on bundled equipment and deletes user custom equipment after confirmation', async () => {
    host = await renderWithPlaygroundHost(
      <>
        <EquipmentDetailPage />
        <SecondaryNav />
      </>,
      {
        route: '/equipment/kettlebell',
        routePath: '/equipment/:slug',
        world: {
          propertyNotes: [
            {
              kind: 'equipment',
              slug: 'kettlebell',
              label: 'Kettlebell',
              seedOrigin: 'seed',
            },
          ],
        },
      },
    );

    await waitFor(() => {
      expect(screen.getByTestId(TEST_IDS.EQUIPMENT_DETAIL_SOURCE).textContent).toBe('Bundled');
    });
    expect(screen.queryByTestId(TEST_IDS.EQUIPMENT_DETAIL_DELETE_BTN)).toBeNull();

    await commitReferenceNote({
      kind: 'equipment',
      slug: 'sandbag-carry',
      title: 'Sandbag Carry',
      expectedSourceRevision: 0,
      rawContent: [
        '---',
        'type: equipment',
        'id: equipment-user-sandbag-carry',
        'slug: sandbag-carry',
        'label: Sandbag Carry',
        'registrySource: user',
        '---',
        '# Sandbag Carry',
      ].join('\n'),
    });
    await host.cleanup();
    cleanup();

    host = await renderWithPlaygroundHost(
      <>
        <EquipmentDetailPage />
        <SecondaryNav />
      </>,
      {
        storage: host.storage,
        route: '/equipment/sandbag-carry',
        routePath: '/equipment/:slug',
      },
    );

    const deleteBtn = await screen.findByTestId(TEST_IDS.EQUIPMENT_DETAIL_DELETE_BTN);
    const header = document.querySelector('[data-page-sticky-boundary="true"]') as HTMLElement;
    expect(within(header).queryByTestId(TEST_IDS.EQUIPMENT_DETAIL_DELETE_BTN)).toBeNull();

    fireEvent.click(deleteBtn);
    expect(await screen.findByTestId('equipment-delete-dialog')).toBeTruthy();
    fireEvent.click(screen.getByTestId('equipment-delete-confirm'));

    await waitFor(() => {
      expect(host!.getLocation().pathname).toBe('/equipment');
    });
    expect(await host.storageService.getEquipment('sandbag-carry')).toBeUndefined();
    expect(await host.storageService.getNote('equipment/sandbag-carry')).toBeUndefined();
  });

  it('WW-180: restores create-mode draft across remount, shows Unsaved draft badge, and clears on Cancel', async () => {
    const savedDraft = [
      '---',
      'id: equipment-user-qa-draft-eq',
      'slug: qa-draft-eq',
      'label: QA Draft Eq',
      'registrySource: user',
      '---',
      '',
      'QA create-mode draft survival test',
    ].join('\n');
    writeCreateDraft('equipment', 'qa-draft-eq', savedDraft);

    host = await renderWithPlaygroundHost(
      <EquipmentDetailPage />,
      {
        route: '/equipment/qa-draft-eq?mode=create',
        routePath: '/equipment/:slug',
      },
    );

    const editorRoot = await screen.findByTestId('equipment-create-editor');
    expect(editorRoot.textContent).toContain('QA create-mode draft survival test');
    expect(screen.getByTestId('create-draft-unsaved-badge')).toBeTruthy();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    });
    expect(readCreateDraft('equipment', 'qa-draft-eq')).toBeNull();
  });
});
