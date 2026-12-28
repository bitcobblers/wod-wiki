import { describe, expect, it } from 'vitest';
import type { Note } from '@bitcobblers/wod-wiki-core';
import {
  QueryService,
  type EffortQueryStore,
  type EventStore,
  type IEffort,
} from '../../src/QueryService';

const noopEventStore: EventStore = {
  getEventsByTimeRange: async () => [],
  getEventsByResult: async () => [],
  getEventsForNote: async () => [],
  getEventsByContent: async () => [],
  scanAll: async () => [],
  appendEvents: async () => {},
  finalizeSummaries: async () => {},
  deleteEvents: async () => {},
};

const sampleEfforts: IEffort[] = [
  {
    id: 'effort-kb-swing',
    slug: 'kettlebell-swing',
    label: 'Kettlebell Swing',
    aliases: ['kb swing'],
    baseAttributes: { met: 9.8, discipline: 'weightlifting', intensityTier: 'high' },
    registrySource: 'bundled',
  } as IEffort,
  {
    id: 'effort-burpee',
    slug: 'burpee',
    label: 'Burpee',
    aliases: [],
    baseAttributes: { met: 8.0, discipline: 'gymnastics', intensityTier: 'high' },
    registrySource: 'bundled',
  } as IEffort,
];

const sampleEquipment: Note[] = [
  {
    id: 'equipment/kettlebell',
    title: 'Kettlebell',
    type: 'equipment',
    notebookId: 'notebook/equipment',
    rawContent: '---\nslug: kettlebell\nlabel: Kettlebell\naliases:\n  - kb\n---\n',
    tags: [],
    createdAt: 0,
    updatedAt: 0,
  } as unknown as Note,
  {
    id: 'equipment/barbell',
    title: 'Barbell',
    type: 'equipment',
    notebookId: 'notebook/equipment',
    rawContent: '---\nslug: barbell\nlabel: Barbell\n---\n',
    tags: [],
    createdAt: 0,
    updatedAt: 0,
  } as unknown as Note,
];

function makeService(): QueryService {
  const effortStore: EffortQueryStore = { getAllEfforts: async () => sampleEfforts };
  return new QueryService(
    noopEventStore,
    {
      getAllNotes: async () => sampleEquipment,
      getNoteIdsForTag: async () => new Set<string>(),
      getNoteTagLabels: async () => [],
    },
    { getAllBlocks: async () => [] },
    effortStore,
  );
}

describe('WW-362 / WW-363 — catalog text filters must ignore trailing punctuation', () => {
  it('WW-362: :effort{text:"KeTtlEbEll!!"} matches kettlebell-swing (case-insensitive, punctuation-tolerant)', async () => {
    const service = makeService();
    const baseline = await service.runQuery(':effort{text:"KeTtlEbEll"}');
    expect(baseline.find?.efforts?.map((e) => e.slug)).toEqual(['kettlebell-swing']);

    const punctuated = await service.runQuery(':effort{text:"KeTtlEbEll!!"}');
    expect(punctuated.find?.efforts?.map((e) => e.slug)).toEqual(['kettlebell-swing']);
  });

  it('WW-363: :equipment{text:"Kettlebell???"} matches kettlebell (case-insensitive, punctuation-tolerant)', async () => {
    const service = makeService();
    const baseline = await service.runQuery(':equipment{text:"Kettlebell"}');
    expect(baseline.find?.notes?.map((n) => n.id)).toEqual(['equipment/kettlebell']);

    const punctuated = await service.runQuery(':equipment{text:"Kettlebell???"}');
    expect(punctuated.find?.notes?.map((n) => n.id)).toEqual(['equipment/kettlebell']);
  });
});
