// spec: e2e/specs/feeds/metadata-full-lazy-sync-and-versioning.md
import { createHash } from 'node:crypto';
import type { Page } from '@playwright/test';
import {
  SEED_SCHEMA,
  type FeedHeadManifest,
  type NotebookIndexDelta,
  type NotebookIndexMeta,
  type NotebookIndexPage,
  type SeedManifest,
  type SeedRecordRef,
  type SeedRow,
  type SeedStatementSummary,
} from '../../packages/engine/src/seed/contract';
import { compileSeedRow, seedNoteIdSync } from '../../packages/tools/src/seedbuild/compiler';
import { expect, openL3Surface, test, TEST_IDS } from '../fixtures/playgroundActor';
import { isIgnoredSpa404ConsoleMessage } from '../utils/console-filters';
import { getSessions } from '../utils/sessionsDb';

const HIDDEN_SYSTEM_NOTEBOOKS = [
  'defaults',
  'custom',
  'guides',
  'efforts',
  'equipment',
  'dashboards',
] as const;

interface V10NoteSpec {
  slug: string;
  title: string;
  markdown: string;
  tags: string[];
  efforts: string[];
  equipment: string[];
  timer: string;
  metrics: Array<{ type: string; value: number | string; unit?: string }>;
  titleV2?: string;
  markdownV2?: string;
  tagsV2?: string[];
}

interface V10NoteArtifact {
  slug: string;
  uuid: string;
  path: string;
  title: string;
  tags: string[];
  efforts: string[];
  equipment: string[];
  recordPathV1: string;
  rowV1: SeedRow;
  shaV1: string;
  refV1: SeedRecordRef;
  recordPathV2?: string;
  rowV2?: SeedRow;
  shaV2?: string;
  refV2?: SeedRecordRef;
}

interface MockV10FeedController {
  feedId: string;
  notebookId: string;
  notebookSlug: string;
  notes: V10NoteArtifact[];
  headFetches: string[];
  metaFetches: string[];
  pageFetches: string[];
  deltaFetches: string[];
  recordFetches: string[];
  chunkFetches: string[];
  setVersion(nextVersion: 1 | 2): void;
  setRecordOffline(uuid: string, offline: boolean): void;
}

function sha256Hex(content: string): string {
  return createHash('sha256').update(content).digest('hex');
}

function slugifyFeedId(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

async function mountMockV10Feed(
  page: Page,
  config: {
    baseUrl: string;
    name: string;
    notebookSlug: string;
    notebookLabel: string;
    notes: V10NoteSpec[];
  },
): Promise<MockV10FeedController> {
  const normalizedBase = config.baseUrl.endsWith('/') ? config.baseUrl : `${config.baseUrl}/`;
  const notebookId = `notebook.${config.notebookSlug}`;
  const builtAtV1 = '2026-12-01T00:00:00.000Z';
  const builtAtV2 = '2026-12-02T00:00:00.000Z';

  const artifacts: V10NoteArtifact[] = config.notes.map((item) => {
    const path = `markdown/notebooks/${config.notebookSlug}/${item.slug}.md`;
    const uuid = seedNoteIdSync(path);
    const createdAt = Date.parse('2026-11-15T12:00:00.000Z');
    const compiledV1 = compileSeedRow(path, item.markdown, {
      noteTitle: item.title,
      routeId: `${config.notebookSlug}/${item.slug}`,
      sourceId: `notebook:${config.notebookSlug}/${item.slug}`,
      createdAt,
    });
    const rowV1: SeedRow = {
      ...compiledV1,
      uuid,
      commit: 'v1commit',
      version: 1,
    };
    const jsonV1 = JSON.stringify(rowV1);
    const shaV1 = sha256Hex(jsonV1);
    const recordPathV1 = `records/${uuid}@v1.json`;
    const blockIdV1 = Object.keys(rowV1.blocks)[0] ?? 'block-0';
    const statementsV1: SeedStatementSummary[] = [
      {
        blockId: blockIdV1,
        ...(item.efforts[0] ? { effort: item.efforts[0] } : {}),
        ...(item.equipment.length ? { equipment: item.equipment } : {}),
        timer: item.timer,
        metrics: item.metrics,
      },
    ];
    const refV1: SeedRecordRef = {
      uuid,
      path,
      recordPath: recordPathV1,
      commit: 'v1commit',
      version: 1,
      sha256: shaV1,
      title: item.title,
      date: createdAt,
      type: 'note',
      tags: item.tags,
      efforts: item.efforts,
      equipment: item.equipment,
      statements: statementsV1,
      versions: [{ version: 1, commit: 'v1commit', sha256: shaV1, recordPath: recordPathV1 }],
    };

    let recordPathV2: string | undefined;
    let rowV2: SeedRow | undefined;
    let shaV2: string | undefined;
    let refV2: SeedRecordRef | undefined;
    if (item.markdownV2) {
      const compiledV2 = compileSeedRow(path, item.markdownV2, {
        noteTitle: item.titleV2 ?? item.title,
        routeId: `${config.notebookSlug}/${item.slug}`,
        sourceId: `notebook:${config.notebookSlug}/${item.slug}`,
        createdAt,
      });
      rowV2 = {
        ...compiledV2,
        uuid,
        commit: 'v2commit',
        version: 2,
      };
      const jsonV2 = JSON.stringify(rowV2);
      shaV2 = sha256Hex(jsonV2);
      recordPathV2 = `records/${uuid}@v2.json`;
      const blockIdV2 = Object.keys(rowV2.blocks)[0] ?? 'block-0';
      const statementsV2: SeedStatementSummary[] = [
        {
          blockId: blockIdV2,
          ...(item.efforts[0] ? { effort: item.efforts[0] } : {}),
          ...(item.equipment.length ? { equipment: item.equipment } : {}),
          timer: item.timer,
          metrics: item.metrics,
        },
      ];
      refV2 = {
        uuid,
        path,
        recordPath: recordPathV2,
        commit: 'v2commit',
        version: 2,
        sha256: shaV2,
        title: item.titleV2 ?? item.title,
        date: createdAt,
        type: 'note',
        tags: item.tagsV2 ?? item.tags,
        efforts: item.efforts,
        equipment: item.equipment,
        statements: statementsV2,
        versions: [
          { version: 1, commit: 'v1commit', sha256: shaV1, recordPath: recordPathV1 },
          { version: 2, commit: 'v2commit', sha256: shaV2, recordPath: recordPathV2 },
        ],
      };
    }

    return {
      slug: item.slug,
      uuid,
      path,
      title: item.title,
      tags: item.tags,
      efforts: item.efforts,
      equipment: item.equipment,
      recordPathV1,
      rowV1,
      shaV1,
      refV1,
      ...(recordPathV2 ? { recordPathV2 } : {}),
      ...(rowV2 ? { rowV2 } : {}),
      ...(shaV2 ? { shaV2 } : {}),
      ...(refV2 ? { refV2 } : {}),
    };
  });

  const p0PayloadV1: NotebookIndexPage = {
    notebookId,
    page: 0,
    records: artifacts.map((a) => a.refV1),
  };
  const p0JsonV1 = JSON.stringify(p0PayloadV1);
  const p0ShaV1 = sha256Hex(p0JsonV1);
  p0PayloadV1.sha256 = p0ShaV1;
  const p0PathV1 = `indexes/${config.notebookSlug}/p0.${p0ShaV1.slice(0, 8)}.json`;

  const p0PayloadV2: NotebookIndexPage = {
    notebookId,
    page: 0,
    records: artifacts.map((a) => a.refV2 ?? a.refV1),
  };
  const p0JsonV2 = JSON.stringify(p0PayloadV2);
  const p0ShaV2 = sha256Hex(p0JsonV2);
  p0PayloadV2.sha256 = p0ShaV2;
  const p0PathV2 = `indexes/${config.notebookSlug}/p0.${p0ShaV2.slice(0, 8)}.json`;

  const metaPath = `indexes/${config.notebookSlug}/meta.json`;
  const deltaV2Path = `deltas/${config.notebookSlug}/v2.json`;

  let currentVersion: 1 | 2 = 1;
  const offlineRecords = new Set<string>();
  const headFetches: string[] = [];
  const metaFetches: string[] = [];
  const pageFetches: string[] = [];
  const deltaFetches: string[] = [];
  const recordFetches: string[] = [];
  const chunkFetches: string[] = [];

  await page.context().route(`${normalizedBase}**`, async (route) => {
    const req = route.request();
    const url = req.url();
    const rel = url.slice(normalizedBase.length).split('?')[0] ?? '';
    const isV2 = currentVersion === 2;
    const builtAt = isV2 ? builtAtV2 : builtAtV1;
    const activeIndexSha = isV2 ? p0ShaV2 : p0ShaV1;
    const activePagePath = isV2 ? p0PathV2 : p0PathV1;
    const activePagePayload = isV2 ? p0PayloadV2 : p0PayloadV1;

    const manifest: SeedManifest = {
      schema: SEED_SCHEMA,
      version: currentVersion,
      builtAt,
      name: config.name,
      description: `Metadata-full v10 feed for ${config.notebookLabel}`,
      indexBytes: 512,
      chunkBytes: 0,
      chunks: [],
      notebooks: [
        {
          notebookId,
          label: config.notebookLabel,
          category: config.notebookSlug,
          indexPath: metaPath,
          version: currentVersion,
          commit: `v${currentVersion}commit`,
          builtAt,
          sha256: activeIndexSha,
          bytes: 512,
          indexBytes: 512,
          chunkBytes: 0,
          count: artifacts.length,
        },
      ],
    };

    if (rel === 'head.json') {
      headFetches.push(rel);
      const etag = `"v${currentVersion}"`;
      const ifNoneMatch = req.headers()['if-none-match'];
      if (ifNoneMatch === etag) {
        await route.fulfill({ status: 304, headers: { ETag: etag } });
        return;
      }
      const head: FeedHeadManifest = {
        schema: SEED_SCHEMA,
        feedVersion: currentVersion,
        manifestSha256: sha256Hex(JSON.stringify(manifest)),
        builtAt,
        notebooks: {
          [config.notebookSlug]: {
            slug: config.notebookSlug,
            notebookId,
            version: currentVersion,
            indexSha256: activeIndexSha,
            count: artifacts.length,
            pages: 1,
            deltaFloor: 1,
            ...(isV2 ? { latestDelta: deltaV2Path } : {}),
          },
        },
      };
      await route.fulfill({
        status: 200,
        headers: { ETag: etag, 'Cache-Control': 'no-cache' },
        json: head,
      });
      return;
    }

    if (rel === 'manifest.json') {
      await route.fulfill({ status: 200, json: manifest });
      return;
    }

    if (rel === metaPath) {
      metaFetches.push(rel);
      const meta: NotebookIndexMeta = {
        notebookId,
        slug: config.notebookSlug,
        version: currentVersion,
        indexSha256: activeIndexSha,
        count: artifacts.length,
        pages: [
          {
            page: 0,
            path: activePagePath,
            sha256: activeIndexSha,
            count: artifacts.length,
          },
        ],
      };
      await route.fulfill({ status: 200, json: meta });
      return;
    }

    if (rel === activePagePath || rel === p0PathV1 || rel === p0PathV2) {
      pageFetches.push(rel);
      await route.fulfill({
        status: 200,
        json: rel === p0PathV2 ? p0PayloadV2 : activePagePayload,
      });
      return;
    }

    if (rel === deltaV2Path) {
      if (!isV2) {
        await route.fulfill({ status: 404, body: 'Not found' });
        return;
      }
      deltaFetches.push(rel);
      const delta: NotebookIndexDelta = {
        notebookId,
        fromVersion: 1,
        toVersion: 2,
        builtAt: builtAtV2,
        upsert: artifacts.filter((a) => a.refV2).map((a) => a.refV2!),
        remove: [],
      };
      await route.fulfill({ status: 200, json: delta });
      return;
    }

    if (rel.startsWith('chunks/')) {
      chunkFetches.push(rel);
      await route.fulfill({ status: 404, body: 'Chunks unused in v10 lazy test' });
      return;
    }

    if (rel.startsWith('records/')) {
      recordFetches.push(rel);
      const matchV1 = artifacts.find((a) => a.recordPathV1 === rel);
      const matchV2 = artifacts.find((a) => a.recordPathV2 === rel);
      const matchedUuid = matchV1?.uuid ?? matchV2?.uuid;
      if (matchedUuid && offlineRecords.has(matchedUuid)) {
        await route.abort('internetdisconnected');
        return;
      }
      if (matchV1) {
        await route.fulfill({
          status: 200,
          headers: { 'Cache-Control': 'public, max-age=31536000, immutable' },
          json: matchV1.rowV1,
        });
        return;
      }
      if (matchV2?.rowV2) {
        await route.fulfill({
          status: 200,
          headers: { 'Cache-Control': 'public, max-age=31536000, immutable' },
          json: matchV2.rowV2,
        });
        return;
      }
    }

    await route.fulfill({ status: 404, body: 'Not found' });
  });

  return {
    feedId: slugifyFeedId(config.name),
    notebookId,
    notebookSlug: config.notebookSlug,
    notes: artifacts,
    headFetches,
    metaFetches,
    pageFetches,
    deltaFetches,
    recordFetches,
    chunkFetches,
    setVersion(nextVersion: 1 | 2) {
      currentVersion = nextVersion;
    },
    setRecordOffline(uuid: string, offline: boolean) {
      if (offline) offlineRecords.add(uuid);
      else offlineRecords.delete(uuid);
    },
  };
}

interface StoredNoteInspection {
  id: string;
  title?: string;
  retention?: string;
  rawContent: string;
  bodyVersion?: number;
  sourceRevision?: number;
  seedVersion?: number;
}

async function readStoredNote(page: Page, noteId: string): Promise<StoredNoteInspection | null> {
  return page.evaluate((id) => new Promise<StoredNoteInspection | null>((resolve, reject) => {
    const req = indexedDB.open('wodwiki-db');
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('notes')) {
        db.close();
        resolve(null);
        return;
      }
      const g = db.transaction('notes', 'readonly').objectStore('notes').get(id);
      g.onsuccess = () => {
        db.close();
        const row = g.result as Record<string, unknown> | undefined;
        if (!row) {
          resolve(null);
          return;
        }
        resolve({
          id: String(row.id),
          title: typeof row.title === 'string' ? row.title : undefined,
          retention: typeof row.retention === 'string' ? row.retention : undefined,
          rawContent: String(row.rawContent ?? ''),
          bodyVersion: typeof row.bodyVersion === 'number' ? row.bodyVersion : undefined,
          sourceRevision: typeof row.sourceRevision === 'number' ? row.sourceRevision : undefined,
          seedVersion: typeof row.seedVersion === 'number' ? row.seedVersion : undefined,
        });
      };
      g.onerror = () => {
        db.close();
        reject(g.error);
      };
    };
  }), noteId);
}

async function readNoteRevisions(
  page: Page,
  noteId: string,
): Promise<Array<{ version: number; title?: string; rawContent: string }>> {
  return page.evaluate((id) => new Promise((resolve, reject) => {
    const req = indexedDB.open('wodwiki-db');
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('note_revisions')) {
        db.close();
        resolve([]);
        return;
      }
      const g = db.transaction('note_revisions', 'readonly').objectStore('note_revisions').getAll();
      g.onsuccess = () => {
        db.close();
        const rows = ((g.result as Array<Record<string, unknown>>) ?? [])
          .filter((r) => r.noteId === id)
          .map((r) => ({
            version: Number(r.version ?? 0),
            title: typeof r.title === 'string' ? r.title : undefined,
            rawContent: String(r.rawContent ?? ''),
          }));
        resolve(rows);
      };
      g.onerror = () => {
        db.close();
        reject(g.error);
      };
    };
  }), noteId);
}

async function subscribeViaIntake(page: Page, feedUrl: string, feedId: string): Promise<void> {
  await page.goto(`/subscribe?source=${encodeURIComponent(feedUrl)}`);
  const banner = page.getByTestId(TEST_IDS.UNKNOWN_FEED_INTAKE_BANNER);
  await expect(banner).toBeVisible();
  await banner.getByTestId(TEST_IDS.FEED_INTAKE_SUBSCRIBE).click();
  await expect(page).toHaveURL(new RegExp(`/notebooks\\?q=(:|%3A)notebook\\{feed(:|%3A)${feedId}\\}$`, 'i'));
}

test.describe('FED-02 — Metadata-Full Lazy Sync, Offline Summary, and Version Continuity', () => {
  test('[FED-02.01] schema v10 index-first subscribe hides system Notebooks, enables immediate WQL effort queries, and lazily hydrates records/<uuid>@v1.json on open', async ({
    app,
  }) => {
    test.setTimeout(120_000);
    const { page } = app;
    const feedUrl = 'https://v10-s1.example.org/catalog/';
    const noteMd = [
      '---',
      'tags: [kettlebell, sprint]',
      '---',
      '# Kettlebell Swing Sprint',
      '',
      '```wod',
      '0:03 AMRAP',
      '  5 Kettlebell Swings',
      '```',
      '',
    ].join('\n');

    const feed = await mountMockV10Feed(page, {
      baseUrl: feedUrl,
      name: 'Kettlebell Lazy Feed',
      notebookSlug: 'kettlebell-lazy',
      notebookLabel: 'Kettlebell Lazy',
      notes: [
        {
          slug: 'swing-sprint',
          title: 'Kettlebell Swing Sprint',
          markdown: noteMd,
          tags: ['kettlebell', 'sprint'],
          efforts: ['kettlebell-swing'],
          equipment: ['kettlebell'],
          timer: '0:03 AMRAP',
          metrics: [{ type: 'reps', value: 5 }],
        },
      ],
    });
    const noteA = feed.notes[0]!;

    // 1. Subscribe via /subscribe?source=<url> (schema 10 head.json + meta.json + p0.<sha8>.json)
    await subscribeViaIntake(page, feedUrl, feed.feedId);
    await app.feeds.waitForReady();

    expect(feed.headFetches.length).toBeGreaterThanOrEqual(1);
    expect(feed.metaFetches).toEqual(['indexes/kettlebell-lazy/meta.json']);
    expect(feed.pageFetches.some((p) => /^indexes\/kettlebell-lazy\/p0\.[0-9a-f]{8}\.json$/.test(p))).toBe(true);
    expect(feed.chunkFetches, 'schema 10 subscribe must not fetch bulk chunks').toEqual([]);
    expect(feed.recordFetches, 'schema 10 subscribe must not eagerly fetch record bodies').toEqual([]);

    const stubBeforeOpen = await readStoredNote(page, noteA.uuid);
    expect(stubBeforeOpen?.retention).toBe('indexed');
    expect(stubBeforeOpen?.rawContent).toBe('');
    expect(stubBeforeOpen?.bodyVersion).toBeUndefined();

    // 2. Verify /notebooks hides system notebooks and marks subscribed notebook WQL Ready · Lazy Body
    await app.notebooks.openLibrary();
    const nbStream = page.getByTestId(TEST_IDS.STREAM_VIEW);
    await expect(nbStream).toBeVisible();
    for (const hidden of HIDDEN_SYSTEM_NOTEBOOKS) {
      await expect(nbStream.locator(`a[href="/notebook/${hidden}"]`)).toHaveCount(0);
    }
    const subscribedRow = nbStream
      .getByTestId(TEST_IDS.LIBRARY_ROW_NOTEBOOK)
      .filter({ has: page.locator('a[href="/notebook/kettlebell-lazy"]') })
      .first();
    await expect(subscribedRow).toBeVisible();
    await expect(subscribedRow).toContainText('WQL Ready · Lazy Body');

    // 3. Query :note{effort:kettlebell-swing} on /notes immediately without downloading chunks or records
    await app.wql.queryStream('/notes', ':note{effort:kettlebell-swing}');
    const notesStream = page.getByTestId(TEST_IDS.STREAM_VIEW);
    const matchingRow = notesStream
      .getByTestId('library-row-note')
      .filter({ hasText: 'Kettlebell Swing Sprint' })
      .first();
    await expect(matchingRow).toBeVisible();
    await expect(matchingRow.getByTestId(TEST_IDS.LAZY_BODY_PILL)).toContainText('Lazy Body');
    expect(feed.chunkFetches).toEqual([]);
    expect(feed.recordFetches, 'WQL query must resolve from indexed metadata without record fetch').toEqual([]);

    // 4. Opening the Note lazily hydrates records/<uuid>@v1.json and caches body locally
    await app.editor.openNote(noteA.uuid);
    await expect(page.locator('.cm-content').first()).toContainText('0:03 AMRAP', { timeout: 15_000 });
    expect(feed.recordFetches).toContain(noteA.recordPathV1);

    const cachedAfterOpen = await readStoredNote(page, noteA.uuid);
    expect(cachedAfterOpen?.retention).toBe('cached');
    expect(cachedAfterOpen?.bodyVersion).toBe(1);
    expect(cachedAfterOpen?.rawContent).toContain('5 Kettlebell Swings');

    app.assertCleanConsole();
  });

  test('[FED-02.02] offline lazy-open renders OfflineIndexedSummaryCard with Retry Download + Queue Sync, and E4 Clear Lazy Body Cache resets cached Notes while preserving pinned and user Notes', async ({
    app,
  }) => {
    test.setTimeout(180_000);
    const { page } = app;
    await app.runtime.useFastClock(25);

    const feedUrl = 'https://v10-s2.example.org/catalog/';
    const pinnedMd = [
      '---',
      'tags: [pinned, snatch]',
      '---',
      '# Pinned Snatch Sprint',
      '',
      '```wod',
      '0:03 AMRAP',
      '  4 Dumbbell Snatches',
      '```',
      '',
    ].join('\n');
    const offlineMd = [
      '---',
      'tags: [offline-test, kettlebell]',
      '---',
      '# Offline Clean Complex',
      '',
      '```wod',
      '5:00 EMOM',
      '  3 Kettlebell Cleans',
      '```',
      '',
    ].join('\n');

    const feed = await mountMockV10Feed(page, {
      baseUrl: feedUrl,
      name: 'Offline Recovery Feed',
      notebookSlug: 'offline-recovery',
      notebookLabel: 'Offline Recovery',
      notes: [
        {
          slug: 'pinned-snatch',
          title: 'Pinned Snatch Sprint',
          markdown: pinnedMd,
          tags: ['pinned', 'snatch'],
          efforts: ['dumbbell-snatch'],
          equipment: ['dumbbell'],
          timer: '0:03 AMRAP',
          metrics: [{ type: 'reps', value: 4 }],
        },
        {
          slug: 'offline-clean',
          title: 'Offline Clean Complex',
          markdown: offlineMd,
          tags: ['offline-test', 'kettlebell'],
          efforts: ['kettlebell-clean'],
          equipment: ['kettlebell'],
          timer: '5:00 EMOM',
          metrics: [{ type: 'reps', value: 3 }],
        },
      ],
    });
    const notePinned = feed.notes[0]!;
    const noteOffline = feed.notes[1]!;

    // Subscribe index-first and pin Note A via a completed Session
    await subscribeViaIntake(page, feedUrl, feed.feedId);
    await app.feeds.waitForReady();

    await app.editor.openNote(notePinned.uuid);
    await expect(page.getByTestId('publication-pill')).toBeVisible({ timeout: 15_000 });
    const l3Surface = await openL3Surface(page);
    const l3StartBtn = l3Surface.getByTestId(TEST_IDS.L3_RUN_WORKOUT);
    await expect(l3StartBtn).toBeVisible({ timeout: 15_000 });
    await l3StartBtn.click();
    await app.runtime.advance(1);
    await expect(page.getByText('Workout Complete')).toBeVisible({ timeout: 30_000 });
    await page.getByTestId(TEST_IDS.FOCUSED_DIALOG_CLOSE).first().click();
    await expect(page.getByTestId(TEST_IDS.FOCUSED_DIALOG_CLOSE).first()).toBeHidden({ timeout: 8_000 });
    await expect
      .poll(async () => (await readStoredNote(page, notePinned.uuid))?.retention, { timeout: 10_000 })
      .toBe('session-pinned');

    // Seed a user-owned Note so E4 Clear Lazy Body Cache proves preservation
    const userNoteId = 'markdown/notes/fed02-user-kept.md';
    await app.seed.note(userNoteId, '# My Personal Kept Note\n\nNever cleared by E4.\n', {
      title: 'My Personal Kept Note',
    });

    app.assertCleanConsole();
    const postOfflinePageErrors: string[] = [];
    const postOfflineConsoleErrors: string[] = [];
    page.on('pageerror', (err) => postOfflinePageErrors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() !== 'error') return;
      if (msg.text().includes('ERR_INTERNET_DISCONNECTED')) return;
      if (isIgnoredSpa404ConsoleMessage(msg.text(), msg.location()?.url)) return;
      postOfflineConsoleErrors.push(msg.text());
    });

    // 1. Open Note B offline at 375x812 mobile -> verify OfflineIndexedSummaryCard + Retry + Queue Sync
    feed.setRecordOffline(noteOffline.uuid, true);
    await page.setViewportSize({ width: 375, height: 812 });
    await app.editor.openNote(noteOffline.uuid);

    const summaryCard = page.getByTestId(TEST_IDS.OFFLINE_INDEXED_SUMMARY);
    await expect(summaryCard).toBeVisible({ timeout: 15_000 });
    await expect(summaryCard).toContainText('Offline Clean Complex');
    await expect(summaryCard).toContainText(/kettlebell[- ]clean/i);
    await expect(summaryCard).toContainText('#offline-test');
    await expect(summaryCard).toContainText('5:00 EMOM');

    const mobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(mobileOverflow, 'OfflineIndexedSummaryCard fits 375x812 without horizontal overflow').toBe(false);

    const retryBtn = summaryCard.getByTestId(TEST_IDS.RETRY_LAZY_BODY_BTN);
    const queueBtn = summaryCard.getByTestId(TEST_IDS.QUEUE_LAZY_SYNC_BTN);
    await expect(retryBtn).toBeVisible();
    await expect(queueBtn).toBeVisible();
    await queueBtn.click();
    await expect(queueBtn).toContainText('Queued for Sync');

    // Restore online and Retry Download -> Note B hydrates into retention: 'cached'
    await page.setViewportSize({ width: 1280, height: 900 });
    feed.setRecordOffline(noteOffline.uuid, false);
    await retryBtn.click();
    await expect(page.locator('.cm-content').first()).toContainText('3 Kettlebell Cleans', { timeout: 15_000 });
    await expect
      .poll(async () => (await readStoredNote(page, noteOffline.uuid))?.retention, { timeout: 10_000 })
      .toBe('cached');

    // 2. E4 Clear Lazy Body Cache on /settings/storage resets cached Note B, keeps pinned & user Notes
    await app.goto('/settings/storage');
    const clearBtn = page.getByTestId(TEST_IDS.CLEAR_LAZY_CACHE_BTN);
    await expect(clearBtn).toBeEnabled({ timeout: 15_000 });
    await expect(clearBtn).toContainText('Clear Lazy Body Cache (1)');

    await clearBtn.click();
    await page.getByTestId(TEST_IDS.CLEAR_LAZY_CACHE_CANCEL_BTN).click();
    expect((await readStoredNote(page, noteOffline.uuid))?.retention).toBe('cached');

    await clearBtn.click();
    await page.getByTestId(TEST_IDS.CLEAR_LAZY_CACHE_CONFIRM_BTN).click();
    const status = page.getByTestId(TEST_IDS.CLEAR_LAZY_CACHE_STATUS);
    await expect(status).toBeVisible({ timeout: 10_000 });
    await expect(status).toContainText('Cleared 1 cached lazy body');
    await expect(page.getByTestId(TEST_IDS.CLEAR_LAZY_CACHE_BTN)).toBeDisabled();

    const clearedNote = await readStoredNote(page, noteOffline.uuid);
    expect(clearedNote?.retention).toBe('indexed');
    expect(clearedNote?.rawContent).toBe('');
    expect(clearedNote?.bodyVersion).toBeUndefined();

    const keptPinned = await readStoredNote(page, notePinned.uuid);
    expect(keptPinned?.retention).toBe('session-pinned');
    expect(keptPinned?.rawContent).toContain('4 Dumbbell Snatches');

    const keptUser = await readStoredNote(page, userNoteId);
    expect(keptUser?.rawContent).toContain('Never cleared by E4');

    expect(postOfflinePageErrors).toEqual([]);
    expect(postOfflineConsoleErrors).toEqual([]);
  });

  test('[FED-02.03] upstream v1 -> v2 delta sync preserves v1 Session pin, snapshots v1 revision, and surfaces Changed since run', async ({
    app,
  }) => {
    test.setTimeout(180_000);
    const { page } = app;
    await app.runtime.useFastClock(25);

    const feedUrl = 'https://v10-s3.example.org/catalog/';
    const mdV1 = [
      '---',
      'tags: [benchmark, thruster]',
      '---',
      '# Versioned Fran',
      '',
      '```wod',
      '0:03 AMRAP',
      '  5 Thrusters 65lb',
      '```',
      '',
    ].join('\n');
    const mdV2 = [
      '---',
      'tags: [benchmark, thruster, rx]',
      '---',
      '# Versioned Fran v2',
      '',
      '```wod',
      '0:03 AMRAP',
      '  5 Thrusters 95lb',
      '```',
      '',
    ].join('\n');

    const feed = await mountMockV10Feed(page, {
      baseUrl: feedUrl,
      name: 'Versioned Continuity Feed',
      notebookSlug: 'versioned-continuity',
      notebookLabel: 'Versioned Continuity',
      notes: [
        {
          slug: 'versioned-fran',
          title: 'Versioned Fran',
          markdown: mdV1,
          tags: ['benchmark', 'thruster'],
          efforts: ['thruster'],
          equipment: ['barbell'],
          timer: '0:03 AMRAP',
          metrics: [{ type: 'reps', value: 5 }],
          titleV2: 'Versioned Fran v2',
          markdownV2: mdV2,
          tagsV2: ['benchmark', 'thruster', 'rx'],
        },
      ],
    });
    const noteA = feed.notes[0]!;

    // 1. Subscribe at v1, open Note A, and complete a v1 Session (retention: 'session-pinned')
    await subscribeViaIntake(page, feedUrl, feed.feedId);
    await app.feeds.waitForReady();

    await app.editor.openNote(noteA.uuid);
    await expect(page.getByTestId('publication-pill')).toBeVisible({ timeout: 15_000 });
    const l3Surface = await openL3Surface(page);
    const l3StartBtn = l3Surface.getByTestId(TEST_IDS.L3_RUN_WORKOUT);
    await expect(l3StartBtn).toBeVisible({ timeout: 15_000 });
    await l3StartBtn.click();
    await app.runtime.advance(1);
    await expect(page.getByText('Workout Complete')).toBeVisible({ timeout: 30_000 });
    await page.getByTestId(TEST_IDS.FOCUSED_DIALOG_CLOSE).first().click();
    await expect(page.getByTestId(TEST_IDS.FOCUSED_DIALOG_CLOSE).first()).toBeHidden({ timeout: 8_000 });

    await expect
      .poll(async () => (await getSessions(page)).some((s) => s.completed && s.noteId === noteA.uuid), { timeout: 15_000 })
      .toBe(true);
    const v1Session = (await getSessions(page)).find((s) => s.completed && s.noteId === noteA.uuid)! as {
      id?: string;
      noteId?: string;
      noteSourceRevision?: number;
      blockVersion?: number;
    };
    const v1Rev = v1Session.noteSourceRevision!;
    expect(v1Rev).toBeGreaterThanOrEqual(1);
    const v1StoredNote = await readStoredNote(page, noteA.uuid);
    expect(v1StoredNote?.retention).toBe('session-pinned');
    expect(v1StoredNote?.seedVersion).toBe(1);
    expect(v1Rev).toBe(v1StoredNote?.sourceRevision);

    // 2. Upstream publishes v2 -> sync via /settings/sync applies deltas/versioned-continuity/v2.json
    feed.setVersion(2);
    await app.goto('/settings/sync');
    const syncRow = page.getByTestId(`feed-source-${feed.feedId}`);
    await expect(syncRow).toBeVisible();
    await expect(syncRow.getByTestId('feed-sync-status')).toContainText('Update available', { timeout: 30_000 });
    await syncRow.getByTestId(`feed-sync-${feed.feedId}`).click();
    await expect(syncRow.getByTestId('feed-sync-status')).toContainText('Online index', { timeout: 30_000 });
    expect(feed.deltaFetches).toContain('deltas/versioned-continuity/v2.json');

    const postDeltaNote = await readStoredNote(page, noteA.uuid);
    expect(postDeltaNote?.retention).toBe('session-pinned');
    expect(postDeltaNote?.seedVersion).toBe(2);
    expect(postDeltaNote?.sourceRevision).toBeGreaterThan(v1Rev);

    const revisions = await readNoteRevisions(page, noteA.uuid);
    expect(revisions.some((r) => r.version === v1Rev && r.rawContent.includes('5 Thrusters 65lb'))).toBe(true);

    // 3. /results/:sessionId and /note/:noteId surface Changed since run + v1 snapshot inspection
    await app.goto(`/results/${v1Session.id}`);
    const resultsPill = page.getByTestId(TEST_IDS.CHANGED_SINCE_RUN_PILL);
    await expect(resultsPill).toBeVisible({ timeout: 15_000 });
    await expect(resultsPill).toContainText('Changed since run');
    await page.getByTestId(TEST_IDS.CHANGED_SINCE_RUN_INSPECT_BTN).click();
    const resultsSnapshot = page.getByTestId(TEST_IDS.CHANGED_SINCE_RUN_SNAPSHOT_PANEL);
    await expect(resultsSnapshot).toBeVisible();
    await expect(resultsSnapshot).toContainText(`Pinned Snapshot v${v1Rev}`);
    await expect(resultsSnapshot).toContainText('5 Thrusters 65lb');

    await app.editor.openNote(noteA.uuid);
    await expect(page.locator('.cm-content').first()).toContainText('5 Thrusters 95lb', { timeout: 15_000 });
    expect(feed.recordFetches).toContain(noteA.recordPathV2);

    const notePill = page.getByTestId(TEST_IDS.CHANGED_SINCE_RUN_PILL);
    await expect(notePill).toBeVisible({ timeout: 15_000 });
    await expect(notePill).toContainText('Changed since run');
    await page.getByTestId(TEST_IDS.CHANGED_SINCE_RUN_INSPECT_BTN).click();
    const noteSnapshot = page.getByTestId(TEST_IDS.CHANGED_SINCE_RUN_SNAPSHOT_PANEL);
    await expect(noteSnapshot).toBeVisible();
    await expect(noteSnapshot).toContainText(`Pinned Snapshot v${v1Rev}`);
    await expect(noteSnapshot).toContainText('5 Thrusters 65lb');
    expect((await readStoredNote(page, noteA.uuid))?.retention).toBe('session-pinned');

    app.assertCleanConsole();
  });
});
