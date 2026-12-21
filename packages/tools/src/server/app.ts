/**
 * app.ts — one native fetch handler for the whole surface:
 *   GET  /api/health
 *   GET  /api/v1/:store/get?key=            GET /api/v1/:store/all?range=&count=
 *   GET  /api/v1/:store/index/:idx?range=&count=
 *   GET  /api/v1/:store/count?range=&index=
 *   PUT  /api/v1/:store {value}             DELETE /api/v1/:store?key=
 *   POST /api/v1/:store/clear               POST /api/v1/tx {ops}
 *   POST /api/v1/wipe                       POST /api/v1/query
 * everything else: static SPA serving from playgroundDist (asset miss with an
 * extension → 404; extensionless → index.html; traversal/symlink escapes →
 * 403; /api never falls through to the SPA).
 *
 * `db` may be null for the CLI playground mode: static SPA serving only, every
 * /api request answers 404 — the playground never touches a server database.
 */

import { createHash } from 'node:crypto';
import { join, resolve, sep } from 'node:path';
import { stat, realpath } from 'node:fs/promises';
import { realpathSync, createReadStream } from 'node:fs';
import { Readable } from 'node:stream';
import { HttpError } from './errors';
import {
  DEFAULT_PRINCIPAL_ID,
  type ActorContext,
  type IAccessPolicy,
} from '@bitcobblers/wod-wiki-core';
import {
  SqlStorage,
  handleDomainQuery,
  refreshDomain,
  wipeDomain,
  MAX_BODY,
  StorageError,
  storeDefinition,
  getRow,
  listRows,
  countRows,
  wipeRows,
  type Database,
} from '@bitcobblers/wod-wiki-storage/sql';
import {
  keyFromValue,
  type DomainQuery,
  type IStorage,
  type KeyDTO,
  type RangeDTO,
  type StoreName,
  type TxOp,
} from '@bitcobblers/wod-wiki-storage';
import {
  GrantBasedAccessPolicy,
  ScopedStorage,
  SingleUserAccessPolicy,
} from '@bitcobblers/wod-wiki-storage/access';
import {
  FeedTreeError,
  MemoryFeedTree,
  assertFeedHeadManifest,
  assertNotebookIndexDelta,
  checkUnpublishedFeedChanges,
  decodeUtf8,
  encodeUtf8,
  isAllowedFeedAssetSubpath,
  isValidCloudUsername,
  normalizeCloudUsername,
  parseCloudHandlePath,
  publishFeedFromStorage,
  resolveCloudFeedUrl,
  resolveSelfHostedFeedUrl,
  resolveSubscribeUrl,
  type FeedTree,
  type NotebookIndexDelta,
  type NotebookOverrideEntry,
  type PublishTargetKind,
  type SeedRecordRef,
} from '@bitcobblers/wod-wiki-engine';
import { exportAgentCapabilitiesManifest } from '@bitcobblers/wod-wiki-engine/agent';
import { NodeFsFeedTree } from '../cli/nodeFeedTree';
import { handleMcpHttpRequest } from '../mcp/httpHandler';
export {
  importCoreSeedIntoStorage,
  resolveCoreSeedDir,
  type ImportCoreSeedOptions,
  type ImportCoreSeedResult,
} from './seedCore';
const json = (value: unknown, status: number): Response =>
  new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });

function streamFile(path: string): BodyInit {
  const bun = (globalThis as { Bun?: { file(p: string): BodyInit } }).Bun;
  if (bun?.file) return bun.file(path);
  // ponytail: node:fs Readable.toWeb streams files in pure Node.js (v18+) without dependencies
  return Readable.toWeb(createReadStream(path)) as unknown as BodyInit;
}

const plain = (body: string, status: number): Response =>
  new Response(body, { status, headers: { 'content-type': 'text/plain; charset=utf-8' } });

const notFound = (): Response => json({ error: 'not found' }, 404);
const methodNotAllowed = (): Response => json({ error: 'method not allowed' }, 405);

const noContent = (): Response => new Response(null, { status: 204 });

/** URLSearchParams already applies the form-urlencoded '+' → space then %XX
 * decoding the wire contract relies on. */
const qget = (url: URL, name: string): string | undefined => url.searchParams.get(name) ?? undefined;

function jsonParam(url: URL, name: string): unknown {
  const raw = qget(url, name);
  if (raw === undefined) return undefined;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    throw new HttpError(400, `invalid JSON in ?${name}`);
  }
}

/** ?range accepts a RangeDTO object or a bare key (scalar/tuple → {only}). */
function rangeParam(url: URL): RangeDTO | undefined {
  const v = jsonParam(url, 'range');
  if (v === undefined) return undefined;
  if (v !== null && typeof v === 'object' && !Array.isArray(v)) return v as RangeDTO;
  return { only: v as KeyDTO };
}

function countParam(url: URL): number | undefined {
  const raw = qget(url, 'count');
  if (raw === undefined) return undefined;
  const n = Number(raw); // Number('') === 0, matching the wire contract
  if (!Number.isFinite(n) || n < 0) throw new HttpError(400, 'invalid ?count');
  return Math.trunc(n);
}

async function readJsonBody(req: Request, maxBytes?: number): Promise<unknown> {
  const body = await req.text();
  if (maxBytes !== undefined && body.length > maxBytes) {
    throw new HttpError(413, `domain query body exceeds ${maxBytes} bytes`);
  }
  try {
    return JSON.parse(body) as unknown;
  } catch {
    throw new HttpError(400, 'body must be valid JSON');
  }
}

function txOps(value: unknown): TxOp[] {
  if (!Array.isArray(value)) throw new HttpError(400, 'tx body must be {ops: []}');
  return value.map((op: unknown): TxOp => {
    if (op === null || typeof op !== 'object' || Array.isArray(op) || !('store' in op) || typeof op.store !== 'string' || !('op' in op)) {
      throw new HttpError(400, 'tx op must have a store and operation');
    }
    const def = storeDefinition(op.store);
    const store = def.name;
    switch (op.op) {
      case 'put':
        if (!('value' in op)) throw new HttpError(400, 'put requires value');
        return { op: 'put', store, value: op.value };
      case 'delete':
        if (!('key' in op)) throw new HttpError(400, 'delete requires key');
        return { op: 'delete', store, key: op.key as KeyDTO };
      case 'clear':
        return { op: 'clear', store };
      case 'check': {
        if (!('key' in op) || !('value' in op)) throw new HttpError(400, 'check requires key and value');
        const scalar = (key: unknown): key is string | number => typeof key === 'string' || (typeof key === 'number' && Number.isFinite(key));
        if (!scalar(op.key) && !(Array.isArray(op.key) && op.key.length > 0 && op.key.every(scalar))) {
          throw new HttpError(400, 'check requires a scalar key or non-empty scalar tuple');
        }
        if (op.value !== null && (typeof op.value !== 'object' || Array.isArray(op.value))) {
          throw new HttpError(400, 'check value must be a row or null');
        }
        const parts = Array.isArray(op.key) ? op.key : [op.key];
        if (parts.length !== def.keyPath.length) throw new HttpError(400, 'check key arity must match the store');
        if (op.value !== null) {
          let rowKey: KeyDTO;
          try { rowKey = keyFromValue(def, op.value); }
          catch { throw new HttpError(400, 'check row must have its primary key'); }
          if (JSON.stringify(rowKey) !== JSON.stringify(op.key)) throw new HttpError(400, 'check row primary key must match key');
        }
        return { op: 'check', store, key: op.key, value: op.value };
      }
      default:
        throw new HttpError(400, 'tx op must be put | delete | clear | check');
    }
  });
}

// ── Static SPA serving ───────────────────────────────────────────────────────

const MIME: Record<string, string> = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  mjs: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  json: 'application/json; charset=utf-8',
  map: 'application/json; charset=utf-8',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  ico: 'image/x-icon',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  webmanifest: 'application/manifest+json',
  xml: 'application/xml',
  txt: 'text/plain; charset=utf-8',
  md: 'text/markdown; charset=utf-8',
  jsonl: 'application/x-ndjson; charset=utf-8',
  csv: 'text/csv; charset=utf-8',
};

async function realpathSafe(path: string): Promise<string | undefined> {
  try {
    return await realpath(path);
  } catch {
    return undefined;
  }
}

async function serveFile(real: string, rel: string): Promise<Response> {
  // Seed chunks are content-hashed; everything else revalidates.
  const cache = rel.includes('seed/chunks/')
    ? 'public, max-age=31536000, immutable'
    : 'no-cache';
  const ext = rel.slice(rel.lastIndexOf('.') + 1).toLowerCase();
  return new Response(streamFile(real), {
    headers: { 'content-type': MIME[ext] ?? 'application/octet-stream', 'cache-control': cache },
  });
}

async function serveSpaShell(distRoot: string): Promise<Response | undefined> {
  const index = await realpathSafe(join(distRoot, 'index.html'));
  // Same symlink confinement as assets: a dist/index.html symlink pointing
  // outside must not become the shell.
  if (index && (index === distRoot || index.startsWith(distRoot + sep))
    && (await stat(index).then((s) => s.isFile(), () => false))) {
    return new Response(streamFile(index), {
      headers: { 'content-type': MIME.html, 'cache-control': 'no-cache' },
    });
  }
  return undefined;
}

async function staticResponse(distRoot: string | undefined, method: string, pathname: string): Promise<Response> {
  if (method !== 'GET') return plain('method not allowed', 405);
  if (!distRoot) {
    return plain('wod-wiki-api: playground dist not found. Set PLAYGROUND_DIST or run the playground server build.', 503);
  }
  let rel: string;
  try {
    rel = decodeURIComponent(pathname).replace(/^\/+/, '');
  } catch {
    return plain('bad request', 400);
  }
  if (rel === '') rel = 'index.html';
  const parts = rel.split('/');
  if (parts.some((p) => p === '..')) return plain('forbidden', 403);
  const base = parts[parts.length - 1] ?? '';
  const hasExtension = base.includes('.');

  const abs = resolve(distRoot, ...parts);
  const real = await realpathSafe(abs);
  // Symlink confinement: serve only paths that really live under the dist root.
  if (real && (real === distRoot || real.startsWith(distRoot + sep))) {
    const info = await stat(real).then((s) => s.isFile(), () => false);
    if (info) return serveFile(real, rel);
  }
  // SPA fallback: extensionless paths render the app shell.
  if (!hasExtension) {
    const shell = await serveSpaShell(distRoot);
    if (shell) return shell;
  }
  return plain('not found', 404);
}

// ── API routing ──────────────────────────────────────────────────────────────

async function scopedStoreRoutes(
  storage: IStorage,
  method: string,
  sub: string,
  url: URL,
  req: Request,
): Promise<Response> {
  let inner = sub.slice('/v1/'.length);
  if (inner.endsWith('/')) inner = inner.slice(0, -1);
  if (inner === '') return notFound();
  const segments = inner.split('/');
  let name: string;
  let action: string | undefined;
  if (segments.length === 1) {
    name = segments[0];
  } else if (segments.length === 2) {
    [name, action] = segments;
  } else if (segments.length === 3 && segments[1] === 'index' && segments[2] !== '') {
    [name, , action] = segments;
    action = `index/${action}`;
  } else {
    return notFound();
  }
  const def = storeDefinition(name);
  const storeName = def.name;
  const range = rangeParam(url);
  const count = countParam(url);

  if (action === 'get' && method === 'GET') {
    const key = jsonParam(url, 'key');
    if (key === undefined) throw new HttpError(400, 'missing ?key');
    const row = await storage.readonly(storeName).get(key as IDBValidKey);
    return row === undefined ? notFound() : json(row, 200);
  }
  if (action === 'all' && method === 'GET') {
    const rows = await storage.readonly(storeName).getAll(range as IDBKeyRange | undefined, count);
    return json(rows, 200);
  }
  if (action === 'count' && method === 'GET') {
    const indexName = qget(url, 'index');
    const n = indexName
      ? await storage.readonly(storeName).countFromIndex(indexName, range as IDBKeyRange | undefined)
      : await storage.readonly(storeName).count(range as IDBKeyRange | undefined);
    return json({ count: Number(n) }, 200);
  }
  if (action === 'clear' && method === 'POST') {
    await storage.transaction([storeName], 'readwrite', async (tx) => {
      await tx.readwrite(storeName).clear();
    });
    return noContent();
  }
  if (action?.startsWith('index/') && method === 'GET') {
    const indexName = action.slice('index/'.length);
    const rows = await storage
      .readonly(storeName)
      .getAllFromIndex(indexName, range as IDBKeyRange | undefined, count);
    return json(rows, 200);
  }
  if (action === undefined && method === 'PUT') {
    const parsed = await readJsonBody(req);
    const value =
      typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) && 'value' in parsed
        ? parsed.value
        : undefined;
    if (value === undefined) throw new HttpError(400, 'body must be {value: ...}');
    const key = await storage.transaction([storeName], 'readwrite', async (tx) => {
      return tx.readwrite(storeName).put(value as never);
    });
    return json({ key }, 200);
  }
  if (action === undefined && method === 'DELETE') {
    const keyParam = jsonParam(url, 'key');
    const target = keyParam !== undefined ? keyParam : range;
    if (target === undefined || target === null) throw new HttpError(400, 'DELETE requires ?key or ?range');
    await storage.transaction([storeName], 'readwrite', async (tx) => {
      await tx.readwrite(storeName).delete(target as IDBValidKey | IDBKeyRange);
    });
    return noContent();
  }
  return methodNotAllowed();
}

async function runScopedTx(storage: IStorage, ops: readonly TxOp[]): Promise<unknown[]> {
  const stores = [...new Set<StoreName>(ops.map((o) => o.store))];
  return storage.transaction(stores, 'readwrite', async (tx) => {
    const results: unknown[] = [];
    for (const op of ops) {
      if (op.op === 'check') {
        const existing = await tx.readonly(op.store).get(op.key as IDBValidKey);
        const actual = existing ?? null;
        if (JSON.stringify(actual) !== JSON.stringify(op.value)) {
          throw new StorageError(409, 'transaction_conflict', 'transaction_conflict');
        }
        results.push(null);
      } else if (op.op === 'put') {
        const key = await tx.readwrite(op.store).put(op.value as never);
        results.push(key);
      } else if (op.op === 'delete') {
        await tx.readwrite(op.store).delete(op.key as IDBValidKey);
        results.push(null);
      } else if (op.op === 'clear') {
        await tx.readwrite(op.store).clear();
        results.push(null);
      }
    }
    return results;
  });
}

async function storeRoutes(db: Database, method: string, sub: string, url: URL, req: Request): Promise<Response> {
  let inner = sub.slice('/v1/'.length);
  if (inner.endsWith('/')) inner = inner.slice(0, -1);
  if (inner === '') return notFound();
  const segments = inner.split('/');
  let name: string;
  let action: string | undefined;
  if (segments.length === 1) {
    name = segments[0];
  } else if (segments.length === 2) {
    [name, action] = segments;
  } else if (segments.length === 3 && segments[1] === 'index' && segments[2] !== '') {
    [name, , action] = segments;
    action = `index/${action}`;
  } else {
    return notFound();
  }
  const def = storeDefinition(name); // 404 for unknown stores

  const range = rangeParam(url);
  const count = countParam(url);

  if (action === 'get' && method === 'GET') {
    const key = jsonParam(url, 'key');
    if (key === undefined) throw new HttpError(400, 'missing ?key');
    const row = await getRow(db, def, key as KeyDTO);
    return row === undefined ? notFound() : json(row, 200);
  }
  if (action === 'all' && method === 'GET') {
    return json(await listRows(db, def, range, count), 200);
  }
  if (action === 'count' && method === 'GET') {
    const indexName = qget(url, 'index');
    const n = indexName
      ? await countRows(db, def, range, indexName)
      : await countRows(db, def, range);
    return json({ count: Number(n) }, 200);
  }
  if (action === 'clear' && method === 'POST') {
    await db.transaction((tx) => refreshDomain(tx, [{ op: 'clear', store: def.name }]));
    return noContent();
  }
  if (action?.startsWith('index/') && method === 'GET') {
    return json(await listRows(db, def, range, count, action.slice('index/'.length)), 200);
  }
  if (action === undefined && method === 'PUT') {
    const parsed = await readJsonBody(req);
    const value = typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) && 'value' in parsed
      ? parsed.value
      : undefined;
    if (value === undefined) throw new HttpError(400, 'body must be {value: ...}');
    const [key] = await db.transaction((tx) => refreshDomain(tx, [{ op: 'put', store: def.name, value }]));
    return json({ key }, 200);
  }
  if (action === undefined && method === 'DELETE') {
    const keyParam = jsonParam(url, 'key');
    const target = keyParam !== undefined ? keyParam : range;
    if (target === undefined || target === null) throw new HttpError(400, 'DELETE requires ?key or ?range');
    // Wire DELETE accepts a key or a range; the TxOp delete variant types the
    // narrower KeyDTO even though deleteRows honours both.
    await db.transaction((tx) => refreshDomain(tx, [{ op: 'delete', store: def.name, key: target as KeyDTO }]));
    return noContent();
  }
  return methodNotAllowed();
}

function isFeedAssetSubpathAllowed(sub: string): boolean {
  if (isAllowedFeedAssetSubpath(sub)) return true;
  if (!sub || sub.includes('..') || sub.startsWith('/')) return false;
  return (
    sub === 'head.json' ||
    sub.startsWith('deltas/') ||
    sub.startsWith('records/')
  );
}

function isPublishedFeedAssetPath(pathname: string, searchParams?: URLSearchParams): string | null {
  if (pathname === '/feed' || pathname === '/feed/') {
    if (searchParams && (searchParams.has('source') || searchParams.has('url') || searchParams.has('feed'))) {
      return null;
    }
    return 'index.html';
  }
  if (!pathname.startsWith('/feed/')) return null;
  const sub = pathname.slice('/feed/'.length);
  return isFeedAssetSubpathAllowed(sub) ? sub : null;
}

function parseCloudFeedAssetFallback(pathname: string): { username: string; assetPath: string } | null {
  if (!pathname.startsWith('/@')) return null;
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  const segments = decoded.slice(1).split('/');
  if (segments.some((seg) => seg === '..' || seg === '.')) return null;
  const rawHandle = segments[0] ?? '';
  if (!rawHandle.startsWith('@')) return null;
  const username = normalizeCloudUsername(rawHandle);
  if (!isValidCloudUsername(username)) return null;
  if (segments[1] !== 'feed') return null;
  const sub = segments.slice(2).join('/');
  if (!isFeedAssetSubpathAllowed(sub)) return null;
  return { username, assetPath: sub };
}

function computeStrongEtag(bytes: Uint8Array): string {
  const hex = createHash('sha256').update(bytes).digest('hex');
  return `"${hex}"`;
}

function matchesIfNoneMatch(header: string | null, etag: string): boolean {
  if (!header) return false;
  const trimmed = header.trim();
  if (trimmed === '*') return true;
  const normalize = (tag: string): string => tag.trim().replace(/^W\//i, '');
  const target = normalize(etag);
  return trimmed.split(',').some((part) => normalize(part) === target);
}

function feedCacheControlForPath(decoded: string): string {
  if (
    decoded.startsWith('chunks/') ||
    /^indexes\/[^/]+\/p\d+\.[0-9a-f]{8}\.json$/i.test(decoded) ||
    /^records\/[^/]+@v\d+\.json$/i.test(decoded)
  ) {
    return 'public, max-age=31536000, immutable';
  }
  return 'no-cache';
}

function feedCorsHeaders(): Record<string, string> {
  return {
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET, HEAD, OPTIONS',
    'access-control-allow-headers': 'If-None-Match, Content-Type',
    'access-control-expose-headers': 'ETag',
  };
}

function respondWithFeedBytes(
  req: Request,
  bytes: Uint8Array,
  contentType: string,
  cacheControl: string,
): Response {
  const etag = computeStrongEtag(bytes);
  const baseHeaders: Record<string, string> = {
    'cache-control': cacheControl,
    etag,
    ...feedCorsHeaders(),
  };
  if (matchesIfNoneMatch(req.headers.get('if-none-match'), etag)) {
    return new Response(null, { status: 304, headers: baseHeaders });
  }
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Response(copy.buffer, {
    status: 200,
    headers: {
      'content-type': contentType,
      ...baseHeaders,
    },
  });
}

async function serveDynamicDelta(
  feedTree: FeedTree,
  req: Request,
  url: URL,
  slug: string,
): Promise<Response> {
  const sinceParam = url.searchParams.get('since');
  if (sinceParam === null) return notFound();
  const since = Number(sinceParam);
  if (!Number.isSafeInteger(since) || since < 0) {
    return json({ error: 'invalid ?since' }, 400);
  }

  let head;
  try {
    const rawHead = decodeUtf8(await feedTree.read('head.json'));
    head = assertFeedHeadManifest(JSON.parse(rawHead));
  } catch (err) {
    if (err instanceof FeedTreeError && err.code === 'not-found') return notFound();
    return notFound();
  }

  const digest =
    head.notebooks[slug] ??
    Object.values(head.notebooks).find((d) => d.slug === slug);
  if (!digest) return notFound();

  const floor = digest.deltaFloor ?? digest.version;
  if (since < floor || since > digest.version) {
    return notFound();
  }

  let merged: NotebookIndexDelta;
  if (since === digest.version) {
    merged = {
      notebookId: digest.notebookId,
      fromVersion: since,
      toVersion: digest.version,
      builtAt: head.builtAt,
      upsert: [],
      remove: [],
    };
  } else {
    const upserts = new Map<string, SeedRecordRef>();
    const removes = new Set<string>();
    let latestOverrides: NotebookOverrideEntry[] | undefined;
    let builtAt = head.builtAt;

    for (let v = since + 1; v <= digest.version; v++) {
      try {
        const rawDelta = decodeUtf8(await feedTree.read(`deltas/${digest.slug}/v${v}.json`));
        const delta = assertNotebookIndexDelta(JSON.parse(rawDelta));
        for (const rec of delta.upsert) {
          removes.delete(rec.uuid);
          upserts.set(rec.uuid, rec);
        }
        for (const id of delta.remove) {
          upserts.delete(id);
          removes.add(id);
        }
        if (delta.overrides !== undefined) {
          latestOverrides = delta.overrides;
        }
        builtAt = delta.builtAt;
      } catch (err) {
        if (err instanceof FeedTreeError && err.code === 'not-found') return notFound();
        return notFound();
      }
    }

    merged = {
      notebookId: digest.notebookId,
      fromVersion: since,
      toVersion: digest.version,
      builtAt,
      upsert: [...upserts.values()],
      remove: [...removes],
      ...(latestOverrides !== undefined ? { overrides: latestOverrides } : {}),
    };
  }

  assertNotebookIndexDelta(merged);
  const bytes = encodeUtf8(JSON.stringify(merged, null, 2) + '\n');
  return respondWithFeedBytes(req, bytes, MIME.json, 'no-cache');
}

async function servePublishedFeed(
  feedTree: FeedTree,
  req: Request,
  url: URL,
  method: string,
  relPath: string,
): Promise<Response> {
  if (method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: feedCorsHeaders(),
    });
  }
  if (method !== 'GET') return methodNotAllowed();
  try {
    const decoded = decodeURIComponent(relPath);
    const dynamicDeltaMatch = /^deltas\/([^/]+)$/.exec(decoded);
    if (dynamicDeltaMatch?.[1]) {
      return await serveDynamicDelta(feedTree, req, url, dynamicDeltaMatch[1]);
    }

    let bytes = await feedTree.read(decoded);
    if (decoded === 'head.json') {
      try {
        const parsed = assertFeedHeadManifest(JSON.parse(decodeUtf8(bytes)));
        const caps = new Set<'dynamic-delta'>(parsed.capabilities ?? []);
        caps.add('dynamic-delta');
        bytes = encodeUtf8(
          JSON.stringify({ ...parsed, capabilities: [...caps] }, null, 2) + '\n',
        );
      } catch {
        // Serve raw head.json bytes if parsing fails
      }
    }

    const ext = decoded.includes('.') ? decoded.slice(decoded.lastIndexOf('.') + 1).toLowerCase() : 'html';
    const cache = feedCacheControlForPath(decoded);
    return respondWithFeedBytes(req, bytes, MIME[ext] ?? 'application/octet-stream', cache);
  } catch (err) {
    if (err instanceof FeedTreeError && err.code === 'not-found') return notFound();
    if (err instanceof FeedTreeError && err.code === 'layout') return plain('forbidden', 403);
    throw err;
  }
}

async function apiRoutes(
  db: Database,
  feedTree: FeedTree,
  req: Request,
  method: string,
  sub: string,
  url: URL,
  mcpOptions?: {
    readonly?: boolean;
    authToken?: string;
    cloudUsername?: string;
    actor?: ActorContext;
    accessPolicy?: IAccessPolicy;
    scopedStorage?: IStorage;
  },
): Promise<Response> {
  if (sub === '/health') {
    return json({ ok: true, driver: db.dialect }, 200);
  }
  const scoped = mcpOptions?.scopedStorage;
  if (sub === '/mcp') {
    return handleMcpHttpRequest(req, {
      db,
      feedTree,
      baseUrl: url.origin,
      readonly: mcpOptions?.readonly,
      authToken: mcpOptions?.authToken,
      storage: scoped,
      actor: mcpOptions?.actor,
      accessPolicy: mcpOptions?.accessPolicy,
    });
  }
  const cloudUsername = mcpOptions?.cloudUsername;
  const publishTarget: PublishTargetKind = cloudUsername ? 'cloud' : 'self-hosted';
  const activeFeedUrl = cloudUsername
    ? resolveCloudFeedUrl(url.origin, cloudUsername)
    : resolveSelfHostedFeedUrl(url.origin);
  const subscribeUrl = resolveSubscribeUrl(url.origin, activeFeedUrl);
  const actorOwnerId =
    mcpOptions?.actor && mcpOptions.actor.actorId !== DEFAULT_PRINCIPAL_ID
      ? mcpOptions.actor.actorId
      : undefined;

  if (sub === '/v1/feed/status' && method === 'GET') {
    const storage = scoped ?? new SqlStorage(db);
    const status = await checkUnpublishedFeedChanges(
      storage,
      feedTree,
      actorOwnerId ? { ownerId: actorOwnerId } : undefined,
    );
    return json(
      {
        ...status,
        publishTarget,
        ...(cloudUsername ? { username: cloudUsername } : {}),
        feedUrl: activeFeedUrl,
        subscribeUrl,
      },
      200,
    );
  }
  if (sub === '/v1/feed/publish' && method === 'POST') {
    const body = req.headers.get('content-length') === '0' ? {} : await readJsonBody(req).catch(() => ({}));
    const opts = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
    const storage = scoped ?? new SqlStorage(db);
    const report = await publishFeedFromStorage(storage, feedTree, {
      layout: 'feed',
      ...(actorOwnerId ? { ownerId: actorOwnerId } : {}),
      ...(typeof opts.name === 'string' ? { name: opts.name } : {}),
      ...(typeof opts.description === 'string' ? { description: opts.description } : {}),
      ...(typeof opts.repositoryUrl === 'string' ? { repositoryUrl: opts.repositoryUrl } : {}),
      ...(typeof opts.notebookSlug === 'string' ? { notebookSlug: opts.notebookSlug } : {}),
    });
    return json(
      {
        manifest: report.manifest,
        notebooks: report.notebooks,
        totalNotes: report.totalNotes,
        totalPublicSessions: report.totalPublicSessions,
        publishTarget,
        ...(cloudUsername ? { username: cloudUsername } : {}),
        feedUrl: activeFeedUrl,
        subscribeUrl,
      },
      200,
    );
  }
  if (sub === '/v1/wipe' && method === 'POST') {
    if (scoped) {
      await scoped.wipe();
      return noContent();
    }
    await db.transaction(async (tx) => {
      // System memberships survive; derived projections follow (empty is consistent).
      await wipeRows(tx);
      await wipeDomain(tx);
    });
    return noContent();
  }
  if (sub === '/v1/tx' && method === 'POST') {
    const parsed = await readJsonBody(req);
    const ops = typeof parsed === 'object' && parsed !== null && 'ops' in parsed ? parsed.ops : undefined;
    const parsedOps = txOps(ops);
    if (scoped) {
      const results = await runScopedTx(scoped, parsedOps);
      return json({ results }, 200);
    }
    const results = await db.transaction((tx) => refreshDomain(tx, parsedOps));
    return json({ results }, 200);
  }
  if (sub === '/v1/query') {
    if (method !== 'POST') return methodNotAllowed();
    const body = await readJsonBody(req, MAX_BODY);
    if (scoped?.queryDomain) {
      const result = await scoped.queryDomain(body as DomainQuery);
      if (!result) throw new StorageError(409, 'domain_projection_unavailable', 'domain_projection_unavailable');
      return json(result, 200);
    }
    return json(await handleDomainQuery(db, body), 200);
  }
  if (sub.startsWith('/v1/')) {
    return scoped
      ? scopedStoreRoutes(scoped, method, sub, url, req)
      : storeRoutes(db, method, sub, url, req);
  }
  return notFound();
}

// ── Handler factory ──────────────────────────────────────────────────────────

function distRootOf(playgroundDist: string | undefined): string | undefined {
  if (!playgroundDist) return undefined;
  try {
    return realpathSync(playgroundDist);
  } catch {
    return undefined;
  }
}

export interface MountedRouteContext {
  db: Database | null;
  actor: ActorContext | null;
  storage: IStorage | null;
  policy: IAccessPolicy;
  url: URL;
}

export interface CreateHandlerOptions {
  playgroundDist: string;
  feedDir?: string;
  feedTree?: FeedTree;
  mcpReadonly?: boolean;
  mcpToken?: string;
  /** Optional cloud account handle (`@username` or `username`) enabling `/@<username>/feed/*` & `/@<username>/<slug>`. */
  cloudUsername?: string;
  /**
   * Optional request authenticator for multi-user deployments (e.g. OIDC JWT/session cookie).
   * When omitted, the server operates in unauthenticated local single-user mode (`DEFAULT_PRINCIPAL_ID`).
   * When provided and returning `null`, protected `/api/*` requests receive `401 Unauthorized`.
   */
  authenticate?: (req: Request) => Promise<ActorContext | null>;
  /**
   * Optional `IAccessPolicy` enforcing multi-user isolation and `AccessGrant` evaluation.
   * Defaults to `GrantBasedAccessPolicy` when `authenticate` is provided, or `SingleUserAccessPolicy` otherwise.
   */
  accessPolicy?: IAccessPolicy;
  /** Optional dynamic feed resolver for multi-user `/@<handle>/feed/*` endpoints. */
  resolveFeedTree?: (handle: string, actor: ActorContext | null) => Promise<FeedTree | null>;
  /** Optional custom route extension hook (e.g. `/api/auth/*`, downstream domain routes). Return `null` to fall through. */
  mountRoutes?: (req: Request, ctx: MountedRouteContext) => Promise<Response | null>;
}

export function createHandler(
  db: Database | null,
  options: CreateHandlerOptions,
): (request: Request) => Promise<Response> {
  const distRoot = distRootOf(options.playgroundDist);
  const feedTree: FeedTree =
    options.feedTree ??
    (options.feedDir ? new NodeFsFeedTree(options.feedDir) : new MemoryFeedTree());
  const normalizedCloudUsername = (() => {
    if (!options.cloudUsername) return undefined;
    const clean = normalizeCloudUsername(options.cloudUsername);
    if (!isValidCloudUsername(clean)) {
      throw new Error(`Invalid cloudUsername "${options.cloudUsername}"`);
    }
    return clean;
  })();
  const multiUserMode = Boolean(options.authenticate || options.accessPolicy);
  const rawStorage = db ? new SqlStorage(db) : null;
  const effectivePolicy: IAccessPolicy =
    options.accessPolicy ??
    (options.authenticate && rawStorage
      ? new GrantBasedAccessPolicy(rawStorage)
      : new SingleUserAccessPolicy());

  return async (request: Request): Promise<Response> => {
    try {
      const url = new URL(request.url);
      const method = request.method === 'HEAD' ? 'GET' : request.method; // Bun strips HEAD bodies
      const path = url.pathname;
      const isHealthCheck = path === '/api/health';

      let actor: ActorContext | null = null;
      let scopedStorage: IStorage | null = null;
      if (options.authenticate && !isHealthCheck) {
        actor = await options.authenticate(request);
      } else if (!options.authenticate) {
        actor = { actorId: DEFAULT_PRINCIPAL_ID, memberOf: [] };
      }

      if (rawStorage && actor) {
        scopedStorage = multiUserMode
          ? new ScopedStorage(rawStorage, actor, effectivePolicy)
          : rawStorage;
      }

      if (options.mountRoutes) {
        const mounted = await options.mountRoutes(request, {
          db,
          actor,
          storage: scopedStorage,
          policy: effectivePolicy,
          url,
        });
        if (mounted) return mounted;
      }

      if (path === '/api' || path.startsWith('/api/')) {
        if (!db) return notFound();
        const sub = path.slice('/api'.length) || '/';
        if (options.authenticate && sub !== '/health' && request.method !== 'OPTIONS' && !actor) {
          return json({ error: 'unauthorized' }, 401);
        }
        return await apiRoutes(
          db,
          feedTree,
          request,
          request.method === 'OPTIONS' ? 'OPTIONS' : method,
          sub,
          url,
          {
            readonly: options.mcpReadonly,
            authToken: options.mcpToken,
            cloudUsername: normalizedCloudUsername,
            actor: actor ?? undefined,
            accessPolicy: effectivePolicy,
            scopedStorage: multiUserMode && scopedStorage ? scopedStorage : undefined,
          },
        );
      }
      if (db && path === '/.well-known/agent-capabilities.json' && method === 'GET') {
        const res = await staticResponse(distRoot, method, path);
        if (res.status === 200) {
          try {
            const parsed = (await res.json()) as Record<string, unknown>;
            const surfaces = (parsed.surfaces ?? {}) as Record<string, unknown>;
            const mcp = (surfaces.mcp ?? {}) as Record<string, unknown>;
            delete mcp.deploymentNote;
            mcp.httpEndpoint = '/api/mcp';
            surfaces.mcp = mcp;
            parsed.surfaces = surfaces;
            return json(parsed, 200);
          } catch {
            // Fall through to live manifest export if static JSON is unreadable
          }
        }
        return json(exportAgentCapabilitiesManifest({ deploymentTarget: 'server' }), 200);
      }
      if (db) {
        if (path.startsWith('/@')) {
          const parsedCloud = parseCloudHandlePath(path);
          if (parsedCloud?.kind === 'feed') {
            if (options.resolveFeedTree) {
              const resolvedTree = await options.resolveFeedTree(parsedCloud.username, actor);
              if (!resolvedTree) return notFound();
              return await servePublishedFeed(
                resolvedTree,
                request,
                url,
                request.method === 'OPTIONS' ? 'OPTIONS' : method,
                parsedCloud.assetPath,
              );
            }
            if (!normalizedCloudUsername || parsedCloud.username !== normalizedCloudUsername) {
              return notFound();
            }
            return await servePublishedFeed(
              feedTree,
              request,
              url,
              request.method === 'OPTIONS' ? 'OPTIONS' : method,
              parsedCloud.assetPath,
            );
          }
          const cloudFeedFallback = !parsedCloud ? parseCloudFeedAssetFallback(path) : null;
          if (cloudFeedFallback) {
            if (options.resolveFeedTree) {
              const resolvedTree = await options.resolveFeedTree(cloudFeedFallback.username, actor);
              if (!resolvedTree) return notFound();
              return await servePublishedFeed(
                resolvedTree,
                request,
                url,
                request.method === 'OPTIONS' ? 'OPTIONS' : method,
                cloudFeedFallback.assetPath,
              );
            }
            if (!normalizedCloudUsername || cloudFeedFallback.username !== normalizedCloudUsername) {
              return notFound();
            }
            return await servePublishedFeed(
              feedTree,
              request,
              url,
              request.method === 'OPTIONS' ? 'OPTIONS' : method,
              cloudFeedFallback.assetPath,
            );
          }
          // `/@<username>/<notebook-slug>` falls through to SPA shell when handle matches
          if (parsedCloud?.kind === 'notebook' && !options.resolveFeedTree && normalizedCloudUsername && parsedCloud.username !== normalizedCloudUsername) {
            return notFound();
          }
        }
        const feedAsset = isPublishedFeedAssetPath(path, url.searchParams);
        if (feedAsset !== null) {
          return await servePublishedFeed(
            feedTree,
            request,
            url,
            request.method === 'OPTIONS' ? 'OPTIONS' : method,
            feedAsset,
          );
        }
      }
      return await staticResponse(distRoot, method, path);
    } catch (e) {
      if (e instanceof HttpError || e instanceof StorageError) {
        const status = e.status;
        if (status >= 500) console.error('[wod-wiki-api]', e.message);
        const body: { error: string; code?: string } = { error: status >= 500 ? 'internal error' : e.message };
        if (e.code) body.code = e.code;
        return json(body, status);
      }
      console.error('[wod-wiki-api]', e);
      return json({ error: 'internal error' }, 500);
    }
  };
}
