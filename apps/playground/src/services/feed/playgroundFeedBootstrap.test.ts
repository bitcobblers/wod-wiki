import { beforeEach, describe, expect, it } from 'bun:test';
import { compileSeedRow } from '../../../../../packages/tools/src/seedbuild/compiler';
import { isNoteEditable, type Note } from '@bitcobblers/wod-wiki-core';
import { notebooksOfItem, notebookOriginOfItem } from '@bitcobblers/wod-wiki-wql';
import { seedMetaKey } from '@/types/seed';
import { InMemoryFeedStorage } from './FeedImportStorage';
import { CountingFeedSource } from './InMemoryFeedSource';
import { feedFixture as fixture } from './feedFixture';
import { type FeedSourceSpec } from './feedSync';
import { resetFeedReadinessForTest, startFeedBootstrap } from './feedReadiness';
import {
  getFeedOfflinePolicy,
  isFeedAutoSync,
  isFeedSubscribed,
  resetFeedSubscriptionsForTest,
  setFeedAutoSync,
  setFeedSubscribed,
} from './feedSubscriptions';
import {
  ensurePlaygroundDefaultSubscriptions,
  PLAYGROUND_DEFAULT_SAMPLE_FEED_IDS,
} from './playgroundFeedBootstrap';

function makeSpec(
  source: FeedSourceSpec['source'],
  id: string,
  embeddedVersion = 0,
  autoImport = false,
): FeedSourceSpec {
  return {
    source,
    id,
    label: id,
    url: `https://feed.test/${id}/`,
    embeddedVersion,
    autoImport,
  };
}

describe('Candidate 04 — Read-only defaults primitives & pre-subscribed Playground guide/sample Feeds', () => {
  beforeEach(() => {
    localStorage.clear();
    resetFeedSubscriptionsForTest();
    resetFeedReadinessForTest();
  });

  it('keeps default sample feeds empty on first load while keeping optional community Feeds opt-in', async () => {
    const storage = new InMemoryFeedStorage();
    const coreSource = new CountingFeedSource(
      fixture([compileSeedRow('markdown/canvas/guide/start.md', '# Guide Start')], 1, 'canvas'),
    );
    const yogaSamples = new CountingFeedSource(
      fixture(
        [compileSeedRow('markdown/notebooks/yoga/flow.md', '# Morning Flow\n\n```time\n5:00 Mobility\n```')],
        1,
        'notebook.yoga',
      ),
    );
    const optionalCrossfit = new CountingFeedSource(
      fixture(
        [compileSeedRow('markdown/notebooks/crossfit-girls/fran.md', '# Fran\n\n```time\n21-15-9 Thrusters\n```')],
        1,
        'notebook.crossfit-girls',
      ),
    );

    const sources: FeedSourceSpec[] = [
      makeSpec(coreSource, 'core', 1, true),
      makeSpec(yogaSamples, 'sport-yoga', 0, false),
      makeSpec(optionalCrossfit, 'sport-crossfit', 0, false),
    ];

    expect(PLAYGROUND_DEFAULT_SAMPLE_FEED_IDS).toEqual([]);

    await startFeedBootstrap({ sources, storage, isEnabled: () => true });

    // Core is pre-subscribed and auto-imported on first boot; optional community feeds remain unsubscribed and untouched
    expect(isFeedSubscribed('core')).toBe(true);
    expect((await storage.getSeedMeta(seedMetaKey('core')))?.seedVersion).toBe(1);
    expect(isFeedSubscribed('sport-yoga')).toBe(false);
    expect(isFeedSubscribed('sport-crossfit')).toBe(false);
    expect(await storage.getSeedMeta(seedMetaKey('sport-yoga'))).toBeUndefined();
    expect(await storage.getSeedMeta(seedMetaKey('sport-crossfit'))).toBeUndefined();

    // Explicit defaultFeedIds seeds subscribed + autoSync + index-only on first call
    const seeded = ensurePlaygroundDefaultSubscriptions(sources, ['sport-yoga']);
    expect(seeded).toEqual(['sport-yoga']);
    expect(isFeedSubscribed('sport-yoga')).toBe(true);
    expect(isFeedAutoSync('sport-yoga')).toBe(true);
    expect(getFeedOfflinePolicy('sport-yoga')).toBe('index-only');

    // User explicitly unsubscribes sport-yoga and disables autoSync -> respected on subsequent calls
    setFeedSubscribed('sport-yoga', false);
    setFeedAutoSync('sport-yoga', false);

    expect(ensurePlaygroundDefaultSubscriptions(sources, ['sport-yoga'])).toEqual([]);
    expect(isFeedSubscribed('sport-yoga')).toBe(false);
    expect(isFeedAutoSync('sport-yoga')).toBe(false);
  });

  it('exposes bundled core Effort and Equipment primitives inside read-only notebook/defaults', () => {
    const coreEffort: Note = {
      id: 'seed-thruster',
      title: 'Thruster',
      rawContent: '---\nslug: thruster\n---\n',
      sourceRevision: 1,
      blocks: {},
      createdAt: 1,
      sourceId: 'efforts',
      sourcePath: 'markdown/efforts/weightlifting/thruster.md',
      seedOrigin: 'seed',
      feedOrigin: 'feed',
      feedSourceId: 'core',
    };

    const memberships = notebooksOfItem(coreEffort);
    expect(memberships).toContain('notebook/efforts');
    expect(memberships).toContain('notebook/defaults');
    expect(isNoteEditable(coreEffort, notebookOriginOfItem(coreEffort), 'notebook/defaults')).toBe(false);
  });
});
