import { afterEach, describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { MetricType } from '@bitcobblers/wod-wiki-core';
import { EntityPeekDrawer } from '../../app/components/organisms/EntityPeekDrawer';
import { InMemoryStorage, storageService } from '@/services/storage';
import { TEST_IDS } from '@/lib/testIds';
import {
  hydratePlaygroundStorage,
  renderWithPlaygroundHost,
  type PlaygroundRenderResult,
} from '@/testing/host';

let host: PlaygroundRenderResult | null = null;

afterEach(async () => {
  if (host) {
    await host.cleanup();
    host = null;
  }
});

describe('WW-200 — EntityPeekDrawer compound split preview titles', () => {
  it('renders compound split row as "Thrusters and Pull-ups" instead of "And Pull Ups"', async () => {
    const t0 = 1_735_689_600_000;
    const backing = new InMemoryStorage();
    await hydratePlaygroundStorage(backing);

    const note = await storageService.saveNoteSource({
      noteId: 'note-ww200',
      rawContent: '# Compound Test WOD\n\n```time\n21 Thrusters (42.5kg) and Pull-ups\n```\n',
      expectedSourceRevision: 0,
      metadata: { title: 'Compound Test WOD', type: 'note' },
    });
    const wodBlock = Object.values(note.blocks).find((b) => b.kind === 'wod')!;
    await storageService.saveSession({
      id: 'res-ww200-peek',
      noteId: 'note-ww200',
      blockId: wodBlock.id,
      blockVersion: wodBlock.version,
      startTime: t0,
      endTime: t0 + 45_000,
      duration: 45_000,
      completed: true,
      status: 'completed',
      sessionDate: '2026-12-13',
      createdAt: t0 + 45_000,
    });
    await storageService.storage.readwrite('events').put({
      id: 'ev-ww200-1',
      resultId: 'res-ww200-peek',
      noteId: 'note-ww200',
      timestamp: t0 + 45_000,
      grain: 'event',
      outputType: 'segment',
      effortSlug: 'and-pull-ups',
      sourceBlockKey: 'seg-1',
      sourceStatementId: 1,
      stackLevel: 1,
      timeSpan: { started: t0, ended: t0 + 45_000 },
      metrics: [
        { type: MetricType.Effort, value: 'Thrusters', image: 'Thrusters', origin: 'parser', metadata: { effortSlug: 'thruster' } },
        { type: MetricType.Effort, value: 'and Pull-ups', image: 'and Pull-ups', origin: 'runtime', metadata: { effortSlug: 'and-pull-ups' } },
        { type: MetricType.Rep, value: 21, image: '21', origin: 'runtime' },
      ],
    });

    host = await renderWithPlaygroundHost(
      <EntityPeekDrawer
        target={{ kind: 'session', sessionId: 'res-ww200-peek' }}
        onClose={() => {}}
      />,
      { storage: backing, route: '/notes', routePath: '/notes' },
    );

    const drawer = await screen.findByTestId(TEST_IDS.ENTITY_PEEK_DRAWER);
    await waitFor(() => {
      expect(within(drawer).getByText('Thrusters and Pull-ups')).toBeTruthy();
    });
    expect(within(drawer).queryByText('And Pull Ups')).toBeNull();
  });
});
