import { describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openCliDb } from '../src/cli/db';
import { createHandler } from '../src/server/app';
import { reconcileNoteBlocks, setNotebookPublic, setSessionPublic } from '@bitcobblers/wod-wiki-engine';

describe('wod server live Feed publishing & /feed/* serving', () => {
  it('publishes public notebooks & opted-in sessions to /feed/*, tracks dirty status, and preserves SPA routes', async () => {
    const tmpRoot = join(process.cwd(), 'temp-server-feed-test');
    rmSync(tmpRoot, { recursive: true, force: true });
    mkdirSync(join(tmpRoot, 'dist'), { recursive: true });
    writeFileSync(join(tmpRoot, 'dist', 'index.html'), '<!doctype html><title>SPA</title>', 'utf8');

    const dbPath = join(tmpRoot, 'server.db');
    const feedDir = join(tmpRoot, 'published-feed');
    const cliDb = await openCliDb(dbPath, { initialize: true });

    try {
      const handler = createHandler(cliDb.db, {
        playgroundDist: join(tmpRoot, 'dist'),
        feedDir,
      });

      // 1. Initial status: no public content
      const status0Res = await handler(new Request('http://localhost:3000/api/v1/feed/status'));
      expect(status0Res.status).toBe(200);
      const status0 = await status0Res.json() as { hasPublicContent: boolean; dirty: boolean };
      expect(status0.hasPublicContent).toBe(false);
      expect(status0.dirty).toBe(false);

      // 2. Create a public notebook + note + 1 public session & 1 private session
      await setNotebookPublic(cliDb.storage, 'notebook/kettlebell', true);
      const raw = '# Simple & Sinister\n\n```time\n100 Kettlebell Swings\n10 Turkish Get-ups\n```\n';
      const blocks = reconcileNoteBlocks(raw, { sourceRevision: 1 });
      const b = Object.values(blocks)[0]!;
      const noteId = '01950000-0000-7000-8000-000000000123';

      await cliDb.storage.transaction(['notes', 'block_revisions', 'sessions'], 'readwrite', async (tx) => {
        await tx.readwrite('notes').put({
          id: noteId,
          title: 'Simple & Sinister',
          rawContent: raw,
          sourceRevision: 1,
          blocks,
          date: Date.parse('2026-11-10T12:00:00Z'),
          createdAt: 1000,
          notebookId: 'notebook/kettlebell',
          seedOrigin: 'user',
        });
        await tx.readwrite('block_revisions').put({
          noteId,
          blockId: b.id,
          version: 1,
          kind: 'wod',
          rawContent: raw.slice(b.from, b.to),
          savedAt: 1000,
          dialect: 'time',
        });
        await tx.readwrite('sessions').putMany([
          {
            id: 'sess-shared',
            noteId,
            blockId: b.id,
            blockVersion: 1,
            blockContentId: 'cid-ss',
            status: 'completed',
            startTime: 2000,
            endTime: 3000,
            duration: 1000,
            completed: true,
            createdAt: 3000,
          },
          {
            id: 'sess-hidden',
            noteId,
            blockId: b.id,
            blockVersion: 1,
            blockContentId: 'cid-ss',
            status: 'completed',
            startTime: 4000,
            endTime: 5000,
            duration: 1000,
            completed: true,
            createdAt: 5000,
          },
        ]);
      });
      await setSessionPublic(cliDb.storage, 'sess-shared', true);

      // 3. Status shows unpublished changes before snapshot publish
      const statusDirtyRes = await handler(new Request('http://localhost:3000/api/v1/feed/status'));
      const statusDirty = await statusDirtyRes.json() as { dirty: boolean; publicNotebooks: number; publicSessions: number };
      expect(statusDirty.dirty).toBe(true);
      expect(statusDirty.publicNotebooks).toBe(1);
      expect(statusDirty.publicSessions).toBe(1);

      // 4. POST /api/v1/feed/publish compiles snapshot
      const pubRes = await handler(
        new Request('http://localhost:3000/api/v1/feed/publish', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ name: 'Coach KB Feed' }),
        }),
      );
      expect(pubRes.status).toBe(200);
      const pubBody = await pubRes.json() as { totalNotes: number; totalPublicSessions: number; feedUrl: string };
      expect(pubBody.totalNotes).toBe(1);
      expect(pubBody.totalPublicSessions).toBe(1);
      expect(pubBody.feedUrl).toBe('http://localhost:3000/feed/');

      // 5. GET /feed/manifest.json serves CORS-enabled valid SeedManifest
      const manifestRes = await handler(new Request('http://localhost:3000/feed/manifest.json'));
      expect(manifestRes.status).toBe(200);
      expect(manifestRes.headers.get('access-control-allow-origin')).toBe('*');
      const manifest = await manifestRes.json() as { name: string; version: number; notebooks: Array<{ notebookId: string }> };
      expect(manifest.name).toBe('Coach KB Feed');
      expect(manifest.version).toBe(1);
      expect(manifest.notebooks[0]?.notebookId).toBe('notebook.kettlebell');

      // 6. GET /feed/ serves landing HTML with QR script; GET /feed/README.md serves subscriber README
      const landingRes = await handler(new Request('http://localhost:3000/feed/'));
      expect(landingRes.status).toBe(200);
      const landingHtml = await landingRes.text();
      expect(landingHtml).toContain('Coach KB Feed');
      expect(landingHtml).toContain('Open Feed in WOD Wiki');
      expect(landingHtml).toContain('Review Notebook in WOD Wiki');

      const readmeRes = await handler(new Request('http://localhost:3000/feed/README.md'));
      expect(readmeRes.status).toBe(200);
      const readmeText = await readmeRes.text();
      expect(readmeText).toContain('# Coach KB Feed');
      expect(readmeText).toContain('## Notebooks');

      // 6b. GET /feed?source=... falls through to SPA shell so WOD Wiki renders the Feed README review page
      const inspectSpaRes = await handler(
        new Request('http://localhost:3000/feed?source=https%3A%2F%2Fexample.com%2Ffeed%2F'),
      );
      expect(inspectSpaRes.status).toBe(200);
      expect(await inspectSpaRes.text()).toContain('<title>SPA</title>');

      // 7. SPA route /feed/sport-crossfit still falls through to SPA shell without collision!
      const spaRes = await handler(new Request('http://localhost:3000/feed/sport-crossfit'));
      expect(spaRes.status).toBe(200);
      expect(await spaRes.text()).toContain('<title>SPA</title>');

      // 8. Status is now clean (dirty === false)
      const statusCleanRes = await handler(new Request('http://localhost:3000/api/v1/feed/status'));
      const statusClean = await statusCleanRes.json() as {
        dirty: boolean;
        publishedVersion: number;
        publishTarget: string;
        subscribeUrl: string;
      };
      expect(statusClean.dirty).toBe(false);
      expect(statusClean.publishedVersion).toBe(1);
      expect(statusClean.publishTarget).toBe('self-hosted');
      expect(statusClean.subscribeUrl).toBe(
        'http://localhost:3000/subscribe?url=http%3A%2F%2Flocalhost%3A3000%2Ffeed%2F',
      );
    } finally {
      await cliDb.close();
      if (existsSync(tmpRoot)) rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('supports cloud @username routing (/@username/feed/* and /@username/<notebook-slug>) with namespace isolation', async () => {
    const tmpRoot = join(process.cwd(), 'temp-server-cloud-feed-test');
    rmSync(tmpRoot, { recursive: true, force: true });
    mkdirSync(join(tmpRoot, 'dist'), { recursive: true });
    writeFileSync(join(tmpRoot, 'dist', 'index.html'), '<!doctype html><title>Cloud SPA</title>', 'utf8');

    const dbPath = join(tmpRoot, 'server.db');
    const feedDir = join(tmpRoot, 'published-feed');
    const cliDb = await openCliDb(dbPath, { initialize: true });

    try {
      const handler = createHandler(cliDb.db, {
        playgroundDist: join(tmpRoot, 'dist'),
        feedDir,
        cloudUsername: '@Coach-Alex',
      });

      await setNotebookPublic(cliDb.storage, 'notebook/benchmarks', true);
      const raw = '# Fran\n\n```time\n21-15-9\n  Thrusters 95lb\n  Pull-ups\n```\n';
      const blocks = reconcileNoteBlocks(raw, { sourceRevision: 1 });
      await cliDb.storage.readwrite('notes').put({
        id: '01950000-0000-7000-8000-000000000456',
        title: 'Fran',
        rawContent: raw,
        sourceRevision: 1,
        blocks,
        date: Date.parse('2026-11-12T12:00:00Z'),
        createdAt: 1000,
        notebookId: 'notebook/benchmarks',
        seedOrigin: 'user',
      });

      const statusRes = await handler(new Request('https://wod.wiki/api/v1/feed/status'));
      const status = (await statusRes.json()) as {
        publishTarget: string;
        username: string;
        feedUrl: string;
        subscribeUrl: string;
        dirty: boolean;
      };
      expect(status.publishTarget).toBe('cloud');
      expect(status.username).toBe('coach-alex');
      expect(status.feedUrl).toBe('https://wod.wiki/@coach-alex/feed/');
      expect(status.subscribeUrl).toBe(
        'https://wod.wiki/subscribe?url=https%3A%2F%2Fwod.wiki%2F%40coach-alex%2Ffeed%2F',
      );
      expect(status.dirty).toBe(true);

      const pubRes = await handler(
        new Request('https://wod.wiki/api/v1/feed/publish', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ name: 'Coach Alex Cloud Feed' }),
        }),
      );
      expect(pubRes.status).toBe(200);
      const pubBody = (await pubRes.json()) as { publishTarget: string; username: string; feedUrl: string };
      expect(pubBody.publishTarget).toBe('cloud');
      expect(pubBody.username).toBe('coach-alex');
      expect(pubBody.feedUrl).toBe('https://wod.wiki/@coach-alex/feed/');

      // Cloud feed manifest served under /@coach-alex/feed/manifest.json with CORS
      const manifestRes = await handler(new Request('https://wod.wiki/@coach-alex/feed/manifest.json'));
      expect(manifestRes.status).toBe(200);
      expect(manifestRes.headers.get('access-control-allow-origin')).toBe('*');
      const manifest = (await manifestRes.json()) as { name: string };
      expect(manifest.name).toBe('Coach Alex Cloud Feed');

      // Other username namespace returns 404 (isolation)
      const otherFeedRes = await handler(new Request('https://wod.wiki/@someone-else/feed/manifest.json'));
      expect(otherFeedRes.status).toBe(404);

      const otherNbRes = await handler(new Request('https://wod.wiki/@someone-else/benchmarks'));
      expect(otherNbRes.status).toBe(404);

      // Matching user's notebook URL renders SPA shell
      const nbRes = await handler(new Request('https://wod.wiki/@coach-alex/benchmarks'));
      expect(nbRes.status).toBe(200);
      expect(await nbRes.text()).toContain('<title>Cloud SPA</title>');

      // Cloud feed head.json carries dynamic-delta capability + ETag
      const cloudHeadRes = await handler(new Request('https://wod.wiki/@coach-alex/feed/head.json'));
      expect(cloudHeadRes.status).toBe(200);
      expect(cloudHeadRes.headers.get('cache-control')).toBe('no-cache');
      const cloudHead = (await cloudHeadRes.json()) as { capabilities?: string[] };
      expect(cloudHead.capabilities).toContain('dynamic-delta');
    } finally {
      await cliDb.close();
      if (existsSync(tmpRoot)) rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('serves /feed/* with strong ETag + 304, Cache-Control tiers, dynamic-delta capability, and GET /feed/deltas/<slug>?since=<v>', async () => {
    const tmpRoot = join(process.cwd(), 'temp-server-feed-etag-delta-test');
    rmSync(tmpRoot, { recursive: true, force: true });
    mkdirSync(join(tmpRoot, 'dist'), { recursive: true });
    writeFileSync(join(tmpRoot, 'dist', 'index.html'), '<!doctype html><title>SPA</title>', 'utf8');

    const dbPath = join(tmpRoot, 'server.db');
    const feedDir = join(tmpRoot, 'published-feed');
    const cliDb = await openCliDb(dbPath, { initialize: true });

    try {
      const handler = createHandler(cliDb.db, {
        playgroundDist: join(tmpRoot, 'dist'),
        feedDir,
      });

      await setNotebookPublic(cliDb.storage, 'notebook/benchmarks', true);
      const franId = '01950000-0000-7000-8000-000000000701';
      const raw1 = '# Fran\n\n```time\n21-15-9\n  Thrusters 95lb\n  Pull-ups\n```\n';
      const blocks1 = reconcileNoteBlocks(raw1, { sourceRevision: 1 });
      await cliDb.storage.readwrite('notes').put({
        id: franId,
        title: 'Fran',
        rawContent: raw1,
        sourceRevision: 1,
        blocks: blocks1,
        date: Date.parse('2026-11-10T12:00:00Z'),
        createdAt: 1000,
        notebookId: 'notebook/benchmarks',
        seedOrigin: 'user',
      });

      // Publish v1
      const pub1 = await handler(
        new Request('http://localhost:3000/api/v1/feed/publish', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ name: 'ETag Feed' }),
        }),
      );
      expect(pub1.status).toBe(200);

      // head.json: Cache-Control: no-cache, capabilities: ['dynamic-delta'], ETag + 304
      const headRes = await handler(new Request('http://localhost:3000/feed/head.json'));
      expect(headRes.status).toBe(200);
      expect(headRes.headers.get('cache-control')).toBe('no-cache');
      const headEtag = headRes.headers.get('etag');
      expect(headEtag).toMatch(/^"[0-9a-f]{64}"$/);
      const headJson = (await headRes.json()) as {
        capabilities?: string[];
        notebooks: Record<string, { version: number; deltaFloor?: number }>;
      };
      expect(headJson.capabilities).toEqual(['dynamic-delta']);
      expect(headJson.notebooks.benchmarks?.version).toBe(1);

      const head304 = await handler(
        new Request('http://localhost:3000/feed/head.json', {
          headers: { 'if-none-match': headEtag! },
        }),
      );
      expect(head304.status).toBe(304);

      // manifest.json: Cache-Control: no-cache, ETag + 304
      const manifestRes = await handler(new Request('http://localhost:3000/feed/manifest.json'));
      expect(manifestRes.status).toBe(200);
      expect(manifestRes.headers.get('cache-control')).toBe('no-cache');
      const manifestEtag = manifestRes.headers.get('etag');
      expect(manifestEtag).toMatch(/^"[0-9a-f]{64}"$/);
      const manifest304 = await handler(
        new Request('http://localhost:3000/feed/manifest.json', {
          headers: { 'if-none-match': manifestEtag! },
        }),
      );
      expect(manifest304.status).toBe(304);

      // Sharded page p0.<sha8>.json + versioned record <uuid>@v1.json: immutable Cache-Control
      const metaRes = await handler(new Request('http://localhost:3000/feed/indexes/benchmarks/meta.json'));
      expect(metaRes.status).toBe(200);
      expect(metaRes.headers.get('cache-control')).toBe('no-cache');
      const meta = (await metaRes.json()) as {
        pages: Array<{ path: string }>;
      };
      const pagePath = meta.pages[0]!.path;
      const pageRes = await handler(new Request(`http://localhost:3000/feed/${pagePath}`));
      expect(pageRes.status).toBe(200);
      expect(pageRes.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
      const pageJson = (await pageRes.json()) as {
        records: Array<{ uuid: string; recordPath: string }>;
      };
      const recordPath = pageJson.records[0]!.recordPath;
      expect(recordPath).toMatch(/^records\/.+@v1\.json$/);
      const verRecRes = await handler(new Request(`http://localhost:3000/feed/${recordPath}`));
      expect(verRecRes.status).toBe(200);
      expect(verRecRes.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
      const latestRecRes = await handler(
        new Request(`http://localhost:3000/feed/records/${pageJson.records[0]!.uuid}.json`),
      );
      expect(latestRecRes.status).toBe(200);
      expect(latestRecRes.headers.get('cache-control')).toBe('no-cache');

      // Mutate Fran -> publish v2, then add Diane -> publish v3
      const raw2 = '# Fran\n\n```time\n21-15-9\n  Thrusters 115lb\n  Pull-ups\n```\n';
      await cliDb.storage.readwrite('notes').put({
        id: franId,
        title: 'Fran',
        rawContent: raw2,
        sourceRevision: 2,
        blocks: reconcileNoteBlocks(raw2, { sourceRevision: 2 }),
        date: Date.parse('2026-11-10T12:00:00Z'),
        createdAt: 1000,
        notebookId: 'notebook/benchmarks',
        seedOrigin: 'user',
      });
      await handler(new Request('http://localhost:3000/api/v1/feed/publish', { method: 'POST' }));

      const dianeId = '01950000-0000-7000-8000-000000000702';
      const dianeRaw = '# Diane\n\n```time\n21-15-9\n  Deadlifts 225lb\n```\n';
      await cliDb.storage.readwrite('notes').put({
        id: dianeId,
        title: 'Diane',
        rawContent: dianeRaw,
        sourceRevision: 1,
        blocks: reconcileNoteBlocks(dianeRaw, { sourceRevision: 1 }),
        date: Date.parse('2026-11-11T12:00:00Z'),
        createdAt: 2000,
        notebookId: 'notebook/benchmarks',
        seedOrigin: 'user',
      });
      await handler(new Request('http://localhost:3000/api/v1/feed/publish', { method: 'POST' }));

      // GET /feed/deltas/benchmarks?since=1 merges v2 + v3 -> fromVersion=1, toVersion=3
      const mergedRes = await handler(new Request('http://localhost:3000/feed/deltas/benchmarks?since=1'));
      expect(mergedRes.status).toBe(200);
      expect(mergedRes.headers.get('cache-control')).toBe('no-cache');
      const mergedEtag = mergedRes.headers.get('etag');
      expect(mergedEtag).toMatch(/^"[0-9a-f]{64}"$/);
      const merged = (await mergedRes.json()) as {
        fromVersion: number;
        toVersion: number;
        upsert: Array<{ title?: string; version: number }>;
        remove: string[];
      };
      expect(merged.fromVersion).toBe(1);
      expect(merged.toVersion).toBe(3);
      expect(merged.upsert.map((r) => r.title).sort()).toEqual(['Diane', 'Fran']);
      expect(merged.remove).toEqual([]);

      const merged304 = await handler(
        new Request('http://localhost:3000/feed/deltas/benchmarks?since=1', {
          headers: { 'if-none-match': mergedEtag! },
        }),
      );
      expect(merged304.status).toBe(304);

      // ?since=0 is below deltaFloor (1) -> returns 404 so clients fall back to sharded pages
      const belowFloorRes = await handler(new Request('http://localhost:3000/feed/deltas/benchmarks?since=0'));
      expect(belowFloorRes.status).toBe(404);
    } finally {
      await cliDb.close();
      if (existsSync(tmpRoot)) rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});
