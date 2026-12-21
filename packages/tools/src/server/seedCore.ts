import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import {
  SYSTEM_PRINCIPAL_ID,
  type TagTypeRecord,
} from '@bitcobblers/wod-wiki-core';
import {
  USER_OWNED_STORES,
  type IReadOnlyStore,
  type IReadWriteStore,
  type IStorage,
  type IStorageTransaction,
  type StoreName,
  type StoreType,
} from '@bitcobblers/wod-wiki-storage';
import {
  SEED_SCHEMA,
  applySeedChunk,
  assertSeedManifest,
  assertSeedRows,
  emptySeedMeta,
  seedMetaKey,
  seedNoteId,
  type SeedManifest,
  type SeedMetaRecord,
  type SeedRow,
} from '@bitcobblers/wod-wiki-engine';

const DEFAULT_SYSTEM_TAG_TYPES: ReadonlyArray<Omit<TagTypeRecord, 'createdAt'>> = [
  { id: 'type-domain', name: 'domain', label: 'Domain', color: '#10b981' },
  { id: 'type-format', name: 'format', label: 'Format', color: '#8b5cf6' },
  { id: 'type-equipment', name: 'equipment', label: 'Equipment', color: '#3b82f6' },
  { id: 'type-quality', name: 'quality', label: 'Quality', color: '#f59e0b' },
  { id: 'type-intent', name: 'intent', label: 'Intent', color: '#ec4899' },
  { id: 'type-category', name: 'category', label: 'Category', color: '#6366f1' },
  { id: 'type-type', name: 'type', label: 'Type', color: '#a855f7' },
  { id: 'type-discipline', name: 'discipline', label: 'Discipline', color: '#14b8a6' },
  { id: 'type-intensitytier', name: 'intensitytier', label: 'Intensity Tier', color: '#f97316' },
];

const USER_OWNED_STORE_SET: ReadonlySet<StoreName> = new Set(USER_OWNED_STORES);

function stampSystemOwner<T>(store: StoreName, value: T): T {
  if (!USER_OWNED_STORE_SET.has(store)) return value;
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return value;
  const record = value as Record<string, unknown>;
  if (typeof record.ownerId === 'string' && record.ownerId.trim().length > 0) return value;
  return { ...record, ownerId: SYSTEM_PRINCIPAL_ID, userId: SYSTEM_PRINCIPAL_ID } as T;
}

function wrapReadWriteStore<T>(store: StoreName, inner: IReadWriteStore<T>): IReadWriteStore<T> {
  return {
    get: (k) => inner.get(k),
    getMany: (keys) => inner.getMany(keys),
    getAll: (q, c) => inner.getAll(q, c),
    getAllFromIndex: (idx, q, c) => inner.getAllFromIndex(idx, q, c),
    getAllFromIndexMany: (idx, keys) => inner.getAllFromIndexMany(idx, keys),
    count: (q) => inner.count(q),
    countFromIndex: (idx, q) => inner.countFromIndex(idx, q),
    put: (value, key) => inner.put(stampSystemOwner(store, value), key),
    putMany: (values, keys) =>
      inner.putMany(
        values.map((v) => stampSystemOwner(store, v)),
        keys,
      ),
    delete: (key) => inner.delete(key),
    clear: () => inner.clear(),
  };
}

/**
 * Stamps `ownerId: 'system'` onto all user-owned store writes made during a
 * server-side core seed import so every authenticated multi-user principal
 * receives read-only access under `GrantBasedAccessPolicy` / `ScopedStorage`.
 */
function withSystemOwnerStorage(inner: IStorage): IStorage {
  return {
    readonly<K extends StoreName>(store: K): IReadOnlyStore<StoreType<K>> {
      return inner.readonly(store);
    },
    readwrite<K extends StoreName>(store: K): IReadWriteStore<StoreType<K>> {
      return wrapReadWriteStore(store, inner.readwrite(store));
    },
    transaction<K extends StoreName, R>(
      stores: K[],
      mode: 'readonly' | 'readwrite',
      fn: (tx: IStorageTransaction) => Promise<R>,
    ): Promise<R> {
      return inner.transaction(stores, mode, (tx) =>
        fn({
          readonly: <S extends StoreName>(store: S) => tx.readonly(store),
          readwrite: <S extends StoreName>(store: S) =>
            wrapReadWriteStore(store, tx.readwrite(store)),
        }),
      );
    },
    queryDomain: inner.queryDomain ? (q) => inner.queryDomain!(q) : undefined,
    wipe: () => inner.wipe(),
    close: () => inner.close(),
  };
}

function moduleDir(): string {
  const meta: { dir?: unknown; url?: unknown } = import.meta;
  if (typeof meta.dir === 'string') return resolve(meta.dir);
  if (typeof meta.url === 'string' && meta.url.startsWith('file:')) {
    return resolve(dirname(decodeURIComponent(new URL('.', meta.url).pathname)));
  }
  return process.cwd();
}

/**
 * Locate the compiled `core` seed directory bundled inside `@bitcobblers/wod-wiki-tools`
 * (`dist/web/server/seed/core`), falling back to a monorepo checkout's
 * `apps/playground/public/seed/core`.
 */
export function resolveCoreSeedDir(explicitDir?: string): string | null {
  if (explicitDir?.trim()) {
    const abs = resolve(explicitDir.trim());
    return existsSync(resolve(abs, 'manifest.json')) ? abs : null;
  }
  for (let dir = moduleDir(); ; dir = dirname(dir)) {
    const packagedServer = resolve(dir, 'dist', 'web', 'server', 'seed', 'core');
    if (existsSync(resolve(packagedServer, 'manifest.json'))) return packagedServer;
    const packagedPlayground = resolve(dir, 'dist', 'web', 'playground', 'seed', 'core');
    if (existsSync(resolve(packagedPlayground, 'manifest.json'))) return packagedPlayground;
    const checkoutPlayground = resolve(dir, 'apps', 'playground', 'public', 'seed', 'core');
    if (existsSync(resolve(checkoutPlayground, 'manifest.json'))) return checkoutPlayground;
    const parent = dirname(dir);
    if (parent === dir) break;
  }
  return null;
}

export interface ImportCoreSeedOptions {
  /** Optional explicit directory containing `manifest.json` and `chunks/*.json`. */
  seedDir?: string;
  /** Re-apply chunks even if the stored `seed:core` checkpoint matches `manifest`. */
  force?: boolean;
  /** Seed default tag types when `tag_types` is empty (default `true`). */
  seedDefaultTagTypes?: boolean;
  /** Clock override for deterministic tests. */
  now?: () => number;
}

export interface ImportCoreSeedResult {
  status: 'imported' | 'current' | 'missing';
  seedDir: string | null;
  appliedChunks: number;
  totalNotes: number;
  totalEfforts: number;
  totalEquipment: number;
  totalBlocks: number;
  seededTagTypes: number;
}

async function ensureSystemTagTypes(storage: IStorage, now: number): Promise<number> {
  const existing = await storage.readonly('tag_types').getAll().catch(() => [] as TagTypeRecord[]);
  const existingIds = new Set(existing.map((t) => t.id));
  const missing = DEFAULT_SYSTEM_TAG_TYPES.filter((def) => !existingIds.has(def.id)).map((def) => ({
    ...def,
    createdAt: now,
  }));
  if (missing.length === 0) return 0;
  await storage.readwrite('tag_types').putMany(missing);
  return missing.length;
}

/**
 * Idempotently import the bundled WOD Wiki core corpus (efforts, equipment,
 * guides, prebuilt dashboards, and default tag types) into a server-side
 * `IStorage` under `SYSTEM_PRINCIPAL_ID`.
 *
 * Call this once on server startup against the raw (unscoped) `SqlStorage` so
 * authenticated multi-user clients with `skipClientSeedSync: true` immediately
 * have full read-only access to the core library.
 */
export async function importCoreSeedIntoStorage(
  rawStorage: IStorage,
  options: ImportCoreSeedOptions = {},
): Promise<ImportCoreSeedResult> {
  const now = options.now ?? (() => Date.now());
  const storage = withSystemOwnerStorage(rawStorage);
  const seededTagTypes =
    options.seedDefaultTagTypes === false ? 0 : await ensureSystemTagTypes(storage, now());

  const seedDir = resolveCoreSeedDir(options.seedDir);
  if (!seedDir) {
    return {
      status: 'missing',
      seedDir: null,
      appliedChunks: 0,
      totalNotes: 0,
      totalEfforts: 0,
      totalEquipment: 0,
      totalBlocks: 0,
      seededTagTypes,
    };
  }

  const rawManifest = JSON.parse(await readFile(resolve(seedDir, 'manifest.json'), 'utf8')) as unknown;
  const manifest: SeedManifest = assertSeedManifest(rawManifest);
  const metaKey = seedMetaKey('core');
  const storedRaw = (await storage.readonly('meta').get(metaKey)) as SeedMetaRecord | undefined;
  let expectedMeta: SeedMetaRecord | undefined =
    storedRaw?.schema === SEED_SCHEMA ? storedRaw : undefined;
  let meta: SeedMetaRecord = expectedMeta ?? emptySeedMeta(metaKey);

  const chunksToApply = manifest.chunks.filter((chunk) => {
    if (options.force) return true;
    const prev = meta.chunks[chunk.id];
    if (!prev) return true;
    if (manifest.version !== meta.seedVersion || manifest.builtAt !== meta.builtAt) return true;
    return prev.sha256 !== chunk.sha256;
  });

  if (chunksToApply.length === 0 && manifest.version === meta.seedVersion && manifest.builtAt === meta.builtAt) {
    return {
      status: 'current',
      seedDir,
      appliedChunks: 0,
      totalNotes: 0,
      totalEfforts: 0,
      totalEquipment: 0,
      totalBlocks: 0,
      seededTagTypes,
    };
  }

  let appliedChunks = 0;
  let totalNotes = 0;
  let totalEfforts = 0;
  let totalEquipment = 0;
  let totalBlocks = 0;

  for (const chunk of chunksToApply) {
    const chunkPath = resolve(seedDir, chunk.path);
    const parsedRows = JSON.parse(await readFile(chunkPath, 'utf8')) as unknown;
    const rows: SeedRow[] = assertSeedRows(parsedRows);
    const noteIds = await Promise.all(rows.map((r) => (r.uuid ? Promise.resolve(r.uuid) : seedNoteId(r.path))));
    const nextMeta: SeedMetaRecord = {
      ...meta,
      tier: 'core',
      importedAt: now(),
      chunks: {
        ...meta.chunks,
        [chunk.id]: {
          sha256: chunk.sha256,
          noteIds,
        },
      },
    };
    const part = await applySeedChunk(storage, {
      chunkId: chunk.id,
      rows,
      manifest,
      expectedMeta,
      meta: nextMeta,
    });
    expectedMeta = nextMeta;
    meta = nextMeta;
    appliedChunks += 1;
    totalNotes += part.totalNotes;
    totalEfforts += part.totalEfforts;
    totalEquipment += part.totalEquipment;
    totalBlocks += part.totalBlocks;
  }

  // Finalize top-level manifest version + builtAt stamp
  const finalMeta: SeedMetaRecord = {
    ...meta,
    tier: 'core',
    seedVersion: manifest.version,
    builtAt: manifest.builtAt,
    importedAt: now(),
  };
  await storage.readwrite('meta').put(finalMeta as unknown as { key: string; [k: string]: unknown });

  return {
    status: 'imported',
    seedDir,
    appliedChunks,
    totalNotes,
    totalEfforts,
    totalEquipment,
    totalBlocks,
    seededTagTypes,
  };
}
